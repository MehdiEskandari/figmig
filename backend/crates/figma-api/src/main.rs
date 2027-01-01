use std::sync::Arc;

use anyhow::Context;
use figma_api::comment_email::{self, CommentEmailConfig};
use figma_api::ops::probe_dependencies;
use figma_api::realtime_event_outbox::{self, RealtimeEventOutboxConfig};
use figma_api::{build_router, AppConfig, AppState};
use figma_auth::{Argon2idHasher, JwtIssuer, JwtVerifier, RedisSessionStore};
use figma_observability::readiness::{spawn_probe_loop, ReadinessTracker, PROBE_INTERVAL};
use figma_observability::{metrics as obs_metrics, shutdown};
use figma_storage::collaboration_events::CollaborationEventBus;
use figma_storage::jobs::{JobQueue, NatsJobQueue};
use figma_storage::s3;
use figma_storage::{pg, redis, PgConfig, RedisConfig, S3Config};

const SERVICE: &str = "figma-api";

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    figma_observability::init_tracing(SERVICE);
    let _metrics_handle = obs_metrics::init();

    let cfg = AppConfig::from_env().context("load AppConfig")?;
    let pg_cfg = PgConfig::from_env().context("load PgConfig")?;
    let redis_cfg = RedisConfig::from_env().context("load RedisConfig")?;

    let pg_pool = pg::connect(&pg_cfg).await?;
    let redis_pool = redis::connect(&redis_cfg)?;

    let jwt_issuer = JwtIssuer::from_pem(
        &cfg.jwt_private_pem,
        cfg.jwt_issuer.clone(),
        cfg.jwt_audience_api.clone(),
        cfg.jwt_access_ttl,
    )
    .context("build JWT issuer")?;
    let jwt_verifier = JwtVerifier::from_pem(
        &cfg.jwt_public_pem,
        cfg.jwt_issuer.clone(),
        cfg.jwt_audience_api.clone(),
    )
    .context("build JWT verifier")?;

    let sessions = RedisSessionStore::new(redis_pool.clone(), cfg.refresh_ttl_secs);

    // Connect to NATS and ensure the per-kind JobKind streams + pull
    // consumers exist. Sharing the same broker as the worker means
    // an API enqueue is immediately visible to a polling worker.
    let nats_url = std::env::var("NATS_URL").unwrap_or_else(|_| "nats://127.0.0.1:4222".into());
    // Bare client kept beside the JobQueue so the readiness probe
    // can check broker state without going through JetStream. Two
    // sockets to the same NATS server is cheap (async_nats
    // multiplexes) and avoids exposing the JS context's internals.
    let nats_client = figma_storage::nats::connect(&nats_url)
        .await
        .with_context(|| format!("connect NATS {nats_url} (readiness)"))?;
    let job_queue = NatsJobQueue::connect(&nats_url)
        .await
        .with_context(|| format!("connect NATS {nats_url} (jobs)"))?;
    job_queue
        .ensure_streams()
        .await
        .context("ensure JetStream streams")?;
    CollaborationEventBus::new(nats_client.clone())
        .ensure_stream()
        .await
        .context("ensure durable collaboration event stream")?;
    let job_queue: Arc<dyn JobQueue> = Arc::new(job_queue);

    let readiness = ReadinessTracker::new();

    // M14.2: S3 client for avatar uploads. Best-effort — if MinIO
    // isn't configured the binary still serves everything else.
    let (s3_client, s3_bucket, s3_public) = match S3Config::from_env() {
        Ok(s3_cfg) => {
            let client = s3::connect(&s3_cfg);
            let bucket = s3_cfg.bucket_docs.clone();
            let public = std::env::var("S3_PUBLIC_BASE")
                .or_else(|_| std::env::var("S3_ENDPOINT"))
                .unwrap_or_else(|_| "http://127.0.0.1:9000".into());
            if let Err(err) = s3::ensure_bucket(&client, &bucket).await {
                tracing::warn!(?err, %bucket, "ensure_bucket failed; avatar upload will 503");
            }
            // M14.2: avatars are loaded by browsers without bearer
            // auth, so the `avatars/` prefix needs a public-read
            // policy. Idempotent on every boot.
            if let Err(err) = s3::allow_public_read_prefix(&client, &bucket, "avatars").await {
                tracing::warn!(?err, %bucket, "bucket policy for avatars/ failed; avatar URLs will 403");
            }
            (Some(client), bucket, public)
        }
        Err(err) => {
            tracing::warn!(?err, "S3 not configured; avatar upload disabled");
            (None, "figma-docs".to_string(), String::new())
        }
    };

    let state = AppState {
        pg: pg_pool.clone(),
        redis: redis_pool.clone(),
        jwt_issuer,
        jwt_verifier,
        hasher: Argon2idHasher::default(),
        sessions,
        realtime_audience: cfg.jwt_audience_realtime.clone(),
        realtime_ttl: cfg.jwt_realtime_ttl,
        realtime_ws_url: cfg.realtime_ws_url.clone(),
        realtime_node_id: cfg.realtime_node_id.clone(),
        realtime_pool: cfg.realtime_pool.clone(),
        realtime_node_urls: Arc::new(cfg.realtime_node_urls.clone()),
        job_queue,
        nats: Some(nats_client.clone()),
        readiness: readiness.clone(),
        s3: s3_client,
        s3_avatars_bucket: s3_bucket,
        s3_public_base: s3_public,
    };

    // Background readiness probe: every PROBE_INTERVAL (5s by
    // default) round-trip PG + Redis + NATS and update the tracker.
    // `/readyz` reads the tracker; `/readyz?strict=1` calls the
    // same probe inline.
    let _probe = spawn_probe_loop(readiness.clone(), PROBE_INTERVAL, {
        let state = state.clone();
        move || probe_dependencies(state.clone())
    });

    // Comment notifications are grouped into durable 30-minute batches.
    // Every API node may run this loop: row leases + SKIP LOCKED ensure one
    // node owns a batch at a time, while stale leases recover after crashes.
    let comment_email_config =
        CommentEmailConfig::from_env().context("load comment email dispatcher config")?;
    let comment_email_task = comment_email::spawn_dispatcher(pg_pool.clone(), comment_email_config);

    // Authorization and document revision events are first committed to a
    // PostgreSQL outbox. Every API node may dispatch: leased SKIP LOCKED rows
    // prevent duplicate ownership and recover automatically after crashes.
    let realtime_outbox_config = RealtimeEventOutboxConfig::from_env()
        .context("load realtime event outbox dispatcher config")?;
    let realtime_outbox_task = realtime_event_outbox::spawn_dispatcher(
        pg_pool.clone(),
        redis_pool.clone(),
        nats_client,
        realtime_outbox_config,
    );

    let app = build_router(state);

    tracing::info!(bind = %cfg.bind, "starting figma-api");
    let listener = tokio::net::TcpListener::bind(cfg.bind)
        .await
        .with_context(|| format!("bind {}", cfg.bind))?;

    // Graceful shutdown: axum stops accepting new connections on
    // SIGTERM/SIGINT, then waits for in-flight requests to drain
    // before returning. The PG pool is dropped naturally when the
    // task exits, which closes idle connections promptly.
    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown::wait_for_terminate())
        .await
        .context("axum serve")?;

    comment_email_task.abort();
    let _ = comment_email_task.await;
    realtime_outbox_task.abort();
    let _ = realtime_outbox_task.await;

    // Close the PG pool explicitly — `Drop` would close it
    // eventually, but `close()` waits for outstanding queries to
    // settle so the kubelet log shows a clean exit.
    tracing::info!("shutting down: closing PG pool");
    pg_pool.close().await;
    tracing::info!("shutdown complete");
    Ok(())
}
