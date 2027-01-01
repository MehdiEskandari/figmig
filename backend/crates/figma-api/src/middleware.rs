//! Middleware: request-id propagation + bearer-token auth extractor.

use axum::extract::FromRequestParts;
use axum::http::header::AUTHORIZATION;
use axum::http::request::Parts;
use axum::http::Method;
use chrono::Utc;
use figma_auth::Claims;
use figma_storage::RedisPool;
use redis::AsyncCommands;
use std::net::IpAddr;
use tracing::Instrument;
use uuid::Uuid;

use crate::error::ApiError;
use crate::oauth;
use crate::state::AppState;
use crate::tokens::{self, TOKEN_DISPLAY_PREFIX};

/// Strongly-typed request id stashed on `request.extensions` so any
/// handler that wants to log or echo the id can pull it out with the
/// `Extension<RequestId>` extractor instead of re-parsing the header.
#[derive(Clone)]
pub struct RequestId(pub String);

/// Request-id propagation layer. Honors any inbound `X-Request-Id`
/// header (so upstream proxies/clients can correlate their own logs
/// across the boundary); otherwise mints a fresh UUIDv7 so the id is
/// time-ordered and sortable. The id is stamped on the response
/// header on the way out and carried through the whole handler future
/// via a `tracing` span — we use `.instrument(span)` rather than a
/// scope guard because `_enter` would only cover the synchronous
/// prefix of this async fn and drop on the first `.await` yield.
pub async fn request_id(
    mut req: axum::extract::Request,
    next: axum::middleware::Next,
) -> axum::response::Response {
    let id = req
        .headers()
        .get("X-Request-Id")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string())
        .unwrap_or_else(|| Uuid::now_v7().to_string());

    req.extensions_mut().insert(RequestId(id.clone()));

    let span = tracing::info_span!("request", request_id = %id);

    // `.instrument(span)` spans the entire downstream future. Using
    // `_enter = span.enter()` here would only span the sync prefix
    // before the first await, which is useless for tracing async
    // handlers — every nested log line would be missing the
    // request_id field.
    let mut resp = next.run(req).instrument(span).await;
    resp.headers_mut().insert(
        "X-Request-Id",
        id.parse()
            .unwrap_or_else(|_| "unknown".parse().expect("'unknown' is valid header value")),
    );
    resp
}

/// Sentinel `sid` for tokens that didn't come from a refresh
/// session (e.g. PATs). `claims.session_id()` will parse this
/// fine but it won't match any real `documents.session_id`, so
/// `is_current` checks in the sessions API correctly return
/// false for PAT-driven calls.
const PAT_SESSION_SID: &str = "00000000-0000-0000-0000-000000000000";

/// Extractor that decodes a Bearer token from `Authorization` and validates
/// it via the app's JWT verifier. Use as a handler arg: `claims: AuthClaims`.
///
/// `inner` carries the decoded JWT claims (also synthesised for the PAT
/// + OAuth-token paths so existing handlers can keep destructuring
/// `sub`/`sid` uniformly). Interactive first-party JWT sessions have
/// `scopes = None`; every PAT and OAuth application bearer carries an explicit
/// list and is denied on routes that are not mapped below.
pub struct AuthClaims {
    pub inner: Claims,
    /// Scopes attached to the bearer that authenticated this request. `None`
    /// is reserved for a first-party interactive JWT session; `Some(list)` is
    /// used for PAT and OAuth application tokens. The PAT-only wildcard `*`
    /// is an explicit full-privilege grant.
    pub scopes: Option<Vec<String>>,
}

impl AuthClaims {
    pub fn user_id(&self) -> Result<Uuid, ApiError> {
        Uuid::parse_str(&self.inner.sub).map_err(|_| ApiError::InvalidToken)
    }

    pub fn session_id(&self) -> Result<Uuid, ApiError> {
        Uuid::parse_str(&self.inner.sid).map_err(|_| ApiError::InvalidToken)
    }
}

