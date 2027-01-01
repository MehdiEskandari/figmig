//! Background-job queue abstraction backed by NATS JetStream.
//!
//! ## Why an abstraction?
//!
//! The worker only knows it has a `dyn JobQueue` — that lets tests
//! substitute a tiny in-memory implementation, and leaves the door
//! open for a Redis-stream-based backend if we ever need it. The
//! production implementation is [`NatsJobQueue`].
//!
//! ## NATS JetStream layout
//!
//! - One **stream per `JobKind`** (`jobs.import`, `jobs.export`,
//!   `jobs.convert`, `jobs.thumbnail`). Retention is `WorkQueue` so
//!   ack'd messages are removed automatically. Storage is `File` —
//!   crashes can't lose enqueued work.
//! - One **pull consumer per kind**, named `worker`, durable, with
//!   `AckExplicit`. Multiple worker pods sharing the same consumer
//!   balance load via JetStream's built-in distribution.
//! - Worker-side ack flow: pull a small batch with a short
//!   `expires` window → process each message → `msg.ack().await`.
//!   On panic or transient failure, the message redelivers after
//!   `ack_wait`.
//!
//! ## Idempotency
//!
//! The queue layer alone can't guarantee exactly-once — JetStream
//! provides at-least-once. The companion [`ExecutionStore`] in PG
//! drives the idempotency claim: every handler reads the row keyed
//! by `JobEnvelope.id` and bails out if it's already `Completed`.

use std::sync::Arc;
use std::time::Duration;

use anyhow::{anyhow, Context};
use async_nats::jetstream::consumer::pull::Config as PullConfig;
use async_nats::jetstream::consumer::{AckPolicy, Consumer};
use async_nats::jetstream::stream::{Config as StreamConfig, RetentionPolicy, StorageType};
use async_trait::async_trait;
use figma_domain::jobs::{JobEnvelope, JobKind};
use futures::StreamExt;
use sqlx::Row;

/// What `claim_next` returns: the deserialized job plus an opaque ack
/// handle the caller uses to signal success or failure.
pub struct ClaimedJob {
    pub envelope: JobEnvelope,
    /// Type-erased ack source. Owned, so dropping a `ClaimedJob`
    /// without `ack`/`nack` lets the queue eventually redeliver via
    /// JetStream's `ack_wait`.
    pub ack: AckHandle,
}

/// Backend-agnostic ack handle. Today this carries a JetStream
/// `Message` (so we can call `.ack()` / `.ack_with(...)`); the
/// abstraction lets us swap in a Redis-stream `XACK` later without
/// changing the [`JobQueue`] trait.
pub struct AckHandle(AckHandleInner);

enum AckHandleInner {
    // Boxed: `async_nats::jetstream::Message` is ~256 bytes, dwarfing
    // the `Arc<Mutex>` Memory variant. Boxing keeps the enum compact
    // (clippy::large_enum_variant) without changing semantics.
    Nats(Box<async_nats::jetstream::Message>),
    /// Test-shaped handle that records ack outcomes for assertions.
    /// Available outside `cfg(test)` so cross-crate tests can use
    /// `MemoryJobQueue` without needing a live NATS broker.
    Memory(std::sync::Arc<tokio::sync::Mutex<Option<MemoryAckOutcome>>>),
}

/// Records what `MemoryJobQueue` clients did with an ack handle.
/// Available outside `cfg(test)` for the same cross-crate reason.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MemoryAckOutcome {
    Acked,
    Nacked { redeliver: bool },
}

impl AckHandle {
    /// Confirm successful processing. Removes the message from the
    /// JetStream WorkQueue stream so it isn't redelivered.
    pub async fn ack(self) -> anyhow::Result<()> {
        match self.0 {
            AckHandleInner::Nats(msg) => msg.ack().await.map_err(|e| anyhow!("nats ack: {e}")),
            AckHandleInner::Memory(slot) => {
                *slot.lock().await = Some(MemoryAckOutcome::Acked);
                Ok(())
            }
        }
    }

