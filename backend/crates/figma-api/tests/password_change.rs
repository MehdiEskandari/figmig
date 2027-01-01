//! Integration tests for `POST /v1/me/password` — the M16+ self-
//! serve "change password" endpoint that requires the caller to
//! prove possession of their CURRENT password before installing a
//! new one. Distinct from `/v1/auth/password-reset/*`, which uses
//! an emailed one-time token.
//!
//! Coverage:
//!   - happy path (new password takes effect, old rejected)
//!   - wrong current password → 401
//!   - new password too short → 400
//!   - new equals current → 400
//!   - other refresh sessions are revoked; current session keeps
//!     working until the access token expires.

mod common;

use axum::http::StatusCode;
use figma_protocol::rest::{
    ChangePasswordRequest, ErrorResponse, MeResponse, PasswordLoginRequest, TokenResponse,
};

use crate::common::*;

#[tokio::test]
async fn change_password_succeeds_with_correct_current() {
    let env = make_env().await;
    let user = seed_user(&env.state).await;
    let token = login_user(&env.router, &user).await.access_token;

    let new_password = "Brand-New-Secret-99!".to_string();

    // POST /v1/me/password swaps the hash on success and returns
    // 204 No Content — no body to decode.
    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/me/password",
        &ChangePasswordRequest {
            current_password: user.password.clone(),
            new_password: new_password.clone(),
        },
        Some(&token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::NO_CONTENT,
        "change_password failed: {}",
        String::from_utf8_lossy(&body),
    );

    // New password logs in cleanly.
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
        String::from_utf8_lossy(&body),
    );
    let _tokens: TokenResponse = decode(&body);

    // Old password is now rejected.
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
async fn change_password_rejects_wrong_current() {
    let env = make_env().await;
    let user = seed_user(&env.state).await;
    let token = login_user(&env.router, &user).await.access_token;

    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/me/password",
        &ChangePasswordRequest {
            current_password: "definitely-not-the-real-pw".into(),
            new_password: "Sensible-Replacement-Pw1!".into(),
        },
        Some(&token),
    )
    .await;
    // Handler returns `ApiError::InvalidCredentials` which maps to
    // 401 with the `invalid_credentials` code — same path login
    // uses, so OAuth-only accounts can't be probed by timing.
    assert_eq!(
        status,
        StatusCode::UNAUTHORIZED,
        "wrong current_password should 401; body: {}",
        String::from_utf8_lossy(&body),
    );
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "invalid_credentials");

    // The original password must still work.
    let (status, _) = send_json(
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
    assert_eq!(status, StatusCode::OK);
}

#[tokio::test]
async fn change_password_rejects_short_new() {
    let env = make_env().await;
    let user = seed_user(&env.state).await;
    let token = login_user(&env.router, &user).await.access_token;

    // MIN_PASSWORD_LEN = 8 server-side; 7 chars must be rejected
    // BEFORE the current-password verify even runs.
    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/me/password",
        &ChangePasswordRequest {
            current_password: user.password.clone(),
            new_password: "abc1234".into(),
        },
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "bad_request");
}

#[tokio::test]
async fn change_password_rejects_same_new() {
    let env = make_env().await;
    let user = seed_user(&env.state).await;
    let token = login_user(&env.router, &user).await.access_token;

    // Identical strings — handler's `new_password == current_password`
    // guard surfaces as 400 with the "new password must differ"
    // message. Length passes (>=8) so the order of the checks
    // matters here: length first, then equality.
    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/me/password",
        &ChangePasswordRequest {
            current_password: user.password.clone(),
            new_password: user.password.clone(),
        },
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "bad_request");
}

#[tokio::test]
async fn change_password_revokes_other_sessions() {
    let env = make_env().await;
    let user = seed_user(&env.state).await;

    // Two distinct login round-trips → two refresh sessions with
    // different bearer tokens. Session A drives the password
    // change; session B's refresh token should be revoked.
    let session_a = login_user(&env.router, &user).await;
    let session_b = login_user(&env.router, &user).await;
    assert_ne!(
        session_a.refresh_token, session_b.refresh_token,
        "two logins must mint distinct refresh tokens",
    );

    let new_password = "Two-Sessions-Rotated-Pw1!".to_string();
    let (status, _) = send_json(
        &env.router,
        "POST",
        "/v1/me/password",
        &ChangePasswordRequest {
            current_password: user.password.clone(),
            new_password: new_password.clone(),
        },
        Some(&session_a.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);

    // Session A's access token is still valid — the JWT was minted
    // before the password change and the handler explicitly keeps
    // the caller's own session alive. /v1/me should still 200.
    let (status, body) = send_get(&env.router, "/v1/me", Some(&session_a.access_token)).await;
    assert_eq!(
        status,
        StatusCode::OK,
        "session A's access token should still work; body: {}",
        String::from_utf8_lossy(&body),
    );
    let me: MeResponse = decode(&body);
    assert_eq!(me.id, user.id);

    // Session B's refresh token, however, was revoked from Redis,
    // so trying to rotate it must fail. The refresh endpoint
    // returns 401 invalid_token when the session is unknown.
    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/auth/refresh",
        &figma_protocol::rest::RefreshRequest {
            refresh_token: session_b.refresh_token.clone(),
        },
        None,
    )
    .await;
    assert_eq!(
        status,
        StatusCode::UNAUTHORIZED,
        "session B refresh should be revoked; body: {}",
        String::from_utf8_lossy(&body),
    );
}
