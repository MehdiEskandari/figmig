//! End-to-end auth flow tests. Shared scaffolding lives in `tests/common`.

mod common;

use axum::http::StatusCode;
use figma_protocol::rest::{
    ErrorResponse, MeResponse, PasswordLoginRequest, RefreshRequest, TokenResponse,
};

use crate::common::*;

async fn login_email_password(
    router: &axum::Router,
    email: &str,
    password: &str,
) -> (StatusCode, Vec<u8>) {
    send_json(
        router,
        "POST",
        "/v1/auth/password",
        &PasswordLoginRequest {
            email: email.to_string(),
            password: password.to_string(),
            totp: None,
        },
        None,
    )
    .await
}

#[tokio::test]
async fn login_returns_tokens_for_valid_credentials() {
    let env = make_env().await;
    let user = seed_user(&env.state).await;
    let (status, body) = login_email_password(&env.router, &user.email, &user.password).await;
    assert_eq!(status, StatusCode::OK);
    let tokens: TokenResponse = decode(&body);
    assert!(!tokens.access_token.is_empty());
    assert!(!tokens.refresh_token.is_empty());
    assert_eq!(tokens.token_type, "Bearer");
    assert_eq!(tokens.expires_in, 900);
}

#[tokio::test]
async fn login_returns_401_for_unknown_email() {
    let env = make_env().await;
    let user = seed_user(&env.state).await;
    let (status, body) = login_email_password(
        &env.router,
        &format!("missing-{}@figma-test.local", uuid::Uuid::new_v4()),
        &user.password,
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "invalid_credentials");
}

#[tokio::test]
async fn login_returns_401_for_wrong_password() {
    let env = make_env().await;
    let user = seed_user(&env.state).await;
    let (status, body) = login_email_password(&env.router, &user.email, "wrong-password").await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "invalid_credentials");
}

#[tokio::test]
async fn me_returns_user_with_valid_access_token() {
    let env = make_env().await;
    let user = seed_user(&env.state).await;
    let tokens = login_user(&env.router, &user).await;

    let (status, body) = send_get(&env.router, "/v1/me", Some(&tokens.access_token)).await;
    assert_eq!(status, StatusCode::OK);
    let me: MeResponse = decode(&body);
    assert_eq!(me.id, user.id);
    assert_eq!(
        me.email.to_ascii_lowercase(),
        user.email.to_ascii_lowercase()
    );
}

#[tokio::test]
async fn provider_verified_email_links_and_verifies_existing_account() {
    let env = make_env().await;
    let user = seed_user(&env.state).await;
    sqlx::query("UPDATE users SET email_verified_at = NULL WHERE id = $1")
        .bind(user.id)
        .execute(&env.state.pg)
        .await
        .expect("make account unverified");

    let provider_uid = format!("verified-provider-{}", uuid::Uuid::new_v4());
    let linked = figma_api::users::find_or_create_oauth_user(
        &env.state.pg,
        "google",
        &provider_uid,
        Some(&user.email.to_ascii_uppercase()),
        Some("Provider User"),
        b"oauth-placeholder",
    )
    .await
    .expect("link verified provider identity");
    assert_eq!(linked.id, user.id);

    let verified = sqlx::query_scalar::<_, bool>(
        "SELECT email_verified_at IS NOT NULL FROM users WHERE id = $1",
    )
    .bind(user.id)
    .fetch_one(&env.state.pg)
    .await
    .expect("read verification state");
    assert!(verified);
}

#[tokio::test]
async fn oauth_without_verified_email_uses_synthetic_identity() {
    let env = make_env().await;
    let existing = seed_user(&env.state).await;
    let provider_uid = format!("unverified-provider-{}", uuid::Uuid::new_v4());

    let created = figma_api::users::find_or_create_oauth_user(
        &env.state.pg,
        "github",
        &provider_uid,
        None,
        Some("Unverified Provider User"),
        b"oauth-placeholder",
    )
    .await
    .expect("create synthetic provider identity");
    assert_ne!(created.id, existing.id);
    assert!(created.email.ends_with("@oauth.local"));

    let verified = sqlx::query_scalar::<_, bool>(
        "SELECT email_verified_at IS NOT NULL FROM users WHERE id = $1",
    )
    .bind(created.id)
    .fetch_one(&env.state.pg)
    .await
    .expect("read synthetic verification state");
    assert!(!verified);
}

