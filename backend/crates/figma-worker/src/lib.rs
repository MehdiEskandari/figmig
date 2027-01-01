//! M7.1 worker runtime: one polling loop per [`JobKind`], dispatching
//! to a registered handler with PG-backed idempotency.
//!
//! The library half is exposed so integration tests can drive the
//! same loop a real binary would, without managing ports or
//! process lifetime.

pub mod auto_thumbnail;
pub mod handlers;

pub use auto_thumbnail::AutoThumbnail;
pub use handlers::{
    register_all, register_all_with_thumbnail, ConvertHandler, ExportHandler, ImportHandler,
    ThumbnailHandler,
};

use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use async_trait::async_trait;
use figma_domain::jobs::{JobEnvelope, JobKind};
use figma_storage::jobs::{ClaimOutcome, ExecutionStore, JobQueue};

/// Outcome a handler reports to the dispatcher. Maps onto
/// `mark_completed` / `mark_failed` / `nack(retry)` decisions
/// without leaking those concerns into handlers.
#[derive(Debug)]
pub enum HandlerOutcome {
    /// Handler finished cleanly. Optional `result` JSON is written
    /// to `job_executions.result`.
    Done { result: Option<serde_json::Value> },
    /// Handler hit a transient problem worth retrying. The queue
    /// message is nack'd with `redeliver=true`; the PG row stays in
    /// `in_progress` so the retry counter accumulates.
    Retry { reason: String },
    /// Handler hit a permanent error. PG row → `failed`, queue
    /// message terminated.
    Failed { error: String },
}

/// Per-kind handler trait. Stateless: handlers are stored as
/// `Arc<dyn Handler>` and shared across polling ticks.
#[async_trait]
pub trait Handler: Send + Sync {
    async fn handle(&self, env: &JobEnvelope) -> HandlerOutcome;
}

/// Routes claimed jobs to the right handler. Building this with no
/// handler for a given kind means the worker won't poll that kind's
/// queue at startup (see `Worker::run`).
#[derive(Default)]
pub struct HandlerRegistry {
    handlers: HashMap<JobKind, Arc<dyn Handler>>,
}

impl HandlerRegistry {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    pub fn register(&mut self, kind: JobKind, handler: Arc<dyn Handler>) -> &mut Self {
        self.handlers.insert(kind, handler);
        self
    }

    #[must_use]
    pub fn get(&self, kind: JobKind) -> Option<Arc<dyn Handler>> {
        self.handlers.get(&kind).cloned()
    }

    #[must_use]
    pub fn kinds(&self) -> Vec<JobKind> {
        self.handlers.keys().copied().collect()
    }
}

/// Glue between [`JobQueue`], [`ExecutionStore`], and the
/// registered handlers. One `Worker` instance can drive multiple
/// kinds — `run` spawns a polling task per registered kind.
pub struct Worker {
    queue: Arc<dyn JobQueue>,
    executions: ExecutionStore,
    registry: Arc<HandlerRegistry>,
    /// Maximum time spent inside one `claim_next` call before
    /// returning empty. Tuned short for tests (sub-second) and
    /// longer in production (~5 s) so idle workers don't busy-loop.
    pub poll_wait: Duration,
}

impl Worker {
    pub fn new(
        queue: Arc<dyn JobQueue>,
        executions: ExecutionStore,
        registry: HandlerRegistry,
    ) -> Self {
        Self {
            queue,
            executions,
            registry: Arc::new(registry),
            poll_wait: Duration::from_secs(5),
        }
    }

    /// Spawn one task per registered handler kind, each running an
    /// infinite poll loop. Returns the join handles so tests can
    /// abort the loops; the binary entry point just lets them run
    /// forever.
    pub fn spawn(self: Arc<Self>) -> Vec<tokio::task::JoinHandle<()>> {
        let shutdown = Arc::new(std::sync::atomic::AtomicBool::new(false));
        self.spawn_with_shutdown(shutdown)
    }

    /// Same as [`spawn`] but the loops exit cleanly when `shutdown`
    /// flips to `true`. Used by the binary's SIGTERM handler so
    /// in-flight jobs finish before the process closes its NATS
    /// connection (any unfinished claim is left ACK-pending and
    /// JetStream redelivers to the next worker on restart).
    ///
    /// Takes ownership of the `Arc` so the caller's clone is moved
    /// into each spawned task — `&Arc<_>` would force per-loop
    /// borrows past the spawn boundary.
    #[allow(clippy::needless_pass_by_value)]
    pub fn spawn_with_shutdown(
        self: Arc<Self>,
        shutdown: Arc<std::sync::atomic::AtomicBool>,
    ) -> Vec<tokio::task::JoinHandle<()>> {
        let mut handles = Vec::new();
        for kind in self.registry.kinds() {
            let me = self.clone();
            let shutdown = shutdown.clone();
            handles.push(tokio::spawn(async move {
                me.run_loop(kind, shutdown).await;
            }));
        }
        handles
    }

