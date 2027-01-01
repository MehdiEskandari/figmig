//! `S3PgDocStore` — production DocStore impl.
//!
//! - PostgreSQL `document_updates` is the durability buffer. Rows live
//!   until a rollup merges them into S3.
//! - S3 (or R2 / MinIO) holds rollup objects + per-page snapshots.
//! - Redis holds the compaction lock so two pods cannot double-write a
//!   snapshot for the same `(document_id, page_id)`.
//!
//! See ARCHITECTURE §3 for the full sequence.

use std::time::Duration;

use async_trait::async_trait;
use deadpool_redis::Pool as RedisPool;
use figma_storage::{PgPool, S3Client};
use redis::AsyncCommands;
use uuid::Uuid;
use yrs::updates::decoder::Decode;
use yrs::{Doc, ReadTxn, StateVector, Transact, Update};

use crate::error::DocStoreError;
use crate::keys::{parse_seq_from_key, rollup_key, rollup_prefix, snapshot_key, snapshot_prefix};
use crate::store::{
    AppendUpdateResult, DocStore, LoadedSubdoc, MaterializedSnapshotObject, RollupResult,
    SnapshotResult,
};

const ZSTD_LEVEL: i32 = 3;
const DEFAULT_LOCK_TTL_SECS: u64 = 120;

#[derive(Clone)]
pub struct S3PgDocStore {
    pg: PgPool,
    s3: S3Client,
    redis: RedisPool,
    bucket: String,
}

impl S3PgDocStore {
    pub fn new(pg: PgPool, s3: S3Client, redis: RedisPool, bucket: String) -> Self {
        Self {
            pg,
            s3,
            redis,
            bucket,
        }
    }

    fn snapshot_lock_key(document_id: Uuid, page_id: &str) -> String {
        format!("snapshot:{document_id}:{page_id}")
    }

    /// Live PostgreSQL probe for service-readiness checks. Keeping the pool
    /// private prevents callers from bypassing the store contract while still
    /// letting the realtime pod report whether durable update writes can work.
    pub async fn probe_postgres(&self) -> anyhow::Result<()> {
        sqlx::query("SELECT 1").execute(&self.pg).await?;
        Ok(())
    }

    /// Return the monotonic collaboration-baseline cursor used during
    /// `OPEN_DOC` admission. Reading it from the realtime pod after the
    /// connection has subscribed to document events closes the small gap
    /// between an API session mint and the WebSocket handshake: a replacement
    /// committed before this read is visible in the cursor, while one committed
    /// after it is delivered through the already-installed event subscription.
    pub async fn collaboration_revision(&self, document_id: Uuid) -> Result<i64, DocStoreError> {
        sqlx::query_scalar::<_, i64>("SELECT collaboration_revision FROM documents WHERE id = $1")
            .bind(document_id)
            .fetch_optional(&self.pg)
            .await?
            .ok_or(DocStoreError::NotFound)
    }

    /// Live object-storage probe for service-readiness checks. A realtime pod
    /// cannot cold-load snapshots or compact rooms while this bucket is
    /// unavailable, so it must leave the ready set even if existing rooms are
    /// still serving memory-resident state.
    pub async fn probe_object_storage(&self) -> anyhow::Result<()> {
        self.s3
            .head_bucket()
            .bucket(&self.bucket)
            .send()
            .await
            .map_err(|error| anyhow::anyhow!("head_bucket {}: {error}", self.bucket))?;
        Ok(())
    }

    /// Rebuild a page subdocument using only durable state at or below
    /// `max_seq`. Export/history callers use this to pin bytes to one document
    /// revision instead of racing the live head while a job is retried.
    pub async fn load_subdoc_at(
        &self,
        workspace_id: Uuid,
        document_id: Uuid,
        page_id: &str,
        max_seq: i64,
    ) -> Result<LoadedSubdoc, DocStoreError> {
        if max_seq < 0 {
            return Err(DocStoreError::Other(anyhow::anyhow!(
                "max_seq must be non-negative, got {max_seq}"
            )));
        }
        self.load_subdoc_bounded(workspace_id, document_id, page_id, max_seq)
            .await
    }

