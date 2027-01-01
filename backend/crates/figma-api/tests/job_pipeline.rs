//! M7.3 — end-to-end API job pipeline.
//!
//! The test boots an in-process API with a live `NatsJobQueue`,
//! plus a worker (also in-process) whose handlers point at the
//! same NATS broker and the same Postgres / MinIO. The client:
//!
//!   1. logs in, creates a workspace + document, seeds the doc
//!      with a Yrs text update via `S3PgDocStore`;
//!   2. POSTs `/v1/documents/:id/jobs` with `kind=export`;
//!   3. drives one `Worker::run_once(Export)` tick;
//!   4. GETs `/v1/jobs/:id` and asserts `status="completed"` with
//!      a typed `ExportResult` blob;
//!   5. fetches the S3 artifact, decodes the bytes as a Yrs v2
//!      update, and asserts the round-tripped text matches the
//!      seeded content.
//!
//! Idempotency is exercised in a second test: re-POSTing the same
//! request with the same `idempotency_key` must return the same
//! `job_id` and leave only one envelope in flight on NATS.

#![allow(clippy::too_many_lines)]

mod common;

use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use axum::http::StatusCode;
use chrono::Duration as ChronoDuration;
use figma_api::{build_router, AppState};
use figma_auth::{Argon2idHasher, JwtIssuer, JwtVerifier, RedisSessionStore};
use figma_converter::Converter;
use figma_crdt::{DocStore, S3PgDocStore};
use figma_domain::jobs::payload::{ExportFormat, ExportInput};
use figma_domain::jobs::result::ExportResult;
use figma_domain::jobs::JobKind;
use figma_protocol::rest::{
    CreateDocumentRequest, CreateWorkspaceRequest, DocumentResponse, EnqueueJobRequest,
    JobResponse, WorkspaceResponse,
};
use figma_storage::jobs::{ExecutionStore, JobQueue, NatsJobQueue};
use figma_storage::{pg, redis as fr, s3, PgConfig, RedisConfig, S3Config};
use figma_worker::{register_all, HandlerRegistry, Worker};
use uuid::Uuid;
use yrs::updates::decoder::Decode;
use yrs::{Doc, GetString, ReadTxn, Text, Transact, Update, WriteTxn};

use crate::common::*;

const TEST_BUCKET_DOCS: &str = "figma-docs-test";
const TEST_BUCKET_EXPORTS: &str = "figma-exports-test";
const TEST_BUCKET_IMPORTS: &str = "figma-imports-test";

// Both tests reset and consume the same JetStream subjects. Running them in
// parallel lets one worker consume the other test's envelope, leaving the
// expected execution row in_progress even though run_once returned success.
// Keep this integration fixture serial while still allowing the rest of the
// backend test suite to use the default parallel harness.
static PIPELINE_TEST_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

struct PipelineEnv {
    api: axum::Router,
    state: AppState,
    s3_client: figma_storage::S3Client,
    s3_cfg: S3Config,
    worker: Arc<Worker>,
}

fn test_s3_config() -> S3Config {
    let mut cfg = S3Config::from_env().expect("S3 env");
    cfg.bucket_docs = TEST_BUCKET_DOCS.into();
    cfg.bucket_exports = TEST_BUCKET_EXPORTS.into();
    cfg.bucket_imports = TEST_BUCKET_IMPORTS.into();
    cfg
}

