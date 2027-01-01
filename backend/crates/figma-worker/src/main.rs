//! Worker entry point. M7.1 wires up:
//!
//! - PG pool for the `job_executions` idempotency table.
//! - NATS JetStream connection + per-kind streams/consumers.
//! - A no-op handler per [`JobKind`] (real handlers arrive in M7.2).
//! - One polling task per registered kind.
//! - A small axum server on `FIGMA_WORKER_BIND` exposing the ops
//!   endpoints (`/healthz`, `/readyz`, `/metrics`).
//!
//! M11 added:
//! - Graceful shutdown — SIGTERM/SIGINT flips a shared flag so the
//!   per-kind polling loops drain in-flight work before exiting.
//! - `/readyz` — hybrid cached/strict probe over PG + NATS + S3.
//! - `/metrics` — Prometheus exposition with per-job counters +
//!   duration histogram.

use std::net::SocketAddr;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use anyhow::Context;
use axum::extract::{Query, State};
use axum::response::Response;
use axum::routing::get;
use axum::{middleware, Json, Router};
use figma_converter::Converter;
use figma_crdt::S3PgDocStore;
use figma_observability::readiness::{spawn_probe_loop, ReadinessTracker, PROBE_INTERVAL};
use figma_observability::{metrics as obs_metrics, readiness, shutdown};
use figma_protocol::rest::HealthResponse;
use figma_storage::jobs::{ExecutionStore, NatsJobQueue};
use figma_storage::{
    pg, redis as fig_redis, s3, PgConfig, PgPool, RedisConfig, RedisPool, S3Config,
};
use figma_worker::{register_all_with_thumbnail, AutoThumbnail, HandlerRegistry, Worker};
use serde::Deserialize;
use tower_http::trace::TraceLayer;

const SERVICE: &str = "figma-worker";
const DEFAULT_BIND: &str = "0.0.0.0:8082";

/// State the ops router needs. The worker doesn't need a full
/// `AppState` (handlers are wired via the trait), so this is a
/// dedicated, tiny state surface for readiness only.
#[derive(Clone)]
struct WorkerOps {
    pg: PgPool,
    redis: RedisPool,
    nats: async_nats::Client,
    readiness: Arc<ReadinessTracker>,
}

#[derive(Debug, Deserialize, Default)]
struct ReadyzParams {
    strict: Option<String>,
}