fn scope_satisfies(available: &str, required: &str) -> bool {
    if available == "*" || available == required {
        return true;
    }
    match required {
        "current_user:read" => matches!(available, "user" | "docs:read"),
        "docs:read" => matches!(
            available,
            "files" | "file_content:read" | "file_metadata:read"
        ),
        "docs:write" => matches!(available, "file_content:write"),
        "comments:read" => matches!(available, "file_comments:read" | "docs:read" | "files"),
        "comments:write" => matches!(available, "file_comments:write" | "docs:write"),
        "projects:read" => matches!(available, "workspace:read" | "docs:read" | "files"),
        "projects:write" => matches!(available, "workspace:write"),
        "webhooks:read" => matches!(available, "workspace:read"),
        "webhooks:write" => matches!(available, "workspace:write"),
        "members:read" => matches!(available, "workspace:read"),
        "members:write" => matches!(available, "workspace:write" | "workspace:admin"),
        "workspace:read" => matches!(available, "workspace:write" | "workspace:admin"),
        "workspace:write" => matches!(available, "workspace:admin"),
        "share:read" => matches!(available, "share:write"),
        "file_versions:read" => matches!(available, "docs:read" | "files" | "file_content:read"),
        _ => false,
    }
}

/// Returns `Ok(())` when the active bearer satisfies `scope` and
/// `Err(ApiError::Forbidden)` otherwise. Interactive JWT sessions are not
/// artificially scoped; PAT/OAuth bearers require an explicit match.
pub fn require_scope(claims: &AuthClaims, scope: &str) -> Result<(), ApiError> {
    let Some(scopes) = claims.scopes.as_ref() else {
        // First-party interactive JWT session.
        return Ok(());
    };
    if scopes.iter().any(|s| scope_satisfies(s, scope)) {
        return Ok(());
    }
    tracing::debug!(
        required = scope,
        available = ?scopes,
        "rejecting request: scoped bearer missing required scope",
    );
    Err(ApiError::Forbidden)
}

fn is_read_method(method: &Method) -> bool {
    matches!(*method, Method::GET | Method::HEAD | Method::OPTIONS)
}

/// Translate a request into its least-privilege integration scope. Returning
/// `None` is intentional deny-by-default for PAT/OAuth tokens; first-party JWT
/// sessions continue through their normal handler-level authorization.
fn request_scope(method: &Method, path: &str) -> Option<&'static str> {
    let read = is_read_method(method);

    if path == "/v1/realtime/user-events-ticket" {
        return Some("current_user:read");
    }
    if path == "/v1/auth/job-assets/session" {
        return Some("docs:read");
    }
    if path == "/v1/auth/job-assets/claim" {
        return Some("docs:write");
    }
    if path == "/v1/me" || path.starts_with("/v1/me/") {
        if path.ends_with("/comments") {
            return Some("comments:read");
        }
        return read.then_some("current_user:read");
    }
    if path.starts_with("/v1/documents") {
        if path.contains("/comments") || path.contains("/reactions") {
            return Some(if read {
                "comments:read"
            } else {
                "comments:write"
            });
        }
        if path.contains("/share") {
            return Some(if read { "share:read" } else { "share:write" });
        }
        if path.contains("/versions") && read {
            return Some("file_versions:read");
        }
        if path.ends_with("/session") || path.ends_with("/viewed") {
            return Some("docs:read");
        }
        return Some(if read { "docs:read" } else { "docs:write" });
    }
    if path.starts_with("/v1/comments") {
        return Some(if read {
            "comments:read"
        } else {
            "comments:write"
        });
    }
    if path.starts_with("/v1/projects") || path.starts_with("/v1/project-stars") {
        return Some(if read {
            "projects:read"
        } else {
            "projects:write"
        });
    }
    if path.contains("/webhooks") || path.starts_with("/v1/webhooks") {
        return Some(if read {
            "webhooks:read"
        } else {
            "webhooks:write"
        });
    }
    if path.contains("/members")
        || path.contains("/groups")
        || path.contains("/invites")
        || path.starts_with("/v1/users/resolve")
        || path.starts_with("/v1/seat-requests")
    {
        return Some(if read {
            "members:read"
        } else {
            "members:write"
        });
    }
    if path.starts_with("/v1/workspaces")
        || path.starts_with("/v1/organizations")
        || path.starts_with("/v1/plugins")
        || path.starts_with("/v1/billing")
    {
        return Some(if read {
            "workspace:read"
        } else {
            "workspace:write"
        });
    }
    if path.starts_with("/v1/jobs")
        || path.starts_with("/v1/branches")
        || path.starts_with("/v1/cursor")
    {
        return Some(if read { "docs:read" } else { "docs:write" });
    }
    if path.starts_with("/v1/notifications")
        || path.starts_with("/v1/stars")
        || path.starts_with("/v1/notification-prefs")
    {
        return Some("current_user:read");
    }
    None
}

