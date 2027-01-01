//! M14.7: TOTP 2FA enrollment + verification.
//!
//! Flow:
//!   POST /v1/auth/2fa/setup     → generate secret, store unconfirmed
//!                                   (`totp_secret` set, `totp_enabled_at`
//!                                   left NULL), return secret + URI.
//!   POST /v1/auth/2fa/confirm   → verify code, stamp `totp_enabled_at`.
//!                                   This is when the gate flips on.
//!   DELETE /v1/auth/2fa         → clear both columns. Caller must be
//!                                   authenticated and re-enter the password.
//!   GET  /v1/auth/2fa           → status (enabled? when?).
//!
//! Login flow change (handlers::password_login):
//!   After password verify, if `totp_enabled_at IS NOT NULL`:
//!     - require `totp` field on the request
//!     - verify against `totp_secret`
//!     - 401 + code=totp_required when missing
//!     - 401 + code=totp_invalid  when wrong

use axum::extract::State;
use axum::http::StatusCode;
use axum::Json;
use chrono::Utc;
use figma_protocol::rest::{TotpConfirmRequest, TotpSetupResponse, TotpStatusResponse};
use rand::rngs::OsRng;
use rand::RngCore;
use totp_rs::{Algorithm, Secret, TOTP};

use crate::error::ApiError;
use crate::middleware::AuthClaims;
use crate::state::AppState;

const TOTP_ISSUER: &str = "figmig";
const TOTP_DIGITS: usize = 6;
const TOTP_PERIOD: u64 = 30;
const TOTP_SKEW: u8 = 1; // ±30s drift tolerance

/// Helper used by both the setup + confirm + login paths.
fn build_totp(secret_base32: &str, account_label: &str) -> Result<TOTP, ApiError> {
    let raw = Secret::Encoded(secret_base32.to_string())
        .to_bytes()
        .map_err(|e| ApiError::Internal(anyhow::anyhow!("decode totp secret: {e:?}")))?;
    TOTP::new(
        Algorithm::SHA1,
        TOTP_DIGITS,
        TOTP_SKEW,
        TOTP_PERIOD,
        raw,
        Some(TOTP_ISSUER.into()),
        account_label.into(),
    )
    .map_err(|e| ApiError::Internal(anyhow::anyhow!("build totp: {e:?}")))
}

#[derive(serde::Deserialize)]
pub struct Reauthenticate {
    current_password: String,
}

async fn require_password(
    state: &AppState,
    claims: &AuthClaims,
    password: &str,
) -> Result<(), ApiError> {
    if claims.scopes.is_some() {
        return Err(ApiError::Forbidden);
    }
    let id = claims.user_id()?;
    crate::middleware::check_user_rate_limit(&state.redis, id, "totp_reauth", 5, 20).await?;
    let user = crate::users::find_by_id(&state.pg, id)
        .await?
        .ok_or(ApiError::NotFound)?;
    let hash = user
        .password_hash
        .as_deref()
        .and_then(|bytes| std::str::from_utf8(bytes).ok())
        .ok_or(ApiError::InvalidCredentials)?;
    if !state.hasher.verify(password, hash).unwrap_or(false) {
        return Err(ApiError::InvalidCredentials);
    }
    Ok(())
}

