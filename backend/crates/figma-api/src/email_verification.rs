//! Authenticated mailbox verification.
//!
//! Possession of an emailed token is not sufficient on its own: redemption is
//! bound to the same authenticated user and the exact email address snapshot
//! present at issuance. This prevents a victim from verifying an attacker's
//! account merely by clicking mail sent after an address-squatting signup.

use std::net::IpAddr;

use axum::extract::State;
use axum::http::StatusCode;
use axum::Json;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use chrono::{DateTime, Utc};
use figma_storage::email_delivery::{record_acceptance, EmailAcceptance};
use rand::rngs::OsRng;
use rand::RngCore;
use uuid::Uuid;

use crate::error::ApiError;
use crate::middleware::{check_user_rate_limit, AuthClaims};
use crate::state::AppState;
use crate::tokens::sha256_hex;

const TOKEN_PREFIX: &str = "fmve_";
const TOKEN_BYTES: usize = 32;
const TOKEN_SUFFIX_LEN: usize = 43;
const TOKEN_TTL_HOURS: i64 = 24;
const RESEND_COOLDOWN_SECONDS: i64 = 60;
const MAX_ISSUES_PER_HOUR: i64 = 5;

#[derive(Debug, serde::Deserialize)]
pub struct ConfirmEmailVerificationRequest {
    token: String,
}

#[derive(sqlx::FromRow)]
struct LockedUserEmail {
    email: String,
    email_verified_at: Option<DateTime<Utc>>,
}

struct IssuedCredential {
    id: Uuid,
    raw_token: String,
    recipient: String,
}

/// Validate all deployment inputs required before a caller can create a new
/// unverified public account or issue a mailbox credential.
pub fn ensure_issuance_ready() -> Result<String, ApiError> {
    issuance_configuration(
        crate::app_settings::email_verification_issuance_enabled(),
        crate::email::configured_provider_supports_external_delivery(),
        std::env::var("FIGMA_EXTERNAL_BASE_URL").ok().as_deref(),
    )
}

fn issuance_configuration(
    enabled: bool,
    external_delivery: bool,
    configured_base: Option<&str>,
) -> Result<String, ApiError> {
    if !enabled {
        return Err(ApiError::ServiceUnavailable(
            "email verification is not enabled".into(),
        ));
    }
    if !external_delivery {
        return Err(ApiError::ServiceUnavailable(
            "email verification requires an external email provider".into(),
        ));
    }
    verified_external_base(configured_base)
}

fn verified_external_base(configured: Option<&str>) -> Result<String, ApiError> {
    let raw = configured.unwrap_or("http://127.0.0.1:8123").trim();
    let parsed = reqwest::Url::parse(raw).map_err(|_| {
        ApiError::ServiceUnavailable("FIGMA_EXTERNAL_BASE_URL is not a valid URL".into())
    })?;
    let host = parsed.host_str().ok_or_else(|| {
        ApiError::ServiceUnavailable("FIGMA_EXTERNAL_BASE_URL must include a host".into())
    })?;
    let loopback = host.eq_ignore_ascii_case("localhost")
        || host
            .parse::<IpAddr>()
            .map(|address| address.is_loopback())
            .unwrap_or(false);
    if parsed.scheme() != "https" && !(parsed.scheme() == "http" && loopback) {
        return Err(ApiError::ServiceUnavailable(
            "FIGMA_EXTERNAL_BASE_URL must use HTTPS outside loopback development".into(),
        ));
    }
    if !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.query().is_some()
        || parsed.fragment().is_some()
        || !matches!(parsed.path(), "" | "/")
    {
        return Err(ApiError::ServiceUnavailable(
            "FIGMA_EXTERNAL_BASE_URL must be an origin without credentials, path, query, or fragment"
                .into(),
        ));
    }
    Ok(parsed.as_str().trim_end_matches('/').to_owned())
}