fn enforce_request_scope(claims: &AuthClaims, method: &Method, path: &str) -> Result<(), ApiError> {
    let Some(scopes) = claims.scopes.as_ref() else {
        return Ok(());
    };
    if scopes.iter().any(|scope| scope == "*") {
        return Ok(());
    }
    let Some(required) = request_scope(method, path) else {
        tracing::debug!(%method, %path, "rejecting scoped bearer on unmapped route");
        return Err(ApiError::Forbidden);
    };
    require_scope(claims, required)
}

impl FromRequestParts<AppState> for AuthClaims {
    type Rejection = ApiError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let header = parts
            .headers
            .get(AUTHORIZATION)
            .ok_or(ApiError::MissingAuth)?;
        let value = header.to_str().map_err(|_| ApiError::MissingAuth)?;
        let token = value
            .strip_prefix("Bearer ")
            .or_else(|| value.strip_prefix("bearer "))
            .ok_or(ApiError::MissingAuth)?
            .trim();
        if token.is_empty() {
            return Err(ApiError::MissingAuth);
        }
        // M14.x: OAuth-issued tokens are tagged `fmoa_`. Same hash-
        // lookup pattern as PATs; the bearer here represents a
        // third-party app acting on behalf of the user.
        if token.starts_with(oauth::TOKEN_PREFIX) {
            let hash = oauth::sha256_hex(token);
            let Some((token_id, user_id, scopes)) =
                oauth::repo::lookup_active_token(&state.pg, &hash)
                    .await
                    .map_err(|_| ApiError::InvalidToken)?
            else {
                return Err(ApiError::InvalidToken);
            };
            reject_disabled_user(state, user_id).await?;
            let pool = state.pg.clone();
            tokio::spawn(async move {
                oauth::repo::touch_token(&pool, token_id).await;
            });
            let state_clone = state.clone();
            tokio::spawn(async move {
                maybe_touch_last_seen(&state_clone, user_id).await;
            });
            let now = Utc::now().timestamp();
            let claims = Self {
                inner: Claims {
                    sub: user_id.to_string(),
                    iss: "figma-api.oauth".into(),
                    aud: "figma-api".into(),
                    iat: now,
                    exp: now + 60 * 60 * 24 * 30,
                    jti: token_id.to_string(),
                    sid: PAT_SESSION_SID.into(),
                },
                scopes: Some(scopes),
            };
            enforce_request_scope(&claims, &parts.method, parts.uri.path())?;
            return Ok(claims);
        }
        // M14.1: PATs are tagged `fmpat_` so we can disambiguate
        // without trying every code path. JWTs decode-fail fast for
        // anything not JWT-shaped anyway; the prefix check just
        // avoids a wasted RSA verify.
        if token.starts_with(TOKEN_DISPLAY_PREFIX) {
            let hash = tokens::sha256_hex(token);
            let Some((token_id, user_id, scopes)) = tokens::repo::lookup_active(&state.pg, &hash)
                .await
                .map_err(|_| ApiError::InvalidToken)?
            else {
                return Err(ApiError::InvalidToken);
            };
            reject_disabled_user(state, user_id).await?;
            // Fire-and-forget last_used_at bump.
            let pool = state.pg.clone();
            tokio::spawn(async move {
                tokens::repo::touch(&pool, token_id).await;
            });
            let state_clone = state.clone();
            tokio::spawn(async move {
                maybe_touch_last_seen(&state_clone, user_id).await;
            });
            let now = Utc::now().timestamp();
            let claims = Self {
                inner: Claims {
                    sub: user_id.to_string(),
                    iss: "figma-api.pat".into(),
                    aud: "figma-api".into(),
                    iat: now,
                    // PATs don't carry an `exp` themselves at the JWT
                    // layer — the DB's `expires_at` is enforced by
                    // `lookup_active`. Stamp a far-future exp so any
                    // accidental JWT-style consumer doesn't reject us.
                    exp: now + 60 * 60 * 24 * 365,
                    jti: token_id.to_string(),
                    sid: PAT_SESSION_SID.into(),
                },
                // M16+: scopes loaded straight from the PAT row so
                // per-route `require_scope` checks can gate access
                // without a second DB hit.
                scopes: Some(scopes),
            };
            enforce_request_scope(&claims, &parts.method, parts.uri.path())?;
            return Ok(claims);
        }
        let claims = state
            .jwt_verifier
            .verify(token)
            .map_err(|_| ApiError::InvalidToken)?;
        // Fire-and-forget `last_seen_at` touch, throttled to once per
        // minute per user via Redis SETNX (see `maybe_touch_last_seen`).
        // We only spawn if `sub` is a valid Uuid; bad claims will be
        // rejected later by callers via `AuthClaims::user_id()` so
        // there's no point touching for them.
        if let Ok(user_id) = Uuid::parse_str(&claims.sub) {
            reject_disabled_user(state, user_id).await?;
            let state_clone = state.clone();
            tokio::spawn(async move {
                maybe_touch_last_seen(&state_clone, user_id).await;
            });
        }
        Ok(Self {
            inner: claims,
            // JWT-authenticated requests carry implicit all-scopes
            // (the user logged in with a password / refresh token).
            scopes: None,
        })
    }
}

