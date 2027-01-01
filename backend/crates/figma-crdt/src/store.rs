//! `DocStore` trait + value types.
//!
//! All Yrs persistence flows through this trait so the realtime pod is
//! agnostic to the underlying storage (PG + S3 in production, in-memory
//! mock in tests).
//!
//! Concurrency model:
//! - `append_update` is the hot path — invoked once per persistence batch
//!   (1 s / 256 ops). It must be atomic with respect to `latest_update_seq`:
//!   inside a single transaction we bump the document counter and INSERT
//!   the payload, returning the assigned `batch_seq`. The realtime pod
//!   only ACKs the client after this returns Ok.
//! - `load_subdoc` is cold-open. It assembles an empty `yrs::Doc` by
//!   applying the latest snapshot, then every rollup with seq > snapshot,
//!   then every PG row not yet rolled up — in seq order.
//! - `snapshot` and `rollup` are coordinated via Redis lock so two pods
//!   can't double-write a snapshot for the same `(document, page)`.

use async_trait::async_trait;
use uuid::Uuid;

use crate::error::DocStoreError;

/// Result of `append_update`: the seq assigned to this batch and whether this
/// call inserted it or replayed an identical idempotency key.
#[derive(Debug, Clone, Copy)]
pub struct AppendUpdateResult {
    pub batch_seq: i64,
    pub inserted: bool,
}

/// A subdoc rebuilt from durable storage. The `latest_seq_applied` field
/// is the highest `batch_seq` baked into this doc — the realtime pod uses
/// it to resume the append stream without gaps.
#[derive(Debug)]
pub struct LoadedSubdoc {
    pub doc: yrs::Doc,
    pub latest_seq_applied: i64,
    pub bytes_loaded: usize,
}

#[derive(Debug, Clone, Copy)]
pub struct SnapshotResult {
    pub snapshot_seq: i64,
    pub bytes_written: usize,
}

/// Immutable object materialized for a history checkpoint before its
/// metadata row is committed by the API. Keeping the encoding/compression
/// contract in `figma-crdt` prevents history writers from drifting from the
/// realtime snapshot format.
#[derive(Debug, Clone)]
pub struct MaterializedSnapshotObject {
    pub s3_key: String,
    pub bytes_written: usize,
}

#[derive(Debug, Clone, Copy)]
pub struct RollupResult {
    pub rollup_seq: i64,
    pub updates_rolled: usize,
    pub bytes_written: usize,
}

/// Persistence boundary for a Figma-like document.
///
/// Implementations are expected to be `Clone + Send + Sync + 'static` so the
/// realtime pod can stamp one out per room without contention.
#[async_trait]
pub trait DocStore: Send + Sync + 'static {
    /// Append a Yrs binary update to the durability buffer. The returned
    /// `batch_seq` is the document-wide monotonic counter and is what the
    /// realtime pod sends back to the client in an `ACK_SEQ` frame.
    ///
    /// Idempotency: when `client_seq > 0`, the store first looks up
    /// `(document_id, client_id, client_seq)`. If a row already exists
    /// (i.e. the client reconnected and retransmitted), the existing
    /// `batch_seq` is returned and no new row is written. A `client_seq`
    /// of `0` is a sentinel meaning "no idempotency requested" — used by
    /// the CLI seeder and server-emitted system ops.
    async fn append_update(
        &self,
        workspace_id: Uuid,
        document_id: Uuid,
        page_id: &str,
        client_id: i64,
        client_seq: i64,
        update: &[u8],
    ) -> Result<AppendUpdateResult, DocStoreError>;

    /// Cold-open a page subdoc: snapshot ▸ rollups ▸ buffered PG updates.
    ///
    /// Target p99 < 200 ms for ≤10 MB snapshot + ≤200 unrolled-up updates.
    async fn load_subdoc(
        &self,
        workspace_id: Uuid,
        document_id: Uuid,
        page_id: &str,
    ) -> Result<LoadedSubdoc, DocStoreError>;

    /// Take a snapshot of an in-memory subdoc and persist it.
    ///
    /// `up_to_seq` is the highest `batch_seq` baked into the supplied
    /// `yrs::Doc`. The store advances `documents.latest_snapshot_seq`
    /// only if a Redis lock can be acquired (so concurrent migrating
    /// pods don't double-write).
    async fn snapshot(
        &self,
        workspace_id: Uuid,
        document_id: Uuid,
        page_id: &str,
        doc: &yrs::Doc,
        up_to_seq: i64,
    ) -> Result<SnapshotResult, DocStoreError>;

    /// Roll up all PG rows for `(document, page)` into a single zstd-compressed
    /// S3 object, then delete the rolled rows. Returns `Ok(None)` when there
    /// is nothing to roll up.
    async fn rollup(
        &self,
        workspace_id: Uuid,
        document_id: Uuid,
        page_id: &str,
    ) -> Result<Option<RollupResult>, DocStoreError>;
}
