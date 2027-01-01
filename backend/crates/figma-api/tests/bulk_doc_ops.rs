//! Integration tests for the M14.x bulk-document handlers used by
//! the files-page multi-select UI:
//!   - `POST /v1/documents/bulk-trash`
//!   - `POST /v1/documents/bulk-restore`
//!   - `POST /v1/documents/bulk-move`
//!
//! All three share a permission walk (`bulk_doc_permission_walk`)
//! that resolves every doc's workspace, requires Editor+ in each,
//! and rejects cross-workspace project moves. The tests below
//! lock in those guarantees plus the response-counting contract
//! (`trashed_count` / `skipped_count` / `moved_count`).

mod common;

use axum::http::StatusCode;
use figma_protocol::rest::{
    BulkDocumentIdsRequest, BulkMoveRequest, BulkMoveResponse, BulkRestoreResponse,
    BulkTrashResponse, CreateDocumentRequest, CreateProjectRequest, CreateWorkspaceRequest,
    DocumentResponse, DocumentsListResponse, ErrorResponse, ProjectResponse, WorkspaceResponse,
};

use crate::common::*;

/// Spin up a fresh workspace owned by the seeded user and return
/// its id + the user's access token. The owner role automatically
/// satisfies the Editor+ check the bulk handlers enforce.
async fn workspace_for_owner(env: &TestEnv) -> (SeededUser, String, uuid::Uuid) {
    let owner = seed_user(&env.state).await;
    let token = login_user(&env.router, &owner).await.access_token;
    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest {
            name: "Bulk Ops WS".into(),
        },
        Some(&token),
    )
    .await;
    let ws: WorkspaceResponse = decode(&body);
    (owner, token, ws.id)
}

/// Create a regular (non-draft) document in the given workspace and
/// return its id. Uses the public API so audit + plan-limit logic
/// fires the same way the bulk handlers expect at read time.
async fn create_doc(
    env: &TestEnv,
    token: &str,
    workspace_id: uuid::Uuid,
    name: &str,
) -> uuid::Uuid {
    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/documents",
        &CreateDocumentRequest {
            workspace_id,
            project_id: None,
            name: name.into(),
            draft: false,
            kind: None,
        },
        Some(token),
    )
    .await;
    let doc: DocumentResponse = decode(&body);
    doc.id
}

#[tokio::test]
async fn bulk_trash_marks_all_provided_ids() {
    let env = make_env().await;
    let (_owner, token, ws_id) = workspace_for_owner(&env).await;

    let d1 = create_doc(&env, &token, ws_id, "doc-1").await;
    let d2 = create_doc(&env, &token, ws_id, "doc-2").await;
    let d3 = create_doc(&env, &token, ws_id, "doc-3").await;

    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/documents/bulk-trash",
        &BulkDocumentIdsRequest {
            document_ids: vec![d1, d2, d3],
        },
        Some(&token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::OK,
        "bulk-trash failed: {}",
        String::from_utf8_lossy(&body)
    );
    let resp: BulkTrashResponse = decode(&body);
    assert_eq!(resp.trashed_count, 3, "all three docs should be flipped");
    assert_eq!(resp.skipped_count, 0);

    // The `?trash=true` filter surfaces soft-deleted docs only. All
    // three should appear there now.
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
            list.documents.iter().any(|d| d.id == id),
            "doc {id} missing from trash list",
        );
    }
}

#[tokio::test]
async fn bulk_trash_skips_already_trashed() {
    let env = make_env().await;
    let (_owner, token, ws_id) = workspace_for_owner(&env).await;

    let d1 = create_doc(&env, &token, ws_id, "doc-1").await;
    let d2 = create_doc(&env, &token, ws_id, "doc-2").await;
    let d3 = create_doc(&env, &token, ws_id, "doc-3").await;

    // Pre-trash d1 via DELETE so the second bulk call hits it with
    // a non-NULL `deleted_at`. The UPDATE's `WHERE deleted_at IS
    // NULL` guard then no-ops it and increments skipped_count.
    let (status, _) = send_delete(&env.router, &format!("/v1/documents/{d1}"), Some(&token)).await;
    assert_eq!(status, StatusCode::NO_CONTENT);

    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/documents/bulk-trash",
        &BulkDocumentIdsRequest {
            document_ids: vec![d1, d2, d3],
        },
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let resp: BulkTrashResponse = decode(&body);
    assert_eq!(resp.trashed_count, 2, "two newly-trashed");
    assert_eq!(resp.skipped_count, 1, "d1 already trashed");
}

