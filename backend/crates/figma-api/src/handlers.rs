//! Request handlers for `/v1/*`.

use std::sync::OnceLock;

use axum::extract::State;
use axum::http::header::USER_AGENT;
use axum::http::{HeaderMap, StatusCode};
use axum::Json;
use figma_auth::Argon2idHasher;
use figma_protocol::rest::{
    ChangePasswordRequest, FeatureFlagsResponse, LoginResponse, LogoutRequest, MeResponse,
    MyActivityEntry, MyCommentEntry, MyCommentsResponse, MyRecentActivityResponse, MyStatsResponse,
    PasswordLoginRequest, PasswordResetConfirmRequest, PasswordResetRequest,
    PasswordResetRequestResponse, PatchMeRequest, RefreshRequest, ResolveUserRequest,
    ResolveUserResponse, SessionEntryResponse, SessionsListResponse, SignupRequest, TokenResponse,
    TotpChallengeRequest, TotpChallengeResponse,
};
use figma_storage::email_delivery::{record_acceptance, EmailAcceptance};
use redis::AsyncCommands;
use uuid::Uuid;

use crate::error::ApiError;
use crate::middleware::{
    check_auth_rate_limit_ex, check_user_rate_limit, client_ip_from_headers, AuthClaims,
};
use crate::state::AppState;
use crate::tokens::sha256_hex;
use crate::users;

/// Minimum password length accepted by signup + password reset.
/// 8 chars matches the user's prompt; deliberately lenient to keep
/// the dev path short. M16+ should layer in zxcvbn-style strength
/// checks when emails are real.
const MIN_PASSWORD_LEN: usize = 8;

/// Maximum length for the signup display_name. Mirrors patch_me.
const MAX_SIGNUP_DISPLAY_NAME_LEN: usize = 80;

/// Redis key + TTL for the 2FA login challenge. The frontend gets
/// a UUID back on the first password POST, then trades it for
/// tokens within 5 minutes.
const TOTP_CHALLENGE_TTL_SECS: u64 = 300;
fn totp_challenge_key(challenge: &str) -> String {
    format!("auth.totp_challenge.{}", challenge)
}

// `/healthz` and `/readyz` live in `ops.rs`; this module is for
// `/v1/*` business handlers only.

/// Reference Argon2id hash used to equalize timing on unknown-email logins.
/// Computed lazily on first login and pinned for the lifetime of the process.
static DUMMY_HASH: OnceLock<String> = OnceLock::new();

fn dummy_hash_for(hasher: &Argon2idHasher) -> &'static str {
    DUMMY_HASH
        .get_or_init(|| {
            hasher
                .hash("__figma_timing_pad__")
                .expect("dummy hash with valid params")
        })
        .as_str()
}

pub async fn password_login(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<PasswordLoginRequest>,
) -> Result<(HeaderMap, Json<LoginResponse>), ApiError> {
    if req.email.trim().is_empty() || req.password.is_empty() {
        return Err(ApiError::InvalidCredentials);
    }

    // M16.x: brute-force rate limit. Per-IP at 5/min + 50/hour, plus
    // per-email at 5/min + 30/hour so an attacker spraying a single
    // account from many IPs still hits the email ceiling. The check
    // runs BEFORE any DB work / argon2 verify — we want a 429 to be
    // cheap for the limited caller and we don't want to write an
    // audit row for an attempt that we never evaluated.
    let ip = client_ip_from_headers(&headers);
    check_auth_rate_limit_ex(
        &state.redis,
        &ip,
        Some(req.email.trim()),
        "password_login",
        5,
        50,
        5,
        30,
    )
    .await?;

    let candidate = users::find_by_email(&state.pg, req.email.trim()).await?;

    // Always run the password verify (against dummy on user miss) so login
    // timing does not leak whether an email exists.
    let stored_hash: String = candidate
        .as_ref()
        .and_then(|u| u.password_hash.as_ref())
        .and_then(|b| std::str::from_utf8(b).ok().map(str::to_owned))
        .unwrap_or_else(|| dummy_hash_for(&state.hasher).to_owned());

    let password_ok = state
        .hasher
        .verify(&req.password, &stored_hash)
        .unwrap_or(false);

    let (Some(user), true) = (candidate, password_ok) else {
        return Err(ApiError::InvalidCredentials);
    };

    if user.disabled_at.is_some() {
        return Err(ApiError::Forbidden);
    }

    // M14.7 / M16.x: when the user has 2FA enabled and the request
    // didn't already carry a code we issue a short-lived challenge
    // token instead of tokens. The client then POSTs the 6-digit
    // code (+ this challenge) to `/v1/auth/password/totp`.
    //
    // The legacy `totp` field on PasswordLoginRequest still works
    // — when present + valid we fall through to the normal token
    // mint below. That keeps API clients that always send the code
    // in a single round-trip happy.
    if user.totp_enabled_at.is_some() {
        let Some(secret) = user.totp_secret.as_deref() else {
            return Err(ApiError::Internal(anyhow::anyhow!(
                "totp_enabled_at set but totp_secret NULL"
            )));
        };
        match req.totp.as_deref() {
            Some(code) if !code.trim().is_empty() => {
                crate::totp::check_login_code(secret, &user.email, Some(code))?;
            }
            _ => {
                // Issue a challenge and bail. The frontend swaps to a
                // 6-digit code panel and trades the challenge for
                // tokens via /v1/auth/password/totp.
                let challenge_token = Uuid::new_v4().to_string();
                let key = totp_challenge_key(&challenge_token);
                let mut conn = state
                    .redis
                    .get()
                    .await
                    .map_err(|e| ApiError::Internal(anyhow::anyhow!("redis conn: {e}")))?;
                let _: () = conn
                    .set_ex(&key, user.id.to_string(), TOTP_CHALLENGE_TTL_SECS)
                    .await
                    .map_err(|e| ApiError::Internal(anyhow::anyhow!("redis set_ex: {e}")))?;
                return Ok((
                    HeaderMap::new(),
                    Json(LoginResponse::TotpRequired(TotpChallengeResponse {
                        totp_required: true,
                        challenge_token,
                    })),
                ));
            }
        }
    }

    let user_agent = headers
        .get(USER_AGENT)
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

    figma_observability::audit::record_security_event(figma_observability::audit::SecurityEvent {
        action: "auth.login",
        actor_user_id: Some(user.id),
        target: Some(new.session.id.to_string()),
        note: None,
    });
    figma_observability::audit::count_event("figma_auth_login_total");

    let token = TokenResponse::bearer(
        access,
        state.jwt_issuer.ttl().num_seconds(),
        new.refresh_token,
    );
    let (response_headers, token) =
        crate::session_cookies::token_response(token, state.sessions.ttl_secs())?;
    Ok((response_headers, Json(LoginResponse::Tokens(token))))
}

