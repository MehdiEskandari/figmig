//! Transactional, retrying delivery for realtime authorization and document
//! lifecycle events.
//!
//! Database triggers enqueue generic authorization invalidations in the same
//! transaction as every authoritative ACL source. Handlers enqueue precise
//! document events before their revision/lifecycle transaction commits. The
//! dispatcher is deliberately at-least-once: authorization epoch increments,
//! permission refreshes, and document revision fences are idempotent, while a
//! lost event could leave a stale collaboration session writable.

use std::future::Future;
use std::time::Duration;

use anyhow::{anyhow, Context};
use chrono::{DateTime, TimeDelta, Utc};
use figma_protocol::realtime::{DocAccessEventPayload, DocEventPayload};
use figma_storage::collaboration_events::CollaborationEventBus;
use figma_storage::{PgPool, RedisPool};
use serde_json::Value;
use sqlx::{Postgres, Row, Transaction};
use uuid::Uuid;

use crate::state::AppState;

const DEFAULT_POLL_INTERVAL_MILLIS: u64 = 250;
const DEFAULT_CLAIM_LEASE_SECS: u64 = 30;
const DEFAULT_RETRY_BASE_MILLIS: u64 = 250;
const DEFAULT_RETRY_MAX_SECS: u64 = 30;
const DEFAULT_DISPATCH_LIMIT: i64 = 100;
const DEFAULT_RETENTION_DAYS: i64 = 7;

#[derive(Debug, Clone)]
pub struct RealtimeEventOutboxConfig {
    pub enabled: bool,
    pub poll_interval: Duration,
    pub claim_lease: Duration,
    pub retry_base: Duration,
    pub retry_max: Duration,
    pub dispatch_limit: i64,
    pub retention_days: i64,
    /// Optional diagnostic/test scope. Production leaves this unset; it also
    /// provides a safe targeted replay tool without claiming unrelated rows.
    pub workspace_filter: Option<Uuid>,
}

impl Default for RealtimeEventOutboxConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            poll_interval: Duration::from_millis(DEFAULT_POLL_INTERVAL_MILLIS),
            claim_lease: Duration::from_secs(DEFAULT_CLAIM_LEASE_SECS),
            retry_base: Duration::from_millis(DEFAULT_RETRY_BASE_MILLIS),
            retry_max: Duration::from_secs(DEFAULT_RETRY_MAX_SECS),
            dispatch_limit: DEFAULT_DISPATCH_LIMIT,
            retention_days: DEFAULT_RETENTION_DAYS,
            workspace_filter: None,
        }
    }
}

