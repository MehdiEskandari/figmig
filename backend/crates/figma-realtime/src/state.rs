//! Shared service state — handed to every WS connection.

use std::collections::HashMap;
use std::sync::atomic::AtomicBool;
use std::sync::Arc;

use figma_auth::JwtVerifier;
use figma_crdt::S3PgDocStore;
use figma_observability::readiness::ReadinessTracker;
use figma_storage::RedisPool;

use crate::config::RateLimits;
use crate::rooms::Rooms;

#[derive(Clone)]
pub struct AppState {
    pub jwt_verifier: JwtVerifier,
    /// Second verifier configured with the *API* audience (not the
    /// realtime audience). Used by the per-user WebSocket
    /// (`/ws/user-events`) which authenticates against the same
    /// short-lived access token the bell popover already presents
    /// to `GET /v1/notifications`. Optional so tests / dev configs
    /// that don't run the user-events bridge can omit it.
    pub api_jwt_verifier: Option<JwtVerifier>,
    pub store: Arc<S3PgDocStore>,
    pub rooms: Arc<Rooms>,
    pub redis: RedisPool,
    pub node_id: Arc<str>,
    /// Pool this pod belongs to (recorded in every owned doc's lease).
    pub pool: Arc<str>,
    /// `node_id -> ws_url` map used to populate `MIGRATE` frames when a
    /// client lands on this pod but ownership lives elsewhere.
    pub node_urls: Arc<HashMap<String, String>>,
    /// Cross-pod per-user token-bucket configuration consulted by the
    /// SYNC_UPDATE and OPEN_SUBDOC cold-load paths.
    pub rate_limits: RateLimits,
    /// Set when this pod is draining (SIGTERM-triggered or
    /// admin-triggered). The OPEN_DOC handler short-circuits to
    /// `MIGRATE{empty}` as soon as this flips so new clients land
    /// on a fresh pod via the API's rendezvous routing.
    pub draining: Arc<AtomicBool>,
    /// Bare NATS client beside the drain-announcement client used
    /// by `ops::probe_dependencies` for `/readyz`. `None` in tests
    /// where the realtime stack runs without a NATS broker.
    pub nats: Option<async_nats::Client>,
    /// Cached/strict readiness tracker shared with the background
    /// probe loop spawned in `main.rs`.
    pub readiness: Arc<ReadinessTracker>,
}
