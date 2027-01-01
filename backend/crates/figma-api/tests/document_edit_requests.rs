//! End-to-end API coverage for Figma-style "Ask to edit" requests.

mod common;

use axum::http::StatusCode;
use figma_protocol::rest::{
    DecideDocumentEditRequest, DocumentEditRequestResponse, DocumentEditRequestsListResponse,
    DocumentResponse, MyDocumentEditRequestResponse,
};

use crate::common::*;

#[tokio::test]
async fn viewer_can_request_deny_retry_and_upgrade_live_acl() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let editor = seed_user(&env.state).await;
    let viewer = seed_user(&env.state).await;
    let owner_token = login_user(&env.router, &owner).await.access_token;
    let editor_token = login_user(&env.router, &editor).await.access_token;
    let viewer_token = login_user(&env.router, &viewer).await.access_token;
    let workspace_id = seed_workspace_for(&env.state, owner.id).await;
    let document_id = seed_doc_in(&env.state, workspace_id, owner.id).await;

    sqlx::query(
        r#"
        INSERT INTO workspace_members (workspace_id, user_id, role)
        VALUES ($1, $2, 'editor'), ($1, $3, 'viewer')
        "#,
    )
    .bind(workspace_id)
    .bind(editor.id)
    .bind(viewer.id)
    .execute(&env.state.pg)
    .await
    .expect("seed editor + viewer memberships");

    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/documents/{document_id}/edit-requests"),
        &serde_json::json!({}),
        Some(&viewer_token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::CREATED,
        "{}",
        String::from_utf8_lossy(&body)
    );
    let first: DocumentEditRequestResponse = decode(&body);
    assert_eq!(first.status, "pending");
    assert_eq!(first.requester_user_id, viewer.id);

    // Duplicate toolbar clicks are idempotent and do not fan out another row.
    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/documents/{document_id}/edit-requests"),
        &serde_json::json!({}),
        Some(&viewer_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let duplicate: DocumentEditRequestResponse = decode(&body);
    assert_eq!(duplicate.id, first.id);

    let (status, body) = send_get(
        &env.router,
        &format!("/v1/documents/{document_id}/edit-requests"),
        Some(&editor_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let pending: DocumentEditRequestsListResponse = decode(&body);
    assert_eq!(pending.requests.len(), 1);

    let (status, _) = send_get(
        &env.router,
        &format!("/v1/documents/{document_id}/edit-requests"),
        Some(&viewer_token),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);

    let (status, body) = send_json(
        &env.router,
        "PATCH",
        &format!("/v1/documents/{document_id}/edit-requests/{}", first.id),
        &DecideDocumentEditRequest {
            action: "deny".into(),
        },
        Some(&editor_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{}", String::from_utf8_lossy(&body));
    let denied: DocumentEditRequestResponse = decode(&body);
    assert_eq!(denied.status, "denied");

    let (_, body) = send_get(
        &env.router,
        &format!("/v1/documents/{document_id}"),
        Some(&viewer_token),
    )
    .await;
    let doc: DocumentResponse = decode(&body);
    assert_eq!(doc.your_role.as_deref(), Some("viewer"));

    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/documents/{document_id}/edit-requests"),
        &serde_json::json!({}),
        Some(&viewer_token),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let second: DocumentEditRequestResponse = decode(&body);
    assert_ne!(second.id, first.id);

    let (status, body) = send_json(
        &env.router,
        "PATCH",
        &format!("/v1/documents/{document_id}/edit-requests/{}", second.id),
        &DecideDocumentEditRequest {
            action: "approve".into(),
        },
        Some(&owner_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{}", String::from_utf8_lossy(&body));
    let approved: DocumentEditRequestResponse = decode(&body);
    assert_eq!(approved.status, "approved");

    let (_, body) = send_get(
        &env.router,
        &format!("/v1/documents/{document_id}"),
        Some(&viewer_token),
    )
    .await;
    let doc: DocumentResponse = decode(&body);
    assert_eq!(doc.your_role.as_deref(), Some("editor"));

    let (_, body) = send_get(
        &env.router,
        &format!("/v1/documents/{document_id}/edit-requests/mine"),
        Some(&viewer_token),
    )
    .await;
    let mine: MyDocumentEditRequestResponse = decode(&body);
    assert_eq!(mine.request.expect("latest request").status, "approved");

    let pending_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM document_edit_requests WHERE document_id = $1 AND status = 'pending'",
    )
    .bind(document_id)
    .fetch_one(&env.state.pg)
    .await
    .expect("count pending requests");
    assert_eq!(pending_count, 0);

    let notification_count: i64 = sqlx::query_scalar(
        r#"
        SELECT COUNT(*)
        FROM notifications
        WHERE document_id = $1
          AND kind IN (
              'document_edit_requested',
              'document_edit_request_approved',
              'document_edit_request_denied'
          )
        "#,
    )
    .bind(document_id)
    .fetch_one(&env.state.pg)
    .await
    .expect("count request notifications");
    assert!(
        notification_count >= 4,
        "owner/editor requests plus two decisions"
    );

    let durable_events: i64 = sqlx::query_scalar(
        r#"
        SELECT COUNT(*)
        FROM realtime_event_outbox
        WHERE subject = $1
          AND payload->>'kind' IN ('edit_request_created', 'edit_request_resolved')
        "#,
    )
    .bind(format!("events.documents.{document_id}"))
    .fetch_one(&env.state.pg)
    .await
    .expect("count durable request events");
    assert_eq!(durable_events, 4);
}
