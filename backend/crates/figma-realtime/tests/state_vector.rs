//! M6.5 — `OPEN_SUBDOC` honors the client's `state_vector` and replies
//! with the catch-up diff (`encode_state_as_update_v2(&client_sv)`)
//! instead of the entire doc.
//!
//! Coverage:
//!   1. Empty SV → server sends the full state (legacy behaviour
//!      preserved — the M4 behaviour pre-M6.5).
//!   2. SV that matches the server's current SV → empty `merged_update`
//!      (fast path).
//!   3. SV captured *before* a later write → diff that is strictly
//!      smaller than the full-state encoding.
//!   4. Garbage SV bytes → graceful fallback to full state.
//!   5. MIGRATE-style resume → reconnect after a disconnect with the
//!      saved SV, observe a small diff rather than a full re-send.

#![allow(clippy::too_many_lines)]

use std::collections::HashMap;
use std::sync::atomic::AtomicBool;
use std::sync::Arc;
use std::time::Duration;

use bytes::Bytes;
use chrono::Duration as ChronoDuration;
use figma_auth::{JwtIssuer, JwtVerifier};
use figma_crdt::S3PgDocStore;
use figma_protocol::realtime::Frame;
use figma_realtime::rooms::{RoomLimits, Rooms, WorkerCadence};
use figma_realtime::{build_router, AppState, RateLimits};
use figma_storage::{pg, redis as fr, s3, PgConfig, RedisConfig, S3Config};
use futures::{SinkExt, StreamExt};
use rsa::pkcs8::{EncodePrivateKey, EncodePublicKey, LineEnding};
use rsa::{RsaPrivateKey, RsaPublicKey};
use tokio_tungstenite::tungstenite::Message as TungMessage;
use uuid::Uuid;
use yrs::updates::decoder::Decode;
use yrs::updates::encoder::Encode;
use yrs::{Doc, GetString, ReadTxn, Text, Transact, Update, WriteTxn};

const TEST_BUCKET: &str = "figma-docs-test";
const TEST_ISSUER: &str = "figma-sv-test";
const TEST_AUDIENCE: &str = "realtime";
const TEST_NODE_ID: &str = "sv-node";

type ClientWs =
    tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>;

struct Harness {
    bind_addr: std::net::SocketAddr,
    workspace_id: Uuid,
    document_id: Uuid,
    issuer: JwtIssuer,
    _server_task: tokio::task::JoinHandle<()>,
}

fn generate_keypair() -> (Vec<u8>, Vec<u8>) {
    let mut rng = rand::thread_rng();
    let priv_key = RsaPrivateKey::new(&mut rng, 2048).expect("rsa keygen");
    let pub_key = RsaPublicKey::from(&priv_key);
    let priv_pem = priv_key
        .to_pkcs8_pem(LineEnding::LF)
        .expect("encode private");
    let pub_pem = pub_key
        .to_public_key_pem(LineEnding::LF)
        .expect("encode public");
    (priv_pem.as_bytes().to_vec(), pub_pem.into_bytes())
}

