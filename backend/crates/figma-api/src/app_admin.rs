//! Product-owner admin API.
//!
//! This is deliberately separate from normal `figma.auth` user sessions and
//! workspace/org admin roles. Login requires five deployment credentials and
//! a Telegram-delivered one-time code. All other admin routes require the
//! short-lived Redis-backed admin session minted after both factors pass.

use axum::extract::{Path, Query, State};
use axum::http::header::{COOKIE, SET_COOKIE};
use axum::http::{HeaderMap, HeaderValue, StatusCode};
use axum::Json;
use base64::Engine;
use chrono::{DateTime, Utc};
use figma_auth::Argon2idHasher;
use figma_protocol::rest::{
    AppAdminLoginChallengeResponse, AppAdminLoginRequest, AppAdminLoginResponse,
    AppAdminSessionResponse, AppAdminTelegramVerifyRequest, AppAdminUpdateUserRequest,
    AppAdminUserResponse, AppAdminUsersResponse,
};
use rand::rngs::OsRng;
use rand::{Rng, RngCore};
use redis::AsyncCommands;
use serde::{Deserialize, Serialize};
use sqlx::Row;
use uuid::Uuid;

use crate::error::ApiError;
use crate::middleware::{check_auth_rate_limit_ex, client_ip_from_headers};
use crate::state::AppState;
use crate::tokens::sha256_hex;

const ADMIN_SESSION_HEADER: &str = "x-figma-admin-session";
const ADMIN_SESSION_COOKIE: &str = "figmig_admin_session";
const DEFAULT_LIMIT: i64 = 100;
const MAX_LIMIT: i64 = 500;
const DEFAULT_ADMIN_SESSION_TTL_SECS: u64 = 8 * 60 * 60;
const DEFAULT_ADMIN_CHALLENGE_TTL_SECS: u64 = 5 * 60;
const DEFAULT_ADMIN_TELEGRAM_RESEND_SECS: u64 = 45;
const MAX_ADMIN_OTP_ATTEMPTS: u8 = 5;
const MAX_ADMIN_CHALLENGE_TOKEN_LEN: usize = 256;
const TELEGRAM_REQUEST_TIMEOUT_SECS: u64 = 8;

#[derive(Clone)]
struct AppAdminCredentialConfig {
    username: String,
    email: String,
    password_short_hash: String,
    password_long_hash: String,
    password_hash_hash: String,
}

#[derive(Clone)]
struct TelegramConfig {
    bot_token: String,
    chat_id: String,
    api_base: String,
}

#[derive(Debug, Serialize, Deserialize)]
struct AppAdminChallenge {
    identity_hash: String,
    code_hash: String,
    attempts: u8,
    sent_at: i64,
}