    /// Signal a transient failure. With `redeliver = true` JetStream
    /// will redeliver after `ack_wait`; with `redeliver = false` the
    /// message terminates (caller should have written a permanent
    /// failure record before calling).
    pub async fn nack(self, redeliver: bool) -> anyhow::Result<()> {
        match self.0 {
            AckHandleInner::Nats(msg) => {
                use async_nats::jetstream::AckKind;
                let kind = if redeliver {
                    AckKind::Nak(None)
                } else {
                    AckKind::Term
                };
                msg.ack_with(kind)
                    .await
                    .map_err(|e| anyhow!("nats nack: {e}"))
            }
            AckHandleInner::Memory(slot) => {
                *slot.lock().await = Some(MemoryAckOutcome::Nacked { redeliver });
                Ok(())
            }
        }
    }
}

#[async_trait]
pub trait JobQueue: Send + Sync {
    /// Enqueue a single job. Returns once JetStream has acknowledged
    /// the publish (durability guaranteed).
    async fn enqueue(&self, env: &JobEnvelope) -> anyhow::Result<()>;

    /// Pull up to one message for `kind`. Returns `Ok(None)` if the
    /// queue is empty within `wait`. Caller MUST eventually call
    /// `ack` or `nack` on the returned handle.
    async fn claim_next(&self, kind: JobKind, wait: Duration)
        -> anyhow::Result<Option<ClaimedJob>>;
}

/// Boxed handle to a `JobQueue` — what handlers and the worker loop
/// hold. Lets us swap implementations without making everything
/// generic.
pub type SharedJobQueue = Arc<dyn JobQueue>;

// ── NATS-backed implementation ─────────────────────────────────────

const STREAM_PREFIX: &str = "jobs_";
const CONSUMER_NAME: &str = "worker";

/// JetStream-backed queue. One stream + one pull consumer per
/// [`JobKind`]. Connections are reused across enqueue/claim calls.
pub struct NatsJobQueue {
    js: async_nats::jetstream::Context,
    consumers: std::sync::Mutex<std::collections::HashMap<JobKind, Consumer<PullConfig>>>,
}

impl NatsJobQueue {
    /// Connect to NATS and bring up the JetStream context. Doesn't
    /// create any streams — call [`ensure_streams`] separately so
    /// startup order is explicit.
    pub async fn connect(url: &str) -> anyhow::Result<Self> {
        let client = crate::nats::connect(url)
            .await
            .with_context(|| format!("nats connect {url}"))?;
        let js = async_nats::jetstream::new(client);
        Ok(Self {
            js,
            consumers: std::sync::Mutex::new(std::collections::HashMap::new()),
        })
    }

    /// Idempotent: create one WorkQueue stream + pull consumer per
    /// known [`JobKind`]. Safe to call repeatedly on every worker
    /// boot — `get_or_create_*` semantics throughout.
    pub async fn ensure_streams(&self) -> anyhow::Result<()> {
        for kind in JobKind::all() {
            let kind = *kind;
            let stream_name = stream_name(kind);
            let subject = kind.nats_subject().to_owned();
            let stream = self
                .js
                .get_or_create_stream(StreamConfig {
                    name: stream_name.clone(),
                    subjects: vec![subject],
                    retention: RetentionPolicy::WorkQueue,
                    storage: StorageType::File,
                    ..Default::default()
                })
                .await
                .with_context(|| format!("create stream {stream_name}"))?;
            let consumer: Consumer<PullConfig> = stream
                .get_or_create_consumer(
                    CONSUMER_NAME,
                    PullConfig {
                        durable_name: Some(CONSUMER_NAME.to_owned()),
                        ack_policy: AckPolicy::Explicit,
                        // Short ack_wait keeps redelivery latency low
                        // while the worker is in development; tune up
                        // once handlers can take >30s of real work.
                        ack_wait: Duration::from_secs(30),
                        ..Default::default()
                    },
                )
                .await
                .with_context(|| format!("create consumer {CONSUMER_NAME} on {stream_name}"))?;
            self.consumers
                .lock()
                .map_err(|_| anyhow!("consumers mutex poisoned"))?
                .insert(kind, consumer);
        }
        Ok(())
    }

