//! Short-lived, single-use security tickets shared by API and realtime.
//!
//! Browser WebSocket handshakes cannot attach an `Authorization` header.  A
//! normal API access JWT must therefore never be copied into the URL.  The API
//! stores a random, audience-specific ticket here and realtime consumes it
//! atomically with Redis `GETDEL`.

use anyhow::Context;
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::RedisPool;

const USER_EVENTS_KEY_PREFIX: &str = "security:user-events-ticket:";

fn sha256_hex(input: &str) -> String {
    use std::fmt::Write;

    let digest = Sha256::digest(input.as_bytes());
    let mut hex = String::with_capacity(digest.len() * 2);
    for byte in digest {
        let _ = write!(hex, "{byte:02x}");
    }
    hex
}

/// Redis key for an opaque user-events ticket.  Only the digest is persisted,
/// so a Redis/log snapshot cannot be replayed as a browser credential.
pub fn user_events_ticket_key(ticket: &str) -> String {
    format!("{USER_EVENTS_KEY_PREFIX}{}", sha256_hex(ticket))
}

/// Persist a user-events ticket with a strict TTL.  `SET NX` prevents an
/// astronomically unlikely random collision from replacing a live ticket.
pub async fn store_user_events_ticket(
    pool: &RedisPool,
    ticket: &str,
    user_id: Uuid,
    ttl_secs: u64,
) -> anyhow::Result<bool> {
    crate::redis::with_timeout("store user-events ticket", async {
        let mut conn = pool.get().await.context("redis pool checkout")?;
        let result: Option<String> = redis::cmd("SET")
            .arg(user_events_ticket_key(ticket))
            .arg(user_id.to_string())
            .arg("NX")
            .arg("EX")
            .arg(ttl_secs)
            .query_async(&mut conn)
            .await
            .context("store user-events ticket")?;
        Ok(result.as_deref() == Some("OK"))
    })
    .await
}

/// Atomically consume a ticket.  A second handshake with the same URL always
/// receives `None`, even if it races the first connection.
pub async fn consume_user_events_ticket(
    pool: &RedisPool,
    ticket: &str,
) -> anyhow::Result<Option<Uuid>> {
    crate::redis::with_timeout("consume user-events ticket", async {
        let mut conn = pool.get().await.context("redis pool checkout")?;
        let raw: Option<String> = redis::cmd("GETDEL")
            .arg(user_events_ticket_key(ticket))
            .query_async(&mut conn)
            .await
            .context("consume user-events ticket")?;
        raw.map(|value| Uuid::parse_str(&value).context("invalid user-events ticket subject"))
            .transpose()
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn redis_key_never_contains_the_bearer_ticket() {
        let ticket = "fmue_secret-value-that-must-not-leak";
        let key = user_events_ticket_key(ticket);
        assert!(key.starts_with(USER_EVENTS_KEY_PREFIX));
        assert!(!key.contains(ticket));
        assert!(!key.contains("secret-value"));
    }
}