async fn boot() -> Harness {
    let pg_cfg = PgConfig {
        url: std::env::var("DATABASE_URL").expect("DATABASE_URL"),
        max_connections: 5,
        min_connections: 1,
        connect_timeout: Duration::from_secs(5),
    };
    let redis_cfg = RedisConfig {
        url: std::env::var("REDIS_URL").expect("REDIS_URL"),
        max_size: 4,
    };
    let mut s3_cfg = S3Config::from_env().expect("S3 env");
    s3_cfg.bucket_docs = TEST_BUCKET.into();

    let pg_pool = pg::connect(&pg_cfg).await.expect("pg");
    let redis_pool = fr::connect(&redis_cfg).expect("redis");
    let s3_client = s3::connect(&s3_cfg);
    s3::ensure_bucket(&s3_client, TEST_BUCKET)
        .await
        .expect("bucket");

    let owner = Uuid::now_v7();
    let workspace_id = Uuid::now_v7();
    let document_id = Uuid::now_v7();
    sqlx::query!(
        r#"INSERT INTO users (id, email, display_name) VALUES ($1, $2::citext, $3)"#,
        owner,
        format!("sv-owner-{owner}@figma-test.local"),
        "SV Owner"
    )
    .execute(&pg_pool)
    .await
    .expect("user");
    sqlx::query!(
        r#"INSERT INTO workspaces (id, name) VALUES ($1, $2)"#,
        workspace_id,
        "SV WS"
    )
    .execute(&pg_pool)
    .await
    .expect("ws");
    sqlx::query!(
        r#"INSERT INTO documents (id, workspace_id, name, owner_user_id, storage_bucket)
           VALUES ($1, $2, $3, $4, $5)"#,
        document_id,
        workspace_id,
        "SV Doc",
        owner,
        TEST_BUCKET
    )
    .execute(&pg_pool)
    .await
    .expect("doc");

    let (priv_pem, pub_pem) = generate_keypair();
    let issuer = JwtIssuer::from_pem(
        &priv_pem,
        TEST_ISSUER,
        TEST_AUDIENCE,
        ChronoDuration::seconds(90),
    )
    .expect("issuer");
    let verifier = JwtVerifier::from_pem(&pub_pem, TEST_ISSUER, TEST_AUDIENCE).expect("verifier");

    let store = Arc::new(S3PgDocStore::new(
        pg_pool,
        s3_client,
        redis_pool.clone(),
        TEST_BUCKET.into(),
    ));
    let rooms = Arc::new(Rooms::with_cadence(
        RoomLimits::default(),
        WorkerCadence {
            batch_interval: Duration::from_millis(5),
            awareness_interval: Duration::from_millis(5),
            eviction_interval: Duration::from_secs(3600),
            idle_threshold_secs: 300,
        },
    ));
    let node_urls = Arc::new(HashMap::<String, String>::new());
    let _workers = rooms
        .clone()
        .spawn_workers(redis_pool.clone(), node_urls.clone());
    let state = AppState {
        jwt_verifier: verifier,
        api_jwt_verifier: None,
        store,
        rooms,
        redis: redis_pool,
        node_id: TEST_NODE_ID.into(),
        pool: "standard".into(),
        node_urls,
        rate_limits: RateLimits::default(),
        draining: Arc::new(AtomicBool::new(false)),
        nats: None,
        readiness: figma_observability::readiness::ReadinessTracker::new(),
    };
    let router = build_router(state);
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .expect("bind");
    let bind_addr = listener.local_addr().expect("addr");
    let server_task = tokio::spawn(async move {
        axum::serve(listener, router).await.expect("serve");
    });
    Harness {
        bind_addr,
        workspace_id,
        document_id,
        issuer,
        _server_task: server_task,
    }
}

fn mint_token(harness: &Harness, user_id: Uuid) -> String {
    harness
        .issuer
        .issue_realtime(
            user_id,
            harness.document_id,
            harness.workspace_id,
            "editor",
            TEST_NODE_ID,
            TEST_AUDIENCE,
            ChronoDuration::seconds(90),
        )
        .expect("issue realtime")
}

async fn connect(harness: &Harness) -> ClientWs {
    let url = format!("ws://{}/ws", harness.bind_addr);
    let (stream, _resp) = tokio_tungstenite::connect_async(&url)
        .await
        .expect("connect");
    stream
}

async fn send_frame(ws: &mut ClientWs, frame: Frame) {
    let bytes = frame.encode();
    ws.send(TungMessage::Binary(bytes.to_vec().into()))
        .await
        .expect("send");
}

async fn recv_frame(ws: &mut ClientWs) -> Frame {
    loop {
        let msg = tokio::time::timeout(Duration::from_secs(5), ws.next())
            .await
            .expect("recv timeout")
            .expect("stream closed")
            .expect("ws recv err");
        match msg {
            TungMessage::Binary(b) => return Frame::decode(&b).expect("decode"),
            TungMessage::Ping(_) | TungMessage::Pong(_) => {}
            other => panic!("unexpected ws message: {other:?}"),
        }
    }
}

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

async fn auth_open_doc(ws: &mut ClientWs, token: String, doc_id: Uuid) {
    send_frame(
        ws,
        Frame::Auth {
            jwt: token.into_bytes().into(),
        },
    )
    .await;
    send_frame(ws, Frame::OpenDoc { doc_id }).await;
    let status = recv_frame(ws).await;
    assert!(matches!(
        status,
        Frame::SessionStatus { ref mode, .. } if mode == "edit"
    ));
}

async fn open_subdoc_and_drain(ws: &mut ClientWs, doc_id: Uuid, page: &str, sv: Bytes) -> Bytes {
    send_frame(
        ws,
        Frame::OpenSubdoc {
            doc_id,
            subdoc_guid: page.into(),
            state_vector: sv,
        },
    )
    .await;
    let frame = recv_frame(ws).await;
    let Frame::SyncUpdateBatch { merged_update, .. } = frame else {
        panic!("expected initial SyncUpdateBatch, got {frame:?}");
    };
    merged_update
}