    fn consumer_for(&self, kind: JobKind) -> anyhow::Result<Consumer<PullConfig>> {
        self.consumers
            .lock()
            .map_err(|_| anyhow!("consumers mutex poisoned"))?
            .get(&kind)
            .cloned()
            .ok_or_else(|| {
                anyhow!("no consumer registered for {kind:?}; call ensure_streams first")
            })
    }

    /// Delete every per-kind stream this queue knows about, then
    /// re-run [`ensure_streams`] so callers can keep using the
    /// instance.
    ///
    /// Test-only. WorkQueue retention means an in-flight test that
    /// crashed mid-handler leaves messages on the stream and pending
    /// state on the durable `worker` consumer (`max_ack_pending`
    /// fills up, new claims block). Production never wants to wipe
    /// the queue — work-in-progress would be lost — but a test that
    /// just enqueued a single envelope can't tolerate stale neighbours,
    /// so the worker test suite calls this at setup.
    ///
    /// Idempotent: deleting a non-existent stream is a no-op.
    pub async fn reset_streams_for_tests(&self) -> anyhow::Result<()> {
        for kind in JobKind::all() {
            let stream_name = stream_name(*kind);
            // `delete_stream` returns Err if the stream doesn't
            // exist; swallow that case so callers don't have to
            // distinguish first-run from rerun.
            if let Err(e) = self.js.delete_stream(&stream_name).await {
                tracing::debug!(
                    stream = %stream_name,
                    error = %e,
                    "delete_stream errored (likely already absent)",
                );
            }
        }
        // Drop any cached consumer handles from the previous
        // streams — they point at deleted state.
        self.consumers
            .lock()
            .map_err(|_| anyhow!("consumers mutex poisoned"))?
            .clear();
        self.ensure_streams().await?;
        Ok(())
    }
}

fn stream_name(kind: JobKind) -> String {
    format!("{STREAM_PREFIX}{}", kind.as_str())
}

#[async_trait]
impl JobQueue for NatsJobQueue {
    async fn enqueue(&self, env: &JobEnvelope) -> anyhow::Result<()> {
        let subject = env.kind.nats_subject().to_owned();
        let body = serde_json::to_vec(env).context("encode JobEnvelope")?;
        let ack = self
            .js
            .publish(subject, body.into())
            .await
            .context("nats publish")?;
        // Await the publish ack so the caller gets durability
        // guarantees — without `.await`'ing the inner future, the
        // message can still be in flight when enqueue returns.
        let _ = ack.await.context("nats publish ack")?;
        Ok(())
    }

    async fn claim_next(
        &self,
        kind: JobKind,
        wait: Duration,
    ) -> anyhow::Result<Option<ClaimedJob>> {
        let consumer = self.consumer_for(kind)?;
        // `fetch().max_messages(1).expires(wait).messages().await` returns
        // a Stream that yields up to 1 message (or terminates after
        // `wait` if the queue is empty).
        let mut batch = consumer
            .fetch()
            .max_messages(1)
            .expires(wait)
            .messages()
            .await
            .context("nats fetch")?;
        let Some(next) = batch.next().await else {
            return Ok(None);
        };
        // `next` is `Result<Message, Box<dyn Error + Send + Sync>>` —
        // map the error manually since anyhow::Context doesn't apply
        // to boxed errors without StdError bounds.
        let msg = next.map_err(|e| anyhow!("nats fetch yielded an error: {e}"))?;
        let env: JobEnvelope =
            serde_json::from_slice(&msg.payload).context("decode JobEnvelope")?;
        if env.kind != kind {
            // Defensive — a misrouted message shouldn't happen with
            // our subject-per-kind layout, but if it does we drop it
            // back into the queue rather than mis-handle it.
            let _ = msg
                .ack_with(async_nats::jetstream::AckKind::Nak(None))
                .await;
            return Err(anyhow!(
                "queue {kind:?} delivered job of kind {observed:?}",
                observed = env.kind
            ));
        }
        Ok(Some(ClaimedJob {
            envelope: env,
            ack: AckHandle(AckHandleInner::Nats(Box::new(msg))),
        }))
    }
}

