//! Redis-backed per-user / per-key token bucket rate limiter.
//!
//! Used by figma-realtime to enforce cross-pod limits that an
//! in-process governor can't see (e.g. one user with five tabs each
//! at 50% of the per-connection cap still trips the per-user cap).
//!
//! ## Atomicity
//!
//! Refill + consume + TTL renewal run inside a single Lua script
//! (`LIMITER_SCRIPT`). One round-trip, no read-modify-write race
//! between two API pods talking to the same Redis.
//!
//! ## Fail-open
//!
//! Network or Redis errors propagate up as `anyhow::Error`. Callers
//! that prefer "allow on outage" wrap the call and treat `Err` as
//! `Allowed` (the realtime pod does this) so a temporary Redis hiccup
//! never blocks a user from collaborating.
//!
//! ## State
//!
//! Each bucket is a Redis HASH at `{key}`:
//! - `tokens`: current balance (decimal string, fractional refills OK)
//! - `last_ms`: unix-ms timestamp of the last `try_take_token` call
//!
//! The HASH is EXPIREd on every call (`ttl_secs`) so idle buckets
//! vanish automatically. The recommendation is `ttl_secs ≈ 2× refill
//! window` (`2 * capacity / refill_per_sec`) so a brief client gap
//! doesn't wipe a still-relevant bucket.

use std::time::{SystemTime, UNIX_EPOCH};

use anyhow::{Context, Result};
use redis::Script;

use crate::RedisPool;

/// Atomic token-bucket Lua. Refills tokens proportional to elapsed
/// time since the last call, caps at `capacity`, charges `cost`
/// tokens if available, and EXPIREs the key.
///
/// Inputs (via KEYS / ARGV):
/// - `KEYS[1]` — bucket key (e.g. `rl:sync:u:{user_id}`)
/// - `ARGV[1]` — capacity (max tokens; int)
/// - `ARGV[2]` — refill_per_sec (tokens added per second; int)
/// - `ARGV[3]` — now_ms (caller-supplied unix-ms; bigint)
/// - `ARGV[4]` — cost (tokens to consume this call; int, usually 1)
/// - `ARGV[5]` — ttl_secs (EXPIRE seconds; int)
///
/// Returns `{allowed (0|1), retry_after_ms}`. `retry_after_ms` is 0
/// when allowed; otherwise it's the ceiling of how many ms must
/// elapse before there's enough refill to cover `cost`.
const LIMITER_SCRIPT: &str = r#"
local key = KEYS[1]
local capacity = tonumber(ARGV[1])
local refill_per_sec = tonumber(ARGV[2])
local now_ms = tonumber(ARGV[3])
local cost = tonumber(ARGV[4])
local ttl_secs = tonumber(ARGV[5])

local state = redis.call("HMGET", key, "tokens", "last_ms")
local tokens = tonumber(state[1])
local last_ms = tonumber(state[2])

if tokens == nil or last_ms == nil then
    tokens = capacity
    last_ms = now_ms
end

if now_ms > last_ms then
    local elapsed = now_ms - last_ms
    local added = (elapsed * refill_per_sec) / 1000.0
    tokens = math.min(capacity, tokens + added)
end

local allowed
local retry_after_ms
if tokens >= cost then
    tokens = tokens - cost
    allowed = 1
    retry_after_ms = 0
else
    allowed = 0
    retry_after_ms = math.ceil(((cost - tokens) * 1000.0) / refill_per_sec)
end

redis.call("HMSET", key, "tokens", tostring(tokens), "last_ms", now_ms)
redis.call("EXPIRE", key, ttl_secs)

return {allowed, retry_after_ms}
"#;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RateLimitOutcome {
    Allowed,
    Denied {
        /// Caller-friendly "wait at least this long, then retry".
        /// Computed inside Lua from the deficit + refill rate.
        retry_after_ms: u64,
    },
}

