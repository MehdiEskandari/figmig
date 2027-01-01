//! Storage adapters: PostgreSQL, Redis, S3/R2, NATS JetStream.
//!
//! Each submodule exposes a `connect()` constructor that builds a connection
//! pool from configuration. Higher-level repositories live in feature crates.

pub mod authz;
pub mod collaboration_events;
pub mod email_delivery;
pub mod jobs;
pub mod nats;
pub mod pg;
pub mod presence;
pub mod ratelimit;
pub mod redis;
pub mod routing;
pub mod s3;
pub mod security_tickets;

pub use pg::{PgConfig, PgPool};
pub use redis::{RedisConfig, RedisPool};
pub use s3::{S3Client, S3Config};
