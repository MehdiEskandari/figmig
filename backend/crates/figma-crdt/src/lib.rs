//! Yrs document wrapper + persistence trait.
//!
//! - `DocStore` abstracts where document bytes live; the realtime pod
//!   appends updates, takes snapshots, and rebuilds Yrs docs through this
//!   interface.
//! - `S3PgDocStore` is the production impl: Postgres as the durability
//!   buffer, S3 (or R2 / MinIO) for rollups + snapshots, Redis for the
//!   compaction lock. See ARCHITECTURE §3.

#![cfg_attr(not(test), deny(clippy::unwrap_used))]

pub mod error;
pub mod keys;
pub mod policy;
pub mod s3pg;
pub mod store;

pub use error::DocStoreError;
pub use keys::{rollup_key, snapshot_key};
pub use policy::SnapshotPolicy;
pub use s3pg::S3PgDocStore;
pub use store::{
    AppendUpdateResult, DocStore, LoadedSubdoc, MaterializedSnapshotObject, SnapshotResult,
};
