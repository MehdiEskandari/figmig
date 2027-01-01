//! Pure domain types shared across services. Grows per milestone.

#![cfg_attr(not(test), deny(clippy::unwrap_used))]

pub mod documents;
pub mod identity;
pub mod jobs;
pub mod manifest;
pub mod plans;
pub mod tenancy;

use thiserror::Error;

#[derive(Debug, Error)]
pub enum DomainError {
    #[error("not found")]
    NotFound,
    #[error("forbidden")]
    Forbidden,
    #[error("conflict: {0}")]
    Conflict(String),
    #[error("invalid input: {0}")]
    Invalid(String),
    #[error("internal: {0}")]
    Internal(String),
}

pub type DomainResult<T> = Result<T, DomainError>;
