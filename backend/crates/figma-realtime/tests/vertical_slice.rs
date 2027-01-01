//! Vertical-slice end-to-end test.
//!
//! Exercises the full path that a real client would walk:
//!   1. login (figma-api) -> access token
//!   2. workspace -> project -> document creation (REST)
//!   3. mint two realtime sessions (REST)
//!   4. WS connect for both users
//!   5. AUTH ▸ OPEN_DOC ▸ OPEN_SUBDOC for both
//!   6. client A sends a Yrs text update; client B observes the same
//!      string after applying the SYNC_UPDATE_BATCH
//!   7. GET /viewers returns both users
//!   8. client B disconnects; GET /viewers returns only A
//!
//! Lives in `figma-realtime/tests/` because the realtime service does
//! the heaviest orchestration; figma-api is brought in as a dev-dep.

use std::collections::HashMap;
use std::sync::atomic::AtomicBool;
use std::sync::Arc;
use std::time::Duration;

use bytes::Bytes;
use chrono::Duration as ChronoDuration;
use figma_api::{build_router as build_api_router, AppState as ApiAppState};
use figma_auth::{Argon2idHasher, JwtIssuer, JwtVerifier, RedisSessionStore};
use figma_crdt::S3PgDocStore;
use figma_protocol::realtime::Frame;
use figma_protocol::rest::{
    CreateDocumentRequest, CreateProjectRequest, CreateWorkspaceRequest, DocumentResponse,
    PasswordLoginRequest, ProjectResponse, RealtimeSessionResponse, TokenResponse, ViewersResponse,
    WorkspaceResponse,
};
use figma_realtime::rooms::{RoomLimits, Rooms, WorkerCadence};
use figma_realtime::{build_router as build_rt_router, AppState as RtAppState, RateLimits};
use figma_storage::jobs::{JobQueue, MemoryJobQueue};
use figma_storage::{pg, redis as fr, s3, PgConfig, PgPool, RedisConfig, S3Config};
use futures::{SinkExt, StreamExt};
use rsa::pkcs8::{EncodePrivateKey, EncodePublicKey, LineEnding};
use rsa::{RsaPrivateKey, RsaPublicKey};
use tokio_tungstenite::tungstenite::Message as TungMessage;
use uuid::Uuid;
use yrs::updates::decoder::Decode;
use yrs::{Doc, GetString, ReadTxn, Text, Transact, Update, WriteTxn};

const TEST_BUCKET: &str = "figma-docs-test";
const TEST_ISSUER: &str = "figma-vslice-test";
const TEST_API_AUDIENCE: &str = "figma-api";
const TEST_REALTIME_AUDIENCE: &str = "realtime";
const TEST_NODE_ID: &str = "vslice-node";

struct VSliceHarness {
    api_base: String,
    pg: PgPool,
    alice: SeededUser,
    bob: SeededUser,
    _api_task: tokio::task::JoinHandle<()>,
    _rt_task: tokio::task::JoinHandle<()>,
}

