//! Multi-pod routing test for M6.2.
//!
//! Boots two `figma-realtime` pods (with distinct `node_id`s) plus an
//! API instance, all backed by the same Postgres + Redis + S3. Exercises
//! the claim-or-MIGRATE handshake:
//!
//!   1. Alice mints a realtime token pinned to `node-a` and connects to
//!      pod A. AUTH succeeds, OPEN_DOC claims the doc lease for `node-a`.
//!   2. Bob mints a realtime token pinned to `node-b` and connects to
//!      pod B. AUTH succeeds, OPEN_DOC tries to claim, sees `node-a`
//!      already owns the doc, and emits `MIGRATE { new_url: pod-a }`
//!      before closing the connection.
//!
//! Also verifies that an AUTH frame whose `node` claim doesn't match the
//! pod's configured `node_id` is rejected with the standard auth-failure
//! signal — without this guard, the API could accidentally pin a doc to
//! the wrong pod by routing a token to the wrong URL.

#![allow(clippy::too_many_lines)]

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use bytes::Bytes;
use chrono::Duration as ChronoDuration;
use figma_auth::{Argon2idHasher, JwtIssuer, JwtVerifier, RedisSessionStore};
use figma_crdt::S3PgDocStore;
use figma_protocol::realtime::Frame;
use figma_protocol::rest::{
    CreateDocumentRequest, CreateWorkspaceRequest, DocumentResponse, PasswordLoginRequest,
    RealtimeSessionResponse, TokenResponse, WorkspaceResponse,
};
use figma_realtime::rooms::{RoomLimits, Rooms, WorkerCadence};
use figma_realtime::{build_router as build_rt_router, AppState as RtAppState, RateLimits};
use figma_storage::jobs::{JobQueue, MemoryJobQueue};
use figma_storage::routing::{deregister_node, heartbeat_node};
use figma_storage::{pg, redis as fr, s3, PgConfig, PgPool, RedisConfig, S3Client, S3Config};
use futures::{SinkExt, StreamExt};
use rsa::pkcs8::{EncodePrivateKey, EncodePublicKey, LineEnding};
use rsa::{RsaPrivateKey, RsaPublicKey};
use tokio_tungstenite::tungstenite::Message as TungMessage;
use uuid::Uuid;
use yrs::updates::decoder::Decode;
use yrs::{Doc, GetString, ReadTxn, Text, Transact, Update, WriteTxn};

const TEST_BUCKET: &str = "figma-docs-test";
const TEST_ISSUER: &str = "figma-migrate-test";
const TEST_API_AUDIENCE: &str = "figma-api";
const TEST_REALTIME_AUDIENCE: &str = "realtime";
const NODE_A: &str = "migrate-node-a";
const NODE_B: &str = "migrate-node-b";

// These integration cases intentionally exercise the same externally visible
// Redis node ids. Keep their boots/drains isolated so one case cannot
// deregister or replace another case's test pod while assertions are running.
static EXTERNAL_ROUTING_STATE_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

type ClientWs =
    tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>;

struct PodRig {
    ws_url: String,
    node_id: String,
    rooms: Arc<Rooms>,
    redis: figma_storage::RedisPool,
    draining: Arc<AtomicBool>,
    _task: tokio::task::JoinHandle<()>,
}

