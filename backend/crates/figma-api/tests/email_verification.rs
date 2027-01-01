mod common;

use axum::http::StatusCode;
use chrono::{Duration, Utc};
use figma_protocol::rest::{CreateTokenRequest, CreateTokenResponse};
use serde_json::json;
use uuid::Uuid;

use crate::common::*;

struct EnvGuard {
    previous: Vec<(&'static str, Option<String>)>,
}

impl EnvGuard {
    fn set(values: &[(&'static str, &'static str)]) -> Self {
        let previous = values
            .iter()
            .map(|(name, _)| (*name, std::env::var(name).ok()))
            .collect();
        for (name, value) in values {
            std::env::set_var(name, value);
        }
        Self { previous }
    }
}

impl Drop for EnvGuard {
    fn drop(&mut self) {
        for (name, value) in &self.previous {
            match value {
                Some(value) => std::env::set_var(name, value),
                None => std::env::remove_var(name),
            }
        }
    }
}

fn verification_token(fill: char) -> String {
    format!(
        "fmve_{}{}",
        Uuid::new_v4().simple(),
        fill.to_string().repeat(11)
    )
}

async fn make_unverified(state: &figma_api::AppState, user_id: Uuid) {
    sqlx::query("UPDATE users SET email_verified_at = NULL WHERE id = $1")
        .bind(user_id)
        .execute(&state.pg)
        .await
        .expect("make user unverified");
}

async fn insert_token(
    state: &figma_api::AppState,
    user_id: Uuid,
    email: &str,
    raw_token: &str,
    created_at: chrono::DateTime<Utc>,
    expires_at: chrono::DateTime<Utc>,
) -> Uuid {
    let id = Uuid::now_v7();
    sqlx::query(
        r#"
        INSERT INTO email_verification_tokens
            (id, user_id, email, token_hash, created_at, expires_at)
        VALUES
            ($1, $2, $3::citext, $4, $5, $6)
        "#,
    )
    .bind(id)
    .bind(user_id)
    .bind(email)
    .bind(figma_api::tokens::sha256_hex(raw_token))
    .bind(created_at)
    .bind(expires_at)
    .execute(&state.pg)
    .await
    .expect("insert verification token");
    id
}

#[tokio::test]
async fn confirmation_is_authenticated_hashed_and_one_shot() {
    let env = make_env().await;
    let user = seed_user(&env.state).await;
    let auth = login_user(&env.router, &user).await;
    make_unverified(&env.state, user.id).await;

    let raw_token = verification_token('A');
    let token_id = insert_token(
        &env.state,
        user.id,
        &user.email,
        &raw_token,
        Utc::now(),
        Utc::now() + Duration::hours(24),
    )
    .await;

    let stored_hash = sqlx::query_scalar::<_, String>(
        "SELECT token_hash FROM email_verification_tokens WHERE id = $1",
    )
    .bind(token_id)
    .fetch_one(&env.state.pg)
    .await
    .expect("read stored hash");
    assert_eq!(stored_hash, figma_api::tokens::sha256_hex(&raw_token));
    assert_ne!(stored_hash, raw_token);

    let (status, _) = send_json(
        &env.router,
        "POST",
        "/v1/auth/email-verification/confirm",
        &json!({ "token": &raw_token }),
        Some(&auth.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);

    let (verified, used): (bool, bool) = sqlx::query_as(
        r#"
        SELECT u.email_verified_at IS NOT NULL,
               t.used_at IS NOT NULL
        FROM users u
        JOIN email_verification_tokens t ON t.user_id = u.id
        WHERE u.id = $1 AND t.id = $2
        "#,
    )
    .bind(user.id)
    .bind(token_id)
    .fetch_one(&env.state.pg)
    .await
    .expect("read verified state");
    assert!(verified);
    assert!(used);

    let (replay_status, _) = send_json(
        &env.router,
        "POST",
        "/v1/auth/email-verification/confirm",
        &json!({ "token": &raw_token }),
        Some(&auth.access_token),
    )
    .await;
    assert_eq!(replay_status, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn another_authenticated_user_cannot_redeem_or_burn_the_token() {
    let env = make_env().await;
    let victim = seed_user(&env.state).await;
    let attacker = seed_user(&env.state).await;
    let attacker_auth = login_user(&env.router, &attacker).await;
    make_unverified(&env.state, victim.id).await;

    let raw_token = verification_token('B');
    let token_id = insert_token(
        &env.state,
        victim.id,
        &victim.email,
        &raw_token,
        Utc::now(),
        Utc::now() + Duration::hours(24),
    )
    .await;
    let (status, _) = send_json(
        &env.router,
        "POST",
        "/v1/auth/email-verification/confirm",
        &json!({ "token": &raw_token }),
        Some(&attacker_auth.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    let (victim_verified, token_used): (bool, bool) = sqlx::query_as(
        r#"
        SELECT u.email_verified_at IS NOT NULL,
               t.used_at IS NOT NULL
        FROM users u
        JOIN email_verification_tokens t ON t.user_id = u.id
        WHERE u.id = $1 AND t.id = $2
        "#,
    )
    .bind(victim.id)
    .bind(token_id)
    .fetch_one(&env.state.pg)
    .await
    .expect("read rejected state");
    assert!(!victim_verified);
    assert!(!token_used);
}

#[tokio::test]
async fn expired_token_is_rejected_without_mutation() {
    let env = make_env().await;
    let user = seed_user(&env.state).await;
    let auth = login_user(&env.router, &user).await;
    make_unverified(&env.state, user.id).await;

    let raw_token = verification_token('C');
    let token_id = insert_token(
        &env.state,
        user.id,
        &user.email,
        &raw_token,
        Utc::now() - Duration::hours(48),
        Utc::now() - Duration::hours(24),
    )
    .await;
    let (status, _) = send_json(
        &env.router,
        "POST",
        "/v1/auth/email-verification/confirm",
        &json!({ "token": &raw_token }),
        Some(&auth.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    let token_used = sqlx::query_scalar::<_, bool>(
        "SELECT used_at IS NOT NULL FROM email_verification_tokens WHERE id = $1",
    )
    .bind(token_id)
    .fetch_one(&env.state.pg)
    .await
    .expect("read expired token");
    assert!(!token_used);
}

#[tokio::test]
async fn credential_is_bound_to_the_email_snapshot_at_issuance() {
    let env = make_env().await;
    let user = seed_user(&env.state).await;
    let auth = login_user(&env.router, &user).await;
    make_unverified(&env.state, user.id).await;

    let raw_token = verification_token('D');
    let token_id = insert_token(
        &env.state,
        user.id,
        &user.email,
        &raw_token,
        Utc::now(),
        Utc::now() + Duration::hours(24),
    )
    .await;
    let replacement = format!("replacement-{}@figma-test.local", Uuid::new_v4());
    sqlx::query("UPDATE users SET email = $2::citext WHERE id = $1")
        .bind(user.id)
        .bind(replacement)
        .execute(&env.state.pg)
        .await
        .expect("replace email");

    let (status, _) = send_json(
        &env.router,
        "POST",
        "/v1/auth/email-verification/confirm",
        &json!({ "token": &raw_token }),
        Some(&auth.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let token_used = sqlx::query_scalar::<_, bool>(
        "SELECT used_at IS NOT NULL FROM email_verification_tokens WHERE id = $1",
    )
    .bind(token_id)
    .fetch_one(&env.state.pg)
    .await
    .expect("read address-bound token");
    assert!(!token_used);
}

#[tokio::test]
async fn concurrent_confirmation_has_exactly_one_winner() {
    let env = make_env().await;
    let user = seed_user(&env.state).await;
    let auth = login_user(&env.router, &user).await;
    make_unverified(&env.state, user.id).await;

    let raw_token = verification_token('E');
    insert_token(
        &env.state,
        user.id,
        &user.email,
        &raw_token,
        Utc::now(),
        Utc::now() + Duration::hours(24),
    )
    .await;
    let first_body = json!({ "token": &raw_token });
    let second_body = json!({ "token": &raw_token });
    let first = send_json(
        &env.router,
        "POST",
        "/v1/auth/email-verification/confirm",
        &first_body,
        Some(&auth.access_token),
    );
    let second = send_json(
        &env.router,
        "POST",
        "/v1/auth/email-verification/confirm",
        &second_body,
        Some(&auth.access_token),
    );
    let ((first_status, _), (second_status, _)) = tokio::join!(first, second);
    let mut statuses = [first_status.as_u16(), second_status.as_u16()];
    statuses.sort_unstable();
    assert_eq!(
        statuses,
        [
            StatusCode::NO_CONTENT.as_u16(),
            StatusCode::BAD_REQUEST.as_u16()
        ]
    );
}

#[tokio::test]
async fn confirmation_requires_authentication() {
    let env = make_env().await;
    let (status, _) = send_json(
        &env.router,
        "POST",
        "/v1/auth/email-verification/confirm",
        &json!({ "token": verification_token('F') }),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn log_provider_cannot_issue_a_mailbox_credential() {
    let _env = EnvGuard::set(&[
        ("EMAIL_VERIFICATION_ENABLED", "true"),
        ("EMAIL_PROVIDER", "log"),
        ("FIGMA_EXTERNAL_BASE_URL", "https://figmig-test.example"),
    ]);
    let env = make_env().await;
    let user = seed_user(&env.state).await;
    let auth = login_user(&env.router, &user).await;
    make_unverified(&env.state, user.id).await;

    let (status, _) = send_json(
        &env.router,
        "POST",
        "/v1/auth/email-verification/request",
        &json!({}),
        Some(&auth.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
    let token_count = sqlx::query_scalar::<_, i64>(
        "SELECT COUNT(*) FROM email_verification_tokens WHERE user_id = $1",
    )
    .bind(user.id)
    .fetch_one(&env.state.pg)
    .await
    .expect("count verification tokens");
    assert_eq!(token_count, 0);
}

#[tokio::test]
async fn wildcard_pat_cannot_perform_identity_verification() {
    let env = make_env().await;
    let user = seed_user(&env.state).await;
    let auth = login_user(&env.router, &user).await;
    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/auth/tokens",
        &CreateTokenRequest {
            name: "identity-proof-denied".into(),
            expires_at: None,
            scopes: Some(vec!["*".into()]),
        },
        Some(&auth.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let pat: CreateTokenResponse = decode(&body);

    let (status, _) = send_json(
        &env.router,
        "POST",
        "/v1/auth/email-verification/confirm",
        &json!({ "token": verification_token('G') }),
        Some(&pat.secret),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
}