/// `POST /v1/auth/password/totp` — second step of a 2FA login.
/// Caller hands us the challenge token returned from a 401-ish
/// first POST plus the 6-digit code; we verify the code against
/// the user's stored secret and mint tokens.
pub async fn password_login_totp(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<TotpChallengeRequest>,
) -> Result<(HeaderMap, Json<TokenResponse>), ApiError> {
    let challenge = req.challenge_token.trim();
    if challenge.is_empty() || req.totp_code.trim().is_empty() {
        return Err(ApiError::TotpInvalid);
    }
    let key = totp_challenge_key(challenge);
    let mut conn = state
        .redis
        .get()
        .await
        .map_err(|e| ApiError::Internal(anyhow::anyhow!("redis conn: {e}")))?;
    let raw: Option<String> = conn
        .get(&key)
        .await
        .map_err(|e| ApiError::Internal(anyhow::anyhow!("redis get: {e}")))?;
    let Some(user_id_str) = raw else {
        return Err(ApiError::TotpInvalid);
    };
    let user_id = Uuid::parse_str(&user_id_str)
        .map_err(|e| ApiError::Internal(anyhow::anyhow!("challenge user_id parse: {e}")))?;

    let user = users::find_by_id(&state.pg, user_id)
        .await?
        .ok_or(ApiError::InvalidCredentials)?;

    if user.disabled_at.is_some() {
        return Err(ApiError::Forbidden);
    }

    let Some(secret) = user.totp_secret.as_deref() else {
        return Err(ApiError::Internal(anyhow::anyhow!(
            "totp challenge resolved to user without totp_secret"
        )));
    };
    crate::totp::check_login_code(secret, &user.email, Some(&req.totp_code))?;

    // One-shot challenge — burn it before minting tokens so it
    // can't be replayed even if the next steps were to fail.
    let _: i64 = conn
        .del(&key)
        .await
        .map_err(|e| ApiError::Internal(anyhow::anyhow!("redis del: {e}")))?;

    let user_agent = headers
        .get(USER_AGENT)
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

    figma_observability::audit::record_security_event(figma_observability::audit::SecurityEvent {
        action: "auth.login.totp",
        actor_user_id: Some(user.id),
        target: Some(new.session.id.to_string()),
        note: None,
    });
    figma_observability::audit::count_event("figma_auth_login_total");

    let token = TokenResponse::bearer(
        access,
        state.jwt_issuer.ttl().num_seconds(),
        new.refresh_token,
    );
    let (response_headers, token) =
        crate::session_cookies::token_response(token, state.sessions.ttl_secs())?;
    Ok((response_headers, Json(token)))
}

/// `POST /v1/auth/signup` — self-serve registration. Hashes with
/// the same Argon2id parameters login uses, inserts a `users` row,
/// then mints tokens the way password_login would. Returns 409 on
/// duplicate email; the response shape is the regular `TokenResponse`
/// so the frontend can stash + redirect identically.
pub async fn signup(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<SignupRequest>,
) -> Result<(HeaderMap, Json<TokenResponse>), ApiError> {
    let public_signup_enabled = crate::app_settings::load_general_settings(&state.pg)
        .await?
        .public_signup_enabled;
    if !public_signup_enabled {
        return Err(ApiError::Forbidden);
    }
    // Fail before any account mutation unless a real external provider and a
    // safe fragment-link origin are configured.
    crate::email_verification::ensure_issuance_ready()?;
    let email = req.email.trim();
    let display_name = req.display_name.trim();

    // M16.x: rate limit signups to slow account-spray + email
    // enumeration bots. Per-IP only (3/min, 20/hour) — we *also*
    // pass the email so a bot that rotates IPs but reuses the same
    // address still trips the per-id ceiling. The check runs before
    // structural validation so even malformed input can't be used
    // to amplify load.
    let ip = client_ip_from_headers(&headers);
    check_auth_rate_limit_ex(&state.redis, &ip, Some(email), "signup", 3, 20, 3, 20).await?;

    if email.is_empty() {
        return Err(ApiError::BadRequest("email is required".into()));
    }
    // Cheap structural sanity — real validation is the CITEXT
    // column's CHECK + the DB's unique constraint.
    if !email.contains('@') || email.len() > 254 {
        return Err(ApiError::BadRequest("email is not valid".into()));
    }
    crate::email_verification::ensure_verifiable_address(email)?;
    if display_name.is_empty() {
        return Err(ApiError::BadRequest("display_name is required".into()));
    }
    if display_name.chars().count() > MAX_SIGNUP_DISPLAY_NAME_LEN {
        return Err(ApiError::BadRequest(format!(
            "display_name longer than {MAX_SIGNUP_DISPLAY_NAME_LEN} characters",
        )));
    }
    if req.password.len() < MIN_PASSWORD_LEN {
        return Err(ApiError::BadRequest(format!(
            "password must be at least {MIN_PASSWORD_LEN} characters",
        )));
    }

    // Pre-check rather than relying on the unique constraint —
    // gives a friendlier 409 and skips the (expensive) argon2 hash
    // on a known-duplicate.
    if users::find_by_email(&state.pg, email).await?.is_some() {
        return Err(ApiError::Conflict("email already registered".into()));
    }

    let hash = state
        .hasher
        .hash(&req.password)
        .map_err(ApiError::Internal)?;
    let user_id = Uuid::new_v4();

    // The unique constraint is the source of truth: if a race
    // raced us between the find_by_email above and this INSERT,
    // sqlx returns DatabaseError → we map to 409 instead of 500.
    if let Err(e) = users::insert(
        &state.pg,
        user_id,
        email,
        hash.as_bytes(),
        display_name,
        None,
    )
    .await
    {
        match &e {
            sqlx::Error::Database(db) if db.constraint() == Some("users_email_key") => {
                return Err(ApiError::Conflict("email already registered".into()));
            }
            _ => return Err(ApiError::from(e)),
        }
    }

    let user_agent = headers
        .get(USER_AGENT)
        .and_then(|v| v.to_str().ok())
        .map(str::to_string);

    let new = state
        .sessions
        .create(user_id, user_agent, None)
        .await
        .map_err(ApiError::Internal)?;

    let access = state
        .jwt_issuer
        .issue(user_id, new.session.id)
        .map_err(ApiError::Internal)?;

    // The account and its interactive session already exist. A transient
    // provider failure must not turn this into an orphaning 5xx; the returned
    // session can use the authenticated resend endpoint.
    if let Err(error) = crate::email_verification::issue_for_signup(&state, user_id).await {
        tracing::warn!(
            target: "figma_api::handlers",
            %user_id,
            error = %error,
            "signup completed but verification email delivery did not complete",
        );
    }

    figma_observability::audit::record_security_event(figma_observability::audit::SecurityEvent {
        action: "auth.signup",
        actor_user_id: Some(user_id),
        target: Some(new.session.id.to_string()),
        note: None,
    });
    figma_observability::audit::count_event("figma_auth_signup_total");

    let token = TokenResponse::bearer(
        access,
        state.jwt_issuer.ttl().num_seconds(),
        new.refresh_token,
    );
    let (response_headers, token) =
        crate::session_cookies::token_response(token, state.sessions.ttl_secs())?;
    Ok((response_headers, Json(token)))
}

