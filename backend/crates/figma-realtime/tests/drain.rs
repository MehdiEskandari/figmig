//! End-to-end test for the M7+ graceful-drain protocol.
//!
//! Drives the same operations the `figma-realtime` binary's
//! SIGTERM handler would run, but invoked directly so the test can
//! drive timing precisely. Asserts the four observable effects:
//!
//!   1. A subscriber on `sys.routing.draining` receives the JSON
//!      announcement carrying our `node_id` + `pool`.
//!   2. The `realtime_nodes:{pool}` ZSET no longer lists the node;
//!      `is_node_alive(node)` returns false.
//!   3. Any client subscribed to a doc owned by the draining pod
//!      receives a `MIGRATE{empty}` frame.
//!   4. The `doc_owner:{doc_id}` key is gone — another pod can
//!      immediately reclaim the lease.
//!
//! Also exercises the `AppState::draining` short-circuit: an
//! `OPEN_DOC` frame from a fresh connection after the flag flips
//! receives `MIGRATE` without the orchestrator ever calling
//! `claim_owner`.

#![allow(clippy::too_many_lines)]

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use bytes::Bytes;
use chrono::Duration as ChronoDuration;
use figma_auth::{JwtIssuer, JwtVerifier};
use figma_crdt::S3PgDocStore;
use figma_protocol::realtime::Frame;
use figma_realtime::rooms::{RoomLimits, Rooms, WorkerCadence};
use figma_realtime::{build_router, AppState, RateLimits};
use figma_storage::routing::{
    claim_owner, deregister_node, heartbeat_node, is_node_alive, list_alive_nodes,
    publish_draining, read_owner, ClaimOutcome, DrainAnnouncement, DRAIN_SUBJECT,
};
use figma_storage::{pg, redis as fr, s3, PgConfig, PgPool, RedisConfig, S3Config};
use futures::{SinkExt, StreamExt};
use rsa::pkcs8::{EncodePrivateKey, EncodePublicKey, LineEnding};
use rsa::{RsaPrivateKey, RsaPublicKey};
use tokio_tungstenite::tungstenite::Message as TungMessage;
use uuid::Uuid;

const TEST_BUCKET: &str = "figma-docs-test";
const TEST_ISSUER: &str = "figma-drain-test";
const TEST_AUDIENCE: &str = "realtime";

type ClientWs =
    tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>;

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

struct Pod {
    ws_url: String,
    rooms: Arc<Rooms>,
    redis: figma_storage::RedisPool,
    draining: Arc<AtomicBool>,
    node_id: String,
    pool: String,
    _server_task: tokio::task::JoinHandle<()>,
}

async fn seed_doc(pg: &PgPool) -> (Uuid, Uuid, Uuid) {
    let owner = Uuid::now_v7();
    let workspace_id = Uuid::now_v7();
    let document_id = Uuid::now_v7();
    sqlx::query!(
        r#"INSERT INTO users (id, email, display_name) VALUES ($1, $2::citext, $3)"#,
        owner,
        format!("drain-{owner}@figma-test.local"),
        "Drain Test Owner"
    )
    .execute(pg)
    .await
    .expect("seed user");
    sqlx::query!(
        r#"INSERT INTO workspaces (id, name) VALUES ($1, $2)"#,
        workspace_id,
        "Drain Test WS"
    )
    .execute(pg)
    .await
    .expect("seed ws");
    sqlx::query!(
        r#"INSERT INTO documents (id, workspace_id, name, owner_user_id, storage_bucket)
           VALUES ($1, $2, $3, $4, $5)"#,
        document_id,
        workspace_id,
        "Drain Test Doc",
        owner,
        TEST_BUCKET
    )
    .execute(pg)
    .await
    .expect("seed doc");
    (owner, workspace_id, document_id)
}