#[tokio::test]
async fn password_signup_repository_path_starts_email_unverified() {
    let env = make_env().await;
    let user_id = uuid::Uuid::new_v4();
    let email = format!("signup-{user_id}@figma-test.local");
    figma_api::users::insert(
        &env.state.pg,
        user_id,
        &email,
        b"password-placeholder",
        "Signup User",
        None,
    )
    .await
    .expect("insert password-signup user");

    let verified_at = sqlx::query_scalar::<_, Option<chrono::DateTime<chrono::Utc>>>(
        "SELECT email_verified_at FROM users WHERE id = $1",
    )
    .bind(user_id)
    .fetch_one(&env.state.pg)
    .await
    .expect("read signup verification state");
    assert!(verified_at.is_none());
}

#[tokio::test]
async fn concurrent_oauth_callbacks_resolve_one_link_owner() {
    let env = make_env().await;
    let provider_uid = format!("oauth-race-{}", uuid::Uuid::new_v4());
    let email_a = format!("oauth-race-a-{}@figma-test.local", uuid::Uuid::new_v4());
    let email_b = format!("oauth-race-b-{}@figma-test.local", uuid::Uuid::new_v4());

    let first = figma_api::users::find_or_create_oauth_user(
        &env.state.pg,
        "google",
        &provider_uid,
        Some(&email_a),
        Some("OAuth Race A"),
        b"oauth-placeholder-a",
    );
    let second = figma_api::users::find_or_create_oauth_user(
        &env.state.pg,
        "google",
        &provider_uid,
        Some(&email_b),
        Some("OAuth Race B"),
        b"oauth-placeholder-b",
    );
    let (first, second) = tokio::join!(first, second);
    let first = first.expect("first callback");
    let second = second.expect("second callback");
    assert_eq!(first.id, second.id);

    let linked_users = sqlx::query_scalar::<_, i64>(
        r#"
        SELECT COUNT(DISTINCT user_id)
        FROM oauth_identity_links
        WHERE provider = 'google' AND provider_uid = $1
        "#,
    )
    .bind(&provider_uid)
    .fetch_one(&env.state.pg)
    .await
    .expect("count OAuth link owners");
    assert_eq!(linked_users, 1);
}

#[tokio::test]
async fn me_returns_401_without_token() {
    let env = make_env().await;
    let (status, body) = send_get(&env.router, "/v1/me", None).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "missing_authorization");
}

#[tokio::test]
async fn me_returns_401_with_invalid_token() {
    let env = make_env().await;
    let (status, body) = send_get(&env.router, "/v1/me", Some("not-a-real-jwt")).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "invalid_token");
}

#[tokio::test]
async fn edge_auth_verify_accepts_only_a_valid_bearer() {
    let env = make_env().await;
    let user = seed_user(&env.state).await;
    let tokens = login_user(&env.router, &user).await;

    let (status, body) = send_get(&env.router, "/v1/auth/verify", Some(&tokens.access_token)).await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    assert!(body.is_empty());

    let (status, body) = send_get(&env.router, "/v1/auth/verify", None).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "missing_authorization");

    let (status, body) = send_get(&env.router, "/v1/auth/verify", Some("not-a-real-jwt")).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "invalid_token");
}

#[tokio::test]
async fn refresh_issues_new_tokens_and_invalidates_old() {
    let env = make_env().await;
    let user = seed_user(&env.state).await;
    let first = login_user(&env.router, &user).await;

    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/auth/refresh",
        &RefreshRequest {
            refresh_token: first.refresh_token.clone(),
        },
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let rotated: TokenResponse = decode(&body);
    assert_ne!(rotated.refresh_token, first.refresh_token);
    assert_ne!(rotated.access_token, first.access_token);

    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/auth/refresh",
        &RefreshRequest {
            refresh_token: first.refresh_token,
        },
        None,
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "invalid_refresh_token");
}

#[tokio::test]
async fn refresh_returns_401_for_unknown_token() {
    let env = make_env().await;
    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/auth/refresh",
        &RefreshRequest {
            refresh_token: "AAAA-not-a-real-token-AAAA".to_string(),
        },
        None,
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "invalid_refresh_token");
}

#[tokio::test]
async fn logout_invalidates_refresh_token() {
    let env = make_env().await;
    let user = seed_user(&env.state).await;
    let tokens = login_user(&env.router, &user).await;

    let (status, _) = send_json(
        &env.router,
        "DELETE",
        "/v1/auth/session",
        &serde_json::json!({ "refresh_token": tokens.refresh_token }),
        Some(&tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);

    let (status, _) = send_json(
        &env.router,
        "POST",
        "/v1/auth/refresh",
        &RefreshRequest {
            refresh_token: tokens.refresh_token,
        },
        None,
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn logout_requires_authorization() {
    let env = make_env().await;
    let (status, _) = send_json(
        &env.router,
        "DELETE",
        "/v1/auth/session",
        &serde_json::json!({}),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn healthz_works_without_auth() {
    let env = make_env().await;
    let (status, _) = send_get(&env.router, "/healthz", None).await;
    assert_eq!(status, StatusCode::OK);
}