async fn reject_disabled_user(state: &AppState, user_id: Uuid) -> Result<(), ApiError> {
    if crate::users::is_disabled(&state.pg, user_id).await? {
        Err(ApiError::Forbidden)
    } else {
        Ok(())
    }
}

/// Best-effort throttled bump of `users.last_seen_at`. Called from the
/// `AuthClaims` extractor on every successful auth, but guarded by a
/// Redis SETNX with a 60-second TTL so the actual `UPDATE users` only
/// fires once per minute per user. Touching every authenticated
/// request without this throttle would write-amplify the DB into the
/// ground; touching once-per-minute is plenty for the "last seen" UI
/// signal we surface in profile + admin views.
///
/// Failure modes are all swallowed — Redis pool error, network blip,
/// DB hiccup, etc. all just skip the touch. The next request a minute
/// later will get another chance; missing an occasional update is
/// fine for this signal.
pub async fn maybe_touch_last_seen(state: &AppState, user_id: Uuid) {
    let key = format!("user:touched:{}", user_id);
    let Ok(mut conn) = state.redis.get().await else {
        return;
    };
    // SET key=1 NX EX=60 — returns Some("OK") only when the key did
    // not already exist, which makes it a per-key atomic
    // "first-toucher-of-the-minute" guard. Subsequent requests within
    // the window get None and silently bail.
    let res: Result<Option<String>, _> = redis::cmd("SET")
        .arg(&key)
        .arg("1")
        .arg("NX")
        .arg("EX")
        .arg(60)
        .query_async(&mut *conn)
        .await;
    if matches!(res, Ok(Some(_))) {
        if let Err(e) = crate::users::touch_last_seen(&state.pg, user_id).await {
            tracing::debug!(?e, "last_seen touch failed");
        }
    }
}

