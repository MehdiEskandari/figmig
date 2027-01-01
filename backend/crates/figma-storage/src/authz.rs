//! Realtime authorization epochs.
//!
//! Membership and per-document permission changes are pushed over NATS for
//! immediate live-session invalidation, but a short-lived JWT minted just
//! before the mutation can race that fanout and connect afterward. A
//! monotonically increasing Redis epoch closes that replay window: the API
//! binds the current value into every realtime token and the realtime pod
//! compares it at AUTH before accepting OPEN_DOC.

use anyhow::Context;
use redis::AsyncCommands;
use uuid::Uuid;

use crate::RedisPool;

fn workspace_user_key(workspace_id: Uuid, user_id: Uuid) -> String {
    format!("realtime_authz_epoch:{workspace_id}:{user_id}")
}

/// Read the current epoch. Missing keys predate the mechanism and safely map
/// to zero, matching the serde default on rolling-deploy JWTs.
pub async fn current_realtime_authz_epoch(
    pool: &RedisPool,
    workspace_id: Uuid,
    user_id: Uuid,
) -> anyhow::Result<u64> {
    crate::redis::with_timeout("read realtime authz epoch", async {
        let mut conn = pool.get().await.context("redis pool checkout")?;
        let value: Option<u64> = conn
            .get(workspace_user_key(workspace_id, user_id))
            .await
            .context("read realtime authz epoch")?;
        Ok(value.unwrap_or(0))
    })
    .await
}

/// Invalidate every previously minted realtime token for this workspace/user.
/// The key is intentionally persistent: there is one bounded key per member
/// whose authorization has ever changed, and expiration could make an old
/// epoch value valid again under an unusually long token TTL.
pub async fn bump_realtime_authz_epoch(
    pool: &RedisPool,
    workspace_id: Uuid,
    user_id: Uuid,
) -> anyhow::Result<u64> {
    crate::redis::with_timeout("bump realtime authz epoch", async {
        let mut conn = pool.get().await.context("redis pool checkout")?;
        conn.incr(workspace_user_key(workspace_id, user_id), 1_u64)
            .await
            .context("bump realtime authz epoch")
    })
    .await
}
