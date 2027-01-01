//! Per-request realtime routing for `/v1/documents/:id/session`.
//!
//! Two paths in priority order:
//!
//! 1. **Owner hit.** If `doc_owner:{doc_id}` is set, the doc is already
//!    pinned to a node. We only honor that record when the owning node
//!    is *both* alive (`node:{node_id}` exists) *and* listed in our
//!    configured `node_id → ws_url` map. A stale or unknown owner
//!    falls through to the rendezvous path.
//!
//! 2. **Rendezvous fallback.** Intersect the set of alive nodes
//!    (`list_alive_nodes(pool)`) with the configured URL map, and pick
//!    a winner via deterministic rendezvous hashing on `doc_id`. This
//!    way: every API pod picks the same destination for the same doc,
//!    and adding / removing one realtime node only shifts ~1/N of the
//!    population.
//!
//! Empty cluster — no candidates after the intersection — surfaces as
//! `ApiError::ServiceUnavailable` (503) so clients retry rather than
//! receive a token pointing nowhere.
//!
//! Single-node mode: when the configured `node_urls` map is empty
//! (typical `cargo run` against one realtime instance), we bypass all
//! of the above and return the legacy `(realtime_node_id,
//! realtime_ws_url)` pair directly. The realtime pod's AUTH check
//! still enforces that the stamped `node` claim matches its own id.

use std::collections::HashMap;

use figma_storage::routing::{is_node_alive, list_alive_nodes, read_owner, rendezvous_pick};
use figma_storage::RedisPool;
use uuid::Uuid;

use crate::error::ApiError;

/// Concrete routing decision for one `/session` request.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RealtimeRoute {
    pub node_id: String,
    pub ws_url: String,
}

/// Single-node fallback used when `node_urls` is empty. Keeping the
/// pair as one struct avoids accidentally passing the URL of one
/// fallback config alongside the node id of another.
#[derive(Debug, Clone)]
pub struct SingleNodeFallback<'a> {
    pub node_id: &'a str,
    pub ws_url: &'a str,
}

/// Resolve where a `/session` request should point.
///
/// The function performs at most three Redis reads:
///   - `GET doc_owner:{doc_id}`
///   - `EXISTS node:{owner_node_id}` (only when the owner record is present)
///   - `ZRANGEBYSCORE realtime_nodes:{pool}` (only on the fallback path)
// `implicit_hasher` is not actionable here: all callers build the map
// with the default hasher (env-loaded via `String -> String`), and
// making the function generic over BuildHasher would only complicate
// the signature without buying a real call site.
#[allow(clippy::implicit_hasher)]
pub async fn resolve_route(
    redis: &RedisPool,
    pool: &str,
    node_urls: &HashMap<String, String>,
    fallback: SingleNodeFallback<'_>,
    doc_id: Uuid,
) -> Result<RealtimeRoute, ApiError> {
    // Single-node dev mode short-circuit.
    if node_urls.is_empty() {
        return Ok(RealtimeRoute {
            node_id: fallback.node_id.to_owned(),
            ws_url: fallback.ws_url.to_owned(),
        });
    }

    // Owner-hit fast path.
    if let Some(owner) = read_owner(redis, doc_id)
        .await
        .map_err(ApiError::Internal)?
    {
        let alive = is_node_alive(redis, &owner.node_id)
            .await
            .map_err(ApiError::Internal)?;
        if alive {
            if let Some(url) = node_urls.get(&owner.node_id) {
                return Ok(RealtimeRoute {
                    node_id: owner.node_id,
                    ws_url: url.clone(),
                });
            }
            // Owner is alive but not in our URL map — this API pod
            // can't generate a working session for that node. Fall
            // through to rendezvous; logged so an operator can spot
            // configuration drift.
            tracing::warn!(
                node = %owner.node_id,
                "doc_owner alive but missing from FIGMA_REALTIME_NODE_URLS; \
                 falling back to rendezvous-hash"
            );
        } else {
            tracing::debug!(
                node = %owner.node_id,
                "doc_owner stale (no node:{{id}} key); falling back to rendezvous-hash"
            );
        }
    }

    // Rendezvous fallback over the *intersection* of alive ∩ known.
    let alive = list_alive_nodes(redis, pool)
        .await
        .map_err(ApiError::Internal)?;
    let candidates: Vec<String> = alive
        .into_iter()
        .filter(|node| node_urls.contains_key(node))
        .collect();
    let Some(picked) = rendezvous_pick(doc_id, &candidates) else {
        return Err(ApiError::ServiceUnavailable(format!(
            "no live realtime nodes in pool `{pool}` are reachable via the API's \
             node-URL map; the cluster is empty or has drifted from this API's config"
        )));
    };
    let ws_url = node_urls
        .get(picked)
        .cloned()
        .expect("picked node comes from intersection with node_urls");
    Ok(RealtimeRoute {
        node_id: picked.to_owned(),
        ws_url,
    })
}