// ===========================================================================
// Auth rate limiting — per-IP + per-email fixed-window counters in Redis.
// ===========================================================================
//
// Slows brute-force attacks against `/v1/auth/password`,
// `/v1/auth/signup`, and `/v1/auth/password-reset/request`. We use two
// independent fixed-window buckets (one minute, one hour) per
// (endpoint, ip) and optionally per (endpoint, email). Buckets are
// `INCR`'d and given an `EXPIRE` slightly larger than the window so
// idle attackers don't keep state around forever. A request is
// rejected as soon as ANY bucket exceeds its configured limit; the
// returned `retry_after_seconds` is the conservative time-to-roll
// for whichever bucket triggered the limit.
//
// This is deliberately simple rather than a token-bucket: brute-force
// defense doesn't need precise burst smoothing, and the fixed-window
// design only needs an `INCR` + `EXPIRE` per request — fits cleanly
// alongside the rest of the Redis traffic this service generates.

/// One emitted (key, limit, window-seconds) triple. We compute these
/// up-front so the caller can iterate them in a single loop and avoid
/// reallocations on the hot path.
struct RlBucket {
    key: String,
    limit: u32,
    /// Seconds before the bucket's `now`-aligned window resets. Used
    /// when this bucket is the one that triggered the limit so the
    /// client gets a conservative `retry_after_seconds`.
    retry_after_secs: u64,
    /// EXPIRE seconds — slightly larger than the window itself so
    /// idle keys don't accumulate but a request landing right at the
    /// edge of the window still observes the prior count.
    ttl_secs: u64,
}

/// Sanitize a per-key segment so a Redis key never contains characters
/// that could be confused with key separators or break globbing in
/// monitoring tools. Conservative: only allow ASCII alphanumeric, `.`,
/// `-`, `_`, and lower-case. Anything else collapses to `_`.
fn rl_segment(input: &str) -> String {
    input
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_' {
                c.to_ascii_lowercase()
            } else {
                '_'
            }
        })
        .collect()
}

/// Check + increment the per-IP and (optionally) per-email rate-limit
/// counters for one auth endpoint. Returns `ApiError::TooManyRequests`
/// the moment any configured bucket exceeds its limit; otherwise
/// `Ok(())` and the bumped counters live in Redis until they expire.
///
/// `endpoint_name` is the short bucket label (e.g. `"password_login"`).
/// `email_or_id` is `Some` when the request carries a stable per-user
/// identifier so we can rate-limit on that axis too — important
/// because an attacker can rotate source IPs but typically can't
/// rotate the target account they're trying to compromise.
pub async fn check_auth_rate_limit(
    redis: &RedisPool,
    ip: &str,
    email_or_id: Option<&str>,
    endpoint_name: &str,
    max_per_minute: u32,
    max_per_hour: u32,
) -> Result<(), ApiError> {
    // Per-endpoint hour bucket for the email axis. The caller's spec
    // gives identical per-minute limits to the email axis as the IP
    // axis, but different per-hour limits — so we accept two
    // parameters and use the same numbers for both ip + email by
    // default. Callers that want a tighter per-email hour ceiling
    // call `check_auth_rate_limit_ex` instead (see below).
    check_auth_rate_limit_ex(
        redis,
        ip,
        email_or_id,
        endpoint_name,
        max_per_minute,
        max_per_hour,
        max_per_minute,
        max_per_hour,
    )
    .await
}

