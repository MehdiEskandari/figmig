//! M6.4 — per-user Redis token-bucket rate-limit enforcement at the WS
//! layer.
//!
//! Two tests:
//!   1. `SYNC_UPDATE` past the per-user cap returns `Error{4029}`.
//!   2. `OPEN_SUBDOC` cold-load past the per-user cap returns
//!      `Error{4029}`. (Warm reopens skip the bucket.)
//!
//! Each test boots its own realtime pod with tight `RateLimits` so we
//! can trip the cap with a handful of frames rather than 100. A unique
//! `user_id` per test isolates the bucket across parallel runs.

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
use yrs::{Doc, ReadTxn, Text, Transact, WriteTxn};

const TEST_BUCKET: &str = "figma-docs-test";
const TEST_ISSUER: &str = "figma-ratelimit-test";
const TEST_AUDIENCE: &str = "realtime";
const TEST_NODE_ID: &str = "ratelimit-node";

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

async fn boot_with_limits(limits: RateLimits) -> Harness {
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

    // Seed a workspace + document we can target. User id is per-test
    // (see `mint_token`) so the rate-limit bucket is fresh.
    let owner = Uuid::now_v7();
    let workspace_id = Uuid::now_v7();
    let document_id = Uuid::now_v7();
    sqlx::query!(
        r#"INSERT INTO users (id, email, display_name) VALUES ($1, $2::citext, $3)"#,
        owner,
        format!("ratelimit-owner-{owner}@figma-test.local"),
        "Ratelimit Owner"
    )
    .execute(&pg_pool)
    .await
    .expect("user");
    sqlx::query!(
        r#"INSERT INTO workspaces (id, name) VALUES ($1, $2)"#,
        workspace_id,
        "RateLimit WS"
    )
    .execute(&pg_pool)
    .await
    .expect("ws");
    sqlx::query!(
        r#"INSERT INTO documents (id, workspace_id, name, owner_user_id, storage_bucket)
           VALUES ($1, $2, $3, $4, $5)"#,
        document_id,
        workspace_id,
        "RateLimit Doc",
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
        rate_limits: limits,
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
            TungMessage::Binary(b) => return Frame::decode(&b).expect("decode frame"),
            TungMessage::Ping(_) | TungMessage::Pong(_) => {}
            other => panic!("unexpected ws message: {other:?}"),
        }
    }
}

