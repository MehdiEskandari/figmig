//! Periodic pruner for `document_snapshots`.
//!
//! Every CRDT checkpoint inserts a row into `document_snapshots`. Over
//! weeks of activity that table grows without bound — most of those rows
//! are intermediate snapshots that are no longer useful once newer ones
//! have superseded them. This module trims the table on a cadence:
//!
//! * Keep the **N most recent** rows per `(document_id, page_id)`.
//! * Always keep the **earliest** row for that pair, so we still have a
//!   baseline to fall back to even if the recent ones get lost.
//! * Delete everything else.
//!
//! The PK on `document_snapshots` is `(document_id, page_id, snapshot_seq)`
//! (there is no `id` column), so the DELETE pivots on that triple.
//!
//! **S3 cleanup**: when a row is deleted the corresponding S3 object at
//! `s3_key` becomes orphaned. We deliberately do **not** chase it here
//! (option A in the spec — keeps the sweep cheap and avoids dragging the
//! S3 client into this module). Production environments should layer a
//! bucket-level S3 lifecycle policy on the `snapshots/...` prefix to
//! reclaim the bytes.
//!
//! Deployment requirement: configure an S3 lifecycle rule on the
//! `snapshots/` prefix in the docs bucket to expire orphan objects; see
//! ARCHITECTURE §3.1 / §10.1 for the snapshot key layout.

use std::time::Duration;

use figma_storage::PgPool;
use tokio::task::JoinHandle;

/// Spawn the periodic snapshot pruning task.
///
/// Runs forever on the current tokio runtime, sleeping `interval_secs`
/// between sweeps. Each sweep keeps the top `keep_per_page` rows by
/// `snapshot_seq DESC` per `(document_id, page_id)` plus the earliest
/// row, and deletes the rest. Errors are logged and the loop continues.
pub fn spawn_snapshot_pruner(
    pool: PgPool,
    interval_secs: u64,
    keep_per_page: i64,
) -> JoinHandle<()> {
    tokio::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_secs(interval_secs)).await;
            match prune_once(&pool, keep_per_page).await {
                Ok(n) => tracing::info!(pruned = n, "snapshot pruner sweep"),
                Err(e) => tracing::warn!(error = ?e, "snapshot pruner sweep failed"),
            }
        }
    })
}

/// Run a single prune sweep and return the number of rows deleted.
///
/// For each `(document_id, page_id)` partition, ranks rows two ways:
///
/// * `rn` — `ROW_NUMBER` over `snapshot_seq DESC` (1 = newest).
/// * `asc_rn` — `ROW_NUMBER` over `snapshot_seq ASC` (1 = oldest).
///
/// Then deletes any row where `rn > keep_per_page` AND `asc_rn > 1` —
/// i.e. it is neither one of the most-recent N nor the very first
/// snapshot for that page.
///
/// The schema's PK is `(document_id, page_id, snapshot_seq)`, so the
/// `DELETE ... USING ranked` join pivots on that triple rather than
/// the non-existent `id` column.
pub async fn prune_once(pool: &PgPool, keep_per_page: i64) -> Result<u64, sqlx::Error> {
    let result = sqlx::query(
        r#"
        WITH ranked AS (
            SELECT document_id,
                   page_id,
                   snapshot_seq,
                   ROW_NUMBER() OVER (
                       PARTITION BY document_id, page_id
                       ORDER BY snapshot_seq DESC
                   ) AS rn,
                   ROW_NUMBER() OVER (
                       PARTITION BY document_id, page_id
                       ORDER BY snapshot_seq ASC
                   ) AS asc_rn
              FROM document_snapshots
        )
        DELETE FROM document_snapshots ds
         USING ranked r
         WHERE ds.document_id  = r.document_id
           AND ds.page_id      = r.page_id
           AND ds.snapshot_seq = r.snapshot_seq
           AND r.rn      > $1
           AND r.asc_rn  > 1
        "#,
    )
    .bind(keep_per_page)
    .execute(pool)
    .await?;
    Ok(result.rows_affected())
}

/// Spawn the periodic `workspace_audit_log` pruning task.
///
/// Mirrors `spawn_snapshot_pruner`: sleeps `interval_secs` between
/// sweeps, deletes rows older than `retention_days`, logs the row
/// count on success and the error on failure without ever exiting
/// the loop.
pub fn spawn_audit_log_pruner(
    pool: PgPool,
    interval_secs: u64,
    retention_days: i64,
) -> JoinHandle<()> {
    tokio::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_secs(interval_secs)).await;
            match prune_audit_log_once(&pool, retention_days).await {
                Ok(n) => tracing::info!(pruned = n, retention_days, "audit log pruner sweep"),
                Err(e) => tracing::warn!(error = ?e, "audit log pruner sweep failed"),
            }
        }
    })
}