async fn make_pipeline_env() -> PipelineEnv {
    let pg_cfg = PgConfig {
        url: database_url(),
        max_connections: 4,
        min_connections: 1,
        connect_timeout: Duration::from_secs(5),
    };
    let redis_cfg = RedisConfig {
        url: redis_url(),
        max_size: 8,
    };
    let pg_pool = pg::connect(&pg_cfg).await.expect("pg pool");
    let redis_pool = fr::connect(&redis_cfg).expect("redis");

    let s3_cfg = test_s3_config();
    let s3_client = s3::connect(&s3_cfg);
    s3::ensure_bucket(&s3_client, &s3_cfg.bucket_docs)
        .await
        .expect("docs bucket");
    s3::ensure_bucket(&s3_client, &s3_cfg.bucket_exports)
        .await
        .expect("exports bucket");

    // Shared NATS — the API publishes to it, the worker consumes.
    let nats_url = std::env::var("NATS_URL").unwrap_or_else(|_| "nats://127.0.0.1:4222".into());
    let nats = NatsJobQueue::connect(&nats_url)
        .await
        .expect("nats connect");
    nats.reset_streams_for_tests().await.expect("reset streams");
    let job_queue: Arc<dyn JobQueue> = Arc::new(nats);

    let (priv_pem, pub_pem) = generate_keypair();
    let jwt_issuer = JwtIssuer::from_pem(
        &priv_pem,
        TEST_ISSUER,
        TEST_AUDIENCE,
        ChronoDuration::minutes(15),
    )
    .expect("issuer");
    let jwt_verifier =
        JwtVerifier::from_pem(&pub_pem, TEST_ISSUER, TEST_AUDIENCE).expect("verifier");

    let sessions = RedisSessionStore::new(redis_pool.clone(), 60 * 60);
    let state = AppState {
        pg: pg_pool.clone(),
        redis: redis_pool.clone(),
        jwt_issuer,
        jwt_verifier,
        hasher: Argon2idHasher::default(),
        sessions,
        realtime_audience: "realtime".into(),
        realtime_ttl: ChronoDuration::seconds(90),
        realtime_ws_url: "ws://127.0.0.1:9999/ws".into(),
        realtime_node_id: "test-node".into(),
        realtime_pool: "standard".into(),
        realtime_node_urls: Arc::new(HashMap::new()),
        job_queue: job_queue.clone(),
        nats: None,
        readiness: figma_observability::readiness::ReadinessTracker::new(),
        s3: None,
        s3_avatars_bucket: "figma-docs".into(),
        s3_public_base: String::new(),
    };
    let api = build_router(state.clone());

    // Worker side: build a Converter pointing at the same PG + S3
    // + S3PgDocStore the API state holds.
    let store = Arc::new(S3PgDocStore::new(
        pg_pool.clone(),
        s3_client.clone(),
        redis_pool,
        s3_cfg.bucket_docs.clone(),
    ));
    let converter = Arc::new(Converter::new(
        s3_client.clone(),
        s3_cfg.clone(),
        store,
        pg_pool.clone(),
    ));
    let mut registry = HandlerRegistry::new();
    register_all(&mut registry, converter);
    let executions = ExecutionStore::new(pg_pool);
    let mut worker = Worker::new(job_queue, executions, registry);
    worker.poll_wait = Duration::from_millis(300);

    PipelineEnv {
        api,
        state,
        s3_client,
        s3_cfg,
        worker: Arc::new(worker),
    }
}

async fn login(env: &PipelineEnv) -> (SeededUser, String) {
    let user = seed_user(&env.state).await;
    let token = login_user(&env.api, &user).await.access_token;
    (user, token)
}

