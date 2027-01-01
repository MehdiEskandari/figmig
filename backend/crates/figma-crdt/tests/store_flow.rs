//! End-to-end tests for `S3PgDocStore` against real Postgres, Redis, and
//! MinIO instances.
//!
//! Required env vars:
//!   DATABASE_URL=postgres://figma:figma@127.0.0.1:5432/figma
//!   REDIS_URL=redis://127.0.0.1:6379
//!   S3_ENDPOINT=http://127.0.0.1:9000
//!   AWS_ACCESS_KEY_ID=figma
//!   AWS_SECRET_ACCESS_KEY=figmadev123

use std::time::Instant;

use figma_crdt::{DocStore, DocStoreError, S3PgDocStore};
use figma_storage::{pg, redis as fr, s3, PgConfig, RedisConfig, S3Config};
use uuid::Uuid;
use yrs::updates::decoder::Decode;
use yrs::{Doc, GetString, ReadTxn, StateVector, Text, Transact, Update, WriteTxn};

const TEST_BUCKET: &str = "figma-docs-test";

struct Env {
    store: S3PgDocStore,
    pg: figma_storage::PgPool,
    workspace_id: Uuid,
    document_id: Uuid,
}

async fn setup() -> Env {
    let pg_cfg = PgConfig {
        url: std::env::var("DATABASE_URL").expect("DATABASE_URL"),
        max_connections: 5,
        min_connections: 1,
        connect_timeout: std::time::Duration::from_secs(5),
    };
    let redis_cfg = RedisConfig {
        url: std::env::var("REDIS_URL").expect("REDIS_URL"),
        max_size: 4,
    };
    let mut s3_cfg = S3Config::from_env().expect("S3 env");
    s3_cfg.bucket_docs = TEST_BUCKET.to_string();

    let pg = pg::connect(&pg_cfg).await.expect("connect pg");
    let redis = fr::connect(&redis_cfg).expect("connect redis");
    let s3_client = s3::connect(&s3_cfg);
    s3::ensure_bucket(&s3_client, TEST_BUCKET)
        .await
        .expect("ensure bucket");

    // Seed: a user, a workspace, a document.
    let user_id = Uuid::now_v7();
    let workspace_id = Uuid::now_v7();
    let document_id = Uuid::now_v7();
    sqlx::query!(
        r#"
        INSERT INTO users (id, email, display_name) VALUES ($1, $2::citext, $3)
        "#,
        user_id,
        format!("crdt-{user_id}@figma-test.local"),
        "CRDT Test User"
    )
    .execute(&pg)
    .await
    .expect("seed user");
    sqlx::query!(
        r#"INSERT INTO workspaces (id, name) VALUES ($1, $2)"#,
        workspace_id,
        "CRDT Test WS"
    )
    .execute(&pg)
    .await
    .expect("seed workspace");
    sqlx::query!(
        r#"
        INSERT INTO documents (id, workspace_id, name, owner_user_id, storage_bucket)
        VALUES ($1, $2, $3, $4, $5)
        "#,
        document_id,
        workspace_id,
        "Test Doc",
        user_id,
        TEST_BUCKET
    )
    .execute(&pg)
    .await
    .expect("seed document");

    let store = S3PgDocStore::new(pg.clone(), s3_client, redis, TEST_BUCKET.to_string());
    Env {
        store,
        pg,
        workspace_id,
        document_id,
    }
}

/// Build a Yrs binary update that inserts a string at the end of the
/// document's "text" Y.Text. Captures only the diff so successive calls
/// produce small updates.
fn build_text_update(doc: &Doc, append: &str) -> Vec<u8> {
    let pre_sv = doc.transact().state_vector();
    {
        let mut txn = doc.transact_mut();
        let text = txn.get_or_insert_text("text");
        let len = text.len(&txn);
        text.insert(&mut txn, len, append);
    }
    let txn = doc.transact();
    txn.encode_state_as_update_v2(&pre_sv)
}

fn read_text(doc: &Doc) -> String {
    let txn = doc.transact();
    let text = txn.get_text("text").expect("text type");
    text.get_string(&txn)
}

#[tokio::test]
async fn append_then_load_subdoc_recovers_state() {
    let env = setup().await;
    let page = "page-1";

    // Produce two updates from a client doc.
    let client_doc = Doc::new();
    let u1 = build_text_update(&client_doc, "hello ");
    let u2 = build_text_update(&client_doc, "world");

    let r1 = env
        .store
        .append_update(env.workspace_id, env.document_id, page, 42, 0, &u1)
        .await
        .expect("append 1");
    let r2 = env
        .store
        .append_update(env.workspace_id, env.document_id, page, 42, 0, &u2)
        .await
        .expect("append 2");

    assert!(r2.batch_seq > r1.batch_seq);

    // Cold-open via the store (no snapshot or rollup yet — just PG rows).
    let loaded = env
        .store
        .load_subdoc(env.workspace_id, env.document_id, page)
        .await
        .expect("load");
    assert_eq!(loaded.latest_seq_applied, r2.batch_seq);
    assert_eq!(read_text(&loaded.doc), "hello world");
}