async fn boot_pod(pub_pem: Vec<u8>, node_id: &str, pool: &str) -> Pod {
    let pg_cfg = PgConfig {
        url: std::env::var("DATABASE_URL").expect("DATABASE_URL"),
        max_connections: 4,
        min_connections: 1,
        connect_timeout: Duration::from_secs(5),
    };
    let redis_cfg = RedisConfig {
        url: std::env::var("REDIS_URL").expect("REDIS_URL"),
        max_size: 4,
    };
    let mut s3_cfg = S3Config::from_env().expect("S3 env");
    s3_cfg.bucket_docs = TEST_BUCKET.into();

    let pg = pg::connect(&pg_cfg).await.expect("pg");
    let redis = fr::connect(&redis_cfg).expect("redis");
    let s3_client = s3::connect(&s3_cfg);
    s3::ensure_bucket(&s3_client, TEST_BUCKET)
        .await
        .expect("bucket");

    let verifier = JwtVerifier::from_pem(&pub_pem, TEST_ISSUER, TEST_AUDIENCE).expect("verifier");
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
    let node_urls = Arc::new(HashMap::<String, String>::new());
    let _workers = rooms
        .clone()
        .spawn_workers(redis.clone(), node_urls.clone());
    let draining = Arc::new(AtomicBool::new(false));

    // Heartbeat once synchronously so list_alive_nodes(pool) sees us.
    heartbeat_node(&redis, node_id, pool)
        .await
        .expect("initial heartbeat");

    let state = AppState {
        jwt_verifier: verifier,
        api_jwt_verifier: None,
        store,
        rooms: rooms.clone(),
        redis: redis.clone(),
        node_id: node_id.to_owned().into(),
        pool: pool.to_owned().into(),
        node_urls,
        rate_limits: RateLimits::default(),
        draining: draining.clone(),
        nats: None,
        readiness: figma_observability::readiness::ReadinessTracker::new(),
    };
    let router = build_router(state);
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .expect("bind");
    let addr = listener.local_addr().expect("addr");
    let ws_url = format!("ws://{addr}/ws");
    let task = tokio::spawn(async move {
        axum::serve(listener, router).await.expect("serve");
    });
    Pod {
        ws_url,
        rooms,
        redis,
        draining,
        node_id: node_id.to_owned(),
        pool: pool.to_owned(),
        _server_task: task,
    }
}

fn mint_token(
    issuer: &JwtIssuer,
    user_id: Uuid,
    document_id: Uuid,
    workspace_id: Uuid,
    node_id: &str,
) -> String {
    issuer
        .issue_realtime(
            user_id,
            document_id,
            workspace_id,
            "editor",
            node_id,
            TEST_AUDIENCE,
            ChronoDuration::seconds(90),
        )
        .expect("issue realtime")
}