async fn recv_edit_status(ws: &mut ClientWs) {
    let status = recv_frame(ws).await;
    assert!(matches!(
        status,
        Frame::SessionStatus { ref mode, .. } if mode == "edit"
    ));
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

#[tokio::test]
async fn sync_update_user_wide_rate_limited() {
    // Capacity 2, refill 1/s → first 2 updates ACK, 3rd hits Error 4029.
    let h = boot_with_limits(RateLimits {
        sync_capacity: 2,
        sync_refill_per_sec: 1,
        sync_ttl_secs: 5,
        // Open path generous so the OPEN_SUBDOC below isn't gated.
        open_capacity: 100,
        open_refill_per_sec: 100,
        open_ttl_secs: 5,
    })
    .await;

    let user = Uuid::now_v7();
    let token = mint_token(&h, user);
    let mut ws = connect(&h).await;
    send_frame(
        &mut ws,
        Frame::Auth {
            jwt: token.into_bytes().into(),
        },
    )
    .await;
    send_frame(
        &mut ws,
        Frame::OpenDoc {
            doc_id: h.document_id,
        },
    )
    .await;
    recv_edit_status(&mut ws).await;
    let page = "page-1";
    send_frame(
        &mut ws,
        Frame::OpenSubdoc {
            doc_id: h.document_id,
            subdoc_guid: page.into(),
            state_vector: Bytes::new(),
        },
    )
    .await;
    // Drain the initial SyncUpdateBatch.
    let initial = recv_frame(&mut ws).await;
    assert!(matches!(initial, Frame::SyncUpdateBatch { .. }));

    // Three updates back-to-back. Use distinct text inserts so the
    // ACK ordering corresponds to client_seq.
    let client_doc = Doc::new();
    for seq in 1..=3u32 {
        let body = build_text_update(&client_doc, &format!("{seq}"));
        send_frame(
            &mut ws,
            Frame::SyncUpdate {
                doc_id: h.document_id,
                subdoc_guid: page.into(),
                update: Bytes::copy_from_slice(&body),
                client_seq: seq,
            },
        )
        .await;
    }

    // Expect two AckSeq frames + one Error frame, in some interleaving
    // with possible echoed SyncUpdateBatch frames (peer broadcast back
    // to us — none in this test since we're the only subscriber, but
    // we tolerate them defensively).
    let mut acked = 0;
    let mut error_code = None;
    for _ in 0..10 {
        match recv_frame(&mut ws).await {
            Frame::AckSeq { client_seq, .. } => {
                assert!(client_seq <= 3, "stray AckSeq: {client_seq}");
                acked += 1;
            }
            Frame::Error { code, .. } => {
                error_code = Some(code);
                break;
            }
            Frame::SyncUpdateBatch { .. } => {}
            other => panic!("unexpected frame: {other:?}"),
        }
    }
    assert_eq!(acked, 2, "exactly two updates should have been ACK'd");
    assert_eq!(
        error_code,
        Some(4029),
        "third update must hit the user-wide rate limit"
    );

    // After the error the dispatch breaks the loop and closes the WS.
    // Verify the stream is done.
    let next = tokio::time::timeout(Duration::from_secs(2), ws.next()).await;
    assert!(
        matches!(
            next,
            Ok(None | Some(Ok(TungMessage::Close(_)) | Err(_))) | Err(_)
        ),
        "expected close after rate-limit error"
    );
}

#[tokio::test]
async fn open_subdoc_cold_load_rate_limited() {
    // Capacity 1, refill 1/s → first cold-load OK, second Error 4029.
    let h = boot_with_limits(RateLimits {
        sync_capacity: 100,
        sync_refill_per_sec: 100,
        sync_ttl_secs: 5,
        open_capacity: 1,
        open_refill_per_sec: 1,
        open_ttl_secs: 5,
    })
    .await;

    let user = Uuid::now_v7();
    let token = mint_token(&h, user);
    let mut ws = connect(&h).await;
    send_frame(
        &mut ws,
        Frame::Auth {
            jwt: token.into_bytes().into(),
        },
    )
    .await;
    send_frame(
        &mut ws,
        Frame::OpenDoc {
            doc_id: h.document_id,
        },
    )
    .await;
    recv_edit_status(&mut ws).await;

    // First cold-load: charges 1 token, leaves bucket empty.
    send_frame(
        &mut ws,
        Frame::OpenSubdoc {
            doc_id: h.document_id,
            subdoc_guid: "rl-page-1".into(),
            state_vector: Bytes::new(),
        },
    )
    .await;
    let initial = recv_frame(&mut ws).await;
    assert!(matches!(initial, Frame::SyncUpdateBatch { .. }));

    // Second cold-load (different page) → bucket has 0 tokens, denied.
    send_frame(
        &mut ws,
        Frame::OpenSubdoc {
            doc_id: h.document_id,
            subdoc_guid: "rl-page-2".into(),
            state_vector: Bytes::new(),
        },
    )
    .await;
    let next = recv_frame(&mut ws).await;
    let Frame::Error { code, .. } = next else {
        panic!("expected ERROR, got {next:?}");
    };
    assert_eq!(code, 4029, "open_subdoc cold-load should be rate-limited");
}

#[tokio::test]
async fn warm_reopen_skips_open_rate_limit() {
    // Same setup as above (capacity 1) — but this time we reopen the
    // SAME page twice. The second reopen must NOT charge the bucket
    // because the subdoc is already cached on the pod.
    let h = boot_with_limits(RateLimits {
        sync_capacity: 100,
        sync_refill_per_sec: 100,
        sync_ttl_secs: 5,
        open_capacity: 1,
        open_refill_per_sec: 1,
        open_ttl_secs: 5,
    })
    .await;

    let user = Uuid::now_v7();
    let token = mint_token(&h, user);
    let mut ws = connect(&h).await;
    send_frame(
        &mut ws,
        Frame::Auth {
            jwt: token.into_bytes().into(),
        },
    )
    .await;
    send_frame(
        &mut ws,
        Frame::OpenDoc {
            doc_id: h.document_id,
        },
    )
    .await;
    recv_edit_status(&mut ws).await;

    let page = "rl-warm-page";
    // Cold-load: charges token.
    send_frame(
        &mut ws,
        Frame::OpenSubdoc {
            doc_id: h.document_id,
            subdoc_guid: page.into(),
            state_vector: Bytes::new(),
        },
    )
    .await;
    let initial = recv_frame(&mut ws).await;
    assert!(matches!(initial, Frame::SyncUpdateBatch { .. }));

    // Close + reopen (warm path). Bucket is empty but the cache hit
    // bypasses the limiter, so this must still succeed.
    send_frame(
        &mut ws,
        Frame::CloseSubdoc {
            doc_id: h.document_id,
            subdoc_guid: page.into(),
        },
    )
    .await;
    send_frame(
        &mut ws,
        Frame::OpenSubdoc {
            doc_id: h.document_id,
            subdoc_guid: page.into(),
            state_vector: Bytes::new(),
        },
    )
    .await;
    let second = recv_frame(&mut ws).await;
    assert!(
        matches!(second, Frame::SyncUpdateBatch { .. }),
        "warm reopen must skip the rate limit; got {second:?}"
    );
}
