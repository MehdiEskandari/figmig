//! Configuration assembled from environment variables. See `.env.example`.

use std::collections::HashMap;

use anyhow::Context;
use chrono::Duration;

pub struct AppConfig {
    pub bind: std::net::SocketAddr,
    pub jwt_private_pem: Vec<u8>,
    pub jwt_public_pem: Vec<u8>,
    pub jwt_issuer: String,
    pub jwt_audience_api: String,
    pub jwt_audience_realtime: String,
    pub jwt_access_ttl: Duration,
    pub jwt_realtime_ttl: Duration,
    pub refresh_ttl_secs: i64,
    /// Single-node fallback websocket URL. Used when
    /// `realtime_node_urls` is empty (local dev).
    pub realtime_ws_url: String,
    /// Single-node fallback node id stamped into session tokens when
    /// `realtime_node_urls` is empty. Otherwise the session router
    /// resolves a node per request and stamps the resolved id.
    pub realtime_node_id: String,
    /// Pool this API issues sessions for. Maps to the
    /// `realtime_nodes:{pool}` heartbeat ZSET that the API reads to
    /// rendezvous-hash a new client to a live pod.
    pub realtime_pool: String,
    /// `node_id -> ws_url` map of realtime pods this API knows about.
    /// Drives both the owner-hit fast path (returns the URL for the
    /// owner of an existing `doc_owner:*` lease) and the rendezvous
    /// fallback (picks the candidate intersection with alive nodes).
    /// An empty map means "single-node mode" and the API falls back
    /// to `realtime_ws_url` + `realtime_node_id`.
    pub realtime_node_urls: HashMap<String, String>,
}

impl AppConfig {
    pub fn from_env() -> anyhow::Result<Self> {
        let bind = std::env::var("FIGMA_API_BIND")
            .unwrap_or_else(|_| "0.0.0.0:8080".to_string())
            .parse()
            .context("FIGMA_API_BIND must be a valid socket address")?;

        let jwt_private_pem = load_pem("JWT_PRIVATE_KEY_PATH", "JWT_PRIVATE_KEY_PEM")
            .context("load JWT private key")?;
        let jwt_public_pem =
            load_pem("JWT_PUBLIC_KEY_PATH", "JWT_PUBLIC_KEY_PEM").context("load JWT public key")?;

        let jwt_issuer = std::env::var("JWT_ISSUER").unwrap_or_else(|_| "figma-api.local".into());
        let jwt_audience_api =
            std::env::var("JWT_AUDIENCE_API").unwrap_or_else(|_| "figma-api".into());
        let jwt_audience_realtime =
            std::env::var("JWT_AUDIENCE_REALTIME").unwrap_or_else(|_| "realtime".into());

        let access_ttl_secs = match std::env::var("JWT_ACCESS_TTL_SEC") {
            Ok(v) => v
                .parse::<i64>()
                .context("JWT_ACCESS_TTL_SEC must be an integer")?,
            // 1 day. The 15-minute default kicked users out mid-session
            // because the client doesn't silently refresh; a day-long
            // access token keeps a normal working session signed in.
            Err(_) => 86_400,
        };
        let refresh_ttl_secs = match std::env::var("JWT_REFRESH_TTL_SEC") {
            Ok(v) => v
                .parse::<i64>()
                .context("JWT_REFRESH_TTL_SEC must be an integer")?,
            Err(_) => 2_592_000,
        };
        let realtime_ttl_secs = match std::env::var("JWT_REALTIME_TTL_SEC") {
            Ok(v) => v
                .parse::<i64>()
                .context("JWT_REALTIME_TTL_SEC must be an integer")?,
            Err(_) => 90,
        };
        let realtime_ws_url = std::env::var("FIGMA_REALTIME_WS_URL")
            .unwrap_or_else(|_| "ws://127.0.0.1:8081/ws".into());
        let realtime_node_id = std::env::var("FIGMA_REALTIME_DEFAULT_NODE_ID")
            .unwrap_or_else(|_| "realtime-local".into());
        let realtime_pool =
            std::env::var("FIGMA_REALTIME_POOL").unwrap_or_else(|_| "standard".into());
        let realtime_node_urls = std::env::var("FIGMA_REALTIME_NODE_URLS")
            .ok()
            .map(|raw| parse_node_urls(&raw))
            .transpose()
            .context("parse FIGMA_REALTIME_NODE_URLS")?
            .unwrap_or_default();

        Ok(Self {
            bind,
            jwt_private_pem,
            jwt_public_pem,
            jwt_issuer,
            jwt_audience_api,
            jwt_audience_realtime,
            jwt_access_ttl: Duration::seconds(access_ttl_secs),
            jwt_realtime_ttl: Duration::seconds(realtime_ttl_secs),
            refresh_ttl_secs,
            realtime_ws_url,
            realtime_node_id,
            realtime_pool,
            realtime_node_urls,
        })
    }
}

/// Parse `node-a=ws://host-a/ws,node-b=ws://host-b/ws` into a map.
/// Same grammar as `figma-realtime::config::parse_node_urls` — kept
/// duplicated rather than pulled into a shared crate because it's a
/// 12-line function with no other callers and putting it in
/// figma-protocol would couple env parsing to wire types.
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