/// Like `check_auth_rate_limit` but with separate per-minute and
/// per-hour limits for the email axis. The three auth handlers all
/// want different per-email ceilings than per-IP, so this is the
/// signature they actually call.
#[allow(clippy::too_many_arguments)]
pub async fn check_auth_rate_limit_ex(
    redis: &RedisPool,
    ip: &str,
    email_or_id: Option<&str>,
    endpoint_name: &str,
    max_ip_per_minute: u32,
    max_ip_per_hour: u32,
    max_id_per_minute: u32,
    max_id_per_hour: u32,
) -> Result<(), ApiError> {
    let now = Utc::now().timestamp();
    // Negative timestamps shouldn't happen post-1970 but we clamp to
    // be safe and avoid a `usize` cast underflow.
    let now = if now < 0 { 0 } else { now } as u64;
    let secs_in_minute = now % 60;
    let secs_in_hour = now % 3600;
    let minute_bucket = now / 60;
    let hour_bucket = now / 3600;

    let endpoint_seg = rl_segment(endpoint_name);
    let ip_seg = rl_segment(ip);

    let mut buckets: Vec<RlBucket> = Vec::with_capacity(4);
    buckets.push(RlBucket {
        key: format!("rl.auth.{endpoint_seg}.ip.{ip_seg}.m.{minute_bucket}"),
        limit: max_ip_per_minute,
        retry_after_secs: 60u64.saturating_sub(secs_in_minute).max(1),
        ttl_secs: 70,
    });
    buckets.push(RlBucket {
        key: format!("rl.auth.{endpoint_seg}.ip.{ip_seg}.h.{hour_bucket}"),
        limit: max_ip_per_hour,
        retry_after_secs: 3600u64.saturating_sub(secs_in_hour).max(1),
        ttl_secs: 3700,
    });
    if let Some(id) = email_or_id {
        let id_seg = rl_segment(id);
        buckets.push(RlBucket {
            key: format!("rl.auth.{endpoint_seg}.id.{id_seg}.m.{minute_bucket}"),
            limit: max_id_per_minute,
            retry_after_secs: 60u64.saturating_sub(secs_in_minute).max(1),
            ttl_secs: 70,
        });
        buckets.push(RlBucket {
            key: format!("rl.auth.{endpoint_seg}.id.{id_seg}.h.{hour_bucket}"),
            limit: max_id_per_hour,
            retry_after_secs: 3600u64.saturating_sub(secs_in_hour).max(1),
            ttl_secs: 3700,
        });
    }

    let mut conn = redis
        .get()
        .await
        .map_err(|e| ApiError::Internal(anyhow::anyhow!("redis conn: {e}")))?;

    for bucket in &buckets {
        let count: i64 = conn
            .incr(&bucket.key, 1)
            .await
            .map_err(|e| ApiError::Internal(anyhow::anyhow!("redis incr: {e}")))?;
        // Always set the EXPIRE: doing it after the first INCR means
        // brand-new keys get the right TTL, and re-issuing it on a
        // hot key is cheap (Redis just rewrites the TTL field).
        let _: bool = conn
            .expire(&bucket.key, bucket.ttl_secs as i64)
            .await
            .map_err(|e| ApiError::Internal(anyhow::anyhow!("redis expire: {e}")))?;
        // Compare against `limit + 1` because we already bumped: the
        // request that pushes the counter from `limit` to `limit+1`
        // is the first one to be blocked.
        if count > bucket.limit as i64 {
            return Err(ApiError::TooManyRequests(
                "too many attempts — try again later".into(),
                bucket.retry_after_secs,
            ));
        }
    }

    Ok(())
}

