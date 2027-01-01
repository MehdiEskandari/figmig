//! End-to-end realtime sync test against real PG + Redis + MinIO.
//!
//! Two WebSocket clients connect to a freshly bound `figma-realtime`
//! instance, authenticate, open a page subdoc, and exchange Yrs updates.
//! The protocol-level expectations (AUTH ▸ OPEN_DOC ▸ OPEN_SUBDOC ▸
//! SYNC_UPDATE ⇄ SYNC_UPDATE_BATCH + ACK_SEQ) are exercised end-to-end.
//!
//! Required env vars: DATABASE_URL, REDIS_URL, S3_ENDPOINT,
//! AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY (matching the dev stack).

use std::collections::HashMap;
use std::sync::atomic::AtomicBool;
use std::sync::Arc;
use std::time::Duration;

use bytes::Bytes;
use chrono::Duration as ChronoDuration;
use figma_auth::JwtIssuer;
use figma_auth::JwtVerifier;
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
use yrs::{Doc, GetString, ReadTxn, Text, Transact, Update, WriteTxn};

const TEST_BUCKET: &str = "figma-docs-test";
const TEST_ISSUER: &str = "figma-realtime-test";
const TEST_AUDIENCE: &str = "realtime";
const TEST_NODE_ID: &str = "test-node";

struct Harness {
    bind_addr: std::net::SocketAddr,
    workspace_id: Uuid,
    document_id: Uuid,
    issuer: JwtIssuer,
    redis: figma_storage::RedisPool,
    _server_task: tokio::task::JoinHandle<()>,
}

fn generate_keypair() -> (Vec<u8>, Vec<u8>) {
    let mut rng = rand::thread_rng();
    let priv_key = RsaPrivateKey::new(&mut rng, 2048).expect("rsa keygen");
    let pub_key = RsaPublicKey::from(&priv_key);
    let priv_pem = priv_key
        .to_pkcs8_pem(LineEnding::LF)
        .expect("encode private key");
    let pub_pem = pub_key
        .to_public_key_pem(LineEnding::LF)
        .expect("encode public key");
    (priv_pem.as_bytes().to_vec(), pub_pem.into_bytes())
}

#[allow(clippy::too_many_lines)]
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

    // Seed user + workspace + doc.
    let user_id = Uuid::now_v7();
    let workspace_id = Uuid::now_v7();
    let document_id = Uuid::now_v7();
    sqlx::query!(
        r#"INSERT INTO users (id, email, display_name) VALUES ($1, $2::citext, $3)"#,
        user_id,
        format!("rt-{user_id}@figma-test.local"),
        "Realtime Test User"
    )
    .execute(&pg_pool)
    .await
    .expect("user");
    sqlx::query!(
        r#"INSERT INTO workspaces (id, name) VALUES ($1, $2)"#,
        workspace_id,
        "RT Test WS"
    )
    .execute(&pg_pool)
    .await
    .expect("ws");
    sqlx::query!(
        r#"
        INSERT INTO documents (id, workspace_id, name, owner_user_id, storage_bucket)
        VALUES ($1, $2, $3, $4, $5)
        "#,
        document_id,
        workspace_id,
        "RT Test Doc",
        user_id,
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
    // Use snappier cadences for tests so the 60 Hz batcher and 30 Hz
    // coalescer don't add visible latency to assertions.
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
        redis: redis_pool.clone(),
        node_id: TEST_NODE_ID.into(),
        pool: "standard".into(),
        node_urls,
        rate_limits: RateLimits::default(),
        draining: Arc::new(AtomicBool::new(false)),
        nats: None,
        readiness: figma_observability::readiness::ReadinessTracker::new(),
    };
    let router = build_router(state);

    // Bind to an ephemeral port and start serving.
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
        redis: redis_pool,
        _server_task: server_task,
    }
}

fn mint_token(harness: &Harness, user_id: Uuid) -> String {
    mint_token_with_role(harness, user_id, "editor")
}

fn mint_token_with_role(harness: &Harness, user_id: Uuid, role: &str) -> String {
    harness
        .issuer
        .issue_realtime(
            user_id,
            harness.document_id,
            harness.workspace_id,
            role,
            TEST_NODE_ID,
            TEST_AUDIENCE,
            ChronoDuration::seconds(90),
        )
        .expect("issue realtime")
}