fn reset_request_response(
    raw_token: String,
    dev_flag: Option<&str>,
) -> PasswordResetRequestResponse {
    let enabled = dev_flag.is_some_and(|value| value.trim().eq_ignore_ascii_case("true"));
    PasswordResetRequestResponse {
        dev_token: enabled.then_some(raw_token),
    }
}

/// `POST /v1/auth/password-reset/request` — start a password
/// reset. Always returns 200 so the caller can't enumerate which
/// emails belong to real accounts. When the email DOES map to a
/// user we insert a row in `password_reset_tokens` with a fresh
/// 32-byte secret (sha256 hashed at rest, three-day expiry).
///
/// The selected transactional-email provider delivers the reset
/// link. Only isolated development instances without an inbox should
/// explicitly set `DEV_RETURN_RESET_TOKEN=true` to receive `dev_token`.
pub async fn password_reset_request(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<PasswordResetRequest>,
) -> Result<Json<PasswordResetRequestResponse>, ApiError> {
    let email = req.email.trim();
    if email.is_empty() {
        return Err(ApiError::BadRequest("email is required".into()));
    }

    // M16.x: rate limit reset requests — both to slow email-spray
    // attacks and to keep the outbound mail budget bounded. Per-IP
    // 3/min + 10/hour, per-email 3/hour. We deliberately reuse the
    // 3/min minute-ceiling for both axes since a single legitimate
    // user shouldn't be hitting the endpoint more than that.
    let ip = client_ip_from_headers(&headers);
    check_auth_rate_limit_ex(
        &state.redis,
        &ip,
        Some(email),
        "password_reset_request",
        3,
        10,
        3,
        3,
    )
    .await?;

    let candidate = users::find_by_email(&state.pg, email).await?;
    let Some(user) = candidate else {
        // Unknown email — still 200, no token. Don't leak.
        return Ok(Json(PasswordResetRequestResponse::default()));
    };

    // 32 bytes of randomness, URL-safe base64. Stored as
    // sha256-hex; raw value only crosses the wire in dev mode.
    use base64::engine::general_purpose::URL_SAFE_NO_PAD;
    use base64::Engine;
    use rand::rngs::OsRng;
    use rand::RngCore;
    let mut bytes = [0u8; 32];
    OsRng.fill_bytes(&mut bytes);
    let raw_token = URL_SAFE_NO_PAD.encode(bytes);
    let token_hash = sha256_hex(&raw_token);

    let reset_token_id = sqlx::query_scalar::<_, Uuid>(
        r#"
        INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
        VALUES ($1, $2, now() + interval '3 days')
        RETURNING id
        "#,
    )
    .bind(user.id)
    .bind(&token_hash)
    .fetch_one(&state.pg)
    .await?;

    figma_observability::audit::record_security_event(figma_observability::audit::SecurityEvent {
        action: "auth.password_reset.requested",
        actor_user_id: Some(user.id),
        target: None,
        note: None,
    });
    figma_observability::audit::count_event("figma_auth_password_reset_request_total");

    // The token is already persisted, so a delivery failure must
    // not surface to the caller — await the provider's bounded
    // transaction, log any failure, and preserve the generic 200.
    let base = std::env::var("FIGMA_EXTERNAL_BASE_URL")
        .unwrap_or_else(|_| "http://127.0.0.1:8123".to_string());
    let trimmed_base = base.trim_end_matches('/');
    let reset_url = format!("{trimmed_base}/login/#/reset/{raw_token}");
    let rendered = crate::email::password_reset(&reset_url, trimmed_base);
    match crate::email::send(crate::email::Email {
        to: &user.email,
        subject: &rendered.subject,
        body_text: &rendered.body_text,
        body_html: Some(&rendered.body_html),
    })
    .await
    {
        Ok(receipt) => {
            let acceptance = EmailAcceptance {
                flow: "password_reset",
                source_kind: "password_reset_token",
                source_id: Some(reset_token_id),
                recipient_user_id: Some(user.id),
                recipient_domain: &receipt.recipient_domain,
                provider: &receipt.provider,
                provider_message_id: receipt.provider_message_id.as_deref(),
                provider_response_code: receipt.response_code,
                accepted_at: receipt.accepted_at,
            };
            if let Err(err) = record_acceptance(&state.pg, &acceptance).await {
                // The provider already accepted the message; never retry it
                // just because the redacted evidence ledger was unavailable.
                tracing::warn!(
                    target: "figma_api::handlers",
                    user_id = %user.id,
                    provider = %receipt.provider,
                    provider_message_id = %receipt.provider_message_id.as_deref().unwrap_or(""),
                    error = %err,
                    "password_reset acceptance receipt persistence failed",
                );
            }
        }
        Err(err) => {
            tracing::warn!(
                target: "figma_api::handlers",
                user_id = %user.id,
                error = %err,
                "password_reset email dispatch failed",
            );
        }
    }

    Ok(Json(reset_request_response(
        raw_token,
        std::env::var("DEV_RETURN_RESET_TOKEN").ok().as_deref(),
    )))
}

/// `POST /v1/auth/password-reset/confirm` — redeem a token and
/// install a new password hash. Marks the row `used_at = now()`
/// so the same token can't redeem twice.
pub async fn password_reset_confirm(
    State(state): State<AppState>,
    Json(req): Json<PasswordResetConfirmRequest>,
) -> Result<StatusCode, ApiError> {
    if req.new_password.len() < MIN_PASSWORD_LEN {
        return Err(ApiError::BadRequest(format!(
            "password must be at least {MIN_PASSWORD_LEN} characters",
        )));
    }
    let token = req.token.trim();
    if token.is_empty() {
        return Err(ApiError::BadRequest("token is required".into()));
    }

    let token_hash = sha256_hex(token);
    let row = sqlx::query!(
        r#"
        SELECT id, user_id
        FROM password_reset_tokens
        WHERE token_hash = $1
          AND used_at IS NULL
          AND expires_at > now()
        "#,
        token_hash,
    )
    .fetch_optional(&state.pg)
    .await?
    .ok_or(ApiError::BadRequest(
        "reset token is invalid or expired".into(),
    ))?;

    let hash = state
        .hasher
        .hash(&req.new_password)
        .map_err(ApiError::Internal)?;

    // Mark used + rotate the password hash in a single TX so a
    // crash mid-write can't leave a used token with a stale hash.
    let mut tx = state.pg.begin().await?;
    sqlx::query!(
        r#"UPDATE users SET password_hash = $1 WHERE id = $2"#,
        hash.as_bytes(),
        row.user_id,
    )
    .execute(&mut *tx)
    .await?;
    sqlx::query!(
        r#"UPDATE password_reset_tokens SET used_at = now() WHERE id = $1"#,
        row.id,
    )
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    figma_observability::audit::record_security_event(figma_observability::audit::SecurityEvent {
        action: "auth.password_reset.confirmed",
        actor_user_id: Some(row.user_id),
        target: None,
        note: None,
    });
    figma_observability::audit::count_event("figma_auth_password_reset_confirm_total");

    Ok(StatusCode::NO_CONTENT)
}