// ── PG-backed idempotency store ────────────────────────────────────

/// Outcome of trying to claim a job execution for processing.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ClaimOutcome {
    /// First time we've seen this job_id. Row inserted as
    /// `in_progress`; caller must call `mark_completed` or
    /// `mark_failed` when done.
    Claimed,
    /// We already finished this job (or someone else did). The
    /// caller should ack the queue message and move on.
    AlreadyCompleted,
    /// A previous attempt left the row in `in_progress` (e.g. worker
    /// crashed mid-execution). Caller retries: the row's `attempts`
    /// counter is bumped so operators can see the retry pattern.
    Retry { attempts: i32 },
    /// Earlier attempt marked the job `failed` and we don't want to
    /// retry permanently-failed work without explicit operator
    /// intervention. Caller terminates the queue message.
    PreviouslyFailed,
}

/// PG-backed view of the `job_executions` table.
#[derive(Clone)]
pub struct ExecutionStore {
    pg: crate::PgPool,
}

impl ExecutionStore {
    pub fn new(pg: crate::PgPool) -> Self {
        Self { pg }
    }

    /// Reserve this job for processing. Atomic via `INSERT ... ON
    /// CONFLICT`: a new row is created in `in_progress`, or we read
    /// back the existing row's status.
    pub async fn claim(&self, env: &JobEnvelope) -> anyhow::Result<ClaimOutcome> {
        // Single statement: try to insert; if conflict, update the
        // attempts counter only for `in_progress` rows and return
        // whatever status now lives there. Wrapping the read in a
        // CTE keeps it one round-trip.
        let row = sqlx::query(
            r#"
            INSERT INTO job_executions (id, kind, workspace_id, document_id, status, attempts)
            VALUES ($1, $2, $3, $4, 'in_progress', 1)
            ON CONFLICT (id) DO UPDATE
              SET attempts = job_executions.attempts + 1
              WHERE job_executions.status = 'in_progress'
            RETURNING status, attempts
            "#,
        )
        .bind(env.id)
        .bind(env.kind.as_str())
        .bind(env.workspace_id)
        .bind(env.document_id)
        .fetch_optional(&self.pg)
        .await
        .context("claim job_executions")?;

        if let Some(row) = row {
            let attempts: i32 = row
                .try_get("attempts")
                .context("decode job_executions.attempts")?;
            // Either we just inserted (attempts == 1) or we bumped an
            // in_progress retry. Both cases land here.
            return Ok(if attempts == 1 {
                ClaimOutcome::Claimed
            } else {
                ClaimOutcome::Retry { attempts }
            });
        }

        // ON CONFLICT WHERE-clause didn't match — read the row to see
        // why (status is `completed` or `failed`).
        let status: String =
            sqlx::query_scalar(r#"SELECT status FROM job_executions WHERE id = $1"#)
                .bind(env.id)
                .fetch_one(&self.pg)
                .await
                .context("read existing job_executions row")?;
        Ok(match status.as_str() {
            "completed" => ClaimOutcome::AlreadyCompleted,
            "failed" => ClaimOutcome::PreviouslyFailed,
            other => {
                return Err(anyhow!(
                    "unexpected job_executions.status `{other}` for id {}",
                    env.id
                ));
            }
        })
    }

    /// Mark the job successful. Optional `result` JSON is stored for
    /// later observation via the API.
    pub async fn mark_completed(
        &self,
        job_id: uuid::Uuid,
        result: Option<serde_json::Value>,
    ) -> anyhow::Result<()> {
        sqlx::query(
            r#"
            UPDATE job_executions
            SET status = 'completed', finished_at = now(), result = $2
            WHERE id = $1
            "#,
        )
        .bind(job_id)
        .bind(result)
        .execute(&self.pg)
        .await
        .context("mark job_executions completed")?;
        Ok(())
    }

    /// Mark the job permanently failed.
    pub async fn mark_failed(&self, job_id: uuid::Uuid, error: &str) -> anyhow::Result<()> {
        sqlx::query(
            r#"
            UPDATE job_executions
            SET status = 'failed', finished_at = now(), error = $2
            WHERE id = $1
            "#,
        )
        .bind(job_id)
        .bind(error)
        .execute(&self.pg)
        .await
        .context("mark job_executions failed")?;
        Ok(())
    }
}

/// In-memory `JobQueue` for tests + tools that don't want to bring
/// up a real NATS broker. FIFO per `JobKind`; ack outcomes
/// observable via `latest_ack_for(kind)`.
///
/// Exposed at the crate root rather than under `cfg(test)` because
/// integration tests in *other* crates (figma-api, figma-worker)
/// need it too — `cfg(test)` only applies to the current crate.
pub mod memory {
    use super::*;
    use std::collections::{HashMap, VecDeque};
    use tokio::sync::Mutex;