async fn send_sync_update_and_ack(
    ws: &mut ClientWs,
    doc_id: Uuid,
    page: &str,
    update: &[u8],
    client_seq: u32,
) {
    send_frame(
        ws,
        Frame::SyncUpdate {
            doc_id,
            subdoc_guid: page.into(),
            update: Bytes::copy_from_slice(update),
            client_seq,
        },
    )
    .await;
    // Drain the ACK before continuing (peer broadcasts can't reach us
    // — we're the only subscriber).
    loop {
        match recv_frame(ws).await {
            Frame::AckSeq {
                client_seq: ack, ..
            } => {
                assert_eq!(ack, client_seq);
                return;
            }
            Frame::SyncUpdateBatch { .. } => {}
            other => panic!("unexpected frame waiting for AckSeq: {other:?}"),
        }
    }
}

#[tokio::test]
async fn empty_state_vector_returns_full_state() {
    let h = boot().await;
    let mut ws = connect(&h).await;
    auth_open_doc(&mut ws, mint_token(&h, Uuid::now_v7()), h.document_id).await;
    // Push two updates first so the doc has content.
    let client_doc = Doc::new();
    let u1 = build_text_update(&client_doc, "hello ");
    let u2 = build_text_update(&client_doc, "world");
    let page = "sv-page-full";
    let _ = open_subdoc_and_drain(&mut ws, h.document_id, page, Bytes::new()).await;
    send_sync_update_and_ack(&mut ws, h.document_id, page, &u1, 1).await;
    send_sync_update_and_ack(&mut ws, h.document_id, page, &u2, 2).await;

    // Now reopen via a second connection with EMPTY SV — server should
    // send the full state, decodable into "hello world".
    let mut ws2 = connect(&h).await;
    auth_open_doc(&mut ws2, mint_token(&h, Uuid::now_v7()), h.document_id).await;
    let merged = open_subdoc_and_drain(&mut ws2, h.document_id, page, Bytes::new()).await;
    assert!(!merged.is_empty(), "empty SV must yield full state");
    let probe = Doc::new();
    probe
        .transact_mut()
        .apply_update(Update::decode_v2(&merged).expect("decode merged"))
        .expect("apply merged");
    let txn = probe.transact();
    assert_eq!(
        txn.get_text("text").expect("text").get_string(&txn),
        "hello world"
    );
}

#[tokio::test]
async fn matching_state_vector_returns_empty_update() {
    let h = boot().await;
    let mut ws = connect(&h).await;
    auth_open_doc(&mut ws, mint_token(&h, Uuid::now_v7()), h.document_id).await;
    let client_doc = Doc::new();
    let page = "sv-page-match";
    let _ = open_subdoc_and_drain(&mut ws, h.document_id, page, Bytes::new()).await;
    let upd = build_text_update(&client_doc, "synced");
    send_sync_update_and_ack(&mut ws, h.document_id, page, &upd, 1).await;

    // The client's SV now reflects the same state as the server.
    let sv = client_doc.transact().state_vector().encode_v2();

    // Reopen on a *new* connection with that SV. Server should reply
    // with an empty merged_update (fast path).
    let mut ws2 = connect(&h).await;
    auth_open_doc(&mut ws2, mint_token(&h, Uuid::now_v7()), h.document_id).await;
    let merged = open_subdoc_and_drain(&mut ws2, h.document_id, page, Bytes::from(sv)).await;
    assert!(
        merged.is_empty(),
        "matching SV must yield empty merged_update (got {} bytes)",
        merged.len()
    );
}

#[tokio::test]
async fn partial_state_vector_yields_smaller_diff_than_full() {
    let h = boot().await;
    let mut ws = connect(&h).await;
    auth_open_doc(&mut ws, mint_token(&h, Uuid::now_v7()), h.document_id).await;
    let client_doc = Doc::new();
    let page = "sv-page-partial";
    let _ = open_subdoc_and_drain(&mut ws, h.document_id, page, Bytes::new()).await;

    // First write — large enough that the full state is meaningfully
    // bigger than just the diff for a tiny second write.
    let big = "x".repeat(1000);
    let u_big = build_text_update(&client_doc, &big);
    send_sync_update_and_ack(&mut ws, h.document_id, page, &u_big, 1).await;

    // Snapshot the SV here — a client that disconnected at this point
    // and reconnected would resume from this SV.
    let sv_after_big = client_doc.transact().state_vector().encode_v2();

    // Server applies one more small write after the snapshot.
    let u_small = build_text_update(&client_doc, "!");
    send_sync_update_and_ack(&mut ws, h.document_id, page, &u_small, 2).await;

    // Reopen with the *pre-small-write* SV — server should send only
    // the small diff.
    let mut ws2 = connect(&h).await;
    auth_open_doc(&mut ws2, mint_token(&h, Uuid::now_v7()), h.document_id).await;
    let diff = open_subdoc_and_drain(
        &mut ws2,
        h.document_id,
        page,
        Bytes::from(sv_after_big.clone()),
    )
    .await;

    // And again with empty SV — server sends the full state.
    let mut ws3 = connect(&h).await;
    auth_open_doc(&mut ws3, mint_token(&h, Uuid::now_v7()), h.document_id).await;
    let full = open_subdoc_and_drain(&mut ws3, h.document_id, page, Bytes::new()).await;

    assert!(
        diff.len() < full.len(),
        "diff ({}) must be smaller than full ({})",
        diff.len(),
        full.len()
    );
    // The diff applied on top of a doc at the snapshot SV should
    // recover the post-write state.
    let probe = Doc::new();
    probe
        .transact_mut()
        .apply_update(Update::decode_v2(&full).expect("decode full"))
        .expect("apply full to fresh doc");
    let pre_small = probe.transact().state_vector();
    // Now apply the partial diff on top of a doc that *already* has
    // the big write, and expect the "!" to appear.
    let resumed = Doc::new();
    {
        // Replay the big update first.
        let mut txn = resumed.transact_mut();
        txn.apply_update(Update::decode_v2(&u_big).expect("decode big"))
            .expect("apply big");
    }
    {
        let mut txn = resumed.transact_mut();
        txn.apply_update(Update::decode_v2(&diff).expect("decode diff"))
            .expect("apply diff");
    }
    let txn = resumed.transact();
    assert_eq!(
        txn.get_text("text").expect("text").get_string(&txn).len(),
        big.len() + 1,
        "diff must contain the second write"
    );
    let _ = pre_small;
}