struct SeededUser {
    id: Uuid,
    email: String,
    password: String,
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

async fn seed_user(pg: &PgPool, hasher: &Argon2idHasher) -> SeededUser {
    let id = Uuid::now_v7();
    let email = format!("vslice-{id}@figma-test.local");
    let password = format!("pw-{}", Uuid::new_v4());
    let hash = hasher.hash(&password).expect("hash");
    sqlx::query!(
        r#"INSERT INTO users (id, email, password_hash, display_name) VALUES ($1, $2::citext, $3, $4)"#,
        id,
        email,
        hash.as_bytes(),
        "Vertical Slice User"
    )
    .execute(pg)
    .await
    .expect("seed user");
    SeededUser {
        id,
        email,
        password,
    }
}

#[allow(clippy::too_many_lines)]
async fn boot() -> VSliceHarness {
    let pg_cfg = PgConfig {
        url: std::env::var("DATABASE_URL").expect("DATABASE_URL"),
        max_connections: 5,
        min_connections: 1,
        connect_timeout: Duration::from_secs(5),
    };
    let redis_cfg = RedisConfig {
        url: std::env::var("REDIS_URL").expect("REDIS_URL"),
        max_size: 8,
    };
    let mut s3_cfg = S3Config::from_env().expect("S3 env");
    s3_cfg.bucket_docs = TEST_BUCKET.into();

    let pg = pg::connect(&pg_cfg).await.expect("pg");
    let redis = fr::connect(&redis_cfg).expect("redis");
    let s3_client = s3::connect(&s3_cfg);
    s3::ensure_bucket(&s3_client, TEST_BUCKET)
        .await
        .expect("bucket");

    let hasher = Argon2idHasher::default();
    let alice = seed_user(&pg, &hasher).await;
    let bob = seed_user(&pg, &hasher).await;

    let (priv_pem, pub_pem) = generate_keypair();

    // === Bring up figma-realtime first so we know its bound port. ===
    let rt_verifier =
        JwtVerifier::from_pem(&pub_pem, TEST_ISSUER, TEST_REALTIME_AUDIENCE).expect("rt verifier");
    let store = Arc::new(S3PgDocStore::new(
        pg.clone(),
        s3_client.clone(),
        redis.clone(),
        TEST_BUCKET.into(),
    ));
    // Snappy cadences so the test doesn't have to wait for batched
    // flushes between assertions.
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
    let _rt_workers = rooms
        .clone()
        .spawn_workers(redis.clone(), node_urls.clone());
    let rt_state = RtAppState {
        jwt_verifier: rt_verifier,
        api_jwt_verifier: None,
        store,
        rooms,
        redis: redis.clone(),
        node_id: TEST_NODE_ID.into(),
        pool: "standard".into(),
        node_urls,
        rate_limits: RateLimits::default(),
        draining: Arc::new(AtomicBool::new(false)),
        nats: None,
        readiness: figma_observability::readiness::ReadinessTracker::new(),
    };
    let rt_router = build_rt_router(rt_state);
    let rt_listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .expect("rt bind");
    let rt_addr = rt_listener.local_addr().expect("rt addr");
    let rt_ws_url = format!("ws://{rt_addr}/ws");
    let rt_task = tokio::spawn(async move {
        axum::serve(rt_listener, rt_router).await.expect("rt serve");
    });

    // === Bring up figma-api, configured to mint tokens pointing at the
    // realtime instance we just bound. ===
    let api_issuer = JwtIssuer::from_pem(
        &priv_pem,
        TEST_ISSUER,
        TEST_API_AUDIENCE,
        ChronoDuration::minutes(15),
    )
    .expect("api issuer");
    let api_verifier =
        JwtVerifier::from_pem(&pub_pem, TEST_ISSUER, TEST_API_AUDIENCE).expect("api verifier");
    let sessions = RedisSessionStore::new(redis.clone(), 60 * 60);
    let job_queue: Arc<dyn JobQueue> = Arc::new(MemoryJobQueue::new());
    let api_state = ApiAppState {
        pg: pg.clone(),
        redis: redis.clone(),
        jwt_issuer: api_issuer,
        jwt_verifier: api_verifier,
        hasher,
        sessions,
        realtime_audience: TEST_REALTIME_AUDIENCE.into(),
        realtime_ttl: ChronoDuration::seconds(90),
        realtime_ws_url: rt_ws_url,
        realtime_node_id: TEST_NODE_ID.into(),
        realtime_pool: "standard".into(),
        // Vertical slice runs against a single pod — leave the URL map
        // empty so the API uses its fallback (TEST_NODE_ID / rt_ws_url).
        realtime_node_urls: Arc::new(HashMap::new()),
        job_queue,
        nats: None,
        readiness: figma_observability::readiness::ReadinessTracker::new(),
        s3: None,
        s3_avatars_bucket: "figma-docs".into(),
        s3_public_base: "http://127.0.0.1:9000".into(),
    };
    let api_router = build_api_router(api_state);
    let api_listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .expect("api bind");
    let api_addr = api_listener.local_addr().expect("api addr");
    let api_base = format!("http://{api_addr}");
    let api_task = tokio::spawn(async move {
        axum::serve(api_listener, api_router)
            .await
            .expect("api serve");
    });

    VSliceHarness {
        api_base,
        pg,
        alice,
        bob,
        _api_task: api_task,
        _rt_task: rt_task,
    }
}

async fn login(client: &reqwest::Client, base: &str, user: &SeededUser) -> String {
    let body = PasswordLoginRequest {
        email: user.email.clone(),
        password: user.password.clone(),
        totp: None,
    };
    let resp = client
        .post(format!("{base}/v1/auth/password"))
        .json(&body)
        .send()
        .await
        .expect("login send");
    assert!(
        resp.status().is_success(),
        "login http status: {}",
        resp.status()
    );
    let tokens: TokenResponse = resp.json().await.expect("login decode");
    tokens.access_token
}

async fn post_json<B: serde::Serialize, R: serde::de::DeserializeOwned>(
    client: &reqwest::Client,
    base: &str,
    path: &str,
    body: &B,
    bearer: &str,
) -> R {
    let resp = client
        .post(format!("{base}{path}"))
        .bearer_auth(bearer)
        .json(body)
        .send()
        .await
        .expect("post send");
    assert!(
        resp.status().is_success(),
        "POST {path} -> {}: {}",
        resp.status(),
        resp.text().await.unwrap_or_default()
    );
    resp.json().await.expect("post decode")
}

async fn get_json<R: serde::de::DeserializeOwned>(
    client: &reqwest::Client,
    base: &str,
    path: &str,
    bearer: &str,
) -> R {
    let resp = client
        .get(format!("{base}{path}"))
        .bearer_auth(bearer)
        .send()
        .await
        .expect("get send");
    assert!(
        resp.status().is_success(),
        "GET {path} -> {}",
        resp.status()
    );
    resp.json().await.expect("get decode")
}

type ClientWs =
    tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>;

async fn ws_connect(url: &str) -> ClientWs {
    let (stream, _resp) = tokio_tungstenite::connect_async(url)
        .await
        .expect("ws connect");
    stream
}

async fn send_frame(ws: &mut ClientWs, frame: Frame) {
    let bytes = frame.encode();
    ws.send(TungMessage::Binary(bytes.to_vec().into()))
        .await
        .expect("ws send");
}

async fn recv_frame(ws: &mut ClientWs) -> Frame {
    loop {
        let next = tokio::time::timeout(Duration::from_secs(5), ws.next())
            .await
            .expect("recv timeout")
            .expect("ws closed")
            .expect("ws err");
        match next {
            TungMessage::Binary(b) => return Frame::decode(&b).expect("decode"),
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

/// Poll the `/viewers` endpoint until the predicate is satisfied or
/// the timeout elapses. Returns the final response. Used after WS
/// connect/disconnect — presence updates are async (heartbeat + TCP
/// close detection) so a single read can race the server.
async fn poll_viewers(
    client: &reqwest::Client,
    base: &str,
    doc_id: Uuid,
    bearer: &str,
    timeout: Duration,
    mut pred: impl FnMut(&ViewersResponse) -> bool,
) -> ViewersResponse {
    let deadline = tokio::time::Instant::now() + timeout;
    let mut last: Option<ViewersResponse> = None;
    while tokio::time::Instant::now() < deadline {
        let resp: ViewersResponse = get_json(
            client,
            base,
            &format!("/v1/documents/{doc_id}/viewers"),
            bearer,
        )
        .await;
        if pred(&resp) {
            return resp;
        }
        last = Some(resp);
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    panic!("viewers never satisfied predicate within {timeout:?}; last seen: {last:?}");
}

#[tokio::test]
#[allow(clippy::too_many_lines)]
async fn full_collaboration_loop_with_presence() {
    let h = boot().await;
    let http = reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
        .expect("http client");

    // 1. Logins.
    let alice_token = login(&http, &h.api_base, &h.alice).await;
    let bob_token = login(&http, &h.api_base, &h.bob).await;

    // 2. Alice creates a workspace and adds bob as editor.
    let ws: WorkspaceResponse = post_json(
        &http,
        &h.api_base,
        "/v1/workspaces",
        &CreateWorkspaceRequest {
            name: "Vertical Slice WS".into(),
        },
        &alice_token,
    )
    .await;
    // No "create member" DTO crossover concerns — use raw JSON to keep
    // the helper monomorphic.
    let add_resp = http
        .post(format!("{}/v1/workspaces/{}/members", h.api_base, ws.id))
        .bearer_auth(&alice_token)
        .json(&serde_json::json!({ "user_id": h.bob.id, "role": "editor" }))
        .send()
        .await
        .expect("add member send");
    assert!(
        add_resp.status().is_success(),
        "add member: {}",
        add_resp.status()
    );

    // 3. Project + document.
    let project: ProjectResponse = post_json(
        &http,
        &h.api_base,
        &format!("/v1/workspaces/{}/projects", ws.id),
        &CreateProjectRequest {
            name: "Sprint".into(),
        },
        &alice_token,
    )
    .await;
    let doc: DocumentResponse = post_json(
        &http,
        &h.api_base,
        "/v1/documents",
        &CreateDocumentRequest {
            workspace_id: ws.id,
            project_id: Some(project.id),
            name: "Untitled".into(),
            draft: false,
            kind: None,
        },
        &alice_token,
    )
    .await;
    assert_eq!(doc.workspace_id, ws.id);
    assert_eq!(doc.project_id, Some(project.id));

    // 4. Both users mint realtime sessions.
    let alice_session: RealtimeSessionResponse = post_json(
        &http,
        &h.api_base,
        &format!("/v1/documents/{}/session", doc.id),
        &serde_json::json!({}),
        &alice_token,
    )
    .await;
    let bob_session: RealtimeSessionResponse = post_json(
        &http,
        &h.api_base,
        &format!("/v1/documents/{}/session", doc.id),
        &serde_json::json!({}),
        &bob_token,
    )
    .await;
    assert_eq!(alice_session.ws_url, bob_session.ws_url);

    // 5. WS connect + AUTH + OPEN_DOC + OPEN_SUBDOC for both.
    let mut a_ws = ws_connect(&alice_session.ws_url).await;
    let mut b_ws = ws_connect(&bob_session.ws_url).await;
    send_frame(
        &mut a_ws,
        Frame::Auth {
            jwt: alice_session.token.into_bytes().into(),
        },
    )
    .await;
    send_frame(
        &mut b_ws,
        Frame::Auth {
            jwt: bob_session.token.into_bytes().into(),
        },
    )
    .await;

    let page = "page-1";
    for ws_conn in [&mut a_ws, &mut b_ws] {
        send_frame(ws_conn, Frame::OpenDoc { doc_id: doc.id }).await;
        send_frame(
            ws_conn,
            Frame::OpenSubdoc {
                doc_id: doc.id,
                subdoc_guid: page.into(),
                state_vector: Bytes::new(),
            },
        )
        .await;
        let status = recv_frame(ws_conn).await;
        assert!(matches!(
            status,
            Frame::SessionStatus { ref mode, .. } if mode == "edit"
        ));
        // The realtime server emits the current state as a
        // SYNC_UPDATE_BATCH right after OPEN_SUBDOC.
        let initial = recv_frame(ws_conn).await;
        assert!(matches!(initial, Frame::SyncUpdateBatch { .. }));
    }

    // Bob's join is an asynchronous room-control transition for Alice. Keep
    // the integration sequence honest by validating it before Alice's ACK.
    assert_visible_cursor_event(recv_frame(&mut a_ws).await, doc.id, h.bob.id);

    // 6. Both viewers should now appear in /viewers (presence touched
    //    on OPEN_SUBDOC).
    let viewers = poll_viewers(
        &http,
        &h.api_base,
        doc.id,
        &alice_token,
        Duration::from_secs(5),
        |v| {
            v.viewers.iter().any(|e| e.user_id == h.alice.id)
                && v.viewers.iter().any(|e| e.user_id == h.bob.id)
        },
    )
    .await;
    assert_eq!(viewers.viewers.len(), 2);

    // 7. Alice sends a Yrs text update.
    let client_a_doc = Doc::new();
    let update = build_text_update(&client_a_doc, "hello vertical slice");
    send_frame(
        &mut a_ws,
        Frame::SyncUpdate {
            doc_id: doc.id,
            subdoc_guid: page.into(),
            update: Bytes::copy_from_slice(&update),
            client_seq: 1,
        },
    )
    .await;

    // Alice receives ACK_SEQ after PG flush; bob receives the
    // SYNC_UPDATE_BATCH after the 60 Hz (5 ms here) batcher tick.
    // The order between A's ACK and B's BATCH is not guaranteed, so we
    // wait for both in their own streams.
    let ack = recv_frame(&mut a_ws).await;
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

    let broadcast = recv_frame(&mut b_ws).await;
    let Frame::SyncUpdateBatch { merged_update, .. } = broadcast else {
        panic!("expected SyncUpdateBatch on B, got {broadcast:?}");
    };
    let client_b_doc = Doc::new();
    let parsed = Update::decode_v2(&merged_update).expect("decode broadcast");
    client_b_doc
        .transact_mut()
        .apply_update(parsed)
        .expect("apply on B");
    assert_eq!(read_text(&client_b_doc), "hello vertical slice");

    // 8. Bob disconnects → /viewers must drop to just Alice.
    drop(b_ws);
    let viewers = poll_viewers(
        &http,
        &h.api_base,
        doc.id,
        &alice_token,
        Duration::from_secs(5),
        |v| v.viewers.len() == 1 && v.viewers[0].user_id == h.alice.id,
    )
    .await;
    assert_eq!(viewers.viewers.len(), 1);
    assert_eq!(viewers.viewers[0].user_id, h.alice.id);

    // Reaffirm that the document persisted what A sent — a third client
    // could cold-open and recover the same state. We assert via the
    // store directly (avoids reconnecting another WS just for the
    // smoke).
    let row = sqlx::query!(
        r#"SELECT latest_update_seq FROM documents WHERE id = $1"#,
        doc.id
    )
    .fetch_one(&h.pg)
    .await
    .expect("doc row");
    assert!(row.latest_update_seq >= 1);
}
