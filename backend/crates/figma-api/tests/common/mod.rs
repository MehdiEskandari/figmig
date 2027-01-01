//! Shared integration-test scaffolding.
//!
//! Each test file (`auth_flow.rs`, `workspaces_flow.rs`) compiles into its
//! own binary and uses only a subset of the helpers below, so `dead_code` is
//! allowed at the module level.
#![allow(dead_code)]

pub mod auth_fixture;

use std::sync::Arc;

use axum::body::Body;
use axum::http::{Request, StatusCode};
use axum::Router;
use chrono::Duration;
use figma_api::{build_router, AppState};
use figma_auth::{Argon2idHasher, JwtIssuer, JwtVerifier, RedisSessionStore};
use figma_protocol::rest::{PasswordLoginRequest, TokenResponse};
use figma_storage::jobs::{JobQueue, MemoryJobQueue};
use figma_storage::{pg, redis as fr, PgConfig, RedisConfig};
use http_body_util::BodyExt;
use rsa::pkcs8::{EncodePrivateKey, EncodePublicKey, LineEnding};
use rsa::{RsaPrivateKey, RsaPublicKey};
use serde::de::DeserializeOwned;
use serde::Serialize;
use tower::util::ServiceExt;
use uuid::Uuid;

pub const TEST_ISSUER: &str = "figma-test";
pub const TEST_AUDIENCE: &str = "figma-api";

pub struct TestEnv {
    pub state: AppState,
    pub router: Router,
}

pub fn database_url() -> String {
    std::env::var("DATABASE_URL")
        .expect("DATABASE_URL must be set (e.g. postgres://figma:figma@127.0.0.1:5432/figma)")
}

pub fn redis_url() -> String {
    std::env::var("REDIS_URL").expect("REDIS_URL must be set (e.g. redis://127.0.0.1:6379)")
}

pub fn generate_keypair() -> (Vec<u8>, Vec<u8>) {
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

pub async fn make_env() -> TestEnv {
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
    let pg_pool = pg::connect(&pg_cfg).await.expect("connect pg");
    let redis_pool = fr::connect(&redis_cfg).expect("connect redis");

    let (priv_pem, pub_pem) = generate_keypair();
    let jwt_issuer =
        JwtIssuer::from_pem(&priv_pem, TEST_ISSUER, TEST_AUDIENCE, Duration::minutes(15))
            .expect("build issuer");
    let jwt_verifier =
        JwtVerifier::from_pem(&pub_pem, TEST_ISSUER, TEST_AUDIENCE).expect("build verifier");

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
        realtime_ws_url: "ws://127.0.0.1:8081/ws".into(),
        realtime_node_id: "test-node".into(),
        realtime_pool: "standard".into(),
        realtime_node_urls: Arc::new(std::collections::HashMap::new()),
        job_queue,
        nats: None,
        readiness: figma_observability::readiness::ReadinessTracker::new(),
        s3: None,
        s3_avatars_bucket: "figma-docs".into(),
        s3_public_base: String::new(),
    };
    let router = build_router(state.clone());
    TestEnv { state, router }
}

pub struct SeededUser {
    pub id: Uuid,
    pub email: String,
    pub password: String,
}

pub async fn seed_user(state: &AppState) -> SeededUser {
    let id = Uuid::now_v7();
    let email = format!("user-{id}@figma-test.local");
    let password = format!("pw-{}", Uuid::new_v4());
    let hash = state.hasher.hash(&password).expect("hash");
    sqlx::query(
        r#"
        INSERT INTO users (
            id, email, password_hash, display_name, email_verified_at
        )
        VALUES ($1, $2::citext, $3, $4, now())
        "#,
    )
    .bind(id)
    .bind(&email)
    .bind(hash.as_bytes())
    .bind("Test User")
    .execute(&state.pg)
    .await
    .expect("seed user");
    SeededUser {
        id,
        email,
        password,
    }
}

