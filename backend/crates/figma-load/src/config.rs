//! Top-level configuration for a load run.
//!
//! Built from CLI flags in `main.rs`. The reasonable defaults
//! match the M12.1 spec (30 clients, 60-second steady run, 50-
//! client reconnect storm) so a bare `figma-load steady` does
//! something useful out of the box.

use std::time::Duration;

use uuid::Uuid;

/// Everything a scenario needs to drive a single load run. Fields
/// that only apply to one scenario carry per-field defaults so a
/// single struct can cover all three without an enum of variants.
#[derive(Debug, Clone)]
pub struct LoadConfig {
    /// `ws://host:port/ws` — direct realtime pod endpoint.
    pub realtime_ws_url: String,
    /// HTTP base for the realtime pod's health and Prometheus endpoints.
    /// Realtime scenarios must scrape this service rather than the API or
    /// protocol regressions can be invisible in their metric diff.
    pub realtime_http_url: String,
    /// Optional bearer used by protected `/metrics` and operational probes.
    /// It is supplied only through the process environment and is never
    /// serialized into a load report.
    pub metrics_bearer_token: Option<String>,
    /// `http://host:port` — figma-api base URL. Only the `jobs`
    /// scenario hits this; the WS scenarios talk to realtime
    /// directly with tokens minted from the shared key.
    pub api_base_url: String,
    /// Realtime pod node id — must match the realtime
    /// `FIGMA_REALTIME_NODE_ID` env so AUTH doesn't 4401 the
    /// session for a node mismatch.
    pub realtime_node_id: String,
    /// JWT audience (the `aud` claim) the realtime pod accepts.
    /// Defaults to `"realtime"` to match `.env.example`.
    pub realtime_audience: String,
    /// `iss` claim baked into every token. Matches
    /// `JWT_ISSUER` on the realtime pod.
    pub jwt_issuer: String,
    /// RS256 private key PEM bytes used to sign the realtime
    /// tokens. The realtime pod loads the matching public key on
    /// boot; without that pairing, AUTH fails with 4401.
    pub jwt_private_pem: Vec<u8>,
    /// Doc the harness traffic targets. Must already exist in
    /// the PG `documents` table (the harness doesn't bootstrap
    /// rows — it just drives a session against one).
    pub doc_id: Uuid,
    /// Workspace the doc lives in. Stamped into the token's `ws`
    /// claim.
    pub workspace_id: Uuid,
    /// Per-client user id. The harness uses
    /// `Uuid::new_v4()` per spawned client by default; override
    /// for sticky-user scenarios.
    pub user_id_seed: Option<Uuid>,
    /// Subdoc GUID each client opens. Default `"page-1"` so a
    /// freshly-imported document has a target.
    pub subdoc_guid: String,
    /// Token lifetime. Short by default so a misbehaving client
    /// can't run forever on a stale token.
    pub token_ttl: Duration,
    /// Steady-state knobs.
    pub clients: usize,
    pub duration: Duration,
    pub edit_interval: Duration,
    pub awareness_interval: Duration,
    /// Fallback direct WebSocket route used by the rolling scenario when a
    /// drain MIGRATE intentionally leaves its route empty.
    pub migration_realtime_ws_url: Option<String>,
    /// Node id paired with `migration_realtime_ws_url` for direct JWT minting.
    pub migration_realtime_node_id: Option<String>,
    /// Bound repeated handoffs so a broken rollout cannot loop forever.
    pub max_migrations_per_client: usize,
    /// Reconnect-storm knobs.
    pub reconnect_cycles: usize,
    pub reconnect_warmup: Duration,
    /// Jobs knobs.
    pub job_count: usize,
    pub job_kind: String,
}

impl LoadConfig {
    /// Sensible defaults for the M12.1 baseline run.
    #[must_use]
    pub fn defaults() -> Self {
        Self {
            realtime_ws_url: "ws://127.0.0.1:8081/ws".into(),
            realtime_http_url: "http://127.0.0.1:8081".into(),
            metrics_bearer_token: None,
            api_base_url: "http://127.0.0.1:8080".into(),
            realtime_node_id: "realtime-local".into(),
            realtime_audience: "realtime".into(),
            jwt_issuer: "figma-api.local".into(),
            jwt_private_pem: Vec::new(),
            doc_id: Uuid::nil(),
            workspace_id: Uuid::nil(),
            user_id_seed: None,
            subdoc_guid: "page-1".into(),
            token_ttl: Duration::from_secs(120),
            clients: 30,
            duration: Duration::from_secs(60),
            edit_interval: Duration::from_millis(100),
            awareness_interval: Duration::from_millis(200),
            migration_realtime_ws_url: None,
            migration_realtime_node_id: None,
            max_migrations_per_client: 1,
            reconnect_cycles: 1,
            reconnect_warmup: Duration::from_secs(5),
            job_count: 10,
            job_kind: "export".into(),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ScenarioKind {
    Steady,
    Rolling,
    Reconnect,
    Jobs,
}

impl ScenarioKind {
    #[must_use]
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Steady => "steady",
            Self::Rolling => "rolling",
            Self::Reconnect => "reconnect",
            Self::Jobs => "jobs",
        }
    }
}