    type AckSlot = Arc<Mutex<Option<MemoryAckOutcome>>>;

    #[derive(Default)]
    pub struct MemoryJobQueue {
        queues: Mutex<HashMap<JobKind, VecDeque<(JobEnvelope, AckSlot)>>>,
        last_claimed: Mutex<HashMap<JobKind, AckSlot>>,
    }

    impl MemoryJobQueue {
        #[must_use]
        pub fn new() -> Self {
            Self::default()
        }

        /// Outcome of the ack handle from the most recent
        /// `claim_next(kind)` call. Returns `None` until the caller
        /// has actually ack'd or nack'd that handle.
        pub async fn latest_ack_for(&self, kind: JobKind) -> Option<MemoryAckOutcome> {
            let slot = {
                let g = self.last_claimed.lock().await;
                g.get(&kind)?.clone()
            };
            let outcome = *slot.lock().await;
            outcome
        }

        /// How many envelopes are still waiting in `kind`'s queue.
        pub async fn pending(&self, kind: JobKind) -> usize {
            self.queues.lock().await.get(&kind).map_or(0, VecDeque::len)
        }
    }

    #[async_trait]
    impl JobQueue for MemoryJobQueue {
        async fn enqueue(&self, env: &JobEnvelope) -> anyhow::Result<()> {
            let mut g = self.queues.lock().await;
            g.entry(env.kind)
                .or_default()
                .push_back((env.clone(), Arc::new(Mutex::new(None))));
            Ok(())
        }

        async fn claim_next(
            &self,
            kind: JobKind,
            _wait: Duration,
        ) -> anyhow::Result<Option<ClaimedJob>> {
            let mut g = self.queues.lock().await;
            let Some(q) = g.get_mut(&kind) else {
                return Ok(None);
            };
            let Some((env, slot)) = q.pop_front() else {
                return Ok(None);
            };
            drop(g);
            self.last_claimed.lock().await.insert(kind, slot.clone());
            Ok(Some(ClaimedJob {
                envelope: env,
                ack: AckHandle(AckHandleInner::Memory(slot)),
            }))
        }
    }
}

pub use memory::MemoryJobQueue;

#[cfg(test)]
mod tests {
    use super::memory::MemoryJobQueue;
    use super::*;
    use uuid::Uuid;

    fn mk(kind: JobKind) -> JobEnvelope {
        JobEnvelope::new(
            Uuid::new_v4(),
            kind,
            Uuid::new_v4(),
            None,
            serde_json::Value::Null,
        )
    }