pub async fn login_user(router: &Router, user: &SeededUser) -> TokenResponse {
    // Each integration login represents a distinct browser/client. Supplying a
    // unique documentation-range IPv6 address prevents unrelated serial test
    // cases from exhausting the shared `ip=unknown` auth bucket.
    let nonce = Uuid::new_v4().as_u128();
    let forwarded_for = format!(
        "2001:db8:{:x}:{:x}:{:x}:{:x}:{:x}:{:x}",
        (nonce >> 80) & 0xffff,
        (nonce >> 64) & 0xffff,
        (nonce >> 48) & 0xffff,
        (nonce >> 32) & 0xffff,
        (nonce >> 16) & 0xffff,
        nonce & 0xffff,
    );
    let (status, body) = send_json_with_headers(
        router,
        "POST",
        "/v1/auth/password",
        &PasswordLoginRequest {
            email: user.email.clone(),
            password: user.password.clone(),
            totp: None,
        },
        None,
        &[("x-forwarded-for", forwarded_for.as_str())],
    )
    .await;
    assert_eq!(
        status,
        StatusCode::OK,
        "login failed: {:?}",
        String::from_utf8_lossy(&body)
    );
    decode(&body)
}

pub async fn send_json<B: Serialize>(
    router: &Router,
    method: &str,
    uri: &str,
    body: &B,
    bearer: Option<&str>,
) -> (StatusCode, Vec<u8>) {
    // Generic integration requests must not share the production fallback
    // `ip=unknown` rate-limit bucket while test binaries run in parallel.
    // Tests that intentionally exercise one IP bucket use
    // `send_json_with_headers` with an explicit forwarded address.
    let forwarded_for = synthetic_ip();
    let mut builder = Request::builder()
        .method(method)
        .uri(uri)
        .header("content-type", "application/json")
        .header("x-forwarded-for", forwarded_for);
    if let Some(token) = bearer {
        builder = builder.header("authorization", format!("Bearer {token}"));
    }
    let req = builder
        .body(Body::from(serde_json::to_vec(body).expect("encode body")))
        .expect("build request");
    let resp = router.clone().oneshot(req).await.expect("oneshot");
    let status = resp.status();
    let bytes = resp
        .into_body()
        .collect()
        .await
        .expect("collect body")
        .to_bytes();
    (status, bytes.to_vec())
}

pub async fn send_get(router: &Router, uri: &str, bearer: Option<&str>) -> (StatusCode, Vec<u8>) {
    let mut builder = Request::builder().method("GET").uri(uri);
    if let Some(token) = bearer {
        builder = builder.header("authorization", format!("Bearer {token}"));
    }
    let req = builder.body(Body::empty()).expect("build request");
    let resp = router.clone().oneshot(req).await.expect("oneshot");
    let status = resp.status();
    let bytes = resp
        .into_body()
        .collect()
        .await
        .expect("collect body")
        .to_bytes();
    (status, bytes.to_vec())
}

pub async fn send_delete(
    router: &Router,
    uri: &str,
    bearer: Option<&str>,
) -> (StatusCode, Vec<u8>) {
    let mut builder = Request::builder().method("DELETE").uri(uri);
    if let Some(token) = bearer {
        builder = builder.header("authorization", format!("Bearer {token}"));
    }
    let req = builder.body(Body::empty()).expect("build request");
    let resp = router.clone().oneshot(req).await.expect("oneshot");
    let status = resp.status();
    let bytes = resp
        .into_body()
        .collect()
        .await
        .expect("collect body")
        .to_bytes();
    (status, bytes.to_vec())
}

pub fn decode<T: DeserializeOwned>(bytes: &[u8]) -> T {
    serde_json::from_slice(bytes).unwrap_or_else(|e| {
        panic!(
            "deserialize failed: {e}; body = {}",
            String::from_utf8_lossy(bytes)
        )
    })
}

// ── Extra seeding helpers for the M16+ test files ──────────────────────────
//
// Mirrors the locally-defined `seed_workspace_for` / `seed_doc_in` pattern in
// `tests/m14_flows.rs`, but lifted to `common/` so the audit-log, share-token,
// and document-versions tests can share without duplicating raw SQL.

/// Insert a workspace + owner membership row in a single round-trip pair.
/// Caller is automatically the `owner` (workspace_role::Owner).
pub async fn seed_workspace_for(state: &AppState, owner_id: Uuid) -> Uuid {
    let ws_id = Uuid::now_v7();
    sqlx::query!(
        r#"INSERT INTO workspaces (id, name) VALUES ($1, $2)"#,
        ws_id,
        "Common Test WS",
    )
    .execute(&state.pg)
    .await
    .expect("seed workspace");
    sqlx::query!(
        r#"INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'owner')"#,
        ws_id,
        owner_id,
    )
    .execute(&state.pg)
    .await
    .expect("seed owner membership");
    ws_id
}

