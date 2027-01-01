//! Identity types: User, Session, AuthError.

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use thiserror::Error;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct User {
    pub id: Uuid,
    pub email: String,
    pub display_name: String,
    pub avatar_url: Option<String>,
    pub created_at: DateTime<Utc>,
}

/// A refresh session. The `refresh_token` itself is never persisted in plain
/// form — only its SHA-256 hash is stored in Redis.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Session {
    pub id: Uuid,
    pub user_id: Uuid,
    pub created_at: DateTime<Utc>,
    pub expires_at: DateTime<Utc>,
    pub user_agent: Option<String>,
    pub last_seen_ip: Option<String>,
}

#[derive(Debug, Error)]
pub enum AuthError {
    #[error("invalid credentials")]
    InvalidCredentials,
    #[error("invalid refresh token")]
    InvalidRefreshToken,
    #[error("expired token")]
    ExpiredToken,
    #[error("missing or malformed authorization")]
    MissingAuth,
    #[error("user not found")]
    UserNotFound,
    #[error("rate limited")]
    RateLimited,
    #[error("internal: {0}")]
    Internal(String),
}
