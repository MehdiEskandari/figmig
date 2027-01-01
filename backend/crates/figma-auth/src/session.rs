//! Redis-backed refresh-session store.
//!
//! The wire-format refresh token is 32 random bytes encoded as URL-safe
//! base64. Only its SHA-256 hash is stored, keyed `sess:{hex_hash}`. TTL
//! matches the configured refresh-token lifetime. Rotation always issues a
//! fresh token; presenting the old token after rotation yields `None`.

use anyhow::{anyhow, Context};
use base64::Engine;
use chrono::{DateTime, Duration, Utc};
use deadpool_redis::Pool as RedisPool;
use figma_domain::identity::Session;
use rand::rngs::OsRng;
use rand::RngCore;
use redis::AsyncCommands;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use uuid::Uuid;

const REFRESH_TOKEN_BYTES: usize = 32;
const SESSION_KEY_PREFIX: &str = "sess:";
/// Per-user index of refresh-token hashes for that user's active
/// sessions. Lets `/v1/auth/sessions` enumerate without scanning
/// the whole `sess:` keyspace.
const USER_INDEX_KEY_PREFIX: &str = "user_sess_idx:";

#[derive(Debug, Serialize, Deserialize)]
struct StoredSession {
    id: Uuid,
    user_id: Uuid,
    created_at: DateTime<Utc>,
    expires_at: DateTime<Utc>,
    user_agent: Option<String>,
    last_seen_ip: Option<String>,
}

#[derive(Debug, Clone)]
pub struct NewSession {
    pub session: Session,
    pub refresh_token: String,
}

#[derive(Clone)]
pub struct RedisSessionStore {
    pool: RedisPool,
    ttl: Duration,
}

impl RedisSessionStore {
    pub fn new(pool: RedisPool, ttl_secs: i64) -> Self {
        Self {
            pool,
            ttl: Duration::seconds(ttl_secs.max(1)),
        }
    }

    pub fn ttl_secs(&self) -> i64 {
        self.ttl.num_seconds()
    }

    pub async fn create(
        &self,
        user_id: Uuid,
        user_agent: Option<String>,
        last_seen_ip: Option<String>,
    ) -> anyhow::Result<NewSession> {
        let refresh_token = generate_refresh_token();
        let hash = sha256_hex(&refresh_token);
        let now = Utc::now();
        let expires_at = now + self.ttl;
        let stored = StoredSession {
            id: Uuid::new_v4(),
            user_id,
            created_at: now,
            expires_at,
            user_agent: user_agent.clone(),
            last_seen_ip: last_seen_ip.clone(),
        };
        let serialized = serde_json::to_string(&stored).context("serialize session")?;
        let key = session_key(&hash);
        let index_key = user_index_key(user_id);

        let mut conn = self.pool.get().await.context("acquire redis conn")?;
        let ttl_secs = self
            .ttl
            .num_seconds()
            .try_into()
            .map_err(|_| anyhow!("ttl exceeds u64 range"))?;
        let _: () = conn
            .set_ex(&key, serialized, ttl_secs)
            .await
            .context("store session in redis")?;
        // M13.22: also push the hash onto the per-user index so we
        // can enumerate without SCAN-ing the whole keyspace. The
        // index itself doesn't expire — the session_key TTL is the
        // source of truth; stale index entries get cleaned on
        // listing.
        let _: () = conn
            .sadd(&index_key, &hash)
            .await
            .context("user session index sadd")?;

        Ok(NewSession {
            session: Session {
                id: stored.id,
                user_id: stored.user_id,
                created_at: stored.created_at,
                expires_at: stored.expires_at,
                user_agent: stored.user_agent,
                last_seen_ip: stored.last_seen_ip,
            },
            refresh_token,
        })
    }

    pub async fn lookup(&self, refresh_token: &str) -> anyhow::Result<Option<Session>> {
        let key = session_key(&sha256_hex(refresh_token));
        let mut conn = self.pool.get().await.context("acquire redis conn")?;
        let raw: Option<String> = conn.get(&key).await.context("redis GET")?;
        let Some(raw) = raw else { return Ok(None) };
        let stored: StoredSession = serde_json::from_str(&raw).context("deserialize session")?;
        if stored.expires_at < Utc::now() {
            let _: i64 = conn.del(&key).await.context("redis DEL expired")?;
            return Ok(None);
        }
        Ok(Some(Session {
            id: stored.id,
            user_id: stored.user_id,
            created_at: stored.created_at,
            expires_at: stored.expires_at,
            user_agent: stored.user_agent,
            last_seen_ip: stored.last_seen_ip,
        }))
    }

    /// Atomically deletes the old refresh token and issues a new one with the
    /// same user / metadata. Returns `None` if the old token is unknown or
    /// expired (callers should treat that as authentication failure).
    pub async fn rotate(&self, old_refresh_token: &str) -> anyhow::Result<Option<NewSession>> {
        let Some(old) = self.lookup(old_refresh_token).await? else {
            return Ok(None);
        };
        let old_hash = sha256_hex(old_refresh_token);
        let key = session_key(&old_hash);
        let mut conn = self.pool.get().await.context("acquire redis conn")?;
        let deleted: i64 = conn.del(&key).await.context("redis DEL old session")?;
        if deleted == 0 {
            // The old session disappeared between lookup and delete (concurrent
            // rotation or revoke). Treat as no-op.
            return Ok(None);
        }
        // M13.22: also clean the per-user index entry so the rotated
        // session doesn't ghost the list view.
        let _: i64 = conn
            .srem(user_index_key(old.user_id), &old_hash)
            .await
            .unwrap_or(0);
        drop(conn);
        let new = self
            .create(old.user_id, old.user_agent, old.last_seen_ip)
            .await?;
        Ok(Some(new))
    }

