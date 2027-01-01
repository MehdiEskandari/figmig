//! `AppState` — shared across every handler.

use std::collections::HashMap;
use std::sync::Arc;

use figma_auth::{Argon2idHasher, JwtIssuer, JwtVerifier, RedisSessionStore};
use figma_observability::readiness::ReadinessTracker;
use figma_storage::jobs::JobQueue;
use figma_storage::{PgPool, RedisPool, S3Client};

#[derive(Clone)]
pub struct AppState {
    pub pg: PgPool,
    pub redis: RedisPool,
    pub jwt_issuer: JwtIssuer,
    pub jwt_verifier: JwtVerifier,
    pub hasher: Argon2idHasher,
    pub sessions: RedisSessionStore,
    pub realtime_audience: String,
    pub realtime_ttl: chrono::Duration,
    /// Single-node fallback URL used when `realtime_node_urls` is empty.
    pub realtime_ws_url: String,
    /// Single-node fallback node id stamped into minted tokens when
    /// `realtime_node_urls` is empty.
    pub realtime_node_id: String,
    /// Pool this API mints sessions for; passed to
    /// `list_alive_nodes(redis, pool)` during rendezvous routing.
    pub realtime_pool: String,
    /// `node_id -> ws_url` map; the session router only routes to
    /// nodes that appear here AND are alive in
    /// `realtime_nodes:{pool}`. Empty map = single-node mode.
    pub realtime_node_urls: Arc<HashMap<String, String>>,
    /// Backend the `/v1/documents/:id/jobs` handler publishes to.
    /// The trait is intentionally `dyn` so tests can swap in
    /// `MemoryJobQueue` without bringing up a real NATS broker.
    pub job_queue: Arc<dyn JobQueue>,
    /// Bare NATS client kept beside the JobQueue so the readiness
    /// probe can ping the broker without going through JetStream
    /// state. `None` in tests that don't bring up a NATS broker.
    pub nats: Option<async_nats::Client>,
    /// Hybrid readiness tracker. The background probe loop writes
    /// `last_ok_unix` here on every successful PG/Redis/NATS round;
    /// `/readyz` reads it.
    pub readiness: Arc<ReadinessTracker>,
    /// M14.2: S3 client + bucket for avatar uploads. Lazily-built
    /// at startup; `None` in tests + dev configurations that don't
    /// bring up MinIO.
    pub s3: Option<S3Client>,
    /// Bucket where avatars (and other small user-facing assets)
    /// are written. Defaults to `figma-docs` to match the existing
    /// bucket used by the converter pipeline.
    pub s3_avatars_bucket: String,
    /// Public base URL used to compose returned avatar URLs.
    /// Typically the same host MinIO is reachable on (e.g.
    /// `http://127.0.0.1:9000`).
    pub s3_public_base: String,
}
