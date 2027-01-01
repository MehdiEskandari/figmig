//! Operational endpoints for figma-realtime.
//!
//! Mirrors the figma-api `ops` shape: `/healthz` (liveness) +
//! `/readyz` (cached/strict readiness) + `/metrics` (Prometheus
//! exposition). The probe surface differs — the realtime pod
//! pings PG, Redis, NATS, and object storage, since all four back
//! durable updates, cold loads, leases, and drain broadcasts.

use axum::extract::{Query, State};
use axum::response::Response;
use axum::Json;
use figma_observability::readiness;
use figma_protocol::rest::HealthResponse;
use serde::Deserialize;

use crate::state::AppState;

const SERVICE: &str = "figma-realtime";

#[derive(Debug, Deserialize, Default)]
pub struct ReadyzParams {
    pub strict: Option<String>,
}

pub async fn healthz() -> Json<HealthResponse> {
    Json(HealthResponse {
        status: "ok",
        service: SERVICE,
    })
}

pub async fn readyz(State(state): State<AppState>, Query(params): Query<ReadyzParams>) -> Response {
    let strict = matches!(params.strict.as_deref(), Some("1" | "true"));
    if strict {
        return readiness::strict_response(|| probe_dependencies(state.clone())).await;
    }
    readiness::cached_response(&state.readiness)
}

/// Dependency ping for the realtime pod.
///
/// - **PG**: store-owned `SELECT 1` verifies durable update writes.
/// - **Redis**: `PING` round-trip via the pool. Realtime keys
///   (`doc_owner:*`, `realtime_nodes:*`) all live behind this
///   pool, so a Redis hiccup means the pod can't claim leases.
/// - **NATS**: connection-state check on the bare client used for
///   the drain announcement. Some realtime deployments don't have
///   NATS (state.nats is `None`); in that case the probe skips it.
/// - **S3**: `HeadBucket` verifies snapshots can be cold-loaded and
///   rooms can be compacted before the pod stays in the ready set.
pub async fn probe_dependencies(state: AppState) -> Result<(), String> {
    state
        .store
        .probe_postgres()
        .await
        .map_err(|error| format!("postgres: {error}"))?;

    let mut conn = state
        .redis
        .get()
        .await
        .map_err(|e| format!("redis pool: {e}"))?;
    let _: String = redis::cmd("PING")
        .query_async(&mut *conn)
        .await
        .map_err(|e| format!("redis PING: {e}"))?;

    if let Some(nats) = state.nats.as_ref() {
        if !matches!(
            nats.connection_state(),
            async_nats::connection::State::Connected
        ) {
            return Err(format!("nats: {:?}", nats.connection_state()));
        }
    }

    state
        .store
        .probe_object_storage()
        .await
        .map_err(|error| format!("s3: {error}"))?;

    Ok(())
}