#[tokio::test]
async fn bulk_restore_reverses_trash() {
    let env = make_env().await;
    let (_owner, token, ws_id) = workspace_for_owner(&env).await;

    let d1 = create_doc(&env, &token, ws_id, "doc-1").await;
    let d2 = create_doc(&env, &token, ws_id, "doc-2").await;
    let d3 = create_doc(&env, &token, ws_id, "doc-3").await;

    // Trash all three.
    let (status, _) = send_json(
        &env.router,
        "POST",
        "/v1/documents/bulk-trash",
        &BulkDocumentIdsRequest {
            document_ids: vec![d1, d2, d3],
        },
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);

    // Restore them.
    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/documents/bulk-restore",
        &BulkDocumentIdsRequest {
            document_ids: vec![d1, d2, d3],
        },
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let resp: BulkRestoreResponse = decode(&body);
    assert_eq!(resp.restored_count, 3);
    assert_eq!(resp.skipped_count, 0);

    // Live list (no `trash=true`) must surface all three again.
    let (status, body) = send_get(
        &env.router,
        &format!("/v1/documents?workspace={ws_id}"),
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let list: DocumentsListResponse = decode(&body);
    for id in [d1, d2, d3] {
        assert!(
            list.documents.iter().any(|d| d.id == id),
            "doc {id} missing from live list after restore",
        );
    }
}

#[tokio::test]
async fn bulk_move_to_project_succeeds() {
    let env = make_env().await;
    let (_owner, token, ws_id) = workspace_for_owner(&env).await;

    let d1 = create_doc(&env, &token, ws_id, "doc-1").await;
    let d2 = create_doc(&env, &token, ws_id, "doc-2").await;

    // Create a project in the same workspace; the bulk-move target.
    let (_, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{ws_id}/projects"),
        &CreateProjectRequest {
            name: "Target Project".into(),
        },
        Some(&token),
    )
    .await;
    let project: ProjectResponse = decode(&body);

    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/documents/bulk-move",
        &BulkMoveRequest {
            document_ids: vec![d1, d2],
            project_id: Some(project.id),
        },
        Some(&token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::OK,
        "bulk-move failed: {}",
        String::from_utf8_lossy(&body)
    );
    let resp: BulkMoveResponse = decode(&body);
    assert_eq!(resp.moved_count, 2);

    // Filtering by `?project=` shows both docs under their new home.
    let (status, body) = send_get(
        &env.router,
        &format!("/v1/documents?workspace={ws_id}&project={}", project.id),
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let list: DocumentsListResponse = decode(&body);
    assert!(list.documents.iter().any(|d| d.id == d1));
    assert!(list.documents.iter().any(|d| d.id == d2));
    // Each entry's `project_id` should also have been flipped.
    for doc in &list.documents {
        if doc.id == d1 || doc.id == d2 {
            assert_eq!(doc.project_id, Some(project.id));
        }
    }
}

#[tokio::test]
async fn bulk_move_to_drafts() {
    let env = make_env().await;
    let (_owner, token, ws_id) = workspace_for_owner(&env).await;

    // Make a project, plant two docs in it, then bulk-move them
    // back to drafts (project_id=None).
    let (_, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{ws_id}/projects"),
        &CreateProjectRequest {
            name: "Source Project".into(),
        },
        Some(&token),
    )
    .await;
    let project: ProjectResponse = decode(&body);

    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/documents",
        &CreateDocumentRequest {
            workspace_id: ws_id,
            project_id: Some(project.id),
            name: "in-project-1".into(),
            draft: false,
            kind: None,
        },
        Some(&token),
    )
    .await;
    let d1: DocumentResponse = decode(&body);
    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/documents",
        &CreateDocumentRequest {
            workspace_id: ws_id,
            project_id: Some(project.id),
            name: "in-project-2".into(),
            draft: false,
            kind: None,
        },
        Some(&token),
    )
    .await;
    let d2: DocumentResponse = decode(&body);

    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/documents/bulk-move",
        &BulkMoveRequest {
            document_ids: vec![d1.id, d2.id],
            project_id: None,
        },
        Some(&token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::OK,
        "bulk-move-to-drafts failed: {}",
        String::from_utf8_lossy(&body)
    );
    let resp: BulkMoveResponse = decode(&body);
    assert_eq!(resp.moved_count, 2);

    // Re-fetch and confirm `project_id` is now NULL on each row.
    let (status, body) = send_get(
        &env.router,
        &format!("/v1/documents/{}", d1.id),
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let d1_refresh: DocumentResponse = decode(&body);
    assert_eq!(
        d1_refresh.project_id, None,
        "d1.project_id should be NULL after move-to-drafts",
    );
    let (_, body) = send_get(
        &env.router,
        &format!("/v1/documents/{}", d2.id),
        Some(&token),
    )
    .await;
    let d2_refresh: DocumentResponse = decode(&body);
    assert_eq!(d2_refresh.project_id, None);
}

#[tokio::test]
async fn bulk_move_rejects_cross_workspace_project() {
    let env = make_env().await;
    let (owner, token, ws_a) = workspace_for_owner(&env).await;

    // Spin up a second workspace owned by the same user — we need
    // membership on BOTH to get past the editor walk on the source
    // doc; cross-workspace validation runs separately at project
    // lookup time and is what we want to assert here.
    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest {
            name: "Workspace B".into(),
        },
        Some(&token),
    )
    .await;
    let ws_b: WorkspaceResponse = decode(&body);
    let ws_b_id = ws_b.id;

    // Doc lives in workspace A.
    let doc_in_a = create_doc(&env, &token, ws_a, "from-A").await;

    // Project lives in workspace B.
    let (_, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{ws_b_id}/projects"),
        &CreateProjectRequest {
            name: "Foreign Project".into(),
        },
        Some(&token),
    )
    .await;
    let project_b: ProjectResponse = decode(&body);

    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/documents/bulk-move",
        &BulkMoveRequest {
            document_ids: vec![doc_in_a],
            project_id: Some(project_b.id),
        },
        Some(&token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::BAD_REQUEST,
        "expected 400 for cross-workspace move; body: {}",
        String::from_utf8_lossy(&body)
    );
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "bad_request");
    // Sanity: owner reference kept alive so the borrow doesn't drop
    // before assertions read its id (no-op assert).
    let _ = owner.id;
}

#[tokio::test]
async fn bulk_op_requires_editor_role() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let viewer = seed_user(&env.state).await;
    let owner_token = login_user(&env.router, &owner).await.access_token;
    let viewer_token = login_user(&env.router, &viewer).await.access_token;

    // Owner makes the workspace + doc.
    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest {
            name: "Viewer Reject WS".into(),
        },
        Some(&owner_token),
    )
    .await;
    let ws: WorkspaceResponse = decode(&body);
    let doc_id = create_doc(&env, &owner_token, ws.id, "owned").await;

    // Add the second user as a Viewer — has workspace access but
    // not the Editor+ floor the bulk handlers require.
    let (status, _) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{}/members", ws.id),
        &figma_protocol::rest::AddMemberRequest {
            user_id: viewer.id,
            role: "viewer".into(),
        },
        Some(&owner_token),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);

    // Viewer attempts bulk-trash and must be rejected with 403.
    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/documents/bulk-trash",
        &BulkDocumentIdsRequest {
            document_ids: vec![doc_id],
        },
        Some(&viewer_token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::FORBIDDEN,
        "expected viewer to be blocked; body: {}",
        String::from_utf8_lossy(&body)
    );
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "forbidden");
}