pub async fn refresh(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<RefreshRequest>,
) -> Result<(HeaderMap, Json<TokenResponse>), ApiError> {
    let refresh_token = crate::session_cookies::request_refresh_token(&headers, &req.refresh_token)
        .ok_or(ApiError::InvalidRefreshToken)?;

    let rotated = state
        .sessions
        .rotate(refresh_token)
        .await
        .map_err(ApiError::Internal)?
        .ok_or(ApiError::InvalidRefreshToken)?;

    if users::is_disabled(&state.pg, rotated.session.user_id).await? {
        let _ = state
            .sessions
            .revoke_by_id(rotated.session.user_id, rotated.session.id)
            .await;
        return Err(ApiError::Forbidden);
    }

    let access = state
        .jwt_issuer
        .issue(rotated.session.user_id, rotated.session.id)
        .map_err(ApiError::Internal)?;

    let token = TokenResponse::bearer(
        access,
        state.jwt_issuer.ttl().num_seconds(),
        rotated.refresh_token,
    );
    let (response_headers, token) =
        crate::session_cookies::token_response(token, state.sessions.ttl_secs())?;
    Ok((response_headers, Json(token)))
}

/// `GET /v1/auth/verify` — narrow authentication subrequest target for the
/// production edge. nginx calls this endpoint before forwarding expensive
/// converter uploads. The bearer is validated by `AuthClaims`; no token,
/// claims, or user data is returned to nginx or the browser.
pub async fn verify_session(_claims: AuthClaims) -> StatusCode {
    StatusCode::NO_CONTENT
}

pub async fn logout(
    State(state): State<AppState>,
    claims: AuthClaims,
    headers: HeaderMap,
    Json(req): Json<LogoutRequest>,
) -> Result<(HeaderMap, StatusCode), ApiError> {
    let request_token = req.refresh_token.as_deref().unwrap_or_default();
    if let Some(token) = crate::session_cookies::request_refresh_token(&headers, request_token) {
        let _ = state
            .sessions
            .revoke(token)
            .await
            .map_err(ApiError::Internal)?;
    }
    figma_observability::audit::record_security_event(figma_observability::audit::SecurityEvent {
        action: "auth.logout",
        actor_user_id: claims.user_id().ok(),
        target: None,
        note: None,
    });
    figma_observability::audit::count_event("figma_auth_logout_total");
    // Access token expires within 15 minutes; we do not maintain a denylist.
    Ok((
        crate::session_cookies::clear_refresh_cookie_headers()?,
        StatusCode::NO_CONTENT,
    ))
}

/// Fetch the sorted list of OAuth providers currently linked to
/// `user_id` from `oauth_identity_links`. Returned as `Vec<String>`
/// so the wire DTO stays serde-friendly. `ORDER BY provider` keeps
/// the array stable across calls — the Settings UI can diff/render
/// without sorting client-side. Empty when the user has no third-
/// party links (password-only account); never errors fatally — a
/// DB hiccup here surfaces as `ApiError::Internal` upstream.
///
/// Used by `me`, `patch_me`, and `upload_avatar` to populate the
/// `linked_oauth_providers` field on `MeResponse` so every refresh
/// of the profile DTO carries the up-to-date set.
async fn linked_oauth_providers_for(
    pool: &figma_storage::PgPool,
    user_id: Uuid,
) -> sqlx::Result<Vec<String>> {
    let rows = sqlx::query_scalar!(
        r#"
        SELECT provider
        FROM oauth_identity_links
        WHERE user_id = $1
        ORDER BY provider
        "#,
        user_id
    )
    .fetch_all(pool)
    .await?;
    Ok(rows)
}