#[tokio::test]
async fn malformed_state_vector_falls_back_to_full_state() {
    let h = boot().await;
    let mut ws = connect(&h).await;
    auth_open_doc(&mut ws, mint_token(&h, Uuid::now_v7()), h.document_id).await;
    let client_doc = Doc::new();
    let page = "sv-page-garbage";
    let _ = open_subdoc_and_drain(&mut ws, h.document_id, page, Bytes::new()).await;
    let upd = build_text_update(&client_doc, "still here");
    send_sync_update_and_ack(&mut ws, h.document_id, page, &upd, 1).await;

    // Send eight 0xFF bytes — runs the decoder off the end of the
    // buffer in yrs 0.21. The server's panic-safe wrapper must
    // catch that and degrade to "send full state".
    let garbage = Bytes::from_static(&[0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]);
    let mut ws2 = connect(&h).await;
    auth_open_doc(&mut ws2, mint_token(&h, Uuid::now_v7()), h.document_id).await;
    let merged = open_subdoc_and_drain(&mut ws2, h.document_id, page, garbage).await;
    assert!(!merged.is_empty(), "garbage SV must yield full state");
    let probe = Doc::new();
    probe
        .transact_mut()
        .apply_update(Update::decode_v2(&merged).expect("decode merged"))
        .expect("apply");
    let txn = probe.transact();
    assert_eq!(
        txn.get_text("text").expect("text").get_string(&txn),
        "still here"
    );
}

#[tokio::test]
async fn reconnect_after_migrate_resumes_via_state_vector() {
    // Simulate the MIGRATE → reconnect cycle: a client edits, holds
    // onto its local doc + SV, drops its WS (as if it received MIGRATE
    // and is connecting to a new owner), then reopens with the saved
    // SV. The server must send only the diff that happened on the
    // server side after the snapshot, never the whole doc.
    let h = boot().await;
    let user = Uuid::now_v7();
    let mut ws = connect(&h).await;
    auth_open_doc(&mut ws, mint_token(&h, user), h.document_id).await;
    let page = "sv-page-migrate";
    let _ = open_subdoc_and_drain(&mut ws, h.document_id, page, Bytes::new()).await;

    // Client writes a bunch of state.
    let client_doc = Doc::new();
    for (i, chunk) in ["alpha ", "beta ", "gamma"].iter().enumerate() {
        let u = build_text_update(&client_doc, chunk);
        send_sync_update_and_ack(
            &mut ws,
            h.document_id,
            page,
            &u,
            u32::try_from(i + 1).unwrap(),
        )
        .await;
    }
    let saved_sv = client_doc.transact().state_vector().encode_v2();

    // Drop the connection — pretend we received MIGRATE and need to
    // reconnect to a new owner with our SV.
    drop(ws);

    // No server-side writes happen between disconnect and reconnect,
    // so the saved SV should match the server's current SV. Reopen
    // with the saved SV → empty merged_update.
    let mut ws2 = connect(&h).await;
    auth_open_doc(&mut ws2, mint_token(&h, user), h.document_id).await;
    let resumed = open_subdoc_and_drain(&mut ws2, h.document_id, page, Bytes::from(saved_sv)).await;
    assert!(
        resumed.is_empty(),
        "resume with up-to-date SV must yield empty merged_update (got {} bytes)",
        resumed.len()
    );
}