/// Reject internal synthetic identities before public signup inserts them and
/// again at issuance in case a future call site skips signup validation.
pub fn ensure_verifiable_address(email: &str) -> Result<(), ApiError> {
    let normalized = email.trim().to_ascii_lowercase();
    if normalized.ends_with("@oauth.local") || normalized.ends_with("@phone.local") {
        return Err(ApiError::BadRequest(
            "email address cannot receive verification".into(),
        ));
    }
    Ok(())
}

fn validated_token(raw: &str) -> Result<&str, ApiError> {
    let token = raw.trim();
    let Some(suffix) = token.strip_prefix(TOKEN_PREFIX) else {
        return Err(invalid_token());
    };
    if suffix.len() != TOKEN_SUFFIX_LEN
        || !suffix
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-'))
    {
        return Err(invalid_token());
    }
    Ok(token)
}

fn invalid_token() -> ApiError {
    ApiError::BadRequest("invalid or expired email verification token".into())
}

fn interactive_user_id(claims: &AuthClaims) -> Result<Uuid, ApiError> {
    // PATs (including the explicit `*` scope) and third-party OAuth access
    // tokens are intentionally insufficient for an identity-proof ceremony.
    // Only a first-party interactive session has `scopes = None`.
    if claims.scopes.is_some() {
        return Err(ApiError::Forbidden);
    }
    claims.user_id()
}

fn mint_token() -> (String, String) {
    let mut bytes = [0u8; TOKEN_BYTES];
    OsRng.fill_bytes(&mut bytes);
    let token = format!("{TOKEN_PREFIX}{}", URL_SAFE_NO_PAD.encode(bytes));
    let hash = sha256_hex(&token);
    (token, hash)
}

