//! Third-party OAuth login (Google + GitHub).
//!
//! Distinct from `oauth.rs`, which lets external apps treat US as
//! the identity provider. This module is the inverse: the local
//! account-creation/login flow that delegates to Google/GitHub as
//! the upstream IdP.
//!
//! Endpoints:
//!   GET /v1/auth/oauth/{provider}/start
//!       Generates a CSRF state, stashes it in Redis under
//!       `oauth.state.<csrf>` (TTL 600s), and 302-redirects to the
//!       provider's authorize URL.
//!
//!   GET /v1/auth/oauth/{provider}/callback?code=...&state=...
//!       Validates the state token, exchanges the code for an
//!       access token, fetches userinfo, calls
//!       `users::find_or_create_oauth_user`, mints a local access token plus
//!       an HttpOnly refresh cookie, and redirects to
//!       `/files/#access_token=...&expires_in=...`.
//!
//! When the matching `{PROVIDER}_OAUTH_CLIENT_ID` env var is unset
//! the `/start` route returns 503 — the frontend should hide its
//! button OR render a friendly "not configured" message. The
//! `/callback` route returns the same 503 (an attacker following a
//! stale link from a broken deploy gets a clean error rather than
//! a 500).
//!
//! Provider tables hard-code Google + GitHub. Adding a new
//! provider is a one-row change in `provider_config`.

use std::time::Duration;

use axum::extract::{Path, Query, State};
use axum::http::header::{HeaderValue, LOCATION};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use redis::AsyncCommands;
use serde::Deserialize;
use uuid::Uuid;

use crate::error::ApiError;
use crate::middleware::AuthClaims;
use crate::state::AppState;
use crate::users;

const STATE_TTL_SECS: u64 = 600;
const HTTP_TIMEOUT: Duration = Duration::from_secs(8);

/// Hard-coded provider table. Keeping this in code instead of a
/// table means the data is reviewable in PRs + cheap to read.
struct ProviderCfg {
    authorize_url: &'static str,
    token_url: &'static str,
    userinfo_url: &'static str,
    scope: &'static str,
    client_id_env: &'static str,
    client_secret_env: &'static str,
}

fn provider_config(name: &str) -> Option<ProviderCfg> {
    match name {
        "google" => Some(ProviderCfg {
            authorize_url: "https://accounts.google.com/o/oauth2/v2/auth",
            token_url: "https://oauth2.googleapis.com/token",
            userinfo_url: "https://openidconnect.googleapis.com/v1/userinfo",
            scope: "openid email profile",
            client_id_env: "GOOGLE_OAUTH_CLIENT_ID",
            client_secret_env: "GOOGLE_OAUTH_CLIENT_SECRET",
        }),
        "github" => Some(ProviderCfg {
            authorize_url: "https://github.com/login/oauth/authorize",
            token_url: "https://github.com/login/oauth/access_token",
            userinfo_url: "https://api.github.com/user",
            scope: "read:user user:email",
            client_id_env: "GITHUB_OAUTH_CLIENT_ID",
            client_secret_env: "GITHUB_OAUTH_CLIENT_SECRET",
        }),
        _ => None,
    }
}

fn redis_state_key(csrf: &str) -> String {
    format!("oauth.state.{}", csrf)
}

/// Base URL the IdP will redirect to when it's done — must point
/// at this `figma-api` instance because the callback lives at
/// `/v1/auth/oauth/{provider}/callback`. Defaults to the dev port
/// 8080 (where `cargo run -p figma-api` listens) since the static
/// dev server on 8123 doesn't proxy `/v1/*`. Override with
/// `FIGMA_EXTERNAL_BASE_URL` in production / when running behind
/// a reverse proxy.
fn external_base() -> String {
    std::env::var("FIGMA_EXTERNAL_BASE_URL")
        .unwrap_or_else(|_| "http://127.0.0.1:8080".to_string())
        .trim_end_matches('/')
        .to_string()
}

/// Base URL of the SPA — where the post-success redirect lands the
/// browser. Distinct from `external_base()` because in dev the
/// frontend is served by a separate static server on 8123 while
/// the API is on 8080. In production both typically share a host.
fn frontend_base() -> String {
    std::env::var("FIGMA_FRONTEND_BASE_URL")
        .unwrap_or_else(|_| "http://127.0.0.1:8123".to_string())
        .trim_end_matches('/')
        .to_string()
}

