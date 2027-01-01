//! Multi-node routing primitives (M6) — see `backend/review1.md`.
//!
//! Three Redis keys cover ownership + liveness:
//! - `doc_owner:{doc_id}` — STRING `"{node_id}|{pool}|{owned_since_unix}"`,
//!   TTL [`LEASE_TTL_SECS`]. Only the realtime pod that owns the doc
//!   writes this. Claimed atomically via `SET NX EX`; renewed atomically
//!   via the Lua check-and-renew below so we never overwrite a foreign
//!   owner; released atomically via the same compare-and-delete idiom.
//! - `realtime_nodes:{pool}` — ZSET, member = `node_id`, score =
//!   last-heartbeat-unix-secs. Each live pod ZADDs every
//!   [`HEARTBEAT_INTERVAL_SECS`]; readers filter `score > now -
//!   DEAD_THRESHOLD_SECS`.
//! - `node:{node_id}` — STRING `"1"`, TTL [`NODE_KEY_TTL_SECS`]. Paired
//!   with the ZSET entry. The API uses `EXISTS` on this key to verify an
//!   owner is alive without paying for a ZSCORE round-trip. Its TTL is
//!   generous (6× heartbeat) so a brief renewal gap doesn't churn
//!   ownership.
//!
//! All keys live under TTLs so a crashed pod's leases are cleaned up
//! within [`LEASE_TTL_SECS`] automatically.

use std::future::Future;
use std::time::Duration;

use anyhow::{anyhow, Context};
use chrono::Utc;
use redis::AsyncCommands;
use sha2::{Digest, Sha256};
use tokio::time::Instant;
use uuid::Uuid;

use crate::RedisPool;

/// How long a `doc_owner:*` lease lives before TTL expiry. Tolerates ~3
/// missed renewals. Bounds the max-unavailable window when a pod crashes.
pub const LEASE_TTL_SECS: i64 = 15;
/// Cadence at which an owning pod refreshes its leases. 3× safety factor
/// against [`LEASE_TTL_SECS`].
pub const RENEWAL_INTERVAL_SECS: i64 = 5;
/// Cadence at which each realtime pod heartbeats into the node registry.
/// Same as renewal — one timer per pod fans out into both writes.
pub const HEARTBEAT_INTERVAL_SECS: i64 = 5;
/// TTL on the `node:{node_id}` liveness key. Generous so a brief
/// heartbeat gap doesn't make the API consider a healthy pod dead.
pub const NODE_KEY_TTL_SECS: i64 = 30;
/// Cutoff used by `list_alive_nodes` to drop dead pods from the candidate
/// set. 4× heartbeat — conservative against transient partitions.
pub const DEAD_THRESHOLD_SECS: i64 = 20;

pub type NodeId = String;
pub type Pool = String;

/// What's stored at `doc_owner:{doc_id}`. `owned_since_unix` lets the
/// owning pod assert exact identity for compare-and-renew + ops
/// observability (operators can tell at a glance how long a doc's been
/// pinned to its current node).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OwnerRecord {
    pub node_id: NodeId,
    pub pool: Pool,
    pub owned_since_unix: i64,
}

impl OwnerRecord {
    pub fn encode(&self) -> String {
        format!("{}|{}|{}", self.node_id, self.pool, self.owned_since_unix)
    }

