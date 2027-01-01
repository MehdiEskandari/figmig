//! Routing tests for `/v1/documents/:id/session` (M6.3).
//!
//! Drives the same router the binary builds, but constructs `AppState`
//! with a non-empty `realtime_node_urls` so the multi-node path is
//! exercised. Each test pre-seeds Redis (heartbeats + `doc_owner:*`)
//! to put the cluster in the state under test, then POSTs `/session`
//! and decodes the returned token's `RealtimeClaims.node` to assert
//! routing outcome.

mod common;

use std::collections::HashMap;
use std::sync::Arc;

use axum::http::StatusCode;
use chrono::Duration;
use figma_api::{build_router, AppState};
use figma_auth::{Argon2idHasher, JwtIssuer, JwtVerifier, RealtimeClaims, RedisSessionStore};
use figma_protocol::rest::{
    CreateDocumentRequest, CreateWorkspaceRequest, DocumentResponse, RealtimeSessionResponse,
    WorkspaceResponse,
};
use figma_storage::jobs::{JobQueue, MemoryJobQueue};
use figma_storage::routing::{
    claim_owner, deregister_node, heartbeat_node, list_alive_nodes, ClaimOutcome,
};
use figma_storage::{pg, redis as fr, PgConfig, RedisConfig};
use uuid::Uuid;

use crate::common::*;

// Tests share a single Redis instance and run in parallel, so each
// test scopes itself to a unique pool name (and unique node ids) to
// avoid stepping on its neighbours' heartbeats + leases.
fn unique_pool() -> String {
    format!("session-routing-{}", Uuid::new_v4())
}
fn unique_node(suffix: &str) -> String {
    format!("session-node-{suffix}-{}", Uuid::new_v4())
}
const NODE_A_URL: &str = "ws://127.0.0.1:9101/ws";
const NODE_B_URL: &str = "ws://127.0.0.1:9102/ws";

/// Fresh AppState with multi-node routing wired up. The realtime
/// verifier is returned so tests can decode the response token and
/// assert on its `node` claim.
struct RoutingEnv {
    router: axum::Router,
    state: AppState,
    realtime_verifier: JwtVerifier,
}

async fn make_routing_env(node_urls: HashMap<String, String>, pool: &str) -> RoutingEnv {
    let pg_cfg = PgConfig {
        url: database_url(),
        max_connections: 5,
        min_connections: 1,
        connect_timeout: std::time::Duration::from_secs(5),
    };
    let redis_cfg = RedisConfig {
        url: redis_url(),
        max_size: 8,
    };
    let pg_pool = pg::connect(&pg_cfg).await.expect("pg");
    let redis_pool = fr::connect(&redis_cfg).expect("redis");

    let (priv_pem, pub_pem) = generate_keypair();
    let jwt_issuer =
        JwtIssuer::from_pem(&priv_pem, TEST_ISSUER, TEST_AUDIENCE, Duration::minutes(15))
            .expect("issuer");
    let jwt_verifier =
        JwtVerifier::from_pem(&pub_pem, TEST_ISSUER, TEST_AUDIENCE).expect("verifier");
    // Same key, realtime audience — used to decode the response token.
    let realtime_verifier =
        JwtVerifier::from_pem(&pub_pem, TEST_ISSUER, "realtime").expect("realtime verifier");

    let job_queue: Arc<dyn JobQueue> = Arc::new(MemoryJobQueue::new());
    let state = AppState {
        pg: pg_pool,
        redis: redis_pool.clone(),
        jwt_issuer,
        jwt_verifier,
        hasher: Argon2idHasher::default(),
        sessions: RedisSessionStore::new(redis_pool, 60 * 60),
        realtime_audience: "realtime".into(),
        realtime_ttl: Duration::seconds(90),
        realtime_ws_url: "ws://127.0.0.1:9999/ws".into(), // single-node fallback (should NOT be used)
        realtime_node_id: "should-not-be-used".into(),
        realtime_pool: pool.to_owned(),
        realtime_node_urls: Arc::new(node_urls),
        job_queue,
        nats: None,
        readiness: figma_observability::readiness::ReadinessTracker::new(),
        s3: None,
        s3_avatars_bucket: "figma-docs".into(),
        s3_public_base: String::new(),
    };
    let router = build_router(state.clone());
    RoutingEnv {
        router,
        state,
        realtime_verifier,
    }
}

async fn seed_doc(env: &RoutingEnv, alice_token: &str) -> (Uuid, Uuid) {
    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest {
            name: format!("Routing WS {}", Uuid::new_v4()),
        },
        Some(alice_token),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let ws: WorkspaceResponse = decode(&body);

    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/documents",
        &CreateDocumentRequest {
            workspace_id: ws.id,
            project_id: None,
            name: "Routing Doc".into(),
            draft: false,
            kind: None,
        },
        Some(alice_token),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let doc: DocumentResponse = decode(&body);
    (ws.id, doc.id)
}

