//! Integration tests for the M0+ outbound webhook registry:
//!   - `GET    /v1/workspaces/{id}/webhooks`
//!   - `POST   /v1/workspaces/{id}/webhooks`
//!   - `PATCH  /v1/workspaces/{id}/webhooks/{webhook_id}`
//!   - `DELETE /v1/workspaces/{id}/webhooks/{webhook_id}`
//!
//! Admin-only across the board. The HMAC signing `secret` is
//! returned exactly once in the create response and redacted from
//! every list / patch response — the `WebhookEntry` shape simply
//! has no `secret` field, so a successful decode of the list
//! response is itself the contract.

mod common;

use axum::http::StatusCode;
use figma_protocol::rest::{
    AddMemberRequest, CreateWorkspaceRequest, ErrorResponse, WebhookCreateRequest,
    WebhookCreateResponse, WebhookUpdateRequest, WebhooksListResponse, WorkspaceResponse,
};

use crate::common::*;

/// Spin up a workspace owned by a freshly-seeded user — owner role
/// satisfies the Admin+ floor every webhook endpoint enforces.
async fn fixture_owner_with_ws(env: &TestEnv) -> (SeededUser, String, uuid::Uuid) {
    let owner = seed_user(&env.state).await;
    let token = login_user(&env.router, &owner).await.access_token;
    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest {
            name: "Webhooks Test WS".into(),
        },
        Some(&token),
    )
    .await;
    let ws: WorkspaceResponse = decode(&body);
    (owner, token, ws.id)
}

/// Build a unique target URL so two concurrent tests don't both
/// register against the same hostname (cosmetic — there's no DB
/// uniqueness constraint on url, but the audit log carries the
/// URL string so distinct URLs makes failure triage easier).
fn fresh_target_url() -> String {
    format!("https://hooks.figma-test.local/{}", uuid::Uuid::new_v4())
}

#[tokio::test]
async fn create_webhook_returns_secret_once() {
    let env = make_env().await;
    let (_owner, token, ws_id) = fixture_owner_with_ws(&env).await;

    let url = fresh_target_url();
    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{ws_id}/webhooks"),
        &WebhookCreateRequest {
            url: url.clone(),
            events: Some(vec!["member.added".into(), "workspace.created".into()]),
        },
        Some(&token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::CREATED,
        "create failed: {}",
        String::from_utf8_lossy(&body),
    );
    let created: WebhookCreateResponse = decode(&body);
    // 32 random bytes hex-encoded → 64 hex chars per spec.
    assert_eq!(
        created.secret.len(),
        64,
        "secret should be 64 hex chars, got len={}",
        created.secret.len(),
    );
    assert!(
        created.secret.chars().all(|c| c.is_ascii_hexdigit()),
        "secret should be all hex digits; got {:?}",
        created.secret,
    );
    assert_eq!(created.webhook.url, url);
    assert!(created.webhook.enabled);
    assert_eq!(created.webhook.fail_count, 0);
    assert_eq!(
        created.webhook.events,
        vec!["member.added".to_string(), "workspace.created".to_string()],
    );
}

#[tokio::test]
async fn list_webhooks_redacts_secret() {
    let env = make_env().await;
    let (_owner, token, ws_id) = fixture_owner_with_ws(&env).await;

    let (_, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{ws_id}/webhooks"),
        &WebhookCreateRequest {
            url: fresh_target_url(),
            events: None,
        },
        Some(&token),
    )
    .await;
    let created: WebhookCreateResponse = decode(&body);
    let real_secret = created.secret.clone();

    // Decode the list as the public `WebhooksListResponse` shape —
    // `WebhookEntry` has no `secret` field so a successful decode
    // proves the absence. Also walk the raw JSON to make sure the
    // string never shows up *anywhere* in the body (e.g. tucked
    // into a free-form field).
    let (status, body) = send_get(
        &env.router,
        &format!("/v1/workspaces/{ws_id}/webhooks"),
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let raw = String::from_utf8_lossy(&body);
    assert!(
        !raw.contains(&real_secret),
        "list response leaked the secret string: {raw}",
    );
    let list: WebhooksListResponse = decode(&body);
    let entry = list
        .webhooks
        .iter()
        .find(|w| w.id == created.webhook.id)
        .expect("created webhook must show up in list");
    assert_eq!(entry.url, created.webhook.url);
}

#[tokio::test]
async fn patch_webhook_disables() {
    let env = make_env().await;
    let (_owner, token, ws_id) = fixture_owner_with_ws(&env).await;

    let (_, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{ws_id}/webhooks"),
        &WebhookCreateRequest {
            url: fresh_target_url(),
            events: None,
        },
        Some(&token),
    )
    .await;
    let created: WebhookCreateResponse = decode(&body);
    assert!(created.webhook.enabled, "new webhook starts enabled");

    let (status, body) = send_json(
        &env.router,
        "PATCH",
        &format!("/v1/workspaces/{ws_id}/webhooks/{}", created.webhook.id),
        &WebhookUpdateRequest {
            url: None,
            events: None,
            enabled: Some(false),
        },
        Some(&token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::OK,
        "patch failed: {}",
        String::from_utf8_lossy(&body),
    );

    // Re-read via list to make sure the change persisted.
    let (_, body) = send_get(
        &env.router,
        &format!("/v1/workspaces/{ws_id}/webhooks"),
        Some(&token),
    )
    .await;
    let list: WebhooksListResponse = decode(&body);
    let row = list
        .webhooks
        .iter()
        .find(|w| w.id == created.webhook.id)
        .expect("webhook still in list");
    assert!(!row.enabled, "list must show enabled=false");
}

#[tokio::test]
async fn delete_webhook_removes_row() {
    let env = make_env().await;
    let (_owner, token, ws_id) = fixture_owner_with_ws(&env).await;

    let (_, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{ws_id}/webhooks"),
        &WebhookCreateRequest {
            url: fresh_target_url(),
            events: None,
        },
        Some(&token),
    )
    .await;
    let created: WebhookCreateResponse = decode(&body);

    let (status, _) = send_delete(
        &env.router,
        &format!("/v1/workspaces/{ws_id}/webhooks/{}", created.webhook.id),
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);

    let (status, body) = send_get(
        &env.router,
        &format!("/v1/workspaces/{ws_id}/webhooks"),
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let list: WebhooksListResponse = decode(&body);
    assert!(
        !list.webhooks.iter().any(|w| w.id == created.webhook.id),
        "deleted webhook must not appear in list",
    );
}

#[tokio::test]
async fn non_admin_blocked() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let viewer = seed_user(&env.state).await;
    let owner_token = login_user(&env.router, &owner).await.access_token;
    let viewer_token = login_user(&env.router, &viewer).await.access_token;

    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest {
            name: "Webhook Non-Admin WS".into(),
        },
        Some(&owner_token),
    )
    .await;
    let ws: WorkspaceResponse = decode(&body);

    // Viewer is a workspace member at the lowest role; the
    // admin-only POST should 403 (rather than 404 / 401) so the
    // admin UI distinguishes "you have access to the workspace
    // but not this feature" from "you can't see this workspace".
    let (status, _) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{}/members", ws.id),
        &AddMemberRequest {
            user_id: viewer.id,
            role: "viewer".into(),
        },
        Some(&owner_token),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);

    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{}/webhooks", ws.id),
        &WebhookCreateRequest {
            url: fresh_target_url(),
            events: None,
        },
        Some(&viewer_token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::FORBIDDEN,
        "viewer must be rejected; body: {}",
        String::from_utf8_lossy(&body),
    );
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "forbidden");
}