    pub fn decode(raw: &str) -> Option<Self> {
        let mut parts = raw.splitn(3, '|');
        let node_id = parts.next()?.to_string();
        let pool = parts.next()?.to_string();
        let owned_since_unix = parts.next()?.parse().ok()?;
        if parts.next().is_some() {
            // Three-part exactly; reject trailing garbage.
            return None;
        }
        Some(Self {
            node_id,
            pool,
            owned_since_unix,
        })
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ClaimOutcome {
    /// We just acquired the lease. Caller should start renewing.
    Claimed {
        record: OwnerRecord,
        /// Lower bound for the Redis lease's last successful refresh.
        /// The owner can therefore self-fence before `confirmed_at + TTL`
        /// even when Redis becomes unreachable afterward.
        confirmed_at: Instant,
    },
    /// The lease already named us (e.g. concurrent OPEN_DOC for the
    /// same doc, both reaching the realtime pod). Caller may continue.
    AlreadyMine {
        record: OwnerRecord,
        /// Lower bound for the successful compare-and-renew performed
        /// before returning this outcome.
        confirmed_at: Instant,
    },
    /// Some other node owns this doc. Caller should emit `MIGRATE`.
    ForeignOwner(OwnerRecord),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RenewOutcome {
    /// Lease still ours; TTL refreshed.
    Renewed,
    /// Key is gone (TTL expired or someone else owns it now). Caller
    /// must self-fence: drop the room, kick clients.
    Lost,
}

fn owner_key(doc_id: Uuid) -> String {
    format!("doc_owner:{doc_id}")
}

fn nodes_key(pool: &str) -> String {
    format!("realtime_nodes:{pool}")
}

fn node_alive_key(node_id: &str) -> String {
    format!("node:{node_id}")
}

/// Atomically claim ownership of `doc_id` for `me`. Returns
/// [`ClaimOutcome::Claimed`] if we won the race, [`AlreadyMine`] if
/// we already owned it, or [`ForeignOwner`] if someone else holds the
/// lease (and the caller should emit `MIGRATE`).
pub async fn claim_owner(
    redis: &RedisPool,
    doc_id: Uuid,
    me: &str,
    pool: &str,
) -> anyhow::Result<ClaimOutcome> {
    crate::redis::with_timeout(
        "claim document owner",
        Box::pin(async {
            let claim_started = Instant::now();
            let record = OwnerRecord {
                node_id: me.to_string(),
                pool: pool.to_string(),
                owned_since_unix: Utc::now().timestamp(),
            };
            let value = record.encode();
            let key = owner_key(doc_id);

            let mut conn = redis.get().await.context("redis conn")?;
            let claimed: Option<String> = redis::cmd("SET")
                .arg(&key)
                .arg(&value)
                .arg("NX")
                .arg("EX")
                .arg(LEASE_TTL_SECS)
                .query_async(&mut conn)
                .await
                .context("SET NX EX")?;
            if claimed.is_some() {
                return Ok(ClaimOutcome::Claimed {
                    record,
                    confirmed_at: claim_started,
                });
            }

            // Lost the race; read who actually owns it.
            let existing: Option<String> = conn.get(&key).await.context("GET owner")?;
            let Some(raw) = existing else {
                // Key TTLed between our SET NX and the GET. Treat as a foreign
                // owner so the caller retries via the normal MIGRATE path —
                // the next claim attempt will succeed.
                return Err(anyhow!("owner key vanished mid-claim"));
            };
            let owner = OwnerRecord::decode(&raw)
                .ok_or_else(|| anyhow!("malformed owner record at {key}: {raw}"))?;
            if owner.node_id != me {
                return Ok(ClaimOutcome::ForeignOwner(owner));
            }

            // Reading our own record proves only that it exists *now*; it may
            // have less than a second left on its TTL. Refresh it before handing
            // the caller a new local ownership proof. Otherwise a restarted pod
            // reusing the same node id could serve beyond the Redis lease expiry.
            drop(conn);
            let renewal_started = Instant::now();
            match renew_owner(redis, doc_id, &owner).await? {
                RenewOutcome::Renewed => Ok(ClaimOutcome::AlreadyMine {
                    record: owner,
                    confirmed_at: renewal_started,
                }),
                RenewOutcome::Lost => {
                    Err(anyhow!("owner lease vanished while reasserting ownership"))
                }
            }
        }),
    )
    .await
}

const RENEW_SCRIPT: &str = r"
local cur = redis.call('GET', KEYS[1])
if cur == ARGV[1] then
    return redis.call('EXPIRE', KEYS[1], ARGV[2])
end
return 0
";

const RELEASE_SCRIPT: &str = r"
local cur = redis.call('GET', KEYS[1])
if cur == ARGV[1] then
    return redis.call('DEL', KEYS[1])
end
return 0
";

/// Renew `expected`'s lease atomically: compare the current stored value
/// against the encoded record and bump the TTL only if they match.
/// Returns [`RenewOutcome::Lost`] when the key has expired or been
/// taken over — the caller MUST self-fence (drop the room, kick clients).
pub async fn renew_owner(
    redis: &RedisPool,
    doc_id: Uuid,
    expected: &OwnerRecord,
) -> anyhow::Result<RenewOutcome> {
    crate::redis::with_timeout("renew document owner", async {
        let key = owner_key(doc_id);
        let value = expected.encode();

        let mut conn = redis.get().await.context("redis conn")?;
        let script = redis::Script::new(RENEW_SCRIPT);
        let result: i64 = script
            .key(&key)
            .arg(&value)
            .arg(LEASE_TTL_SECS)
            .invoke_async(&mut conn)
            .await
            .context("renew script")?;
        if result == 1 {
            Ok(RenewOutcome::Renewed)
        } else {
            Ok(RenewOutcome::Lost)
        }
    })
    .await
}

/// Renew a full pod ownership snapshot in one Redis pipeline.
///
/// The previous per-document loop paid for a pool checkout and network
/// round trip for every room. At the configured 5,000-room ceiling that
/// could itself overrun the 15-second lease window. One bounded pipeline
/// keeps the sweep time approximately constant and returns an outcome for
/// every input record in the same order.
pub async fn renew_owners(
    redis: &RedisPool,
    owners: &[(Uuid, OwnerRecord)],
) -> anyhow::Result<Vec<(Uuid, RenewOutcome)>> {
    if owners.is_empty() {
        return Ok(Vec::new());
    }

    crate::redis::with_timeout("renew document owner batch", async {
        let mut conn = redis.get().await.context("redis conn")?;
        let mut pipe = redis::pipe();
        for (doc_id, expected) in owners {
            pipe.cmd("EVAL")
                .arg(RENEW_SCRIPT)
                .arg(1)
                .arg(owner_key(*doc_id))
                .arg(expected.encode())
                .arg(LEASE_TTL_SECS);
        }
        let raw: Vec<i64> = pipe
            .query_async(&mut conn)
            .await
            .context("renew owner pipeline")?;
        if raw.len() != owners.len() {
            return Err(anyhow!(
                "renew owner pipeline returned {} results for {} leases",
                raw.len(),
                owners.len()
            ));
        }
        Ok(owners
            .iter()
            .zip(raw)
            .map(|((doc_id, _), result)| {
                (
                    *doc_id,
                    if result == 1 {
                        RenewOutcome::Renewed
                    } else {
                        RenewOutcome::Lost
                    },
                )
            })
            .collect())
    })
    .await
}

/// Release the lease only if we still hold it. Returns `true` if we
/// deleted the key, `false` if someone else owns it (no-op).
pub async fn release_owner(
    redis: &RedisPool,
    doc_id: Uuid,
    expected: &OwnerRecord,
) -> anyhow::Result<bool> {
    crate::redis::with_timeout("release document owner", async {
        let key = owner_key(doc_id);
        let value = expected.encode();

        let mut conn = redis.get().await.context("redis conn")?;
        let script = redis::Script::new(RELEASE_SCRIPT);
        let result: i64 = script
            .key(&key)
            .arg(&value)
            .invoke_async(&mut conn)
            .await
            .context("release script")?;
        Ok(result == 1)
    })
    .await
}

/// Read the current owner record without touching it. Used by the API
/// session endpoint to decide where to point a new client.
pub async fn read_owner(redis: &RedisPool, doc_id: Uuid) -> anyhow::Result<Option<OwnerRecord>> {
    crate::redis::with_timeout("read document owner", async {
        let mut conn = redis.get().await.context("redis conn")?;
        let raw: Option<String> = conn.get(owner_key(doc_id)).await.context("GET owner")?;
        let Some(raw) = raw else {
            return Ok(None);
        };
        OwnerRecord::decode(&raw)
            .map(Some)
            .ok_or_else(|| anyhow!("malformed owner record: {raw}"))
    })
    .await
}

/// Refresh both the ZSET heartbeat entry and the paired `node:{node_id}`
/// liveness key. Called every [`HEARTBEAT_INTERVAL_SECS`] by every
/// realtime pod. Cheap (two Redis writes); no transactionality needed —
/// a torn write at heartbeat time just means a brief disagreement.
pub async fn heartbeat_node(redis: &RedisPool, node_id: &str, pool: &str) -> anyhow::Result<()> {
    crate::redis::with_timeout("heartbeat realtime node", async {
        let mut conn = redis.get().await.context("redis conn")?;
        let now = Utc::now().timestamp();
        let _: i64 = conn
            .zadd(nodes_key(pool), node_id, now)
            .await
            .context("ZADD heartbeat")?;
        let _: () = conn
            .set_ex(node_alive_key(node_id), "1", NODE_KEY_TTL_SECS as u64)
            .await
            .context("SET node alive")?;
        Ok(())
    })
    .await
}

/// Best-effort deregistration when a pod is shutting down gracefully.
/// Hard crashes rely on TTL expiry instead.
pub async fn deregister_node(redis: &RedisPool, node_id: &str, pool: &str) -> anyhow::Result<()> {
    crate::redis::with_timeout("deregister realtime node", async {
        let mut conn = redis.get().await.context("redis conn")?;
        let _: i64 = conn
            .zrem(nodes_key(pool), node_id)
            .await
            .context("ZREM node")?;
        let _: i64 = conn
            .del(node_alive_key(node_id))
            .await
            .context("DEL node:{}")?;
        Ok(())
    })
    .await
}

/// Enumerate live members of a realtime pool. Filters out heartbeats
/// older than [`DEAD_THRESHOLD_SECS`].
pub async fn list_alive_nodes(redis: &RedisPool, pool: &str) -> anyhow::Result<Vec<NodeId>> {
    crate::redis::with_timeout("list live realtime nodes", async {
        let cutoff = Utc::now().timestamp() - DEAD_THRESHOLD_SECS;
        let mut conn = redis.get().await.context("redis conn")?;
        let nodes: Vec<String> = conn
            .zrangebyscore(nodes_key(pool), cutoff, "+inf")
            .await
            .context("ZRANGEBYSCORE alive nodes")?;
        Ok(nodes)
    })
    .await
}

/// NATS subject for graceful-drain announcements. A realtime pod
/// publishes here as it starts draining; the message is purely
/// informational (the operational work of removing the pod from
/// `realtime_nodes:{pool}` happens via [`deregister_node`]).
/// Subscribers can use these messages for ops dashboards, cross-pod
/// pre-fetching of soon-to-migrate doc state, or audit logs.
pub const DRAIN_SUBJECT: &str = "sys.routing.draining";

/// A drain announcement is advisory and must never hold the shutdown
/// sequence behind a disconnected NATS client. One second is ample for
/// the healthy publish + flush path while keeping pod termination bounded
/// during a broker outage.
const DRAIN_ANNOUNCEMENT_TIMEOUT: Duration = Duration::from_secs(1);

/// Payload published to [`DRAIN_SUBJECT`] when a pod starts
/// draining. Stable JSON — additive fields go to the bottom.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, PartialEq, Eq)]
pub struct DrainAnnouncement {
    pub node_id: NodeId,
    pub pool: Pool,
    /// `chrono::Utc::now().timestamp()` at announce time. Lets
    /// subscribers de-dupe stale announcements after a restart.
    pub draining_at_unix: i64,
}

/// Publish a [`DrainAnnouncement`] to [`DRAIN_SUBJECT`]. Best-effort and
/// bounded: this returns a publish, flush, or timeout error rather than
/// allowing an unavailable broker to block the caller's drain sequence.
pub async fn publish_draining(
    nats: &async_nats::Client,
    node_id: &str,
    pool: &str,
) -> anyhow::Result<()> {
    let announcement = DrainAnnouncement {
        node_id: node_id.to_owned(),
        pool: pool.to_owned(),
        draining_at_unix: Utc::now().timestamp(),
    };
    let payload = serde_json::to_vec(&announcement).context("encode drain announcement")?;
    await_drain_announcement(DRAIN_ANNOUNCEMENT_TIMEOUT, async move {
        nats.publish(DRAIN_SUBJECT, payload.into())
            .await
            .map_err(|e| anyhow!("publish drain announcement: {e}"))?;
        // Flush so the wire commit is observable before we move on with
        // the destructive parts of the drain (release_owner / kicks).
        nats.flush()
            .await
            .map_err(|e| anyhow!("flush drain announcement: {e}"))?;
        Ok(())
    })
    .await
}

async fn await_drain_announcement<F>(timeout: Duration, work: F) -> anyhow::Result<()>
where
    F: Future<Output = anyhow::Result<()>>,
{
    tokio::time::timeout(timeout, work).await.map_err(|_| {
        anyhow!(
            "drain announcement timed out after {} ms",
            timeout.as_millis()
        )
    })?
}

/// `EXISTS node:{node_id}` — true if the node has heartbeated within
/// [`NODE_KEY_TTL_SECS`]. The API uses this to verify an owner is alive
/// without a full ZSCORE round-trip.
pub async fn is_node_alive(redis: &RedisPool, node_id: &str) -> anyhow::Result<bool> {
    crate::redis::with_timeout("check realtime node liveness", async {
        let mut conn = redis.get().await.context("redis conn")?;
        let exists: bool = conn
            .exists(node_alive_key(node_id))
            .await
            .context("EXISTS node alive")?;
        Ok(exists)
    })
    .await
}

/// Rendezvous (highest-random-weight) hashing: pick the candidate with
/// the largest deterministic `weight(doc_id, candidate)` score. Returns
/// `None` when the candidate slice is empty.
///
/// Properties this routing relies on:
/// - **Deterministic.** Same (doc_id, candidate set) → same winner on
///   every node, every process restart. No randomized hasher seed.
/// - **Stable under cluster churn.** Adding or removing one node only
///   shifts ~1/N of the doc population, not all of it — much gentler
///   than a `hash(doc_id) % N` style scheme during scale events.
/// - **Cheap.** SHA-256 of (doc_id || `|` || node_id) per candidate; a
///   couple hundred ns per node even at 16+ pods.
///
/// We use SHA-256 (already in the workspace via figma-auth) for stable
/// cross-process hashing — `std::hash::DefaultHasher` would be
/// randomized per process.
#[must_use]
pub fn rendezvous_pick(doc_id: Uuid, candidates: &[String]) -> Option<&str> {
    candidates
        .iter()
        .map(|c| (rendezvous_weight(doc_id, c), c.as_str()))
        .max_by_key(|(w, _)| *w)
        .map(|(_, node)| node)
}

fn rendezvous_weight(doc_id: Uuid, node: &str) -> u64 {
    let mut hasher = Sha256::new();
    hasher.update(doc_id.as_bytes());
    hasher.update(b"|");
    hasher.update(node.as_bytes());
    let digest = hasher.finalize();
    // First 8 bytes of the digest as a big-endian u64 is plenty of
    // ranking entropy and matches the standard rendezvous formulation.
    let mut head = [0u8; 8];
    head.copy_from_slice(&digest[..8]);
    u64::from_be_bytes(head)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{redis as fr, RedisConfig};

    #[tokio::test]
    async fn drain_announcement_is_bounded_when_broker_work_stalls() {
        let started = std::time::Instant::now();
        let err = await_drain_announcement(
            Duration::from_millis(20),
            std::future::pending::<anyhow::Result<()>>(),
        )
        .await
        .expect_err("a stalled announcement must time out");

        assert!(err.to_string().contains("timed out after 20 ms"));
        assert!(
            started.elapsed() < Duration::from_secs(1),
            "stalled broker work exceeded the shutdown bound"
        );
    }

    fn pool() -> RedisPool {
        let cfg = RedisConfig {
            url: std::env::var("REDIS_URL").expect("REDIS_URL"),
            max_size: 4,
        };
        fr::connect(&cfg).expect("redis pool")
    }

    fn fresh_node() -> String {
        format!("node-{}", Uuid::new_v4())
    }

    #[test]
    fn owner_record_roundtrip() {
        let r = OwnerRecord {
            node_id: "node-a".into(),
            pool: "standard".into(),
            owned_since_unix: 1_700_000_000,
        };
        let encoded = r.encode();
        assert_eq!(encoded, "node-a|standard|1700000000");
        assert_eq!(OwnerRecord::decode(&encoded), Some(r));
    }

    #[test]
    fn owner_record_rejects_garbage() {
        assert_eq!(OwnerRecord::decode(""), None);
        assert_eq!(OwnerRecord::decode("node|pool"), None);
        assert_eq!(OwnerRecord::decode("node|pool|notanumber"), None);
    }

    #[tokio::test]
    async fn claim_owner_first_wins_second_sees_foreign() {
        let redis = pool();
        let doc = Uuid::now_v7();
        let a = fresh_node();
        let b = fresh_node();

        let first = claim_owner(&redis, doc, &a, "standard").await.unwrap();
        assert!(matches!(first, ClaimOutcome::Claimed { .. }));

        let second = claim_owner(&redis, doc, &b, "standard").await.unwrap();
        match second {
            ClaimOutcome::ForeignOwner(owner) => assert_eq!(owner.node_id, a),
            other => panic!("expected ForeignOwner, got {other:?}"),
        }

        let same = claim_owner(&redis, doc, &a, "standard").await.unwrap();
        assert!(matches!(same, ClaimOutcome::AlreadyMine { .. }));
    }

    #[tokio::test]
    async fn already_mine_reassertion_refreshes_a_nearly_expired_lease() {
        let redis = pool();
        let doc = Uuid::now_v7();
        let node = fresh_node();
        let first = claim_owner(&redis, doc, &node, "standard").await.unwrap();
        let ClaimOutcome::Claimed {
            confirmed_at: first_proof,
            ..
        } = first
        else {
            panic!("first claim should win");
        };

        let mut conn = redis.get().await.unwrap();
        let shortened: bool = conn.expire(owner_key(doc), 1).await.unwrap();
        assert!(shortened);
        drop(conn);

        let same = claim_owner(&redis, doc, &node, "standard").await.unwrap();
        let ClaimOutcome::AlreadyMine {
            confirmed_at: second_proof,
            ..
        } = same
        else {
            panic!("same node should reassert its existing lease");
        };
        assert!(second_proof >= first_proof);

        let mut conn = redis.get().await.unwrap();
        let ttl: i64 = conn.ttl(owner_key(doc)).await.unwrap();
        assert!(
            ttl >= LEASE_TTL_SECS - 1,
            "reassertion should restore the full lease TTL, got {ttl}s"
        );
    }

    #[tokio::test]
    async fn renew_keeps_lease_when_we_still_own() {
        let redis = pool();
        let doc = Uuid::now_v7();
        let me = fresh_node();
        let ClaimOutcome::Claimed { record, .. } =
            claim_owner(&redis, doc, &me, "standard").await.unwrap()
        else {
            panic!("first claim should win");
        };
        let outcome = renew_owner(&redis, doc, &record).await.unwrap();
        assert_eq!(outcome, RenewOutcome::Renewed);
    }

    #[tokio::test]
    async fn batched_renewal_reports_each_owned_and_lost_lease_in_order() {
        let redis = pool();
        let node = fresh_node();
        let owned_doc = Uuid::now_v7();
        let lost_doc = Uuid::now_v7();
        let ClaimOutcome::Claimed {
            record: owned_record,
            ..
        } = claim_owner(&redis, owned_doc, &node, "standard")
            .await
            .unwrap()
        else {
            panic!("owned doc claim should win");
        };
        let ClaimOutcome::Claimed {
            record: lost_record,
            ..
        } = claim_owner(&redis, lost_doc, &node, "standard")
            .await
            .unwrap()
        else {
            panic!("lost doc claim should initially win");
        };
        let _: i64 = redis
            .get()
            .await
            .unwrap()
            .del(owner_key(lost_doc))
            .await
            .unwrap();

        let outcomes = renew_owners(
            &redis,
            &[(owned_doc, owned_record), (lost_doc, lost_record)],
        )
        .await
        .unwrap();
        assert_eq!(
            outcomes,
            vec![
                (owned_doc, RenewOutcome::Renewed),
                (lost_doc, RenewOutcome::Lost),
            ]
        );
    }

    #[tokio::test]
    async fn renew_returns_lost_when_taken_over() {
        let redis = pool();
        let doc = Uuid::now_v7();
        let a = fresh_node();
        let b = fresh_node();
        let ClaimOutcome::Claimed { record: rec_a, .. } =
            claim_owner(&redis, doc, &a, "standard").await.unwrap()
        else {
            panic!();
        };
        // Simulate take-over by DELing then re-claiming as B (would
        // normally happen after TTL expiry).
        let _: i64 = redis
            .get()
            .await
            .unwrap()
            .del(owner_key(doc))
            .await
            .unwrap();
        let _ = claim_owner(&redis, doc, &b, "standard").await.unwrap();

        let outcome = renew_owner(&redis, doc, &rec_a).await.unwrap();
        assert_eq!(outcome, RenewOutcome::Lost);
    }

    #[tokio::test]
    async fn release_only_succeeds_when_we_still_own() {
        let redis = pool();
        let doc = Uuid::now_v7();
        let me = fresh_node();
        let ClaimOutcome::Claimed { record, .. } =
            claim_owner(&redis, doc, &me, "standard").await.unwrap()
        else {
            panic!();
        };
        let released = release_owner(&redis, doc, &record).await.unwrap();
        assert!(released);
        // Second release is a no-op since the key is gone.
        let released_again = release_owner(&redis, doc, &record).await.unwrap();
        assert!(!released_again);
    }

    #[tokio::test]
    async fn read_owner_returns_none_when_no_lease() {
        let redis = pool();
        let doc = Uuid::now_v7();
        let owner = read_owner(&redis, doc).await.unwrap();
        assert!(owner.is_none());
    }

    #[tokio::test]
    async fn heartbeat_then_list_alive_nodes_includes_us() {
        let redis = pool();
        let node = fresh_node();
        heartbeat_node(&redis, &node, "standard").await.unwrap();
        let alive = list_alive_nodes(&redis, "standard").await.unwrap();
        assert!(alive.contains(&node), "alive nodes: {alive:?}");
    }

    #[tokio::test]
    async fn list_alive_excludes_stale_zset_entries() {
        let redis = pool();
        let pool_name = format!("test-pool-{}", Uuid::new_v4());
        let fresh = fresh_node();
        let stale = fresh_node();
        let mut conn = redis.get().await.unwrap();
        // Fresh node — score = now
        let _: i64 = conn
            .zadd(nodes_key(&pool_name), &fresh, Utc::now().timestamp())
            .await
            .unwrap();
        // Stale node — score = 100s ago (well beyond DEAD_THRESHOLD_SECS)
        let _: i64 = conn
            .zadd(nodes_key(&pool_name), &stale, Utc::now().timestamp() - 100)
            .await
            .unwrap();
        let alive = list_alive_nodes(&redis, &pool_name).await.unwrap();
        assert!(alive.contains(&fresh));
        assert!(!alive.contains(&stale), "stale leaked: {alive:?}");
    }

    #[tokio::test]
    async fn is_node_alive_after_heartbeat() {
        let redis = pool();
        let node = fresh_node();
        heartbeat_node(&redis, &node, "standard").await.unwrap();
        assert!(is_node_alive(&redis, &node).await.unwrap());
    }

    #[tokio::test]
    async fn is_node_alive_returns_false_for_unknown_node() {
        let redis = pool();
        let node = fresh_node();
        assert!(!is_node_alive(&redis, &node).await.unwrap());
    }

    #[test]
    fn rendezvous_pick_returns_none_on_empty() {
        assert_eq!(rendezvous_pick(Uuid::now_v7(), &[]), None);
    }

    #[test]
    fn rendezvous_pick_is_deterministic_for_same_inputs() {
        let doc = Uuid::parse_str("aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee").unwrap();
        let nodes: Vec<String> = vec!["node-a".into(), "node-b".into(), "node-c".into()];
        let picked1 = rendezvous_pick(doc, &nodes).unwrap().to_owned();
        let picked2 = rendezvous_pick(doc, &nodes).unwrap();
        assert_eq!(picked1, picked2);
        // Permuting the candidate list does not change the winner.
        let permuted: Vec<String> = vec!["node-c".into(), "node-a".into(), "node-b".into()];
        let picked3 = rendezvous_pick(doc, &permuted).unwrap();
        assert_eq!(picked1, picked3);
    }

    #[test]
    fn rendezvous_pick_distributes_across_docs() {
        // Sanity check: many different doc ids should not all hash to
        // the same node. A trivial implementation that ignored doc_id
        // would fail this.
        let nodes: Vec<String> = (0..4).map(|i| format!("node-{i}")).collect();
        let mut counts: std::collections::HashMap<String, usize> = std::collections::HashMap::new();
        for _ in 0..400 {
            let doc = Uuid::new_v4();
            let p = rendezvous_pick(doc, &nodes).unwrap();
            *counts.entry(p.to_owned()).or_default() += 1;
        }
        // Every node should pick up at least a few hits; we allow a
        // generous margin since 400 samples have variance.
        for (node, count) in &counts {
            assert!(*count > 20, "node {node} got only {count}/400");
        }
        assert_eq!(counts.len(), 4, "all four nodes received some traffic");
    }

    #[test]
    fn rendezvous_pick_is_stable_when_removing_unrelated_node() {
        // Removing a *losing* candidate from the slice must not change
        // the winner — this is the rendezvous-hash stability property
        // that keeps cluster churn cheap.
        let doc = Uuid::new_v4();
        let mut nodes: Vec<String> = vec![
            "node-a".into(),
            "node-b".into(),
            "node-c".into(),
            "node-d".into(),
        ];
        let winner = rendezvous_pick(doc, &nodes).unwrap().to_owned();
        // Drop one node that is *not* the winner.
        let loser = nodes
            .iter()
            .find(|n| **n != winner)
            .expect("at least one non-winner")
            .clone();
        nodes.retain(|n| n != &loser);
        let winner_after = rendezvous_pick(doc, &nodes).unwrap();
        assert_eq!(winner, winner_after);
    }

    #[tokio::test]
    async fn deregister_node_removes_both_keys() {
        let redis = pool();
        let pool_name = format!("test-pool-{}", Uuid::new_v4());
        let node = fresh_node();
        heartbeat_node(&redis, &node, &pool_name).await.unwrap();
        assert!(list_alive_nodes(&redis, &pool_name)
            .await
            .unwrap()
            .contains(&node));
        assert!(is_node_alive(&redis, &node).await.unwrap());

        deregister_node(&redis, &node, &pool_name).await.unwrap();
        assert!(!list_alive_nodes(&redis, &pool_name)
            .await
            .unwrap()
            .contains(&node));
        assert!(!is_node_alive(&redis, &node).await.unwrap());
    }
}