async fn issue_credential(
    state: &AppState,
    user_id: Uuid,
    enforce_resend_limits: bool,
) -> Result<Option<IssuedCredential>, ApiError> {
    // Issuance and redemption use the same first lock (the user row), so a
    // resend cannot race a successful confirmation or leave two live tokens.
    let mut tx = state.pg.begin().await?;
    let user = sqlx::query_as::<_, LockedUserEmail>(
        r#"
        SELECT email::text AS email, email_verified_at
        FROM users
        WHERE id = $1
        FOR UPDATE
        "#,
    )
    .bind(user_id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(ApiError::NotFound)?;

    if user.email_verified_at.is_some() {
        tx.commit().await?;
        return Ok(None);
    }
    ensure_verifiable_address(&user.email)?;

    if enforce_resend_limits {
        let latest = sqlx::query_scalar::<_, DateTime<Utc>>(
            r#"
            SELECT created_at
            FROM email_verification_tokens
            WHERE user_id = $1
            ORDER BY created_at DESC
            LIMIT 1
            "#,
        )
        .bind(user_id)
        .fetch_optional(&mut *tx)
        .await?;
        if let Some(created_at) = latest {
            let elapsed = Utc::now()
                .signed_duration_since(created_at)
                .num_seconds()
                .max(0);
            if elapsed < RESEND_COOLDOWN_SECONDS {
                return Err(ApiError::TooManyRequests(
                    "wait before requesting another verification email".into(),
                    (RESEND_COOLDOWN_SECONDS - elapsed) as u64,
                ));
            }
        }

        let issued_last_hour = sqlx::query_scalar::<_, i64>(
            r#"
            SELECT COUNT(*)
            FROM email_verification_tokens
            WHERE user_id = $1
              AND created_at > now() - interval '1 hour'
            "#,
        )
        .bind(user_id)
        .fetch_one(&mut *tx)
        .await?;
        if issued_last_hour >= MAX_ISSUES_PER_HOUR {
            return Err(ApiError::TooManyRequests(
                "too many verification emails requested".into(),
                3600,
            ));
        }
    }

    let (raw_token, token_hash) = mint_token();
    let token_id = Uuid::now_v7();
    sqlx::query(
        r#"
        UPDATE email_verification_tokens
        SET used_at = now()
        WHERE user_id = $1 AND used_at IS NULL
        "#,
    )
    .bind(user_id)
    .execute(&mut *tx)
    .await?;
    sqlx::query(
        r#"
        INSERT INTO email_verification_tokens
            (id, user_id, email, token_hash, expires_at)
        VALUES
            ($1, $2, $3::citext, $4, now() + make_interval(hours => $5))
        "#,
    )
    .bind(token_id)
    .bind(user_id)
    .bind(&user.email)
    .bind(token_hash)
    .bind(TOKEN_TTL_HOURS as i32)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    Ok(Some(IssuedCredential {
        id: token_id,
        raw_token,
        recipient: user.email,
    }))
}

async fn retire_failed_delivery(state: &AppState, token_id: Uuid) {
    if let Err(error) = sqlx::query(
        r#"
        DELETE FROM email_verification_tokens
        WHERE id = $1 AND used_at IS NULL
        "#,
    )
    .bind(token_id)
    .execute(&state.pg)
    .await
    {
        tracing::warn!(
            target: "figma_api::email_verification",
            %token_id,
            error = %error,
            "failed to retire an undelivered email verification credential",
        );
    }
}

async fn issue_and_deliver(
    state: &AppState,
    user_id: Uuid,
    base: &str,
    enforce_resend_limits: bool,
) -> Result<(), ApiError> {
    let Some(credential) = issue_credential(state, user_id, enforce_resend_limits).await? else {
        return Ok(());
    };

    // The raw credential is confined to an HTTPS-or-loopback fragment and the
    // email provider request. Fragments never reach edge access logs.
    let verification_url = format!("{base}/invite/#verify-email={}", credential.raw_token);
    let body_text = format!(
        "Verify your Figmig email address by opening this link:\n\n{verification_url}\n\n\
         The link expires in 24 hours and can be used once. If you did not request this, ignore this email.\n"
    );
    let receipt = match crate::email::send(crate::email::Email {
        to: &credential.recipient,
        subject: "Verify your email address",
        body_text: &body_text,
        body_html: None,
    })
    .await
    {
        Ok(receipt) => receipt,
        Err(_) => {
            // The provider did not acknowledge the message. Retire the
            // credential completely so a just-created account can use the
            // separate resend bucket immediately instead of waiting on the DB
            // cooldown for a link it never received.
            retire_failed_delivery(state, credential.id).await;
            return Err(ApiError::ServiceUnavailable(
                "could not send verification email".into(),
            ));
        }
    };

    let acceptance = EmailAcceptance {
        flow: "email_verification",
        source_kind: "email_verification_token",
        source_id: Some(credential.id),
        recipient_user_id: Some(user_id),
        recipient_domain: &receipt.recipient_domain,
        provider: &receipt.provider,
        provider_message_id: receipt.provider_message_id.as_deref(),
        provider_response_code: receipt.response_code,
        accepted_at: receipt.accepted_at,
    };
    if let Err(error) = record_acceptance(&state.pg, &acceptance).await {
        // Provider acceptance already happened. Do not retry and risk sending
        // a duplicate merely because the redacted evidence ledger was down.
        tracing::warn!(
            target: "figma_api::email_verification",
            %user_id,
            token_id = %credential.id,
            provider = %receipt.provider,
            error = %error,
            "email verification acceptance receipt persistence failed",
        );
    }

    figma_observability::audit::record_security_event(figma_observability::audit::SecurityEvent {
        action: "auth.email_verification.requested",
        actor_user_id: Some(user_id),
        target: Some(credential.id.to_string()),
        note: None,
    });
    figma_observability::audit::count_event("figma_auth_email_verification_requested_total");
    Ok(())
}

/// Called only after signup has created the user and interactive session. A
/// transient delivery failure must not strand the account behind a failed
/// signup response; the authenticated resend endpoint remains available.
pub async fn issue_for_signup(state: &AppState, user_id: Uuid) -> Result<(), ApiError> {
    let base = ensure_issuance_ready()?;
    issue_and_deliver(state, user_id, &base, false).await
}

/// `POST /v1/auth/email-verification/request` — authenticated resend.
pub async fn request(
    State(state): State<AppState>,
    claims: AuthClaims,
) -> Result<StatusCode, ApiError> {
    let user_id = interactive_user_id(&claims)?;
    let base = ensure_issuance_ready()?;
    check_user_rate_limit(
        &state.redis,
        user_id,
        "email_verification_request",
        1,
        MAX_ISSUES_PER_HOUR as u32,
    )
    .await?;
    issue_and_deliver(&state, user_id, &base, true).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// `POST /v1/auth/email-verification/confirm` — authenticated, atomic,
/// one-shot redemption. Confirmation stays available if issuance is later
/// disabled so already-delivered links do not become unusable during an
/// operational rollback.
pub async fn confirm(
    State(state): State<AppState>,
    claims: AuthClaims,
    Json(request): Json<ConfirmEmailVerificationRequest>,
) -> Result<StatusCode, ApiError> {
    let user_id = interactive_user_id(&claims)?;
    let raw_token = validated_token(&request.token)?;
    let token_hash = sha256_hex(raw_token);

    let mut tx = state.pg.begin().await?;
    let current_email = sqlx::query_scalar::<_, String>(
        r#"
        SELECT email::text
        FROM users
        WHERE id = $1
        FOR UPDATE
        "#,
    )
    .bind(user_id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(ApiError::NotFound)?;

    let token_id = sqlx::query_scalar::<_, Uuid>(
        r#"
        SELECT id
        FROM email_verification_tokens
        WHERE user_id = $1
          AND email = $2::citext
          AND token_hash = $3
          AND used_at IS NULL
          AND expires_at > now()
        FOR UPDATE
        "#,
    )
    .bind(user_id)
    .bind(&current_email)
    .bind(&token_hash)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(invalid_token)?;

    sqlx::query(
        r#"
        UPDATE users
        SET email_verified_at = COALESCE(email_verified_at, now())
        WHERE id = $1
        "#,
    )
    .bind(user_id)
    .execute(&mut *tx)
    .await?;
    // Consume the redeemed credential and any older active credential in the
    // same transaction. This preserves the one-shot invariant under races.
    sqlx::query(
        r#"
        UPDATE email_verification_tokens
        SET used_at = now()
        WHERE user_id = $1 AND used_at IS NULL
        "#,
    )
    .bind(user_id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    figma_observability::audit::record_security_event(figma_observability::audit::SecurityEvent {
        action: "auth.email_verification.confirmed",
        actor_user_id: Some(user_id),
        target: Some(token_id.to_string()),
        note: None,
    });
    figma_observability::audit::count_event("figma_auth_email_verification_confirmed_total");
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn token_shape_is_strict_and_hash_only_storage_is_stable() {
        let (token, hash) = mint_token();
        assert_eq!(token.len(), TOKEN_PREFIX.len() + TOKEN_SUFFIX_LEN);
        assert_eq!(validated_token(&token).unwrap(), token);
        assert_eq!(hash.len(), 64);
        assert_ne!(hash, token);
        assert!(validated_token("fmve_short").is_err());
        assert!(validated_token(&format!("fmve_{}!", "a".repeat(42))).is_err());
        assert!(validated_token(&format!("fmwi_{}", "a".repeat(43))).is_err());
    }

    #[test]
    fn issuance_configuration_fails_closed() {
        assert!(issuance_configuration(false, true, Some("https://figmig.example")).is_err());
        assert!(issuance_configuration(true, false, Some("https://figmig.example")).is_err());
        assert!(issuance_configuration(true, true, Some("http://figmig.example")).is_err());
        assert!(issuance_configuration(true, true, Some("https://u:p@figmig.example")).is_err());
        assert!(issuance_configuration(true, true, Some("https://figmig.example/app")).is_err());
        assert_eq!(
            issuance_configuration(true, true, Some("https://figmig.example/")).unwrap(),
            "https://figmig.example"
        );
        assert_eq!(
            issuance_configuration(true, true, None).unwrap(),
            "http://127.0.0.1:8123"
        );
    }

    #[test]
    fn synthetic_provider_addresses_cannot_receive_verification() {
        assert!(ensure_verifiable_address("user@oauth.local").is_err());
        assert!(ensure_verifiable_address("+989121234567@phone.local").is_err());
        assert!(ensure_verifiable_address("person@example.com").is_ok());
    }
}