    /// Reconstruct a page at `source_max_seq` and write the exact immutable
    /// snapshot object that a history checkpoint at `target_snapshot_seq`
    /// will reference. Database metadata is deliberately left to the caller:
    /// the API holds the document revision fence while it atomically inserts
    /// every page row plus its version event.
    pub async fn materialize_snapshot_object_at(
        &self,
        workspace_id: Uuid,
        document_id: Uuid,
        page_id: &str,
        source_max_seq: i64,
        target_snapshot_seq: i64,
    ) -> Result<MaterializedSnapshotObject, DocStoreError> {
        if target_snapshot_seq < 0 {
            return Err(DocStoreError::Other(anyhow::anyhow!(
                "target_snapshot_seq must be non-negative, got {target_snapshot_seq}"
            )));
        }
        let loaded = self
            .load_subdoc_at(workspace_id, document_id, page_id, source_max_seq)
            .await?;
        let encoded = {
            let txn = loaded.doc.transact();
            txn.encode_state_as_update_v2(&StateVector::default())
        };
        let compressed = zstd::encode_all(encoded.as_slice(), ZSTD_LEVEL)?;
        let bytes_written = compressed.len();
        let s3_key = snapshot_key(workspace_id, document_id, page_id, target_snapshot_seq);
        figma_storage::s3::put_object(&self.s3, &self.bucket, &s3_key, compressed)
            .await
            .map_err(|error| DocStoreError::S3(error.to_string()))?;
        Ok(MaterializedSnapshotObject {
            s3_key,
            bytes_written,
        })
    }

    async fn load_subdoc_bounded(
        &self,
        workspace_id: Uuid,
        document_id: Uuid,
        page_id: &str,
        max_seq: i64,
    ) -> Result<LoadedSubdoc, DocStoreError> {
        // 1. Validate the document and its workspace.
        let meta = sqlx::query!(
            r#"
            SELECT workspace_id
            FROM documents
            WHERE id = $1 AND deleted_at IS NULL
            "#,
            document_id
        )
        .fetch_optional(&self.pg)
        .await?
        .ok_or(DocStoreError::NotFound)?;
        if meta.workspace_id != workspace_id {
            return Err(DocStoreError::WrongWorkspace);
        }

        let mut bytes_loaded = 0usize;
        let mut latest_seq_applied: i64 = 0;
        let doc = Doc::new();

        // 2. Latest page snapshot at or before the requested revision.
        let snapshot_row: Option<(i64, String)> = sqlx::query_as(
            r#"
            SELECT snapshot_seq, s3_key
            FROM document_snapshots
            WHERE document_id = $1 AND page_id = $2 AND snapshot_seq <= $3
            ORDER BY snapshot_seq DESC
            LIMIT 1
            "#,
        )
        .bind(document_id)
        .bind(page_id)
        .bind(max_seq)
        .fetch_optional(&self.pg)
        .await?;

        let mut highest_applied: i64 = 0;
        if let Some((snapshot_seq, s3_key)) = snapshot_row {
            let compressed = figma_storage::s3::get_object(&self.s3, &self.bucket, &s3_key)
                .await
                .map_err(|e| DocStoreError::S3(e.to_string()))?;
            bytes_loaded += compressed.len();
            let decompressed = zstd::decode_all(compressed.as_slice())?;
            apply_update_bytes(&doc, &decompressed)?;
            highest_applied = snapshot_seq;
            latest_seq_applied = highest_applied;
        }

        // 3. S3 rollups after the snapshot and no newer than max_seq.
        let prefix = rollup_prefix(workspace_id, document_id, page_id);
        let rollup_keys = figma_storage::s3::list_objects(&self.s3, &self.bucket, &prefix)
            .await
            .map_err(|e| DocStoreError::S3(e.to_string()))?;
        let mut rollup_seqs: Vec<(i64, String)> = rollup_keys
            .into_iter()
            .filter_map(|key| parse_seq_from_key(&key).map(|seq| (seq, key)))
            .filter(|(seq, _)| *seq > highest_applied && *seq <= max_seq)
            .collect();
        rollup_seqs.sort_by_key(|(seq, _)| *seq);

        for (seq, key) in &rollup_seqs {
            let compressed = figma_storage::s3::get_object(&self.s3, &self.bucket, key)
                .await
                .map_err(|e| DocStoreError::S3(e.to_string()))?;
            bytes_loaded += compressed.len();
            let decompressed = zstd::decode_all(compressed.as_slice())?;
            apply_update_bytes(&doc, &decompressed)?;
            latest_seq_applied = (*seq).max(latest_seq_applied);
        }
        let highest_rollup_seq = rollup_seqs.last().map_or(highest_applied, |(seq, _)| *seq);

        // 4. Buffered PG updates between the latest durable rollup and max_seq.
        let pg_rows: Vec<(i64, Vec<u8>)> = sqlx::query_as(
            r#"
            SELECT batch_seq, payload
            FROM document_updates
            WHERE document_id = $1
              AND page_id = $2
              AND batch_seq > $3
              AND batch_seq <= $4
            ORDER BY batch_seq ASC
            "#,
        )
        .bind(document_id)
        .bind(page_id)
        .bind(highest_rollup_seq)
        .bind(max_seq)
        .fetch_all(&self.pg)
        .await?;
        for (batch_seq, payload) in &pg_rows {
            bytes_loaded += payload.len();
            apply_update_bytes(&doc, payload)?;
            latest_seq_applied = (*batch_seq).max(latest_seq_applied);
        }

        Ok(LoadedSubdoc {
            doc,
            latest_seq_applied,
            bytes_loaded,
        })
    }
}