async fn connect(
    harness: &Harness,
) -> tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>> {
    let url = format!("ws://{}/ws", harness.bind_addr);
    let (stream, _resp) = tokio_tungstenite::connect_async(&url)
        .await
        .expect("connect");
    stream
}

async fn send_frame(
    ws: &mut tokio_tungstenite::WebSocketStream<
        tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>,
    >,
    frame: Frame,
) {
    let bytes = frame.encode();
    ws.send(TungMessage::Binary(bytes.to_vec().into()))
        .await
        .expect("send");
}

async fn recv_frame(
    ws: &mut tokio_tungstenite::WebSocketStream<
        tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>,
    >,
) -> Frame {
    loop {
        let msg = tokio::time::timeout(Duration::from_secs(5), ws.next())
            .await
            .expect("recv timeout")
            .expect("stream closed")
            .expect("ws recv err");
        match msg {
            TungMessage::Binary(b) => {
                return Frame::decode(&b).expect("decode frame");
            }
            TungMessage::Ping(_) | TungMessage::Pong(_) => {}
            other => panic!("unexpected ws message: {other:?}"),
        }
    }
}

fn assert_visible_cursor_event(frame: Frame, document_id: Uuid, user_id: Uuid) {
    let Frame::DocEvent { doc_id, payload } = frame else {
        panic!("expected cursor visibility DocEvent, got {frame:?}");
    };
    assert_eq!(doc_id, document_id);
    let value: serde_json::Value = serde_json::from_slice(&payload).expect("cursor event JSON");
    assert_eq!(
        value.get("kind").and_then(|item| item.as_str()),
        Some("cursor_visibility")
    );
    assert_eq!(
        value.get("user_id").and_then(|item| item.as_str()),
        Some(user_id.to_string().as_str()),
    );
    assert_eq!(
        value.get("present").and_then(|item| item.as_bool()),
        Some(true)
    );
    assert_eq!(
        value.get("visible").and_then(|item| item.as_bool()),
        Some(true)
    );
    assert_eq!(
        value.get("observed").and_then(|item| item.as_bool()),
        Some(false)
    );
}

fn build_text_update(client_doc: &Doc, append: &str) -> Vec<u8> {
    let pre_sv = client_doc.transact().state_vector();
    {
        let mut txn = client_doc.transact_mut();
        let text = txn.get_or_insert_text("text");
        let len = text.len(&txn);
        text.insert(&mut txn, len, append);
    }
    let txn = client_doc.transact();
    txn.encode_state_as_update_v2(&pre_sv)
}

fn read_text(doc: &Doc) -> String {
    let txn = doc.transact();
    let t = txn.get_text("text").expect("text");
    t.get_string(&txn)
}

#[tokio::test]
async fn live_authorization_epoch_recheck_migrates_without_an_event_bridge() {
    let harness = boot().await;
    let user_id = Uuid::now_v7();
    let token = mint_token(&harness, user_id);
    let mut ws = connect(&harness).await;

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
            doc_id: harness.document_id,
        },
    )
    .await;
    assert!(matches!(
        recv_frame(&mut ws).await,
        Frame::SessionStatus { .. }
    ));

    // Simulate a committed ACL change whose transient NATS delivery was
    // missed. The persistent epoch is sufficient to fence the already-open
    // editor within the bounded recheck interval.
    let epoch = figma_storage::authz::bump_realtime_authz_epoch(
        &harness.redis,
        harness.workspace_id,
        user_id,
    )
    .await
    .expect("bump authorization epoch");
    assert_eq!(epoch, 1);

    let migrated = tokio::time::timeout(Duration::from_secs(8), async {
        loop {
            let message = ws.next().await.expect("stream closed").expect("ws read");
            match message {
                TungMessage::Binary(bytes) => {
                    if matches!(
                        Frame::decode(&bytes).expect("decode"),
                        Frame::Migrate { .. }
                    ) {
                        return true;
                    }
                }
                TungMessage::Ping(_) | TungMessage::Pong(_) => {}
                TungMessage::Close(_) => return false,
                other => panic!("unexpected ws message: {other:?}"),
            }
        }
    })
    .await
    .expect("authorization epoch recheck timed out");
    assert!(
        migrated,
        "connection closed without a fresh-mint MIGRATE hint"
    );
}

