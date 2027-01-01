//! M7.2 end-to-end: API-side enqueue ⇒ worker dispatch ⇒ artifact
//! in S3 + result row in PG.
//!
//! The test boots a real `nats-server -js`, the dev Postgres, and
//! the dev MinIO, seeds a document with a Yrs update, then:
//!
//!   1. enqueues a `JobKind::Export` envelope referencing the doc;
//!   2. runs one worker dispatch tick;
//!   3. asserts the PG `job_executions` row is `completed` with a
//!      typed `ExportResult` blob, the named S3 object exists, the
//!      bytes decode as a Yrs v2 update, and applying it on a fresh
//!      `Doc` recovers the seeded text. A second tick is a no-op
//!      (idempotency claim short-circuits the redelivery).

#![allow(clippy::too_many_lines)]

use std::sync::{Arc, OnceLock};
use std::time::Duration;

use figma_converter::Converter;
use figma_crdt::{DocStore, S3PgDocStore};
use figma_domain::jobs::payload::{ExportFormat, ExportInput, ThumbnailFit, ThumbnailInput};
use figma_domain::jobs::result::{ExportResult, ThumbnailResult};
use figma_domain::jobs::{JobEnvelope, JobKind};
use figma_storage::jobs::{ExecutionStore, JobQueue, NatsJobQueue};
use figma_storage::{pg, redis as fr, s3, PgConfig, RedisConfig, S3Config};
use figma_worker::{
    register_all, register_all_with_thumbnail, AutoThumbnail, HandlerRegistry, Worker,
};
use uuid::Uuid;
use yrs::updates::decoder::Decode;
use yrs::{Any, Doc, GetString, Map, ReadTxn, Text, Transact, Update, WriteTxn};

const TEST_BUCKET_DOCS: &str = "figma-docs-test";
const TEST_BUCKET_EXPORTS: &str = "figma-exports-test";
const TEST_BUCKET_IMPORTS: &str = "figma-imports-test";

// Each test resets the shared JetStream streams before enqueuing its one
// envelope. Keep the reset and the dispatch in one critical section so the
// default parallel Cargo runner cannot delete another test's in-flight job.
static NATS_TEST_LOCK: OnceLock<tokio::sync::Mutex<()>> = OnceLock::new();

fn nats_test_lock() -> &'static tokio::sync::Mutex<()> {
    NATS_TEST_LOCK.get_or_init(|| tokio::sync::Mutex::new(()))
}

fn database_url() -> String {
    std::env::var("DATABASE_URL").expect("DATABASE_URL")
}

