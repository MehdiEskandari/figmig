//! Phone-number login via SMS.ir OTP.
//!
//! Two endpoints:
//!
//!   POST /v1/auth/phone/request-code
//!     Body: `{ phone: "<raw operator input>" }`
//!     Response: `{ challenge_token, expires_in, resend_after,
//!                  dev_code? }`
//!     - normalizes the phone (Persian/Arabic digits + Iran mobile
//!       prefixes accepted)
//!     - mints a 6-digit OTP, hashes it with a server-side pepper,
//!       stashes `{phone_e164, code_hash, attempts:0}` in Redis
//!       under `auth.phone_otp.challenge:<token>` (TTL 120s)
//!     - calls SMS.ir's `/v1/send/verify` template endpoint
//!     - rate-limits by IP and by phone
//!     - in dev (`DEV_RETURN_PHONE_OTP=true`) returns the code in
//!       the response so operators don't need a real SMS line
//!
//!   POST /v1/auth/phone/verify
//!     Body: `{ challenge_token, code }`
//!     Response: standard `TokenResponse` (matches password-login
//!     shape so the frontend's token-stash code path is unchanged)
//!     - looks up the challenge, increments attempts on miss,
//!       deletes it after 5 attempts
//!     - on success: find-or-create user by phone, mint a session +
//!       access JWT exactly like password_login
//!
//! Anti-abuse:
//! - per-IP + per-phone rate limits via existing
//!   `check_auth_rate_limit_ex`
//! - challenge TTL caps OTP validity at 120s
//! - max 5 verify attempts per challenge
//! - 60s resend cooldown per phone via a separate Redis key
//! - codes are stored only as `sha256(phone:code:pepper)`; the
//!   plaintext code never touches disk or logs

use axum::extract::State;
use axum::http::HeaderMap;
use axum::Json;
use chrono::{DateTime, Utc};
use figma_protocol::rest::{
    PhoneRequestCodeRequest, PhoneRequestCodeResponse, PhoneVerifyRequest, TokenResponse,
};
use figma_storage::RedisPool;
use rand::Rng;
use redis::AsyncCommands;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::app_settings::{load_sms_runtime_config, normalize_iran_mobile, smsir_send_verify};
use crate::error::ApiError;
use crate::middleware::{check_auth_rate_limit_ex, client_ip_from_headers};
use crate::state::AppState;
use crate::{tokens, users};

const OTP_DIGITS: u32 = 6;

/// Stash of OTP state in Redis. The challenge_token in the URL/
/// path is the lookup key — value is this JSON blob.
#[derive(Debug, Serialize, Deserialize)]
struct ChallengeRecord {
    phone_e164: String,
    code_hash: String,
    attempts: u32,
    sent_at: i64,
}

fn challenge_key(token: &str) -> String {
    format!("auth.phone_otp.challenge:{token}")
}

fn resend_key(phone_e164: &str) -> String {
    format!("auth.phone_otp.resend:{phone_e164}")
}

/// Resolve the secret used to bind a code to its phone and challenge. A known
/// fallback is acceptable only when the operator explicitly enables the
/// development response path that returns OTPs to the browser.
fn resolve_otp_pepper<'a>(
    configured: Option<&'a str>,
    development_mode: bool,
) -> Result<&'a str, ApiError> {
    if let Some(value) = configured.map(str::trim).filter(|value| !value.is_empty()) {
        return Ok(value);
    }
    if development_mode {
        return Ok("dev-pepper-rotate-in-prod");
    }
    Err(ApiError::ServiceUnavailable(
        "phone OTP pepper not configured".to_owned(),
    ))
}

/// `crate::tokens::sha256_hex(phone:code:pepper)`. Production requires a long
/// server-side `PHONE_OTP_PEPPER`; changing it invalidates in-flight codes.
fn code_hash(phone_e164: &str, code: &str) -> Result<String, ApiError> {
    let configured = std::env::var("PHONE_OTP_PEPPER").ok();
    let pepper = resolve_otp_pepper(configured.as_deref(), dev_return_otp())?;
    Ok(tokens::sha256_hex(&format!("{phone_e164}:{code}:{pepper}")))
}

/// 6-digit zero-padded random OTP. Uses the OS RNG (rand's
/// `thread_rng` wraps `OsRng` on the platforms we target).
fn random_otp() -> String {
    let max = 10u32.pow(OTP_DIGITS);
    let n = rand::thread_rng().gen_range(0..max);
    format!("{:0width$}", n, width = OTP_DIGITS as usize)
}