pub async fn me(
    State(state): State<AppState>,
    claims: AuthClaims,
) -> Result<Json<MeResponse>, ApiError> {
    let user_id = claims.user_id()?;
    crate::middleware::require_scope(&claims, "current_user:read")?;
    let user = users::find_by_id(&state.pg, user_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    let linked_oauth_providers = linked_oauth_providers_for(&state.pg, user_id).await?;
    Ok(Json(MeResponse {
        id: user.id,
        email: user.email,
        display_name: user.display_name,
        avatar_url: user.avatar_url,
        created_at: user.created_at,
        role: user.role,
        language: user.language,
        settings: user.settings,
        theme: user.theme,
        linked_oauth_providers,
    }))
}

const MAX_DISPLAY_NAME_LEN: usize = 80;
const MAX_AVATAR_URL_LEN: usize = 2048;
const MAX_ROLE_LEN: usize = 80;
const MAX_LANGUAGE_LEN: usize = 16;
/// Hard cap on the settings blob so a single user can't fill a
/// row with megabytes of JSON. 16 KB is generous for the
/// profile-modal toggle set this surface owns.
const MAX_SETTINGS_BYTES: usize = 16 * 1024;

pub async fn patch_me(
    State(state): State<AppState>,
    claims: AuthClaims,
    Json(req): Json<PatchMeRequest>,
) -> Result<Json<MeResponse>, ApiError> {
    let user_id = claims.user_id()?;
    crate::middleware::require_scope(&claims, "docs:write")?;

    let trimmed_name = req.display_name.as_ref().map(|s| s.trim().to_owned());
    if let Some(name) = &trimmed_name {
        if name.is_empty() {
            return Err(ApiError::BadRequest("display_name cannot be empty".into()));
        }
        if name.chars().count() > MAX_DISPLAY_NAME_LEN {
            return Err(ApiError::BadRequest(format!(
                "display_name longer than {MAX_DISPLAY_NAME_LEN} characters",
            )));
        }
    }

    let avatar_trimmed: Option<Option<String>> = req.avatar_url.map(|inner| {
        inner.and_then(|s| {
            let t = s.trim();
            if t.is_empty() {
                None
            } else {
                Some(t.to_owned())
            }
        })
    });
    if let Some(Some(url)) = &avatar_trimmed {
        if url.len() > MAX_AVATAR_URL_LEN {
            return Err(ApiError::BadRequest(format!(
                "avatar_url longer than {MAX_AVATAR_URL_LEN} characters",
            )));
        }
        if !(url.starts_with("http://") || url.starts_with("https://") || url.starts_with("data:"))
        {
            return Err(ApiError::BadRequest(
                "avatar_url must be http(s):// or data:".into(),
            ));
        }
    }

    let trimmed_role = req.role.as_ref().map(|s| s.trim().to_owned());
    if let Some(role) = &trimmed_role {
        if role.chars().count() > MAX_ROLE_LEN {
            return Err(ApiError::BadRequest(format!(
                "role longer than {MAX_ROLE_LEN} characters",
            )));
        }
    }

    let trimmed_language = req.language.as_ref().map(|s| s.trim().to_owned());
    if let Some(lang) = &trimmed_language {
        if lang.is_empty() {
            return Err(ApiError::BadRequest("language cannot be empty".into()));
        }
        if lang.chars().count() > MAX_LANGUAGE_LEN {
            return Err(ApiError::BadRequest(format!(
                "language longer than {MAX_LANGUAGE_LEN} characters",
            )));
        }
        if !lang
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
        {
            return Err(ApiError::BadRequest(
                "language must be alphanumeric (BCP-47-ish)".into(),
            ));
        }
    }

    // Settings: must be a JSON object (not array/scalar), capped size.
    if let Some(settings) = &req.settings {
        if !settings.is_object() {
            return Err(ApiError::BadRequest(
                "settings must be a JSON object".into(),
            ));
        }
        let s = settings.to_string();
        if s.len() > MAX_SETTINGS_BYTES {
            return Err(ApiError::BadRequest(format!(
                "settings JSON longer than {MAX_SETTINGS_BYTES} bytes",
            )));
        }
    }

    // M15.x: theme override. Tri-state pattern (absent/null/value)
    // matches avatar_url. CHECK constraint on the column already
    // rejects unknown values, but we filter early for a friendlier
    // error message.
    let theme_trimmed: Option<Option<String>> = req.theme.map(|inner| {
        inner.and_then(|s| {
            let t = s.trim();
            if t.is_empty() {
                None
            } else {
                Some(t.to_lowercase())
            }
        })
    });
    if let Some(Some(t)) = &theme_trimmed {
        if !matches!(t.as_str(), "light" | "dark" | "system") {
            return Err(ApiError::BadRequest(
                "theme must be one of light|dark|system".into(),
            ));
        }
    }

    users::update_profile(
        &state.pg,
        user_id,
        trimmed_name.as_deref(),
        avatar_trimmed.as_ref().map(|inner| inner.as_deref()),
        trimmed_role.as_deref(),
        trimmed_language.as_deref(),
        req.settings.as_ref(),
        theme_trimmed.as_ref().map(|inner| inner.as_deref()),
    )
    .await?;

    let user = users::find_by_id(&state.pg, user_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    let linked_oauth_providers = linked_oauth_providers_for(&state.pg, user_id).await?;
    Ok(Json(MeResponse {
        id: user.id,
        email: user.email,
        display_name: user.display_name,
        avatar_url: user.avatar_url,
        created_at: user.created_at,
        role: user.role,
        language: user.language,
        settings: user.settings,
        theme: user.theme,
        linked_oauth_providers,
    }))
}

/// `GET /v1/auth/sessions` — list active refresh-token sessions
/// for the caller. M13.22 — drives the profile-modal Security tab.
pub async fn list_sessions(
    State(state): State<AppState>,
    claims: AuthClaims,
) -> Result<Json<SessionsListResponse>, ApiError> {
    let user_id = claims.user_id()?;
    let current_sid = claims.session_id().ok();
    let sessions = state
        .sessions
        .list_for_user(user_id)
        .await
        .map_err(ApiError::Internal)?;
    let entries = sessions
        .into_iter()
        .map(|s| SessionEntryResponse {
            id: s.id,
            created_at: s.created_at,
            expires_at: s.expires_at,
            user_agent: s.user_agent,
            last_seen_ip: s.last_seen_ip,
            is_current: current_sid.map(|c| c == s.id).unwrap_or(false),
        })
        .collect();
    Ok(Json(SessionsListResponse { sessions: entries }))
}

/// `DELETE /v1/auth/sessions/:id` — revoke one of the caller's
/// sessions by its UUID. The current session can be revoked too;
/// the client should then redirect to /login. Returns 204 on
/// success, 404 when the session doesn't belong to the caller.
pub async fn revoke_session(
    State(state): State<AppState>,
    claims: AuthClaims,
    axum::extract::Path(session_id): axum::extract::Path<uuid::Uuid>,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;
    let revoked = state
        .sessions
        .revoke_by_id(user_id, session_id)
        .await
        .map_err(ApiError::Internal)?;
    if revoked {
        figma_observability::audit::record_security_event(
            figma_observability::audit::SecurityEvent {
                action: "auth.session.revoked",
                actor_user_id: Some(user_id),
                target: Some(session_id.to_string()),
                note: None,
            },
        );
        figma_observability::audit::count_event("figma_auth_session_revoked_total");
        Ok(StatusCode::NO_CONTENT)
    } else {
        Err(ApiError::NotFound)
    }
}

/// `DELETE /v1/me` — irreversibly tear down the caller's account.
///
/// Order matters because `documents.owner_user_id` is `ON DELETE
/// RESTRICT`. The transaction:
///   1. Hard-deletes every document this user owns (children
///      cascade — document_versions, doc_blob_storage,
///      document_acl entries with the doc as target).
///   2. Drops document_acl rows where this user is a principal
///      (so they're not still floating after the user vanishes).
///   3. Deletes the user. Cascades clean workspace_members,
///      notifications (recipient rows), and personal_access_tokens.
///      notifications.actor_user_id is `ON DELETE SET NULL` so
///      historical share notifications others have keep their
///      title intact (just lose the actor link).
///
/// After the TX commits we revoke any live refresh sessions in
/// Redis. Best-effort: a Redis hiccup mid-deletion would leave
/// stale session keys that the next `lookup` would self-heal.
///
/// Workspaces are intentionally left alone: if the user was the
/// only member, the workspace becomes ownerless until M14.4's
/// admin UI ships. Other co-owners keep working uninterrupted.
pub async fn delete_me(
    State(state): State<AppState>,
    claims: AuthClaims,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;

    // 1+2+3 inside a TX. If any step fails, none commits.
    let mut tx = state.pg.begin().await?;
    sqlx::query!(r#"DELETE FROM documents WHERE owner_user_id = $1"#, user_id)
        .execute(&mut *tx)
        .await?;
    sqlx::query!(
        r#"DELETE FROM document_acl WHERE principal_type = 'user' AND principal_id = $1"#,
        user_id
    )
    .execute(&mut *tx)
    .await?;
    sqlx::query!(r#"DELETE FROM users WHERE id = $1"#, user_id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;

    // 4. Revoke any live refresh sessions for this user in Redis.
    // Best-effort: list_for_user self-heals stale entries; we just
    // walk what's there and DEL each.
    if let Ok(sessions) = state.sessions.list_for_user(user_id).await {
        for s in sessions {
            let _ = state.sessions.revoke_by_id(user_id, s.id).await;
        }
    }

    Ok(StatusCode::NO_CONTENT)
}

// Only passive raster formats are stored under the public avatar prefix.
fn avatar_raster_extension(mime: &str, bytes: &[u8]) -> Result<&'static str, ApiError> {
    let ext = match mime {
        "image/png" if bytes.starts_with(b"\x89PNG\r\n\x1a\n") => "png",
        "image/jpeg" if bytes.starts_with(b"\xff\xd8\xff") => "jpg",
        "image/gif" if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") => "gif",
        "image/webp" if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") => "webp",
        _ => {
            return Err(ApiError::BadRequest(
                "Upload a PNG, JPEG, GIF, or WebP image with matching file content".into(),
            ))
        }
    };
    Ok(ext)
}

/// `POST /v1/me/avatar` — multipart upload of an avatar image.
/// M14.2: streams the body to S3 (MinIO in dev) under
/// `avatars/{user_id}.{ext}`, updates `users.avatar_url`, and
/// returns the resulting MeResponse so the client can sync chrome
/// without a follow-up GET. Cap at 2 MiB; PNG, JPEG, GIF and WebP only.
pub async fn upload_avatar(
    State(state): State<AppState>,
    claims: AuthClaims,
    mut multipart: axum::extract::Multipart,
) -> Result<Json<MeResponse>, ApiError> {
    let user_id = claims.user_id()?;
    // Per-user upload throttle — keep abusive avatar churn from
    // saturating S3 / our public CDN even when the actor is authed.
    check_user_rate_limit(&state.redis, user_id, "upload_avatar", 6, 30).await?;
    let Some(s3) = state.s3.as_ref() else {
        return Err(ApiError::ServiceUnavailable(
            "S3 not configured on this deployment".into(),
        ));
    };

    const MAX_AVATAR_BYTES: usize = 2 * 1024 * 1024;
    let mut bytes: Vec<u8> = Vec::new();
    let mut mime: String = String::new();
    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|e| ApiError::BadRequest(format!("multipart parse: {e}")))?
    {
        let field_name = field.name().unwrap_or("").to_string();
        if field_name != "file" {
            continue;
        }
        mime = field
            .content_type()
            .map(|s| s.to_string())
            .unwrap_or_else(|| "application/octet-stream".to_string());
        bytes = field
            .bytes()
            .await
            .map_err(|e| ApiError::BadRequest(format!("read body: {e}")))?
            .to_vec();
        break;
    }
    if bytes.is_empty() {
        return Err(ApiError::BadRequest(
            "missing `file` part in multipart body".into(),
        ));
    }
    if bytes.len() > MAX_AVATAR_BYTES {
        return Err(ApiError::BadRequest(format!(
            "avatar larger than {} KiB",
            MAX_AVATAR_BYTES / 1024,
        )));
    }
    let ext = avatar_raster_extension(&mime, &bytes)?;
    let key = format!("avatars/{user_id}.{ext}");

    s3.put_object()
        .bucket(&state.s3_avatars_bucket)
        .key(&key)
        .body(aws_sdk_s3::primitives::ByteStream::from(bytes))
        .content_type(mime)
        .send()
        .await
        .map_err(|e| ApiError::Internal(anyhow::anyhow!("s3 put_object: {e}")))?;

    let base = state.s3_public_base.trim_end_matches('/');
    let url = format!("{base}/{}/{key}", state.s3_avatars_bucket);

    // Cache-buster query so the <img> tag refetches after re-upload.
    let url_with_cb = format!("{url}?v={}", chrono::Utc::now().timestamp());

    users::update_profile(
        &state.pg,
        user_id,
        None,
        Some(Some(url_with_cb.as_str())),
        None,
        None,
        None,
        None,
    )
    .await?;

    let user = users::find_by_id(&state.pg, user_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    let linked_oauth_providers = linked_oauth_providers_for(&state.pg, user_id).await?;
    Ok(Json(MeResponse {
        id: user.id,
        email: user.email,
        display_name: user.display_name,
        avatar_url: user.avatar_url,
        created_at: user.created_at,
        role: user.role,
        language: user.language,
        settings: user.settings,
        theme: user.theme,
        linked_oauth_providers,
    }))
}

/// `POST /v1/users/resolve` — look up a user by email. Auth-only.
/// Used by the share modal to translate an invite email into the
/// principal_id `upsert_share` expects. Returns 404 when the email
/// has no account; not a separate "may exist" tier because the
/// share modal already requires the caller to be authenticated and
/// to own the document, so the existence signal here is no more
/// leaky than the user being able to log in.
pub async fn resolve_user(
    State(state): State<AppState>,
    _claims: AuthClaims,
    Json(req): Json<ResolveUserRequest>,
) -> Result<Json<ResolveUserResponse>, ApiError> {
    let email = req.email.trim();
    if email.is_empty() {
        return Err(ApiError::BadRequest("email is required".into()));
    }
    let user = users::find_by_email(&state.pg, email)
        .await?
        .ok_or(ApiError::NotFound)?;
    Ok(Json(ResolveUserResponse {
        id: user.id,
        email: user.email,
        display_name: user.display_name,
    }))
}

/// `POST /v1/me/password` — logged-in self-serve password change.
///
/// Distinct from `/v1/auth/password-reset/*`: this surface is for
/// users who know their current password and want to rotate it from
/// inside the security panel. Steps:
///   1. Validate `new_password` length + non-equality with the old.
///   2. Look up the user, verify `current_password` with the same
///      Argon2id hasher + dummy-hash timing pad used by login (so
///      an OAuth-only account without a `password_hash` still takes
///      the same time on the wrong-password path).
///   3. Compute the new Argon2id hash and UPDATE the row via
///      `users::update_password_hash`.
///   4. Record the security event so the admin audit log catches
///      rotations as a tangible event.
///   5. Revoke every other live refresh session — the caller's own
///      session stays usable so they don't get bounced to the login
///      screen mid-request, but every other device is forced to
///      re-authenticate. Best-effort: a Redis hiccup here doesn't
///      roll back the password change, the next `list_for_user`
///      call self-heals stale entries.
pub async fn change_password(
    State(state): State<AppState>,
    claims: AuthClaims,
    Json(req): Json<ChangePasswordRequest>,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;

    if req.new_password.len() < MIN_PASSWORD_LEN {
        return Err(ApiError::BadRequest(format!(
            "password must be at least {MIN_PASSWORD_LEN} characters",
        )));
    }
    if req.new_password == req.current_password {
        return Err(ApiError::BadRequest("new password must differ".into()));
    }

    let user = users::find_by_id(&state.pg, user_id)
        .await?
        .ok_or(ApiError::NotFound)?;

    // Verify current password with the same timing pad login uses
    // so OAuth-only accounts (no password_hash) don't reveal their
    // state through a faster failure.
    let stored_hash: String = user
        .password_hash
        .as_ref()
        .and_then(|b| std::str::from_utf8(b).ok().map(str::to_owned))
        .unwrap_or_else(|| dummy_hash_for(&state.hasher).to_owned());

    let current_ok = state
        .hasher
        .verify(&req.current_password, &stored_hash)
        .unwrap_or(false);

    // An account with no stored hash (OAuth-only) can never verify
    // here — the dummy pad makes the verify call return false, and
    // we surface that as the same 401 the wrong-password path uses.
    if !current_ok || user.password_hash.is_none() {
        return Err(ApiError::InvalidCredentials);
    }

    let new_hash = state
        .hasher
        .hash(&req.new_password)
        .map_err(ApiError::Internal)?;

    users::update_password_hash(&state.pg, user_id, new_hash.as_bytes()).await?;

    figma_observability::audit::record_security_event(figma_observability::audit::SecurityEvent {
        action: "auth.password_changed",
        actor_user_id: Some(user_id),
        target: Some(user_id.to_string()),
        note: None,
    });
    figma_observability::audit::count_event("figma_auth_password_changed_total");

    // Revoke every OTHER live refresh session — the caller keeps
    // their current session so the success response can flow back
    // without an immediate 401 on the next refresh. Best-effort:
    // failures here are logged at the session-store layer and never
    // roll back the password change above.
    let current_sid = claims.session_id().ok();
    if let Ok(sessions) = state.sessions.list_for_user(user_id).await {
        for s in sessions {
            if Some(s.id) == current_sid {
                continue;
            }
            let _ = state.sessions.revoke_by_id(user_id, s.id).await;
        }
    }

    Ok(StatusCode::NO_CONTENT)
}

/// `GET /v1/me/feature-flags` — returns the merged effective feature
/// flags for the caller. The frontend consumes this on bootstrap to
/// decide which UI affordances to render (share-token UI, comment
/// reactions, version history, etc.) without hard-coding the matrix
/// in the bundle. Most flags are static — flipped on/off as the
/// backing feature ships — but a couple are computed per-request:
///   - `org_admin` reflects whether the caller is admin/owner of at
///     least one organization, so the frontend can show the org-admin
///     entry point only to users that actually have one.
///   - `plan_override` mirrors `DEV_ALLOW_PLAN_OVERRIDE=true`, which
///     gates the dev-only plan switcher in the admin UI.
///
/// New flags should default to `false` here until the backing impl
/// ships, so an older frontend treats unknown keys as "off" and a
/// new frontend can rely on the absence of the key meaning the same
/// thing.
pub async fn get_feature_flags(
    State(state): State<AppState>,
    claims: AuthClaims,
) -> Result<Json<FeatureFlagsResponse>, ApiError> {
    let user_id = claims.user_id()?;

    let mut flags: std::collections::HashMap<String, bool> = std::collections::HashMap::new();

    // Static flags. `true` unless the feature is explicitly deferred /
    // not yet implemented on the backend.
    flags.insert(
        "public_share".into(),
        crate::app_settings::public_share_enabled(),
    );
    flags.insert("dev_mode_share".into(), false);
    flags.insert("comments".into(), true);
    flags.insert("comments_reactions".into(), true);
    flags.insert("comments_mentions".into(), true);
    flags.insert("server_export".into(), true);
    flags.insert("server_export_pdf".into(), true);
    flags.insert("version_history".into(), true);
    flags.insert("presence_avatars".into(), true);
    flags.insert("realtime_notifications_push".into(), true);
    flags.insert("bulk_doc_ops".into(), true);
    flags.insert("npm_registry".into(), false);
    flags.insert("plugins".into(), false);

    // Dynamic: org_admin → does the caller hold admin/owner on at
    // least one organization? LIMIT 1 so the planner short-circuits.
    let org_admin_row = sqlx::query_scalar!(
        r#"
        SELECT 1 AS "found!"
        FROM organization_members
        WHERE user_id = $1
          AND role IN ('admin', 'owner')
        LIMIT 1
        "#,
        user_id,
    )
    .fetch_optional(&state.pg)
    .await?;
    flags.insert("org_admin".into(), org_admin_row.is_some());

    // Dynamic: plan_override mirrors the dev-only env toggle that
    // gates `PATCH /v1/workspaces/{id}/plan`.
    let plan_override = std::env::var("DEV_ALLOW_PLAN_OVERRIDE")
        .map(|v| v == "true")
        .unwrap_or(false);
    flags.insert("plan_override".into(), plan_override);

    figma_observability::audit::count_event("figma_me_feature_flags_fetch_total");

    Ok(Json(FeatureFlagsResponse { flags }))
}

/// `POST /v1/auth/logout-all` — revoke every live refresh session for
/// the caller, including the current one. The bearer access token in
/// the request stays valid until its natural ~15min expiry (we do not
/// maintain a JWT denylist); the user's signal is "no future refresh
/// can extend a session", which this satisfies. Best-effort walk over
/// `sessions.list_for_user` mirrors the helper used by password change
/// and account deletion.
pub async fn logout_all(
    State(state): State<AppState>,
    claims: AuthClaims,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;

    if let Ok(sessions) = state.sessions.list_for_user(user_id).await {
        for s in sessions {
            let _ = state.sessions.revoke_by_id(user_id, s.id).await;
        }
    }

    figma_observability::audit::record_security_event(figma_observability::audit::SecurityEvent {
        action: "auth.logout_all",
        actor_user_id: Some(user_id),
        target: None,
        note: None,
    });
    figma_observability::audit::count_event("figma_auth_logout_all_total");

    Ok(StatusCode::NO_CONTENT)
}

/// `GET /v1/me/recent-activity` — caller's own last 50 audit-log
/// entries across every workspace they ever touched. Powers a
/// "My recent activity" rollup on the user's settings/profile page
/// without the admin-only gate the per-workspace audit-log endpoint
/// applies. We don't intersect with current workspace membership:
/// audit rows can outlive a membership (left workspace, doc still
/// recalls the action) and the caller has a legitimate interest in
/// seeing their own history regardless. workspace_name is pulled
/// with an inner JOIN — `ON DELETE CASCADE` on the workspace_id FK
/// means a deleted workspace already removed its audit rows, so a
/// missing workspace row is impossible.
pub async fn get_my_recent_activity(
    State(state): State<AppState>,
    claims: AuthClaims,
) -> Result<Json<MyRecentActivityResponse>, ApiError> {
    let user_id = claims.user_id()?;

    let rows = sqlx::query!(
        r#"
        SELECT
            a.workspace_id                              AS "workspace_id!: Uuid",
            w.name                                      AS "workspace_name!: String",
            a.action                                    AS "action!: String",
            a.target_type                               AS "target_type!: String",
            a.target_id                                 AS "target_id: Uuid",
            a.note                                      AS "note: String",
            a.created_at                                AS "created_at!: chrono::DateTime<chrono::Utc>"
        FROM workspace_audit_log a
        JOIN workspaces w ON w.id = a.workspace_id
        WHERE a.actor_user_id = $1
        ORDER BY a.created_at DESC
        LIMIT 50
        "#,
        user_id,
    )
    .fetch_all(&state.pg)
    .await?;

    let entries: Vec<MyActivityEntry> = rows
        .into_iter()
        .map(|r| MyActivityEntry {
            workspace_id: r.workspace_id,
            workspace_name: r.workspace_name,
            action: r.action,
            target_type: r.target_type,
            target_id: r.target_id,
            note: r.note,
            created_at: r.created_at,
        })
        .collect();

    figma_observability::audit::count_event("figma_me_recent_activity_fetch_total");

    Ok(Json(MyRecentActivityResponse { entries }))
}

/// `GET /v1/me/stats` — caller's personal usage rollup powering the
/// profile/settings stats card: workspaces joined, docs + drafts
/// owned, comments posted, storage consumed by their snapshots, and
/// account creation timestamp. We collapse the six counts + the
/// `users.created_at` lookup into a single composite query with
/// scalar subselects so the round-trip is one. Each subselect filters
/// by the caller's `user_id`, and the outer `FROM users WHERE id = $1`
/// pins `member_since` to a single row (and 404s the request if the
/// account vanished underneath the token). Soft-deleted docs are
/// excluded everywhere; the docs vs drafts split keys off
/// `project_id IS NULL` to match how the files page treats drafts.
pub async fn get_my_stats(
    State(state): State<AppState>,
    claims: AuthClaims,
) -> Result<Json<MyStatsResponse>, ApiError> {
    let user_id = claims.user_id()?;

    let row = sqlx::query!(
        r#"
        SELECT
            u.created_at AS "member_since!: chrono::DateTime<chrono::Utc>",
            (SELECT COUNT(*) FROM workspace_members WHERE user_id = $1)
                AS "workspaces_joined!: i64",
            (SELECT COUNT(*) FROM documents
                WHERE owner_user_id = $1
                  AND deleted_at IS NULL
                  AND project_id IS NOT NULL)
                AS "docs_owned!: i64",
            (SELECT COUNT(*) FROM documents
                WHERE owner_user_id = $1
                  AND deleted_at IS NULL
                  AND project_id IS NULL)
                AS "drafts_owned!: i64",
            (SELECT COUNT(*) FROM comments WHERE author_user_id = $1)
                AS "comments_posted!: i64",
            (SELECT COALESCE(SUM(s.byte_len), 0)::BIGINT
                FROM document_snapshots s
                JOIN documents d ON d.id = s.document_id
                WHERE d.owner_user_id = $1
                  AND d.deleted_at IS NULL)
                AS "storage_bytes!: i64"
        FROM users u
        WHERE u.id = $1
        "#,
        user_id,
    )
    .fetch_one(&state.pg)
    .await?;

    figma_observability::audit::count_event("figma_me_stats_fetch_total");

    Ok(Json(MyStatsResponse {
        workspaces_joined: row.workspaces_joined,
        docs_owned: row.docs_owned,
        drafts_owned: row.drafts_owned,
        comments_posted: row.comments_posted,
        storage_bytes: row.storage_bytes,
        storage_bytes_human: human_bytes_local(row.storage_bytes),
        member_since: row.member_since,
    }))
}

/// Local mirror of `admin::human_bytes` — base-1024 byte formatter
/// shared with the admin storage rollup. Redefined here rather than
/// imported so this handler doesn't reach into a sibling module's
/// private helpers; the format is the same so cross-endpoint UI
/// renders consistently.
fn human_bytes_local(b: i64) -> String {
    const KB: f64 = 1024.0;
    let bf = b as f64;
    if bf < KB {
        format!("{} B", b)
    } else if bf < KB * KB {
        format!("{:.1} KB", bf / KB)
    } else if bf < KB * KB * KB {
        format!("{:.1} MB", bf / (KB * KB))
    } else {
        format!("{:.2} GB", bf / (KB * KB * KB))
    }
}

/// Hard cap on how many characters of `comments.body` survive into
/// the `GET /v1/me/comments` list response. The full body still
/// lives in the row and is returned in full by the per-comment GET;
/// this surface is purely a "latest activity" rollup for the
/// profile/settings page, so we trim aggressively to keep the
/// payload small and avoid leaking long-form drafts into a list
/// that already spans every doc the caller can see.
const MY_COMMENTS_BODY_PREVIEW_CHARS: usize = 200;

/// Truncate `s` to at most `max_chars` Unicode scalar values. Works
/// in code points (not bytes) so a comment that ends mid-grapheme
/// in non-ASCII text doesn't blow up the byte count assumptions of
/// downstream consumers. Returns the original string by-value when
/// it's already within the cap so the common short-comment case
/// doesn't re-allocate.
fn truncate_chars(s: String, max_chars: usize) -> String {
    if s.chars().count() <= max_chars {
        return s;
    }
    s.chars().take(max_chars).collect()
}

/// `GET /v1/me/comments` — caller's 50 most recent comments across
/// every document they still have access to. Powers a "recent
/// comments" rollup on the user's settings/profile page, distinct
/// from the per-doc comments thread surface in `comments.rs`. The
/// document_name + workspace_id are pre-joined so the UI can
/// deep-link straight to the owning doc without a follow-up fetch.
///
/// Soft-deleted docs are filtered out (`d.deleted_at IS NULL`); the
/// caller's own comments on a doc that was later trashed disappear
/// from this list, matching how the files page hides trashed docs.
/// `docs:read` scope is required, mirroring `/v1/me` and the
/// recent-activity rollup — these are read-only personal views.
pub async fn get_my_comments(
    State(state): State<AppState>,
    claims: AuthClaims,
) -> Result<Json<MyCommentsResponse>, ApiError> {
    let user_id = claims.user_id()?;
    crate::middleware::require_scope(&claims, "docs:read")?;

    let rows = sqlx::query!(
        r#"
        SELECT
            c.id              AS "id!: Uuid",
            c.document_id     AS "document_id!: Uuid",
            d.name            AS "document_name!: String",
            d.workspace_id    AS "workspace_id!: Uuid",
            c.body            AS "body!: String",
            c.created_at      AS "created_at!: chrono::DateTime<chrono::Utc>",
            c.updated_at      AS "updated_at!: chrono::DateTime<chrono::Utc>"
        FROM comments c
        JOIN documents d ON d.id = c.document_id
        WHERE c.author_user_id = $1
          AND d.deleted_at IS NULL
        ORDER BY c.created_at DESC
        LIMIT 50
        "#,
        user_id,
    )
    .fetch_all(&state.pg)
    .await?;

    let comments: Vec<MyCommentEntry> = rows
        .into_iter()
        .map(|r| MyCommentEntry {
            id: r.id,
            document_id: r.document_id,
            document_name: r.document_name,
            workspace_id: r.workspace_id,
            body: truncate_chars(r.body, MY_COMMENTS_BODY_PREVIEW_CHARS),
            created_at: r.created_at,
            updated_at: r.updated_at,
        })
        .collect();

    figma_observability::audit::count_event("figma_me_comments_fetch_total");

    Ok(Json(MyCommentsResponse { comments }))
}

#[cfg(test)]
mod reset_response_tests {
    use super::reset_request_response;

    #[test]
    fn reset_token_is_omitted_unless_explicitly_enabled() {
        for flag in [
            None,
            Some(""),
            Some("false"),
            Some("0"),
            Some("1"),
            Some("typo"),
        ] {
            let response = reset_request_response("fixture".to_owned(), flag);
            assert_eq!(
                serde_json::to_value(response).unwrap(),
                serde_json::json!({})
            );
        }
        let response = reset_request_response("fixture".to_owned(), Some(" TRUE "));
        assert_eq!(response.dev_token.as_deref(), Some("fixture"));
    }
}

#[cfg(test)]
mod avatar_upload_tests {
    use super::avatar_raster_extension;
    #[test]
    fn rejects_active_formats_mislabeled_content_and_arbitrary_extensions() {
        assert!(avatar_raster_extension("image/svg+xml", b"<svg onload='alert(1)'/>").is_err());
        assert!(avatar_raster_extension("image/png", b"<html>active</html>").is_err());
        assert!(avatar_raster_extension("image/unknown", b"anything").is_err());
        assert_eq!(
            avatar_raster_extension("image/png", b"\x89PNG\r\n\x1a\n").unwrap(),
            "png"
        );
        assert_eq!(
            avatar_raster_extension("image/webp", b"RIFF1234WEBP").unwrap(),
            "webp"
        );
    }
}