#[derive(Debug, Deserialize)]
struct TelegramSendResponse {
    ok: bool,
    #[serde(default)]
    description: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct ListUsersQuery {
    #[serde(default)]
    pub q: Option<String>,
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub limit: Option<i64>,
    #[serde(default)]
    pub offset: Option<i64>,
}

#[derive(sqlx::FromRow)]
struct AppAdminUserRow {
    id: Uuid,
    email: String,
    display_name: String,
    avatar_url: Option<String>,
    created_at: DateTime<Utc>,
    role: String,
    last_seen_at: Option<DateTime<Utc>>,
    disabled_at: Option<DateTime<Utc>>,
    disabled_reason: Option<String>,
    phone_e164: Option<String>,
    phone_verified_at: Option<DateTime<Utc>>,
    totp_enabled_at: Option<DateTime<Utc>>,
    workspace_count: i64,
    document_count: i64,
}

pub async fn login(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<AppAdminLoginRequest>,
) -> Result<Json<AppAdminLoginChallengeResponse>, ApiError> {
    let username = req.username.trim();
    let email = req.email.trim();
    if username.is_empty()
        || email.is_empty()
        || req.password_short.is_empty()
        || req.password_long.is_empty()
        || req.password_hash.is_empty()
        || username.chars().count() > 128
        || email.chars().count() > 320
        || req.password_short.chars().count() > 512
        || req.password_long.chars().count() > 512
        || req.password_hash.chars().count() > 512
    {
        return Err(ApiError::InvalidCredentials);
    }

    let ip = client_ip_from_headers(&headers);
    let email_rate_key = sha256_hex(&email.to_ascii_lowercase());
    check_auth_rate_limit_ex(
        &state.redis,
        &ip,
        Some(&email_rate_key),
        "app_admin_primary",
        5,
        30,
        5,
        20,
    )
    .await?;

    let credentials = configured_admin_credentials()?;
    if !verify_primary_credentials(&state.hasher, &req, &credentials)? {
        figma_observability::audit::record_security_event(
            figma_observability::audit::SecurityEvent {
                action: "app_admin.login.primary_failed",
                actor_user_id: None,
                target: Some(admin_identity_hash(username, email)),
                note: None,
            },
        );
        figma_observability::audit::count_event("figma_app_admin_login_primary_failed_total");
        return Err(ApiError::InvalidCredentials);
    }

    let identity_hash = admin_identity_hash(username, email);
    let telegram = configured_telegram()?;
    let challenge_token = generate_session_token();
    let code = random_admin_otp();
    let otp_pepper = required_admin_env("FIGMA_ADMIN_OTP_PEPPER")?;
    let record = AppAdminChallenge {
        identity_hash: identity_hash.clone(),
        code_hash: admin_otp_hash(&challenge_token, &code, &otp_pepper),
        attempts: 0,
        sent_at: Utc::now().timestamp(),
    };
    stash_admin_challenge(&state, &challenge_token, &record).await?;
    if !reserve_admin_resend_cooldown(&state, &identity_hash).await? {
        delete_admin_challenge(&state, &challenge_token).await?;
        return Err(ApiError::TooManyRequests(
            "wait before requesting another Telegram code".into(),
            admin_telegram_resend_secs(),
        ));
    }
    if let Err(error) = send_telegram_code(&telegram, &code).await {
        let _ = delete_admin_challenge(&state, &challenge_token).await;
        let _ = clear_admin_resend_cooldown(&state, &identity_hash).await;
        return Err(error);
    }

    figma_observability::audit::record_security_event(figma_observability::audit::SecurityEvent {
        action: "app_admin.login.telegram_requested",
        actor_user_id: None,
        target: Some(identity_hash),
        note: None,
    });
    figma_observability::audit::count_event("figma_app_admin_login_telegram_requested_total");

    Ok(Json(AppAdminLoginChallengeResponse {
        two_factor_required: true,
        challenge_token,
        expires_in: admin_challenge_ttl_secs() as i64,
        delivery: "telegram".to_owned(),
    }))
}

pub async fn verify_telegram(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<AppAdminTelegramVerifyRequest>,
) -> Result<(HeaderMap, Json<AppAdminLoginResponse>), ApiError> {
    let challenge_token = req.challenge_token.trim();
    let code = req.code.trim();
    if challenge_token.is_empty()
        || challenge_token.len() > MAX_ADMIN_CHALLENGE_TOKEN_LEN
        || code.len() != 6
        || !code.bytes().all(|value| value.is_ascii_digit())
    {
        return Err(ApiError::InvalidCredentials);
    }

    let ip = client_ip_from_headers(&headers);
    let challenge_rate_key = sha256_hex(challenge_token);
    check_auth_rate_limit_ex(
        &state.redis,
        &ip,
        Some(&challenge_rate_key),
        "app_admin_telegram_verify",
        10,
        50,
        5,
        10,
    )
    .await?;

    let Some(mut record) = take_admin_challenge(&state, challenge_token).await? else {
        return Err(ApiError::InvalidCredentials);
    };
    if record.attempts >= MAX_ADMIN_OTP_ATTEMPTS {
        return Err(ApiError::InvalidCredentials);
    }

    let otp_pepper = required_admin_env("FIGMA_ADMIN_OTP_PEPPER")?;
    let expected_hash = admin_otp_hash(challenge_token, code, &otp_pepper);
    if !constant_time_eq(expected_hash.as_bytes(), record.code_hash.as_bytes()) {
        record.attempts = record.attempts.saturating_add(1);
        if record.attempts < MAX_ADMIN_OTP_ATTEMPTS {
            restash_admin_challenge(&state, challenge_token, &record).await?;
        }
        figma_observability::audit::record_security_event(
            figma_observability::audit::SecurityEvent {
                action: "app_admin.login.telegram_failed",
                actor_user_id: None,
                target: Some(record.identity_hash),
                note: None,
            },
        );
        figma_observability::audit::count_event("figma_app_admin_login_telegram_failed_total");
        return Err(ApiError::InvalidCredentials);
    }

    let mut response = create_admin_session(&state).await?;
    let session_token = response.access_token.clone();
    let mut response_headers = HeaderMap::new();
    response_headers.insert(
        SET_COOKIE,
        admin_session_cookie(&session_token, admin_session_ttl_secs())?,
    );
    if secure_session_cookies_enabled() {
        // Production browsers authenticate with the HttpOnly cookie. Never
        // expose the long-lived owner credential to JavaScript in that mode.
        response.access_token.clear();
        response.token_type = "Cookie".to_owned();
    }
    figma_observability::audit::record_security_event(figma_observability::audit::SecurityEvent {
        action: "app_admin.login.succeeded",
        actor_user_id: None,
        target: Some(record.identity_hash),
        note: None,
    });
    figma_observability::audit::count_event("figma_app_admin_login_total");
    Ok((response_headers, Json(response)))
}

pub async fn logout(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<(HeaderMap, StatusCode), ApiError> {
    let mut response_headers = HeaderMap::new();
    response_headers.insert(SET_COOKIE, clear_admin_session_cookie()?);
    let Some(session_token) = admin_session_from_headers(&headers) else {
        return Ok((response_headers, StatusCode::NO_CONTENT));
    };
    let session_hash = sha256_hex(session_token);
    if let Ok(mut conn) = state.redis.get().await {
        let _: Result<(), _> = conn.del(admin_session_key(&session_hash)).await;
    }
    Ok((response_headers, StatusCode::NO_CONTENT))
}

pub async fn session(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<AppAdminSessionResponse>, ApiError> {
    require_app_admin(&state, &headers).await?;
    let stats = load_stats(&state).await?;
    Ok(Json(AppAdminSessionResponse {
        ok: true,
        total_users: stats.total_users,
        active_users: stats.active_users,
        disabled_users: stats.disabled_users,
        online_24h_users: stats.online_24h_users,
    }))
}

pub async fn list_users(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<ListUsersQuery>,
) -> Result<Json<AppAdminUsersResponse>, ApiError> {
    require_app_admin(&state, &headers).await?;

    let search = query
        .q
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_owned);
    let status = normalize_status(query.status.as_deref())?;
    let limit = query.limit.unwrap_or(DEFAULT_LIMIT).clamp(1, MAX_LIMIT);
    let offset = query.offset.unwrap_or(0).max(0);

    let rows = sqlx::query_as::<_, AppAdminUserRow>(
        r#"
        SELECT
            u.id,
            u.email::text AS email,
            u.display_name,
            u.avatar_url,
            u.created_at,
            u.role,
            u.last_seen_at,
            u.disabled_at,
            u.disabled_reason,
            u.phone_e164,
            u.phone_verified_at,
            u.totp_enabled_at,
            COALESCE((
                SELECT COUNT(*)
                FROM workspace_members wm
                WHERE wm.user_id = u.id
            ), 0) AS workspace_count,
            COALESCE((
                SELECT COUNT(*)
                FROM documents d
                WHERE d.owner_user_id = u.id
                  AND d.deleted_at IS NULL
            ), 0) AS document_count
        FROM users u
        WHERE (
            $1::text IS NULL
            OR u.email::text ILIKE ('%' || $1::text || '%')
            OR u.display_name ILIKE ('%' || $1::text || '%')
            OR u.id::text = $1::text
        )
          AND (
            $2::text = 'all'
            OR ($2::text = 'active' AND u.disabled_at IS NULL)
            OR ($2::text = 'disabled' AND u.disabled_at IS NOT NULL)
          )
        ORDER BY u.created_at DESC, u.id DESC
        LIMIT $3 OFFSET $4
        "#,
    )
    .bind(search.as_deref())
    .bind(status.as_str())
    .bind(limit)
    .bind(offset)
    .fetch_all(&state.pg)
    .await?;

    let total = sqlx::query_scalar::<_, i64>(
        r#"
        SELECT COUNT(*)
        FROM users u
        WHERE (
            $1::text IS NULL
            OR u.email::text ILIKE ('%' || $1::text || '%')
            OR u.display_name ILIKE ('%' || $1::text || '%')
            OR u.id::text = $1::text
        )
          AND (
            $2::text = 'all'
            OR ($2::text = 'active' AND u.disabled_at IS NULL)
            OR ($2::text = 'disabled' AND u.disabled_at IS NOT NULL)
          )
        "#,
    )
    .bind(search.as_deref())
    .bind(status.as_str())
    .fetch_one(&state.pg)
    .await?;

    let stats = load_stats(&state).await?;
    Ok(Json(AppAdminUsersResponse {
        users: rows.into_iter().map(into_response).collect(),
        total,
        limit,
        offset,
        total_users: stats.total_users,
        active_users: stats.active_users,
        disabled_users: stats.disabled_users,
        online_24h_users: stats.online_24h_users,
    }))
}

pub async fn update_user(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(user_id): Path<Uuid>,
    Json(req): Json<AppAdminUpdateUserRequest>,
) -> Result<Json<AppAdminUserResponse>, ApiError> {
    require_app_admin(&state, &headers).await?;

    if !user_exists(&state, user_id).await? {
        return Err(ApiError::NotFound);
    }
    let before = fetch_user(&state, user_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    let mut changed_fields = Vec::new();

    if let Some(display_name) = req.display_name.as_deref() {
        let value = display_name.trim();
        if value.is_empty() {
            return Err(ApiError::BadRequest("display_name cannot be empty".into()));
        }
        if value.chars().count() > 80 {
            return Err(ApiError::BadRequest(
                "display_name cannot be longer than 80 characters".into(),
            ));
        }
        sqlx::query(r#"UPDATE users SET display_name = $2 WHERE id = $1"#)
            .bind(user_id)
            .bind(value)
            .execute(&state.pg)
            .await?;
        if value != before.display_name {
            changed_fields.push("display_name");
        }
    }

    if let Some(role) = req.role.as_deref() {
        let value = role.trim();
        if value.chars().count() > 80 {
            return Err(ApiError::BadRequest(
                "role cannot be longer than 80 characters".into(),
            ));
        }
        sqlx::query(r#"UPDATE users SET role = $2 WHERE id = $1"#)
            .bind(user_id)
            .bind(value)
            .execute(&state.pg)
            .await?;
        if value != before.role {
            changed_fields.push("role");
        }
    }

    if let Some(disabled) = req.disabled {
        if disabled {
            let reason = req
                .disabled_reason
                .as_deref()
                .map(str::trim)
                .filter(|value| !value.is_empty());
            sqlx::query(
                r#"
                UPDATE users
                SET disabled_at = COALESCE(disabled_at, now()),
                    disabled_reason = $2
                WHERE id = $1
                "#,
            )
            .bind(user_id)
            .bind(reason)
            .execute(&state.pg)
            .await?;
            revoke_user_sessions(&state, user_id).await;
            if before.disabled_at.is_none() {
                changed_fields.push("disabled");
            }
        } else {
            sqlx::query(
                r#"
                UPDATE users
                SET disabled_at = NULL,
                    disabled_reason = NULL
                WHERE id = $1
                "#,
            )
            .bind(user_id)
            .execute(&state.pg)
            .await?;
            if before.disabled_at.is_some() {
                changed_fields.push("enabled");
            }
        }
    }

    let Some(row) = fetch_user(&state, user_id).await? else {
        return Err(ApiError::NotFound);
    };
    if !changed_fields.is_empty() {
        crate::app_admin_ops::record_admin_audit(
            &state,
            "user.updated",
            "user",
            Some(user_id.to_string()),
            Some(format!("{} <{}>", row.display_name, row.email)),
            req.disabled_reason
                .as_deref()
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .map(str::to_owned),
            serde_json::json!({
                "changed": changed_fields,
                "before": {
                    "display_name": before.display_name,
                    "role": before.role,
                    "disabled": before.disabled_at.is_some()
                },
                "after": {
                    "display_name": row.display_name,
                    "role": row.role,
                    "disabled": row.disabled_at.is_some()
                }
            }),
        )
        .await?;
    }
    Ok(Json(into_response(row)))
}

pub async fn disable_user(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(user_id): Path<Uuid>,
) -> Result<StatusCode, ApiError> {
    require_app_admin(&state, &headers).await?;
    if !user_exists(&state, user_id).await? {
        return Err(ApiError::NotFound);
    }
    sqlx::query(
        r#"
        UPDATE users
        SET disabled_at = COALESCE(disabled_at, now()),
            disabled_reason = COALESCE(disabled_reason, 'Disabled by app admin')
        WHERE id = $1
        "#,
    )
    .bind(user_id)
    .execute(&state.pg)
    .await?;
    revoke_user_sessions(&state, user_id).await;
    let row = fetch_user(&state, user_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    crate::app_admin_ops::record_admin_audit(
        &state,
        "user.disabled",
        "user",
        Some(user_id.to_string()),
        Some(format!("{} <{}>", row.display_name, row.email)),
        row.disabled_reason.clone(),
        serde_json::json!({}),
    )
    .await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn enable_user(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(user_id): Path<Uuid>,
) -> Result<StatusCode, ApiError> {
    require_app_admin(&state, &headers).await?;
    if !user_exists(&state, user_id).await? {
        return Err(ApiError::NotFound);
    }
    sqlx::query(
        r#"
        UPDATE users
        SET disabled_at = NULL,
            disabled_reason = NULL
        WHERE id = $1
        "#,
    )
    .bind(user_id)
    .execute(&state.pg)
    .await?;
    let row = fetch_user(&state, user_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    crate::app_admin_ops::record_admin_audit(
        &state,
        "user.enabled",
        "user",
        Some(user_id.to_string()),
        Some(format!("{} <{}>", row.display_name, row.email)),
        None,
        serde_json::json!({}),
    )
    .await?;
    Ok(StatusCode::NO_CONTENT)
}

pub(crate) async fn require_app_admin(
    state: &AppState,
    headers: &HeaderMap,
) -> Result<(), ApiError> {
    let Some(session_token) = admin_session_from_headers(headers) else {
        return Err(ApiError::MissingAuth);
    };
    let session_hash = sha256_hex(session_token);
    let mut conn = state
        .redis
        .get()
        .await
        .map_err(|e| ApiError::Internal(anyhow::anyhow!("redis conn: {e}")))?;
    let exists: bool = conn
        .exists(admin_session_key(&session_hash))
        .await
        .map_err(|e| ApiError::Internal(anyhow::anyhow!("redis exists: {e}")))?;
    if !exists {
        Err(ApiError::Forbidden)
    } else {
        Ok(())
    }
}

fn configured_admin_credentials() -> Result<AppAdminCredentialConfig, ApiError> {
    Ok(AppAdminCredentialConfig {
        username: required_admin_env("FIGMA_ADMIN_USERNAME")?,
        email: required_admin_env("FIGMA_ADMIN_EMAIL")?,
        password_short_hash: required_admin_hash_env("FIGMA_ADMIN_PASSWORD_SHORT_HASH")?,
        password_long_hash: required_admin_hash_env("FIGMA_ADMIN_PASSWORD_LONG_HASH")?,
        password_hash_hash: required_admin_hash_env("FIGMA_ADMIN_PASSWORD_HASH_HASH")?,
    })
}

fn configured_telegram() -> Result<TelegramConfig, ApiError> {
    let chat_id = required_admin_env("FIGMA_ADMIN_TELEGRAM_CHAT_ID")?;
    if !is_private_telegram_chat_id(&chat_id) {
        return Err(ApiError::ServiceUnavailable(
            "app admin is disabled because FIGMA_ADMIN_TELEGRAM_CHAT_ID must be a positive private chat ID"
                .into(),
        ));
    }
    Ok(TelegramConfig {
        bot_token: required_admin_env("FIGMA_ADMIN_TELEGRAM_BOT_TOKEN")?,
        chat_id,
        api_base: std::env::var("FIGMA_ADMIN_TELEGRAM_API_BASE")
            .ok()
            .filter(|value| !value.trim().is_empty())
            .map(|value| value.trim_end_matches('/').to_owned())
            .unwrap_or_else(|| "https://api.telegram.org".to_owned()),
    })
}

fn required_admin_env(key: &str) -> Result<String, ApiError> {
    let value = std::env::var(key).unwrap_or_default();
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Err(ApiError::ServiceUnavailable(format!(
            "app admin is disabled because {key} is not configured",
        )));
    }
    Ok(trimmed.to_owned())
}

fn required_admin_hash_env(key: &str) -> Result<String, ApiError> {
    let value = required_admin_env(key)?;
    if !value.starts_with("$argon2id$") {
        return Err(ApiError::ServiceUnavailable(format!(
            "app admin is disabled because {key} is not an Argon2id PHC hash",
        )));
    }
    Ok(value)
}

fn verify_admin_secret(
    hasher: &Argon2idHasher,
    presented: &str,
    expected_hash: &str,
) -> Result<bool, ApiError> {
    hasher.verify(presented, expected_hash).map_err(|error| {
        tracing::error!(%error, "invalid app-admin credential hash configuration");
        ApiError::ServiceUnavailable("app admin credential configuration is invalid".into())
    })
}

fn verify_primary_credentials(
    hasher: &Argon2idHasher,
    request: &AppAdminLoginRequest,
    credentials: &AppAdminCredentialConfig,
) -> Result<bool, ApiError> {
    let normalized_email = request.email.trim().to_ascii_lowercase();
    let configured_email = credentials.email.to_ascii_lowercase();
    let identity_ok =
        constant_time_eq(
            request.username.trim().as_bytes(),
            credentials.username.as_bytes(),
        ) & constant_time_eq(normalized_email.as_bytes(), configured_email.as_bytes());
    let short_ok = verify_admin_secret(
        hasher,
        &request.password_short,
        &credentials.password_short_hash,
    )?;
    let long_ok = verify_admin_secret(
        hasher,
        &request.password_long,
        &credentials.password_long_hash,
    )?;
    let hash_ok = verify_admin_secret(
        hasher,
        &request.password_hash,
        &credentials.password_hash_hash,
    )?;
    Ok(identity_ok & short_ok & long_ok & hash_ok)
}

fn admin_identity_hash(username: &str, email: &str) -> String {
    sha256_hex(&format!(
        "{}\n{}",
        username.trim(),
        email.trim().to_ascii_lowercase()
    ))
}

fn is_private_telegram_chat_id(value: &str) -> bool {
    value.parse::<u64>().is_ok_and(|chat_id| chat_id > 0)
}

fn random_admin_otp() -> String {
    format!("{:06}", OsRng.gen_range(0..1_000_000u32))
}

fn admin_otp_hash(challenge_token: &str, code: &str, pepper: &str) -> String {
    sha256_hex(&format!("{challenge_token}\n{code}\n{pepper}"))
}

async fn create_admin_session(state: &AppState) -> Result<AppAdminLoginResponse, ApiError> {
    let session_token = generate_session_token();
    let session_hash = sha256_hex(&session_token);
    let ttl = admin_session_ttl_secs();
    let mut conn = state
        .redis
        .get()
        .await
        .map_err(|e| ApiError::Internal(anyhow::anyhow!("redis conn: {e}")))?;
    let _: () = conn
        .set_ex(admin_session_key(&session_hash), "1", ttl)
        .await
        .map_err(|e| ApiError::Internal(anyhow::anyhow!("redis set_ex: {e}")))?;
    Ok(AppAdminLoginResponse {
        access_token: session_token,
        token_type: "AdminBearer".to_owned(),
        expires_in: ttl as i64,
    })
}

async fn send_telegram_code(config: &TelegramConfig, code: &str) -> Result<(), ApiError> {
    send_telegram_message(
        config,
        &format!(
            "Figmig admin sign-in code: {code}\n\nExpires in {} minutes. Do not share this code.",
            admin_challenge_ttl_secs().div_ceil(60)
        ),
    )
    .await
}

pub(crate) async fn send_admin_telegram_notice(text: &str) -> Result<(), ApiError> {
    let config = configured_telegram()?;
    send_telegram_message(&config, text).await
}

async fn send_telegram_message(config: &TelegramConfig, text: &str) -> Result<(), ApiError> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(
            TELEGRAM_REQUEST_TIMEOUT_SECS,
        ))
        .build()
        .map_err(|error| ApiError::Internal(anyhow::anyhow!("telegram client: {error}")))?;
    let url = format!("{}/bot{}/sendMessage", config.api_base, config.bot_token);
    let response = client
        .post(url)
        .json(&serde_json::json!({
            "chat_id": config.chat_id,
            "text": text,
            "disable_web_page_preview": true
        }))
        .send()
        .await
        .map_err(|_| {
            tracing::warn!("telegram admin OTP request failed");
            ApiError::ServiceUnavailable("could not deliver Telegram admin code".into())
        })?;
    let status = response.status();
    let payload = response.json::<TelegramSendResponse>().await.map_err(|_| {
        tracing::warn!("telegram admin OTP response was not JSON");
        ApiError::ServiceUnavailable("could not deliver Telegram admin code".into())
    })?;
    if !status.is_success() || !payload.ok {
        tracing::warn!(
            http_status = %status,
            description = payload.description.as_deref().unwrap_or("unknown"),
            "telegram admin OTP rejected",
        );
        return Err(ApiError::ServiceUnavailable(
            "could not deliver Telegram admin code".into(),
        ));
    }
    Ok(())
}

async fn stash_admin_challenge(
    state: &AppState,
    challenge_token: &str,
    challenge: &AppAdminChallenge,
) -> Result<(), ApiError> {
    let payload = serde_json::to_string(challenge)
        .map_err(|error| ApiError::Internal(anyhow::anyhow!("encode challenge: {error}")))?;
    let mut conn = state
        .redis
        .get()
        .await
        .map_err(|error| ApiError::Internal(anyhow::anyhow!("redis conn: {error}")))?;
    let _: () = conn
        .set_ex(
            admin_challenge_key(challenge_token),
            payload,
            admin_challenge_ttl_secs(),
        )
        .await
        .map_err(|error| ApiError::Internal(anyhow::anyhow!("redis set_ex: {error}")))?;
    Ok(())
}

async fn take_admin_challenge(
    state: &AppState,
    challenge_token: &str,
) -> Result<Option<AppAdminChallenge>, ApiError> {
    let mut conn = state
        .redis
        .get()
        .await
        .map_err(|error| ApiError::Internal(anyhow::anyhow!("redis conn: {error}")))?;
    let raw: Option<String> = redis::cmd("GETDEL")
        .arg(admin_challenge_key(challenge_token))
        .query_async(&mut *conn)
        .await
        .map_err(|error| ApiError::Internal(anyhow::anyhow!("redis getdel: {error}")))?;
    raw.map(|value| {
        serde_json::from_str(&value)
            .map_err(|error| ApiError::Internal(anyhow::anyhow!("decode challenge: {error}")))
    })
    .transpose()
}

async fn restash_admin_challenge(
    state: &AppState,
    challenge_token: &str,
    challenge: &AppAdminChallenge,
) -> Result<(), ApiError> {
    let elapsed = (Utc::now().timestamp() - challenge.sent_at).max(0) as u64;
    let remaining = admin_challenge_ttl_secs().saturating_sub(elapsed);
    if remaining == 0 {
        delete_admin_challenge(state, challenge_token).await?;
        return Err(ApiError::InvalidCredentials);
    }
    let payload = serde_json::to_string(challenge)
        .map_err(|error| ApiError::Internal(anyhow::anyhow!("encode challenge: {error}")))?;
    let mut conn = state
        .redis
        .get()
        .await
        .map_err(|error| ApiError::Internal(anyhow::anyhow!("redis conn: {error}")))?;
    let _: () = conn
        .set_ex(admin_challenge_key(challenge_token), payload, remaining)
        .await
        .map_err(|error| ApiError::Internal(anyhow::anyhow!("redis set_ex: {error}")))?;
    Ok(())
}

async fn delete_admin_challenge(state: &AppState, challenge_token: &str) -> Result<(), ApiError> {
    let mut conn = state
        .redis
        .get()
        .await
        .map_err(|error| ApiError::Internal(anyhow::anyhow!("redis conn: {error}")))?;
    let _: () = conn
        .del(admin_challenge_key(challenge_token))
        .await
        .map_err(|error| ApiError::Internal(anyhow::anyhow!("redis del: {error}")))?;
    Ok(())
}

async fn reserve_admin_resend_cooldown(
    state: &AppState,
    identity_hash: &str,
) -> Result<bool, ApiError> {
    let mut conn = state
        .redis
        .get()
        .await
        .map_err(|error| ApiError::Internal(anyhow::anyhow!("redis conn: {error}")))?;
    let result: Option<String> = redis::cmd("SET")
        .arg(admin_resend_key(identity_hash))
        .arg("1")
        .arg("NX")
        .arg("EX")
        .arg(admin_telegram_resend_secs())
        .query_async(&mut *conn)
        .await
        .map_err(|error| ApiError::Internal(anyhow::anyhow!("redis set nx: {error}")))?;
    Ok(result.is_some())
}

async fn clear_admin_resend_cooldown(
    state: &AppState,
    identity_hash: &str,
) -> Result<(), ApiError> {
    let mut conn = state
        .redis
        .get()
        .await
        .map_err(|error| ApiError::Internal(anyhow::anyhow!("redis conn: {error}")))?;
    let _: () = conn
        .del(admin_resend_key(identity_hash))
        .await
        .map_err(|error| ApiError::Internal(anyhow::anyhow!("redis del: {error}")))?;
    Ok(())
}

fn bearer_token(headers: &HeaderMap) -> Option<&str> {
    headers
        .get(axum::http::header::AUTHORIZATION)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| {
            value
                .strip_prefix("Bearer ")
                .or_else(|| value.strip_prefix("bearer "))
        })
        .map(str::trim)
        .filter(|value| !value.is_empty())
}

fn admin_session_from_headers(headers: &HeaderMap) -> Option<&str> {
    headers
        .get(ADMIN_SESSION_HEADER)
        .and_then(|value| value.to_str().ok())
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .or_else(|| bearer_token(headers))
        .or_else(|| cookie_value(headers, ADMIN_SESSION_COOKIE))
}

fn cookie_value<'a>(headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
    headers
        .get(COOKIE)
        .and_then(|value| value.to_str().ok())
        .and_then(|raw| {
            raw.split(';').find_map(|entry| {
                let (candidate, value) = entry.trim().split_once('=')?;
                (candidate == name && !value.is_empty()).then_some(value)
            })
        })
}

fn secure_session_cookies_enabled() -> bool {
    matches!(
        std::env::var("FIGMIG_SECURE_SESSION_COOKIES")
            .unwrap_or_default()
            .trim()
            .to_ascii_lowercase()
            .as_str(),
        "1" | "true" | "yes" | "on"
    )
}

fn admin_session_cookie(token: &str, ttl_secs: u64) -> Result<HeaderValue, ApiError> {
    let secure = if secure_session_cookies_enabled() {
        "; Secure"
    } else {
        ""
    };
    HeaderValue::from_str(&format!(
        "{ADMIN_SESSION_COOKIE}={token}; Path=/; Max-Age={ttl_secs}; HttpOnly; SameSite=Strict{secure}",
    ))
    .map_err(|error| ApiError::Internal(anyhow::anyhow!("admin session cookie: {error}")))
}

fn clear_admin_session_cookie() -> Result<HeaderValue, ApiError> {
    let secure = if secure_session_cookies_enabled() {
        "; Secure"
    } else {
        ""
    };
    HeaderValue::from_str(&format!(
        "{ADMIN_SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict{secure}",
    ))
    .map_err(|error| ApiError::Internal(anyhow::anyhow!("clear admin session cookie: {error}")))
}

fn generate_session_token() -> String {
    let mut bytes = [0u8; 32];
    OsRng.fill_bytes(&mut bytes);
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes)
}

fn admin_session_key(session_hash: &str) -> String {
    format!("app_admin:session:{session_hash}")
}

fn admin_challenge_key(challenge_token: &str) -> String {
    format!("app_admin:challenge:{}", sha256_hex(challenge_token))
}

fn admin_resend_key(identity_hash: &str) -> String {
    format!("app_admin:telegram_resend:{identity_hash}")
}

fn admin_session_ttl_secs() -> u64 {
    std::env::var("FIGMA_ADMIN_SESSION_TTL_SEC")
        .ok()
        .and_then(|value| value.parse::<u64>().ok())
        .filter(|value| *value > 0)
        .unwrap_or(DEFAULT_ADMIN_SESSION_TTL_SECS)
}

fn admin_challenge_ttl_secs() -> u64 {
    std::env::var("FIGMA_ADMIN_OTP_TTL_SEC")
        .ok()
        .and_then(|value| value.parse::<u64>().ok())
        .filter(|value| *value >= 60)
        .unwrap_or(DEFAULT_ADMIN_CHALLENGE_TTL_SECS)
}

fn admin_telegram_resend_secs() -> u64 {
    std::env::var("FIGMA_ADMIN_OTP_RESEND_SEC")
        .ok()
        .and_then(|value| value.parse::<u64>().ok())
        .filter(|value| *value >= 10)
        .unwrap_or(DEFAULT_ADMIN_TELEGRAM_RESEND_SECS)
}

fn constant_time_eq(left: &[u8], right: &[u8]) -> bool {
    if left.len() != right.len() {
        return false;
    }
    let diff = left
        .iter()
        .zip(right.iter())
        .fold(0u8, |acc, (a, b)| acc | (a ^ b));
    diff == 0
}

fn normalize_status(value: Option<&str>) -> Result<String, ApiError> {
    let status = value.unwrap_or("all").trim().to_ascii_lowercase();
    match status.as_str() {
        "all" | "active" | "disabled" => Ok(status),
        _ => Err(ApiError::BadRequest(
            "status must be one of all, active, disabled".into(),
        )),
    }
}

async fn user_exists(state: &AppState, user_id: Uuid) -> Result<bool, ApiError> {
    let exists =
        sqlx::query_scalar::<_, bool>(r#"SELECT EXISTS(SELECT 1 FROM users WHERE id = $1)"#)
            .bind(user_id)
            .fetch_one(&state.pg)
            .await?;
    Ok(exists)
}

async fn fetch_user(state: &AppState, user_id: Uuid) -> Result<Option<AppAdminUserRow>, ApiError> {
    Ok(sqlx::query_as::<_, AppAdminUserRow>(
        r#"
        SELECT
            u.id,
            u.email::text AS email,
            u.display_name,
            u.avatar_url,
            u.created_at,
            u.role,
            u.last_seen_at,
            u.disabled_at,
            u.disabled_reason,
            u.phone_e164,
            u.phone_verified_at,
            u.totp_enabled_at,
            COALESCE((
                SELECT COUNT(*)
                FROM workspace_members wm
                WHERE wm.user_id = u.id
            ), 0) AS workspace_count,
            COALESCE((
                SELECT COUNT(*)
                FROM documents d
                WHERE d.owner_user_id = u.id
                  AND d.deleted_at IS NULL
            ), 0) AS document_count
        FROM users u
        WHERE u.id = $1
        "#,
    )
    .bind(user_id)
    .fetch_optional(&state.pg)
    .await?)
}

struct AppAdminStats {
    total_users: i64,
    active_users: i64,
    disabled_users: i64,
    online_24h_users: i64,
}

async fn load_stats(state: &AppState) -> Result<AppAdminStats, ApiError> {
    let row = sqlx::query(
        r#"
        SELECT
            COUNT(*) AS total_users,
            COUNT(*) FILTER (WHERE disabled_at IS NULL) AS active_users,
            COUNT(*) FILTER (WHERE disabled_at IS NOT NULL) AS disabled_users,
            COUNT(*) FILTER (WHERE last_seen_at > now() - interval '24 hours') AS online_24h_users
        FROM users
        "#,
    )
    .fetch_one(&state.pg)
    .await?;
    Ok(AppAdminStats {
        total_users: row.try_get("total_users")?,
        active_users: row.try_get("active_users")?,
        disabled_users: row.try_get("disabled_users")?,
        online_24h_users: row.try_get("online_24h_users")?,
    })
}

async fn revoke_user_sessions(state: &AppState, user_id: Uuid) {
    if let Ok(sessions) = state.sessions.list_for_user(user_id).await {
        for session in sessions {
            let _ = state.sessions.revoke_by_id(user_id, session.id).await;
        }
    }
}

fn into_response(row: AppAdminUserRow) -> AppAdminUserResponse {
    AppAdminUserResponse {
        id: row.id,
        email: row.email,
        display_name: row.display_name,
        avatar_url: row.avatar_url,
        created_at: row.created_at,
        role: row.role,
        last_seen_at: row.last_seen_at,
        disabled_at: row.disabled_at,
        disabled_reason: row.disabled_reason,
        phone_e164: row.phone_e164,
        phone_verified_at: row.phone_verified_at,
        totp_enabled_at: row.totp_enabled_at,
        workspace_count: row.workspace_count,
        document_count: row.document_count,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn credential_fixture(
        hasher: &Argon2idHasher,
    ) -> (AppAdminCredentialConfig, AppAdminLoginRequest) {
        let request = AppAdminLoginRequest {
            username: "owner".into(),
            email: "owner@example.com".into(),
            password_short: "short-secret".into(),
            password_long: "this-is-the-long-owner-secret".into(),
            password_hash: "third-private-hash-secret".into(),
        };
        let credentials = AppAdminCredentialConfig {
            username: request.username.clone(),
            email: request.email.clone(),
            password_short_hash: hasher.hash(&request.password_short).unwrap(),
            password_long_hash: hasher.hash(&request.password_long).unwrap(),
            password_hash_hash: hasher.hash(&request.password_hash).unwrap(),
        };
        (credentials, request)
    }

    #[test]
    fn primary_credentials_require_all_five_values() {
        let hasher = Argon2idHasher::default();
        let (credentials, request) = credential_fixture(&hasher);
        assert!(verify_primary_credentials(&hasher, &request, &credentials).unwrap());

        let mut wrong_username = request.clone();
        wrong_username.username = "someone-else".into();
        assert!(!verify_primary_credentials(&hasher, &wrong_username, &credentials).unwrap());

        let mut wrong_email = request.clone();
        wrong_email.email = "other@example.com".into();
        assert!(!verify_primary_credentials(&hasher, &wrong_email, &credentials).unwrap());

        let mut wrong_short = request.clone();
        wrong_short.password_short = "wrong".into();
        assert!(!verify_primary_credentials(&hasher, &wrong_short, &credentials).unwrap());

        let mut wrong_long = request.clone();
        wrong_long.password_long = "wrong".into();
        assert!(!verify_primary_credentials(&hasher, &wrong_long, &credentials).unwrap());

        let mut wrong_hash_secret = request;
        wrong_hash_secret.password_hash = "wrong".into();
        assert!(!verify_primary_credentials(&hasher, &wrong_hash_secret, &credentials).unwrap());
    }

    #[test]
    fn primary_email_match_is_case_insensitive() {
        let hasher = Argon2idHasher::default();
        let (credentials, mut request) = credential_fixture(&hasher);
        request.email = "OWNER@EXAMPLE.COM".into();
        assert!(verify_primary_credentials(&hasher, &request, &credentials).unwrap());
    }

    #[test]
    fn otp_hash_is_bound_to_challenge_code_and_pepper() {
        let expected = admin_otp_hash("challenge-a", "123456", "pepper-a");
        assert!(constant_time_eq(
            expected.as_bytes(),
            admin_otp_hash("challenge-a", "123456", "pepper-a").as_bytes(),
        ));
        assert_ne!(
            expected,
            admin_otp_hash("challenge-b", "123456", "pepper-a")
        );
        assert_ne!(
            expected,
            admin_otp_hash("challenge-a", "654321", "pepper-a")
        );
        assert_ne!(
            expected,
            admin_otp_hash("challenge-a", "123456", "pepper-b")
        );
    }

    #[test]
    fn constant_time_compare_rejects_length_and_content_mismatch() {
        assert!(constant_time_eq(b"same", b"same"));
        assert!(!constant_time_eq(b"same", b"diff"));
        assert!(!constant_time_eq(b"short", b"longer"));
    }

    #[test]
    fn generated_challenge_tokens_fit_the_public_input_limit() {
        assert!(generate_session_token().len() <= MAX_ADMIN_CHALLENGE_TOKEN_LEN);
    }

    #[test]
    fn admin_cookie_is_httponly_strict_and_parseable() {
        let cookie = admin_session_cookie("opaque-session", 600).unwrap();
        let serialized = cookie.to_str().unwrap();
        assert!(serialized.starts_with("figmig_admin_session=opaque-session;"));
        assert!(serialized.contains("Path=/"));
        assert!(serialized.contains("Max-Age=600"));
        assert!(serialized.contains("HttpOnly"));
        assert!(serialized.contains("SameSite=Strict"));

        let mut headers = HeaderMap::new();
        headers.insert(
            COOKIE,
            HeaderValue::from_static("theme=dark; figmig_admin_session=opaque-session; other=1"),
        );
        assert_eq!(
            cookie_value(&headers, ADMIN_SESSION_COOKIE),
            Some("opaque-session")
        );
        assert_eq!(cookie_value(&headers, "missing"), None);
    }

    #[test]
    fn clearing_admin_cookie_expires_the_same_httponly_scope() {
        let serialized = clear_admin_session_cookie().unwrap();
        let serialized = serialized.to_str().unwrap();
        assert!(serialized.starts_with("figmig_admin_session=;"));
        assert!(serialized.contains("Path=/"));
        assert!(serialized.contains("Max-Age=0"));
        assert!(serialized.contains("HttpOnly"));
        assert!(serialized.contains("SameSite=Strict"));
    }

    #[test]
    fn private_telegram_chat_ids_reject_groups_and_aliases() {
        assert!(is_private_telegram_chat_id("424242"));
        assert!(!is_private_telegram_chat_id("0"));
        assert!(!is_private_telegram_chat_id("-100424242"));
        assert!(!is_private_telegram_chat_id("@admin-channel"));
    }

    #[tokio::test]
    async fn telegram_transport_sends_code_to_configured_chat() {
        let (payload_tx, mut payload_rx) =
            tokio::sync::mpsc::unbounded_channel::<serde_json::Value>();
        let app = axum::Router::new().route(
            "/botfake-token/sendMessage",
            axum::routing::post(move |Json(payload): Json<serde_json::Value>| {
                let payload_tx = payload_tx.clone();
                async move {
                    payload_tx.send(payload).unwrap();
                    Json(serde_json::json!({ "ok": true }))
                }
            }),
        );
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let server = tokio::spawn(async move {
            axum::serve(listener, app).await.unwrap();
        });
        let config = TelegramConfig {
            bot_token: "fake-token".into(),
            chat_id: "424242".into(),
            api_base: format!("http://{address}"),
        };

        send_telegram_code(&config, "123456").await.unwrap();
        let payload = tokio::time::timeout(std::time::Duration::from_secs(1), payload_rx.recv())
            .await
            .unwrap()
            .unwrap();
        server.abort();

        assert_eq!(payload["chat_id"], "424242");
        assert_eq!(payload["disable_web_page_preview"], true);
        assert!(payload["text"].as_str().unwrap().contains("123456"));
    }
}
