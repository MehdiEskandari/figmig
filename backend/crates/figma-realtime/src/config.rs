//! Realtime service config loaded from environment variables.

use std::collections::HashMap;

use anyhow::Context;

pub struct AppConfig {
    pub bind: std::net::SocketAddr,
    pub jwt_public_pem: Vec<u8>,
    pub jwt_issuer: String,
    pub jwt_audience_realtime: String,
    /// Audience claim used by the API's access tokens (default
    /// `"figma-api"`). The user-events WebSocket
    /// (`/ws/user-events`) verifies against this audience so the
    /// bell popover can reuse the same access token it already
    /// holds for REST. Doc WS still uses `jwt_audience_realtime`.
    pub jwt_audience_api: String,
    pub node_id: String,
    /// Pool name this pod belongs to (e.g. `"standard"`). Used as the
    /// `realtime_nodes:{pool}` heartbeat ZSET key and stamped into every
    /// `doc_owner:*` lease.
    pub pool: String,
    /// Static map of `node_id -> ws_url`. When a client lands on this pod
    /// but ownership belongs to a different node, the realtime pod looks
    /// up the foreign node's URL here and sends `MIGRATE`.
    pub node_urls: HashMap<String, String>,
    /// Cross-pod token-bucket rate limits keyed by user id.
    pub rate_limits: RateLimits,
}

/// Capacity + refill rate for the two per-user Redis token buckets.
///
/// **sync** gates `SYNC_UPDATE` apply across this user's open
/// connections (an in-process governor already caps per-connection;
/// this aggregates by user so 5 tabs at 50% cap still trip the limit).
///
/// **open** gates `OPEN_SUBDOC` *cold-loads* only — i.e. the path that
/// triggers a fresh `store.load_subdoc` round-trip to PG + S3. Warm
/// reopens (subdoc already cached on this pod) skip the bucket so
/// reconnect storms after a transient blip don't gratuitously charge
/// tokens.
#[derive(Debug, Clone, Copy)]
pub struct RateLimits {
    pub sync_capacity: u32,
    pub sync_refill_per_sec: u32,
    pub sync_ttl_secs: i64,
    pub open_capacity: u32,
    pub open_refill_per_sec: u32,
    pub open_ttl_secs: i64,
}

impl Default for RateLimits {
    fn default() -> Self {
        // Defaults pulled to roughly match the in-process per-connection
        // limiter (100 sync/s) so a single tab cannot trip the per-user
        // limit on its own, while two tabs can. Cold-load is much
        // tighter — a healthy client opens a handful of pages and
        // shouldn't ever come near 20 cold-loads.
        Self {
            sync_capacity: 100,
            sync_refill_per_sec: 100,
            // TTL ≈ 2× refill window (capacity / refill = 1 s here);
            // pad to 5 s so a brief silence doesn't zero the bucket.
            sync_ttl_secs: 5,
            open_capacity: 20,
            open_refill_per_sec: 10,
            // 2 s refill window → 30 s TTL is generous but cheap.
            open_ttl_secs: 30,
        }
    }
}

impl RateLimits {
    pub fn from_env() -> Self {
        let d = Self::default();
        Self {
            sync_capacity: parse_u32("RATELIMIT_WS_SYNC_CAPACITY", d.sync_capacity),
            sync_refill_per_sec: parse_u32("RATELIMIT_WS_SYNC_PER_SEC", d.sync_refill_per_sec),
            sync_ttl_secs: parse_i64("RATELIMIT_WS_SYNC_TTL_SEC", d.sync_ttl_secs),
            open_capacity: parse_u32("RATELIMIT_WS_OPEN_CAPACITY", d.open_capacity),
            open_refill_per_sec: parse_u32("RATELIMIT_WS_OPEN_PER_SEC", d.open_refill_per_sec),
            open_ttl_secs: parse_i64("RATELIMIT_WS_OPEN_TTL_SEC", d.open_ttl_secs),
        }
    }
}

fn parse_u32(key: &str, default: u32) -> u32 {
    std::env::var(key)
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(default)
}

fn parse_i64(key: &str, default: i64) -> i64 {
    std::env::var(key)
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(default)
}

impl AppConfig {
    pub fn from_env() -> anyhow::Result<Self> {
        let bind = std::env::var("FIGMA_REALTIME_BIND")
            .unwrap_or_else(|_| "0.0.0.0:8081".to_string())
            .parse()
            .context("FIGMA_REALTIME_BIND must be a valid socket address")?;

        let jwt_public_pem =
            load_pem("JWT_PUBLIC_KEY_PATH", "JWT_PUBLIC_KEY_PEM").context("load JWT public key")?;

        let jwt_issuer = std::env::var("JWT_ISSUER").unwrap_or_else(|_| "figma-api.local".into());
        let jwt_audience_realtime =
            std::env::var("JWT_AUDIENCE_REALTIME").unwrap_or_else(|_| "realtime".into());
        let jwt_audience_api =
            std::env::var("JWT_AUDIENCE_API").unwrap_or_else(|_| "figma-api".into());

        let node_id =
            std::env::var("FIGMA_REALTIME_NODE_ID").unwrap_or_else(|_| "realtime-local".into());
        let pool = std::env::var("FIGMA_REALTIME_POOL").unwrap_or_else(|_| "standard".into());
        let node_urls = std::env::var("FIGMA_REALTIME_NODE_URLS")
            .ok()
            .map(|raw| parse_node_urls(&raw))
            .transpose()
            .context("parse FIGMA_REALTIME_NODE_URLS")?
            .unwrap_or_default();

        Ok(Self {
            bind,
            jwt_public_pem,
            jwt_issuer,
            jwt_audience_realtime,
            jwt_audience_api,
            node_id,
            pool,
            node_urls,
            rate_limits: RateLimits::from_env(),
        })
    }
}

/// Parse `node-a=ws://host-a/ws,node-b=ws://host-b/ws` into a map.
/// Skips empty entries; rejects entries without `=`.
fn parse_node_urls(raw: &str) -> anyhow::Result<HashMap<String, String>> {
    let mut out = HashMap::new();
    for entry in raw.split(',') {
        let entry = entry.trim();
        if entry.is_empty() {
            continue;
        }
        let (node, url) = entry
            .split_once('=')
            .with_context(|| format!("entry `{entry}` missing `=`"))?;
        let node = node.trim();
        let url = url.trim();
        if node.is_empty() || url.is_empty() {
            return Err(anyhow::anyhow!("entry `{entry}` has empty key or value"));
        }
        out.insert(node.to_owned(), url.to_owned());
    }
    Ok(out)
}

fn load_pem(path_var: &str, pem_var: &str) -> anyhow::Result<Vec<u8>> {
    if let Ok(pem) = std::env::var(pem_var) {
        return Ok(pem.into_bytes());
    }
    let path = std::env::var(path_var)
        .with_context(|| format!("either {path_var} or {pem_var} must be set"))?;
    std::fs::read(&path).with_context(|| format!("read {path}"))
}