    pub async fn revoke(&self, refresh_token: &str) -> anyhow::Result<bool> {
        let hash = sha256_hex(refresh_token);
        let key = session_key(&hash);
        let mut conn = self.pool.get().await.context("acquire redis conn")?;
        // Best-effort: capture the user_id before deleting so we can
        // also clean the index. If the session is already gone, skip.
        let raw: Option<String> = conn.get(&key).await.unwrap_or(None);
        let deleted: i64 = conn.del(&key).await.context("redis DEL session")?;
        if let Some(raw) = raw {
            if let Ok(stored) = serde_json::from_str::<StoredSession>(&raw) {
                let _: i64 = conn
                    .srem(user_index_key(stored.user_id), hash)
                    .await
                    .unwrap_or(0);
            }
        }
        Ok(deleted > 0)
    }

    /// List active sessions for a user. M13.22 — drives the
    /// profile-modal Security tab. Self-heals: hashes whose
    /// session_key has expired or been deleted are SREM'd from the
    /// index as we go so the set doesn't grow forever.
    pub async fn list_for_user(&self, user_id: Uuid) -> anyhow::Result<Vec<Session>> {
        let mut conn = self.pool.get().await.context("acquire redis conn")?;
        let hashes: Vec<String> = conn
            .smembers(user_index_key(user_id))
            .await
            .context("user session index smembers")?;
        let mut out = Vec::with_capacity(hashes.len());
        let now = Utc::now();
        for hash in hashes {
            let key = session_key(&hash);
            let raw: Option<String> = conn.get(&key).await.unwrap_or(None);
            let Some(raw) = raw else {
                // session expired / deleted; clean the index entry.
                let _: i64 = conn.srem(user_index_key(user_id), &hash).await.unwrap_or(0);
                continue;
            };
            let stored: StoredSession = match serde_json::from_str(&raw) {
                Ok(s) => s,
                Err(_) => continue,
            };
            if stored.expires_at < now {
                let _: i64 = conn.del(&key).await.unwrap_or(0);
                let _: i64 = conn.srem(user_index_key(user_id), &hash).await.unwrap_or(0);
                continue;
            }
            out.push(Session {
                id: stored.id,
                user_id: stored.user_id,
                created_at: stored.created_at,
                expires_at: stored.expires_at,
                user_agent: stored.user_agent,
                last_seen_ip: stored.last_seen_ip,
            });
        }
        // newest first so the current session usually appears at the top
        out.sort_by(|a, b| b.created_at.cmp(&a.created_at));
        Ok(out)
    }

    /// Revoke a session by its UUID id (vs. the refresh_token
    /// secret). Walks the user's index to find the matching hash.
    /// Returns true when a session was actually deleted.
    pub async fn revoke_by_id(&self, user_id: Uuid, session_id: Uuid) -> anyhow::Result<bool> {
        let mut conn = self.pool.get().await.context("acquire redis conn")?;
        let hashes: Vec<String> = conn
            .smembers(user_index_key(user_id))
            .await
            .context("user session index smembers")?;
        for hash in hashes {
            let key = session_key(&hash);
            let raw: Option<String> = conn.get(&key).await.unwrap_or(None);
            let Some(raw) = raw else {
                let _: i64 = conn.srem(user_index_key(user_id), &hash).await.unwrap_or(0);
                continue;
            };
            let stored: StoredSession = match serde_json::from_str(&raw) {
                Ok(s) => s,
                Err(_) => continue,
            };
            if stored.id == session_id {
                let _: i64 = conn.del(&key).await.unwrap_or(0);
                let _: i64 = conn.srem(user_index_key(user_id), &hash).await.unwrap_or(0);
                return Ok(true);
            }
        }
        Ok(false)
    }
}

fn generate_refresh_token() -> String {
    let mut bytes = [0u8; REFRESH_TOKEN_BYTES];
    OsRng.fill_bytes(&mut bytes);
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes)
}

fn sha256_hex(input: &str) -> String {
    use std::fmt::Write;
    let digest = Sha256::digest(input.as_bytes());
    let mut hex = String::with_capacity(digest.len() * 2);
    for byte in digest {
        let _ = write!(hex, "{byte:02x}");
    }
    hex
}

fn session_key(hash_hex: &str) -> String {
    format!("{SESSION_KEY_PREFIX}{hash_hex}")
}

fn user_index_key(user_id: Uuid) -> String {
    format!("{USER_INDEX_KEY_PREFIX}{user_id}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generate_refresh_token_is_url_safe_and_unique() {
        let a = generate_refresh_token();
        let b = generate_refresh_token();
        assert_ne!(a, b);
        assert!(a
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_'));
    }

    #[test]
    fn sha256_hex_matches_known_vector() {
        // sha256("") = e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
        let zero = sha256_hex("");
        assert_eq!(
            zero,
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        );
    }
}