#[tokio::main]
#[allow(clippy::too_many_lines)]
async fn main() -> anyhow::Result<()> {
    figma_observability::init_tracing(SERVICE);
    let _metrics_handle = obs_metrics::init();

    let bind: SocketAddr = std::env::var("FIGMA_WORKER_BIND")
        .unwrap_or_else(|_| DEFAULT_BIND.to_owned())
        .parse()
        .context("FIGMA_WORKER_BIND must be a valid socket address")?;

    // ── Connections ──
    let pg_cfg = PgConfig::from_env().context("load PgConfig")?;
    let pg_pool = pg::connect(&pg_cfg).await?;
    let executions = ExecutionStore::new(pg_pool.clone());

    let redis_cfg = RedisConfig::from_env().context("load RedisConfig")?;
    let redis_pool = fig_redis::connect(&redis_cfg)?;

    let s3_cfg = S3Config::from_env().context("load S3Config")?;
    let s3_client = s3::connect(&s3_cfg);
    // Buckets the converter touches must exist. Idempotent.
    s3::ensure_bucket(&s3_client, &s3_cfg.bucket_docs).await?;
    s3::ensure_bucket(&s3_client, &s3_cfg.bucket_exports).await?;
    s3::ensure_bucket(&s3_client, &s3_cfg.bucket_imports).await?;
    let thumbnail_public_base = std::env::var("S3_PUBLIC_BASE")
        .ok()
        .or_else(|| s3_cfg.endpoint.clone())
        .unwrap_or_default();
    if !thumbnail_public_base.is_empty() {
        if let Err(error) =
            s3::allow_public_read_prefix(&s3_client, &s3_cfg.bucket_exports, "thumbnails").await
        {
            tracing::warn!(
                ?error,
                bucket = %s3_cfg.bucket_exports,
                "thumbnail public-read policy failed; persisted previews may be unavailable",
            );
        }
    }

    let nats_url = std::env::var("NATS_URL").unwrap_or_else(|_| "nats://127.0.0.1:4222".into());
    // Bare client beside the JobQueue for the readiness probe.
    let nats_client = figma_storage::nats::connect(&nats_url)
        .await
        .with_context(|| format!("connect NATS {nats_url} (readiness)"))?;
    let queue = NatsJobQueue::connect(&nats_url)
        .await
        .with_context(|| format!("connect NATS {nats_url} (jobs)"))?;
    queue
        .ensure_streams()
        .await
        .context("ensure JetStream streams")?;
    let queue: Arc<dyn figma_storage::jobs::JobQueue> = Arc::new(queue);

    // ── Converter ──
    let store = Arc::new(S3PgDocStore::new(
        pg_pool.clone(),
        s3_client.clone(),
        redis_pool.clone(),
        s3_cfg.bucket_docs.clone(),
    ));
    let converter = Arc::new(Converter::new(s3_client, s3_cfg, store, pg_pool.clone()));

    // ── Auto-thumbnail side-effect carrier ──
    // Wires the post-import enqueue + post-export thumbnail_url
    // stamp. Shares the same PG / Redis / NATS handles the rest of
    // the worker uses; the helper itself is best-effort (every
    // failure path logs and returns, never demotes the host job's
    // outcome).
    let auto_thumbnail = AutoThumbnail::new(pg_pool.clone(), redis_pool.clone(), queue.clone())
        .with_public_base(thumbnail_public_base);

    // ── Handlers ──
    let mut registry = HandlerRegistry::new();
    register_all_with_thumbnail(&mut registry, converter, Some(auto_thumbnail));

    let worker = Arc::new(Worker::new(queue, executions, registry));

    // ── Shutdown signal ──
    // Flipped by the SIGTERM/SIGINT listener below. Polled by every
    // per-kind loop between `run_once` calls so in-flight jobs
    // finish before the binary exits.
    let shutdown_flag = Arc::new(AtomicBool::new(false));
    let _worker_handles = worker.spawn_with_shutdown(shutdown_flag.clone());

    // ── Readiness probe ──
    let readiness = ReadinessTracker::new();
    let ops_state = WorkerOps {
        pg: pg_pool.clone(),
        redis: redis_pool.clone(),
        nats: nats_client,
        readiness: readiness.clone(),
    };
    let _probe = spawn_probe_loop(readiness.clone(), PROBE_INTERVAL, {
        let state = ops_state.clone();
        move || probe_dependencies(state.clone())
    });

    // ── Ops server ──
    let app = Router::new()
        .route("/healthz", get(healthz))
        .route("/readyz", get(readyz))
        .route("/metrics", get(obs_metrics::render_handler))
        .with_state(ops_state)
        .layer(middleware::from_fn(obs_metrics::track_http))
        .layer(TraceLayer::new_for_http());

    tracing::info!(%bind, "starting figma-worker");
    let listener = tokio::net::TcpListener::bind(bind)
        .await
        .with_context(|| format!("bind {bind}"))?;

    // ── Graceful shutdown ──
    // The drain task waits for SIGTERM/SIGINT, flips the worker
    // loop flag, then notifies axum. axum's
    // `with_graceful_shutdown` lets in-flight HTTP requests
    // (probes from kubelet) finish. The per-kind loops finish
    // their current job and exit; the next iteration sees the
    // flag and breaks. Worst-case shutdown latency = handler
    // duration (driven by job kind), not poll_wait.
    let axum_shutdown = Arc::new(tokio::sync::Notify::new());
    let drain_task = tokio::spawn({
        let flag = shutdown_flag.clone();
        let notify = axum_shutdown.clone();
        async move {
            shutdown::wait_for_terminate().await;
            tracing::info!("drain signal received; flagging worker loops");
            flag.store(true, Ordering::Release);
            notify.notify_one();
        }
    });

    axum::serve(listener, app)
        .with_graceful_shutdown({
            let notify = axum_shutdown.clone();
            async move { notify.notified().await }
        })
        .await
        .context("axum serve")?;
    let _ = drain_task.await;
    tracing::info!("shutdown complete");
    Ok(())
}

async fn healthz() -> Json<HealthResponse> {
    Json(HealthResponse {
        status: "ok",
        service: SERVICE,
    })
}

async fn readyz(State(state): State<WorkerOps>, Query(params): Query<ReadyzParams>) -> Response {
    let strict = matches!(params.strict.as_deref(), Some("1" | "true"));
    if strict {
        return readiness::strict_response(|| probe_dependencies(state.clone())).await;
    }
    readiness::cached_response(&state.readiness)
}

/// Dependency ping for the worker. Hits PG (idempotency table is
/// the worker's primary metadata store), Redis (rate limit /
/// presence shared with the realtime pod), and NATS (job
/// delivery). S3 is checked lazily — `ensure_bucket` at startup
/// already failed loudly if it was unreachable; a transient S3
/// outage during runtime is recoverable by retrying jobs, so it
/// doesn't need to flip `/readyz`.
async fn probe_dependencies(state: WorkerOps) -> Result<(), String> {
    state
        .pg
        .acquire()
        .await
        .map_err(|e| format!("postgres: {e}"))?;
    let mut conn = state
        .redis
        .get()
        .await
        .map_err(|e| format!("redis pool: {e}"))?;
    let _: String = redis::cmd("PING")
        .query_async(&mut *conn)
        .await
        .map_err(|e| format!("redis PING: {e}"))?;
    if !matches!(
        state.nats.connection_state(),
        async_nats::connection::State::Connected
    ) {
        return Err(format!("nats: {:?}", state.nats.connection_state()));
    }
    Ok(())
}
