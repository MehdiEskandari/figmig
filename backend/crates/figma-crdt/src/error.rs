//! Error type returned by every `DocStore` method.

use thiserror::Error;

#[derive(Debug, Error)]
pub enum DocStoreError {
    #[error("document not found")]
    NotFound,
    #[error("document not in expected workspace")]
    WrongWorkspace,
    #[error("snapshot lock held by another node")]
    LockHeld,
    #[error("yrs encode/decode: {0}")]
    Yrs(String),
    #[error("client idempotency key was reused with a different page or update payload")]
    IdempotencyConflict,
    #[error("postgres: {0}")]
    Postgres(#[from] sqlx::Error),
    #[error("redis: {0}")]
    Redis(String),
    #[error("s3: {0}")]
    S3(String),
    #[error("zstd: {0}")]
    Zstd(#[from] std::io::Error),
    #[error("other: {0}")]
    Other(#[from] anyhow::Error),
}