fn redis_url() -> String {
    std::env::var("REDIS_URL").expect("REDIS_URL")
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

fn test_s3_config() -> S3Config {
    let mut cfg = S3Config::from_env().expect("S3 env");
    // Use test-only bucket names so the dev MinIO doesn't accumulate
    // production-looking objects.
    cfg.bucket_docs = TEST_BUCKET_DOCS.into();
    cfg.bucket_exports = TEST_BUCKET_EXPORTS.into();
    cfg.bucket_imports = TEST_BUCKET_IMPORTS.into();
    cfg
}

async fn seed_doc(pg: &figma_storage::PgPool) -> (Uuid, Uuid) {
    let owner = Uuid::now_v7();
    let workspace_id = Uuid::now_v7();
    let document_id = Uuid::now_v7();
    sqlx::query!(
        r#"INSERT INTO users (id, email, display_name) VALUES ($1, $2::citext, $3)"#,
        owner,
        format!("m7-pipeline-{owner}@figma-test.local"),
        "Pipeline Test Owner"
    )
    .execute(pg)
    .await
    .expect("user");
    sqlx::query!(
        r#"INSERT INTO workspaces (id, name) VALUES ($1, $2)"#,
        workspace_id,
        "Pipeline Test WS"
    )
    .execute(pg)
    .await
    .expect("ws");
    sqlx::query!(
        r#"INSERT INTO documents (id, workspace_id, name, owner_user_id, storage_bucket)
           VALUES ($1, $2, $3, $4, $5)"#,
        document_id,
        workspace_id,
        "Pipeline Test Doc",
        owner,
        TEST_BUCKET_DOCS
    )
    .execute(pg)
    .await
    .expect("doc");
    (workspace_id, document_id)
}

/// Build a document whose Yrs page contains the same `pages` / `nodes` /
/// `meta` maps consumed by the canonical renderer. The legacy root text is
/// retained so the binary round-trip assertion still proves arbitrary CRDT
/// state survives export.
async fn seed_doc_with_content(
    pg: &figma_storage::PgPool,
    store: &S3PgDocStore,
    text: &str,
) -> (Uuid, Uuid, Doc, i64) {
    let (workspace_id, document_id) = seed_doc(pg).await;
    let doc = Doc::new();
    let update_bytes = {
        let pre_sv = doc.transact().state_vector();
        {
            let mut txn = doc.transact_mut();
            let t = txn.get_or_insert_text("text");
            t.insert(&mut txn, 0, text);
            let pages = txn.get_or_insert_map("pages");
            pages.insert(
                &mut txn,
                "page-1",
                Any::from_json(
                    r#"{
                        "id":"page-1",
                        "name":"Page 1",
                        "bounds":{"x":0,"y":0,"width":64,"height":32},
                        "topLevelIds":["rect-1"]
                    }"#,
                )
                .expect("page JSON"),
            );
            let nodes = txn.get_or_insert_map("nodes");
            nodes.insert(&mut txn, "rect-1", scene_rectangle("rgba(255,0,0,1)"));
            let meta = txn.get_or_insert_map("meta");
            meta.insert(&mut txn, "file_name", "Pipeline Canonical Scene");
        }
        let txn = doc.transact();
        txn.encode_state_as_update_v2(&pre_sv)
    };
    let appended = store
        .append_update(workspace_id, document_id, "page-1", 1, 1, &update_bytes)
        .await
        .expect("seed append_update");
    (workspace_id, document_id, doc, appended.batch_seq)
}

fn scene_rectangle(color: &str) -> Any {
    Any::from_json(&format!(
        r#"{{
            "id":"rect-1",
            "pageId":"page-1",
            "type":"RECTANGLE",
            "name":"Canonical Rectangle",
            "index":1,
            "x":0,
            "y":0,
            "width":64,
            "height":32,
            "fills":[{{"type":"SOLID","color":"{color}"}}]
        }}"#
    ))
    .expect("rectangle JSON")
}

async fn append_scene_color(
    store: &S3PgDocStore,
    workspace_id: Uuid,
    document_id: Uuid,
    doc: &Doc,
    client_seq: i64,
    color: &str,
) -> i64 {
    let update_bytes = {
        let before = doc.transact().state_vector();
        {
            let mut txn = doc.transact_mut();
            let nodes = txn.get_or_insert_map("nodes");
            nodes.insert(&mut txn, "rect-1", scene_rectangle(color));
        }
        doc.transact().encode_state_as_update_v2(&before)
    };
    store
        .append_update(
            workspace_id,
            document_id,
            "page-1",
            1,
            client_seq,
            &update_bytes,
        )
        .await
        .expect("append scene revision")
        .batch_seq
}

