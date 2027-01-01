//! Integration tests for the M16.x self-serve signup + password-reset
//! endpoints. Each test boots a fresh `TestEnv` (real PG + Redis) and
//! drives the router via `tower::ServiceExt::oneshot`, matching the
//! pattern in `tests/auth_flow.rs`.
//!
//! Endpoints covered:
//!   - `POST /v1/auth/signup`
//!   - `POST /v1/auth/password-reset/request`
//!   - `POST /v1/auth/password-reset/confirm`

mod common;

use axum::http::StatusCode;
use chrono::Utc;
use figma_protocol::rest::{
    ErrorResponse, MeResponse, PasswordLoginRequest, PasswordResetConfirmRequest,
    PasswordResetRequest, PasswordResetRequestResponse, SignupRequest, TokenResponse,
};

use crate::common::auth_fixture::AuthFixture;
use crate::common::*;

/// Produce a brand-new email + display name pair scoped to this test.
/// Uuid-suffixed so parallel test runs don't collide on the unique
/// `users.email` index.
fn fresh_signup_credentials() -> SignupRequest {
    let id = uuid::Uuid::new_v4();
    SignupRequest {
        email: format!("signup-{id}@figma-test.local"),
        password: "correcthorsebatterystaple".into(),
        display_name: format!("Signup {id}"),
    }
}

#[tokio::test]
async fn signup_creates_user_and_returns_tokens() {
    let fixture = AuthFixture::enabled_signup().await;
    let env = make_env().await;
    let req = fresh_signup_credentials();
    let forwarded_for = synthetic_ip();
    let (status, body) = send_json_with_headers(
        &env.router,
        "POST",
        "/v1/auth/signup",
        &req,
        None,
        &[("x-forwarded-for", forwarded_for.as_str())],
    )
    .await;
    assert_eq!(
        status,
        StatusCode::OK,
        "signup unexpectedly failed: {}",
        String::from_utf8_lossy(&body),
    );
    let tokens: TokenResponse = decode(&body);
    assert!(!tokens.access_token.is_empty(), "access_token empty");
    assert!(!tokens.refresh_token.is_empty(), "refresh_token empty");
    assert_eq!(tokens.token_type, "Bearer");
    assert_eq!(tokens.expires_in, 900);
    // The newly-minted access token must drive /v1/me successfully so
    // the frontend can stash + redirect like a normal login.
    let (status, body) = send_get(&env.router, "/v1/me", Some(&tokens.access_token)).await;
    assert_eq!(status, StatusCode::OK);
    let me: MeResponse = decode(&body);
    assert_eq!(
        me.email.to_ascii_lowercase(),
        req.email.to_ascii_lowercase()
    );
    assert_eq!(me.display_name, req.display_name);
    assert_eq!(fixture.smtp_attempts(), 1);
    let verified = sqlx::query_scalar::<_, bool>(
        "SELECT email_verified_at IS NOT NULL FROM users WHERE email = $1::citext",
    )
    .bind(&req.email)
    .fetch_one(&env.state.pg)
    .await
    .expect("signup verification state");
    assert!(
        !verified,
        "an SMTP rejection must never verify mailbox ownership"
    );
}

#[tokio::test]
async fn signup_remains_forbidden_when_closed() {
    let fixture = AuthFixture::closed_signup().await;
    let env = make_env().await;
    let req = fresh_signup_credentials();
    let (status, _) = send_json(&env.router, "POST", "/v1/auth/signup", &req, None).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let exists = sqlx::query_scalar::<_, bool>(
        "SELECT EXISTS(SELECT 1 FROM users WHERE email = $1::citext)",
    )
    .bind(&req.email)
    .fetch_one(&env.state.pg)
    .await
    .expect("closed signup account lookup");
    assert!(!exists);
    assert_eq!(fixture.smtp_attempts(), 0);
}