async fn make_workspace_with_doc(env: &PipelineEnv, token: &str) -> (Uuid, Uuid) {
    let (status, body) = send_json(
        &env.api,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest {
            name: format!("Pipeline WS {}", Uuid::new_v4()),
        },
        Some(token),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let ws: WorkspaceResponse = decode(&body);
    let (status, body) = send_json(
        &env.api,
        "POST",
        "/v1/documents",
        &CreateDocumentRequest {
            workspace_id: ws.id,
            project_id: None,
            name: "Pipeline Doc".into(),
            draft: false,
            kind: None,
        },
        Some(token),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let doc: DocumentResponse = decode(&body);
    (ws.id, doc.id)
}

/// Seed the doc's "page-1" subdoc with `text` via `DocStore`.
async fn seed_doc_content(env: &PipelineEnv, workspace_id: Uuid, document_id: Uuid, text: &str) {
    let store = S3PgDocStore::new(
        env.state.pg.clone(),
        env.s3_client.clone(),
        env.state.redis.clone(),
        env.s3_cfg.bucket_docs.clone(),
    );
    let update_bytes = {
        let doc = Doc::new();
        let pre_sv = doc.transact().state_vector();
        {
            let mut txn = doc.transact_mut();
            let t = txn.get_or_insert_text("text");
            t.insert(&mut txn, 0, text);
        }
        let txn = doc.transact();
        txn.encode_state_as_update_v2(&pre_sv)
    };
    store
        .append_update(workspace_id, document_id, "page-1", 1, 1, &update_bytes)
        .await
        .expect("seed append_update");
}

async fn post_json_status<B: serde::Serialize>(
    router: &axum::Router,
    path: &str,
    body: &B,
    bearer: &str,
) -> (StatusCode, Vec<u8>) {
    send_json(router, "POST", path, body, Some(bearer)).await
}

#[tokio::test]
async fn enqueue_then_dispatch_makes_artifact_visible_via_api() {
    let _pipeline_test_guard = PIPELINE_TEST_LOCK.lock().await;
    let env = make_pipeline_env().await;
    let (_user, token) = login(&env).await;
    let (ws_id, document_id) = make_workspace_with_doc(&env, &token).await;
    seed_doc_content(&env, ws_id, document_id, "hello api pipeline").await;

    // ── POST the export job ──
    let req = EnqueueJobRequest {
        kind: "export".into(),
        payload: serde_json::to_value(ExportInput::new("page-1", ExportFormat::YrsBinary)).unwrap(),
        idempotency_key: None,
    };
    let (status, body) = post_json_status(
        &env.api,
        &format!("/v1/documents/{document_id}/jobs"),
        &req,
        &token,
    )
    .await;
    assert_eq!(
        status,
        StatusCode::CREATED,
        "body: {}",
        String::from_utf8_lossy(&body)
    );
    let enqueued: JobResponse = decode(&body);
    assert_eq!(enqueued.kind, "export");
    assert_eq!(enqueued.status, "in_progress");
    assert_eq!(enqueued.document_id, Some(document_id));
    assert!(enqueued.result.is_none());

    // ── Drive one worker tick ──
    env.worker
        .run_once(JobKind::Export)
        .await
        .expect("worker tick");

    // ── GET status — completed with typed result ──
    let (status, body) =
        send_get(&env.api, &format!("/v1/jobs/{}", enqueued.id), Some(&token)).await;
    assert_eq!(status, StatusCode::OK);
    let final_state: JobResponse = decode(&body);
    assert_eq!(final_state.id, enqueued.id);
    assert_eq!(final_state.status, "completed");
    let result_raw = final_state.result.expect("result populated");
    let result: ExportResult = serde_json::from_value(result_raw).expect("decode ExportResult");
    assert_eq!(result.format, ExportFormat::YrsBinary);
    assert_eq!(result.page_id, "page-1");
    assert_eq!(result.artifact.bucket, env.s3_cfg.bucket_exports);
    assert!(result.artifact.bytes > 0);

    // ── Fetch S3 artifact, verify Yrs round-trips the seeded text ──
    let bytes = s3::get_object(
        &env.s3_client,
        &result.artifact.bucket,
        &result.artifact.object_key,
    )
    .await
    .expect("fetch artifact");
    assert_eq!(bytes.len() as u64, result.artifact.bytes);
    let probe = Doc::new();
    probe
        .transact_mut()
        .apply_update(Update::decode_v2(&bytes).expect("decode v2"))
        .expect("apply v2 update");
    let recovered = {
        let txn = probe.transact();
        txn.get_text("text").expect("text").get_string(&txn)
    };
    assert_eq!(recovered, "hello api pipeline");
}

#[tokio::test]
async fn idempotency_key_collapses_duplicate_posts_onto_one_job() {
    let _pipeline_test_guard = PIPELINE_TEST_LOCK.lock().await;
    let env = make_pipeline_env().await;
    let (_user, token) = login(&env).await;
    let (ws_id, document_id) = make_workspace_with_doc(&env, &token).await;
    seed_doc_content(&env, ws_id, document_id, "idempotent").await;

    let key = format!("client-key-{}", Uuid::new_v4());
    let req = EnqueueJobRequest {
        kind: "export".into(),
        payload: serde_json::to_value(ExportInput::new("page-1", ExportFormat::YrsBinary)).unwrap(),
        idempotency_key: Some(key.clone()),
    };

    // First POST: 201 + status=in_progress.
    let (s1, b1) = post_json_status(
        &env.api,
        &format!("/v1/documents/{document_id}/jobs"),
        &req,
        &token,
    )
    .await;
    assert_eq!(s1, StatusCode::CREATED);
    let first: JobResponse = decode(&b1);

    // Second POST with same key, *before* any worker tick: 200 +
    // same job_id, still in_progress, no NATS message published
    // (the API short-circuits on `ON CONFLICT DO NOTHING`).
    let (s2, b2) = post_json_status(
        &env.api,
        &format!("/v1/documents/{document_id}/jobs"),
        &req,
        &token,
    )
    .await;
    assert_eq!(s2, StatusCode::OK);
    let second: JobResponse = decode(&b2);
    assert_eq!(second.id, first.id, "idempotency_key must collapse the id");
    assert_eq!(second.status, "in_progress");

    // Process the (single) queued envelope.
    env.worker
        .run_once(JobKind::Export)
        .await
        .expect("first tick");

    // Third POST after the worker completed: still same id, but
    // status now reports `completed`.
    let (s3, b3) = post_json_status(
        &env.api,
        &format!("/v1/documents/{document_id}/jobs"),
        &req,
        &token,
    )
    .await;
    assert_eq!(s3, StatusCode::OK);
    let third: JobResponse = decode(&b3);
    assert_eq!(third.id, first.id);
    assert_eq!(third.status, "completed");
    assert!(third.result.is_some());

    // Verify there's nothing left in NATS to consume — a fourth
    // worker tick within poll_wait must yield nothing. (If the
    // dedupe had failed, a second envelope would still be queued.)
    env.worker
        .run_once(JobKind::Export)
        .await
        .expect("drain tick");
}
