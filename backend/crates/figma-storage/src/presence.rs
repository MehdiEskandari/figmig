//! Per-document presence mirror in Redis.
//!
//! Key: `room:{doc_id}` (HASH).
//! Field: `{user_id}:{conn_id}`.
//! Value: `"{conn_id}|{unix_secs}"`.
//!
//! - The realtime pod calls [`touch`] on every OPEN_DOC and every
//!   heartbeat tick (default 25 s); both also refresh the per-hash TTL
//!   so dead pods don't leave entries lingering forever.
//! - Presence is stored per websocket connection, not per user, so
//!   duplicate tabs from the same account show as separate sessions.
//! - [`remove_if_owner`] deletes only the disconnecting connection's
//!   field, so one tab closing doesn't remove another tab's presence.
//! - [`list`] is read by the `figma-api` viewers endpoint to enumerate
//!   currently-active viewers for a document.

use anyhow::{anyhow, Context};
use chrono::{DateTime, Utc};
use redis::AsyncCommands;
use uuid::Uuid;

use crate::RedisPool;

/// Hash TTL refreshed on every touch. Stale entries past this window
/// are eligible for cleanup.
pub const PRESENCE_TTL_SECS: i64 = 60;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PresenceEntry {
    pub user_id: Uuid,
    pub conn_id: u64,
    pub last_active: DateTime<Utc>,
}

fn room_key(doc_id: Uuid) -> String {
    format!("room:{doc_id}")
}

fn field_key(user_id: Uuid, conn_id: u64) -> String {
    format!("{user_id}:{conn_id}")
}

fn encode_value(conn_id: u64, last_active_unix: i64) -> String {
    format!("{conn_id}|{last_active_unix}")
}

fn decode_value(raw: &str) -> Option<(u64, i64)> {
    let (conn, ts) = raw.split_once('|')?;
    Some((conn.parse().ok()?, ts.parse().ok()?))
}

/// Record (or refresh) a user's presence for this document. Called on
/// OPEN_DOC and per heartbeat. Always refreshes the per-hash TTL.
pub async fn touch(
    redis: &RedisPool,
    doc_id: Uuid,
    user_id: Uuid,
    conn_id: u64,
) -> anyhow::Result<()> {
    crate::redis::with_timeout("touch presence", async {
        let mut conn = redis.get().await.context("acquire redis conn")?;
        let key = room_key(doc_id);
        let value = encode_value(conn_id, Utc::now().timestamp());
        let _: () = conn
            .hset(&key, field_key(user_id, conn_id), value)
            .await
            .context("HSET presence")?;
        let _: bool = conn
            .expire(&key, PRESENCE_TTL_SECS)
            .await
            .context("EXPIRE presence")?;
        Ok(())
    })
    .await
}

/// Remove this connection's presence entry. Also understands the
/// legacy `{user_id}` field shape so old entries age out cleanly
/// during development without ghosting until the hash TTL expires.
pub async fn remove_if_owner(
    redis: &RedisPool,
    doc_id: Uuid,
    user_id: Uuid,
    conn_id: u64,
) -> anyhow::Result<bool> {
    crate::redis::with_timeout("remove presence", async {
        let mut conn = redis.get().await.context("acquire redis conn")?;
        let key = room_key(doc_id);
        let field = field_key(user_id, conn_id);
        let removed: i64 = conn.hdel(&key, field).await.context("HDEL presence")?;
        if removed > 0 {
            return Ok(true);
        }
        let raw: Option<String> = conn
            .hget(&key, user_id.to_string())
            .await
            .context("HGET presence")?;
        let Some(raw) = raw else {
            return Ok(false);
        };
        let Some((stored_conn_id, _)) = decode_value(&raw) else {
            return Err(anyhow!("malformed presence value: {raw}"));
        };
        if stored_conn_id != conn_id {
            return Ok(false);
        }
        let removed: i64 = conn
            .hdel(&key, user_id.to_string())
            .await
            .context("HDEL presence")?;
        Ok(removed > 0)
    })
    .await
}

/// List all current viewers for a document, filtering out entries
/// older than `PRESENCE_TTL_SECS` (defensive — TTL should evict them,
/// but the read may race a missed touch).
pub async fn list(redis: &RedisPool, doc_id: Uuid) -> anyhow::Result<Vec<PresenceEntry>> {
    crate::redis::with_timeout("list presence", async {
        let mut conn = redis.get().await.context("acquire redis conn")?;
        let map: std::collections::HashMap<String, String> = conn
            .hgetall(room_key(doc_id))
            .await
            .context("HGETALL presence")?;
        let cutoff = Utc::now().timestamp() - PRESENCE_TTL_SECS;
        let mut out = Vec::with_capacity(map.len());
        for (user_field, raw) in map {
            let user_id_field = user_field
                .split_once(':')
                .map_or(user_field.as_str(), |(uid, _)| uid);
            let Ok(user_id) = Uuid::parse_str(user_id_field) else {
                continue;
            };
            let Some((conn_id, last_active_unix)) = decode_value(&raw) else {
                continue;
            };
            if last_active_unix < cutoff {
                continue;
            }
            let last_active =
                DateTime::<Utc>::from_timestamp(last_active_unix, 0).unwrap_or_default();
            out.push(PresenceEntry {
                user_id,
                conn_id,
                last_active,
            });
        }
        out.sort_by_key(|e| std::cmp::Reverse(e.last_active));
        Ok(out)
    })
    .await
}