    #[tokio::test]
    async fn memory_queue_round_trips_an_envelope_via_ack() {
        let q: SharedJobQueue = Arc::new(MemoryJobQueue::new());
        let env = mk(JobKind::Export);
        q.enqueue(&env).await.unwrap();
        let claimed = q
            .claim_next(JobKind::Export, Duration::from_millis(10))
            .await
            .unwrap()
            .expect("claimed");
        assert_eq!(claimed.envelope, env);
        // Capture the slot before consuming the ack handle to verify
        // its terminal state.
        let AckHandleInner::Memory(slot) = &claimed.ack.0 else {
            panic!("expected memory ack");
        };
        let slot = slot.clone();
        claimed.ack.ack().await.unwrap();
        assert_eq!(*slot.lock().await, Some(MemoryAckOutcome::Acked));
    }

    #[tokio::test]
    async fn memory_queue_isolates_kinds() {
        let q: SharedJobQueue = Arc::new(MemoryJobQueue::new());
        q.enqueue(&mk(JobKind::Import)).await.unwrap();
        // Claiming a different kind must not see it.
        let nothing = q
            .claim_next(JobKind::Export, Duration::from_millis(10))
            .await
            .unwrap();
        assert!(nothing.is_none());
        let something = q
            .claim_next(JobKind::Import, Duration::from_millis(10))
            .await
            .unwrap();
        assert!(something.is_some());
    }

    async fn pg() -> crate::PgPool {
        let cfg = crate::PgConfig {
            url: std::env::var("DATABASE_URL").expect("DATABASE_URL"),
            max_connections: 4,
            min_connections: 1,
            connect_timeout: Duration::from_secs(5),
        };
        crate::pg::connect(&cfg).await.expect("pg pool")
    }

    #[tokio::test]
    async fn execution_store_claim_then_complete_is_idempotent() {
        let pg = pg().await;
        let store = ExecutionStore::new(pg);
        let env = mk(JobKind::Convert);
        // First claim → Claimed.
        assert!(matches!(
            store.claim(&env).await.unwrap(),
            ClaimOutcome::Claimed
        ));
        // Re-claim of in-progress row → Retry { attempts: 2 }.
        match store.claim(&env).await.unwrap() {
            ClaimOutcome::Retry { attempts } => assert_eq!(attempts, 2),
            other => panic!("expected Retry, got {other:?}"),
        }
        // Now complete.
        store
            .mark_completed(env.id, Some(serde_json::json!({"ok": true})))
            .await
            .unwrap();
        // Re-claim after completion → AlreadyCompleted (idempotency).
        assert!(matches!(
            store.claim(&env).await.unwrap(),
            ClaimOutcome::AlreadyCompleted
        ));
    }

    #[tokio::test]
    async fn execution_store_records_permanent_failure() {
        let pg = pg().await;
        let store = ExecutionStore::new(pg);
        let env = mk(JobKind::Thumbnail);
        store.claim(&env).await.unwrap();
        store
            .mark_failed(env.id, "synthetic failure")
            .await
            .unwrap();
        assert!(matches!(
            store.claim(&env).await.unwrap(),
            ClaimOutcome::PreviouslyFailed
        ));
    }

    #[tokio::test]
    async fn memory_queue_nack_records_redeliver_intent() {
        let q: SharedJobQueue = Arc::new(MemoryJobQueue::new());
        q.enqueue(&mk(JobKind::Convert)).await.unwrap();
        let claimed = q
            .claim_next(JobKind::Convert, Duration::from_millis(10))
            .await
            .unwrap()
            .unwrap();
        let AckHandleInner::Memory(slot) = &claimed.ack.0 else {
            unreachable!()
        };
        let slot = slot.clone();
        claimed.ack.nack(true).await.unwrap();
        assert_eq!(
            *slot.lock().await,
            Some(MemoryAckOutcome::Nacked { redeliver: true })
        );
    }
}