/// Run a single `workspace_audit_log` prune sweep and return the
/// number of rows deleted.
///
/// `retention_days` is interpolated into a Postgres interval literal
/// via `($1 || ' days')::interval` so it can be parameterised
/// without ALTER'ing the query plan per call.
pub async fn prune_audit_log_once(pool: &PgPool, retention_days: i64) -> Result<u64, sqlx::Error> {
    let res = sqlx::query(
        "DELETE FROM workspace_audit_log \
         WHERE created_at < now() - ($1 || ' days')::interval",
    )
    .bind(retention_days.to_string())
    .execute(pool)
    .await?;
    Ok(res.rows_affected())
}

/// Spawn the periodic read-notifications pruning task.
///
/// Same shape as the other pruners: sleeps `interval_secs`, then
/// deletes notifications that have been read (`read_at IS NOT NULL`)
/// for more than `retention_days`. Unread notifications are never
/// touched here — they remain in the inbox until the user reads
/// them.
pub fn spawn_notifications_pruner(
    pool: PgPool,
    interval_secs: u64,
    retention_days: i64,
) -> JoinHandle<()> {
    tokio::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_secs(interval_secs)).await;
            match prune_read_notifications_once(&pool, retention_days).await {
                Ok(n) => {
                    tracing::info!(pruned = n, retention_days, "notifications pruner sweep")
                }
                Err(e) => tracing::warn!(error = ?e, "notifications pruner sweep failed"),
            }
        }
    })
}

/// Run a single read-notifications prune sweep and return the number
/// of rows deleted.
///
/// Only rows where `read_at IS NOT NULL` AND `read_at` is older than
/// `retention_days` are removed; unread notifications stay until the
/// user reads them (or the row is deleted by a different code path).
pub async fn prune_read_notifications_once(
    pool: &PgPool,
    retention_days: i64,
) -> Result<u64, sqlx::Error> {
    let res = sqlx::query(
        "DELETE FROM notifications \
         WHERE read_at IS NOT NULL \
           AND read_at < now() - ($1 || ' days')::interval",
    )
    .bind(retention_days.to_string())
    .execute(pool)
    .await?;
    Ok(res.rows_affected())
}

/// Spawn the periodic trashed-document purger task.
///
/// Mirrors the other pruners: sleeps `interval_secs` between sweeps,
/// permanently deletes documents that have been soft-deleted
/// (`deleted_at IS NOT NULL`) for more than `retention_days`, logs
/// the row count on success and the error on failure without ever
/// exiting the loop. FK cascades on `documents` clean up
/// `document_snapshots`, `document_acl`, `comments`, etc.
pub fn spawn_trash_purger(pool: PgPool, interval_secs: u64, retention_days: i64) -> JoinHandle<()> {
    tokio::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_secs(interval_secs)).await;
            match prune_trash_once(&pool, retention_days).await {
                Ok(n) => tracing::info!(pruned = n, retention_days, "trash purger sweep"),
                Err(e) => tracing::warn!(error = ?e, "trash purger sweep failed"),
            }
        }
    })
}

/// Run a single trash-purge sweep and return the number of documents
/// permanently deleted.
///
/// Only rows where `deleted_at IS NOT NULL` AND `deleted_at` is older
/// than `retention_days` are removed. FK cascades on `documents`
/// handle `document_snapshots`, `document_acl`, `comments`, etc.
/// `RETURNING id` lets `rows_affected` reflect the post-cascade
/// document count.
pub async fn prune_trash_once(pool: &PgPool, retention_days: i64) -> Result<u64, sqlx::Error> {
    let res = sqlx::query(
        "DELETE FROM documents \
         WHERE deleted_at IS NOT NULL \
           AND deleted_at < now() - ($1 || ' days')::interval \
         RETURNING id",
    )
    .bind(retention_days.to_string())
    .execute(pool)
    .await?;
    Ok(res.rows_affected())
}

#[cfg(test)]
mod tests {
    use super::*;
    use sqlx::postgres::PgPoolOptions;
    use uuid::Uuid;

    fn database_url() -> Option<String> {
        std::env::var("DATABASE_URL").ok()
    }

