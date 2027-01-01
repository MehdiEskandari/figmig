use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use anyhow::Context;
use figma_auth::JwtVerifier;
use figma_crdt::S3PgDocStore;
use figma_observability::readiness::{spawn_probe_loop, ReadinessTracker, PROBE_INTERVAL};
use figma_observability::{metrics as obs_metrics, shutdown};
use figma_realtime::digest::spawn_email_digest;
use figma_realtime::ops::probe_dependencies;
use figma_realtime::recent_event_ids::RecentEventIds;
use figma_realtime::rooms::{RoomLimits, Rooms, WorkerCadence};
use figma_realtime::snapshot_pruner::{
    spawn_audit_log_pruner, spawn_notifications_pruner, spawn_snapshot_pruner, spawn_trash_purger,
};
use figma_realtime::text_extract_backfill::spawn_text_extract_backfill;
use figma_realtime::webhook_firer::spawn_webhook_firer;
use figma_realtime::{build_router, metrics as rt_metrics, AppConfig, AppState};
use figma_storage::routing::{
    deregister_node, heartbeat_node, publish_draining, HEARTBEAT_INTERVAL_SECS,
};
use figma_storage::{pg, redis, s3, PgConfig, RedisConfig, S3Config};

const SERVICE: &str = "figma-realtime";

/// Upper bound on how long the drain loop waits for in-flight
/// MIGRATE frames to flush + long-lived sessions to teardown
/// before closing the TCP listener. Configurable so operators can
/// raise it for heavy long-session pods or lower it on burstier
/// fleets. Default of 10s ≈ 2× the previous 2s sleep, which the
/// M7+ scaffolding showed was tight for a busy pod.
const DEFAULT_DRAIN_GRACE_SECS: u64 = 10;

