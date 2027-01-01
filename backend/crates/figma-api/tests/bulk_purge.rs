//! Integration tests for `POST /v1/documents/bulk-purge` — the
//! hard-delete-many sibling of `bulk-trash` / `bulk-restore` /
//! `bulk-move`. Mirrors `tests/bulk_doc_ops.rs` in shape.
//!
//! The handler's contract (see `documents::bulk_purge_documents`):
//!   - Caller must own every trashed row it returns from the lock
//!     SELECT — any non-owner row in the batch triggers a hard 403.
//!   - Non-trashed rows and missing ids drop silently into
//!     `skipped_count`.
//!   - Empty `document_ids` → 400 `bad_request`.
//!   - More than 200 ids → 400 `bad_request`.

mod common;

use axum::http::StatusCode;
use figma_protocol::rest::{
    BulkDocumentIdsRequest, BulkPurgeResponse, CreateDocumentRequest, CreateWorkspaceRequest,
    DocumentResponse, DocumentsListResponse, ErrorResponse, WorkspaceResponse,
};

use crate::common::*;

/// Owner + workspace fixture. Mirrors the helper in `bulk_doc_ops.rs`
/// but locally-named so the two files don't drift if one of them
/// changes its naming convention later.
async fn workspace_for_owner(env: &TestEnv) -> (SeededUser, String, uuid::Uuid) {
    let owner = seed_user(&env.state).await;
    let token = login_user(&env.router, &owner).await.access_token;
    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest {
            name: "Bulk Purge WS".into(),
        },
        Some(&token),
    )
    .await;
    let ws: WorkspaceResponse = decode(&body);
    (owner, token, ws.id)
}

/// Create a regular doc via the public API + immediately mark it
/// trashed via SQL. Returns the doc id. We avoid driving the
/// single-doc DELETE so the test stays unentangled from the
/// soft-delete handler's plan-limit + audit-row side effects.
async fn create_trashed_doc(
    env: &TestEnv,
    token: &str,
    ws_id: uuid::Uuid,
    name: &str,
) -> uuid::Uuid {
    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/documents",
        &CreateDocumentRequest {
            workspace_id: ws_id,
            project_id: None,
            name: name.into(),
            draft: false,
            kind: None,
        },
        Some(token),
    )
    .await;
    let doc: DocumentResponse = decode(&body);
    trash_doc(&env.state, doc.id).await;
    doc.id
}

#[tokio::test]
async fn purge_succeeds_for_owner_trashed_docs() {
    let env = make_env().await;
    let (_owner, token, ws_id) = workspace_for_owner(&env).await;

    let d1 = create_trashed_doc(&env, &token, ws_id, "purge-1").await;
    let d2 = create_trashed_doc(&env, &token, ws_id, "purge-2").await;
    let d3 = create_trashed_doc(&env, &token, ws_id, "purge-3").await;

    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/documents/bulk-purge",
        &BulkDocumentIdsRequest {
            document_ids: vec![d1, d2, d3],
        },
        Some(&token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::OK,
        "bulk-purge failed: {}",
        String::from_utf8_lossy(&body)
    );
    let resp: BulkPurgeResponse = decode(&body);
    assert_eq!(
        resp.purged_count, 3,
        "all three trashed docs should be purged"
    );
    assert_eq!(resp.skipped_count, 0);

    // Trash list must now be empty for this workspace — every doc
    // was hard-deleted, so neither the live nor the trash filter
    // turns them up.
    let (status, body) = send_get(
        &env.router,
        &format!("/v1/documents?workspace={ws_id}&trash=true"),
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let list: DocumentsListResponse = decode(&body);
    for id in [d1, d2, d3] {
        assert!(
            !list.documents.iter().any(|d| d.id == id),
            "purged doc {id} must not appear in trash list any more",
        );
    }
}

#[tokio::test]
async fn purge_skips_non_owner_silently() {
    // The handler's contract for "skips non-owner" is actually a
    // hard 403 when ANY returned row is owned by someone else — the
    // skip path is for missing/not-in-trash, not for permission
    // mismatches. We pin that behaviour here so a future change
    // can't silently slip into a partial purge.
    let env = make_env().await;
    let (_owner_a, token_a, ws_id) = workspace_for_owner(&env).await;

    // Owner A trashes one of their own docs.
    let owned = create_trashed_doc(&env, &token_a, ws_id, "owned-by-A").await;

    // Owner B is also in the workspace + has a trashed doc. We
    // seed B + their doc via SQL helpers so we can put B's id
    // straight into A's purge batch without driving the realistic
    // share-modal + member-add chain.
    let owner_b = seed_user(&env.state).await;
    seed_workspace_member(&env.state, ws_id, owner_b.id, "editor").await;
    let foreign_doc = seed_doc_in(&env.state, ws_id, owner_b.id).await;
    trash_doc(&env.state, foreign_doc).await;

    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/documents/bulk-purge",
        &BulkDocumentIdsRequest {
            document_ids: vec![owned, foreign_doc],
        },
        Some(&token_a),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::FORBIDDEN,
        "any non-owner doc in the batch must 403 the whole call; got {status}: {}",
        String::from_utf8_lossy(&body),
    );
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "forbidden");

    // Neither doc should have been purged — the transaction rolled
    // back when the handler returned the error.
    let (status, body) = send_get(
        &env.router,
        &format!("/v1/documents?workspace={ws_id}&trash=true"),
        Some(&token_a),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let list: DocumentsListResponse = decode(&body);
    assert!(
        list.documents.iter().any(|d| d.id == owned),
        "owned doc must still be in trash after the failed batch",
    );
    assert!(
        list.documents.iter().any(|d| d.id == foreign_doc),
        "foreign doc must still be in trash after the failed batch",
    );
}

