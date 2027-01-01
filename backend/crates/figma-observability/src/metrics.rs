//! Prometheus metrics setup.
//!
//! ## What this provides
//!
//! - [`init`]: install a global `metrics` recorder backed by the
//!   Prometheus exporter. Idempotent: callable from tests / multi-
//!   threaded init without panicking on the second call.
//! - [`render_handler`]: axum handler for `GET /metrics`. Returns
//!   the exporter's text exposition in Prometheus 0.0.4 format.
//! - [`track_http`]: tower-style axum middleware that records HTTP
//!   request count + latency keyed on the matched route. Wire it
//!   on each service's router so all four backends expose a
//!   consistent baseline of HTTP metrics.
//!
//! ## Histogram buckets
//!
//! Default bucket layouts are tuned for the service shape:
//! - `http_request_duration_seconds` — web-tier buckets (5ms→10s).
//! - `job_duration_seconds` — worker-tier buckets (50ms→5min).
//!
//! Domain metrics emitted by individual services are described in
//! their own modules; the bucket layout here only affects the
//! generic histograms.

use std::sync::Arc;
use std::time::Instant;

use axum::extract::{MatchedPath, Request};
use axum::http::header;
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use metrics_exporter_prometheus::{Matcher, PrometheusBuilder, PrometheusHandle};
use once_cell::sync::OnceCell;

static HANDLE: OnceCell<Arc<PrometheusHandle>> = OnceCell::new();

/// Generic web-tier latency buckets in seconds. Matches the
/// recommended set from `prometheus/client_golang`.
const HTTP_BUCKETS: &[f64] = &[
    0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1.0, 2.5, 5.0, 10.0,
];

/// Worker job-duration buckets. Most jobs (thumbnail, export-small)
/// finish in seconds; conversion of a large archive can take a
/// minute or two — the upper bound is well clear of that.
const JOB_BUCKETS: &[f64] = &[
    0.05, 0.1, 0.25, 0.5, 1.0, 2.5, 5.0, 10.0, 30.0, 60.0, 120.0, 300.0,
];

/// Install the global Prometheus recorder. Safe to call multiple
/// times — only the first call has any effect.
///
/// Returns the handle for [`render_handler`] to call when a probe
/// fetches `/metrics`.
///
/// # Panics
///
/// Panics if a different recorder has already been installed (e.g.,
/// by another crate). In the figma services this never happens.
pub fn init() -> Arc<PrometheusHandle> {
    HANDLE
        .get_or_init(|| {
            let handle = PrometheusBuilder::new()
                .set_buckets_for_metric(
                    Matcher::Suffix("duration_seconds".to_string()),
                    HTTP_BUCKETS,
                )
                .expect("set HTTP buckets")
                .set_buckets_for_metric(Matcher::Prefix("job_duration".to_string()), JOB_BUCKETS)
                .expect("set job buckets")
                .install_recorder()
                .expect("install Prometheus recorder");
            Arc::new(handle)
        })
        .clone()
}

/// Axum handler bound to `GET /metrics`. Renders the current
/// snapshot in Prometheus exposition format. If [`init`] was never
/// called, returns a small explanatory body rather than panicking
/// — keeps `/metrics` scrapeable even during early-boot diagnostics.
///
/// `async` despite no `.await` because axum's `Handler` trait
/// requires it.
#[allow(clippy::unused_async)]
pub async fn render_handler() -> Response {
    let body = HANDLE.get().map_or_else(
        || "# figma-observability: metrics not initialized\n".to_string(),
        |h| h.render(),
    );
    (
        [(
            header::CONTENT_TYPE,
            "text/plain; version=0.0.4; charset=utf-8",
        )],
        body,
    )
        .into_response()
}

/// Per-request middleware: increments `http_requests_total` and
/// records `http_request_duration_seconds`, both labelled by
/// `method`, `path`, and `status`.
///
/// `path` is the *matched* route (e.g. `/documents/:id`) rather
/// than the raw URI — without that, every unique document UUID
/// would explode the label cardinality. Routes that don't match
/// any registered handler are bucketed under `unknown` so
/// cardinality stays bounded even for 404s.
pub async fn track_http(req: Request, next: Next) -> Response {
    let start = Instant::now();
    let method = req.method().as_str().to_owned();
    let path = req
        .extensions()
        .get::<MatchedPath>()
        .map_or_else(|| "unknown".to_string(), |p| p.as_str().to_owned());

    let response = next.run(req).await;
    let status = response.status().as_u16().to_string();
    let elapsed = start.elapsed().as_secs_f64();

    metrics::counter!(
        "http_requests_total",
        "method" => method.clone(),
        "path" => path.clone(),
        "status" => status.clone(),
    )
    .increment(1);
    metrics::histogram!(
        "http_request_duration_seconds",
        "method" => method,
        "path" => path,
        "status" => status,
    )
    .record(elapsed);

    response
}