/// True when DEV_RETURN_PHONE_OTP=true. Dev tooling looks at the
/// returned `dev_code` field instead of needing a real SMS line.
fn dev_return_otp() -> bool {
    std::env::var("DEV_RETURN_PHONE_OTP")
        .map(|v| v.trim().eq_ignore_ascii_case("true"))
        .unwrap_or(false)
}

// ── Redis helpers ──────────────────────────────────────────────

async fn stash_challenge(
    redis: &RedisPool,
    challenge_token: &str,
    record: &ChallengeRecord,
    ttl_seconds: u64,
) -> Result<(), ApiError> {
    let mut conn = redis
        .get()
        .await
        .map_err(|e| ApiError::Internal(anyhow::anyhow!("redis conn: {e}")))?;
    let payload = serde_json::to_string(record)
        .map_err(|e| ApiError::Internal(anyhow::anyhow!("encode challenge: {e}")))?;
    let _: () = conn
        .set_ex(challenge_key(challenge_token), payload, ttl_seconds)
        .await
        .map_err(|e| ApiError::Internal(anyhow::anyhow!("redis set_ex challenge: {e}")))?;
    Ok(())
}

async fn fetch_challenge(
    redis: &RedisPool,
    challenge_token: &str,
) -> Result<Option<ChallengeRecord>, ApiError> {
    let mut conn = redis
        .get()
        .await
        .map_err(|e| ApiError::Internal(anyhow::anyhow!("redis conn: {e}")))?;
    let raw: Option<String> = conn
        .get(challenge_key(challenge_token))
        .await
        .map_err(|e| ApiError::Internal(anyhow::anyhow!("redis get challenge: {e}")))?;
    match raw {
        None => Ok(None),
        Some(s) => serde_json::from_str(&s)
            .map(Some)
            .map_err(|e| ApiError::Internal(anyhow::anyhow!("decode challenge: {e}"))),
    }
}

async fn delete_challenge(redis: &RedisPool, challenge_token: &str) -> Result<(), ApiError> {
    let mut conn = redis
        .get()
        .await
        .map_err(|e| ApiError::Internal(anyhow::anyhow!("redis conn: {e}")))?;
    let _: () = conn
        .del(challenge_key(challenge_token))
        .await
        .map_err(|e| ApiError::Internal(anyhow::anyhow!("redis del challenge: {e}")))?;
    Ok(())
}

async fn set_resend_cooldown(
    redis: &RedisPool,
    phone_e164: &str,
    ttl_seconds: u64,
) -> Result<(), ApiError> {
    let mut conn = redis
        .get()
        .await
        .map_err(|e| ApiError::Internal(anyhow::anyhow!("redis conn: {e}")))?;
    let _: () = conn
        .set_ex(resend_key(phone_e164), "1", ttl_seconds)
        .await
        .map_err(|e| ApiError::Internal(anyhow::anyhow!("redis set_ex resend: {e}")))?;
    Ok(())
}

async fn resend_blocked(redis: &RedisPool, phone_e164: &str) -> Result<bool, ApiError> {
    let mut conn = redis
        .get()
        .await
        .map_err(|e| ApiError::Internal(anyhow::anyhow!("redis conn: {e}")))?;
    let exists: bool = conn
        .exists(resend_key(phone_e164))
        .await
        .map_err(|e| ApiError::Internal(anyhow::anyhow!("redis exists resend: {e}")))?;
    Ok(exists)
}

// ── Handlers ───────────────────────────────────────────────────