#[async_trait]
impl DocStore for S3PgDocStore {
    async fn append_update(
        &self,
        _workspace_id: Uuid,
        document_id: Uuid,
        page_id: &str,
        client_id: i64,
        client_seq: i64,
        update: &[u8],
    ) -> Result<AppendUpdateResult, DocStoreError> {
        let mut tx = self.pg.begin().await?;

        // Idempotency: if this client + client_seq has already been
        // recorded, return the existing batch_seq instead of writing a
        // duplicate row. `client_seq == 0` is the sentinel "no
        // idempotency requested" (CLI seeders, server-emitted system ops).
        if client_seq > 0 {
            let prior = sqlx::query_as::<_, (i64, String, Vec<u8>)>(
                r"
                SELECT batch_seq, page_id, payload
                FROM document_updates
                WHERE document_id = $1
                  AND client_id = $2
                  AND client_seq = $3
                ORDER BY batch_seq DESC
                LIMIT 1
                ",
            )
            .bind(document_id)
            .bind(client_id)
            .bind(client_seq)
            .fetch_optional(&mut *tx)
            .await?;
            if let Some((batch_seq, prior_page_id, prior_payload)) = prior {
                if prior_page_id != page_id || prior_payload.as_slice() != update {
                    return Err(DocStoreError::IdempotencyConflict);
                }
                tx.commit().await?;
                return Ok(AppendUpdateResult {
                    batch_seq,
                    inserted: false,
                });
            }
        }

        // Bump the doc-wide counter; this is the seq we return to the
        // realtime pod and ultimately ACK back to the client.
        let bumped = sqlx::query!(
            r#"
            UPDATE documents
            SET latest_update_seq = latest_update_seq + 1, updated_at = now()
            WHERE id = $1 AND deleted_at IS NULL
            RETURNING latest_update_seq
            "#,
            document_id
        )
        .fetch_optional(&mut *tx)
        .await?
        .ok_or(DocStoreError::NotFound)?;

        sqlx::query!(
            r#"
            INSERT INTO document_updates
                (document_id, page_id, batch_seq, client_id, client_seq, payload)
            VALUES ($1, $2, $3, $4, $5, $6)
            "#,
            document_id,
            page_id,
            bumped.latest_update_seq,
            client_id,
            client_seq,
            update
        )
        .execute(&mut *tx)
        .await?;

        tx.commit().await?;

        Ok(AppendUpdateResult {
            batch_seq: bumped.latest_update_seq,
            inserted: true,
        })
    }

    async fn load_subdoc(
        &self,
        workspace_id: Uuid,
        document_id: Uuid,
        page_id: &str,
    ) -> Result<LoadedSubdoc, DocStoreError> {
        self.load_subdoc_bounded(workspace_id, document_id, page_id, i64::MAX)
            .await
    }