#[tokio::test]
async fn two_clients_exchange_updates_via_realtime() {
    let harness = boot().await;

    // Two distinct users for clarity; in practice they could be the same.
    let user_a = Uuid::now_v7();
    let user_b = Uuid::now_v7();
    let token_a = mint_token(&harness, user_a);
    let token_b = mint_token(&harness, user_b);

    let mut a = connect(&harness).await;
    let mut b = connect(&harness).await;

    // AUTH on both connections.
    send_frame(
        &mut a,
        Frame::Auth {
            jwt: token_a.into_bytes().into(),
        },
    )
    .await;
    send_frame(
        &mut b,
        Frame::Auth {
            jwt: token_b.into_bytes().into(),
        },
    )
    .await;

    // OPEN_DOC + OPEN_SUBDOC on both. Each receives a SYNC_UPDATE_BATCH
    // carrying the current page state.
    let page = "page-1";
    for ws in [&mut a, &mut b] {
        send_frame(
            ws,
            Frame::OpenDoc {
                doc_id: harness.document_id,
            },
        )
        .await;
        send_frame(
            ws,
            Frame::OpenSubdoc {
                doc_id: harness.document_id,
                subdoc_guid: page.into(),
                state_vector: Bytes::new(),
            },
        )
        .await;
        let status = recv_frame(ws).await;
        assert!(matches!(
            status,
            Frame::SessionStatus {
                ref mode,
                ref role,
                document_revision: 0,
                ..
            } if mode == "edit" && role == "editor"
        ));
        // Drain the initial state snapshot.
        let initial = recv_frame(ws).await;
        assert!(matches!(initial, Frame::SyncUpdateBatch { .. }));
    }

    // Opening B publishes its default-visible cursor transition to already
    // connected peers. Consume and validate that asynchronous control frame
    // before asserting A's subsequent update acknowledgement.
    assert_visible_cursor_event(recv_frame(&mut a).await, harness.document_id, user_b);

    // Client A produces a Yrs text update locally and sends it.
    let client_a_doc = Doc::new();
    let update = build_text_update(&client_a_doc, "hello world");
    send_frame(
        &mut a,
        Frame::SyncUpdate {
            doc_id: harness.document_id,
            subdoc_guid: page.into(),
            update: Bytes::copy_from_slice(&update),
            client_seq: 1,
        },
    )
    .await;

    // Client A should receive an ACK_SEQ (PG flush completed).
    let ack = recv_frame(&mut a).await;
    let Frame::AckSeq {
        client_seq,
        batch_seq,
        ..
    } = ack
    else {
        panic!("expected AckSeq, got {ack:?}");
    };
    assert_eq!(client_seq, 1);
    assert!(batch_seq >= 1);

    // Client B should receive the SYNC_UPDATE_BATCH containing A's update.
    let broadcast = recv_frame(&mut b).await;
    let Frame::SyncUpdateBatch { merged_update, .. } = broadcast else {
        panic!("expected SyncUpdateBatch on B, got {broadcast:?}");
    };
    let client_b_doc = Doc::new();
    let parsed = Update::decode_v2(&merged_update).expect("decode broadcast");
    client_b_doc
        .transact_mut()
        .apply_update(parsed)
        .expect("apply on B");
    assert_eq!(read_text(&client_b_doc), "hello world");
}

#[tokio::test]
async fn viewer_session_receives_live_state_but_cannot_submit_updates() {
    let harness = boot().await;
    let token = mint_token_with_role(&harness, Uuid::now_v7(), "viewer");
    let mut ws = connect(&harness).await;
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
            doc_id: harness.document_id,
        },
    )
    .await;
    send_frame(
        &mut ws,
        Frame::OpenSubdoc {
            doc_id: harness.document_id,
            subdoc_guid: "page-1".into(),
            state_vector: Bytes::new(),
        },
    )
    .await;

    let status = recv_frame(&mut ws).await;
    assert!(matches!(
        status,
        Frame::SessionStatus {
            ref mode,
            ref role,
            ref reason,
            ..
        } if mode == "view" && role == "viewer" && reason == "permission"
    ));
    assert!(matches!(
        recv_frame(&mut ws).await,
        Frame::SyncUpdateBatch { .. }
    ));

    let update = build_text_update(&Doc::new(), "forbidden");
    send_frame(
        &mut ws,
        Frame::SyncUpdate {
            doc_id: harness.document_id,
            subdoc_guid: "page-1".into(),
            update: Bytes::from(update),
            client_seq: 1,
        },
    )
    .await;
    let denied = recv_frame(&mut ws).await;
    assert!(matches!(
        denied,
        Frame::Error {
            code: 4003,
            ref msg,
        } if msg.contains("not allowed to edit")
    ));
}