async fn ws_connect(url: &str) -> ClientWs {
    let (stream, _) = tokio_tungstenite::connect_async(url)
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

async fn recv_frame(ws: &mut ClientWs, timeout: Duration) -> Frame {
    let next = tokio::time::timeout(timeout, ws.next())
        .await
        .expect("recv timeout")
        .expect("stream closed")
        .expect("ws err");
    match next {
        TungMessage::Binary(b) => Frame::decode(&b).expect("decode"),
        other => panic!("expected binary frame, got {other:?}"),
    }
}

// ── Tests ─────────────────────────────────────────────────────────────

#[tokio::test]
async fn drain_kicks_subscriber_releases_lease_and_announces() {
    let (_priv_pem, pub_pem) = generate_keypair();
    let (priv_pem_local, _) = generate_keypair();
    let issuer = JwtIssuer::from_pem(
        &priv_pem_local,
        TEST_ISSUER,
        TEST_AUDIENCE,
        ChronoDuration::seconds(90),
    )
    .expect("issuer");
    // Use the matching keypair so the verifier accepts our tokens.
    let (priv_pem, pub_pem) = (priv_pem_local.clone(), {
        let _ = pub_pem;
        rsa_public_pem_for(&priv_pem_local)
    });
    let _ = priv_pem;

    let pool_name = format!("drain-pool-{}", Uuid::new_v4());
    let node_id = format!("drain-node-{}", Uuid::new_v4());

    // Bring up Postgres + the doc fixture in advance so seeding
    // doesn't race the pod boot.
    let pg_cfg = PgConfig {
        url: std::env::var("DATABASE_URL").expect("DATABASE_URL"),
        max_connections: 4,
        min_connections: 1,
        connect_timeout: Duration::from_secs(5),
    };
    let pg = pg::connect(&pg_cfg).await.expect("pg");
    let (_owner, workspace_id, document_id) = seed_doc(&pg).await;

    let pod = boot_pod(pub_pem.clone(), &node_id, &pool_name).await;

    // ── Subscriber on the drain announce subject ──
    let nats_url = std::env::var("NATS_URL").unwrap_or_else(|_| "nats://127.0.0.1:4222".into());
    let nats_client = async_nats::connect(&nats_url).await.expect("nats");
    let mut announce_sub = nats_client
        .subscribe(DRAIN_SUBJECT.to_string())
        .await
        .expect("subscribe");
    // Give the subscription a moment to register on the server
    // before we publish — async-nats is lazy about flushing the
    // SUB command otherwise.
    nats_client.flush().await.expect("flush");

    // ── Connect a client and reach OPEN_SUBDOC so it's a real
    //    subscriber the drain has to MIGRATE. ──
    let user = Uuid::now_v7();
    let token = mint_token(&issuer, user, document_id, workspace_id, &node_id);
    let mut ws = ws_connect(&pod.ws_url).await;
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
            doc_id: document_id,
        },
    )
    .await;
    send_frame(
        &mut ws,
        Frame::OpenSubdoc {
            doc_id: document_id,
            subdoc_guid: "page-1".into(),
            state_vector: Bytes::new(),
        },
    )
    .await;
    let status = recv_frame(&mut ws, Duration::from_secs(5)).await;
    assert!(matches!(
        status,
        Frame::SessionStatus { ref mode, .. } if mode == "edit"
    ));
    // Drain the initial SyncUpdateBatch the server emits.
    let initial = recv_frame(&mut ws, Duration::from_secs(5)).await;
    assert!(matches!(initial, Frame::SyncUpdateBatch { .. }));

    // Confirm the lease is held by this pod.
    let owner = read_owner(&pod.redis, document_id)
        .await
        .expect("read_owner")
        .expect("lease set");
    assert_eq!(owner.node_id, pod.node_id);

    // ── Trigger drain manually (the binary's SIGTERM handler does
    //    exactly this sequence). ──
    pod.draining.store(true, Ordering::Release);
    deregister_node(&pod.redis, &pod.node_id, &pod.pool)
        .await
        .expect("deregister");
    publish_draining(&nats_client, &pod.node_id, &pod.pool)
        .await
        .expect("publish drain");
    let summary = pod.rooms.drain(&pod.redis).await;
    assert!(
        summary.migrated_clients >= 1,
        "expected at least one client kicked"
    );
    assert_eq!(summary.released_leases, 1, "expected one lease released");

    // ── Effect 1: NATS subscriber saw the announcement. ──
    let received = tokio::time::timeout(Duration::from_secs(2), announce_sub.next())
        .await
        .expect("drain announcement timeout")
        .expect("subscriber dropped");
    let payload: DrainAnnouncement =
        serde_json::from_slice(&received.payload).expect("decode announcement");
    assert_eq!(payload.node_id, pod.node_id);
    assert_eq!(payload.pool, pod.pool);
    assert!(payload.draining_at_unix > 0);

    // ── Effect 2: alive set + node:* key no longer reference us. ──
    let alive = list_alive_nodes(&pod.redis, &pod.pool).await.unwrap();
    assert!(
        !alive.contains(&pod.node_id),
        "alive set still contains drained node: {alive:?}"
    );
    assert!(!is_node_alive(&pod.redis, &pod.node_id).await.unwrap());

    // ── Effect 3: the connected client received a MIGRATE. The
    //    server may also send an ERROR frame (the dispatcher's
    //    Fenced check kicks in when the room is torn down mid-loop),
    //    so we accept either order and assert MIGRATE shows up.
    let mut got_migrate = false;
    for _ in 0..5 {
        match recv_frame(&mut ws, Duration::from_secs(2)).await {
            Frame::Migrate {
                new_url, node_id, ..
            } => {
                assert!(new_url.is_empty(), "drain MIGRATE leaves new_url empty");
                assert!(node_id.is_empty(), "drain MIGRATE leaves node_id empty");
                got_migrate = true;
                break;
            }
            Frame::Error { .. } => {
                // dispatcher emitted an error frame; keep looking
                // for the MIGRATE that follows.
            }
            other => panic!("unexpected frame during drain: {other:?}"),
        }
    }
    assert!(got_migrate, "client never received MIGRATE during drain");

    // ── Effect 4: the lease is gone — a different node could
    //    immediately reclaim it. ──
    let after = read_owner(&pod.redis, document_id)
        .await
        .expect("read_owner after drain");
    assert!(after.is_none(), "doc_owner key still set after drain");
    let outcome = claim_owner(&pod.redis, document_id, "other-node", &pod.pool)
        .await
        .expect("post-drain claim");
    assert!(
        matches!(outcome, ClaimOutcome::Claimed { .. }),
        "another node should immediately reclaim; got {outcome:?}"
    );
}

