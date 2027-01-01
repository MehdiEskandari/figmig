//! Integration tests for the M14.x version-history surface:
//!   - `GET    /v1/documents/{id}/versions`
//!   - `GET    /v1/documents/{id}/versions/{snapshot_seq}/preview`
//!   - `POST   /v1/documents/{id}/versions/{snapshot_seq}/restore`
//!
//! Snapshots are normally written by the realtime crate's rollup
//! pipeline (zstd-wrapped Yrs update → S3 → `document_snapshots`
//! row). Tests insert rows directly via `seed_document_snapshot`; the preview
//! case additionally uses the local MinIO service to prove that every page's
//! immutable bytes are returned at the requested document revision.

mod common;

use axum::http::StatusCode;
use base64::Engine as _;
use figma_api::build_router;
use figma_crdt::{DocStore, S3PgDocStore};
use figma_protocol::rest::{
    DocumentVersionEntry, DocumentVersionPreviewResponse, DocumentVersionsResponse, ErrorResponse,
    RestoreVersionResponse,
};
use figma_storage::s3::{self, S3Client, S3Config};
use uuid::Uuid;
use yrs::updates::decoder::Decode;
use yrs::{Doc, GetString, ReadTxn, StateVector, Text, Transact, Update, WriteTxn};

use crate::common::*;

async fn attach_test_s3(env: &mut TestEnv) -> S3Client {
    let client = s3::connect(&S3Config {
        endpoint: Some(
            std::env::var("S3_ENDPOINT").unwrap_or_else(|_| "http://127.0.0.1:9000".to_owned()),
        ),
        region: std::env::var("S3_REGION").unwrap_or_else(|_| "us-east-1".to_owned()),
        access_key_id: std::env::var("AWS_ACCESS_KEY_ID").unwrap_or_else(|_| "figma".to_owned()),
        secret_access_key: std::env::var("AWS_SECRET_ACCESS_KEY")
            .unwrap_or_else(|_| "figmadev123".to_owned()),
        force_path_style: true,
        bucket_docs: std::env::var("S3_BUCKET_DOCS").unwrap_or_else(|_| "figma-docs".to_owned()),
        bucket_exports: std::env::var("S3_BUCKET_EXPORTS")
            .unwrap_or_else(|_| "figma-exports".to_owned()),
        bucket_imports: std::env::var("S3_BUCKET_IMPORTS")
            .unwrap_or_else(|_| "figma-imports".to_owned()),
    });
    s3::ensure_bucket(&client, "figma-docs")
        .await
        .expect("ensure test document bucket");
    env.state.s3 = Some(client.clone());
    env.router = build_router(env.state.clone());
    client
}

#[tokio::test]
async fn list_versions_returns_recent_snapshots() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let owner_token = login_user(&env.router, &owner).await.access_token;
    let ws_id = seed_workspace_for(&env.state, owner.id).await;
    let doc_id = seed_doc_in(&env.state, ws_id, owner.id).await;

    // Two snapshot rows on the same page — the handler returns rows
    // ordered by snapshot_seq DESC.
    seed_document_snapshot(&env.state, doc_id, "page-1", 1, "snap/1.zst", 128).await;
    seed_document_snapshot(&env.state, doc_id, "page-1", 2, "snap/2.zst", 256).await;

    let (status, body) = send_get(
        &env.router,
        &format!("/v1/documents/{doc_id}/versions"),
        Some(&owner_token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::OK,
        "list failed: {}",
        String::from_utf8_lossy(&body)
    );
    let resp: DocumentVersionsResponse = decode(&body);
    assert!(
        resp.versions.len() >= 2,
        "expected at least 2 seeded snapshots, got {}",
        resp.versions.len()
    );
    // Newest first.
    assert!(
        resp.versions[0].snapshot_seq >= resp.versions[1].snapshot_seq,
        "versions must be ordered newest first: {:?}",
        resp.versions
            .iter()
            .map(|v| v.snapshot_seq)
            .collect::<Vec<_>>(),
    );
    let head = resp
        .versions
        .iter()
        .find(|v| v.snapshot_seq == 2)
        .expect("seq=2 row present");
    assert_eq!(head.page_id, "page-1");
    assert_eq!(head.byte_size, 256);
    // Synthetic id from (doc_id, page_id, snapshot_seq) is stable.
    assert!(!head.id.is_nil());
}

