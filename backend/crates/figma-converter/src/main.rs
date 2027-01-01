//! Stub binary for the converter service.
//!
//! The actual conversion logic is consumed by `figma-worker` (see
//! `figma-converter` library). This binary keeps the port-bound
//! presence so future direct API surfaces have a place to land and
//! so kubelet has something to probe.
//!
//! M11 wired:
//! - `/healthz` (liveness, always 200 once the listener is bound).
//! - `/readyz` (cached/strict — no live deps to probe at the
//!   moment, so it always reports ready; strict mode is a no-op
//!   placeholder that mirrors the API of the other services).
//! - `/metrics` (Prometheus exposition).
//! - SIGTERM/SIGINT graceful shutdown via
//!   `figma_observability::shutdown::wait_for_terminate`.

use std::net::SocketAddr;
use std::sync::Arc;

use anyhow::Context;
use axum::extract::{Query, State};
use axum::response::Response;
use axum::routing::get;
use axum::{middleware, Json, Router};
use figma_observability::readiness::{spawn_probe_loop, ReadinessTracker, PROBE_INTERVAL};
use figma_observability::{metrics as obs_metrics, readiness, shutdown};
use figma_protocol::rest::HealthResponse;
use serde::Deserialize;
use tower_http::trace::TraceLayer;

const SERVICE: &str = "figma-converter";
const DEFAULT_BIND: &str = "0.0.0.0:8083";

#[derive(Clone)]
struct ConverterOps {
    readiness: Arc<ReadinessTracker>,
}

#[derive(Debug, Deserialize, Default)]
struct ReadyzParams {
    strict: Option<String>,
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    figma_observability::init_tracing(SERVICE);
    let _metrics_handle = obs_metrics::init();

    let bind: SocketAddr = std::env::var("FIGMA_CONVERTER_BIND")
        .unwrap_or_else(|_| DEFAULT_BIND.to_owned())
        .parse()
        .context("FIGMA_CONVERTER_BIND must be a valid socket address")?;

    let readiness = ReadinessTracker::new();
    let ops_state = ConverterOps {
        readiness: readiness.clone(),
    };

    // Even though there are no live external deps to probe, we
    // still run the probe loop so `/readyz` flips to 200 right
    // after process start (mark_ok happens on the first
    // synchronous probe call). This keeps the kubelet probe
    // semantics identical across all four services.
    let _probe = spawn_probe_loop(readiness.clone(), PROBE_INTERVAL, || async {
        Ok::<(), std::convert::Infallible>(())
    });

    let app = Router::new()
        .route("/healthz", get(healthz))
        .route("/readyz", get(readyz))
        .route("/metrics", get(obs_metrics::render_handler))
        .with_state(ops_state)
        .layer(middleware::from_fn(obs_metrics::track_http))
        .layer(TraceLayer::new_for_http());

    tracing::info!(%bind, "starting figma-converter");
    let listener = tokio::net::TcpListener::bind(bind)
        .await
        .with_context(|| format!("bind {bind}"))?;

    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown::wait_for_terminate())
        .await
        .context("axum serve")?;
    tracing::info!("shutdown complete");
    Ok(())
}

async fn healthz() -> Json<HealthResponse> {
    Json(HealthResponse {
        status: "ok",
        service: SERVICE,
    })
}

async fn readyz(State(state): State<ConverterOps>, Query(params): Query<ReadyzParams>) -> Response {
    let strict = matches!(params.strict.as_deref(), Some("1" | "true"));
    if strict {
        // No live deps to probe; strict mode is identical to
        // cached for now. Kept here so adding a real dep later is
        // a one-line `match` change instead of a route signature
        // change.
        return readiness::strict_response(|| async { Ok::<(), std::convert::Infallible>(()) })
            .await;
    }
    readiness::cached_response(&state.readiness)
}