    async fn run_loop(
        self: Arc<Self>,
        kind: JobKind,
        shutdown: Arc<std::sync::atomic::AtomicBool>,
    ) {
        tracing::info!(kind = %kind.as_str(), "worker loop started");
        while !shutdown.load(std::sync::atomic::Ordering::Acquire) {
            if let Err(e) = self.run_once(kind).await {
                tracing::warn!(
                    kind = %kind.as_str(),
                    error = %e,
                    "worker tick failed; sleeping before retry"
                );
                // Stay responsive to shutdown even during the
                // backoff sleep so a SIGTERM at 0s doesn't wait
                // a full second before exiting.
                let deadline = tokio::time::sleep(Duration::from_secs(1));
                tokio::pin!(deadline);
                tokio::select! {
                    () = &mut deadline => {}
                    () = wait_flag(&shutdown) => break,
                }
            }
        }
        tracing::info!(kind = %kind.as_str(), "worker loop exiting on shutdown");
    }

    /// Pull at most one job and run it through the dispatcher. The
    /// integration test drives this directly so it doesn't have to
    /// wait on the polling cadence.
    pub async fn run_once(&self, kind: JobKind) -> anyhow::Result<()> {
        let Some(claimed) = self.queue.claim_next(kind, self.poll_wait).await? else {
            return Ok(());
        };
        let env = claimed.envelope.clone();
        let kind_label = env.kind.as_str();
        let span = tracing::info_span!(
            "job",
            id = %env.id,
            kind = %kind_label,
            workspace = %env.workspace_id,
        );
        let _enter = span.enter();
        match self.executions.claim(&env).await? {
            ClaimOutcome::AlreadyCompleted => {
                tracing::info!("job already completed; ACKing redelivery");
                claimed.ack.ack().await?;
                return Ok(());
            }
            ClaimOutcome::PreviouslyFailed => {
                tracing::warn!("job previously failed permanently; terminating message");
                // Don't redeliver — operator must explicitly requeue.
                claimed.ack.nack(false).await?;
                return Ok(());
            }
            ClaimOutcome::Claimed | ClaimOutcome::Retry { .. } => {}
        }
        let Some(handler) = self.registry.get(kind) else {
            // Worker subscribed to a kind without a handler — shouldn't
            // happen given spawn() only loops over registered kinds,
            // but defensively log + nack(retry) so the message lives.
            tracing::error!("no handler registered for {kind:?}");
            claimed.ack.nack(true).await?;
            return Ok(());
        };
        metrics::counter!("worker_jobs_started_total", "kind" => kind_label).increment(1);
        let started = std::time::Instant::now();
        let outcome = handler.handle(&env).await;
        let elapsed = started.elapsed().as_secs_f64();
        metrics::histogram!("job_duration_seconds", "kind" => kind_label).record(elapsed);
        match outcome {
            HandlerOutcome::Done { result } => {
                self.executions.mark_completed(env.id, result).await?;
                claimed.ack.ack().await?;
                metrics::counter!(
                    "worker_jobs_completed_total",
                    "kind" => kind_label,
                    "outcome" => "done",
                )
                .increment(1);
            }
            HandlerOutcome::Retry { reason } => {
                tracing::warn!(reason = %reason, "handler asked for retry");
                claimed.ack.nack(true).await?;
                metrics::counter!(
                    "worker_jobs_completed_total",
                    "kind" => kind_label,
                    "outcome" => "retry",
                )
                .increment(1);
            }
            HandlerOutcome::Failed { error } => {
                tracing::error!(error = %error, "handler reported permanent failure");
                self.executions.mark_failed(env.id, &error).await?;
                claimed.ack.nack(false).await?;
                metrics::counter!(
                    "worker_jobs_completed_total",
                    "kind" => kind_label,
                    "outcome" => "failed",
                )
                .increment(1);
            }
        }
        Ok(())
    }
}

/// Poll-style wait for an `AtomicBool` flag to flip. Used inside
/// `tokio::select!` arms where we need a futures-aware way to
/// react to a flag that's flipped from another task. 100ms tick
/// is the latency operators feel on `docker stop` / `kubectl
/// delete pod` — fast enough to feel snappy, slow enough not to
/// hammer the atomic load when there's no shutdown pending.
async fn wait_flag(flag: &std::sync::atomic::AtomicBool) {
    while !flag.load(std::sync::atomic::Ordering::Acquire) {
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
}

/// Placeholder handler for M7.1 — logs the payload and reports Done.
/// Real handlers (Convert, Export, Import, Thumbnail) ship in M7.2.
pub struct NoopHandler {
    kind: JobKind,
}

impl NoopHandler {
    #[must_use]
    pub fn new(kind: JobKind) -> Self {
        Self { kind }
    }
}

#[async_trait]
impl Handler for NoopHandler {
    async fn handle(&self, env: &JobEnvelope) -> HandlerOutcome {
        tracing::info!(
            kind = %self.kind.as_str(),
            payload = %env.payload,
            "noop handler received job"
        );
        HandlerOutcome::Done {
            result: Some(serde_json::json!({ "handler": "noop" })),
        }
    }
}