async fn fetch_session(env: &RoutingEnv, bearer: &str, doc_id: Uuid) -> (StatusCode, Vec<u8>) {
    send_json(
        &env.router,
        "POST",
        &format!("/v1/documents/{doc_id}/session"),
        &serde_json::json!({}),
        Some(bearer),
    )
    .await
}

fn decode_realtime_claims(verifier: &JwtVerifier, token: &str) -> RealtimeClaims {
    verifier
        .verify_realtime(token)
        .expect("decode realtime token")
}

/// Clean the per-pool heartbeat ZSET + alive keys so tests don't leak
/// liveness state into each other. Called before every test that
/// touches `POOL`.
async fn clear_pool(redis: &figma_storage::RedisPool, pool: &str) {
    let alive = list_alive_nodes(redis, pool)
        .await
        .expect("list_alive_nodes");
    for node in alive {
        let _ = deregister_node(redis, &node, pool).await;
    }
}

fn ab_url_map(node_a: &str, node_b: &str) -> HashMap<String, String> {
    let mut m = HashMap::new();
    m.insert(node_a.to_owned(), NODE_A_URL.into());
    m.insert(node_b.to_owned(), NODE_B_URL.into());
    m
}

#[tokio::test]
async fn owner_hit_routes_to_owning_node() {
    let pool = unique_pool();
    let node_a = unique_node("a");
    let node_b = unique_node("b");
    let env = make_routing_env(ab_url_map(&node_a, &node_b), &pool).await;
    let alice = seed_user(&env.state).await;
    let bearer = login_user(&env.router, &alice).await.access_token;
    let (_ws_id, doc_id) = seed_doc(&env, &bearer).await;

    // Make node-a alive and pin the doc to it.
    heartbeat_node(&env.state.redis, &node_a, &pool)
        .await
        .expect("heartbeat a");
    heartbeat_node(&env.state.redis, &node_b, &pool)
        .await
        .expect("heartbeat b");
    let outcome = claim_owner(&env.state.redis, doc_id, &node_a, &pool)
        .await
        .expect("claim");
    assert!(matches!(outcome, ClaimOutcome::Claimed { .. }));

    let (status, body) = fetch_session(&env, &bearer, doc_id).await;
    assert_eq!(
        status,
        StatusCode::OK,
        "body: {}",
        String::from_utf8_lossy(&body)
    );
    let resp: RealtimeSessionResponse = decode(&body);
    assert_eq!(
        resp.ws_url, NODE_A_URL,
        "owner-hit path must return the owner's ws URL"
    );
    let claims = decode_realtime_claims(&env.realtime_verifier, &resp.token);
    assert_eq!(claims.node, node_a);
    assert_eq!(claims.doc, doc_id.to_string());
    assert_eq!(claims.role, "owner");
    assert_eq!(resp.role, "owner");
    assert_eq!(resp.protocol_version, 3);
    assert_eq!(resp.document_revision, 0);

    sqlx::query("UPDATE documents SET collaboration_revision = 41 WHERE id = $1")
        .bind(doc_id)
        .execute(&env.state.pg)
        .await
        .expect("advance document revision");
    let (status, body) = fetch_session(&env, &bearer, doc_id).await;
    assert_eq!(status, StatusCode::OK);
    let refreshed: RealtimeSessionResponse = decode(&body);
    assert_eq!(refreshed.document_revision, 41);

    clear_pool(&env.state.redis, &pool).await;
}

#[tokio::test]
async fn rendezvous_fallback_when_no_owner() {
    // No `doc_owner:*` exists yet; rendezvous should pick one of the
    // alive nodes deterministically. We assert determinism by minting
    // a second session for the same doc and demanding the same answer.
    let pool = unique_pool();
    let node_a = unique_node("a");
    let node_b = unique_node("b");
    let env = make_routing_env(ab_url_map(&node_a, &node_b), &pool).await;
    let alice = seed_user(&env.state).await;
    let bearer = login_user(&env.router, &alice).await.access_token;
    let (_ws_id, doc_id) = seed_doc(&env, &bearer).await;
    heartbeat_node(&env.state.redis, &node_a, &pool)
        .await
        .unwrap();
    heartbeat_node(&env.state.redis, &node_b, &pool)
        .await
        .unwrap();

    let (status, body) = fetch_session(&env, &bearer, doc_id).await;
    assert_eq!(
        status,
        StatusCode::OK,
        "body: {}",
        String::from_utf8_lossy(&body)
    );
    let resp1: RealtimeSessionResponse = decode(&body);
    let claims1 = decode_realtime_claims(&env.realtime_verifier, &resp1.token);
    assert!(
        claims1.node == node_a || claims1.node == node_b,
        "rendezvous winner must be one of the alive nodes; got {}",
        claims1.node
    );
    assert!(
        resp1.ws_url == NODE_A_URL || resp1.ws_url == NODE_B_URL,
        "ws_url must match the picked node; got {}",
        resp1.ws_url
    );

    let (_, body2) = fetch_session(&env, &bearer, doc_id).await;
    let resp2: RealtimeSessionResponse = decode(&body2);
    let claims2 = decode_realtime_claims(&env.realtime_verifier, &resp2.token);
    assert_eq!(
        claims1.node, claims2.node,
        "rendezvous must be deterministic for the same doc + alive set"
    );

    clear_pool(&env.state.redis, &pool).await;
}