/// Per-user fixed-window rate limit for authenticated endpoints. Uses
/// the same `INCR` + `EXPIRE` discipline as `check_auth_rate_limit`
/// but keys on `user_id` (already extracted from the bearer claims)
/// instead of IP+email, since upload endpoints are gated behind auth
/// and the user_id is the stable axis worth limiting on. A second
/// per-IP bucket isn't needed here — the JWT validation cost already
/// guards against unauthenticated flooding, and the per-user ceiling
/// is what we actually want for abuse mitigation (a user paying for
/// the workspace shouldn't be able to spray uploads indefinitely).
///
/// `endpoint_name` is the short bucket label (e.g. `"upload_avatar"`).
/// Returns `ApiError::TooManyRequests` with a `retry_after_seconds`
/// pointing at whichever bucket triggered first.
pub async fn check_user_rate_limit(
    redis: &RedisPool,
    user_id: Uuid,
    endpoint_name: &str,
    max_per_minute: u32,
    max_per_hour: u32,
) -> Result<(), ApiError> {
    let now = Utc::now().timestamp();
    let now = if now < 0 { 0 } else { now } as u64;
    let secs_in_minute = now % 60;
    let secs_in_hour = now % 3600;
    let minute_bucket = now / 60;
    let hour_bucket = now / 3600;

    let endpoint_seg = rl_segment(endpoint_name);
    // user_id is a Uuid → its `Display` impl is already
    // `[0-9a-f-]+` so `rl_segment` is a no-op, but route it through
    // anyway to keep the key shape uniform with the auth path.
    let user_seg = rl_segment(&user_id.to_string());

    let buckets: [RlBucket; 2] = [
        RlBucket {
            key: format!("rl.user.{endpoint_seg}.{user_seg}.m.{minute_bucket}"),
            limit: max_per_minute,
            retry_after_secs: 60u64.saturating_sub(secs_in_minute).max(1),
            ttl_secs: 70,
        },
        RlBucket {
            key: format!("rl.user.{endpoint_seg}.{user_seg}.h.{hour_bucket}"),
            limit: max_per_hour,
            retry_after_secs: 3600u64.saturating_sub(secs_in_hour).max(1),
            ttl_secs: 3700,
        },
    ];

    let mut conn = redis
        .get()
        .await
        .map_err(|e| ApiError::Internal(anyhow::anyhow!("redis conn: {e}")))?;

    for bucket in &buckets {
        let count: i64 = conn
            .incr(&bucket.key, 1)
            .await
            .map_err(|e| ApiError::Internal(anyhow::anyhow!("redis incr: {e}")))?;
        let _: bool = conn
            .expire(&bucket.key, bucket.ttl_secs as i64)
            .await
            .map_err(|e| ApiError::Internal(anyhow::anyhow!("redis expire: {e}")))?;
        if count > bucket.limit as i64 {
            return Err(ApiError::TooManyRequests(
                "too many requests — try again later".into(),
                bucket.retry_after_secs,
            ));
        }
    }

    Ok(())
}

/// Extract the caller's client IP for rate-limiting purposes.
///
/// `axum::extract::ConnectInfo<SocketAddr>` would be the canonical
/// source, but the existing router (`main.rs`) builds the service
/// with `into_make_service` rather than
/// `into_make_service_with_connect_info`, so `ConnectInfo` isn't
/// available without changing how the listener is wired. Instead we
/// read `X-Forwarded-For` (set by the reverse proxy in production)
/// and take the left-most entry — the original client. Only syntactically
/// valid IPv4/IPv6 values are accepted, so a malformed or injected proxy
/// header cannot create arbitrary rate-limit buckets. Falls back to
/// `"unknown"` when neither proxy header contains a valid address.
///
/// `X-Real-IP` is consulted as a secondary fallback so deployments
/// behind nginx that only emit one of the two still get a useful
/// per-IP bucket. The header name is case-insensitive — `HeaderMap`
/// handles that for us.
pub fn client_ip_from_headers(headers: &axum::http::HeaderMap) -> String {
    if let Some(value) = headers.get("x-forwarded-for").and_then(|v| v.to_str().ok()) {
        // Proxies emit `client, proxy1, proxy2`; only the left-most entry is
        // eligible. nginx replaces the inbound chain at the trusted edge.
        if let Some(ip) = value
            .split(',')
            .next()
            .map(str::trim)
            .and_then(|candidate| candidate.parse::<IpAddr>().ok())
        {
            return ip.to_string();
        }
    }
    if let Some(value) = headers.get("x-real-ip").and_then(|v| v.to_str().ok()) {
        if let Ok(ip) = value.trim().parse::<IpAddr>() {
            return ip.to_string();
        }
    }
    "unknown".to_string()
}