    async fn snapshot(
        &self,
        workspace_id: Uuid,
        document_id: Uuid,
        page_id: &str,
        doc: &Doc,
        up_to_seq: i64,
    ) -> Result<SnapshotResult, DocStoreError> {
        // Redis lock so concurrent migrations don't double-write.
        let lock_key = Self::snapshot_lock_key(document_id, page_id);
        let mut conn = self
            .redis
            .get()
            .await
            .map_err(|e| DocStoreError::Redis(e.to_string()))?;
        let acquired: Option<String> = redis::cmd("SET")
            .arg(&lock_key)
            .arg("locked")
            .arg("NX")
            .arg("EX")
            .arg(DEFAULT_LOCK_TTL_SECS)
            .query_async(&mut conn)
            .await
            .map_err(|e| DocStoreError::Redis(e.to_string()))?;
        if acquired.is_none() {
            return Err(DocStoreError::LockHeld);
        }

        let result = async {
            // Encode current state as a self-contained update.
            let encoded = {
                let txn = doc.transact();
                txn.encode_state_as_update_v2(&StateVector::default())
            };
            let compressed = zstd::encode_all(encoded.as_slice(), ZSTD_LEVEL)?;
            let bytes_written = compressed.len();
            let key = snapshot_key(workspace_id, document_id, page_id, up_to_seq);

            figma_storage::s3::put_object(&self.s3, &self.bucket, &key, compressed)
                .await
                .map_err(|e| DocStoreError::S3(e.to_string()))?;

            let mut tx = self.pg.begin().await?;
            sqlx::query!(
                r#"
                INSERT INTO document_snapshots
                    (document_id, page_id, snapshot_seq, s3_key, byte_len)
                VALUES ($1, $2, $3, $4, $5)
                ON CONFLICT (document_id, page_id, snapshot_seq) DO NOTHING
                "#,
                document_id,
                page_id,
                up_to_seq,
                key,
                i32::try_from(bytes_written).unwrap_or(i32::MAX)
            )
            .execute(&mut *tx)
            .await?;
            sqlx::query!(
                r#"
                UPDATE documents
                SET latest_snapshot_seq = GREATEST(latest_snapshot_seq, $2)
                WHERE id = $1
                "#,
                document_id,
                up_to_seq
            )
            .execute(&mut *tx)
            .await?;
            tx.commit().await?;

            // GC older rollups + their PG rows below the new snapshot.
            self.gc_below(workspace_id, document_id, page_id, up_to_seq)
                .await?;

            Ok::<SnapshotResult, DocStoreError>(SnapshotResult {
                snapshot_seq: up_to_seq,
                bytes_written,
            })
        }
        .await;

        // Always release the lock, even on error.
        let _: Result<i64, _> = conn.del(&lock_key).await;
        result
    }

    async fn rollup(
        &self,
        workspace_id: Uuid,
        document_id: Uuid,
        page_id: &str,
    ) -> Result<Option<RollupResult>, DocStoreError> {
        let rows = sqlx::query!(
            r#"
            SELECT batch_seq, payload, created_at
            FROM document_updates
            WHERE document_id = $1 AND page_id = $2
            ORDER BY batch_seq ASC
            "#,
            document_id,
            page_id
        )
        .fetch_all(&self.pg)
        .await?;
        if rows.is_empty() {
            return Ok(None);
        }

        let updates_rolled = rows.len();
        let seqs: Vec<i64> = rows.iter().map(|r| r.batch_seq).collect();
        let top_seq = *seqs.last().ok_or(DocStoreError::NotFound)?;
        let bottom_seq = *seqs.first().ok_or(DocStoreError::NotFound)?;

        // Apply all payloads to a scratch doc then re-encode as one update.
        // Keeps op identities; resulting update applies to a fresh doc to
        // reach the same state.
        let scratch = Doc::new();
        {
            let mut txn = scratch.transact_mut();
            for row in &rows {
                let update = Update::decode_v2(&row.payload)
                    .map_err(|e| DocStoreError::Yrs(e.to_string()))?;
                txn.apply_update(update)
                    .map_err(|e| DocStoreError::Yrs(e.to_string()))?;
            }
        }
        let merged = {
            let txn = scratch.transact();
            txn.encode_state_as_update_v2(&StateVector::default())
        };
        let compressed = zstd::encode_all(merged.as_slice(), ZSTD_LEVEL)?;
        let bytes_written = compressed.len();
        let key = rollup_key(workspace_id, document_id, page_id, top_seq);
        figma_storage::s3::put_object(&self.s3, &self.bucket, &key, compressed)
            .await
            .map_err(|e| DocStoreError::S3(e.to_string()))?;

        // Delete the rolled-up PG rows. Safe to do after the S3 PUT
        // succeeded (cold-open would otherwise miss them).
        sqlx::query!(
            r#"
            DELETE FROM document_updates
            WHERE document_id = $1 AND page_id = $2 AND batch_seq BETWEEN $3 AND $4
            "#,
            document_id,
            page_id,
            bottom_seq,
            top_seq
        )
        .execute(&self.pg)
        .await?;

        Ok(Some(RollupResult {
            rollup_seq: top_seq,
            updates_rolled,
            bytes_written,
        }))
    }
}