#[tokio::test]
async fn signup_rejects_duplicate_email() {
    let _fixture = AuthFixture::enabled_signup().await;
    let env = make_env().await;
    let req = fresh_signup_credentials();
    let forwarded_for = synthetic_ip();
    // First registration goes through.
    let (status, _) = send_json_with_headers(
        &env.router,
        "POST",
        "/v1/auth/signup",
        &req,
        None,
        &[("x-forwarded-for", forwarded_for.as_str())],
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    // Re-using the same email must return 409 conflict — the handler
    // pre-checks `users.email` for a friendlier error than the raw FK
    // violation would surface.
    let (status, body) = send_json_with_headers(
        &env.router,
        "POST",
        "/v1/auth/signup",
        &req,
        None,
        &[("x-forwarded-for", forwarded_for.as_str())],
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "conflict");
}

#[tokio::test]
async fn signup_rejects_short_password() {
    let fixture = AuthFixture::enabled_signup().await;
    let env = make_env().await;
    let forwarded_for = synthetic_ip();
    let id = uuid::Uuid::new_v4();
    let req = SignupRequest {
        email: format!("shortpw-{id}@figma-test.local"),
        // MIN_PASSWORD_LEN is 8; 7 chars must be rejected up front.
        password: "abc1234".into(),
        display_name: "Short PW".into(),
    };
    let (status, body) = send_json_with_headers(
        &env.router,
        "POST",
        "/v1/auth/signup",
        &req,
        None,
        &[("x-forwarded-for", forwarded_for.as_str())],
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "bad_request");
    // No user row should have been inserted on a 400 — `find_by_email`
    // is queried via the regular login flow as a sanity check.
    let (status, _) = send_json(
        &env.router,
        "POST",
        "/v1/auth/password",
        &PasswordLoginRequest {
            email: req.email.clone(),
            password: req.password.clone(),
            totp: None,
        },
        None,
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert_eq!(
        fixture.smtp_attempts(),
        0,
        "invalid input must not reach SMTP"
    );
}

#[tokio::test]
async fn password_reset_request_returns_dev_token() {
    let _fixture = AuthFixture::closed_signup().await;
    let env = make_env().await;
    let user = seed_user(&env.state).await;
    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/auth/password-reset/request",
        &PasswordResetRequest {
            email: user.email.clone(),
        },
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let resp: PasswordResetRequestResponse = decode(&body);
    // AuthFixture explicitly opts in to testing the flow without an inbox.
    let token = resp
        .dev_token
        .as_deref()
        .expect("dev_token must be present when explicitly enabled");
    assert!(!token.is_empty());

    let (reset_token_id, expires_at) = sqlx::query_as::<_, (uuid::Uuid, chrono::DateTime<Utc>)>(
        r#"
        SELECT id, expires_at
        FROM password_reset_tokens
        WHERE user_id = $1
        ORDER BY created_at DESC
        LIMIT 1
        "#,
    )
    .bind(user.id)
    .fetch_one(&env.state.pg)
    .await
    .expect("read password-reset expiry");
    let remaining = expires_at.signed_duration_since(Utc::now());
    assert!(
        remaining >= chrono::Duration::hours(71) && remaining <= chrono::Duration::hours(72),
        "reference copy promises a three-day link; remaining={remaining:?}",
    );

    let receipt = sqlx::query_as::<_, (String, String, Option<uuid::Uuid>, String, String)>(
        r#"
        SELECT flow, source_kind, recipient_user_id, recipient_domain, provider
        FROM email_delivery_receipts
        WHERE source_id = $1
        "#,
    )
    .bind(reset_token_id)
    .fetch_one(&env.state.pg)
    .await
    .expect("read password-reset provider acceptance receipt");
    assert_eq!(receipt.0, "password_reset");
    assert_eq!(receipt.1, "password_reset_token");
    assert_eq!(receipt.2, Some(user.id));
    assert_eq!(receipt.3, "figma-test.local");
    assert_eq!(receipt.4, "log");
}

#[tokio::test]
async fn password_reset_confirm_changes_password() {
    let _fixture = AuthFixture::closed_signup().await;
    let env = make_env().await;
    let user = seed_user(&env.state).await;

    // Request a reset and capture the dev token.
    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/auth/password-reset/request",
        &PasswordResetRequest {
            email: user.email.clone(),
        },
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let resp: PasswordResetRequestResponse = decode(&body);
    let token = resp.dev_token.expect("dev_token must be present");

    let new_password = "S0me-N3w-P4ssword!".to_string();

    // Confirm with the returned token + a fresh password.
    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/auth/password-reset/confirm",
        &PasswordResetConfirmRequest {
            token: token.clone(),
            new_password: new_password.clone(),
        },
        None,
    )
    .await;
    assert_eq!(
        status,
        StatusCode::NO_CONTENT,
        "confirm failed: {}",
        String::from_utf8_lossy(&body)
    );

    // New password works.
    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/auth/password",
        &PasswordLoginRequest {
            email: user.email.clone(),
            password: new_password.clone(),
            totp: None,
        },
        None,
    )
    .await;
    assert_eq!(
        status,
        StatusCode::OK,
        "login with new password failed: {}",
        String::from_utf8_lossy(&body)
    );
    // Sanity-decode so the response shape stays a `TokenResponse` (not
    // a `TotpRequired` variant) — this user has no 2FA enrolled.
    let _tokens: TokenResponse = decode(&body);

    // Old password rejected.
    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/auth/password",
        &PasswordLoginRequest {
            email: user.email.clone(),
            password: user.password.clone(),
            totp: None,
        },
        None,
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "invalid_credentials");
}

#[tokio::test]
async fn password_reset_confirm_rejects_used_token() {
    let _fixture = AuthFixture::closed_signup().await;
    let env = make_env().await;
    let user = seed_user(&env.state).await;

    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/auth/password-reset/request",
        &PasswordResetRequest {
            email: user.email.clone(),
        },
        None,
    )
    .await;
    let resp: PasswordResetRequestResponse = decode(&body);
    let token = resp.dev_token.expect("dev_token must be present");

    // First confirm succeeds.
    let first_pw = "First-Replacement-Pw1!".to_string();
    let (status, _) = send_json(
        &env.router,
        "POST",
        "/v1/auth/password-reset/confirm",
        &PasswordResetConfirmRequest {
            token: token.clone(),
            new_password: first_pw,
        },
        None,
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);

    // Second confirm with the same token is rejected — `used_at` was
    // stamped in the original transaction, so the row no longer
    // matches the `used_at IS NULL` predicate.
    let second_pw = "Second-Replacement-Pw1!".to_string();
    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/auth/password-reset/confirm",
        &PasswordResetConfirmRequest {
            token,
            new_password: second_pw,
        },
        None,
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "bad_request");
}