/// Generate a fresh random base32 secret + store on the user row.
/// Idempotent: re-calling overwrites the stored unconfirmed secret
/// (the QR you saved earlier becomes invalid). Confirming flips
/// `totp_enabled_at`.
pub async fn setup(
    State(state): State<AppState>,
    claims: AuthClaims,
    Json(req): Json<Reauthenticate>,
) -> Result<Json<TotpSetupResponse>, ApiError> {
    require_password(&state, &claims, &req.current_password).await?;
    if claims.scopes.is_some() {
        return Err(ApiError::Forbidden);
    }
    let user_id = claims.user_id()?;
    let user = crate::users::find_by_id(&state.pg, user_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    if user.totp_enabled_at.is_some() {
        return Err(ApiError::Conflict(
            "2FA is already enabled — disable first to re-enroll".into(),
        ));
    }
    // 20 bytes = 160-bit secret, recommended by RFC 4226.
    let mut secret_bytes = [0u8; 20];
    OsRng.fill_bytes(&mut secret_bytes);
    let secret_b32 = Secret::Raw(secret_bytes.to_vec()).to_encoded().to_string();
    let totp = build_totp(&secret_b32, &user.email)?;
    let uri = totp.get_url();
    // Render a QR PNG too — convenience for the modal UI.
    let qr_png_base64 = totp.get_qr_base64().ok();
    // Store the unconfirmed secret; clear any previous enable.
    let updated =
        sqlx::query("UPDATE users SET totp_secret = $2 WHERE id = $1 AND totp_enabled_at IS NULL")
            .bind(user_id)
            .bind(&secret_b32)
            .execute(&state.pg)
            .await?;
    if updated.rows_affected() != 1 {
        return Err(ApiError::Conflict("2FA is already enabled".into()));
    }
    Ok(Json(TotpSetupResponse {
        secret: secret_b32,
        uri,
        qr_png_base64,
    }))
}

pub async fn confirm(
    State(state): State<AppState>,
    claims: AuthClaims,
    Json(req): Json<TotpConfirmRequest>,
) -> Result<StatusCode, ApiError> {
    if claims.scopes.is_some() {
        return Err(ApiError::Forbidden);
    }
    let user_id = claims.user_id()?;
    crate::middleware::check_user_rate_limit(&state.redis, user_id, "totp_confirm", 5, 20).await?;
    let user = crate::users::find_by_id(&state.pg, user_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    let Some(secret) = user.totp_secret.as_deref() else {
        return Err(ApiError::BadRequest(
            "no totp setup in flight — call /v1/auth/2fa/setup first".into(),
        ));
    };
    if user.totp_enabled_at.is_some() {
        return Err(ApiError::Conflict("2FA already confirmed".into()));
    }
    if !verify_code(secret, &user.email, &req.code)? {
        return Err(ApiError::TotpInvalid);
    }
    let updated = sqlx::query("UPDATE users SET totp_enabled_at = now() WHERE id = $1 AND totp_secret = $2 AND totp_enabled_at IS NULL")
        .bind(user_id).bind(secret).execute(&state.pg).await?;
    if updated.rows_affected() != 1 {
        return Err(ApiError::Conflict("Setup changed. Start again.".into()));
    }
    figma_observability::audit::record_security_event(figma_observability::audit::SecurityEvent {
        action: "totp.enabled",
        actor_user_id: Some(user_id),
        target: None,
        note: None,
    });
    figma_observability::audit::count_event("figma_totp_enabled_total");
    Ok(StatusCode::NO_CONTENT)
}

pub async fn disable(
    State(state): State<AppState>,
    claims: AuthClaims,
    Json(req): Json<Reauthenticate>,
) -> Result<StatusCode, ApiError> {
    require_password(&state, &claims, &req.current_password).await?;
    let user_id = claims.user_id()?;
    sqlx::query!(
        r#"UPDATE users SET totp_secret = NULL, totp_enabled_at = NULL WHERE id = $1"#,
        user_id,
    )
    .execute(&state.pg)
    .await?;
    figma_observability::audit::record_security_event(figma_observability::audit::SecurityEvent {
        action: "totp.disabled",
        actor_user_id: Some(user_id),
        target: None,
        note: None,
    });
    figma_observability::audit::count_event("figma_totp_disabled_total");
    Ok(StatusCode::NO_CONTENT)
}

pub async fn status(
    State(state): State<AppState>,
    claims: AuthClaims,
) -> Result<Json<TotpStatusResponse>, ApiError> {
    if claims.scopes.is_some() {
        return Err(ApiError::Forbidden);
    }
    let user_id = claims.user_id()?;
    let user = crate::users::find_by_id(&state.pg, user_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    Ok(Json(TotpStatusResponse {
        enabled: user.totp_enabled_at.is_some(),
        enabled_at: user.totp_enabled_at,
    }))
}

/// Called by handlers::password_login after password verify when
/// the user row has totp_enabled_at IS NOT NULL.
pub fn check_login_code(
    secret_b32: &str,
    account_label: &str,
    code: Option<&str>,
) -> Result<(), ApiError> {
    let Some(code) = code.map(str::trim).filter(|s| !s.is_empty()) else {
        return Err(ApiError::TotpRequired);
    };
    if verify_code(secret_b32, account_label, code)? {
        Ok(())
    } else {
        Err(ApiError::TotpInvalid)
    }
}

fn verify_code(secret_b32: &str, account_label: &str, code: &str) -> Result<bool, ApiError> {
    let totp = build_totp(secret_b32, account_label)?;
    let now = Utc::now().timestamp() as u64;
    Ok(totp.check(code, now))
}