/// Attempt to consume `cost` tokens from the bucket at `key`. The
/// script atomically refills based on elapsed time, charges if
/// possible, and refreshes the EXPIRE.
///
/// Returns `Allowed` when the charge succeeded, `Denied` when not.
/// Returns `Err` only on actual Redis errors — callers that want
/// fail-open semantics (e.g. realtime sync) should treat `Err` as
/// `Allowed` and log a warning rather than fail the user request.
pub async fn try_take_token(
    redis: &RedisPool,
    key: &str,
    capacity: u32,
    refill_per_sec: u32,
    cost: u32,
    ttl_secs: i64,
) -> Result<RateLimitOutcome> {
    debug_assert!(refill_per_sec > 0, "refill_per_sec must be > 0");
    debug_assert!(capacity > 0, "capacity must be > 0");

    let now_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX));

    crate::redis::with_timeout("take rate-limit token", async {
        let mut conn = redis.get().await.context("redis conn")?;
        let script = Script::new(LIMITER_SCRIPT);
        let result: Vec<i64> = script
            .key(key)
            .arg(capacity)
            .arg(refill_per_sec)
            .arg(now_ms)
            .arg(cost)
            .arg(ttl_secs)
            .invoke_async(&mut conn)
            .await
            .context("invoke ratelimit script")?;

        let allowed = result.first().copied().unwrap_or(0);
        let retry_after_ms = result.get(1).copied().unwrap_or(0);
        Ok(if allowed == 1 {
            RateLimitOutcome::Allowed
        } else {
            RateLimitOutcome::Denied {
                retry_after_ms: u64::try_from(retry_after_ms).unwrap_or(0),
            }
        })
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{redis as fr, RedisConfig};
    use uuid::Uuid;

    fn pool() -> RedisPool {
        let cfg = RedisConfig {
            url: std::env::var("REDIS_URL").expect("REDIS_URL"),
            max_size: 4,
        };
        fr::connect(&cfg).expect("redis pool")
    }

    fn fresh_key() -> String {
        format!("ratelimit-test:{}", Uuid::new_v4())
    }

    #[tokio::test]
    async fn first_request_against_empty_bucket_allowed() {
        let redis = pool();
        let key = fresh_key();
        let outcome = try_take_token(&redis, &key, 10, 10, 1, 60).await.unwrap();
        assert!(matches!(outcome, RateLimitOutcome::Allowed));
    }

    #[tokio::test]
    async fn allows_capacity_then_denies() {
        let redis = pool();
        let key = fresh_key();
        // Capacity = 5, refill = 1/s, cost = 1. Should allow exactly
        // 5 calls in quick succession, then deny.
        for i in 0..5 {
            let o = try_take_token(&redis, &key, 5, 1, 1, 60).await.unwrap();
            assert!(matches!(o, RateLimitOutcome::Allowed), "iteration {i}");
        }
        let o = try_take_token(&redis, &key, 5, 1, 1, 60).await.unwrap();
        match o {
            RateLimitOutcome::Denied { retry_after_ms } => {
                // Need 1 token at 1/s refill ⇒ ~1000 ms.
                assert!(
                    retry_after_ms <= 1000,
                    "retry_after_ms suspiciously large: {retry_after_ms}"
                );
                assert!(retry_after_ms > 0);
            }
            other @ RateLimitOutcome::Allowed => panic!("expected Denied, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn refills_over_time() {
        let redis = pool();
        let key = fresh_key();
        // Capacity 2, refill 20/s. Drain it.
        for _ in 0..2 {
            assert!(matches!(
                try_take_token(&redis, &key, 2, 20, 1, 60).await.unwrap(),
                RateLimitOutcome::Allowed
            ));
        }
        let denied = try_take_token(&redis, &key, 2, 20, 1, 60).await.unwrap();
        assert!(matches!(denied, RateLimitOutcome::Denied { .. }));

        // After 150 ms at 20 tokens/sec we have ~3 tokens of refill
        // available, capped to 2. Should allow again.
        tokio::time::sleep(std::time::Duration::from_millis(150)).await;
        let allowed = try_take_token(&redis, &key, 2, 20, 1, 60).await.unwrap();
        assert!(matches!(allowed, RateLimitOutcome::Allowed));
    }

    #[tokio::test]
    async fn cost_greater_than_capacity_always_denies() {
        let redis = pool();
        let key = fresh_key();
        // Capacity = 5, cost = 10. Refill any rate — can never accumulate
        // 10 tokens at once, so first call must deny.
        let outcome = try_take_token(&redis, &key, 5, 100, 10, 60).await.unwrap();
        assert!(matches!(outcome, RateLimitOutcome::Denied { .. }));
    }

    #[tokio::test]
    async fn key_has_expected_ttl_set() {
        let redis = pool();
        let key = fresh_key();
        let _ = try_take_token(&redis, &key, 5, 5, 1, 7).await.unwrap();
        // Read TTL directly to verify the EXPIRE was applied.
        let mut conn = redis.get().await.unwrap();
        let ttl: i64 = redis::cmd("TTL")
            .arg(&key)
            .query_async(&mut conn)
            .await
            .unwrap();
        // TTL is in seconds; should be ~7 (could be 6 if a tick passed).
        assert!((6..=7).contains(&ttl), "expected TTL ~7, got {ttl}");
    }
}