#[tokio::test]
async fn purge_skips_not_in_trash() {
    let env = make_env().await;
    let (owner, token, ws_id) = workspace_for_owner(&env).await;

    // Live doc — never trashed. Should be silently skipped.
    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/documents",
        &CreateDocumentRequest {
            workspace_id: ws_id,
            project_id: None,
            name: "still-live".into(),
            draft: false,
            kind: None,
        },
        Some(&token),
    )
    .await;
    let live: DocumentResponse = decode(&body);

    // Trashed doc — should actually purge.
    let trashed = create_trashed_doc(&env, &token, ws_id, "trashed-then-purged").await;

    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/documents/bulk-purge",
        &BulkDocumentIdsRequest {
            document_ids: vec![live.id, trashed],
        },
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let resp: BulkPurgeResponse = decode(&body);
    assert_eq!(resp.purged_count, 1, "only the trashed doc was purged");
    assert_eq!(resp.skipped_count, 1, "the live doc was skipped");

    // The live doc must still exist and not be in trash.
    let (status, body) = send_get(
        &env.router,
        &format!("/v1/documents/{}", live.id),
        Some(&token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::OK,
        "live doc must survive the bulk-purge; got {status}: {}",
        String::from_utf8_lossy(&body),
    );
    let _ = owner.id; // keep binding alive
}

#[tokio::test]
async fn purge_skips_missing_ids() {
    let env = make_env().await;
    let (_owner, token, ws_id) = workspace_for_owner(&env).await;

    let trashed = create_trashed_doc(&env, &token, ws_id, "real-one").await;
    let phantom = uuid::Uuid::new_v4(); // never inserted

    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/documents/bulk-purge",
        &BulkDocumentIdsRequest {
            document_ids: vec![trashed, phantom],
        },
        Some(&token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::OK,
        "missing ids must be a silent skip, not an error; got {status}: {}",
        String::from_utf8_lossy(&body),
    );
    let resp: BulkPurgeResponse = decode(&body);
    assert_eq!(resp.purged_count, 1);
    assert_eq!(
        resp.skipped_count, 1,
        "phantom UUID should be counted in `skipped_count`",
    );
}

#[tokio::test]
async fn purge_empty_400() {
    let env = make_env().await;
    let (_owner, token, _ws_id) = workspace_for_owner(&env).await;

    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/documents/bulk-purge",
        &BulkDocumentIdsRequest {
            document_ids: vec![],
        },
        Some(&token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::BAD_REQUEST,
        "empty document_ids must 400; got {status}: {}",
        String::from_utf8_lossy(&body),
    );
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "bad_request");
}

#[tokio::test]
async fn purge_over_200_400() {
    let env = make_env().await;
    let (_owner, token, _ws_id) = workspace_for_owner(&env).await;

    // 201 UUIDs — they don't need to correspond to real rows; the
    // length check fires before the DB round-trip.
    let ids: Vec<uuid::Uuid> = (0..201).map(|_| uuid::Uuid::new_v4()).collect();
    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/documents/bulk-purge",
        &BulkDocumentIdsRequest { document_ids: ids },
        Some(&token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::BAD_REQUEST,
        "201-id batch must 400; got {status}: {}",
        String::from_utf8_lossy(&body),
    );
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "bad_request");
}