#[tokio::test]
async fn preview_version_returns_every_page_at_the_requested_revision() {
    let mut env = make_env().await;
    let s3 = attach_test_s3(&mut env).await;
    let owner = seed_user(&env.state).await;
    let token = login_user(&env.router, &owner).await.access_token;
    let workspace_id = seed_workspace_for(&env.state, owner.id).await;
    let document_id = seed_doc_in(&env.state, workspace_id, owner.id).await;
    let key_a1 = format!("test/{document_id}/page-a-1.zst");
    let key_a2 = format!("test/{document_id}/page-a-2.zst");
    let key_b1 = format!("test/{document_id}/page-b-1.zst");
    for (key, bytes) in [
        (&key_a1, b"page-a-old".as_slice()),
        (&key_a2, b"page-a-new".as_slice()),
        (&key_b1, b"page-b-old".as_slice()),
    ] {
        s3::put_object(&s3, "figma-docs", key, bytes.to_vec())
            .await
            .expect("put preview fixture");
    }
    seed_document_snapshot(&env.state, document_id, "page-a", 1, &key_a1, 10).await;
    seed_document_snapshot(&env.state, document_id, "page-b", 1, &key_b1, 10).await;
    seed_document_snapshot(&env.state, document_id, "page-a", 2, &key_a2, 10).await;

    let (status, body) = send_get(
        &env.router,
        &format!("/v1/documents/{document_id}/versions/2/preview"),
        Some(&token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::OK,
        "preview failed: {}",
        String::from_utf8_lossy(&body)
    );
    let preview: DocumentVersionPreviewResponse = decode(&body);
    assert_eq!(preview.document_id, document_id);
    assert_eq!(preview.snapshot_seq, 2);
    assert_eq!(preview.pages.len(), 2);
    let page_a = preview
        .pages
        .iter()
        .find(|page| page.page_id == "page-a")
        .expect("page-a preview");
    assert_eq!(page_a.source_snapshot_seq, 2);
    assert_eq!(
        base64::engine::general_purpose::STANDARD
            .decode(&page_a.update_base64)
            .expect("decode page-a"),
        b"page-a-new"
    );
    let page_b = preview
        .pages
        .iter()
        .find(|page| page.page_id == "page-b")
        .expect("page-b preview");
    assert_eq!(page_b.source_snapshot_seq, 1);
    assert_eq!(
        base64::engine::general_purpose::STANDARD
            .decode(&page_b.update_base64)
            .expect("decode page-b"),
        b"page-b-old"
    );
}

#[tokio::test]
async fn named_version_create_retry_edit_and_list_are_server_owned() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let token = login_user(&env.router, &owner).await.access_token;
    let workspace_id = seed_workspace_for(&env.state, owner.id).await;
    let document_id = seed_doc_in(&env.state, workspace_id, owner.id).await;
    seed_document_snapshot(
        &env.state,
        document_id,
        "page-a",
        1,
        "snap/named-a.zst",
        100,
    )
    .await;
    seed_document_snapshot(&env.state, document_id, "page-b", 1, "snap/named-b.zst", 50).await;
    let operation_id = Uuid::now_v7();
    let create_body = serde_json::json!({
        "title": "Before launch",
        "description": "Approved baseline",
        "expected_head_seq": 1,
        "operation_id": operation_id,
    });
    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/documents/{document_id}/versions"),
        &create_body,
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let named: DocumentVersionEntry = decode(&body);
    assert_eq!(named.snapshot_seq, 2);
    assert_eq!(named.page_ids, vec!["page-a", "page-b"]);
    assert_eq!(named.byte_size, 150);
    assert_eq!(named.kind.as_deref(), Some("named"));
    assert_eq!(named.label.as_deref(), Some("Before launch"));
    assert_eq!(named.description.as_deref(), Some("Approved baseline"));
    assert_eq!(named.source_snapshot_seq, Some(1));
    assert_eq!(named.operation_id, Some(operation_id));

    // The original expected head is stale after creation, but a retry with the
    // same key must recover seq=2 and not append another event/checkpoint.
    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/documents/{document_id}/versions"),
        &create_body,
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let retry: DocumentVersionEntry = decode(&body);
    assert_eq!(retry.snapshot_seq, 2);
    let named_events: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM document_version_events WHERE document_id=$1 AND operation_id=$2 AND kind='named'",
    )
    .bind(document_id)
    .bind(operation_id)
    .fetch_one(&env.state.pg)
    .await
    .expect("count named events");
    assert_eq!(named_events, 1);

    let (status, body) = send_json(
        &env.router,
        "PATCH",
        &format!("/v1/documents/{document_id}/versions/2"),
        &serde_json::json!({
            "title": "Launch baseline",
            "description": "Final description",
        }),
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let edited: DocumentVersionEntry = decode(&body);
    assert_eq!(edited.label.as_deref(), Some("Launch baseline"));
    assert_eq!(edited.description.as_deref(), Some("Final description"));

    let (status, body) = send_json(
        &env.router,
        "PATCH",
        &format!("/v1/documents/{document_id}/versions/2"),
        &serde_json::json!({ "description": null }),
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let cleared: DocumentVersionEntry = decode(&body);
    assert_eq!(cleared.label.as_deref(), Some("Launch baseline"));
    assert!(cleared.description.is_none());

    let (status, body) = send_get(
        &env.router,
        &format!("/v1/documents/{document_id}/versions"),
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let versions: DocumentVersionsResponse = decode(&body);
    let listed = versions
        .versions
        .iter()
        .find(|version| version.snapshot_seq == 2)
        .expect("named version in grouped list");
    assert_eq!(listed.label.as_deref(), Some("Launch baseline"));
    assert_eq!(listed.kind.as_deref(), Some("named"));
    assert!(listed.description.is_none());

    let (status, _) = send_json(
        &env.router,
        "POST",
        &format!("/v1/documents/{document_id}/versions"),
        &serde_json::json!({
            "title": "Stale new version",
            "expected_head_seq": 1,
            "operation_id": Uuid::now_v7(),
        }),
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
}

#[tokio::test]
async fn fresh_blank_document_materializes_a_real_named_checkpoint() {
    let mut env = make_env().await;
    attach_test_s3(&mut env).await;
    let owner = seed_user(&env.state).await;
    let token = login_user(&env.router, &owner).await.access_token;
    let workspace_id = seed_workspace_for(&env.state, owner.id).await;
    let document_id = seed_doc_in(&env.state, workspace_id, owner.id).await;

    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/documents/{document_id}/versions"),
        &serde_json::json!({
            "title": "Blank baseline",
            "expected_head_seq": 0,
            "operation_id": Uuid::now_v7(),
        }),
        Some(&token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::CREATED,
        "fresh named version failed: {}",
        String::from_utf8_lossy(&body),
    );
    let named: DocumentVersionEntry = decode(&body);
    assert_eq!(named.snapshot_seq, 2);
    assert_eq!(named.source_snapshot_seq, Some(1));
    assert_eq!(named.page_ids, vec!["page-1"]);
    assert_eq!(named.created_by_user_id, Some(owner.id));
    assert_eq!(named.created_by_display_name.as_deref(), Some("Test User"));

    let rows: Vec<(i64, String, Option<String>)> = sqlx::query_as(
        r#"SELECT e.snapshot_seq,e.kind,u.display_name
           FROM document_version_events e
           LEFT JOIN users u ON u.id=e.actor_user_id
           WHERE e.document_id=$1 ORDER BY e.snapshot_seq"#,
    )
    .bind(document_id)
    .fetch_all(&env.state.pg)
    .await
    .expect("read materialized history events");
    assert_eq!(
        rows,
        vec![
            (1, "autosave".to_owned(), Some("Test User".to_owned())),
            (2, "named".to_owned(), Some("Test User".to_owned())),
        ],
    );
    let heads: (i64, i64) =
        sqlx::query_as("SELECT latest_update_seq,latest_snapshot_seq FROM documents WHERE id=$1")
            .bind(document_id)
            .fetch_one(&env.state.pg)
            .await
            .expect("read blank history heads");
    assert_eq!(heads, (2, 2));
}

#[tokio::test]
async fn named_version_captures_unsnapshotted_yjs_head_and_reserves_future_sequences() {
    let mut env = make_env().await;
    let s3 = attach_test_s3(&mut env).await;
    let owner = seed_user(&env.state).await;
    let token = login_user(&env.router, &owner).await.access_token;
    let workspace_id = seed_workspace_for(&env.state, owner.id).await;
    let document_id = seed_doc_in(&env.state, workspace_id, owner.id).await;
    let store = S3PgDocStore::new(
        env.state.pg.clone(),
        s3,
        env.state.redis.clone(),
        "figma-docs".to_owned(),
    );
    let update = {
        let doc = Doc::new();
        let mut txn = doc.transact_mut();
        txn.get_or_insert_text("text")
            .insert(&mut txn, 0, "fresh content");
        drop(txn);
        let encoded = doc
            .transact()
            .encode_state_as_update_v2(&StateVector::default());
        encoded
    };
    let appended = store
        .append_update(workspace_id, document_id, "page-1", 41, 1, &update)
        .await
        .expect("append fresh unsnapshotted update");
    assert_eq!(appended.batch_seq, 1);

    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/documents/{document_id}/versions"),
        &serde_json::json!({
            "title": "Captured head",
            "expected_head_seq": 0,
            "operation_id": Uuid::now_v7(),
        }),
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let named: DocumentVersionEntry = decode(&body);
    assert_eq!(named.snapshot_seq, 2);
    assert_eq!(named.source_snapshot_seq, Some(1));

    let (status, body) = send_get(
        &env.router,
        &format!(
            "/v1/documents/{document_id}/versions/{}/preview",
            named.snapshot_seq
        ),
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let preview: DocumentVersionPreviewResponse = decode(&body);
    let compressed = base64::engine::general_purpose::STANDARD
        .decode(&preview.pages[0].update_base64)
        .expect("decode snapshot base64");
    let encoded = zstd::decode_all(compressed.as_slice()).expect("decompress snapshot");
    let restored = Doc::new();
    restored
        .transact_mut()
        .apply_update(Update::decode_v2(&encoded).expect("decode Yjs snapshot"))
        .expect("apply Yjs snapshot");
    let restored_txn = restored.transact();
    assert_eq!(
        restored_txn
            .get_text("text")
            .expect("restored text type")
            .get_string(&restored_txn),
        "fresh content",
    );
    drop(restored_txn);

    let next_update = {
        let doc = Doc::new();
        let encoded = doc
            .transact()
            .encode_state_as_update_v2(&StateVector::default());
        encoded
    };
    let appended_after_history = store
        .append_update(workspace_id, document_id, "page-1", 42, 1, &next_update)
        .await
        .expect("append after named checkpoint");
    assert_eq!(appended_after_history.batch_seq, 3);
}

#[tokio::test]
async fn restore_version_appends_paired_document_checkpoints_and_is_idempotent() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let owner_token = login_user(&env.router, &owner).await.access_token;
    let ws_id = seed_workspace_for(&env.state, owner.id).await;
    let doc_id = seed_doc_in(&env.state, ws_id, owner.id).await;

    // Two pages at seq=1 establish the historical document version. Page 1
    // advances independently at seq=2, so the restore must reconstruct every
    // page at the requested revision rather than copying one arbitrary row.
    seed_document_snapshot(&env.state, doc_id, "page-1", 1, "snap/1.zst", 100).await;
    seed_document_snapshot(&env.state, doc_id, "page-2", 1, "snap/page-2.zst", 50).await;
    seed_document_snapshot(&env.state, doc_id, "page-1", 2, "snap/2.zst", 200).await;

    // Baseline count.
    let (_, body) = send_get(
        &env.router,
        &format!("/v1/documents/{doc_id}/versions"),
        Some(&owner_token),
    )
    .await;
    let before: DocumentVersionsResponse = decode(&body);
    let before_count = before.versions.len();
    let max_seq_before = before
        .versions
        .iter()
        .map(|v| v.snapshot_seq)
        .max()
        .expect("at least one version seeded");

    // Restore the older snapshot (seq=1) with both the optimistic revision
    // fence and a stable client retry key.
    let operation_id = Uuid::now_v7();
    let restore_body = serde_json::json!({
        "expected_head_seq": 2,
        "operation_id": operation_id,
    });
    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/documents/{doc_id}/versions/1/restore"),
        &restore_body,
        Some(&owner_token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::OK,
        "restore failed: {}",
        String::from_utf8_lossy(&body)
    );
    let restored: RestoreVersionResponse = decode(&body);
    // The paired "before" and "restored" checkpoints must both beat every
    // existing snapshot_seq and represent all pages.
    assert_eq!(
        restored.before_restore_version.snapshot_seq,
        max_seq_before + 1
    );
    assert!(
        restored.version.snapshot_seq > max_seq_before,
        "restored snapshot_seq {} must beat pre-restore max {}",
        restored.version.snapshot_seq,
        max_seq_before,
    );
    assert_eq!(restored.previous_head_seq, 2);
    assert_eq!(restored.restored_head_seq, restored.version.snapshot_seq);
    assert_eq!(restored.operation_id, operation_id);
    assert!(restored.reload_required);
    assert_eq!(
        restored.before_restore_version.page_ids,
        vec!["page-1", "page-2"]
    );
    assert_eq!(restored.before_restore_version.byte_size, 250);
    assert_eq!(restored.version.page_ids, vec!["page-1", "page-2"]);
    // Historical bytes are referenced immutably; the server does not rewrite
    // object storage during restore.
    assert_eq!(restored.version.page_id, "page-1");
    assert_eq!(restored.version.byte_size, 150);
    assert_eq!(
        restored.version.created_by_display_name.as_deref(),
        Some("Test User")
    );
    assert_eq!(
        restored
            .before_restore_version
            .created_by_display_name
            .as_deref(),
        Some("Test User")
    );

    // The grouped list exposes both checkpoint reasons, not one row per page.
    let (status, body) = send_get(
        &env.router,
        &format!("/v1/documents/{doc_id}/versions"),
        Some(&owner_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let after: DocumentVersionsResponse = decode(&body);
    assert_eq!(
        after.versions.len(),
        before_count + 2,
        "exactly two document-level checkpoints should be appended on restore",
    );
    assert!(
        after
            .versions
            .iter()
            .any(|v| v.snapshot_seq == restored.version.snapshot_seq),
        "newly-restored row missing from version list",
    );

    // documents.latest_snapshot_seq must reflect the new HEAD — the
    // realtime loader picks the max, so this column is the contract
    // we owe peers reconnecting after a restore.
    let row: (i64, i64) =
        sqlx::query_as("SELECT latest_snapshot_seq,latest_update_seq FROM documents WHERE id=$1")
            .bind(doc_id)
            .fetch_one(&env.state.pg)
            .await
            .expect("read documents row");
    assert_eq!(
        row.0, restored.version.snapshot_seq,
        "latest_snapshot_seq must be GREATEST(prev, new_seq)",
    );
    assert_eq!(
        row.1, restored.version.snapshot_seq,
        "latest_update_seq must reserve history checkpoint sequences",
    );

    // A network retry carries the now-stale original expected head. The stable
    // operation id must recover the first success without appending rows.
    let (status, retry_body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/documents/{doc_id}/versions/1/restore"),
        &restore_body,
        Some(&owner_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let retry: RestoreVersionResponse = decode(&retry_body);
    assert_eq!(retry.operation_id, operation_id);
    assert_eq!(
        retry.version.created_by_display_name.as_deref(),
        Some("Test User")
    );
    assert_eq!(
        retry.before_restore_version.snapshot_seq,
        max_seq_before + 1
    );
    assert_eq!(retry.restored_head_seq, restored.restored_head_seq);
    let event_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM document_version_events WHERE document_id=$1 AND operation_id=$2",
    )
    .bind(doc_id)
    .bind(operation_id)
    .fetch_one(&env.state.pg)
    .await
    .expect("count restore events");
    assert_eq!(
        event_count, 2,
        "retry must not append another checkpoint pair"
    );
}

#[tokio::test]
async fn restore_rejects_a_stale_history_head_without_writing() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let owner_token = login_user(&env.router, &owner).await.access_token;
    let ws_id = seed_workspace_for(&env.state, owner.id).await;
    let doc_id = seed_doc_in(&env.state, ws_id, owner.id).await;
    seed_document_snapshot(&env.state, doc_id, "page-1", 1, "snap/1.zst", 100).await;
    seed_document_snapshot(&env.state, doc_id, "page-1", 2, "snap/2.zst", 200).await;

    let operation_id = Uuid::now_v7();
    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/documents/{doc_id}/versions/1/restore"),
        &serde_json::json!({
            "expected_head_seq": 1,
            "operation_id": operation_id,
        }),
        Some(&owner_token),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "conflict");
    let event_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM document_version_events WHERE document_id=$1 AND operation_id=$2",
    )
    .bind(doc_id)
    .bind(operation_id)
    .fetch_one(&env.state.pg)
    .await
    .expect("count stale restore events");
    assert_eq!(event_count, 0);
}

#[tokio::test]
async fn restore_missing_snapshot_seq_returns_404() {
    // Defensive check on the restore endpoint — points at a snapshot
    // sequence that doesn't exist. Not in the original brief, but
    // covers a regression class the list/restore tests above can't
    // observe (missing-row branch in the SELECT).
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let owner_token = login_user(&env.router, &owner).await.access_token;
    let ws_id = seed_workspace_for(&env.state, owner.id).await;
    let doc_id = seed_doc_in(&env.state, ws_id, owner.id).await;

    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/documents/{doc_id}/versions/999/restore"),
        &serde_json::json!({}),
        Some(&owner_token),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "not_found");
}