/// Insert a workspace member at a specified role. Used by the audit-log
/// test (non-admin caller path) and the workspace permission tests.
pub async fn seed_workspace_member(
    state: &AppState,
    workspace_id: Uuid,
    user_id: Uuid,
    role: &str,
) {
    sqlx::query!(
        r#"INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, $3)"#,
        workspace_id,
        user_id,
        role,
    )
    .execute(&state.pg)
    .await
    .expect("seed member at role");
}

/// Insert a bare document row owned by `owner_id` inside `ws_id`. Matches
/// the `documents` schema's `NOT NULL` constraints (storage_bucket has a
/// default; project_id is nullable).
pub async fn seed_doc_in(state: &AppState, ws_id: Uuid, owner_id: Uuid) -> Uuid {
    let id = Uuid::now_v7();
    sqlx::query!(
        r#"INSERT INTO documents (id, workspace_id, name, owner_user_id)
           VALUES ($1, $2, $3, $4)"#,
        id,
        ws_id,
        "Common Test Doc",
        owner_id,
    )
    .execute(&state.pg)
    .await
    .expect("seed doc");
    id
}

/// Insert a row directly into `document_snapshots`. The realtime crate's
/// rollup pipeline is what writes these in production; tests that exercise
/// the version-history surface need to materialise rows without standing
/// up a real S3 backend. `byte_len` is `i32::MAX`-bounded — pass small
/// values; we don't fetch the underlying S3 object in compile-tested cases.
pub async fn seed_document_snapshot(
    state: &AppState,
    document_id: Uuid,
    page_id: &str,
    snapshot_seq: i64,
    s3_key: &str,
    byte_len: i32,
) {
    sqlx::query!(
        r#"
        INSERT INTO document_snapshots
            (document_id, page_id, snapshot_seq, s3_key, byte_len)
        VALUES ($1, $2, $3, $4, $5)
        "#,
        document_id,
        page_id,
        snapshot_seq,
        s3_key,
        byte_len,
    )
    .execute(&state.pg)
    .await
    .expect("seed snapshot row");
    // Mirror the realtime checkpoint writer's revision fence. History and
    // branch endpoints compare against `documents.latest_snapshot_seq`, so a
    // fixture that inserts only the snapshot row creates an impossible state.
    sqlx::query(
        r#"UPDATE documents
           SET latest_snapshot_seq = GREATEST(latest_snapshot_seq, $2),
               updated_at = now()
           WHERE id = $1"#,
    )
    .bind(document_id)
    .bind(snapshot_seq)
    .execute(&state.pg)
    .await
    .expect("advance document snapshot head");
}

/// Flip a user's row into a "2FA enrolled" state. Plants a placeholder
/// secret + a `totp_enabled_at` stamp so the password-login handler
/// branches into the challenge path. Tests that need a *real* 6-digit
/// verification code are marked `#[ignore]` — generating valid TOTP
/// codes from inside the test binary would require adding `totp-rs` to
/// `dev-dependencies`, which the test brief asked us to avoid.
pub async fn enroll_user_2fa(state: &AppState, user_id: Uuid, secret_b32: &str) {
    sqlx::query!(
        r#"UPDATE users SET totp_secret = $2, totp_enabled_at = now() WHERE id = $1"#,
        user_id,
        secret_b32,
    )
    .execute(&state.pg)
    .await
    .expect("flip user to 2FA-enabled");
}

// ── HTTP helpers with custom headers ───────────────────────────────────────
//
// The auth-rate-limit suite needs to drive distinct per-IP buckets so
// parallel test cases (and re-runs within the same minute window) don't
// contaminate each other through the shared `ip=unknown` fallback bucket.
// `client_ip_from_headers` reads `X-Forwarded-For` first, so we just
// hand each test a unique forwarded-for value derived from a per-case
// UUID.

