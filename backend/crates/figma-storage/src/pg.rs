//! Postgres connection pool helpers.

use std::time::Duration;

use anyhow::Context;
use sqlx::postgres::PgPoolOptions;

pub type PgPool = sqlx::PgPool;

#[derive(Debug, Clone)]
pub struct PgConfig {
    pub url: String,
    pub max_connections: u32,
    pub min_connections: u32,
    pub connect_timeout: Duration,
}

impl PgConfig {
    pub fn from_env() -> anyhow::Result<Self> {
        let url = std::env::var("DATABASE_URL").context("DATABASE_URL must be set")?;
        let max_connections = parse_env_u32("DATABASE_POOL_MAX", 20)?;
        let min_connections = parse_env_u32("DATABASE_POOL_MIN", 2)?;
        let connect_timeout_ms = parse_env_u64("DATABASE_CONNECT_TIMEOUT_MS", 5_000)?;
        Ok(Self {
            url,
            max_connections,
            min_connections,
            connect_timeout: Duration::from_millis(connect_timeout_ms),
        })
    }
}

pub async fn connect(cfg: &PgConfig) -> anyhow::Result<PgPool> {
    tracing::info!(
        max = cfg.max_connections,
        min = cfg.min_connections,
        "connecting to postgres"
    );
    let pool = PgPoolOptions::new()
        .max_connections(cfg.max_connections)
        .min_connections(cfg.min_connections)
        .acquire_timeout(cfg.connect_timeout)
        .connect(&cfg.url)
        .await
        .context("connect postgres")?;
    Ok(pool)
}

fn parse_env_u32(key: &str, default: u32) -> anyhow::Result<u32> {
    match std::env::var(key) {
        Ok(v) => v.parse().with_context(|| format!("{key} must be u32")),
        Err(_) => Ok(default),
    }
}

fn parse_env_u64(key: &str, default: u64) -> anyhow::Result<u64> {
    match std::env::var(key) {
        Ok(v) => v.parse().with_context(|| format!("{key} must be u64")),
        Err(_) => Ok(default),
    }
}