#[cfg(test)]
mod client_ip_tests {
    use super::client_ip_from_headers;
    use axum::http::{HeaderMap, HeaderValue};

    #[test]
    fn accepts_leftmost_forwarded_ipv4() {
        let mut headers = HeaderMap::new();
        headers.insert(
            "x-forwarded-for",
            HeaderValue::from_static("203.0.113.42, 172.16.0.8"),
        );
        assert_eq!(client_ip_from_headers(&headers), "203.0.113.42");
    }

    #[test]
    fn canonicalizes_forwarded_ipv6() {
        let mut headers = HeaderMap::new();
        headers.insert(
            "x-forwarded-for",
            HeaderValue::from_static("2001:0db8:0000:0000:0000:0000:0000:0001"),
        );
        assert_eq!(client_ip_from_headers(&headers), "2001:db8::1");
    }

    #[test]
    fn rejects_malformed_forwarded_value_and_uses_real_ip() {
        let mut headers = HeaderMap::new();
        headers.insert(
            "x-forwarded-for",
            HeaderValue::from_static("attacker-controlled, 203.0.113.9"),
        );
        headers.insert("x-real-ip", HeaderValue::from_static("198.51.100.7"));
        assert_eq!(client_ip_from_headers(&headers), "198.51.100.7");
    }

    #[test]
    fn malformed_proxy_headers_fall_back_to_unknown() {
        let mut headers = HeaderMap::new();
        headers.insert("x-forwarded-for", HeaderValue::from_static("not-an-ip"));
        headers.insert("x-real-ip", HeaderValue::from_static("also-not-an-ip"));
        assert_eq!(client_ip_from_headers(&headers), "unknown");
    }
}

#[cfg(test)]
mod scope_tests {
    use super::{request_scope, scope_satisfies};
    use axum::http::Method;

    #[test]
    fn oauth_and_pat_routes_are_mapped_least_privilege() {
        assert_eq!(
            request_scope(&Method::GET, "/v1/documents/abc"),
            Some("docs:read")
        );
        assert_eq!(
            request_scope(&Method::PATCH, "/v1/documents/abc"),
            Some("docs:write")
        );
        assert_eq!(
            request_scope(&Method::POST, "/v1/documents/abc/comments"),
            Some("comments:write")
        );
        assert_eq!(
            request_scope(&Method::GET, "/v1/workspaces/abc/webhooks"),
            Some("webhooks:read")
        );
    }

    #[test]
    fn unknown_and_account_management_routes_are_deny_by_default() {
        assert_eq!(request_scope(&Method::GET, "/v1/auth/sessions"), None);
        assert_eq!(request_scope(&Method::POST, "/v1/auth/tokens"), None);
        assert_eq!(request_scope(&Method::GET, "/v1/app-admin/security"), None);
        assert_eq!(request_scope(&Method::GET, "/v1/future-unmapped"), None);
    }

    #[test]
    fn fine_grained_aliases_do_not_cross_write_boundaries() {
        assert!(scope_satisfies("file_metadata:read", "docs:read"));
        assert!(!scope_satisfies("file_metadata:read", "docs:write"));
        assert!(scope_satisfies("file_comments:write", "comments:write"));
        assert!(!scope_satisfies("file_comments:write", "docs:write"));
        assert!(!scope_satisfies("file_comments:read", "docs:read"));
        assert!(scope_satisfies("file_versions:read", "file_versions:read"));
        assert!(!scope_satisfies("file_versions:read", "docs:read"));
        assert!(scope_satisfies("*", "admin:admin"));
    }
}