fn redirect_uri(provider: &str) -> String {
    format!("{}/v1/auth/oauth/{}/callback", external_base(), provider)
}

/// Minimal application/x-www-form-urlencoded encoder. Pulling a
/// dep just for this would be silly — we only ever encode a
/// handful of fixed keys + bounded values.
fn url_encode(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char);
            }
            _ => {
                out.push('%');
                out.push_str(&format!("{:02X}", b));
            }
        }
    }
    out
}

/// `GET /v1/auth/oauth/{provider}/start` — 302 to the IdP.
pub async fn start(
    State(state): State<AppState>,
    Path(provider): Path<String>,
) -> Result<Response, ApiError> {
    let cfg = provider_config(&provider)
        .ok_or_else(|| ApiError::BadRequest(format!("unknown OAuth provider: {provider}")))?;

    let client_id = std::env::var(cfg.client_id_env).map_err(|_| {
        ApiError::ServiceUnavailable(format!(
            "OAuth provider {provider} not configured on this server"
        ))
    })?;

    // CSRF token. Stash in Redis with the bare provider name as
    // payload so the callback can confirm provider mismatch.
    let csrf = Uuid::new_v4().to_string();
    let key = redis_state_key(&csrf);
    let mut conn = state
        .redis
        .get()
        .await
        .map_err(|e| ApiError::Internal(anyhow::anyhow!("redis conn: {e}")))?;
    let _: () = conn
        .set_ex(&key, provider.as_str(), STATE_TTL_SECS)
        .await
        .map_err(|e| ApiError::Internal(anyhow::anyhow!("redis set_ex: {e}")))?;

    let redirect = redirect_uri(&provider);
    let url = format!(
        "{base}?response_type=code&client_id={cid}&redirect_uri={ru}&scope={sc}&state={st}",
        base = cfg.authorize_url,
        cid = url_encode(&client_id),
        ru = url_encode(&redirect),
        sc = url_encode(cfg.scope),
        st = url_encode(&csrf),
    );

    let mut headers = HeaderMap::new();
    headers.insert(
        LOCATION,
        HeaderValue::from_str(&url)
            .map_err(|e| ApiError::Internal(anyhow::anyhow!("bad redirect url: {e}")))?,
    );
    Ok((StatusCode::FOUND, headers).into_response())
}

#[derive(Debug, Deserialize)]
pub struct CallbackQuery {
    pub code: Option<String>,
    pub state: Option<String>,
    /// Provider error param (e.g. `access_denied` when the user
    /// declined). Surfaced as a 400 with the provider's reason.
    pub error: Option<String>,
    pub error_description: Option<String>,
}

#[derive(Debug, Deserialize)]
struct TokenResponse {
    access_token: String,
}

/// Google `openid email profile` userinfo. Field names match the
/// OpenID Connect UserInfo response.
#[derive(Debug, Deserialize)]
struct GoogleUserInfo {
    sub: String,
    #[serde(default)]
    email: Option<String>,
    #[serde(default)]
    email_verified: bool,
    #[serde(default)]
    name: Option<String>,
}

/// GitHub `/user` payload — `id` is a numeric type so we
/// deserialize it as `i64` and stringify.
#[derive(Debug, Deserialize)]
struct GithubUserInfo {
    id: i64,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    login: Option<String>,
}

/// GitHub `/user/emails` row. The ordinary `/user.email` field does not carry
/// verification metadata and is therefore never trusted for local auto-link.
#[derive(Debug, Deserialize)]
struct GithubEmail {
    email: String,
    primary: bool,
    verified: bool,
}

fn normalized_verified_email(email: Option<&str>, verified: bool) -> Option<String> {
    verified
        .then_some(email)
        .flatten()
        .map(str::trim)
        .filter(|email| !email.is_empty())
        .map(str::to_owned)
}

fn google_verified_email(info: &GoogleUserInfo) -> Option<String> {
    normalized_verified_email(info.email.as_deref(), info.email_verified)
}