impl RealtimeEventOutboxConfig {
    pub fn from_env() -> anyhow::Result<Self> {
        let defaults = Self::default();
        let config = Self {
            enabled: env_bool("REALTIME_EVENT_OUTBOX_ENABLED", defaults.enabled)?,
            poll_interval: Duration::from_millis(env_u64(
                "REALTIME_EVENT_OUTBOX_POLL_MILLIS",
                defaults.poll_interval.as_millis() as u64,
                10,
            )?),
            claim_lease: Duration::from_secs(env_u64(
                "REALTIME_EVENT_OUTBOX_CLAIM_LEASE_SECS",
                defaults.claim_lease.as_secs(),
                1,
            )?),
            retry_base: Duration::from_millis(env_u64(
                "REALTIME_EVENT_OUTBOX_RETRY_BASE_MILLIS",
                defaults.retry_base.as_millis() as u64,
                10,
            )?),
            retry_max: Duration::from_secs(env_u64(
                "REALTIME_EVENT_OUTBOX_RETRY_MAX_SECS",
                defaults.retry_max.as_secs(),
                1,
            )?),
            dispatch_limit: env_i64(
                "REALTIME_EVENT_OUTBOX_DISPATCH_LIMIT",
                defaults.dispatch_limit,
                1,
            )?,
            retention_days: env_i64(
                "REALTIME_EVENT_OUTBOX_RETENTION_DAYS",
                defaults.retention_days,
                1,
            )?,
            workspace_filter: std::env::var("REALTIME_EVENT_OUTBOX_WORKSPACE_FILTER")
                .ok()
                .filter(|raw| !raw.trim().is_empty())
                .map(|raw| {
                    raw.parse::<Uuid>()
                        .context("REALTIME_EVENT_OUTBOX_WORKSPACE_FILTER must be a UUID")
                })
                .transpose()?,
        };
        if config.retry_max < config.retry_base {
            return Err(anyhow!(
                "REALTIME_EVENT_OUTBOX_RETRY_MAX_SECS must be >= REALTIME_EVENT_OUTBOX_RETRY_BASE_MILLIS"
            ));
        }
        Ok(config)
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct RealtimeEventOutboxRunStats {
    pub events_claimed: usize,
    pub authz_epochs_bumped: usize,
    pub events_published: usize,
    pub events_retried: usize,
}

#[derive(Debug)]
struct ClaimedEvent {
    id: Uuid,
    claim_token: Uuid,
    subject: String,
    payload: Value,
    workspace_id: Option<Uuid>,
    target_user_id: Option<Uuid>,
    requires_authz_epoch: bool,
    authz_epoch_bumped_at: Option<DateTime<Utc>>,
    attempt_count: i32,
}

/// Insert one exact document lifecycle/revision event using the caller's open
/// transaction. A successful HTTP response can therefore never expose a
/// document state whose corresponding reload/fence event was not persisted.
pub async fn enqueue_document_event(
    tx: &mut Transaction<'_, Postgres>,
    payload: &DocEventPayload,
) -> Result<(), sqlx::Error> {
    let payload_json = serde_json::to_value(payload).map_err(|error| {
        sqlx::Error::Protocol(format!("encode document outbox payload: {error}"))
    })?;
    let dedupe_key = document_event_dedupe_key(payload);
    let inserted = sqlx::query(
        r#"
        INSERT INTO realtime_event_outbox (
            event_type, subject, payload, requires_authz_epoch, dedupe_key,
            created_at
        )
        VALUES ('document', $1, $2, false, $3, $4)
        ON CONFLICT (dedupe_key) DO NOTHING
        "#,
    )
    .bind(format!("events.documents.{}", payload.document_id))
    .bind(payload_json)
    .bind(dedupe_key)
    .bind(payload.at)
    .execute(&mut **tx)
    .await?;
    // Snapshot compaction advances `latest_snapshot_seq` during normal edits,
    // so it is not a safe browser reload cursor. Advance the dedicated
    // collaboration revision in the same transaction as every newly-persisted
    // event that replaces or invalidates the live Y.Doc baseline. The insert
    // result matters: an idempotent retry that hits `dedupe_key` must not
    // manufacture a second revision.
    if payload.reload_required && inserted.rows_affected() > 0 {
        sqlx::query(
            r#"
            UPDATE documents
            SET collaboration_revision = collaboration_revision + 1
            WHERE id = $1
            "#,
        )
        .bind(payload.document_id)
        .execute(&mut **tx)
        .await?;
    }
    Ok(())
}

fn document_event_dedupe_key(payload: &DocEventPayload) -> String {
    let identity = payload.operation_id.map_or_else(
        || {
            format!(
                "at:{}",
                payload
                    .at
                    .timestamp_nanos_opt()
                    .unwrap_or_else(|| payload.at.timestamp_micros() * 1_000)
            )
        },
        |operation_id| format!("op:{operation_id}"),
    );
    format!(
        "document:{}:{}:{}:{}",
        payload.kind,
        payload.document_id,
        identity,
        payload.revision.unwrap_or(-1)
    )
}

/// Record an authorization epoch increment performed by the request fast
/// path. One increment after all currently committed mutations for this
/// workspace/user invalidates every older token, so it can satisfy every
/// still-pending generic row visible to this statement. Rows committed later
/// remain NULL and receive their own bump from the dispatcher.
pub async fn acknowledge_authz_epoch_bump(
    pool: &PgPool,
    workspace_id: Uuid,
    target_user_id: Uuid,
) -> Result<u64, sqlx::Error> {
    let result = sqlx::query(
        r#"
        UPDATE realtime_event_outbox
        SET authz_epoch_bumped_at = COALESCE(authz_epoch_bumped_at, now())
        WHERE workspace_id = $1
          AND target_user_id = $2
          AND requires_authz_epoch
          AND published_at IS NULL
          AND authz_epoch_bumped_at IS NULL
        "#,
    )
    .bind(workspace_id)
    .bind(target_user_id)
    .execute(pool)
    .await?;
    Ok(result.rows_affected())
}

/// Low-latency companion to the durable insert. It claims the just-committed
/// row before publishing, so the background dispatcher cannot race the normal
/// request path. Broker or process failure merely releases/leaves the row for
/// the retry loop; the source mutation is already safely committed.
pub async fn publish_document_event_fast_path(state: &AppState, payload: &DocEventPayload) {
    let Some(nats) = state.nats.as_ref() else {
        return;
    };
    let dedupe_key = document_event_dedupe_key(payload);
    let claim_token = Uuid::new_v4();
    let claimed = match sqlx::query_scalar::<_, Uuid>(
        r#"
        UPDATE realtime_event_outbox
        SET claimed_at = now(),
            claim_token = $2,
            attempt_count = attempt_count + 1,
            last_error = NULL
        WHERE dedupe_key = $1
          AND published_at IS NULL
          AND claimed_at IS NULL
        RETURNING id
        "#,
    )
    .bind(&dedupe_key)
    .bind(claim_token)
    .fetch_optional(&state.pg)
    .await
    {
        Ok(claimed) => claimed,
        Err(error) => {
            tracing::warn!(%error, %dedupe_key, "claim document outbox fast path failed");
            return;
        }
    };
    let Some(outbox_id) = claimed else {
        return;
    };

    let publish_result = async {
        let bytes = serde_json::to_vec(payload).context("encode document outbox fast path")?;
        CollaborationEventBus::new(nats.clone())
            .publish(format!("events.documents.{}", payload.document_id), bytes)
            .await
            .context("persist document outbox fast path in JetStream")?;
        Ok::<(), anyhow::Error>(())
    }
    .await;

    match publish_result {
        Ok(()) => {
            if let Err(error) = sqlx::query(
                r#"
                UPDATE realtime_event_outbox
                SET published_at = now(), claimed_at = NULL, claim_token = NULL
                WHERE id = $1 AND claim_token = $2 AND published_at IS NULL
                "#,
            )
            .bind(outbox_id)
            .bind(claim_token)
            .execute(&state.pg)
            .await
            {
                // Publishing succeeded, so leaving the row claimed until its
                // lease expires intentionally prefers a duplicate over loss.
                tracing::warn!(%error, %outbox_id, "mark document fast path published failed");
            } else {
                figma_observability::audit::count_event(
                    "figma_realtime_outbox_fast_path_published_total",
                );
            }
        }
        Err(error) => {
            tracing::warn!(%error, %outbox_id, "document outbox fast path publish failed");
            let _ = sqlx::query(
                r#"
                UPDATE realtime_event_outbox
                SET available_at = now(), claimed_at = NULL, claim_token = NULL,
                    last_error = left($3, 2000)
                WHERE id = $1 AND claim_token = $2 AND published_at IS NULL
                "#,
            )
            .bind(outbox_id)
            .bind(claim_token)
            .bind(format!("{error:#}"))
            .execute(&state.pg)
            .await;
            figma_observability::audit::count_event("figma_realtime_outbox_fast_path_retry_total");
        }
    }
}

/// Claim and publish the precise document-access row written by the
/// `document_acl` trigger. Returning `true` means a pending durable row exists
/// and is either currently leased, published here, or left ready for retry.
/// `false` means no pending row was found (including the benign case where the
/// dispatcher already published it) or the lookup failed. Callers that know
/// their source mutation owns the transactional trigger must never turn a
/// `false` result into a second event with a different id.
pub async fn publish_document_access_event_fast_path(
    state: &AppState,
    payload: &DocAccessEventPayload,
) -> bool {
    let subject = format!("events.documents.{}", payload.document_id);
    let durable_exists = match sqlx::query_scalar::<_, bool>(
        r#"
        SELECT EXISTS (
            SELECT 1
            FROM realtime_event_outbox
            WHERE subject = $1
              AND target_user_id = $2
              AND payload->>'kind' = $3
              AND published_at IS NULL
        )
        "#,
    )
    .bind(&subject)
    .bind(payload.user_id)
    .bind(&payload.kind)
    .fetch_one(&state.pg)
    .await
    {
        Ok(exists) => exists,
        Err(error) => {
            tracing::warn!(
                %error,
                document_id = %payload.document_id,
                target_user_id = %payload.user_id,
                kind = %payload.kind,
                "lookup precise document-access outbox row failed",
            );
            return false;
        }
    };
    if !durable_exists {
        return false;
    }

    let Some(nats) = state.nats.as_ref() else {
        return true;
    };
    let claim_token = Uuid::new_v4();
    let claimed = match sqlx::query(
        r#"
        UPDATE realtime_event_outbox event
        SET claimed_at = now(),
            claim_token = $4,
            attempt_count = attempt_count + 1,
            last_error = NULL,
            payload = event.payload || jsonb_build_object(
                'actor_user_id', $5::uuid,
                'role', $6::text
            )
        WHERE event.id = (
            SELECT candidate.id
            FROM realtime_event_outbox candidate
            WHERE candidate.subject = $1
              AND candidate.target_user_id = $2
              AND candidate.payload->>'kind' = $3
              AND candidate.published_at IS NULL
              AND candidate.claimed_at IS NULL
            ORDER BY candidate.created_at DESC, candidate.id DESC
            LIMIT 1
            FOR UPDATE SKIP LOCKED
        )
        RETURNING event.id, event.payload
        "#,
    )
    .bind(&subject)
    .bind(payload.user_id)
    .bind(&payload.kind)
    .bind(claim_token)
    .bind(payload.actor_user_id)
    .bind(payload.role.as_deref())
    .fetch_optional(&state.pg)
    .await
    {
        Ok(claimed) => claimed,
        Err(error) => {
            tracing::warn!(
                %error,
                document_id = %payload.document_id,
                target_user_id = %payload.user_id,
                kind = %payload.kind,
                "claim precise document-access outbox fast path failed",
            );
            return true;
        }
    };
    let Some(row) = claimed else {
        // Another dispatcher already owns it, or it was published between the
        // existence check and this claim. Either state is durably handled.
        return true;
    };
    let outbox_id: Uuid = row.get("id");
    let stored_payload: Value = row.get("payload");

    let publish_result = async {
        let bytes = serde_json::to_vec(&stored_payload)
            .context("encode document-access outbox fast path")?;
        CollaborationEventBus::new(nats.clone())
            .publish(subject, bytes)
            .await
            .context("persist document-access outbox fast path in JetStream")?;
        Ok::<(), anyhow::Error>(())
    }
    .await;

    match publish_result {
        Ok(()) => {
            if let Err(error) = sqlx::query(
                r#"
                UPDATE realtime_event_outbox
                SET published_at = now(), claimed_at = NULL, claim_token = NULL
                WHERE id = $1 AND claim_token = $2 AND published_at IS NULL
                "#,
            )
            .bind(outbox_id)
            .bind(claim_token)
            .execute(&state.pg)
            .await
            {
                tracing::warn!(
                    %error,
                    %outbox_id,
                    "mark document-access fast path published failed",
                );
            } else {
                figma_observability::audit::count_event(
                    "figma_document_access_outbox_fast_path_published_total",
                );
            }
        }
        Err(error) => {
            tracing::warn!(%error, %outbox_id, "document-access outbox fast path publish failed");
            let _ = sqlx::query(
                r#"
                UPDATE realtime_event_outbox
                SET available_at = now(), claimed_at = NULL, claim_token = NULL,
                    last_error = left($3, 2000)
                WHERE id = $1 AND claim_token = $2 AND published_at IS NULL
                "#,
            )
            .bind(outbox_id)
            .bind(claim_token)
            .bind(format!("{error:#}"))
            .execute(&state.pg)
            .await;
            figma_observability::audit::count_event(
                "figma_document_access_outbox_fast_path_retry_total",
            );
        }
    }
    true
}

/// Start one dispatcher loop. Multiple API nodes may run it concurrently;
/// lease tokens and `FOR UPDATE SKIP LOCKED` ensure one owns a row at a time,
/// while expired claims recover automatically after a crash.
pub fn spawn_dispatcher(
    pool: PgPool,
    redis: RedisPool,
    nats: async_nats::Client,
    config: RealtimeEventOutboxConfig,
) -> tokio::task::JoinHandle<()> {
    tokio::spawn(async move {
        if !config.enabled {
            tracing::info!("realtime event outbox dispatcher disabled");
            return;
        }
        tracing::info!(
            poll_interval_ms = config.poll_interval.as_millis(),
            claim_lease_secs = config.claim_lease.as_secs(),
            "realtime event outbox dispatcher started",
        );
        let mut ticker = tokio::time::interval(config.poll_interval);
        ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        loop {
            ticker.tick().await;
            match process_once(&pool, &redis, &nats, &config).await {
                Ok(stats) if stats != RealtimeEventOutboxRunStats::default() => {
                    tracing::info!(?stats, "realtime event outbox pass complete");
                }
                Ok(_) => {}
                Err(error) => {
                    tracing::warn!(%error, "realtime event outbox pass failed");
                }
            }
        }
    })
}

pub async fn process_once(
    pool: &PgPool,
    redis: &RedisPool,
    nats: &async_nats::Client,
    config: &RealtimeEventOutboxConfig,
) -> anyhow::Result<RealtimeEventOutboxRunStats> {
    let redis = redis.clone();
    let events = CollaborationEventBus::new(nats.clone());
    process_once_with_handlers(
        pool,
        config,
        move |workspace_id, user_id| {
            let redis = redis.clone();
            async move {
                figma_storage::authz::bump_realtime_authz_epoch(&redis, workspace_id, user_id)
                    .await
                    .map(|_| ())
            }
        },
        move |subject, payload| {
            let events = events.clone();
            async move {
                events
                    .publish(subject, payload)
                    .await
                    .context("persist realtime outbox event in JetStream")?;
                Ok(())
            }
        },
    )
    .await
}

/// Test seam for deterministic broker/Redis failures. Handlers own their
/// arguments so their futures do not borrow the dispatcher loop.
pub async fn process_once_with_handlers<B, BFut, P, PFut>(
    pool: &PgPool,
    config: &RealtimeEventOutboxConfig,
    mut bump_epoch: B,
    mut publish: P,
) -> anyhow::Result<RealtimeEventOutboxRunStats>
where
    B: FnMut(Uuid, Uuid) -> BFut,
    BFut: Future<Output = anyhow::Result<()>>,
    P: FnMut(String, Vec<u8>) -> PFut,
    PFut: Future<Output = anyhow::Result<()>>,
{
    if !config.enabled {
        return Ok(RealtimeEventOutboxRunStats::default());
    }

    let claimed = claim_ready_events(pool, config).await?;
    let mut stats = RealtimeEventOutboxRunStats {
        events_claimed: claimed.len(),
        ..RealtimeEventOutboxRunStats::default()
    };

    for mut event in claimed {
        if event.requires_authz_epoch && event.authz_epoch_bumped_at.is_none() {
            let (Some(workspace_id), Some(target_user_id)) =
                (event.workspace_id, event.target_user_id)
            else {
                let error = anyhow!("authorization outbox row is missing workspace or user");
                mark_retry(pool, config, &event, &error).await?;
                stats.events_retried += 1;
                continue;
            };
            if let Err(error) = bump_epoch(workspace_id, target_user_id).await {
                tracing::warn!(
                    outbox_id = %event.id,
                    %workspace_id,
                    %target_user_id,
                    %error,
                    "realtime outbox authz epoch bump failed",
                );
                mark_retry(pool, config, &event, &error).await?;
                stats.events_retried += 1;
                figma_observability::audit::count_event(
                    "figma_realtime_outbox_authz_epoch_retry_total",
                );
                continue;
            }
            mark_authz_epoch_bumped(pool, &event).await?;
            event.authz_epoch_bumped_at = Some(Utc::now());
            stats.authz_epochs_bumped += 1;
            figma_observability::audit::count_event(
                "figma_realtime_outbox_authz_epoch_bumped_total",
            );
        }

        ensure_stable_event_id(&mut event.payload, event.id);
        let payload = match serde_json::to_vec(&event.payload) {
            Ok(payload) => payload,
            Err(error) => {
                let error = anyhow!(error).context("encode realtime outbox JSON payload");
                mark_retry(pool, config, &event, &error).await?;
                stats.events_retried += 1;
                continue;
            }
        };
        if let Err(error) = publish(event.subject.clone(), payload).await {
            tracing::warn!(
                outbox_id = %event.id,
                subject = %event.subject,
                %error,
                "realtime outbox publish failed",
            );
            mark_retry(pool, config, &event, &error).await?;
            stats.events_retried += 1;
            figma_observability::audit::count_event("figma_realtime_outbox_publish_retry_total");
            continue;
        }

        mark_published(pool, &event).await?;
        stats.events_published += 1;
        figma_observability::audit::count_event("figma_realtime_outbox_published_total");
    }

    cleanup_published_rows(pool, config.retention_days).await?;
    Ok(stats)
}

/// Every durable row owns one stable idempotency key. New typed events carry
/// their own transition ID, while rows created before the event-id migration
/// inherit the outbox row ID at dispatch time. The latter is deterministic
/// across lease expiry, broker retry, and process restart.
fn ensure_stable_event_id(payload: &mut Value, outbox_id: Uuid) {
    let Value::Object(fields) = payload else {
        return;
    };
    let has_valid_event_id = fields
        .get("event_id")
        .and_then(Value::as_str)
        .and_then(|raw| Uuid::parse_str(raw).ok())
        .is_some_and(|event_id| !event_id.is_nil());
    if !has_valid_event_id {
        fields.insert("event_id".to_owned(), Value::String(outbox_id.to_string()));
    }
}

async fn claim_ready_events(
    pool: &PgPool,
    config: &RealtimeEventOutboxConfig,
) -> anyhow::Result<Vec<ClaimedEvent>> {
    let now = Utc::now();
    let lease_secs = i64::try_from(config.claim_lease.as_secs())
        .context("realtime outbox claim lease exceeds i64")?;
    let lease_expired_before = now - TimeDelta::seconds(lease_secs);
    let claim_token = Uuid::new_v4();
    let rows = sqlx::query(
        r#"
        WITH picked AS (
            SELECT id
            FROM realtime_event_outbox
            WHERE published_at IS NULL
              AND available_at <= $1
              AND (claimed_at IS NULL OR claimed_at < $2)
              AND ($5::uuid IS NULL OR workspace_id = $5)
            ORDER BY created_at, id
            LIMIT $3
            FOR UPDATE SKIP LOCKED
        )
        UPDATE realtime_event_outbox event
        SET claimed_at = $1,
            claim_token = $4,
            attempt_count = event.attempt_count + 1,
            last_error = NULL
        FROM picked
        WHERE event.id = picked.id
        RETURNING event.id, event.subject, event.payload, event.workspace_id,
                  event.target_user_id, event.requires_authz_epoch,
                  event.authz_epoch_bumped_at, event.attempt_count
        "#,
    )
    .bind(now)
    .bind(lease_expired_before)
    .bind(config.dispatch_limit)
    .bind(claim_token)
    .bind(config.workspace_filter)
    .fetch_all(pool)
    .await
    .context("claim realtime outbox events")?;

    rows.into_iter()
        .map(|row| {
            Ok(ClaimedEvent {
                id: row.try_get("id")?,
                claim_token,
                subject: row.try_get("subject")?,
                payload: row.try_get("payload")?,
                workspace_id: row.try_get("workspace_id")?,
                target_user_id: row.try_get("target_user_id")?,
                requires_authz_epoch: row.try_get("requires_authz_epoch")?,
                authz_epoch_bumped_at: row.try_get("authz_epoch_bumped_at")?,
                attempt_count: row.try_get("attempt_count")?,
            })
        })
        .collect::<Result<Vec<_>, sqlx::Error>>()
        .context("decode claimed realtime outbox events")
}

async fn mark_authz_epoch_bumped(pool: &PgPool, event: &ClaimedEvent) -> anyhow::Result<()> {
    let result = sqlx::query(
        r#"
        UPDATE realtime_event_outbox
        SET authz_epoch_bumped_at = now()
        WHERE id = $1 AND claim_token = $2 AND published_at IS NULL
        "#,
    )
    .bind(event.id)
    .bind(event.claim_token)
    .execute(pool)
    .await
    .context("mark realtime outbox authorization epoch bumped")?;
    if result.rows_affected() != 1 {
        return Err(anyhow!(
            "lost realtime outbox claim while marking authorization epoch"
        ));
    }
    Ok(())
}

async fn mark_published(pool: &PgPool, event: &ClaimedEvent) -> anyhow::Result<()> {
    let result = sqlx::query(
        r#"
        UPDATE realtime_event_outbox
        SET published_at = now(),
            claimed_at = NULL,
            claim_token = NULL,
            last_error = NULL
        WHERE id = $1 AND claim_token = $2 AND published_at IS NULL
        "#,
    )
    .bind(event.id)
    .bind(event.claim_token)
    .execute(pool)
    .await
    .context("mark realtime outbox event published")?;
    if result.rows_affected() != 1 {
        return Err(anyhow!(
            "lost realtime outbox claim while marking event published"
        ));
    }
    Ok(())
}

async fn mark_retry(
    pool: &PgPool,
    config: &RealtimeEventOutboxConfig,
    event: &ClaimedEvent,
    error: &anyhow::Error,
) -> anyhow::Result<()> {
    let delay_millis = retry_delay_millis(config, event.attempt_count);
    let message = format!("{error:#}");
    let result = sqlx::query(
        r#"
        UPDATE realtime_event_outbox
        SET available_at = now() + ($3 * interval '1 millisecond'),
            claimed_at = NULL,
            claim_token = NULL,
            last_error = left($4, 2000)
        WHERE id = $1 AND claim_token = $2 AND published_at IS NULL
        "#,
    )
    .bind(event.id)
    .bind(event.claim_token)
    .bind(delay_millis)
    .bind(message)
    .execute(pool)
    .await
    .context("schedule realtime outbox retry")?;
    if result.rows_affected() != 1 {
        return Err(anyhow!("lost realtime outbox claim while scheduling retry"));
    }
    Ok(())
}

fn retry_delay_millis(config: &RealtimeEventOutboxConfig, attempt_count: i32) -> i64 {
    let exponent = u32::try_from(attempt_count.saturating_sub(1).clamp(0, 20)).unwrap_or(20);
    let multiplier = 1_u128 << exponent;
    let delay = config
        .retry_base
        .as_millis()
        .saturating_mul(multiplier)
        .min(config.retry_max.as_millis());
    i64::try_from(delay).unwrap_or(i64::MAX)
}

async fn cleanup_published_rows(pool: &PgPool, retention_days: i64) -> anyhow::Result<()> {
    sqlx::query(
        r#"
        DELETE FROM realtime_event_outbox
        WHERE published_at IS NOT NULL
          AND published_at < now() - ($1 * interval '1 day')
        "#,
    )
    .bind(retention_days)
    .execute(pool)
    .await
    .context("clean old realtime outbox rows")?;
    Ok(())
}

fn env_bool(name: &str, default: bool) -> anyhow::Result<bool> {
    let Ok(raw) = std::env::var(name) else {
        return Ok(default);
    };
    match raw.trim().to_ascii_lowercase().as_str() {
        "1" | "true" | "yes" | "on" => Ok(true),
        "0" | "false" | "no" | "off" => Ok(false),
        _ => Err(anyhow!("{name} must be true or false")),
    }
}

fn env_u64(name: &str, default: u64, min: u64) -> anyhow::Result<u64> {
    let raw = std::env::var(name).unwrap_or_else(|_| default.to_string());
    let value = raw
        .parse::<u64>()
        .with_context(|| format!("{name} must be an integer"))?;
    if value < min {
        return Err(anyhow!("{name} must be >= {min}"));
    }
    Ok(value)
}

fn env_i64(name: &str, default: i64, min: i64) -> anyhow::Result<i64> {
    let raw = std::env::var(name).unwrap_or_else(|_| default.to_string());
    let value = raw
        .parse::<i64>()
        .with_context(|| format!("{name} must be an integer"))?;
    if value < min {
        return Err(anyhow!("{name} must be >= {min}"));
    }
    Ok(value)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn retry_delay_is_exponential_and_capped() {
        let config = RealtimeEventOutboxConfig {
            retry_base: Duration::from_millis(100),
            retry_max: Duration::from_secs(1),
            ..RealtimeEventOutboxConfig::default()
        };
        assert_eq!(retry_delay_millis(&config, 1), 100);
        assert_eq!(retry_delay_millis(&config, 2), 200);
        assert_eq!(retry_delay_millis(&config, 4), 800);
        assert_eq!(retry_delay_millis(&config, 5), 1_000);
        assert_eq!(retry_delay_millis(&config, 100), 1_000);
    }

    #[test]
    fn event_id_backfill_is_stable_and_preserves_typed_ids() {
        let outbox_id = Uuid::now_v7();
        let typed_id = Uuid::now_v7();
        let mut legacy = serde_json::json!({ "kind": "authorization_changed" });
        ensure_stable_event_id(&mut legacy, outbox_id);
        assert_eq!(legacy["event_id"], outbox_id.to_string());
        ensure_stable_event_id(&mut legacy, Uuid::now_v7());
        assert_eq!(legacy["event_id"], outbox_id.to_string());

        let mut typed = serde_json::json!({ "event_id": typed_id });
        ensure_stable_event_id(&mut typed, outbox_id);
        assert_eq!(typed["event_id"], typed_id.to_string());
    }
}