#[tokio::test]
async fn stale_owner_record_is_ignored_in_favor_of_rendezvous() {
    // The doc_owner:* lease names node-a, but node-a never heartbeats.
    // The router must ignore that stale record and rendezvous-hash
    // over only the alive set (here: just node-b).
    let pool = unique_pool();
    let node_a = unique_node("a");
    let node_b = unique_node("b");
    let env = make_routing_env(ab_url_map(&node_a, &node_b), &pool).await;
    let alice = seed_user(&env.state).await;
    let bearer = login_user(&env.router, &alice).await.access_token;
    let (_ws_id, doc_id) = seed_doc(&env, &bearer).await;

    // node-a has a lease but no liveness key. node-b is alive but
    // doesn't own the doc.
    let outcome = claim_owner(&env.state.redis, doc_id, &node_a, &pool)
        .await
        .expect("claim a");
    assert!(matches!(outcome, ClaimOutcome::Claimed { .. }));
    // claim_owner does NOT write node:{node_id} — only heartbeat_node
    // does. So at this point node:{node_a} is missing → is_node_alive
    // returns false. We only heartbeat node-b.
    heartbeat_node(&env.state.redis, &node_b, &pool)
        .await
        .unwrap();

    let (status, body) = fetch_session(&env, &bearer, doc_id).await;
    assert_eq!(
        status,
        StatusCode::OK,
        "body: {}",
        String::from_utf8_lossy(&body)
    );
    let resp: RealtimeSessionResponse = decode(&body);
    let claims = decode_realtime_claims(&env.realtime_verifier, &resp.token);
    assert_eq!(
        claims.node, node_b,
        "stale owner must be ignored; only node-b is alive"
    );
    assert_eq!(resp.ws_url, NODE_B_URL);

    clear_pool(&env.state.redis, &pool).await;
}

#[tokio::test]
async fn empty_alive_set_returns_503() {
    // Multi-node configured but nobody is alive → 503 instead of
    // issuing a token pointing at an unknown destination.
    let pool = unique_pool();
    let node_a = unique_node("a");
    let node_b = unique_node("b");
    let env = make_routing_env(ab_url_map(&node_a, &node_b), &pool).await;
    let alice = seed_user(&env.state).await;
    let bearer = login_user(&env.router, &alice).await.access_token;
    let (_ws_id, doc_id) = seed_doc(&env, &bearer).await;

    let (status, body) = fetch_session(&env, &bearer, doc_id).await;
    assert_eq!(
        status,
        StatusCode::SERVICE_UNAVAILABLE,
        "body: {}",
        String::from_utf8_lossy(&body)
    );
}

#[tokio::test]
async fn empty_node_urls_uses_single_node_fallback() {
    // Belt-and-braces: when realtime_node_urls is empty, the router
    // must bypass Redis entirely and return the legacy single-node
    // pair. We verify by leaving Redis empty (no heartbeats, no
    // claim) — if we routed through resolve_route, this would 503.
    let pool = unique_pool();
    let env = make_routing_env(HashMap::new(), &pool).await;
    let alice = seed_user(&env.state).await;
    let bearer = login_user(&env.router, &alice).await.access_token;
    let (_ws_id, doc_id) = seed_doc(&env, &bearer).await;

    let (status, body) = fetch_session(&env, &bearer, doc_id).await;
    assert_eq!(
        status,
        StatusCode::OK,
        "body: {}",
        String::from_utf8_lossy(&body)
    );
    let resp: RealtimeSessionResponse = decode(&body);
    let claims = decode_realtime_claims(&env.realtime_verifier, &resp.token);
    // env.state.realtime_node_id == "should-not-be-used" (configured
    // above) — we want that exact string back, proving fallback fired.
    assert_eq!(claims.node, "should-not-be-used");
    assert_eq!(resp.ws_url, "ws://127.0.0.1:9999/ws");
}