    /// Returns a connected pool, or `None` if the test database is not
    /// reachable (e.g. CI without a Postgres sidecar). Lets the test
    /// degrade gracefully instead of failing the whole suite.
    async fn try_pool() -> Option<PgPool> {
        let url = database_url()?;
        PgPoolOptions::new()
            .max_connections(2)
            .connect(&url)
            .await
            .ok()
    }

    /// Seed a fresh document + N synthetic snapshot rows. Returns the
    /// document id so the test can verify what's left after pruning.
    async fn seed_snapshots(pool: &PgPool, page_id: &str, count: i64) -> Uuid {
        // The FK is documents(id) so we need a real document row.
        // Borrow a workspace + owner row from any existing record or
        // skip the test if the database is empty.
        let workspace: Option<(Uuid,)> = sqlx::query_as("SELECT id FROM workspaces LIMIT 1")
            .fetch_optional(pool)
            .await
            .expect("query workspace");
        let Some((workspace_id,)) = workspace else {
            panic!("no workspace available for snapshot pruner test");
        };
        let user: Option<(Uuid,)> = sqlx::query_as("SELECT id FROM users LIMIT 1")
            .fetch_optional(pool)
            .await
            .expect("query user");
        let Some((user_id,)) = user else {
            panic!("no user available for snapshot pruner test");
        };

        let doc_id = Uuid::new_v4();
        sqlx::query(
            r#"
            INSERT INTO documents (id, workspace_id, name, owner_user_id)
            VALUES ($1, $2, $3, $4)
            "#,
        )
        .bind(doc_id)
        .bind(workspace_id)
        .bind(format!("prune-test-{}", doc_id))
        .bind(user_id)
        .execute(pool)
        .await
        .expect("insert document");

        for seq in 1..=count {
            sqlx::query(
                r#"
                INSERT INTO document_snapshots
                    (document_id, page_id, snapshot_seq, s3_key, byte_len)
                VALUES ($1, $2, $3, $4, $5)
                "#,
            )
            .bind(doc_id)
            .bind(page_id)
            .bind(seq)
            .bind(format!("snapshots/{}/{}/{}", doc_id, page_id, seq))
            .bind(64_i32)
            .execute(pool)
            .await
            .expect("insert snapshot row");
        }
        doc_id
    }

    async fn count_for(pool: &PgPool, doc_id: Uuid) -> i64 {
        let (n,): (i64,) = sqlx::query_as(
            r#"SELECT COUNT(*)::BIGINT FROM document_snapshots WHERE document_id = $1"#,
        )
        .bind(doc_id)
        .fetch_one(pool)
        .await
        .expect("count snapshots");
        n
    }

    async fn min_max_seq(pool: &PgPool, doc_id: Uuid) -> (i64, i64) {
        let row: (i64, i64) = sqlx::query_as(
            r#"
            SELECT MIN(snapshot_seq)::BIGINT, MAX(snapshot_seq)::BIGINT
              FROM document_snapshots
             WHERE document_id = $1
            "#,
        )
        .bind(doc_id)
        .fetch_one(pool)
        .await
        .expect("min/max snapshots");
        row
    }

    #[tokio::test]
    async fn prune_keeps_top_n_plus_earliest() {
        let Some(pool) = try_pool().await else {
            eprintln!("prune_keeps_top_n_plus_earliest: DATABASE_URL not reachable, skipping");
            return;
        };

        // Use a unique page_id so we don't tangle with concurrent tests.
        let page_id = format!("prune-test-page-{}", Uuid::new_v4());
        let doc_id = seed_snapshots(&pool, &page_id, 200).await;
        assert_eq!(count_for(&pool, doc_id).await, 200);

        let deleted = prune_once(&pool, 5).await.expect("prune");
        // 200 total → keep top 5 (seqs 196..200) + earliest (seq 1) = 6 kept,
        // so 194 deleted.
        assert_eq!(deleted, 194);

        let remaining = count_for(&pool, doc_id).await;
        assert_eq!(remaining, 6);

        let (min_seq, max_seq) = min_max_seq(&pool, doc_id).await;
        assert_eq!(min_seq, 1, "earliest row should be retained");
        assert_eq!(max_seq, 200, "most recent row should be retained");

        // Cleanup: ON DELETE CASCADE on documents removes the snapshot rows.
        sqlx::query("DELETE FROM documents WHERE id = $1")
            .bind(doc_id)
            .execute(&pool)
            .await
            .expect("cleanup document");
    }
}