pub async fn request_code(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<PhoneRequestCodeRequest>,
) -> Result<Json<PhoneRequestCodeResponse>, ApiError> {
    let (phone_e164, provider_mobile) = normalize_iran_mobile(&req.phone)?;
    let cfg = load_sms_runtime_config(&state.pg).await?;

    let ip = client_ip_from_headers(&headers);
    // Per-IP: 3/min, 20/hour. Per-phone: 3/min, 10/hour. Matches
    // the doc'd recommendation; the limiter writes minute + hour
    // buckets keyed on `phone_otp_request` so the two endpoints
    // (request + verify) account separately.
    check_auth_rate_limit_ex(
        &state.redis,
        &ip,
        Some(&phone_e164),
        "phone_otp_request",
        3,
        20,
        3,
        10,
    )
    .await?;

    if resend_blocked(&state.redis, &phone_e164).await? {
        return Err(ApiError::TooManyRequests(
            "wait before requesting another code".to_owned(),
            cfg.resend_after_seconds,
        ));
    }

    let dev_mode = dev_return_otp();
    if !cfg.enabled && !dev_mode {
        return Err(ApiError::ServiceUnavailable(
            "SMS provider not configured".to_owned(),
        ));
    }

    // Mint code + stash challenge before calling the provider so
    // a slow upstream doesn't lose the code.
    let code = random_otp();
    let challenge_token = Uuid::new_v4().to_string();
    let now_ts = Utc::now().timestamp();
    let record = ChallengeRecord {
        phone_e164: phone_e164.clone(),
        code_hash: code_hash(&phone_e164, &code)?,
        attempts: 0,
        sent_at: now_ts,
    };
    stash_challenge(&state.redis, &challenge_token, &record, cfg.otp_ttl_seconds).await?;

    // Provider call. An enabled provider must accept the send; the only
    // provider-disabled path that reaches here is explicit development mode.
    if cfg.enabled {
        if let Err(provider_err) = smsir_send_verify(&cfg, &provider_mobile, &code).await {
            // Don't leak the code on a failed send — purge.
            let _ = delete_challenge(&state.redis, &challenge_token).await;
            return Err(provider_err);
        }
        // Cooldown only sets on successful send so a 503 lets the
        // user try again immediately on the next request.
        let _ = set_resend_cooldown(&state.redis, &phone_e164, cfg.resend_after_seconds).await;
    } else {
        // Dev mode without provider: still honor cooldown so the
        // limiter behavior matches prod.
        let _ = set_resend_cooldown(&state.redis, &phone_e164, cfg.resend_after_seconds).await;
    }

    figma_observability::audit::record_security_event(figma_observability::audit::SecurityEvent {
        action: "auth.phone_otp.requested",
        actor_user_id: None,
        target: Some(phone_e164.clone()),
        note: None,
    });
    figma_observability::audit::count_event("figma_auth_phone_otp_request_total");

    Ok(Json(PhoneRequestCodeResponse {
        challenge_token,
        expires_in: cfg.otp_ttl_seconds as i64,
        resend_after: cfg.resend_after_seconds as i64,
        dev_code: if dev_mode { Some(code) } else { None },
    }))
}

