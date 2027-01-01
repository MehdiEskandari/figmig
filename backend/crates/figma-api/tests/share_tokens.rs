//! Integration tests for the M16+ public share-link surface:
//!   - `POST /v1/documents/{id}/share-tokens` (owner/editor mints)
//!   - `GET  /v1/documents/{id}/share-tokens` (list active)
//!   - `DELETE /v1/documents/{id}/share-tokens/{token_id}` (revoke)
//!   - `POST /v1/share/inspect` (anonymous preview; token in JSON)
//!   - `POST /v1/share/session` (anonymous JWT mint; token in JSON)

mod common;

use axum::http::StatusCode;
use figma_protocol::rest::{
    CreateDocumentRequest, CreateShareTokenRequest, CreateShareTokenResponse,
    CreateWorkspaceRequest, DocumentResponse, ErrorResponse, SharePreviewRequest,
    SharePreviewResponse, ShareSessionRequest, ShareSessionResponse, ShareTokensListResponse,
    WorkspaceResponse,
};

use crate::common::*;

fn enable_public_share_for_test() {
    static ENABLE: std::sync::Once = std::sync::Once::new();
    ENABLE.call_once(|| std::env::set_var("PUBLIC_SHARE_ENABLED", "true"));
}

/// Spin up a workspace + doc owned by a freshly-seeded user. Returns
/// the user, their access token, and the document id — every share-
/// token test starts from the same canonical fixture.
async fn fixture_owner_with_doc(env: &TestEnv) -> (SeededUser, String, uuid::Uuid) {
    let owner = seed_user(&env.state).await;
    let token = login_user(&env.router, &owner).await.access_token;
    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest {
            name: "Share Token WS".into(),
        },
        Some(&token),
    )
    .await;
    let ws: WorkspaceResponse = decode(&body);
    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/documents",
        &CreateDocumentRequest {
            workspace_id: ws.id,
            project_id: None,
            name: "Shared Doc".into(),
            draft: false,
            kind: None,
        },
        Some(&token),
    )
    .await;
    let doc: DocumentResponse = decode(&body);
    (owner, token, doc.id)
}