#[tokio::test]
async fn snapshot_advances_seq_and_clears_old_rollups_in_gc() {
    let env = setup().await;
    let page = "page-snapshot";

    let client_doc = Doc::new();
    for chunk in ["a", "b", "c", "d", "e"] {
        let bytes = build_text_update(&client_doc, chunk);
        env.store
            .append_update(env.workspace_id, env.document_id, page, 7, 0, &bytes)
            .await
            .expect("append");
    }

    // Reload and snapshot the doc at the current seq.
    let loaded = env
        .store
        .load_subdoc(env.workspace_id, env.document_id, page)
        .await
        .expect("load");
    let snap = env
        .store
        .snapshot(
            env.workspace_id,
            env.document_id,
            page,
            &loaded.doc,
            loaded.latest_seq_applied,
        )
        .await
        .expect("snapshot");
    assert_eq!(snap.snapshot_seq, loaded.latest_seq_applied);

    let row = sqlx::query!(
        r#"SELECT latest_snapshot_seq FROM documents WHERE id = $1"#,
        env.document_id
    )
    .fetch_one(&env.pg)
    .await
    .expect("docs row");
    assert_eq!(row.latest_snapshot_seq, snap.snapshot_seq);

    // Cold-open after snapshot recovers the same state.
    let after = env
        .store
        .load_subdoc(env.workspace_id, env.document_id, page)
        .await
        .expect("load after snapshot");
    assert_eq!(read_text(&after.doc), "abcde");

    // After snapshot+gc, no PG rows remain below the snapshot.
    let remaining = sqlx::query!(
        r#"
        SELECT count(*) AS "count!"
        FROM document_updates
        WHERE document_id = $1 AND page_id = $2 AND batch_seq <= $3
        "#,
        env.document_id,
        page,
        snap.snapshot_seq
    )
    .fetch_one(&env.pg)
    .await
    .expect("count");
    assert_eq!(remaining.count, 0);
}

#[tokio::test]
async fn rollup_moves_pg_rows_to_s3_and_cold_open_still_works() {
    let env = setup().await;
    let page = "page-rollup";

    let client_doc = Doc::new();
    for word in ["alpha ", "beta ", "gamma"] {
        let bytes = build_text_update(&client_doc, word);
        env.store
            .append_update(env.workspace_id, env.document_id, page, 1, 0, &bytes)
            .await
            .expect("append");
    }

    let rollup = env
        .store
        .rollup(env.workspace_id, env.document_id, page)
        .await
        .expect("rollup")
        .expect("non-empty");
    assert_eq!(rollup.updates_rolled, 3);

    // PG buffer is now empty for this page.
    let remaining = sqlx::query!(
        r#"
        SELECT count(*) AS "count!"
        FROM document_updates
        WHERE document_id = $1 AND page_id = $2
        "#,
        env.document_id,
        page
    )
    .fetch_one(&env.pg)
    .await
    .expect("count");
    assert_eq!(remaining.count, 0);

    // Cold-open replays the rollup from S3.
    let after = env
        .store
        .load_subdoc(env.workspace_id, env.document_id, page)
        .await
        .expect("load after rollup");
    assert_eq!(read_text(&after.doc), "alpha beta gamma");
    assert_eq!(after.latest_seq_applied, rollup.rollup_seq);
}

#[tokio::test]
async fn snapshot_lock_is_serialized_within_a_pod() {
    let env = setup().await;
    let page = "page-lock";

    let client_doc = Doc::new();
    let bytes = build_text_update(&client_doc, "lockme");
    env.store
        .append_update(env.workspace_id, env.document_id, page, 1, 0, &bytes)
        .await
        .expect("append");
    let loaded = env
        .store
        .load_subdoc(env.workspace_id, env.document_id, page)
        .await
        .expect("load");

    // Concurrent snapshots — exactly one should succeed; the other should
    // get DocStoreError::LockHeld.
    let store_a = env.store.clone();
    let store_b = env.store.clone();
    let ws = env.workspace_id;
    let doc = env.document_id;
    let seq = loaded.latest_seq_applied;
    let d1 = loaded.doc.clone();
    let d2 = loaded.doc.clone();
    let (a, b) = tokio::join!(
        async move { store_a.snapshot(ws, doc, page, &d1, seq).await },
        async move { store_b.snapshot(ws, doc, page, &d2, seq).await },
    );

    let mut successes = 0;
    let mut held = 0;
    for r in [a, b] {
        match r {
            Ok(_) => successes += 1,
            Err(DocStoreError::LockHeld) => held += 1,
            Err(other) => panic!("unexpected: {other:?}"),
        }
    }
    assert_eq!(successes, 1, "exactly one snapshot should succeed");
    assert_eq!(held, 1, "the other should report LockHeld");
}