#[tokio::test]
async fn open_doc_short_circuits_to_migrate_while_draining() {
    let (priv_pem_local, _) = generate_keypair();
    let issuer = JwtIssuer::from_pem(
        &priv_pem_local,
        TEST_ISSUER,
        TEST_AUDIENCE,
        ChronoDuration::seconds(90),
    )
    .expect("issuer");
    let pub_pem = rsa_public_pem_for(&priv_pem_local);

    let pool_name = format!("drain-flag-pool-{}", Uuid::new_v4());
    let node_id = format!("drain-flag-node-{}", Uuid::new_v4());

    let pg_cfg = PgConfig {
        url: std::env::var("DATABASE_URL").expect("DATABASE_URL"),
        max_connections: 4,
        min_connections: 1,
        connect_timeout: Duration::from_secs(5),
    };
    let pg = pg::connect(&pg_cfg).await.expect("pg");
    let (_owner, workspace_id, document_id) = seed_doc(&pg).await;

    let pod = boot_pod(pub_pem, &node_id, &pool_name).await;

    // Flip the flag BEFORE the client attempts OPEN_DOC.
    pod.draining.store(true, Ordering::Release);

    let user = Uuid::now_v7();
    let token = mint_token(&issuer, user, document_id, workspace_id, &node_id);
    let mut ws = ws_connect(&pod.ws_url).await;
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
            doc_id: document_id,
        },
    )
    .await;

    // The very next inbound frame must be MIGRATE — no claim_owner
    // call, no lease writes.
    let next = recv_frame(&mut ws, Duration::from_secs(2)).await;
    let Frame::Migrate {
        new_url, node_id, ..
    } = next
    else {
        panic!("expected MIGRATE while draining, got {next:?}");
    };
    assert!(new_url.is_empty());
    assert!(node_id.is_empty());

    // And the lease was never written.
    let owner = read_owner(&pod.redis, document_id).await.unwrap();
    assert!(
        owner.is_none(),
        "draining pod must not write doc_owner: {owner:?}"
    );
}

// ── helpers ────────────────────────────────────────────────────────────

/// Derive the RSA public-PEM for a private-PEM in one step, so the
/// test can build a matching `JwtVerifier` for whatever issuer it
/// constructed.
fn rsa_public_pem_for(priv_pem: &[u8]) -> Vec<u8> {
    use rsa::pkcs8::DecodePrivateKey;
    let priv_key =
        RsaPrivateKey::from_pkcs8_pem(std::str::from_utf8(priv_pem).expect("priv pem utf8"))
            .expect("parse private pem");
    let pub_key = RsaPublicKey::from(&priv_key);
    pub_key
        .to_public_key_pem(LineEnding::LF)
        .expect("encode public pem")
        .into_bytes()
}
