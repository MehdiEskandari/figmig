//! End-to-end smoke for the M7.1 worker skeleton.
//!
//! 1. Enqueue a real `JobEnvelope` via `NatsJobQueue` against a local
//!    `nats-server -js`.
//! 2. Run a single dispatcher tick against a `HandlerRegistry` wired
//!    to a recording handler.
//! 3. Assert: handler observed the envelope, PG `job_executions`
//!    row is `completed`, second tick is a no-op (queue is empty,
//!    redelivery would be a no-op anyway via the idempotency claim).

use std::sync::Arc;
use std::time::Duration;

use async_trait::async_trait;
use figma_domain::jobs::{JobEnvelope, JobKind};
use figma_storage::jobs::{ExecutionStore, JobQueue, NatsJobQueue};
use figma_storage::{pg, PgConfig};
use figma_worker::{Handler, HandlerOutcome, HandlerRegistry, Worker};
use tokio::sync::Mutex;
use uuid::Uuid;

struct RecordingHandler {
    seen: Arc<Mutex<Vec<JobEnvelope>>>,
}

#[async_trait]
impl Handler for RecordingHandler {
    async fn handle(&self, env: &JobEnvelope) -> HandlerOutcome {
        self.seen.lock().await.push(env.clone());
        HandlerOutcome::Done {
            result: Some(serde_json::json!({ "echoed_id": env.id })),
        }
    }
}

struct PanicHandler;

#[async_trait]
impl Handler for PanicHandler {
    async fn handle(&self, _env: &JobEnvelope) -> HandlerOutcome {
        panic!("handler must not be called for an already-completed job");
    }
}

fn database_url() -> String {
    std::env::var("DATABASE_URL").expect("DATABASE_URL")
}

fn nats_url() -> String {
    std::env::var("NATS_URL").unwrap_or_else(|_| "nats://127.0.0.1:4222".into())
}

async fn pg_pool() -> figma_storage::PgPool {
    let cfg = PgConfig {
        url: database_url(),
        max_connections: 4,
        min_connections: 1,
        connect_timeout: Duration::from_secs(5),
    };
    pg::connect(&cfg).await.expect("pg pool")
}

#[tokio::test]
async fn enqueue_then_one_tick_processes_and_records_completion() {
    let pg = pg_pool().await;
    let executions = ExecutionStore::new(pg.clone());
    let nats = NatsJobQueue::connect(&nats_url())
        .await
        .expect("nats connect");
    // Wipe + recreate so a previous test run that died mid-handler
    // doesn't leave the `worker` consumer's max_ack_pending budget
    // full of unacked messages. WorkQueue retention + durable
    // consumer state outlive the test process; we have to flatten
    // both, not just purge the messages.
    nats.reset_streams_for_tests().await.expect("reset streams");

    // Enqueue an Export job.
    let env = JobEnvelope::new(
        Uuid::new_v4(),
        JobKind::Export,
        Uuid::new_v4(),
        Some(Uuid::new_v4()),
        serde_json::json!({"format": "png"}),
    );
    nats.enqueue(&env).await.expect("enqueue");

    // Recording handler captures the dispatch.
    let seen = Arc::new(Mutex::new(Vec::<JobEnvelope>::new()));
    let mut registry = HandlerRegistry::new();
    registry.register(
        JobKind::Export,
        Arc::new(RecordingHandler { seen: seen.clone() }),
    );

    let queue: Arc<dyn JobQueue> = Arc::new(nats);
    let mut worker = Worker::new(queue.clone(), executions.clone(), registry);
    // Short poll window so the empty-queue tick at the end doesn't
    // block the test.
    worker.poll_wait = Duration::from_millis(300);
    worker.run_once(JobKind::Export).await.expect("first tick");

    // Handler saw exactly one envelope, matching what we enqueued.
    let seen = seen.lock().await.clone();
    assert_eq!(seen.len(), 1, "handler must have seen one envelope");
    assert_eq!(seen[0].id, env.id);
    assert_eq!(seen[0].kind, JobKind::Export);

    // PG row should now be `completed` with our result blob.
    let row = sqlx::query!(
        r#"SELECT status, result FROM job_executions WHERE id = $1"#,
        env.id
    )
    .fetch_one(&pg)
    .await
    .expect("select job_executions");
    assert_eq!(row.status, "completed");
    let result = row.result.expect("result not null");
    assert_eq!(
        result["echoed_id"],
        serde_json::json!(env.id),
        "result blob round-trips"
    );

    // Second tick on an empty queue must not block past poll_wait
    // and must not call the handler again.
    let len_before = seen.len();
    worker.run_once(JobKind::Export).await.expect("second tick");
    assert_eq!(seen.len(), len_before, "handler should not be called again");
}

#[tokio::test]
async fn redelivery_of_completed_job_is_a_noop() {
    // Manually pre-record a `completed` row, then enqueue an envelope
    // with that id. The dispatcher must ack-and-skip without calling
    // the handler.
    let pg = pg_pool().await;
    let executions = ExecutionStore::new(pg.clone());
    let nats = NatsJobQueue::connect(&nats_url())
        .await
        .expect("nats connect");
    // Wipe + recreate so a previous test run that died mid-handler
    // doesn't leave the `worker` consumer's max_ack_pending budget
    // full of unacked messages. WorkQueue retention + durable
    // consumer state outlive the test process; we have to flatten
    // both, not just purge the messages.
    nats.reset_streams_for_tests().await.expect("reset streams");

    let env = JobEnvelope::new(
        Uuid::new_v4(),
        JobKind::Convert,
        Uuid::new_v4(),
        None,
        serde_json::json!({}),
    );
    // Pretend a previous tick handled this id.
    executions.claim(&env).await.expect("first claim");
    executions
        .mark_completed(env.id, Some(serde_json::json!({"prev": true})))
        .await
        .expect("mark completed");

    nats.enqueue(&env).await.expect("enqueue duplicate");

    // PanicHandler defined at module scope — it would panic if
    // invoked, asserting the dispatcher short-circuits.
    let mut registry = HandlerRegistry::new();
    registry.register(JobKind::Convert, Arc::new(PanicHandler));
    let queue: Arc<dyn JobQueue> = Arc::new(nats);
    let mut worker = Worker::new(queue, executions, registry);
    worker.poll_wait = Duration::from_millis(300);
    worker
        .run_once(JobKind::Convert)
        .await
        .expect("dispatch should ack-and-skip");
}