impl S3PgDocStore {
    /// Delete rollup objects (and matching PG rows, defensively) with seq
    /// at or below the new snapshot seq. Errors during GC are logged but
    /// non-fatal — they can be retried on the next snapshot.
    async fn gc_below(
        &self,
        workspace_id: Uuid,
        document_id: Uuid,
        page_id: &str,
        snapshot_seq: i64,
    ) -> Result<(), DocStoreError> {
        let prefix = rollup_prefix(workspace_id, document_id, page_id);
        let keys = figma_storage::s3::list_objects(&self.s3, &self.bucket, &prefix)
            .await
            .map_err(|e| DocStoreError::S3(e.to_string()))?;
        let to_delete: Vec<String> = keys
            .into_iter()
            .filter(|k| parse_seq_from_key(k).is_some_and(|s| s <= snapshot_seq))
            .collect();
        if !to_delete.is_empty() {
            if let Err(e) =
                figma_storage::s3::delete_objects(&self.s3, &self.bucket, &to_delete).await
            {
                tracing::warn!(error = %e, "rollup gc partial failure (will retry next snapshot)");
            }
        }

        // Defensive: also drop any PG rows at or below the snapshot.
        sqlx::query!(
            r#"
            DELETE FROM document_updates
            WHERE document_id = $1 AND page_id = $2 AND batch_seq <= $3
            "#,
            document_id,
            page_id,
            snapshot_seq
        )
        .execute(&self.pg)
        .await?;

        // Also GC the prior snapshot objects, except the one we just wrote.
        let snap_prefix = snapshot_prefix(workspace_id, document_id, page_id);
        let snap_keys = figma_storage::s3::list_objects(&self.s3, &self.bucket, &snap_prefix)
            .await
            .map_err(|e| DocStoreError::S3(e.to_string()))?;
        let stale_snaps: Vec<String> = snap_keys
            .into_iter()
            .filter(|k| parse_seq_from_key(k).is_some_and(|s| s < snapshot_seq))
            .collect();
        if !stale_snaps.is_empty() {
            if let Err(e) =
                figma_storage::s3::delete_objects(&self.s3, &self.bucket, &stale_snaps).await
            {
                tracing::warn!(error = %e, "snapshot gc partial failure");
            }
            sqlx::query!(
                r#"
                DELETE FROM document_snapshots
                WHERE document_id = $1 AND page_id = $2 AND snapshot_seq < $3
                "#,
                document_id,
                page_id,
                snapshot_seq
            )
            .execute(&self.pg)
            .await?;
        }

        Ok(())
    }
}

fn apply_update_bytes(doc: &Doc, bytes: &[u8]) -> Result<(), DocStoreError> {
    let update = Update::decode_v2(bytes).map_err(|e| DocStoreError::Yrs(e.to_string()))?;
    let mut txn = doc.transact_mut();
    txn.apply_update(update)
        .map_err(|e| DocStoreError::Yrs(e.to_string()))?;
    Ok(())
}

// Suppress unused-import warning on tokio when no async tests pull it in.
#[allow(dead_code)]
fn _ensure_tokio_linked() -> Duration {
    Duration::from_secs(0)
}