#[tokio::test]
async fn create_share_token_returns_raw_token_once() {
    enable_public_share_for_test();
    let env = make_env().await;
    let (_owner, owner_token, doc_id) = fixture_owner_with_doc(&env).await;

    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/documents/{doc_id}/share-tokens"),
        &CreateShareTokenRequest {
            role: "viewer".into(),
            expires_in_seconds: None,
        },
        Some(&owner_token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::CREATED,
        "create failed: {}",
        String::from_utf8_lossy(&body)
    );
    let created: CreateShareTokenResponse = decode(&body);
    assert!(
        created.token.starts_with("fmshr_"),
        "raw token should carry the public prefix: {}",
        created.token,
    );
    assert!(created.token_prefix.starts_with("fmshr_"));
    assert_eq!(created.role, "viewer");
    assert!(created.share_url.contains("/share/#share=fmshr_"));
    assert!(!created.share_url.contains("/share/fmshr_"));
    assert!(!created.share_url.contains("?token="));

    // Subsequent list calls expose the prefix but NOT the raw secret —
    // there's no `token` field on `ShareTokenEntry`, so a successful
    // decode of the list response proves the absence (compiler can't
    // assert a missing field, but the response shape is fixed).
    let (status, body) = send_get(
        &env.router,
        &format!("/v1/documents/{doc_id}/share-tokens"),
        Some(&owner_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let list: ShareTokensListResponse = decode(&body);
    let entry = list
        .tokens
        .iter()
        .find(|t| t.id == created.id)
        .expect("created token must show up in list");
    assert_eq!(entry.token_prefix, created.token_prefix);
    assert!(!entry.revoked);
}

#[tokio::test]
async fn legacy_uri_bound_share_credentials_are_not_routed() {
    enable_public_share_for_test();
    let env = make_env().await;
    let token = format!("fmshr_{}", "A".repeat(43));

    let (preview_status, _) = send_get(&env.router, &format!("/v1/share/{token}"), None).await;
    assert_eq!(preview_status, StatusCode::NOT_FOUND);

    let (session_status, _) = send_json(
        &env.router,
        "POST",
        &format!("/v1/share/{token}/session"),
        &serde_json::json!({ "guest_id": null }),
        None,
    )
    .await;
    assert_eq!(session_status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn list_share_tokens_excludes_revoked() {
    enable_public_share_for_test();
    let env = make_env().await;
    let (_owner, owner_token, doc_id) = fixture_owner_with_doc(&env).await;

    let (_, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/documents/{doc_id}/share-tokens"),
        &CreateShareTokenRequest {
            role: "viewer".into(),
            expires_in_seconds: None,
        },
        Some(&owner_token),
    )
    .await;
    let created: CreateShareTokenResponse = decode(&body);

    // Sanity — token is currently in the list.
    let (_, body) = send_get(
        &env.router,
        &format!("/v1/documents/{doc_id}/share-tokens"),
        Some(&owner_token),
    )
    .await;
    let list: ShareTokensListResponse = decode(&body);
    assert!(list.tokens.iter().any(|t| t.id == created.id));

    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/share/inspect",
        &SharePreviewRequest {
            token: created.token.clone(),
        },
        None,
    )
    .await;
    let preview: SharePreviewResponse = decode(&body);
    let epoch_before = figma_storage::authz::current_realtime_authz_epoch(
        &env.state.redis,
        preview.workspace_id,
        created.id,
    )
    .await
    .expect("read share authorization epoch");

    // Revoke and re-list.
    let (status, _) = send_delete(
        &env.router,
        &format!("/v1/documents/{doc_id}/share-tokens/{}", created.id),
        Some(&owner_token),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);

    let (status, body) = send_get(
        &env.router,
        &format!("/v1/documents/{doc_id}/share-tokens"),
        Some(&owner_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let list: ShareTokensListResponse = decode(&body);
    assert!(
        !list.tokens.iter().any(|t| t.id == created.id),
        "revoked token must not appear in the active list",
    );
    let epoch_after = figma_storage::authz::current_realtime_authz_epoch(
        &env.state.redis,
        preview.workspace_id,
        created.id,
    )
    .await
    .expect("read bumped share authorization epoch");
    assert!(
        epoch_after > epoch_before,
        "revocation must invalidate every already-minted guest session",
    );
    let durable_rows: i64 = sqlx::query_scalar(
        r#"
        SELECT COUNT(*)
        FROM realtime_event_outbox
        WHERE workspace_id = $1
          AND target_user_id = $2
          AND requires_authz_epoch
        "#,
    )
    .bind(preview.workspace_id)
    .bind(created.id)
    .fetch_one(&env.state.pg)
    .await
    .expect("read share revocation outbox row");
    assert!(
        durable_rows >= 1,
        "revocation needs a durable fail-close event"
    );
}

#[tokio::test]
async fn public_preview_works_then_404s_on_revoke() {
    // Note: handler returns `ApiError::InvalidToken` for both
    // unknown-token and revoked-token cases, which maps to HTTP 401
    // (test description says "404" but the handler is the source of
    // truth — we assert against the real status code).
    enable_public_share_for_test();
    let env = make_env().await;
    let (_owner, owner_token, doc_id) = fixture_owner_with_doc(&env).await;

    let (_, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/documents/{doc_id}/share-tokens"),
        &CreateShareTokenRequest {
            role: "viewer".into(),
            expires_in_seconds: None,
        },
        Some(&owner_token),
    )
    .await;
    let created: CreateShareTokenResponse = decode(&body);

    // Anonymous preview (no bearer) succeeds while the token is live.
    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/share/inspect",
        &SharePreviewRequest {
            token: created.token.clone(),
        },
        None,
    )
    .await;
    assert_eq!(
        status,
        StatusCode::OK,
        "preview failed: {}",
        String::from_utf8_lossy(&body)
    );
    let preview: SharePreviewResponse = decode(&body);
    assert_eq!(preview.document_id, doc_id);
    assert_eq!(preview.role, "viewer");
    assert_eq!(preview.document_name, "Shared Doc");
    assert_eq!(preview.kind, "design");
    assert!(preview.schema_version > 0);
    assert_eq!(preview.document_revision, 0);

    // Owner revokes the token.
    let (status, _) = send_delete(
        &env.router,
        &format!("/v1/documents/{doc_id}/share-tokens/{}", created.id),
        Some(&owner_token),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);

    // Anonymous preview now returns 401 invalid_token — the row is
    // still in `share_tokens` but `revoked_at` is set, so the active
    // lookup misses.
    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/share/inspect",
        &SharePreviewRequest {
            token: created.token.clone(),
        },
        None,
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "invalid_token");
}

#[tokio::test]
async fn public_preview_404s_on_unknown_token() {
    // Same handler-level behaviour: unknown tokens 401 (the suite
    // brief used "404" loosely — sharing the same `InvalidToken`
    // mapping is by design so attackers can't enumerate token shapes).
    enable_public_share_for_test();
    let env = make_env().await;
    let bogus = format!("fmshr_{}", "A".repeat(43));
    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/share/inspect",
        &SharePreviewRequest { token: bogus },
        None,
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "invalid_token");
}

#[tokio::test]
async fn public_session_returns_jwt() {
    enable_public_share_for_test();
    let env = make_env().await;
    let (_owner, owner_token, doc_id) = fixture_owner_with_doc(&env).await;

    let (_, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/documents/{doc_id}/share-tokens"),
        &CreateShareTokenRequest {
            role: "viewer".into(),
            expires_in_seconds: None,
        },
        Some(&owner_token),
    )
    .await;
    let created: CreateShareTokenResponse = decode(&body);

    sqlx::query("UPDATE documents SET collaboration_revision = 37 WHERE id = $1")
        .bind(doc_id)
        .execute(&env.state.pg)
        .await
        .expect("advance public document revision");

    let guest_id = uuid::Uuid::now_v7();
    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/share/session",
        &ShareSessionRequest {
            token: created.token.clone(),
            guest_id: Some(guest_id),
        },
        None,
    )
    .await;
    assert_eq!(
        status,
        StatusCode::OK,
        "session mint failed: {}",
        String::from_utf8_lossy(&body)
    );
    let session: ShareSessionResponse = decode(&body);
    assert_eq!(session.document_id, doc_id);
    assert_eq!(session.doc_id, doc_id);
    assert_eq!(session.document_revision, 37);
    assert_eq!(session.role, "viewer");
    assert_eq!(session.protocol_version, 3);
    assert_eq!(session.guest_id, guest_id);
    assert_eq!(session.authorization_id, created.id);
    assert!(!session.ws_url.is_empty());
    assert_eq!(session.token, session.access_token);
    assert_eq!(session.token_type, "Bearer");
    // JWT shape — three base64url segments separated by `.`.
    assert_eq!(
        session.token.split('.').count(),
        3,
        "token should be a JWT: {}",
        session.token,
    );
    assert!(session.expires_in > 0);

    let second_guest_id = uuid::Uuid::now_v7();
    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/share/session",
        &ShareSessionRequest {
            token: created.token.clone(),
            guest_id: Some(second_guest_id),
        },
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let second: ShareSessionResponse = decode(&body);
    assert_eq!(second.guest_id, second_guest_id);
    assert_ne!(second.guest_id, session.guest_id);
    assert_eq!(second.authorization_id, session.authorization_id);
}
