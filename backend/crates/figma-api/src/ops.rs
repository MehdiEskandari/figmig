//! Operational endpoints: `/healthz` (liveness), `/readyz`
//! (readiness — hybrid cached/strict), `/metrics` (Prometheus).
//!
//! Liveness vs readiness — `/healthz` returns 200 as long as the
//! process can serve a request; it's used by kubelet to decide
//! whether to kill the pod. `/readyz` returns 200 only when
//! upstream dependencies (PG, Redis, NATS) are reachable; it's
//! used to gate the service out of the load balancer during a
//! transient dep outage without killing the pod itself.
//!
//! `/readyz` defaults to the cached path (the background probe
//! loop in `figma_observability::readiness` keeps `last_dep_ok_at`
//! fresh). An operator who wants to confirm dep state immediately
//! can pass `?strict=1` to force an inline ping.

use std::sync::OnceLock;
use std::time::{Duration, Instant};

use axum::extract::{Query, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use figma_observability::readiness;
use figma_protocol::rest::{DeepHealthResponse, DependencyHealth, HealthResponse};
use serde::Deserialize;

use crate::state::AppState;

const SERVICE: &str = "figma-api";
const OPS_BEARER_TOKEN_ENV: &str = "FIGMIG_OPS_BEARER_TOKEN";

/// Process start instant — set lazily on the first `/healthz/deep`
/// call so we don't have to wire a `main.rs` hook and so tests that
/// drive the router via `oneshot` still see a sensible uptime. Once
/// set, subsequent reads return the same `Instant` for the life of
/// the process.
pub static START_INSTANT: OnceLock<Instant> = OnceLock::new();

/// Per-probe deadline. 2s is generous for a single round-trip in
/// the same DC and snappy enough that the operator dashboard never
/// hangs on the slowest dep.
const PROBE_TIMEOUT: Duration = Duration::from_secs(2);

/// Query params for `/readyz`. `strict` flips the handler from
/// cached lookup to live inline probe — see [`readyz`] docs.
#[derive(Debug, Deserialize, Default)]
pub struct ReadyzParams {
    pub strict: Option<String>,
}

/// `/healthz` — liveness. Always 200 as long as the axum event
/// loop is running. Compatible with the docker-compose healthcheck
/// that's already in `backend/docker-compose.yml`.
pub async fn healthz() -> Json<HealthResponse> {
    Json(HealthResponse {
        status: "ok",
        service: SERVICE,
    })
}

/// Internal nginx auth-subrequest target for protected operational surfaces.
///
/// The route is deliberately not exposed by the public `/v1/` proxy. Nginx
/// forwards the caller's `Authorization` header here before allowing access
/// to raw metrics, Prometheus, or the NATS monitor. A missing or weak server
/// token fails closed with 503 so a configuration error cannot silently turn
/// an operator endpoint public.
pub async fn verify_ops_bearer(headers: HeaderMap) -> Response {
    let Ok(expected) = std::env::var(OPS_BEARER_TOKEN_ENV) else {
        return ops_auth_response(StatusCode::SERVICE_UNAVAILABLE);
    };
    let authorization = headers
        .get(header::AUTHORIZATION)
        .and_then(|value| value.to_str().ok());
    if ops_token_matches(&expected, authorization) {
        StatusCode::NO_CONTENT.into_response()
    } else {
        ops_auth_response(StatusCode::UNAUTHORIZED)
    }
}

fn ops_auth_response(status: StatusCode) -> Response {
    let mut response = status.into_response();
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    if status == StatusCode::UNAUTHORIZED {
        response.headers_mut().insert(
            header::WWW_AUTHENTICATE,
            HeaderValue::from_static("Bearer realm=\"figmig-ops\""),
        );
    }
    response
}

fn ops_token_matches(expected: &str, authorization: Option<&str>) -> bool {
    if expected.len() < 32 {
        return false;
    }
    let Some((scheme, provided)) = authorization.and_then(|value| value.split_once(' ')) else {
        return false;
    };
    scheme.eq_ignore_ascii_case("Bearer")
        && !provided.is_empty()
        && !provided.chars().any(char::is_whitespace)
        && constant_time_eq(expected.as_bytes(), provided.as_bytes())
}

fn constant_time_eq(left: &[u8], right: &[u8]) -> bool {
    let mut diff = left.len() ^ right.len();
    let max_len = left.len().max(right.len());
    for index in 0..max_len {
        let left_byte = left.get(index).copied().unwrap_or_default();
        let right_byte = right.get(index).copied().unwrap_or_default();
        diff |= usize::from(left_byte ^ right_byte);
    }
    diff == 0
}

/// `/readyz` — readiness. Returns 200 iff dependencies are
/// reachable.
///
/// Two modes:
/// - Default: cached. Reads `ReadinessTracker.last_ok_unix`,
///   returns 200 when the last successful probe was <15s ago.
///   Sub-millisecond response, zero load on PG/Redis/NATS.
/// - `?strict=1`: live ping. Calls [`probe_dependencies`] inline.
///   For operator debugging only — don't point a kubelet probe
///   at this URL.
pub async fn readyz(State(state): State<AppState>, Query(params): Query<ReadyzParams>) -> Response {
    let strict = matches!(params.strict.as_deref(), Some("1" | "true"));
    if strict {
        return readiness::strict_response(|| probe_dependencies(state.clone())).await;
    }
    readiness::cached_response(&state.readiness)
}

/// Single round-trip ping against every dependency the API needs
/// to serve traffic. Returns Ok(()) when ALL deps respond; the
/// first error short-circuits with a contextual message so
/// `/readyz?strict=1` (and the background probe loop) reports
/// the failing dep by name.
///
/// Cheap on success — `pool.acquire()` reuses an idle connection,
/// `cmd("PING")` is a single Redis round-trip, NATS state check
/// is a sync flag read.
pub async fn probe_dependencies(state: AppState) -> Result<(), String> {
    // PG: acquire a connection from the pool. Doesn't run a query
    // — exhaustion of the pool itself is what we'd catch here.
    state
        .pg
        .acquire()
        .await
        .map_err(|e| format!("postgres: {e}"))?;

    // Redis: PING is the canonical liveness check. Round-trips
    // through the proxy if there is one, so it doubles as a path
    // check.
    let mut conn = state
        .redis
        .get()
        .await
        .map_err(|e| format!("redis pool: {e}"))?;
    let _: String = redis::cmd("PING")
        .query_async(&mut *conn)
        .await
        .map_err(|e| format!("redis PING: {e}"))?;

    // NATS: when we have a client, confirm it's still in the
    // Connected state. async_nats reconnects automatically on
    // drop; the check is sync because the state is a watched
    // atomic.
    if let Some(nats) = state.nats.as_ref() {
        if !matches!(
            nats.connection_state(),
            async_nats::connection::State::Connected
        ) {
            return Err(format!("nats: {:?}", nats.connection_state()));
        }
    }

    Ok(())
}

/// `/healthz/deep` — extended health probe. Hits each dependency
/// (PG, Redis, NATS, S3) with a short timeout and reports per-dep
/// status + latency. Distinct from `/readyz` in that it's intended
/// for human-readable dashboards / runbooks rather than kubelet
/// gating.
///
/// Status roll-up:
/// - All probes return `"ok"` (or `"skipped"`) → overall `"ok"` + 200.
/// - Any non-DB probe returns `"fail"` → overall `"degraded"` + 200.
///   The load balancer keeps routing to us; the operator sees the
///   degradation and decides whether to act.
/// - The DB probe returns `"fail"` → overall `"fail"` + 503. The
///   API can't serve real traffic without PG, so we surface that
///   loudly.
pub async fn healthz_deep(State(state): State<AppState>) -> Response {
    // Lazy-init the start clock on the first call. Subsequent calls
    // reuse the same `Instant`. The `unwrap_or(0)` branch should
    // never fire after the `get_or_init` above, but keeps the
    // signature infallible if something weird happens with OnceLock.
    let uptime_seconds = START_INSTANT.get_or_init(Instant::now).elapsed().as_secs() as i64;

    let mut dependencies = Vec::with_capacity(4);

    // --- postgres (required) -------------------------------------
    // `SELECT 1` is the canonical cheap query — exercises the
    // pool, the network, and the server in one go.
    let pg_started = Instant::now();
    let pg_result =
        tokio::time::timeout(PROBE_TIMEOUT, sqlx::query("SELECT 1").execute(&state.pg)).await;
    let pg_latency = pg_started.elapsed().as_millis() as i64;
    let pg_status = match pg_result {
        Ok(Ok(_)) => "ok",
        Ok(Err(e)) => {
            dependencies.push(DependencyHealth {
                name: "postgres".into(),
                status: "fail".into(),
                latency_ms: Some(pg_latency),
                note: Some(format!("query: {e}")),
            });
            "fail"
        }
        Err(_) => {
            dependencies.push(DependencyHealth {
                name: "postgres".into(),
                status: "fail".into(),
                latency_ms: Some(pg_latency),
                note: Some("timeout after 2s".into()),
            });
            "fail"
        }
    };
    if pg_status == "ok" {
        dependencies.push(DependencyHealth {
            name: "postgres".into(),
            status: "ok".into(),
            latency_ms: Some(pg_latency),
            note: None,
        });
    }

    // --- redis ---------------------------------------------------
    // Cheap one-key GET. We don't care about the value (likely
    // None) — the goal is to confirm the pool yields a connection
    // and the round-trip succeeds.
    let redis_started = Instant::now();
    let redis_probe = async {
        let mut conn = state.redis.get().await.map_err(|e| format!("pool: {e}"))?;
        let _: Option<String> = redis::cmd("GET")
            .arg("__healthz__")
            .query_async(&mut *conn)
            .await
            .map_err(|e| format!("GET: {e}"))?;
        Ok::<(), String>(())
    };
    let redis_result = tokio::time::timeout(PROBE_TIMEOUT, redis_probe).await;
    let redis_latency = redis_started.elapsed().as_millis() as i64;
    match redis_result {
        Ok(Ok(())) => dependencies.push(DependencyHealth {
            name: "redis".into(),
            status: "ok".into(),
            latency_ms: Some(redis_latency),
            note: None,
        }),
        Ok(Err(e)) => dependencies.push(DependencyHealth {
            name: "redis".into(),
            status: "fail".into(),
            latency_ms: Some(redis_latency),
            note: Some(e),
        }),
        Err(_) => dependencies.push(DependencyHealth {
            name: "redis".into(),
            status: "fail".into(),
            latency_ms: Some(redis_latency),
            note: Some("timeout after 2s".into()),
        }),
    }

    // --- nats ----------------------------------------------------
    // async_nats doesn't expose a request/reply ping helper that's
    // safe to call against an arbitrary server, so we use the
    // connection state flag the readiness probe already trusts.
    // This is a sync read on a watched atomic — no network IO —
    // so we don't need a timeout, and latency is effectively 0.
    if let Some(nats) = state.nats.as_ref() {
        let nats_started = Instant::now();
        let conn_state = nats.connection_state();
        let nats_latency = nats_started.elapsed().as_millis() as i64;
        if matches!(conn_state, async_nats::connection::State::Connected) {
            dependencies.push(DependencyHealth {
                name: "nats".into(),
                status: "ok".into(),
                latency_ms: Some(nats_latency),
                note: None,
            });
        } else {
            dependencies.push(DependencyHealth {
                name: "nats".into(),
                status: "fail".into(),
                latency_ms: Some(nats_latency),
                note: Some(format!("connection state: {conn_state:?}")),
            });
        }
    } else {
        dependencies.push(DependencyHealth {
            name: "nats".into(),
            status: "skipped".into(),
            latency_ms: None,
            note: Some("nats client not configured".into()),
        });
    }

    // --- s3 ------------------------------------------------------
    // `head_bucket` is the cheapest call that confirms creds +
    // network + bucket existence. When the binary is running in
    // dev w/o AWS creds the client is None and we record skipped.
    if let Some(s3) = state.s3.as_ref() {
        let s3_started = Instant::now();
        let bucket = state.s3_avatars_bucket.clone();
        let s3_result =
            tokio::time::timeout(PROBE_TIMEOUT, s3.head_bucket().bucket(bucket).send()).await;
        let s3_latency = s3_started.elapsed().as_millis() as i64;
        match s3_result {
            Ok(Ok(_)) => dependencies.push(DependencyHealth {
                name: "s3".into(),
                status: "ok".into(),
                latency_ms: Some(s3_latency),
                note: None,
            }),
            Ok(Err(e)) => dependencies.push(DependencyHealth {
                name: "s3".into(),
                status: "fail".into(),
                latency_ms: Some(s3_latency),
                note: Some(format!("head_bucket: {e}")),
            }),
            Err(_) => dependencies.push(DependencyHealth {
                name: "s3".into(),
                status: "fail".into(),
                latency_ms: Some(s3_latency),
                note: Some("timeout after 2s".into()),
            }),
        }
    } else {
        dependencies.push(DependencyHealth {
            name: "s3".into(),
            status: "skipped".into(),
            latency_ms: None,
            note: Some("s3 client not configured".into()),
        });
    }

    // --- roll up -------------------------------------------------
    // DB fail dominates — without PG the API can't serve real
    // traffic. Any other single fail downgrades to "degraded" but
    // still returns 200 so an LB / kubelet readiness gate doesn't
    // bounce the pod on a transient blip; operators can decide.
    let pg_failed = dependencies
        .iter()
        .any(|d| d.name == "postgres" && d.status == "fail");
    let any_failed = dependencies.iter().any(|d| d.status == "fail");

    let (status_label, http_status) = if pg_failed {
        ("fail", StatusCode::SERVICE_UNAVAILABLE)
    } else if any_failed {
        ("degraded", StatusCode::OK)
    } else {
        ("ok", StatusCode::OK)
    };

    let body = DeepHealthResponse {
        status: status_label.to_string(),
        uptime_seconds,
        dependencies,
    };

    (http_status, Json(body)).into_response()
}

/// `GET /v1/openapi.json` — hand-rolled OpenAPI 3.1 manifest of the
/// HTTP surface. No auth required.
///
/// This isn't introspected — `app.rs` is the source of truth and
/// this list has to be kept in sync by hand. The schemas are
/// intentionally minimal (`{ "type": "object" }`) because the goal
/// is to give SDK generators / docs UIs a stable URL surface, not
/// to lock down every field shape (DTOs live in `figma-protocol`
/// and evolve faster than this manifest).
///
/// Tag taxonomy: `auth`, `oauth`, `identity`, `organizations`,
/// `workspaces`, `members`, `invites`, `projects`, `documents`,
/// `share`, `comments`, `notifications`, `jobs`, `app-admin`,
/// `admin`, `audit`, `realtime`, `ops`.
pub async fn openapi() -> Json<serde_json::Value> {
    use serde_json::json;

    // (path, method, summary, tag) — flat list so the build loop
    // below can fold same-path different-method entries into one
    // operation map.
    let routes: Vec<(&str, &str, &str, &str)> = vec![
        // ── Ops ───────────────────────────────────────────────────
        ("/healthz", "get", "Liveness probe", "ops"),
        (
            "/healthz/deep",
            "get",
            "Per-dependency health (PG, Redis, NATS, S3)",
            "ops",
        ),
        (
            "/readyz",
            "get",
            "Readiness probe (cached; ?strict=1 for live)",
            "ops",
        ),
        ("/metrics", "get", "Prometheus metrics", "ops"),
        ("/v1/openapi.json", "get", "This manifest", "ops"),
        // ── Product-owner admin ───────────────────────────────────
        (
            "/v1/app-admin/login",
            "post",
            "Verify five owner credentials and request Telegram OTP",
            "app-admin",
        ),
        (
            "/v1/app-admin/login/telegram",
            "post",
            "Verify Telegram OTP and mint product-admin session",
            "app-admin",
        ),
        (
            "/v1/app-admin/logout",
            "post",
            "Revoke current product-admin session",
            "app-admin",
        ),
        (
            "/v1/app-admin/session",
            "get",
            "Validate product-admin session",
            "app-admin",
        ),
        (
            "/v1/app-admin/overview",
            "get",
            "Global product operations overview",
            "app-admin",
        ),
        (
            "/v1/app-admin/users",
            "get",
            "List global application users",
            "app-admin",
        ),
        (
            "/v1/app-admin/users/{id}",
            "patch",
            "Update or disable a global application user",
            "app-admin",
        ),
        (
            "/v1/app-admin/users/{id}/detail",
            "get",
            "Inspect user sessions, workspaces, and recent documents",
            "app-admin",
        ),
        (
            "/v1/app-admin/users/{id}/revoke-sessions",
            "post",
            "Revoke one user's application sessions",
            "app-admin",
        ),
        (
            "/v1/app-admin/users/{id}/disable",
            "post",
            "Disable one global application user",
            "app-admin",
        ),
        (
            "/v1/app-admin/users/{id}/enable",
            "post",
            "Enable one global application user",
            "app-admin",
        ),
        (
            "/v1/app-admin/organizations",
            "get",
            "List global organizations",
            "app-admin",
        ),
        (
            "/v1/app-admin/organizations/{id}",
            "patch",
            "Rename, re-slug, delete, or restore an organization",
            "app-admin",
        ),
        (
            "/v1/app-admin/organizations/{id}/detail",
            "get",
            "Inspect organization members and workspaces",
            "app-admin",
        ),
        (
            "/v1/app-admin/workspaces",
            "get",
            "List global workspaces",
            "app-admin",
        ),
        (
            "/v1/app-admin/workspaces/{id}",
            "patch",
            "Update, delete, or restore a workspace",
            "app-admin",
        ),
        (
            "/v1/app-admin/projects",
            "get",
            "List global projects",
            "app-admin",
        ),
        (
            "/v1/app-admin/projects/{id}",
            "patch",
            "Rename, archive, delete, or restore a project",
            "app-admin",
        ),
        (
            "/v1/app-admin/projects/{id}/detail",
            "get",
            "Inspect project members and documents",
            "app-admin",
        ),
        (
            "/v1/app-admin/documents",
            "get",
            "List global documents",
            "app-admin",
        ),
        (
            "/v1/app-admin/documents/{id}",
            "patch",
            "Rename, trash, or restore a document",
            "app-admin",
        ),
        (
            "/v1/app-admin/jobs",
            "get",
            "List durable job execution records",
            "app-admin",
        ),
        (
            "/v1/app-admin/jobs/{id}",
            "delete",
            "Delete a terminal job execution record",
            "app-admin",
        ),
        (
            "/v1/app-admin/access",
            "get",
            "List global workspace invites and seat requests",
            "app-admin",
        ),
        (
            "/v1/app-admin/access/invites/{id}/cancel",
            "post",
            "Cancel a pending workspace invite",
            "app-admin",
        ),
        (
            "/v1/app-admin/access/seat-requests/{id}/decide",
            "post",
            "Approve or deny a pending seat request",
            "app-admin",
        ),
        (
            "/v1/app-admin/audit",
            "get",
            "List product-owner audit entries",
            "app-admin",
        ),
        (
            "/v1/app-admin/security",
            "get",
            "Product-wide authentication security summary",
            "app-admin",
        ),
        (
            "/v1/app-admin/security/clear-rate-limits",
            "post",
            "Clear authentication rate limits and resend cooldowns",
            "app-admin",
        ),
        (
            "/v1/app-admin/security/revoke-user-sessions",
            "post",
            "Revoke every application user session",
            "app-admin",
        ),
        (
            "/v1/app-admin/security/revoke-other-admin-sessions",
            "post",
            "Revoke other product-admin sessions",
            "app-admin",
        ),
        (
            "/v1/app-admin/security/test-telegram",
            "post",
            "Send product-admin Telegram delivery test",
            "app-admin",
        ),
        // ── Auth ──────────────────────────────────────────────────
        (
            "/v1/auth/password",
            "post",
            "Email + password login (returns tokens or TOTP challenge)",
            "auth",
        ),
        (
            "/v1/auth/password/totp",
            "post",
            "Exchange TOTP challenge + code for tokens",
            "auth",
        ),
        ("/v1/auth/signup", "post", "Self-serve registration", "auth"),
        (
            "/v1/auth/password-reset/request",
            "post",
            "Request a password-reset token",
            "auth",
        ),
        (
            "/v1/auth/password-reset/confirm",
            "post",
            "Consume a password-reset token",
            "auth",
        ),
        (
            "/v1/auth/refresh",
            "post",
            "Exchange refresh token for a fresh access token",
            "auth",
        ),
        (
            "/v1/auth/phone/request-code",
            "post",
            "Send phone OTP via SMS",
            "auth",
        ),
        (
            "/v1/auth/phone/verify",
            "post",
            "Verify phone OTP, mint session JWT",
            "auth",
        ),
        (
            "/v1/auth/session",
            "delete",
            "Logout (revoke refresh)",
            "auth",
        ),
        (
            "/v1/auth/sessions",
            "get",
            "List active refresh-token sessions",
            "auth",
        ),
        (
            "/v1/auth/sessions/{id}",
            "delete",
            "Revoke a specific session",
            "auth",
        ),
        ("/v1/auth/2fa", "get", "TOTP enrollment status", "auth"),
        ("/v1/auth/2fa", "delete", "Disable TOTP 2FA", "auth"),
        (
            "/v1/auth/2fa/setup",
            "post",
            "Begin TOTP enrollment",
            "auth",
        ),
        (
            "/v1/auth/2fa/confirm",
            "post",
            "Confirm TOTP enrollment with a code",
            "auth",
        ),
        (
            "/v1/auth/tokens",
            "get",
            "List personal access tokens",
            "auth",
        ),
        (
            "/v1/auth/tokens",
            "post",
            "Mint a personal access token",
            "auth",
        ),
        (
            "/v1/auth/tokens/{id}",
            "delete",
            "Revoke a personal access token",
            "auth",
        ),
        // ── OAuth ─────────────────────────────────────────────────
        (
            "/v1/oauth/apps",
            "get",
            "List registered OAuth client apps",
            "oauth",
        ),
        (
            "/v1/oauth/apps",
            "post",
            "Register a new OAuth client app",
            "oauth",
        ),
        ("/v1/oauth/apps/{id}", "get", "Get an OAuth app", "oauth"),
        (
            "/v1/oauth/apps/{id}",
            "patch",
            "Update an OAuth app",
            "oauth",
        ),
        (
            "/v1/oauth/apps/{id}",
            "delete",
            "Delete an OAuth app",
            "oauth",
        ),
        (
            "/v1/oauth/apps/{id}/regenerate-secret",
            "post",
            "Rotate the OAuth client secret",
            "oauth",
        ),
        (
            "/v1/oauth/authorize",
            "post",
            "OAuth 2.1 authorize (PKCE S256)",
            "oauth",
        ),
        (
            "/v1/oauth/token",
            "post",
            "OAuth 2.1 token exchange",
            "oauth",
        ),
        (
            "/v1/me/connected-apps",
            "get",
            "List third-party apps connected to your account",
            "oauth",
        ),
        (
            "/v1/me/connected-apps/{id}",
            "delete",
            "Revoke a connected app",
            "oauth",
        ),
        // ── Identity ──────────────────────────────────────────────
        ("/v1/me", "get", "Current user profile", "identity"),
        ("/v1/me", "patch", "Update profile", "identity"),
        ("/v1/me", "delete", "Delete account", "identity"),
        (
            "/v1/me/avatar",
            "post",
            "Upload avatar (multipart)",
            "identity",
        ),
        (
            "/v1/me/password",
            "post",
            "Change password (proof of current)",
            "identity",
        ),
        (
            "/v1/me/feature-flags",
            "get",
            "Caller's effective feature flags",
            "identity",
        ),
        (
            "/v1/users/resolve",
            "post",
            "Resolve email to user id",
            "identity",
        ),
        ("/v1/me/stars", "get", "List starred documents", "identity"),
        (
            "/v1/me/project-stars",
            "get",
            "List starred projects",
            "identity",
        ),
        (
            "/v1/projects/{id}/star",
            "post",
            "Star a project",
            "projects",
        ),
        (
            "/v1/projects/{id}/star",
            "delete",
            "Unstar a project",
            "projects",
        ),
        (
            "/v1/projects/{id}/members",
            "get",
            "List project members",
            "projects",
        ),
        (
            "/v1/projects/{id}/members",
            "post",
            "Add member to project",
            "projects",
        ),
        (
            "/v1/projects/{project_id}/members/{user_id}",
            "patch",
            "Change project member role",
            "projects",
        ),
        (
            "/v1/projects/{project_id}/members/{user_id}",
            "delete",
            "Remove member from project",
            "projects",
        ),
        (
            "/v1/me/notification-prefs",
            "get",
            "Get notification preferences",
            "identity",
        ),
        (
            "/v1/me/notification-prefs",
            "patch",
            "Update notification preferences",
            "identity",
        ),
        (
            "/v1/me/ui-preferences",
            "get",
            "Get UI-state preferences",
            "identity",
        ),
        (
            "/v1/me/ui-preferences",
            "patch",
            "Update UI-state preferences",
            "identity",
        ),
        // ── Organizations ─────────────────────────────────────────
        (
            "/v1/organizations",
            "get",
            "List organizations",
            "organizations",
        ),
        (
            "/v1/organizations",
            "post",
            "Create an organization",
            "organizations",
        ),
        (
            "/v1/organizations/{id}",
            "get",
            "Get organization",
            "organizations",
        ),
        (
            "/v1/organizations/{id}",
            "patch",
            "Update organization",
            "organizations",
        ),
        (
            "/v1/organizations/{id}",
            "delete",
            "Delete organization",
            "organizations",
        ),
        (
            "/v1/organizations/{id}/members",
            "get",
            "List organization members",
            "organizations",
        ),
        (
            "/v1/organizations/{id}/members",
            "post",
            "Add organization member",
            "organizations",
        ),
        (
            "/v1/organizations/{id}/members/{user_id}",
            "patch",
            "Update organization member",
            "organizations",
        ),
        (
            "/v1/organizations/{id}/members/{user_id}",
            "delete",
            "Remove organization member",
            "organizations",
        ),
        (
            "/v1/organizations/{id}/workspaces",
            "post",
            "Attach workspace to organization",
            "organizations",
        ),
        (
            "/v1/organizations/{id}/workspaces/{ws_id}",
            "delete",
            "Detach workspace from organization",
            "organizations",
        ),
        (
            "/v1/organizations/{id}/admin/overview",
            "get",
            "Org-level admin overview",
            "organizations",
        ),
        (
            "/v1/organizations/{id}/admin/audit-log",
            "get",
            "Org-level audit log",
            "organizations",
        ),
        (
            "/v1/organizations/{id}/admin/workspaces",
            "get",
            "Org-level workspace rollup",
            "organizations",
        ),
        // ── Workspaces ────────────────────────────────────────────
        ("/v1/workspaces", "get", "List workspaces", "workspaces"),
        ("/v1/workspaces", "post", "Create a workspace", "workspaces"),
        ("/v1/workspaces/{id}", "get", "Get workspace", "workspaces"),
        (
            "/v1/workspaces/{id}",
            "patch",
            "Update workspace",
            "workspaces",
        ),
        (
            "/v1/workspaces/{id}",
            "delete",
            "Delete workspace",
            "workspaces",
        ),
        (
            "/v1/workspaces/{id}/plan",
            "patch",
            "Dev-only plan-tier override",
            "workspaces",
        ),
        (
            "/v1/workspaces/{id}/logo",
            "post",
            "Upload workspace logo",
            "workspaces",
        ),
        (
            "/v1/workspaces/{id}/transfer-owner",
            "post",
            "Owner-only ownership handoff",
            "workspaces",
        ),
        (
            "/v1/workspaces/{id}/export",
            "post",
            "Admin-only JSON export of workspace data",
            "workspaces",
        ),
        // ── Members + Invites ─────────────────────────────────────
        (
            "/v1/workspaces/{id}/members",
            "get",
            "List workspace members",
            "members",
        ),
        (
            "/v1/workspaces/{id}/members",
            "post",
            "Add a workspace member",
            "members",
        ),
        (
            "/v1/workspaces/{id}/members/{user_id}",
            "patch",
            "Update member role",
            "members",
        ),
        (
            "/v1/workspaces/{id}/members/{user_id}",
            "delete",
            "Remove a member",
            "members",
        ),
        (
            "/v1/workspaces/{id}/members/bulk-role",
            "post",
            "Bulk role update for members",
            "members",
        ),
        (
            "/v1/workspaces/{id}/invite",
            "post",
            "Email-first invite",
            "invites",
        ),
        (
            "/v1/workspaces/{id}/invites",
            "get",
            "List pending invites",
            "invites",
        ),
        (
            "/v1/workspaces/{id}/invites/{invite_id}",
            "delete",
            "Cancel a pending invite",
            "invites",
        ),
        (
            "/v1/workspaces/{id}/invite-links",
            "get",
            "List per-workspace invite links",
            "invites",
        ),
        (
            "/v1/workspaces/{id}/invite-links",
            "post",
            "Create an invite link",
            "invites",
        ),
        (
            "/v1/workspaces/{id}/invite-links",
            "patch",
            "Enable / disable invite links",
            "invites",
        ),
        (
            "/v1/workspaces/{id}/invite-links/{link_id}",
            "delete",
            "Delete an invite link",
            "invites",
        ),
        (
            "/v1/invites/inspect",
            "post",
            "Preview an invite from a body token (no auth)",
            "invites",
        ),
        (
            "/v1/invites/accept",
            "post",
            "Accept an invite from a body token",
            "invites",
        ),
        // ── Projects ──────────────────────────────────────────────
        (
            "/v1/workspaces/{id}/projects",
            "get",
            "List projects in a workspace",
            "projects",
        ),
        (
            "/v1/workspaces/{id}/projects",
            "post",
            "Create a project",
            "projects",
        ),
        ("/v1/projects/{id}", "patch", "Update a project", "projects"),
        (
            "/v1/projects/{id}",
            "delete",
            "Delete a project",
            "projects",
        ),
        // ── Documents ─────────────────────────────────────────────
        ("/v1/documents", "get", "List documents", "documents"),
        ("/v1/documents", "post", "Create a document", "documents"),
        (
            "/v1/documents/import",
            "post",
            "Create a document from a converter manifest",
            "documents",
        ),
        ("/v1/documents/{id}", "get", "Get a document", "documents"),
        (
            "/v1/documents/{id}",
            "patch",
            "Update a document",
            "documents",
        ),
        (
            "/v1/documents/{id}",
            "delete",
            "Soft-delete (trash) a document",
            "documents",
        ),
        (
            "/v1/documents/{id}/restore",
            "post",
            "Restore a trashed document",
            "documents",
        ),
        (
            "/v1/documents/{id}/versions",
            "get",
            "List document version snapshots",
            "documents",
        ),
        (
            "/v1/documents/{id}/versions",
            "post",
            "Create a named document version",
            "documents",
        ),
        (
            "/v1/documents/{id}/versions/{snapshot_seq}",
            "patch",
            "Edit named-version metadata",
            "documents",
        ),
        (
            "/v1/documents/{id}/versions/{snapshot_seq}/preview",
            "get",
            "Fetch every page in a version preview",
            "documents",
        ),
        (
            "/v1/documents/{id}/versions/{snapshot_seq}/restore",
            "post",
            "Restore a past snapshot as HEAD",
            "documents",
        ),
        (
            "/v1/documents/{id}/branches",
            "get",
            "List document branches",
            "documents",
        ),
        (
            "/v1/documents/{id}/branches",
            "post",
            "Create a document branch",
            "documents",
        ),
        ("/v1/branches/{id}", "get", "Get a branch", "documents"),
        ("/v1/branches/{id}", "patch", "Rename a branch", "documents"),
        (
            "/v1/branches/{id}/archive",
            "post",
            "Archive a branch",
            "documents",
        ),
        (
            "/v1/branches/{id}/restore",
            "post",
            "Restore an archived branch",
            "documents",
        ),
        (
            "/v1/branches/{id}/review",
            "get",
            "Review branch changes",
            "documents",
        ),
        (
            "/v1/branches/{id}/reviews",
            "post",
            "Request branch review",
            "documents",
        ),
        (
            "/v1/branches/{id}/reviews/respond",
            "post",
            "Respond to branch review",
            "documents",
        ),
        (
            "/v1/branches/{id}/update-from-main",
            "post",
            "Update branch from main",
            "documents",
        ),
        (
            "/v1/branches/{id}/merge",
            "post",
            "Merge branch into main",
            "documents",
        ),
        (
            "/v1/branches/{id}/conflicts",
            "get",
            "List branch conflict records",
            "documents",
        ),
        (
            "/v1/documents/{id}/duplicate",
            "post",
            "Duplicate a document",
            "documents",
        ),
        (
            "/v1/documents/{id}/refresh-thumbnail",
            "post",
            "Backfill thumbnail from manifest",
            "documents",
        ),
        (
            "/v1/documents/{id}/assets",
            "post",
            "Upload a content-addressed image asset",
            "documents",
        ),
        (
            "/v1/documents/{id}/assets/resolve",
            "post",
            "Resolve private document asset URLs",
            "documents",
        ),
        (
            "/v1/documents/{id}/star",
            "post",
            "Star (favorite) a document",
            "documents",
        ),
        (
            "/v1/documents/{id}/star",
            "delete",
            "Unstar a document",
            "documents",
        ),
        (
            "/v1/documents/reorder",
            "post",
            "Bulk reorder documents in the files grid",
            "documents",
        ),
        (
            "/v1/documents/bulk-trash",
            "post",
            "Bulk trash documents",
            "documents",
        ),
        (
            "/v1/documents/bulk-restore",
            "post",
            "Bulk restore documents",
            "documents",
        ),
        (
            "/v1/documents/bulk-move",
            "post",
            "Bulk move documents between projects",
            "documents",
        ),
        (
            "/v1/documents/bulk-purge",
            "post",
            "Bulk hard-delete documents",
            "documents",
        ),
        (
            "/v1/workspaces/{id}/trash/empty",
            "post",
            "Empty caller's trashed docs in a workspace",
            "documents",
        ),
        // ── Share / ACL ───────────────────────────────────────────
        (
            "/v1/documents/{id}/share",
            "get",
            "List per-document ACL entries",
            "share",
        ),
        (
            "/v1/documents/{id}/share",
            "post",
            "Upsert a per-document ACL entry",
            "share",
        ),
        (
            "/v1/documents/{id}/share/{principal_id}",
            "delete",
            "Remove a per-document ACL entry",
            "share",
        ),
        (
            "/v1/documents/{id}/share-tokens",
            "get",
            "List public share-link tokens",
            "share",
        ),
        (
            "/v1/documents/{id}/share-tokens",
            "post",
            "Mint a public share-link token",
            "share",
        ),
        (
            "/v1/documents/{id}/share-tokens/{token_id}",
            "delete",
            "Revoke a public share-link token",
            "share",
        ),
        (
            "/v1/share/inspect",
            "post",
            "Public preview by body-bound share token (no auth)",
            "share",
        ),
        (
            "/v1/share/session",
            "post",
            "Exchange a body-bound share token for a session (no auth)",
            "share",
        ),
        // ── Comments ──────────────────────────────────────────────
        (
            "/v1/documents/{id}/comments",
            "get",
            "List comments on a document",
            "comments",
        ),
        (
            "/v1/documents/{id}/comments",
            "post",
            "Create a comment",
            "comments",
        ),
        ("/v1/comments/{id}", "patch", "Update a comment", "comments"),
        (
            "/v1/comments/{id}",
            "delete",
            "Delete a comment",
            "comments",
        ),
        (
            "/v1/comments/{id}/reactions",
            "post",
            "Add an emoji reaction",
            "comments",
        ),
        (
            "/v1/comments/{id}/reactions/{emoji}",
            "delete",
            "Remove your emoji reaction",
            "comments",
        ),
        // ── Notifications ─────────────────────────────────────────
        (
            "/v1/notifications",
            "get",
            "List notifications",
            "notifications",
        ),
        (
            "/v1/notifications/read-all",
            "post",
            "Mark all notifications read",
            "notifications",
        ),
        (
            "/v1/notifications/unread-count",
            "get",
            "Unread notification count",
            "notifications",
        ),
        (
            "/v1/notifications/{id}/read",
            "post",
            "Mark a notification read",
            "notifications",
        ),
        (
            "/v1/notifications/{id}/unread",
            "post",
            "Mark a notification unread",
            "notifications",
        ),
        // ── Realtime + Jobs ───────────────────────────────────────
        (
            "/v1/documents/{id}/session",
            "post",
            "Mint a realtime CRDT session token",
            "realtime",
        ),
        (
            "/v1/documents/{id}/viewers",
            "get",
            "List active viewers from presence",
            "realtime",
        ),
        (
            "/v1/documents/{id}/jobs",
            "post",
            "Enqueue a background job for a document",
            "jobs",
        ),
        ("/v1/jobs/{id}", "get", "Get background-job status", "jobs"),
        // ── Admin + Audit ─────────────────────────────────────────
        (
            "/v1/workspaces/{id}/admin/overview",
            "get",
            "Admin Dashboard overview",
            "admin",
        ),
        (
            "/v1/workspaces/{id}/admin/unassigned-drafts",
            "get",
            "Unassigned drafts from ex-members",
            "admin",
        ),
        (
            "/v1/workspaces/{id}/admin/invoices",
            "get",
            "Admin Billing invoice history",
            "admin",
        ),
        (
            "/v1/workspaces/{id}/admin/npm-packages",
            "get",
            "Admin npm registry packages",
            "admin",
        ),
        (
            "/v1/workspaces/{id}/admin/connected-projects",
            "get",
            "Admin Content connected projects",
            "admin",
        ),
        (
            "/v1/workspaces/{id}/admin/metrics",
            "get",
            "Admin usage metrics",
            "admin",
        ),
        (
            "/v1/workspaces/{id}/admin/activity-stats",
            "get",
            "Admin 7-day activity stats",
            "admin",
        ),
        (
            "/v1/workspaces/{id}/admin/plan-limits",
            "get",
            "Admin plan tier caps + consumption",
            "admin",
        ),
        (
            "/v1/workspaces/{id}/admin/audit-log",
            "get",
            "Admin audit log",
            "audit",
        ),
        (
            "/v1/admin/rate-limits",
            "delete",
            "Dev-only: wipe rate-limit keys",
            "admin",
        ),
    ];

    // Fold the flat list into `paths[<path>][<method>] = { summary, tags, responses }`.
    let mut paths = serde_json::Map::new();
    for (path, method, summary, tag) in &routes {
        let entry = paths
            .entry((*path).to_string())
            .or_insert_with(|| json!({}));
        if let Some(obj) = entry.as_object_mut() {
            let mut operation = json!({
                "summary": summary,
                "tags": [tag],
                "responses": {
                    "200": {
                        "description": "Success",
                        "content": {
                            "application/json": {
                                "schema": { "type": "object" }
                            }
                        }
                    }
                }
            });
            if let Some(operation_obj) = operation.as_object_mut() {
                if path.starts_with("/v1/app-admin/login") {
                    operation_obj.insert("security".into(), json!([]));
                } else if path.starts_with("/v1/app-admin/") {
                    operation_obj.insert("security".into(), json!([{ "appAdminSession": [] }]));
                }
            }
            obj.insert((*method).to_string(), operation);
        }
    }

    let tags = json!([
        { "name": "ops", "description": "Health + readiness + metrics" },
        { "name": "auth", "description": "Login, signup, sessions, TOTP, personal tokens" },
        { "name": "oauth", "description": "OAuth 2.1 (PKCE S256) client + connected apps" },
        { "name": "identity", "description": "Current user profile, prefs, stars" },
        { "name": "organizations", "description": "Organization CRUD + admin rollup" },
        { "name": "workspaces", "description": "Workspace CRUD + plan + export" },
        { "name": "members", "description": "Workspace membership" },
        { "name": "invites", "description": "Email + token invite flows" },
        { "name": "projects", "description": "Projects within a workspace" },
        { "name": "documents", "description": "Document CRUD, versions, bulk ops, assets" },
        { "name": "share", "description": "Per-document ACL + public share tokens" },
        { "name": "comments", "description": "Comments + emoji reactions" },
        { "name": "notifications", "description": "User notification feed" },
        { "name": "realtime", "description": "CRDT session minting + presence" },
        { "name": "jobs", "description": "Background job enqueue + status" },
        { "name": "app-admin", "description": "Product-owner global operations console" },
        { "name": "admin", "description": "Workspace admin console" },
        { "name": "audit", "description": "Workspace audit log" },
    ]);

    let body = json!({
        "openapi": "3.1.0",
        "info": {
            "title": "Figmig API",
            "version": "0.1.0",
            "description": "REST API for the Figmig collaborative editor. See figma-protocol for complete request and response types.",
        },
        "servers": [
            { "url": "/", "description": "Same origin" }
        ],
        "components": {
            "securitySchemes": {
                "bearerAuth": {
                    "type": "http",
                    "scheme": "bearer",
                    "bearerFormat": "JWT",
                    "description": "Bearer access token from /v1/auth/password or /v1/auth/refresh, or a personal access token from /v1/auth/tokens.",
                },
                "appAdminSession": {
                    "type": "apiKey",
                    "in": "header",
                    "name": "X-Figma-Admin-Session",
                    "description": "Opaque product-admin session minted only after five owner credentials and Telegram OTP.",
                }
            }
        },
        "security": [ { "bearerAuth": [] } ],
        "paths": serde_json::Value::Object(paths),
        "tags": tags,
    });

    Json(body)
}

#[cfg(test)]
mod tests {
    use super::{openapi, ops_token_matches};

    #[test]
    fn ops_bearer_requires_a_strong_exact_token() {
        let token = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
        assert!(ops_token_matches(token, Some(&format!("Bearer {token}"))));
        assert!(ops_token_matches(token, Some(&format!("bearer {token}"))));
        assert!(!ops_token_matches(token, None));
        assert!(!ops_token_matches(token, Some(token)));
        assert!(!ops_token_matches(token, Some("Bearer wrong")));
        assert!(!ops_token_matches("short", Some("Bearer short")));
        assert!(!ops_token_matches(
            token,
            Some(&format!("Bearer {token} trailing"))
        ));
    }

    #[tokio::test]
    async fn openapi_lists_product_admin_routes_and_session_security() {
        let body = openapi().await.0;
        let paths = body["paths"].as_object().expect("paths object");

        assert!(paths.contains_key("/v1/app-admin/overview"));
        assert!(paths.contains_key("/v1/app-admin/users/{id}/detail"));
        assert!(paths.contains_key("/v1/app-admin/organizations/{id}/detail"));
        assert!(paths.contains_key("/v1/app-admin/workspaces/{id}"));
        assert!(paths.contains_key("/v1/app-admin/projects/{id}/detail"));
        assert!(paths.contains_key("/v1/app-admin/documents/{id}"));
        assert!(paths.contains_key("/v1/app-admin/jobs/{id}"));
        assert!(paths.contains_key("/v1/app-admin/access/seat-requests/{id}/decide"));
        assert!(paths.contains_key("/v1/app-admin/security/test-telegram"));

        assert_eq!(
            body["components"]["securitySchemes"]["appAdminSession"]["name"],
            "X-Figma-Admin-Session"
        );
        assert_eq!(
            body["paths"]["/v1/app-admin/login"]["post"]["security"],
            serde_json::json!([])
        );
        assert_eq!(
            body["paths"]["/v1/app-admin/overview"]["get"]["security"],
            serde_json::json!([{ "appAdminSession": [] }])
        );
    }
}