struct Harness {
    api_base: String,
    pg: PgPool,
    pod_a: PodRig,
    pod_b: PodRig,
    /// Issuer that signs both API access tokens and realtime tokens —
    /// we mint realtime tokens by hand in this test (instead of going
    /// through `/v1/documents/:id/session`) so we can pin them to a
    /// specific node id without waiting on M6.3 routing logic.
    realtime_issuer: JwtIssuer,
    alice: SeededUser,
    bob: SeededUser,
    _api_task: tokio::task::JoinHandle<()>,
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
    let email = format!("migrate-{id}@figma-test.local");
    let password = format!("pw-{}", Uuid::new_v4());
    let hash = hasher.hash(&password).expect("hash");
    sqlx::query!(
        r#"INSERT INTO users (id, email, password_hash, display_name) VALUES ($1, $2::citext, $3, $4)"#,
        id,
        email,
        hash.as_bytes(),
        "Migrate Test User"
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

async fn boot_realtime_pod(
    pg: PgPool,
    redis: figma_storage::RedisPool,
    s3_client: S3Client,
    rt_verifier: JwtVerifier,
    node_id: &'static str,
    node_urls: HashMap<String, String>,
) -> PodRig {
    let store = Arc::new(S3PgDocStore::new(
        pg,
        s3_client,
        redis.clone(),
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
    let node_urls = Arc::new(node_urls);
    let _workers = rooms
        .clone()
        .spawn_workers(redis.clone(), node_urls.clone());
    let draining = Arc::new(AtomicBool::new(false));
    let state = RtAppState {
        jwt_verifier: rt_verifier,
        api_jwt_verifier: None,
        store,
        rooms: rooms.clone(),
        redis: redis.clone(),
        node_id: node_id.into(),
        pool: "standard".into(),
        node_urls,
        rate_limits: RateLimits::default(),
        draining: draining.clone(),
        nats: None,
        readiness: figma_observability::readiness::ReadinessTracker::new(),
    };
    let router = build_rt_router(state);
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .expect("bind");
    let addr = listener.local_addr().expect("addr");
    let ws_url = format!("ws://{addr}/ws");
    let task = tokio::spawn(async move {
        axum::serve(listener, router).await.expect("rt serve");
    });
    PodRig {
        ws_url,
        node_id: node_id.to_string(),
        rooms,
        redis,
        draining,
        _task: task,
    }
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

    // Build the two realtime pods with *placeholder* node_urls maps,
    // then patch the maps after we know each pod's bound port. We do
    // that by building each verifier up-front and reusing them.
    let rt_verifier_a =
        JwtVerifier::from_pem(&pub_pem, TEST_ISSUER, TEST_REALTIME_AUDIENCE).expect("verifier a");
    let rt_verifier_b =
        JwtVerifier::from_pem(&pub_pem, TEST_ISSUER, TEST_REALTIME_AUDIENCE).expect("verifier b");

    // Bind pod A first; build pod B with knowledge of A's URL; then
    // patch... well, simplest: bind both with empty maps, then bring
    // them up. Since pod A is the *owner* in this test, only pod B
    // needs to know A's URL to populate the MIGRATE frame.
    let pod_a = boot_realtime_pod(
        pg.clone(),
        redis.clone(),
        s3_client.clone(),
        rt_verifier_a,
        NODE_A,
        HashMap::new(),
    )
    .await;
    // Pod B's node_urls maps NODE_A -> pod A's ws URL — this is what
    // the MIGRATE frame returns to a misrouted client.
    let mut b_urls = HashMap::new();
    b_urls.insert(NODE_A.to_string(), pod_a.ws_url.clone());
    let pod_b = boot_realtime_pod(
        pg.clone(),
        redis.clone(),
        s3_client.clone(),
        rt_verifier_b,
        NODE_B,
        b_urls,
    )
    .await;

    // Bring up the API. `realtime_ws_url` and `realtime_node_id` point
    // at pod A by default; we mint Bob's token by hand against pod B.
    let api_issuer = JwtIssuer::from_pem(
        &priv_pem,
        TEST_ISSUER,
        TEST_API_AUDIENCE,
        ChronoDuration::minutes(15),
    )
    .expect("api issuer");
    let api_verifier =
        JwtVerifier::from_pem(&pub_pem, TEST_ISSUER, TEST_API_AUDIENCE).expect("api verifier");
    // Separate JwtIssuer just for minting realtime tokens — same key,
    // different audience.
    let realtime_issuer = JwtIssuer::from_pem(
        &priv_pem,
        TEST_ISSUER,
        TEST_REALTIME_AUDIENCE,
        ChronoDuration::seconds(90),
    )
    .expect("realtime issuer");

    let sessions = RedisSessionStore::new(redis.clone(), 60 * 60);
    let job_queue: Arc<dyn JobQueue> = Arc::new(MemoryJobQueue::new());
    let mut realtime_node_urls = HashMap::new();
    realtime_node_urls.insert(NODE_A.to_string(), pod_a.ws_url.clone());
    realtime_node_urls.insert(NODE_B.to_string(), pod_b.ws_url.clone());
    let api_state = figma_api::AppState {
        pg: pg.clone(),
        redis: redis.clone(),
        jwt_issuer: api_issuer,
        jwt_verifier: api_verifier,
        hasher,
        sessions,
        realtime_audience: TEST_REALTIME_AUDIENCE.into(),
        realtime_ttl: ChronoDuration::seconds(90),
        realtime_ws_url: pod_a.ws_url.clone(),
        realtime_node_id: NODE_A.into(),
        realtime_pool: "standard".into(),
        realtime_node_urls: Arc::new(realtime_node_urls),
        job_queue,
        nats: None,
        readiness: figma_observability::readiness::ReadinessTracker::new(),
        s3: None,
        s3_avatars_bucket: "figma-docs".into(),
        s3_public_base: "http://127.0.0.1:9000".into(),
    };
    let api_router = figma_api::build_router(api_state);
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

    Harness {
        api_base,
        pg,
        pod_a,
        pod_b,
        realtime_issuer,
        alice,
        bob,
        _api_task: api_task,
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
        // The in-process server has no socket ConnectInfo, so an omitted proxy
        // header collapses every integration case into the production
        // limiter's global `unknown` IP bucket. Keep unrelated seeded users
        // isolated while still exercising the real auth limiter.
        .header("x-forwarded-for", format!("migrate-test-{}", user.id))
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

fn build_text_update(doc: &Doc, append: &str) -> Vec<u8> {
    let pre_sv = doc.transact().state_vector();
    {
        let mut txn = doc.transact_mut();
        let text = txn.get_or_insert_text("text");
        let len = text.len(&txn);
        text.insert(&mut txn, len, append);
    }
    doc.transact().encode_state_as_update_v2(&pre_sv)
}

async fn connect_routed_session(
    session: &RealtimeSessionResponse,
    state_vector: Bytes,
    page: &str,
) -> (ClientWs, Bytes) {
    let mut ws = ws_connect(&session.ws_url).await;
    send_frame(
        &mut ws,
        Frame::Auth {
            jwt: session.token.clone().into_bytes().into(),
        },
    )
    .await;
    send_frame(
        &mut ws,
        Frame::OpenDoc {
            doc_id: session.doc_id,
        },
    )
    .await;
    let status = recv_frame(&mut ws).await;
    assert!(matches!(
        status,
        Frame::SessionStatus { ref mode, .. } if mode == "edit"
    ));
    send_frame(
        &mut ws,
        Frame::OpenSubdoc {
            doc_id: session.doc_id,
            subdoc_guid: page.to_string(),
            state_vector,
        },
    )
    .await;
    let initial = recv_frame(&mut ws).await;
    let Frame::SyncUpdateBatch { merged_update, .. } = initial else {
        panic!("expected initial SyncUpdateBatch, got {initial:?}");
    };
    (ws, merged_update)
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
            subdoc_guid: page.to_string(),
            update: Bytes::copy_from_slice(update),
            client_seq,
        },
    )
    .await;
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

async fn wait_for_owner(
    redis: &figma_storage::RedisPool,
    doc_id: Uuid,
) -> figma_storage::routing::OwnerRecord {
    let deadline = Instant::now() + Duration::from_secs(5);
    loop {
        if let Some(owner) = figma_storage::routing::read_owner(redis, doc_id)
            .await
            .expect("read owner")
        {
            return owner;
        }
        assert!(
            Instant::now() < deadline,
            "OPEN_DOC did not publish an owner lease within 5 seconds"
        );
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
}

#[tokio::test]
async fn second_pod_migrates_client_to_owning_pod() {
    let _external_routing_state = EXTERNAL_ROUTING_STATE_LOCK.lock().await;
    let h = boot().await;
    let http = reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
        .expect("http client");

    // ── Setup: API-side workspace + document, shared ACL ──────────────
    let alice_token = login(&http, &h.api_base, &h.alice).await;
    let _bob_token = login(&http, &h.api_base, &h.bob).await;
    let ws: WorkspaceResponse = post_json(
        &http,
        &h.api_base,
        "/v1/workspaces",
        &CreateWorkspaceRequest {
            name: "Migrate Test WS".into(),
        },
        &alice_token,
    )
    .await;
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
    let doc: DocumentResponse = post_json(
        &http,
        &h.api_base,
        "/v1/documents",
        &CreateDocumentRequest {
            workspace_id: ws.id,
            project_id: None,
            name: "MigrateDoc".into(),
            draft: false,
            kind: None,
        },
        &alice_token,
    )
    .await;

    // ── 1) Alice connects to pod A and claims the doc ─────────────────
    let alice_token = h
        .realtime_issuer
        .issue_realtime(
            h.alice.id,
            doc.id,
            ws.id,
            "editor",
            NODE_A,
            TEST_REALTIME_AUDIENCE,
            ChronoDuration::seconds(90),
        )
        .expect("mint alice realtime");
    let mut alice_ws = ws_connect(&h.pod_a.ws_url).await;
    send_frame(
        &mut alice_ws,
        Frame::Auth {
            jwt: alice_token.into_bytes().into(),
        },
    )
    .await;
    send_frame(&mut alice_ws, Frame::OpenDoc { doc_id: doc.id }).await;
    // We don't expect a response to OPEN_DOC on success — the client
    // typically follows up with OPEN_SUBDOC. Poll the actual lease
    // rather than sleeping a fixed 150ms: CI and debug builds can
    // legitimately take longer to schedule the just-upgraded socket.
    let owner_redis = figma_storage::redis::connect(&RedisConfig {
        url: std::env::var("REDIS_URL").expect("REDIS_URL"),
        max_size: 2,
    })
    .expect("redis");
    let owner = wait_for_owner(&owner_redis, doc.id).await;
    assert_eq!(
        owner.node_id, NODE_A,
        "alice's OPEN_DOC should pin the lease to node-a"
    );

    // ── 2) Bob mints a node-b token and connects to pod B ─────────────
    let bob_authz_epoch =
        figma_storage::authz::current_realtime_authz_epoch(&h.pod_b.redis, ws.id, h.bob.id)
            .await
            .expect("read bob authorization epoch");
    let bob_token = h
        .realtime_issuer
        .issue_realtime_with_authz_epoch(
            h.bob.id,
            doc.id,
            ws.id,
            "editor",
            NODE_B,
            TEST_REALTIME_AUDIENCE,
            ChronoDuration::seconds(90),
            bob_authz_epoch,
        )
        .expect("mint bob realtime");
    let mut bob_ws = ws_connect(&h.pod_b.ws_url).await;
    send_frame(
        &mut bob_ws,
        Frame::Auth {
            jwt: bob_token.into_bytes().into(),
        },
    )
    .await;
    send_frame(&mut bob_ws, Frame::OpenDoc { doc_id: doc.id }).await;

    // Pod B should claim, see foreign owner, and emit MIGRATE with the
    // URL of pod A.
    let frame = recv_frame(&mut bob_ws).await;
    let Frame::Migrate {
        new_url,
        node_id,
        token,
    } = frame
    else {
        panic!("expected MIGRATE on bob, got {frame:?}");
    };
    assert_eq!(
        new_url, h.pod_a.ws_url,
        "MIGRATE should redirect to pod A's ws URL"
    );
    assert_eq!(node_id, NODE_A, "MIGRATE should stamp the owning node's id");
    assert!(
        token.is_empty(),
        "M6.2 leaves the MIGRATE token empty — client re-mints via the API"
    );

    // Pod B should also close the connection cleanly. Drain the next
    // event; a Close or stream-end is acceptable.
    let next = tokio::time::timeout(Duration::from_secs(2), bob_ws.next()).await;
    match next {
        Ok(None | Some(Ok(TungMessage::Close(_)) | Err(_))) | Err(_) => {}
        Ok(Some(Ok(other))) => {
            panic!("expected close after MIGRATE, got {other:?}");
        }
    }

    // ── Cleanup: explicit. Test row stays in PG; that's fine since the
    //   table accepts repeated test rows.
    drop(alice_ws);
    let _ = &h.pg;
}

#[tokio::test]
async fn drained_owner_reroutes_cold_loads_and_continues_durable_writes() {
    let _external_routing_state = EXTERNAL_ROUTING_STATE_LOCK.lock().await;
    let h = boot().await;
    let http = reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
        .expect("http client");
    let alice_access = login(&http, &h.api_base, &h.alice).await;
    let workspace: WorkspaceResponse = post_json(
        &http,
        &h.api_base,
        "/v1/workspaces",
        &CreateWorkspaceRequest {
            name: "Multi-node recovery WS".into(),
        },
        &alice_access,
    )
    .await;
    let document: DocumentResponse = post_json(
        &http,
        &h.api_base,
        "/v1/documents",
        &CreateDocumentRequest {
            workspace_id: workspace.id,
            project_id: None,
            name: "Multi-node recovery doc".into(),
            draft: false,
            kind: None,
        },
        &alice_access,
    )
    .await;

    heartbeat_node(&h.pod_a.redis, NODE_A, "standard")
        .await
        .expect("heartbeat node a");
    heartbeat_node(&h.pod_b.redis, NODE_B, "standard")
        .await
        .expect("heartbeat node b");

    let first_session: RealtimeSessionResponse = post_json(
        &http,
        &h.api_base,
        &format!("/v1/documents/{}/session", document.id),
        &serde_json::json!({}),
        &alice_access,
    )
    .await;
    let (owner_pod, replacement_pod) = if first_session.ws_url == h.pod_a.ws_url {
        (&h.pod_a, &h.pod_b)
    } else if first_session.ws_url == h.pod_b.ws_url {
        (&h.pod_b, &h.pod_a)
    } else {
        panic!("session routed to unknown URL {}", first_session.ws_url);
    };

    let page = format!("migration-page-{}", Uuid::new_v4());
    let client_doc = Doc::new();
    let (mut owner_ws, initial) = connect_routed_session(&first_session, Bytes::new(), &page).await;
    assert!(
        initial.is_empty(),
        "fresh migration page should begin empty"
    );
    let first_update = build_text_update(&client_doc, "before-migrate");
    send_sync_update_and_ack(&mut owner_ws, document.id, &page, &first_update, 1).await;
    let owner = wait_for_owner(&owner_pod.redis, document.id).await;
    assert_eq!(owner.node_id, owner_pod.node_id);

    let drain_started = Instant::now();
    owner_pod.draining.store(true, Ordering::Release);
    deregister_node(&owner_pod.redis, &owner_pod.node_id, "standard")
        .await
        .expect("deregister owner");
    let drain_summary = owner_pod.rooms.drain(&owner_pod.redis).await;
    assert_eq!(drain_summary.released_leases, 1);
    assert!(drain_summary.migrated_clients >= 1);

    let migrate_ms = loop {
        match recv_frame(&mut owner_ws).await {
            Frame::Migrate { .. } => {
                break u64::try_from(drain_started.elapsed().as_millis()).unwrap_or(u64::MAX);
            }
            Frame::Error { .. } | Frame::SyncUpdateBatch { .. } => {}
            other => panic!("unexpected frame while awaiting drain MIGRATE: {other:?}"),
        }
    };

    // Refresh the survivor heartbeat immediately before re-routing so this
    // assertion is independent of how long the RSA/test setup took.
    heartbeat_node(&replacement_pod.redis, &replacement_pod.node_id, "standard")
        .await
        .expect("refresh replacement heartbeat");
    let reroute_started = Instant::now();
    let second_session: RealtimeSessionResponse = post_json(
        &http,
        &h.api_base,
        &format!("/v1/documents/{}/session", document.id),
        &serde_json::json!({}),
        &alice_access,
    )
    .await;
    assert_eq!(second_session.ws_url, replacement_pod.ws_url);
    assert_ne!(second_session.ws_url, owner_pod.ws_url);

    let (mut replacement_ws, recovered) =
        connect_routed_session(&second_session, Bytes::new(), &page).await;
    let recovery_ms = u64::try_from(reroute_started.elapsed().as_millis()).unwrap_or(u64::MAX);
    assert!(
        !recovered.is_empty(),
        "replacement cold-load must return the durable pre-drain update"
    );
    let recovered_doc = Doc::new();
    recovered_doc
        .transact_mut()
        .apply_update(Update::decode_v2(&recovered).expect("decode recovered update"))
        .expect("apply recovered update");
    {
        let txn = recovered_doc.transact();
        assert_eq!(
            txn.get_text("text")
                .expect("recovered text")
                .get_string(&txn),
            "before-migrate"
        );
    }

    let second_update = build_text_update(&recovered_doc, "-after-migrate");
    send_sync_update_and_ack(&mut replacement_ws, document.id, &page, &second_update, 2).await;

    let third_session: RealtimeSessionResponse = post_json(
        &http,
        &h.api_base,
        &format!("/v1/documents/{}/session", document.id),
        &serde_json::json!({}),
        &alice_access,
    )
    .await;
    assert_eq!(third_session.ws_url, replacement_pod.ws_url);
    let (_verification_ws, full_state) =
        connect_routed_session(&third_session, Bytes::new(), &page).await;
    let verification_doc = Doc::new();
    verification_doc
        .transact_mut()
        .apply_update(Update::decode_v2(&full_state).expect("decode verification state"))
        .expect("apply verification state");
    {
        let txn = verification_doc.transact();
        assert_eq!(
            txn.get_text("text")
                .expect("verification text")
                .get_string(&txn),
            "before-migrate-after-migrate"
        );
    }

    println!(
        "{}",
        serde_json::json!({
            "owner_node": owner_pod.node_id,
            "replacement_node": replacement_pod.node_id,
            "migrate_observed_ms": migrate_ms,
            "reroute_and_cold_load_ms": recovery_ms,
            "released_leases": drain_summary.released_leases,
            "migrated_clients": drain_summary.migrated_clients,
            "durable_state": "before-migrate-after-migrate",
        })
    );

    let _ = deregister_node(&h.pod_a.redis, NODE_A, "standard").await;
    let _ = deregister_node(&h.pod_b.redis, NODE_B, "standard").await;
}

#[tokio::test]
async fn auth_rejected_when_token_node_mismatches_pod() {
    let _external_routing_state = EXTERNAL_ROUTING_STATE_LOCK.lock().await;
    // Boot a single pod; mint a token claiming a *different* node id;
    // confirm the pod rejects AUTH. This is the negative case that
    // protects against an API mis-routing a client to the wrong pod.
    let h = boot().await;
    let alice_token = h
        .realtime_issuer
        .issue_realtime(
            h.alice.id,
            // doc id doesn't matter — we never get past AUTH.
            Uuid::now_v7(),
            Uuid::now_v7(),
            "editor",
            "some-other-node",
            TEST_REALTIME_AUDIENCE,
            ChronoDuration::seconds(90),
        )
        .expect("mint mismatched token");
    let mut ws = ws_connect(&h.pod_a.ws_url).await;
    send_frame(
        &mut ws,
        Frame::Auth {
            jwt: alice_token.into_bytes().into(),
        },
    )
    .await;

    let next = tokio::time::timeout(Duration::from_secs(5), ws.next())
        .await
        .expect("server never closed mismatched-node AUTH");
    match next {
        Some(Ok(TungMessage::Binary(b))) => match Frame::decode(&b).expect("decode") {
            Frame::Error { code, .. } => {
                assert_eq!(code, 4001, "expected AuthInvalid wire code");
            }
            other => panic!("expected ERROR or close, got {other:?}"),
        },
        None | Some(Ok(TungMessage::Close(_)) | Err(_)) => {
            // Plain disconnect is also acceptable — same policy as the
            // other auth-failure paths.
        }
        Some(Ok(other)) => panic!("unexpected ws message: {other:?}"),
    }
}