#[tokio::test]
async fn auth_failure_closes_connection() {
    // Server policy on bad auth is to close the connection without
    // helpful diagnostics — matches the "don't help attackers iterate
    // on tokens" stance. Either an ERROR frame followed by close, or
    // a plain disconnect, is acceptable. The test asserts only that
    // the client never observes a successful state transition.
    let harness = boot().await;
    let mut ws = connect(&harness).await;
    send_frame(
        &mut ws,
        Frame::Auth {
            jwt: Bytes::from_static(b"not-a-real-jwt"),
        },
    )
    .await;
    let next = tokio::time::timeout(Duration::from_secs(5), ws.next())
        .await
        .expect("server never closed the unauthenticated connection");
    match next {
        Some(Ok(TungMessage::Binary(b))) => {
            // Optional error frame — must indicate auth failure.
            match Frame::decode(&b).expect("decode") {
                Frame::Error { code, .. } => assert_eq!(code, 4001),
                other => panic!("expected ERROR or close, got {other:?}"),
            }
        }
        None | Some(Ok(TungMessage::Close(_)) | Err(_)) => {
            // Plain disconnect / TCP reset is acceptable — server policy
            // is "don't help attackers iterate on tokens".
        }
        Some(Ok(other)) => panic!("unexpected non-binary message: {other:?}"),
    }
}

#[tokio::test]
async fn awareness_frame_is_forwarded_to_peers() {
    let harness = boot().await;
    let user_a = Uuid::now_v7();
    let user_b = Uuid::now_v7();
    let token_a = mint_token(&harness, user_a);
    let token_b = mint_token(&harness, user_b);

    let mut a = connect(&harness).await;
    let mut b = connect(&harness).await;
    send_frame(
        &mut a,
        Frame::Auth {
            jwt: token_a.into_bytes().into(),
        },
    )
    .await;
    send_frame(
        &mut b,
        Frame::Auth {
            jwt: token_b.into_bytes().into(),
        },
    )
    .await;

    let page = "page-1";
    for ws in [&mut a, &mut b] {
        send_frame(
            ws,
            Frame::OpenDoc {
                doc_id: harness.document_id,
            },
        )
        .await;
        send_frame(
            ws,
            Frame::OpenSubdoc {
                doc_id: harness.document_id,
                subdoc_guid: page.into(),
                state_vector: Bytes::new(),
            },
        )
        .await;
        let status = recv_frame(ws).await;
        assert!(matches!(
            status,
            Frame::SessionStatus {
                ref mode,
                ref role,
                ..
            } if mode == "edit" && role == "editor"
        ));
        // Drain the initial state snapshot.
        let initial = recv_frame(ws).await;
        assert!(matches!(initial, Frame::SyncUpdateBatch { .. }));
    }

    // A emits an opaque awareness blob — the server treats the payload
    // as pass-through bytes (it is yjs's `y-protocols/awareness` format
    // in production but the realtime layer never inspects it).
    let aware_state = Bytes::from_static(b"\x01\x42cursor-state");
    send_frame(
        &mut a,
        Frame::Awareness {
            doc_id: harness.document_id,
            subdoc_guid: page.into(),
            awareness_state: aware_state.clone(),
        },
    )
    .await;

    // B receives the forwarded AWARENESS frame within at most a few
    // coalescer ticks.
    let frame = recv_frame(&mut b).await;
    let Frame::Awareness {
        awareness_state, ..
    } = frame
    else {
        panic!("expected Awareness on B, got {frame:?}");
    };
    assert_eq!(awareness_state, aware_state);
}

#[tokio::test]
async fn doc_id_mismatch_is_rejected() {
    let harness = boot().await;
    let user = Uuid::now_v7();
    let token = mint_token(&harness, user);
    let mut ws = connect(&harness).await;
    send_frame(
        &mut ws,
        Frame::Auth {
            jwt: token.into_bytes().into(),
        },
    )
    .await;
    // Try to open a document the token doesn't authorize.
    send_frame(
        &mut ws,
        Frame::OpenDoc {
            doc_id: Uuid::now_v7(),
        },
    )
    .await;
    let frame = recv_frame(&mut ws).await;
    let Frame::Error { code, .. } = frame else {
        panic!("expected error, got {frame:?}");
    };
    assert_eq!(code, 4002);
}
