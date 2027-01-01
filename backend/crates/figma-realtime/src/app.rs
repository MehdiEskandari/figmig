//! Router assembly.

use axum::routing::{any, get};
use axum::{middleware, Router};
use figma_observability::metrics as obs_metrics;
use tower_http::trace::TraceLayer;

use crate::ops;
use crate::state::AppState;
use crate::user_events::ws_user_events;
use crate::ws::ws_upgrade;

pub fn build_router(state: AppState) -> Router {
    Router::new()
        // Ops endpoints — `/healthz` (liveness), `/readyz`
        // (hybrid cached/strict readiness), `/metrics` (Prometheus).
        .route("/healthz", get(ops::healthz))
        .route("/readyz", get(ops::readyz))
        .route("/metrics", get(obs_metrics::render_handler))
        .route("/ws", any(ws_upgrade))
        // Per-user notification push. Browsers cannot set headers on
        // `new WebSocket(...)`; the client first exchanges its API bearer for
        // a 30-second, single-use ticket and sends only that opaque capability
        // as `?ticket=...`. The handler subscribes to
        // `events.user.{user_id}` and forwards each NATS payload
        // straight to the WS as a text frame.
        .route("/ws/user-events", any(ws_user_events))
        .with_state(state)
        // Generic HTTP request count + latency. Doesn't observe the
        // WebSocket upgrade response in any useful way past the
        // 101 status code, but the ops endpoints benefit.
        .layer(middleware::from_fn(obs_metrics::track_http))
        .layer(TraceLayer::new_for_http())
}