pub async fn verify(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<PhoneVerifyRequest>,
) -> Result<(HeaderMap, Json<TokenResponse>), ApiError> {
    let cfg = load_sms_runtime_config(&state.pg).await?;
    let token = req.challenge_token.trim();
    let code = req.code.trim();
    if token.is_empty() || code.is_empty() {
        return Err(ApiError::BadRequest(
            "challenge_token and code are required".to_owned(),
        ));
    }

    let ip = client_ip_from_headers(&headers);
    // Per-IP: 10/min, 50/hour. Per-challenge: 5/min, 20/hour. The
    // challenge-side bucket guards the brute-force ceiling for a
    // single OTP; we also enforce a hard 5-attempt cap on the
    // challenge record itself below.
    check_auth_rate_limit_ex(
        &state.redis,
        &ip,
        Some(token),
        "phone_otp_verify",
        10,
        50,
        5,
        20,
    )
    .await?;

    let Some(mut record) = fetch_challenge(&state.redis, token).await? else {
        return Err(ApiError::InvalidCredentials);
    };
    if record.attempts >= cfg.max_attempts {
        delete_challenge(&state.redis, token).await?;
        return Err(ApiError::InvalidCredentials);
    }

    let expected = code_hash(&record.phone_e164, code)?;
    // Constant-time-ish compare. The hex strings are equal-length
    // so `==` already runs in time proportional to the length;
    // good enough for a 64-char SHA-256 hex.
    if expected != record.code_hash {
        record.attempts += 1;
        // Re-stash WITHOUT extending TTL by switching to SETEX on
        // the original key — simplest: same set_ex call refreshes
        // the TTL window, which is acceptable (the OTP still
        // expires absolutely at sent_at + 120s; we'd need to
        // compute remaining TTL to be tight). For now we just
        // re-stash for the full window minus elapsed.
        let elapsed = (Utc::now().timestamp() - record.sent_at).max(0) as u64;
        let remaining = cfg.otp_ttl_seconds.saturating_sub(elapsed).max(1);
        let mut conn = state
            .redis
            .get()
            .await
            .map_err(|e| ApiError::Internal(anyhow::anyhow!("redis conn: {e}")))?;
        let payload = serde_json::to_string(&record)
            .map_err(|e| ApiError::Internal(anyhow::anyhow!("encode challenge: {e}")))?;
        let _: () = conn
            .set_ex(challenge_key(token), payload, remaining)
            .await
            .map_err(|e| ApiError::Internal(anyhow::anyhow!("redis set_ex: {e}")))?;

        figma_observability::audit::record_security_event(
            figma_observability::audit::SecurityEvent {
                action: "auth.phone_otp.verify_failed",
                actor_user_id: None,
                target: Some(record.phone_e164.clone()),
                note: None,
            },
        );
        figma_observability::audit::count_event("figma_auth_phone_otp_verify_failed_total");
        return Err(ApiError::InvalidCredentials);
    }

    // Success — burn the challenge so it can't be reused.
    delete_challenge(&state.redis, token).await?;

    // Find or create the user.
    let phone_e164 = record.phone_e164.clone();
    let user = match users::find_by_phone(&state.pg, &phone_e164).await? {
        Some(u) => u,
        None => {
            let new_id = Uuid::new_v4();
            // Synthetic email satisfies the NOT NULL UNIQUE column
            // on `users.email`. The frontend renders the masked
            // phone in the popover so the user never sees this
            // string directly.
            let synthetic_email = format!("phone:{}@phone.local", phone_e164);
            let display_name = mask_phone_for_display(&phone_e164);
            // Argon2id needs SOMETHING in password_hash. Use a
            // random placeholder; the user can never log in by
            // password until they set one (the phone-OTP flow
            // doesn't accept a password).
            let placeholder = state
                .hasher
                .hash(&format!("phone-otp-{}", Uuid::new_v4()))
                .map_err(ApiError::Internal)?;
            users::insert_phone_user(
                &state.pg,
                new_id,
                &phone_e164,
                &synthetic_email,
                placeholder.as_bytes(),
                &display_name,
            )
            .await?;
            users::find_by_id(&state.pg, new_id)
                .await?
                .ok_or_else(|| ApiError::Internal(anyhow::anyhow!("user vanished post-insert")))?
        }
    };
    if user.disabled_at.is_some() {
        return Err(ApiError::Forbidden);
    }
    // If the user existed but had a stale verified-at (e.g. they
    // started via email then linked their phone elsewhere), keep
    // the row honest. Cheap UPDATE.
    if let Err(e) = users::mark_phone_verified(&state.pg, user.id, &phone_e164).await {
        tracing::warn!(error = ?e, "mark_phone_verified failed");
    }

    // Mint session + JWT exactly like password_login.
    let user_agent = headers
        .get(axum::http::header::USER_AGENT)
        .and_then(|v| v.to_str().ok())
        .map(str::to_string);
    let new = state
        .sessions
        .create(user.id, user_agent, None)
        .await
        .map_err(ApiError::Internal)?;
    let access = state
        .jwt_issuer
        .issue(user.id, new.session.id)
        .map_err(ApiError::Internal)?;
    let ttl = state.jwt_issuer.ttl().num_seconds().max(1);

    figma_observability::audit::record_security_event(figma_observability::audit::SecurityEvent {
        action: "auth.phone_otp.verified",
        actor_user_id: Some(user.id),
        target: Some(new.session.id.to_string()),
        note: None,
    });
    figma_observability::audit::record_security_event(figma_observability::audit::SecurityEvent {
        action: "auth.login",
        actor_user_id: Some(user.id),
        target: Some(new.session.id.to_string()),
        note: Some("phone_otp"),
    });
    figma_observability::audit::count_event("figma_auth_phone_otp_verify_total");
    figma_observability::audit::count_event("figma_auth_login_total");

    let token = TokenResponse::bearer(access, ttl, new.refresh_token);
    let (response_headers, token) =
        crate::session_cookies::token_response(token, state.sessions.ttl_secs())?;
    Ok((response_headers, Json(token)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn production_phone_otp_requires_a_secret_pepper() {
        assert!(resolve_otp_pepper(None, false).is_err());
        assert!(resolve_otp_pepper(Some("   "), false).is_err());
        assert_eq!(
            resolve_otp_pepper(Some("production-secret"), false).unwrap(),
            "production-secret"
        );
    }

    #[test]
    fn explicit_development_mode_keeps_the_local_fallback() {
        assert_eq!(
            resolve_otp_pepper(None, true).unwrap(),
            "dev-pepper-rotate-in-prod"
        );
    }
}

/// "+989123456789" → "0912 *** 6789" (masked, for display_name).
fn mask_phone_for_display(phone_e164: &str) -> String {
    if let Some(national) = phone_e164.strip_prefix("+98") {
        if national.len() == 10 {
            let prefix = &national[..3];
            let suffix = &national[national.len() - 4..];
            return format!("0{prefix} *** {suffix}");
        }
    }
    "Phone user".to_string()
}

// Silence unused-import warnings on type used only inside generic
// closures (DateTime/Utc are used by sent_at in the struct above).
#[allow(dead_code)]
fn _chrono_alive(_: DateTime<Utc>) {}
