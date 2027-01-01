//! Send one provider-backed digest to an explicitly selected local user.

use std::str::FromStr;

use anyhow::{anyhow, Context};
use figma_realtime::digest::sweep_user_once;
use figma_storage::{pg, redis, PgConfig, RedisConfig};
use uuid::Uuid;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let user_id = std::env::args()
        .nth(1)
        .context("usage: send_digest_once <user-uuid>")
        .and_then(|raw| Uuid::from_str(&raw).context("user id must be a UUID"))?;
    let pool = pg::connect(&PgConfig::from_env()?).await?;
    let redis = redis::connect(&RedisConfig::from_env()?)?;
    let dispatched = sweep_user_once(&pool, &redis, user_id).await?;
    if dispatched != 1 {
        return Err(anyhow!(
            "targeted digest did not dispatch; confirm an unread notification exists, email.digest is enabled, and the dedupe slot is clear"
        ));
    }
    println!("targeted digest qualification pass completed");
    Ok(())
}