#[tokio::test]
async fn export_pipeline_writes_artifact_and_records_result() {
    let _nats_guard = nats_test_lock().lock().await;
    // ── Connections ──
    let pg = pg_pool().await;
    let redis_cfg = RedisConfig {
        url: redis_url(),
        max_size: 4,
    };
    let redis_pool = fr::connect(&redis_cfg).expect("redis");
    let s3_cfg = test_s3_config();
    let s3_client = s3::connect(&s3_cfg);
    s3::ensure_bucket(&s3_client, &s3_cfg.bucket_docs)
        .await
        .expect("ensure docs bucket");
    s3::ensure_bucket(&s3_client, &s3_cfg.bucket_exports)
        .await
        .expect("ensure exports bucket");

    let store = Arc::new(S3PgDocStore::new(
        pg.clone(),
        s3_client.clone(),
        redis_pool,
        s3_cfg.bucket_docs.clone(),
    ));
    let nats = NatsJobQueue::connect(&nats_url())
        .await
        .expect("nats connect");
    nats.reset_streams_for_tests().await.expect("reset streams");
    let queue: Arc<dyn JobQueue> = Arc::new(nats);
    let executions = ExecutionStore::new(pg.clone());

    // ── Seed a doc with content ──
    let (workspace_id, document_id, _doc, initial_revision) =
        seed_doc_with_content(&pg, &store, "hello pipeline").await;

    // ── Build the worker with real handlers ──
    let converter = Arc::new(Converter::new(
        s3_client.clone(),
        s3_cfg.clone(),
        store,
        pg.clone(),
    ));
    let mut registry = HandlerRegistry::new();
    register_all(&mut registry, converter);
    let mut worker = Worker::new(queue.clone(), executions.clone(), registry);
    worker.poll_wait = Duration::from_millis(300);

    // ── Enqueue an Export job ──
    let env = JobEnvelope::new(
        Uuid::new_v4(),
        JobKind::Export,
        workspace_id,
        Some(document_id),
        serde_json::to_value(ExportInput::new("page-1", ExportFormat::YrsBinary))
            .expect("encode payload"),
    );
    queue.enqueue(&env).await.expect("enqueue");

    // ── Dispatch tick ──
    worker
        .run_once(JobKind::Export)
        .await
        .expect("dispatch tick");

    // ── PG: row is `completed` with a typed ExportResult blob. ──
    let row = sqlx::query!(
        r#"SELECT status, result FROM job_executions WHERE id = $1"#,
        env.id
    )
    .fetch_one(&pg)
    .await
    .expect("row exists");
    assert_eq!(row.status, "completed");
    let raw = row.result.expect("result not null");
    let result: ExportResult = serde_json::from_value(raw).expect("decode ExportResult");
    assert_eq!(result.format, ExportFormat::YrsBinary);
    assert_eq!(result.page_id, "page-1");
    assert_eq!(result.artifact.bucket, s3_cfg.bucket_exports);
    assert_eq!(result.artifact.content_type, "application/octet-stream");
    assert!(result.artifact.bytes > 0);
    assert_eq!(result.source_revision, initial_revision);
    assert_eq!(result.scene_digest.as_deref().map(str::len), Some(64));

    // ── S3: artifact exists and decodes back to the seeded text. ──
    let bytes = s3::get_object(
        &s3_client,
        &result.artifact.bucket,
        &result.artifact.object_key,
    )
    .await
    .expect("fetch artifact");
    assert_eq!(bytes.len() as u64, result.artifact.bytes);

    let probe = Doc::new();
    let parsed = Update::decode_v2(&bytes).expect("decode v2");
    probe
        .transact_mut()
        .apply_update(parsed)
        .expect("apply v2 update");
    let recovered = {
        let txn = probe.transact();
        txn.get_text("text").expect("text field").get_string(&txn)
    };
    assert_eq!(recovered, "hello pipeline");

    // ── Idempotent redelivery: re-enqueue same id, expect no-op. ──
    queue.enqueue(&env).await.expect("re-enqueue");
    worker
        .run_once(JobKind::Export)
        .await
        .expect("redelivery tick");
    let row2 = sqlx::query!(r#"SELECT status FROM job_executions WHERE id = $1"#, env.id)
        .fetch_one(&pg)
        .await
        .expect("row still there");
    assert_eq!(row2.status, "completed");
}

#[tokio::test]
async fn invalid_export_options_fail_permanently() {
    let _nats_guard = nats_test_lock().lock().await;
    // Canonical export supports every declared format. Keep permanent-failure
    // coverage with an invalid render scale instead of relying on an
    // intentionally unimplemented format.
    let pg = pg_pool().await;
    let redis_cfg = RedisConfig {
        url: redis_url(),
        max_size: 4,
    };
    let redis_pool = fr::connect(&redis_cfg).expect("redis");
    let s3_cfg = test_s3_config();
    let s3_client = s3::connect(&s3_cfg);
    s3::ensure_bucket(&s3_client, &s3_cfg.bucket_docs)
        .await
        .expect("docs bucket");
    s3::ensure_bucket(&s3_client, &s3_cfg.bucket_exports)
        .await
        .expect("exports bucket");

    let store = Arc::new(S3PgDocStore::new(
        pg.clone(),
        s3_client.clone(),
        redis_pool,
        s3_cfg.bucket_docs.clone(),
    ));
    let nats = NatsJobQueue::connect(&nats_url())
        .await
        .expect("nats connect");
    nats.reset_streams_for_tests().await.expect("reset streams");
    let queue: Arc<dyn JobQueue> = Arc::new(nats);
    let executions = ExecutionStore::new(pg.clone());

    let (workspace_id, document_id, _doc, _revision) =
        seed_doc_with_content(&pg, &store, "foo").await;
    let converter = Arc::new(Converter::new(s3_client, s3_cfg, store, pg.clone()));
    let mut registry = HandlerRegistry::new();
    register_all(&mut registry, converter);
    let mut worker = Worker::new(queue.clone(), executions, registry);
    worker.poll_wait = Duration::from_millis(300);

    let mut input = ExportInput::new("page-1", ExportFormat::Svg);
    input.scale = Some(0.0);
    let env = JobEnvelope::new(
        Uuid::new_v4(),
        JobKind::Export,
        workspace_id,
        Some(document_id),
        serde_json::to_value(input).unwrap(),
    );
    queue.enqueue(&env).await.expect("enqueue");
    worker
        .run_once(JobKind::Export)
        .await
        .expect("dispatch tick");

    let row = sqlx::query!(
        r#"SELECT status, error FROM job_executions WHERE id = $1"#,
        env.id
    )
    .fetch_one(&pg)
    .await
    .expect("row exists");
    assert_eq!(row.status, "failed");
    let err = row.error.expect("error message recorded");
    assert!(err.contains("scale"), "{err}");
}

/// PNG export rasterizes the canonical scene and returns a presigned URL.
/// Asserts the full pipeline:
///   1. Worker consumes from `jobs.export`.
///   2. Status flips queued/in_progress → completed.
///   3. The S3 object is a real PNG (signature byte-perfect).
///   4. `download_url` is present and points to the expected bucket.
#[tokio::test]
async fn png_export_writes_artifact_with_presigned_url() {
    let _nats_guard = nats_test_lock().lock().await;
    let pg = pg_pool().await;
    let redis_cfg = RedisConfig {
        url: redis_url(),
        max_size: 4,
    };
    let redis_pool = fr::connect(&redis_cfg).expect("redis");
    let s3_cfg = test_s3_config();
    let s3_client = s3::connect(&s3_cfg);
    s3::ensure_bucket(&s3_client, &s3_cfg.bucket_docs)
        .await
        .expect("docs bucket");
    s3::ensure_bucket(&s3_client, &s3_cfg.bucket_exports)
        .await
        .expect("exports bucket");

    let store = Arc::new(S3PgDocStore::new(
        pg.clone(),
        s3_client.clone(),
        redis_pool,
        s3_cfg.bucket_docs.clone(),
    ));
    let nats = NatsJobQueue::connect(&nats_url())
        .await
        .expect("nats connect");
    nats.reset_streams_for_tests().await.expect("reset streams");
    let queue: Arc<dyn JobQueue> = Arc::new(nats);
    let executions = ExecutionStore::new(pg.clone());

    let (workspace_id, document_id, _doc, initial_revision) =
        seed_doc_with_content(&pg, &store, "foo").await;
    let converter = Arc::new(Converter::new(
        s3_client.clone(),
        s3_cfg.clone(),
        store,
        pg.clone(),
    ));
    let mut registry = HandlerRegistry::new();
    register_all(&mut registry, converter);
    let mut worker = Worker::new(queue.clone(), executions, registry);
    worker.poll_wait = Duration::from_millis(300);

    let env = JobEnvelope::new(
        Uuid::new_v4(),
        JobKind::Export,
        workspace_id,
        Some(document_id),
        serde_json::to_value(ExportInput::new("page-1", ExportFormat::Png)).unwrap(),
    );
    queue.enqueue(&env).await.expect("enqueue");
    worker
        .run_once(JobKind::Export)
        .await
        .expect("dispatch tick");

    let row = sqlx::query!(
        r#"SELECT status, result FROM job_executions WHERE id = $1"#,
        env.id
    )
    .fetch_one(&pg)
    .await
    .expect("row exists");
    assert_eq!(row.status, "completed");
    let result: ExportResult = serde_json::from_value(row.result.expect("result")).expect("decode");
    assert_eq!(result.format, ExportFormat::Png);
    assert_eq!(result.artifact.bucket, s3_cfg.bucket_exports);
    assert_eq!(result.artifact.content_type, "image/png");
    assert!(result.artifact.object_key.ends_with(".png"));
    assert!(result.download_url.is_some(), "presigned URL expected");
    assert_eq!(result.source_revision, initial_revision);
    assert_eq!(result.scene_digest.as_deref().map(str::len), Some(64));

    let bytes = s3::get_object(
        &s3_client,
        &result.artifact.bucket,
        &result.artifact.object_key,
    )
    .await
    .expect("fetch artifact");
    // PNG file signature
    assert_eq!(
        &bytes[..8],
        &[0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a]
    );
    assert_eq!(u32::from_be_bytes(bytes[16..20].try_into().unwrap()), 64);
    assert_eq!(u32::from_be_bytes(bytes[20..24].try_into().unwrap()), 32);
    assert_eq!(bytes.len() as u64, result.artifact.bytes);
}

/// SVG export carries canonical node geometry, paint, revision, and digest
/// metadata rather than a synthetic document-name placeholder.
#[tokio::test]
async fn svg_export_writes_artifact() {
    let _nats_guard = nats_test_lock().lock().await;
    let pg = pg_pool().await;
    let redis_cfg = RedisConfig {
        url: redis_url(),
        max_size: 4,
    };
    let redis_pool = fr::connect(&redis_cfg).expect("redis");
    let s3_cfg = test_s3_config();
    let s3_client = s3::connect(&s3_cfg);
    s3::ensure_bucket(&s3_client, &s3_cfg.bucket_docs)
        .await
        .expect("docs bucket");
    s3::ensure_bucket(&s3_client, &s3_cfg.bucket_exports)
        .await
        .expect("exports bucket");

    let store = Arc::new(S3PgDocStore::new(
        pg.clone(),
        s3_client.clone(),
        redis_pool,
        s3_cfg.bucket_docs.clone(),
    ));
    let nats = NatsJobQueue::connect(&nats_url())
        .await
        .expect("nats connect");
    nats.reset_streams_for_tests().await.expect("reset streams");
    let queue: Arc<dyn JobQueue> = Arc::new(nats);
    let executions = ExecutionStore::new(pg.clone());

    let (workspace_id, document_id, _doc, initial_revision) =
        seed_doc_with_content(&pg, &store, "bar").await;
    let converter = Arc::new(Converter::new(
        s3_client.clone(),
        s3_cfg.clone(),
        store,
        pg.clone(),
    ));
    let mut registry = HandlerRegistry::new();
    register_all(&mut registry, converter);
    let mut worker = Worker::new(queue.clone(), executions, registry);
    worker.poll_wait = Duration::from_millis(300);

    let env = JobEnvelope::new(
        Uuid::new_v4(),
        JobKind::Export,
        workspace_id,
        Some(document_id),
        serde_json::to_value(ExportInput::new("page-1", ExportFormat::Svg)).unwrap(),
    );
    queue.enqueue(&env).await.expect("enqueue");
    worker
        .run_once(JobKind::Export)
        .await
        .expect("dispatch tick");

    let row = sqlx::query!(
        r#"SELECT status, result FROM job_executions WHERE id = $1"#,
        env.id
    )
    .fetch_one(&pg)
    .await
    .expect("row exists");
    assert_eq!(row.status, "completed");
    let result: ExportResult = serde_json::from_value(row.result.expect("result")).expect("decode");
    assert_eq!(result.format, ExportFormat::Svg);
    assert_eq!(result.artifact.content_type, "image/svg+xml");
    assert_eq!(result.source_revision, initial_revision);
    assert_eq!(result.scene_digest.as_deref().map(str::len), Some(64));

    let bytes = s3::get_object(
        &s3_client,
        &result.artifact.bucket,
        &result.artifact.object_key,
    )
    .await
    .expect("fetch artifact");
    let body = std::str::from_utf8(&bytes).expect("svg is utf-8");
    assert!(body.starts_with("<?xml"), "{}", &body[..40.min(body.len())]);
    assert!(body.contains("<svg"));
    assert!(body.contains("data-node-id=\"rect-1\""));
    assert!(body.contains("rgb(255,0,0)"));
    assert!(body.contains(&format!("data-source-revision=\"{initial_revision}\"")));
    assert!(!body.contains("synthetic"));
}

#[tokio::test]
async fn svg_export_reconstructs_the_requested_revision() {
    let _nats_guard = nats_test_lock().lock().await;
    let pg = pg_pool().await;
    let redis_cfg = RedisConfig {
        url: redis_url(),
        max_size: 4,
    };
    let redis_pool = fr::connect(&redis_cfg).expect("redis");
    let s3_cfg = test_s3_config();
    let s3_client = s3::connect(&s3_cfg);
    s3::ensure_bucket(&s3_client, &s3_cfg.bucket_docs)
        .await
        .expect("docs bucket");
    s3::ensure_bucket(&s3_client, &s3_cfg.bucket_exports)
        .await
        .expect("exports bucket");

    let store = Arc::new(S3PgDocStore::new(
        pg.clone(),
        s3_client.clone(),
        redis_pool,
        s3_cfg.bucket_docs.clone(),
    ));
    let nats = NatsJobQueue::connect(&nats_url())
        .await
        .expect("nats connect");
    nats.reset_streams_for_tests().await.expect("reset streams");
    let queue: Arc<dyn JobQueue> = Arc::new(nats);
    let executions = ExecutionStore::new(pg.clone());

    let (workspace_id, document_id, doc, red_revision) =
        seed_doc_with_content(&pg, &store, "revision probe").await;
    let blue_revision = append_scene_color(
        &store,
        workspace_id,
        document_id,
        &doc,
        2,
        "rgba(0,0,255,1)",
    )
    .await;
    assert!(blue_revision > red_revision);

    let converter = Arc::new(Converter::new(
        s3_client.clone(),
        s3_cfg.clone(),
        store,
        pg.clone(),
    ));
    let mut registry = HandlerRegistry::new();
    register_all(&mut registry, converter);
    let mut worker = Worker::new(queue.clone(), executions, registry);
    worker.poll_wait = Duration::from_millis(300);

    let mut input = ExportInput::new("page-1", ExportFormat::Svg);
    input.revision = Some(red_revision);
    let env = JobEnvelope::new(
        Uuid::new_v4(),
        JobKind::Export,
        workspace_id,
        Some(document_id),
        serde_json::to_value(input).expect("payload"),
    );
    queue.enqueue(&env).await.expect("enqueue");
    worker
        .run_once(JobKind::Export)
        .await
        .expect("dispatch tick");

    let row = sqlx::query!(
        r#"SELECT status, result FROM job_executions WHERE id = $1"#,
        env.id
    )
    .fetch_one(&pg)
    .await
    .expect("row exists");
    assert_eq!(row.status, "completed");
    let result: ExportResult = serde_json::from_value(row.result.expect("result")).expect("decode");
    assert_eq!(result.source_revision, red_revision);
    assert!(result
        .artifact
        .object_key
        .contains(&format!("-r{red_revision}")));

    let bytes = s3::get_object(
        &s3_client,
        &result.artifact.bucket,
        &result.artifact.object_key,
    )
    .await
    .expect("fetch artifact");
    let body = std::str::from_utf8(&bytes).expect("svg");
    assert!(body.contains("rgb(255,0,0)"), "{body}");
    assert!(!body.contains("rgb(0,0,255)"), "{body}");
    assert!(body.contains(&format!("data-source-revision=\"{red_revision}\"")));
}

#[tokio::test]
async fn thumbnail_job_renders_custom_frame_at_requested_dimensions() {
    let _nats_guard = nats_test_lock().lock().await;
    let pg = pg_pool().await;
    let redis_pool = fr::connect(&RedisConfig {
        url: redis_url(),
        max_size: 4,
    })
    .expect("redis");
    let s3_cfg = test_s3_config();
    let s3_client = s3::connect(&s3_cfg);
    s3::ensure_bucket(&s3_client, &s3_cfg.bucket_docs)
        .await
        .expect("docs bucket");
    s3::ensure_bucket(&s3_client, &s3_cfg.bucket_exports)
        .await
        .expect("exports bucket");
    let store = Arc::new(S3PgDocStore::new(
        pg.clone(),
        s3_client.clone(),
        redis_pool.clone(),
        s3_cfg.bucket_docs.clone(),
    ));
    let nats = NatsJobQueue::connect(&nats_url())
        .await
        .expect("nats connect");
    nats.reset_streams_for_tests().await.expect("reset streams");
    let queue: Arc<dyn JobQueue> = Arc::new(nats);
    let executions = ExecutionStore::new(pg.clone());
    let (workspace_id, document_id, _doc, revision) =
        seed_doc_with_content(&pg, &store, "thumbnail probe").await;

    let converter = Arc::new(Converter::new(
        s3_client.clone(),
        s3_cfg.clone(),
        store,
        pg.clone(),
    ));
    let mut registry = HandlerRegistry::new();
    let thumbnail_hooks = AutoThumbnail::new(pg.clone(), redis_pool, queue.clone())
        .with_public_base("https://cdn.example");
    register_all_with_thumbnail(&mut registry, converter, Some(thumbnail_hooks));
    let mut worker = Worker::new(queue.clone(), executions, registry);
    worker.poll_wait = Duration::from_millis(300);

    let input = ThumbnailInput {
        page_id: "page-1".to_owned(),
        width: 320,
        height: 180,
        revision: Some(revision),
        node_id: Some("rect-1".to_owned()),
        fit: ThumbnailFit::Cover,
    };
    let env = JobEnvelope::new(
        Uuid::new_v4(),
        JobKind::Thumbnail,
        workspace_id,
        Some(document_id),
        serde_json::to_value(input).expect("payload"),
    );
    queue.enqueue(&env).await.expect("enqueue");
    worker
        .run_once(JobKind::Thumbnail)
        .await
        .expect("dispatch tick");

    let row = sqlx::query!(
        r#"SELECT status, result FROM job_executions WHERE id = $1"#,
        env.id
    )
    .fetch_one(&pg)
    .await
    .expect("row");
    assert_eq!(row.status, "completed");
    let result: ThumbnailResult =
        serde_json::from_value(row.result.expect("result")).expect("thumbnail result");
    assert_eq!((result.width, result.height), (320, 180));
    assert_eq!(result.source_revision, revision);
    assert_eq!(result.artifact.content_type, "image/png");
    assert!(result.artifact.object_key.ends_with("-320x180.png"));
    assert_eq!(result.scene_digest.as_deref().map(str::len), Some(64));
    assert!(result
        .download_url
        .as_deref()
        .is_some_and(|url| url.starts_with("http")));

    let persisted_thumbnail = sqlx::query_scalar!(
        r#"SELECT thumbnail_url FROM documents WHERE id = $1"#,
        document_id,
    )
    .fetch_one(&pg)
    .await
    .expect("persisted thumbnail");
    let expected_thumbnail = format!(
        "https://cdn.example/{}/{}",
        result.artifact.bucket, result.artifact.object_key,
    );
    assert_eq!(
        persisted_thumbnail.as_deref(),
        Some(expected_thumbnail.as_str())
    );

    let bytes = s3::get_object(
        &s3_client,
        &result.artifact.bucket,
        &result.artifact.object_key,
    )
    .await
    .expect("thumbnail artifact");
    assert_eq!(u32::from_be_bytes(bytes[16..20].try_into().unwrap()), 320);
    assert_eq!(u32::from_be_bytes(bytes[20..24].try_into().unwrap()), 180);
}

#[tokio::test]
async fn bundle_export_persists_canonical_manifest_snapshots_and_previews() {
    let _nats_guard = nats_test_lock().lock().await;
    let pg = pg_pool().await;
    let redis_pool = fr::connect(&RedisConfig {
        url: redis_url(),
        max_size: 4,
    })
    .expect("redis");
    let s3_cfg = test_s3_config();
    let s3_client = s3::connect(&s3_cfg);
    s3::ensure_bucket(&s3_client, &s3_cfg.bucket_docs)
        .await
        .expect("docs bucket");
    s3::ensure_bucket(&s3_client, &s3_cfg.bucket_exports)
        .await
        .expect("exports bucket");
    let store = Arc::new(S3PgDocStore::new(
        pg.clone(),
        s3_client.clone(),
        redis_pool,
        s3_cfg.bucket_docs.clone(),
    ));
    let nats = NatsJobQueue::connect(&nats_url())
        .await
        .expect("nats connect");
    nats.reset_streams_for_tests().await.expect("reset streams");
    let queue: Arc<dyn JobQueue> = Arc::new(nats);
    let executions = ExecutionStore::new(pg.clone());
    let (workspace_id, document_id, _doc, revision) =
        seed_doc_with_content(&pg, &store, "bundle probe").await;

    let converter = Arc::new(Converter::new(
        s3_client.clone(),
        s3_cfg.clone(),
        store,
        pg.clone(),
    ));
    let mut registry = HandlerRegistry::new();
    register_all(&mut registry, converter);
    let mut worker = Worker::new(queue.clone(), executions, registry);
    worker.poll_wait = Duration::from_millis(300);

    let env = JobEnvelope::new(
        Uuid::new_v4(),
        JobKind::Export,
        workspace_id,
        Some(document_id),
        serde_json::to_value(ExportInput::new("page-1", ExportFormat::Bundle)).expect("payload"),
    );
    queue.enqueue(&env).await.expect("enqueue");
    worker
        .run_once(JobKind::Export)
        .await
        .expect("dispatch tick");

    let row = sqlx::query!(
        r#"SELECT status, result FROM job_executions WHERE id = $1"#,
        env.id
    )
    .fetch_one(&pg)
    .await
    .expect("row");
    assert_eq!(row.status, "completed");
    let result: ExportResult =
        serde_json::from_value(row.result.expect("result")).expect("bundle result");
    assert_eq!(result.format, ExportFormat::Bundle);
    assert_eq!(result.source_revision, revision);
    assert_eq!(result.artifact.content_type, "application/zip");
    assert!(result.artifact.object_key.ends_with(".zip"));
    assert_eq!(result.scene_digest.as_deref().map(str::len), Some(64));

    let bytes = s3::get_object(
        &s3_client,
        &result.artifact.bucket,
        &result.artifact.object_key,
    )
    .await
    .expect("bundle artifact");
    assert!(bytes.starts_with(&0x0403_4b50_u32.to_le_bytes()));
    for entry in [
        "manifest.json",
        "pages/page-1/snapshot.yrs",
        "preview.svg",
        "preview.png",
        "assets.json",
        "export.json",
        "README.txt",
    ] {
        assert!(
            bytes
                .windows(entry.len())
                .any(|window| window == entry.as_bytes()),
            "bundle missing {entry}"
        );
    }
}
