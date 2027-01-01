//! Redis client helpers (deadpool-redis pool).

use std::future::Future;
use std::time::Duration;

use anyhow::{anyhow, Context};
use deadpool_redis::{Config, Runtime};

pub type RedisPool = deadpool_redis::Pool;

/// One Redis dependency failure must not pin a websocket, API request, or
/// outbox pass forever. This is deliberately shorter than the realtime room
/// lease's ten-second self-fence window.
pub const REDIS_OPERATION_TIMEOUT: Duration = Duration::from_secs(3);

#[derive(Debug, Clone)]
pub struct RedisConfig {
    pub url: String,
    pub max_size: usize,
}

impl RedisConfig {
    pub fn from_env() -> anyhow::Result<Self> {
        let url = std::env::var("REDIS_URL").context("REDIS_URL must be set")?;
        let max_size = match std::env::var("REDIS_POOL_MAX") {
            Ok(v) => v
                .parse()
                .context("REDIS_POOL_MAX must be a positive integer")?,
            Err(_) => 20,
        };
        Ok(Self { url, max_size })
    }
}

pub fn connect(cfg: &RedisConfig) -> anyhow::Result<RedisPool> {
    tracing::info!(max = cfg.max_size, "creating redis pool");
    let mut config = Config::from_url(cfg.url.clone());
    let mut pool_cfg = deadpool_redis::PoolConfig::new(cfg.max_size);
    pool_cfg.timeouts = deadpool_redis::Timeouts {
        wait: Some(REDIS_OPERATION_TIMEOUT),
        create: Some(REDIS_OPERATION_TIMEOUT),
        recycle: Some(REDIS_OPERATION_TIMEOUT),
    };
    config.pool = Some(pool_cfg);
    let pool = config
        .create_pool(Some(Runtime::Tokio1))
        .context("build redis pool")?;
    Ok(pool)
}

/// Bound both pool checkout and the Redis command(s) performed by `work`.
/// Pool timeouts alone cannot stop a command whose TCP connection remains open
/// but no longer responds, so collaboration paths use this outer deadline too.
pub async fn with_timeout<T, F>(operation: &str, work: F) -> anyhow::Result<T>
where
    F: Future<Output = anyhow::Result<T>>,
{
    tokio::time::timeout(REDIS_OPERATION_TIMEOUT, work)
        .await
        .map_err(|_| {
            anyhow!(
                "Redis {operation} timed out after {} ms",
                REDIS_OPERATION_TIMEOUT.as_millis()
            )
        })?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test(start_paused = true)]
    async fn operation_deadline_covers_an_unresponsive_command() {
        let error = with_timeout("probe", async {
            std::future::pending::<anyhow::Result<()>>().await
        })
        .await
        .expect_err("an unresponsive Redis command must time out");
        assert!(error
            .to_string()
            .contains("Redis probe timed out after 3000 ms"));
    }
}