fn github_verified_primary_email(emails: &[GithubEmail]) -> Option<String> {
    emails
        .iter()
        .find(|email| email.primary && email.verified)
        .and_then(|email| normalized_verified_email(Some(&email.email), true))
}

/// `GET /v1/auth/oauth/{provider}/callback` — token exchange +
/// find-or-create + redirect to /files with tokens in the fragment.
pub async fn callback(
    State(state): State<AppState>,
    Path(provider): Path<String>,
    Query(q): Query<CallbackQuery>,
    headers: HeaderMap,
) -> Result<Response, ApiError> {
    let cfg = provider_config(&provider)
        .ok_or_else(|| ApiError::BadRequest(format!("unknown OAuth provider: {provider}")))?;

    // Provider-side error (user clicked Deny, scope refused, etc.)
    if let Some(err) = q.error.as_deref() {
        let detail = q.error_description.as_deref().unwrap_or(err);
        return Err(ApiError::BadRequest(format!(
            "OAuth provider returned error: {detail}"
        )));
    }

    let code = q
        .code
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| ApiError::BadRequest("missing code".into()))?;
    let csrf = q
        .state
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| ApiError::BadRequest("missing state".into()))?;

    // Verify state. Pop with GETDEL so a replay is rejected.
    let key = redis_state_key(csrf);
    let mut conn = state
        .redis
        .get()
        .await
        .map_err(|e| ApiError::Internal(anyhow::anyhow!("redis conn: {e}")))?;
    let stored: Option<String> = redis::cmd("GETDEL")
        .arg(&key)
        .query_async(&mut *conn)
        .await
        .map_err(|e| ApiError::Internal(anyhow::anyhow!("redis getdel: {e}")))?;
    let stored =
        stored.ok_or_else(|| ApiError::BadRequest("oauth state expired or unknown".into()))?;
    if stored != provider {
        return Err(ApiError::BadRequest("oauth state provider mismatch".into()));
    }

    let client_id = std::env::var(cfg.client_id_env).map_err(|_| {
        ApiError::ServiceUnavailable(format!(
            "OAuth provider {provider} not configured on this server"
        ))
    })?;
    let client_secret = std::env::var(cfg.client_secret_env).map_err(|_| {
        ApiError::ServiceUnavailable(format!(
            "OAuth provider {provider} not configured on this server"
        ))
    })?;

    // ── Code → access_token exchange ─────────────────────────────
    let http = reqwest::Client::builder()
        .timeout(HTTP_TIMEOUT)
        .build()
        .map_err(|e| ApiError::Internal(anyhow::anyhow!("http build: {e}")))?;

    let redirect = redirect_uri(&provider);
    let form = [
        ("grant_type", "authorization_code"),
        ("code", code),
        ("redirect_uri", redirect.as_str()),
        ("client_id", client_id.as_str()),
        ("client_secret", client_secret.as_str()),
    ];

    // GitHub returns form-encoded by default; force JSON with the
    // Accept header so both providers respond identically.
    let token_resp = http
        .post(cfg.token_url)
        .header("Accept", "application/json")
        .form(&form)
        .send()
        .await
        .map_err(|e| ApiError::Internal(anyhow::anyhow!("token exchange POST: {e}")))?;

    if !token_resp.status().is_success() {
        let status = token_resp.status();
        let body = token_resp.text().await.unwrap_or_default();
        let snippet = body.chars().take(200).collect::<String>();
        return Err(ApiError::BadRequest(format!(
            "oauth token exchange failed: {status} {snippet}"
        )));
    }

    let token: TokenResponse = token_resp
        .json()
        .await
        .map_err(|e| ApiError::Internal(anyhow::anyhow!("token exchange json: {e}")))?;

    // ── userinfo ────────────────────────────────────────────────
    let userinfo_resp = http
        .get(cfg.userinfo_url)
        .header("Accept", "application/json")
        // GitHub requires a real UA header on /user.
        .header("User-Agent", "figma-viewer-oauth")
        .bearer_auth(&token.access_token)
        .send()
        .await
        .map_err(|e| ApiError::Internal(anyhow::anyhow!("userinfo GET: {e}")))?;

    if !userinfo_resp.status().is_success() {
        let status = userinfo_resp.status();
        let body = userinfo_resp.text().await.unwrap_or_default();
        let snippet = body.chars().take(200).collect::<String>();
        return Err(ApiError::BadRequest(format!(
            "oauth userinfo failed: {status} {snippet}"
        )));
    }

    let (provider_uid, verified_email, display_name) =
        match provider.as_str() {
            "google" => {
                let info: GoogleUserInfo = userinfo_resp.json().await.map_err(|e| {
                    ApiError::Internal(anyhow::anyhow!("google userinfo json: {e}"))
                })?;
                let verified_email = google_verified_email(&info);
                (info.sub, verified_email, info.name)
            }
            "github" => {
                let info: GithubUserInfo = userinfo_resp.json().await.map_err(|e| {
                    ApiError::Internal(anyhow::anyhow!("github userinfo json: {e}"))
                })?;
                let display = info.name.clone().or_else(|| info.login.clone());
                // Always consult /user/emails. `/user.email` may be present,
                // but its payload has no verified bit and cannot prove mailbox
                // ownership for local account linking.
                let verified_email = match http
                    .get("https://api.github.com/user/emails")
                    .header("Accept", "application/json")
                    .header("User-Agent", "figma-viewer-oauth")
                    .bearer_auth(&token.access_token)
                    .send()
                    .await
                {
                    Ok(response) if response.status().is_success() => response
                        .json::<Vec<GithubEmail>>()
                        .await
                        .ok()
                        .and_then(|emails| github_verified_primary_email(&emails)),
                    _ => None,
                };
                (info.id.to_string(), verified_email, display)
            }
            _ => unreachable!("provider_config returned Some above"),
        };

    // ── find-or-create + mint tokens ────────────────────────────
    let placeholder_hash = state
        .hasher
        .hash(&format!("oauth-{}-{}", provider, Uuid::new_v4()))
        .map_err(ApiError::Internal)?;

    let user = users::find_or_create_oauth_user(
        &state.pg,
        &provider,
        &provider_uid,
        verified_email.as_deref(),
        display_name.as_deref(),
        placeholder_hash.as_bytes(),
    )
    .await?;

    if user.disabled_at.is_some() {
        return Err(ApiError::Forbidden);
    }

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

    figma_observability::audit::record_security_event(figma_observability::audit::SecurityEvent {
        action: "auth.oauth_login",
        actor_user_id: Some(user.id),
        target: Some(new.session.id.to_string()),
        note: Some(provider.as_str()),
    });
    figma_observability::audit::count_event("figma_auth_oauth_login_total");

    // Redirect with only the short-lived access token in the fragment. The
    // rotating refresh credential stays in an HttpOnly cookie and is never
    // exposed to the SPA or address bar.
    let ttl = state.jwt_issuer.ttl().num_seconds().max(1);
    // Absolute URL using the frontend host so the browser lands on
    // the SPA (port 8123 in dev) instead of trying to load /files/
    // from the API host (8080), which doesn't serve static files.
    let dest = format!(
        "{base}/files/#auth=oauth&access_token={at}&expires_in={ex}",
        base = frontend_base(),
        at = url_encode(&access),
        ex = ttl,
    );

    let mut out_headers = HeaderMap::new();
    out_headers.insert(
        LOCATION,
        HeaderValue::from_str(&dest)
            .map_err(|e| ApiError::Internal(anyhow::anyhow!("bad redirect: {e}")))?,
    );
    crate::session_cookies::insert_refresh_cookie(
        &mut out_headers,
        &new.refresh_token,
        state.sessions.ttl_secs(),
    )?;
    Ok((StatusCode::FOUND, out_headers).into_response())
}