/// Like [`send_json`] but with extra request headers. Mirrors the body /
/// bearer plumbing exactly; the additional `headers` pairs are appended
/// after content-type + authorization, so a caller can override either
/// if it really needs to (none of the existing tests do).
pub async fn send_json_with_headers<B: Serialize>(
    router: &Router,
    method: &str,
    uri: &str,
    body: &B,
    bearer: Option<&str>,
    headers: &[(&str, &str)],
) -> (StatusCode, Vec<u8>) {
    let mut builder = Request::builder()
        .method(method)
        .uri(uri)
        .header("content-type", "application/json");
    if let Some(token) = bearer {
        builder = builder.header("authorization", format!("Bearer {token}"));
    }
    for (k, v) in headers {
        builder = builder.header(*k, *v);
    }
    let req = builder
        .body(Body::from(serde_json::to_vec(body).expect("encode body")))
        .expect("build request");
    let resp = router.clone().oneshot(req).await.expect("oneshot");
    let status = resp.status();
    let bytes = resp
        .into_body()
        .collect()
        .await
        .expect("collect body")
        .to_bytes();
    (status, bytes.to_vec())
}

/// Mint a synthetic IPv4 from a UUID — stable per-test, distinct
/// across runs. Used with `X-Forwarded-For` to give each rate-limit
/// test its own bucket and avoid cross-test contamination.
pub fn synthetic_ip() -> String {
    let id = Uuid::new_v4();
    let bytes = id.as_bytes();
    // Octets pulled from the middle of the UUID so prefix collisions
    // are vanishingly unlikely. 10.x.y.z is RFC1918 — never a real
    // routable address — so this also helps logs spot test traffic.
    format!("10.{}.{}.{}", bytes[8], bytes[9], bytes[10])
}

/// Seed an organization owned by `owner_id`. Returns the org id. The
/// caller is automatically inserted into `organization_members` with
/// role='owner' so admin-rollup endpoints accept them.
pub async fn seed_organization(state: &AppState, owner_id: Uuid) -> Uuid {
    let id = Uuid::now_v7();
    let slug = format!("org-{}", id.simple());
    sqlx::query!(
        r#"INSERT INTO organizations (id, name, slug, owner_user_id) VALUES ($1, $2, $3, $4)"#,
        id,
        "Test Org",
        slug,
        owner_id,
    )
    .execute(&state.pg)
    .await
    .expect("seed organization");
    sqlx::query!(
        r#"INSERT INTO organization_members (organization_id, user_id, role) VALUES ($1, $2, 'owner')"#,
        id,
        owner_id,
    )
    .execute(&state.pg)
    .await
    .expect("seed org owner membership");
    id
}

/// Insert an organization_members row at the given role. Used by the
/// org-admin negative-path tests to plant a `'member'` (below admin)
/// caller.
pub async fn seed_organization_member(state: &AppState, org_id: Uuid, user_id: Uuid, role: &str) {
    sqlx::query!(
        r#"INSERT INTO organization_members (organization_id, user_id, role) VALUES ($1, $2, $3)"#,
        org_id,
        user_id,
        role,
    )
    .execute(&state.pg)
    .await
    .expect("seed org member");
}

/// Attach a workspace to an organization. Mirrors what
/// `organizations::attach_workspace` does but skips the role check so
/// tests can compose orgs + workspaces without driving the public
/// HTTP route (which requires owner on both surfaces).
pub async fn attach_workspace_to_org(state: &AppState, ws_id: Uuid, org_id: Uuid) {
    sqlx::query!(
        r#"UPDATE workspaces SET organization_id = $1, updated_at = now() WHERE id = $2"#,
        org_id,
        ws_id,
    )
    .execute(&state.pg)
    .await
    .expect("attach workspace to org");
}

/// Soft-trash a doc directly via SQL — bypasses the bulk-trash + delete
/// handlers so a test can prime "this row is already in trash" state
/// without needing editor+ on the owning workspace. Used by the
/// bulk-purge suite to set up the only-trashed-docs-can-be-purged
/// preconditions.
pub async fn trash_doc(state: &AppState, doc_id: Uuid) {
    sqlx::query!(
        r#"UPDATE documents SET deleted_at = now() WHERE id = $1"#,
        doc_id,
    )
    .execute(&state.pg)
    .await
    .expect("trash doc");
}
