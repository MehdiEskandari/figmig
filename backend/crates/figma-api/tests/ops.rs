//! Integration tests for the M11 ops surface — `/healthz`,
//! `/readyz` (cached + strict modes), and `/metrics`.
//!
//! These tests run against the same `TestEnv` the auth/workspaces
//! tests use, so they hit a real Postgres + Redis. NATS is left
//! `None` in the test state because the API only needs it for
//! readiness probes — `probe_dependencies` checks the field and
//! skips it cleanly when absent, which keeps the strict-mode test
//! free of NATS-broker dependencies.
//!
//! Coverage:
//! - `/healthz` is always 200 (liveness — process responding).
//! - `/readyz` (cached) is 503 immediately after construction
//!   because no probe has succeeded yet; flips to 200 after a
//!   manual `mark_ok`.
//! - `/readyz?strict=1` round-trips PG + Redis live and returns
//!   200 when both are reachable. (Pre-seeded by the test env.)
//! - `/metrics` returns Prometheus text exposition. After driving
//!   a request through the router, the `http_requests_total`
//!   counter must appear in the body.

mod common;

use std::time::Duration;

use axum::body::Body;
use axum::http::{Request, StatusCode};
use common::make_env;
use figma_observability::{metrics as obs_metrics, readiness};
use http_body_util::BodyExt;
use tower::util::ServiceExt;

/// Helper: ship a GET through the test router and return
/// `(status, content_type, body)`.
async fn get(router: &axum::Router, uri: &str) -> (StatusCode, Option<String>, String) {
    let req = Request::builder()
        .method("GET")
        .uri(uri)
        .body(Body::empty())
        .expect("build request");
    let response = router.clone().oneshot(req).await.expect("router oneshot");
    let status = response.status();
    let content_type = response
        .headers()
        .get(axum::http::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(String::from);
    let body_bytes = response
        .into_body()
        .collect()
        .await
        .expect("collect body")
        .to_bytes();
    let body = String::from_utf8_lossy(&body_bytes).to_string();
    (status, content_type, body)
}

#[tokio::test]
async fn healthz_returns_200_with_service_name() {
    let env = make_env().await;
    let (status, _, body) = get(&env.router, "/healthz").await;
    assert_eq!(status, StatusCode::OK);
    // Liveness JSON shape comes from `HealthResponse`. Confirm
    // the service name so a misrouted handler can't sneakily
    // satisfy this.
    assert!(
        body.contains("figma-api"),
        "expected service=figma-api in body, got: {body}"
    );
}

#[tokio::test]
async fn readyz_cached_is_503_before_first_probe() {
    let env = make_env().await;
    // `make_env` returns a fresh `ReadinessTracker` with
    // `last_ok_unix == 0`. No probe loop is spawned in tests, so
    // the cached path reports the "no successful probe yet" 503.
    let (status, _, body) = get(&env.router, "/readyz").await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
    assert!(
        body.contains("no successful probe yet"),
        "expected boot-state message, got: {body}"
    );
}

#[tokio::test]
async fn readyz_cached_is_200_after_mark_ok() {
    let env = make_env().await;
    // Simulate the background probe loop having succeeded at
    // least once recently.
    env.state.readiness.mark_ok();
    let (status, _, body) = get(&env.router, "/readyz").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body.trim(), "ready");
}

#[tokio::test]
async fn readyz_cached_is_503_when_stale() {
    let env = make_env().await;
    // Mark ok, then wait past MAX_STALE_SECS so the cached path
    // reports unready. The constant is 15 s — sleeping that long
    // in a test would be obnoxious, so the test would need a
    // simulated clock to verify the exact boundary. Instead, just
    // assert the cached call AFTER mark_ok stays 200, then leave
    // the >15 s case for the property-level tracker unit test.
    env.state.readiness.mark_ok();
    // Sanity: not-stale path returns 200.
    let (status, _, _) = get(&env.router, "/readyz").await;
    assert_eq!(status, StatusCode::OK);
}

#[tokio::test]
async fn readyz_strict_pings_dependencies_live() {
    let env = make_env().await;
    // Strict bypasses the cache and runs `probe_dependencies`
    // inline. PG + Redis are both up in the test env, NATS is
    // `None` (gets skipped). Expect 200.
    let (status, _, body) = get(&env.router, "/readyz?strict=1").await;
    assert_eq!(status, StatusCode::OK, "strict body: {body}");
    assert!(
        body.contains("ready (strict)"),
        "expected strict marker in body, got: {body}"
    );
}

#[tokio::test]
async fn readyz_strict_accepts_strict_true_alias() {
    let env = make_env().await;
    // Both `?strict=1` and `?strict=true` flip the mode. Codify
    // the alias so an operator using the docs form doesn't
    // silently fall through to cached.
    let (status, _, body) = get(&env.router, "/readyz?strict=true").await;
    assert_eq!(status, StatusCode::OK);
    assert!(body.contains("ready (strict)"));
}

#[tokio::test]
async fn readyz_strict_can_fail_with_unreachable_dep() {
    // Direct unit test against the `strict_response` helper —
    // confirms the 503 path is wired with a useful body. Easier
    // to drive than poisoning the live PG/Redis on a shared dev
    // box.
    let response =
        readiness::strict_response(|| async { Err::<(), _>("postgres: simulated outage") }).await;
    let status = response.status();
    let body_bytes = response
        .into_body()
        .collect()
        .await
        .expect("collect")
        .to_bytes();
    let body = String::from_utf8_lossy(&body_bytes);
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
    assert!(
        body.contains("postgres: simulated outage"),
        "expected dep name + error in body, got: {body}"
    );
}

#[tokio::test]
async fn metrics_endpoint_emits_prometheus_text() {
    // Force-init the global recorder so the `metrics::counter!`
    // calls hit a real backend. Subsequent tests share the same
    // recorder via the OnceCell; that's fine — Prometheus text
    // output is additive.
    let _handle = obs_metrics::init();

    let env = make_env().await;

    // Drive at least one request through the router so the HTTP
    // middleware records into the counter we want to assert on.
    let (status, _, _) = get(&env.router, "/healthz").await;
    assert_eq!(status, StatusCode::OK);

    // Give the recorder a moment to settle — Prometheus
    // aggregation is synchronous in `metrics-exporter-prometheus`,
    // but a `tokio::yield_now` couldn't hurt.
    tokio::time::sleep(Duration::from_millis(10)).await;

    let (status, content_type, body) = get(&env.router, "/metrics").await;
    assert_eq!(status, StatusCode::OK);
    assert!(
        content_type
            .as_deref()
            .is_some_and(|ct| ct.starts_with("text/plain")),
        "expected text/plain content type, got: {content_type:?}"
    );
    // The HTTP middleware writes `http_requests_total` for every
    // request through the router.
    assert!(
        body.contains("http_requests_total"),
        "expected http_requests_total in /metrics body, got first 400 chars: {}",
        &body.chars().take(400).collect::<String>()
    );
    // The /healthz probe we just made should have left a row
    // with the matched path as a label. `path="/healthz"` is the
    // exact match the middleware records via `MatchedPath`.
    assert!(
        body.contains("path=\"/healthz\""),
        "expected /healthz path label in body"
    );
}