/// `DELETE /v1/me/oauth/{provider}` — remove a third-party OAuth
/// identity link from the caller's user.
///
/// Validates `provider` against the same hard-coded allow-list the
/// `/start` + `/callback` endpoints use (google, github) so a typo
/// can't accidentally wipe an unrelated `oauth_identity_links` row.
///
/// Safety: when the user has no `password_hash` AND the targeted
/// link is their last remaining row in `oauth_identity_links`, the
/// unlink would leave the account with no way to authenticate. The
/// handler short-circuits that with a 400 and a copy-paste-able
/// hint ("set a password first") so the Settings UI can render the
/// error inline rather than guessing.
///
/// Audit + metrics: `audit.oauth_unlinked` security event +
/// `figma_oauth_unlinked_total{provider}` counter (label-bounded by
/// the provider allow-list, so cardinality is fixed at 2).
pub async fn unlink_provider(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(provider): Path<String>,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;

    // Reuse the same allow-list `/start` + `/callback` honor so a
    // future addition (Apple, GitLab, …) only changes one table.
    if provider_config(&provider).is_none() {
        return Err(ApiError::BadRequest(format!(
            "unknown OAuth provider: {provider}"
        )));
    }

    // Find the link first. `RETURNING id` lets us learn whether
    // anything matched without a separate SELECT — but we deliberately
    // split the lookup + delete so the 400 (last-method) check can run
    // *before* mutating state. A combined `DELETE ... WHERE ... RETURNING`
    // would force us to re-INSERT on the abort branch, which races a
    // concurrent unlink of the same row.
    let link_id: Option<Uuid> = sqlx::query_scalar!(
        r#"
        SELECT id
        FROM oauth_identity_links
        WHERE user_id = $1 AND provider = $2
        "#,
        user_id,
        provider,
    )
    .fetch_optional(&state.pg)
    .await?;
    let link_id = link_id.ok_or(ApiError::NotFound)?;

    // Last-method check. Read the user's `password_hash` and the
    // total number of links they have; if both indicate "this is the
    // only login method", reject. `users::find_by_id` carries
    // `password_hash` as `Option<Vec<u8>>` so `is_none()` is the
    // canonical "no password set" predicate.
    let user = users::find_by_id(&state.pg, user_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    if user.password_hash.is_none() {
        let total_links: i64 = sqlx::query_scalar!(
            r#"
            SELECT COUNT(*)::BIGINT AS "n!: i64"
            FROM oauth_identity_links
            WHERE user_id = $1
            "#,
            user_id,
        )
        .fetch_one(&state.pg)
        .await?;
        if total_links <= 1 {
            return Err(ApiError::BadRequest(
                "Cannot remove last login method — set a password first".into(),
            ));
        }
    }

    // Race-safe delete: the WHERE pins the id we just resolved, so a
    // concurrent unlink of a *different* link for the same user can't
    // make us delete the wrong row. If a duplicate call arrives, the
    // second one no-ops (rows_affected == 0) but we still 204 — the
    // post-condition the caller asked for is satisfied.
    sqlx::query!(
        r#"
        DELETE FROM oauth_identity_links
        WHERE id = $1
        "#,
        link_id,
    )
    .execute(&state.pg)
    .await?;

    figma_observability::audit::record_security_event(figma_observability::audit::SecurityEvent {
        action: "auth.oauth_unlinked",
        actor_user_id: Some(user_id),
        target: Some(link_id.to_string()),
        note: Some(provider.as_str()),
    });
    figma_observability::audit::count_event_kind(
        "figma_oauth_unlinked_total",
        "provider",
        provider.clone(),
    );

    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn google_email_requires_explicit_verified_claim() {
        let unverified: GoogleUserInfo = serde_json::from_value(serde_json::json!({
            "sub": "google-1",
            "email": "victim@example.com",
            "email_verified": false
        }))
        .expect("google payload");
        assert_eq!(google_verified_email(&unverified), None);

        let verified: GoogleUserInfo = serde_json::from_value(serde_json::json!({
            "sub": "google-2",
            "email": "  Owner@Example.com ",
            "email_verified": true
        }))
        .expect("google payload");
        assert_eq!(
            google_verified_email(&verified).as_deref(),
            Some("Owner@Example.com")
        );
    }

    #[test]
    fn github_requires_verified_primary_email() {
        let emails: Vec<GithubEmail> = serde_json::from_value(serde_json::json!([
            {"email": "primary-unverified@example.com", "primary": true, "verified": false},
            {"email": "secondary-verified@example.com", "primary": false, "verified": true},
            {"email": "primary-verified@example.com", "primary": true, "verified": true}
        ]))
        .expect("github emails payload");
        assert_eq!(
            github_verified_primary_email(&emails).as_deref(),
            Some("primary-verified@example.com")
        );
    }
}