#[tokio::main]
#[allow(clippy::too_many_lines)]
async fn main() -> anyhow::Result<()> {
    figma_observability::init_tracing(SERVICE);
    let _metrics_handle = obs_metrics::init();

    let cfg = AppConfig::from_env().context("load AppConfig")?;
    let pg_cfg = PgConfig::from_env().context("load PgConfig")?;
    let redis_cfg = RedisConfig::from_env().context("load RedisConfig")?;
    let s3_cfg = S3Config::from_env().context("load S3Config")?;

    let pg_pool = pg::connect(&pg_cfg).await?;
    let redis_pool = redis::connect(&redis_cfg)?;
    let s3_client = s3::connect(&s3_cfg);
    s3::ensure_bucket(&s3_client, &s3_cfg.bucket_docs).await?;

    // Hold a clone of the pool for the background snapshot pruner.
    // `S3PgDocStore::new` consumes the pool, so we clone before moving
    // it in. `sqlx::PgPool` is a cheap Arc-handle internally.
    let pruner_pool = pg_pool.clone();
    // Two extra clones for the audit-log + notifications pruners that
    // run alongside the snapshot pruner.
    let audit_pruner_pool = pg_pool.clone();
    let notifications_pruner_pool = pg_pool.clone();
    // One more clone for the trash purger.
    let trash_purger_pool = pg_pool.clone();
    // And one more for the email digest task.
    let email_digest_pool = pg_pool.clone();
    // And one more for the webhook firer (NATS → outbound POST fan-out).
    let webhook_firer_pool = pg_pool.clone();
    // And one more for the text-content backfill task
    // (task 366; populates `documents.text_content` from manifest JSON
    // so the content-FTS index from migration 0042 actually has data
    // to match against).
    let text_backfill_pool = pg_pool.clone();

    let store = Arc::new(S3PgDocStore::new(
        pg_pool,
        s3_client,
        redis_pool.clone(),
        s3_cfg.bucket_docs.clone(),
    ));

    // Snapshot pruner — periodically trims `document_snapshots` so the
    // table can't grow without bound. Defaults: sweep every hour, keep
    // 20 most recent per (document_id, page_id) plus the earliest row.
    let snapshot_prune_interval: u64 = std::env::var("SNAPSHOT_PRUNE_INTERVAL_SECS")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(3_600);
    let snapshot_prune_keep: i64 = std::env::var("SNAPSHOT_PRUNE_KEEP_PER_PAGE")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(20);
    tracing::info!(
        interval = snapshot_prune_interval,
        keep = snapshot_prune_keep,
        "snapshot pruner started"
    );
    let _snapshot_pruner_handle =
        spawn_snapshot_pruner(pruner_pool, snapshot_prune_interval, snapshot_prune_keep);

    // Audit-log pruner — trims `workspace_audit_log` rows older than
    // `AUDIT_LOG_RETENTION_DAYS` (default 180) on a daily cadence
    // (`AUDIT_LOG_PRUNE_INTERVAL_SECS`, default 86_400 = 24h).
    let audit_log_interval: u64 = std::env::var("AUDIT_LOG_PRUNE_INTERVAL_SECS")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(86_400);
    let audit_log_retention: i64 = std::env::var("AUDIT_LOG_RETENTION_DAYS")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(180);
    tracing::info!(
        interval = audit_log_interval,
        retention = audit_log_retention,
        "audit log pruner started"
    );
    let _audit_log_pruner_handle =
        spawn_audit_log_pruner(audit_pruner_pool, audit_log_interval, audit_log_retention);

    // Notifications pruner — trims `notifications` rows that have
    // been read (`read_at IS NOT NULL`) for more than
    // `NOTIFICATIONS_READ_RETENTION_DAYS` (default 90) on a daily
    // cadence (`NOTIFICATIONS_PRUNE_INTERVAL_SECS`, default 86_400).
    let notifications_interval: u64 = std::env::var("NOTIFICATIONS_PRUNE_INTERVAL_SECS")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(86_400);
    let notifications_retention: i64 = std::env::var("NOTIFICATIONS_READ_RETENTION_DAYS")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(90);
    tracing::info!(
        interval = notifications_interval,
        retention = notifications_retention,
        "notifications pruner started"
    );
    let _notifications_pruner_handle = spawn_notifications_pruner(
        notifications_pruner_pool,
        notifications_interval,
        notifications_retention,
    );

    // Trash purger — permanently deletes documents that have been
    // soft-deleted (`deleted_at IS NOT NULL`) for more than
    // `TRASH_RETENTION_DAYS` (default 30) on a daily cadence
    // (`TRASH_PURGE_INTERVAL_SECS`, default 86_400 = 24h). FK
    // cascades on `documents` clean up `document_snapshots`,
    // `document_acl`, `comments`, etc.
    let trash_purge_interval: u64 = std::env::var("TRASH_PURGE_INTERVAL_SECS")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(86_400);
    let trash_retention: i64 = std::env::var("TRASH_RETENTION_DAYS")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(30);
    tracing::info!(
        interval = trash_purge_interval,
        retention = trash_retention,
        "trash purger started"
    );
    let _trash_purger_handle =
        spawn_trash_purger(trash_purger_pool, trash_purge_interval, trash_retention);

    // Email digest — once per day (default), sweeps users with unread
    // notifications who haven't been emailed in the last ~24h and dispatches
    // through the same log/SMTP/SendGrid provider seam as the API.
    let email_digest_interval: u64 = std::env::var("EMAIL_DIGEST_INTERVAL_SECS")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(86_400);
    tracing::info!(
        interval = email_digest_interval,
        "email digest task started"
    );
    let _email_digest_handle =
        spawn_email_digest(email_digest_pool, redis_pool.clone(), email_digest_interval);

    // Text-content backfill — every `TEXT_BACKFILL_INTERVAL_SECS`
    // (default 300 = 5 min), pulls up to 50 documents with
    // `text_content IS NULL AND deleted_at IS NULL AND manifest_url IS
    // NOT NULL`, fetches each manifest, runs
    // `figma_converter::extract_text_from_manifest`, and UPDATEs the
    // row. Throttled to 10 docs/minute; closes the content-search
    // loop opened by task 344.
    let text_backfill_interval: u64 = std::env::var("TEXT_BACKFILL_INTERVAL_SECS")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(300);
    tracing::info!(
        interval = text_backfill_interval,
        "text-content backfill task started"
    );
    let _text_backfill_handle =
        spawn_text_extract_backfill(text_backfill_pool, text_backfill_interval);

    let jwt_verifier = JwtVerifier::from_pem(
        &cfg.jwt_public_pem,
        cfg.jwt_issuer.clone(),
        cfg.jwt_audience_realtime.clone(),
    )
    .context("build JWT verifier")?;

    // Separate verifier scoped to the API audience. The doc WS keeps
    // the realtime audience above; this one only authorizes the
    // per-user notifications WS (`/ws/user-events`). A bad PEM here
    // would have already taken down the realtime verifier, so we
    // unwrap straight into the same key.
    let api_jwt_verifier = JwtVerifier::from_pem(
        &cfg.jwt_public_pem,
        cfg.jwt_issuer.clone(),
        cfg.jwt_audience_api.clone(),
    )
    .context("build API JWT verifier")?;

    let node_urls = Arc::new(cfg.node_urls.clone());
    let rooms = Arc::new(Rooms::with_cadence(
        RoomLimits::from_env(),
        WorkerCadence::from_env(),
    ));
    let _worker_handles = rooms
        .clone()
        .spawn_workers(redis_pool.clone(), node_urls.clone());

    // Heartbeat task: refresh the `realtime_nodes:{pool}` ZSET entry and
    // the paired `node:{node_id}` liveness key every
    // `HEARTBEAT_INTERVAL_SECS`. An initial heartbeat is issued
    // synchronously so the registry includes us before we accept any
    // connections.
    heartbeat_node(&redis_pool, &cfg.node_id, &cfg.pool)
        .await
        .context("initial heartbeat")?;
    let _heartbeat_handle = {
        let redis = redis_pool.clone();
        let node_id = cfg.node_id.clone();
        let pool = cfg.pool.clone();
        tokio::spawn(async move {
            let interval = Duration::from_secs(u64::try_from(HEARTBEAT_INTERVAL_SECS).unwrap_or(5));
            let mut ticker = tokio::time::interval(interval);
            ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
            // We already heartbeated once synchronously — skip the
            // immediate fire so we don't churn the same write twice.
            ticker.tick().await;
            loop {
                ticker.tick().await;
                if let Err(e) = heartbeat_node(&redis, &node_id, &pool).await {
                    tracing::warn!(error = %e, "node heartbeat failed");
                }
            }
        })
    };

    // NATS client for graceful-drain announcements, webhook delivery, and the
    // durable collaboration-event bridges. Connect failures are logged and
    // skipped so core document sync can still start; drain still proceeds
    // without its announcement because deregister_node is the operational
    // gatekeeper, while current-state cursors heal missed collaboration pings.
    let nats_url = std::env::var("NATS_URL").unwrap_or_else(|_| "nats://127.0.0.1:4222".into());
    let nats_options = figma_storage::nats::connect_options_from_env()
        .context("load NATS authentication configuration")?;
    let nats_client = match nats_options
        .name(format!("figma-realtime-{}", cfg.node_id))
        .retry_on_initial_connect()
        .max_reconnects(None)
        .connect(&nats_url)
        .await
    {
        Ok(c) => Some(c),
        Err(e) => {
            tracing::warn!(
                error = %e,
                url = %nats_url,
                "nats unreachable; drain announcements will be skipped",
            );
            None
        }
    };

    let draining = Arc::new(AtomicBool::new(false));
    let readiness = ReadinessTracker::new();

    let state = AppState {
        jwt_verifier,
        api_jwt_verifier: Some(api_jwt_verifier),
        store,
        rooms: rooms.clone(),
        redis: redis_pool.clone(),
        node_id: cfg.node_id.clone().into(),
        pool: cfg.pool.clone().into(),
        node_urls,
        rate_limits: cfg.rate_limits,
        draining: draining.clone(),
        nats: nats_client.clone(),
        readiness: readiness.clone(),
    };

    // Background readiness probe — same shape as figma-api. Hits
    // Redis (`PING`) and NATS (connection state) every 5s and
    // updates `last_dep_ok_at` so `/readyz` answers in O(1).
    let _probe = spawn_probe_loop(readiness.clone(), PROBE_INTERVAL, {
        let state = state.clone();
        move || probe_dependencies(state.clone())
    });

    // Webhook firer — subscribes to `events.audit.>` and fans every
    // audit event out to matching enabled rows in
    // `workspace_webhooks` via HMAC-signed HTTP POST. Auto-disables
    // rows that fail too many times in a row so a broken receiver
    // doesn't take down the firing loop. Lives in the realtime crate
    // (not figma-api) so the firing latency never blocks an admin
    // request.
    if let Some(nats) = nats_client.clone() {
        tracing::info!("webhook firer task started");
        let _webhook_firer_handle = spawn_webhook_firer(webhook_firer_pool, nats);
    } else {
        tracing::warn!("webhook firer skipped: nats client unavailable");
    }

    // One bounded idempotency window is shared by all three durable bridge
    // consumers. JetStream handles offline replay; the local window makes
    // broker redelivery and publish/SQL races side-effect idempotent.
    let recent_event_ids = Arc::new(RecentEventIds::default());
    let _collaboration_bridge_handles = if let Some(nats) = nats_client.clone() {
        figma_realtime::collaboration_bridge::spawn_collaboration_event_bridges(
            nats,
            cfg.node_id.clone(),
            rooms.clone(),
            recent_event_ids,
        )
        .await
    } else {
        tracing::warn!("collaboration event bridges skipped: nats client unavailable");
        Vec::new()
    };

    let app = build_router(state);

    tracing::info!(
        bind = %cfg.bind,
        node = %cfg.node_id,
        pool = %cfg.pool,
        peers = cfg.node_urls.len(),
        "starting figma-realtime"
    );
    let listener = tokio::net::TcpListener::bind(cfg.bind)
        .await
        .with_context(|| format!("bind {}", cfg.bind))?;

    let drain_grace = Duration::from_secs(
        std::env::var("REALTIME_DRAIN_GRACE_SEC")
            .ok()
            .and_then(|v| v.parse().ok())
            .unwrap_or(DEFAULT_DRAIN_GRACE_SECS),
    );

    // Graceful shutdown wiring (extended over M7+).
    //
    // Sequence on SIGTERM/SIGINT:
    //   1. Set `state.draining = true` — `OPEN_DOC` now short-
    //      circuits to MIGRATE so no new claims accumulate.
    //   2. `deregister_node` — the API stops routing new sessions
    //      to us via rendezvous.
    //   3. `publish_draining` — best-effort, one-second-bounded NATS
    //      announcement so anyone subscribed (other pods, ops
    //      dashboards) sees the state change immediately without an
    //      unavailable broker blocking lease release or migration.
    //   4. `rooms.drain` — MIGRATE every active client and release
    //      every doc-owner lease.
    //   5. Bounded wait loop — every 100ms, check whether the
    //      doc-owner lease set has emptied. Exits early if the
    //      pod fully drained; bails at `drain_grace` otherwise.
    //      Replaces the M7+ unconditional 2s sleep so a quiet pod
    //      shuts down fast and a busy pod gets up to 10s
    //      (configurable) for in-flight MIGRATE frames to land.
    //   6. Notify axum to stop accepting; in-flight HTTP requests
    //      drain naturally via `with_graceful_shutdown`.
    let shutdown_notify = Arc::new(tokio::sync::Notify::new());

    let drain_task = tokio::spawn({
        let rooms = rooms.clone();
        let redis = redis_pool.clone();
        let node_id = cfg.node_id.clone();
        let pool = cfg.pool.clone();
        let nats = nats_client.clone();
        let shutdown = shutdown_notify.clone();
        let draining = draining.clone();
        async move {
            shutdown::wait_for_terminate().await;
            tracing::info!(node = %node_id, "drain signal received");
            let drain_started = Instant::now();
            // 1. Block new OPEN_DOC claims on already-open connections.
            draining.store(true, Ordering::Release);
            // 2. Remove us from the alive-nodes registry so the API
            //    stops routing new /session calls to us.
            if let Err(e) = deregister_node(&redis, &node_id, &pool).await {
                tracing::warn!(error = %e, "deregister_node failed during drain");
            }
            // 3. Best-effort: announce to anyone subscribed.
            if let Some(nats) = nats.as_ref() {
                if let Err(e) = publish_draining(nats, &node_id, &pool).await {
                    tracing::warn!(error = %e, "publish_draining failed");
                }
            }
            // 4. MIGRATE all connected clients + release leases.
            let summary = rooms.drain(&redis).await;
            tracing::info!(
                migrated_clients = summary.migrated_clients,
                released_leases = summary.released_leases,
                "rooms drained"
            );
            // 5. Bounded wait for in-flight MIGRATE frames to flush
            //    + long-lived sessions to teardown. Exit early when
            //    the lease set empties — the queue draining
            //    happens within tokio's mpsc which we can't poll
            //    directly, but ownership is a tight proxy: once
            //    every lease is released and every connection has
            //    seen its MIGRATE on the way out, the lease map
            //    has no remaining entries to be re-asserted.
            let deadline = drain_started + drain_grace;
            loop {
                if rooms.owned_doc_records().await.is_empty() {
                    tracing::info!(
                        elapsed_ms = drain_started.elapsed().as_millis(),
                        "drain fully settled before deadline"
                    );
                    break;
                }
                if Instant::now() >= deadline {
                    let still_owned = rooms.owned_doc_records().await.len();
                    tracing::warn!(
                        grace_secs = drain_grace.as_secs(),
                        still_owned,
                        "drain grace expired; closing socket regardless"
                    );
                    break;
                }
                tokio::time::sleep(Duration::from_millis(100)).await;
            }
            rt_metrics::observe_drain(drain_started.elapsed().as_secs_f64());
            shutdown.notify_one();
        }
    });

    axum::serve(listener, app)
        .with_graceful_shutdown({
            let shutdown = shutdown_notify.clone();
            async move { shutdown.notified().await }
        })
        .await
        .context("axum serve")?;
    let _ = drain_task.await;
    Ok(())
}
