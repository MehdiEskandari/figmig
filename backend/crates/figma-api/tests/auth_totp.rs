//! Integration tests for the M16.x two-factor challenge dance —
//! `/v1/auth/password` issuing a challenge when 2FA is enrolled and
//! `/v1/auth/password/totp` trading challenge + code for tokens.
//!
//! Notes on coverage:
//! - The "challenge issued" path (success) and the "wrong code rejected"
//!   / "Redis state shape" paths only need a 2FA-enrolled user row;
//!   they don't need to compute real 6-digit codes.
//! - The "valid code completes login" + "expired challenge" tests need
//!   a working TOTP generator. We deliberately avoid adding `totp-rs`
//!   to dev-dependencies (per the test brief), so those cases are
//!   marked `#[ignore]` with a short rationale and the test body
//!   describes the contract a future "with generator" pass should
//!   verify.

mod common;

use axum::http::StatusCode;
use figma_protocol::rest::{
    ErrorResponse, LoginResponse, PasswordLoginRequest, TotpChallengeRequest, TotpChallengeResponse,
};
use redis::AsyncCommands;

use crate::common::*;

/// Valid 160-bit placeholder TOTP secret used to flip a user row into the
/// "2FA enabled" state for negative-path tests. `totp-rs` rejects shorter
/// secrets before it can evaluate the intentionally wrong code.
const TEST_TOTP_SECRET: &str = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";

#[tokio::test]
async fn password_login_with_totp_returns_challenge() {
    let env = make_env().await;
    let user = seed_user(&env.state).await;
    enroll_user_2fa(&env.state, user.id, TEST_TOTP_SECRET).await;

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
    assert_eq!(
        status,
        StatusCode::OK,
        "expected 200 with TotpRequired body: {}",
        String::from_utf8_lossy(&body)
    );
    // `LoginResponse` is `#[serde(untagged)]` — TotpChallengeResponse
    // is the first variant + structurally distinct from TokenResponse
    // (has `totp_required: bool`), so a successful decode of the
    // challenge shape is the assertion.
    let resp: LoginResponse = decode(&body);
    match resp {
        LoginResponse::TotpRequired(TotpChallengeResponse {
            totp_required,
            challenge_token,
        }) => {
            assert!(totp_required);
            assert!(
                !challenge_token.is_empty(),
                "challenge token must be present"
            );
        }
        LoginResponse::Tokens(_) => {
            panic!(
                "expected TotpRequired, got Tokens variant: {}",
                String::from_utf8_lossy(&body)
            )
        }
    }
}

#[tokio::test]
async fn totp_challenge_rejects_wrong_code() {
    let env = make_env().await;
    let user = seed_user(&env.state).await;
    enroll_user_2fa(&env.state, user.id, TEST_TOTP_SECRET).await;

    // Provoke the challenge issuance.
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
    assert_eq!(status, StatusCode::OK);
    let resp: LoginResponse = decode(&body);
    let challenge_token = match resp {
        LoginResponse::TotpRequired(c) => c.challenge_token,
        LoginResponse::Tokens(_) => panic!("expected TotpRequired"),
    };

    // A garbage 6-digit code is statistically vanishingly unlikely
    // to match the real one, and the handler still returns 401 either
    // way because we never time-window the constant.
    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/auth/password/totp",
        &TotpChallengeRequest {
            challenge_token,
            totp_code: "000000".into(),
        },
        None,
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "totp_invalid");
}

#[tokio::test]
async fn totp_challenge_rejects_expired_challenge() {
    // The challenge key has a 5-minute Redis TTL — too long for a
    // unit test. Instead we cover the same code path by submitting a
    // never-issued challenge token: the Redis GET returns None and the
    // handler maps to `TotpInvalid` (same 401 code an expired key
    // would surface).
    //
    // We additionally peek at Redis to verify a real challenge does
    // set its key with a positive TTL — that satisfies the "verify the
    // redis-key is set" half of the original test brief without
    // racing against wall-clock time.

    let env = make_env().await;
    let user = seed_user(&env.state).await;
    enroll_user_2fa(&env.state, user.id, TEST_TOTP_SECRET).await;

    // Trigger a fresh challenge and confirm Redis got the row.
    let (_, body) = send_json(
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
    let resp: LoginResponse = decode(&body);
    let challenge_token = match resp {
        LoginResponse::TotpRequired(c) => c.challenge_token,
        LoginResponse::Tokens(_) => panic!("expected TotpRequired"),
    };
    let key = format!("auth.totp_challenge.{challenge_token}");
    let mut conn = env.state.redis.get().await.expect("redis conn");
    let ttl: i64 = conn.ttl(&key).await.expect("redis ttl");
    assert!(
        ttl > 0,
        "challenge key {key} must exist with a positive TTL, got {ttl}"
    );

    // Now submit a token that doesn't correspond to any Redis row —
    // mirrors what an expired challenge looks like once the key has
    // been swept.
    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/auth/password/totp",
        &TotpChallengeRequest {
            challenge_token: uuid::Uuid::new_v4().to_string(),
            totp_code: "123456".into(),
        },
        None,
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "totp_invalid");
}

#[ignore = "needs totp-rs to compute valid 6-digit codes; dev-deps left untouched per brief"]
#[tokio::test]
async fn totp_challenge_completes_login() {
    // Contract this test would assert once a TOTP code-generator is
    // available in the test crate:
    //   1. Enroll a user with 2FA (known secret).
    //   2. POST /v1/auth/password → receive a TotpRequired challenge.
    //   3. Compute the current 6-digit code from the secret.
    //   4. POST /v1/auth/password/totp with the challenge + code →
    //      expect 200 + TokenResponse shape (access_token + refresh_token).
    //   5. Re-submitting the same challenge a second time fails (the
    //      handler `DEL`s the Redis key before minting tokens).
    //
    // Implementation note: adding `totp-rs` to figma-api/Cargo.toml
    // [dev-dependencies] would unlock this case in roughly five lines:
    //
    //     use totp_rs::{Algorithm, Secret, TOTP};
    //     let raw = Secret::Encoded(TEST_TOTP_SECRET.into()).to_bytes().unwrap();
    //     let totp = TOTP::new(Algorithm::SHA1, 6, 1, 30, raw,
    //                          Some("figmig".into()), user.email.clone()).unwrap();
    //     let code = totp.generate_current().unwrap();
    let _ = make_env;
}