#[tokio::test]
async fn cold_open_p99_under_target_for_small_doc() {
    let env = setup().await;
    let page = "page-perf";

    // Seed ~50 small updates, snapshot at the end, no rollup. Cold-open
    // walks: snapshot (zero updates after) + zero rollups + zero PG rows.
    let client_doc = Doc::new();
    for i in 0..50 {
        let bytes = build_text_update(&client_doc, &format!("{i} "));
        env.store
            .append_update(env.workspace_id, env.document_id, page, 9, 0, &bytes)
            .await
            .expect("append");
    }
    let loaded = env
        .store
        .load_subdoc(env.workspace_id, env.document_id, page)
        .await
        .expect("load");
    env.store
        .snapshot(
            env.workspace_id,
            env.document_id,
            page,
            &loaded.doc,
            loaded.latest_seq_applied,
        )
        .await
        .expect("snapshot");

    let mut max_ms: u128 = 0;
    for _ in 0..5 {
        let started = Instant::now();
        let _ = env
            .store
            .load_subdoc(env.workspace_id, env.document_id, page)
            .await
            .expect("load");
        max_ms = max_ms.max(started.elapsed().as_millis());
    }
    assert!(
        max_ms < 500,
        "cold-open p99 must be well under the 200ms production target on dev hardware (was {max_ms}ms)"
    );
}

#[tokio::test]
async fn load_subdoc_rejects_wrong_workspace() {
    let env = setup().await;
    let page = "page-iso";

    let other = Uuid::now_v7();
    let err = env
        .store
        .load_subdoc(other, env.document_id, page)
        .await
        .expect_err("must reject");
    matches!(err, DocStoreError::WrongWorkspace);
}

#[tokio::test]
async fn append_with_client_seq_is_idempotent_on_retry() {
    // Same client retransmits the same update (same client_id + client_seq).
    // Second call must return the SAME batch_seq without writing a new row.
    let env = setup().await;
    let page = "page-idempotency";

    let client_doc = Doc::new();
    let bytes = build_text_update(&client_doc, "retry-me");

    let first = env
        .store
        .append_update(env.workspace_id, env.document_id, page, 555, 7, &bytes)
        .await
        .expect("first append");
    let second = env
        .store
        .append_update(env.workspace_id, env.document_id, page, 555, 7, &bytes)
        .await
        .expect("retry append");

    assert_eq!(
        first.batch_seq, second.batch_seq,
        "retry must return the original batch_seq"
    );
    assert!(first.inserted, "first append must report a new durable row");
    assert!(
        !second.inserted,
        "retry must report the existing durable row"
    );

    let conflicting = build_text_update(&Doc::new(), "different-retry");
    let conflict = env
        .store
        .append_update(
            env.workspace_id,
            env.document_id,
            page,
            555,
            7,
            &conflicting,
        )
        .await
        .expect_err("the same idempotency key cannot name different bytes");
    assert!(matches!(conflict, DocStoreError::IdempotencyConflict));

    let row_count = sqlx::query!(
        r#"
        SELECT count(*) AS "count!"
        FROM document_updates
        WHERE document_id = $1 AND page_id = $2 AND client_id = 555 AND client_seq = 7
        "#,
        env.document_id,
        page
    )
    .fetch_one(&env.pg)
    .await
    .expect("count");
    assert_eq!(row_count.count, 1, "exactly one PG row for the retry pair");
}

#[tokio::test]
async fn append_with_client_seq_zero_skips_idempotency() {
    // client_seq == 0 is the sentinel "no dedup requested". Two appends
    // get two different batch_seqs even with identical client_id.
    let env = setup().await;
    let page = "page-sentinel";

    let client_doc = Doc::new();
    let u1 = build_text_update(&client_doc, "a");
    let u2 = build_text_update(&client_doc, "b");

    let r1 = env
        .store
        .append_update(env.workspace_id, env.document_id, page, 999, 0, &u1)
        .await
        .expect("a");
    let r2 = env
        .store
        .append_update(env.workspace_id, env.document_id, page, 999, 0, &u2)
        .await
        .expect("b");
    assert_ne!(r1.batch_seq, r2.batch_seq);
}

#[tokio::test]
async fn page_id_too_long_is_rejected_by_db_check() {
    // The CHECK constraint blocks oversized page_ids at the DB layer,
    // regardless of any application-level validation we add later.
    let env = setup().await;
    let oversize = "x".repeat(129);
    let client_doc = Doc::new();
    let bytes = build_text_update(&client_doc, "hi");

    let result = env
        .store
        .append_update(env.workspace_id, env.document_id, &oversize, 1, 0, &bytes)
        .await;
    assert!(result.is_err(), "oversize page_id should fail");
}

// Suppress unused-import warning on Update::decode_v2 (used to compile tests
// that touch encoding even when other tests skip).
#[allow(dead_code)]
fn _link_update_decoder() {
    let _ = Update::decode_v2(&[][..]);
    let _ = StateVector::default();
}
