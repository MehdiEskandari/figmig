//! Auto-thumbnail glue (M-thumbnail).
//!
//! After a successful doc-import the worker should produce a card
//! preview without waiting for an explicit user request. The
//! freshly-rebuilt doc has the data we need; the existing
//! [`ExportFormat::Thumbnail`] path already knows how to render one.
//!
//! This module is the small piece that wires those two together:
//!
//! 1. [`AutoThumbnail::enqueue_after_import`] — called from
//!    [`crate::handlers::ImportHandler`] on success. Throttled to at
//!    most one enqueue every 5 minutes per `document_id` via a
//!    Redis `SET … NX EX 300` (lost throttle = no enqueue, no
//!    error). On the happy path it INSERTs an `in_progress` row
//!    into `job_executions` and publishes a `JobKind::Export` job
//!    on `jobs.export` carrying `ExportInput { format: Thumbnail }`.
//!    Mirrors `figma-api`'s `jobs::enqueue_job` pattern (worker is
//!    forbidden from importing that crate, so we duplicate the few
//!    SQL/NATS lines we need).
//!
//! 2. [`AutoThumbnail::record_export_completion`] — called from
//!    [`crate::handlers::ExportHandler`] on success. When the
//!    finished job's payload requested `ExportFormat::Thumbnail` and
//!    an artifact is present in the result, UPDATEs
//!    `documents.thumbnail_url` with its stable public URL so the files-page
//!    grid does not persist an expiring presigned download URL.
//!
//! Both side-effects are best-effort: a failed throttle SET, NATS
//! publish, PG INSERT, or UPDATE is logged and swallowed. The
//! import / export job itself is the authoritative outcome — we
//! must never fail an Import just because a follow-up Thumbnail
//! couldn't be enqueued. Same for Export → thumbnail_url stamping.
//!
//! The audit counter `figma_thumbnail_auto_generated_total` ticks
//! once per successful enqueue (i.e. exactly once per throttle
//! window, per doc).

use std::sync::Arc;

use chrono::Utc;
use figma_domain::jobs::{
    idempotent_job_id,
    payload::{ExportFormat, ExportInput},
    JobEnvelope, JobKind,
};
use figma_storage::jobs::JobQueue;
use figma_storage::{PgPool, RedisPool};
use serde_json::Value;
use uuid::Uuid;

/// TTL (seconds) on the per-doc Redis throttle key. Matches the
/// "don't enqueue more than once per 5 minutes per doc" requirement
/// from the M-thumbnail spec.
///
/// The export-flavoured auto-thumbnail intentionally uses the canonical
/// renderer's default 1920×1080 cover crop. Explicit custom-thumbnail requests
/// use `JobKind::Thumbnail`, whose payload carries dimensions, revision,
/// optional frame id, and cover/contain behavior.
const THROTTLE_TTL_SECS: u64 = 300;

/// Dependencies the auto-thumbnail helper needs. Built once in
/// `main.rs` and cloned into every handler that opts in. Cheap to
/// clone — `PgPool` / `RedisPool` are arc handles, and
/// `Arc<dyn JobQueue>` is just an arc.
#[derive(Clone)]
pub struct AutoThumbnail {
    pg: PgPool,
    redis: RedisPool,
    queue: Arc<dyn JobQueue>,
    public_base: Option<String>,
}

impl AutoThumbnail {
    pub fn new(pg: PgPool, redis: RedisPool, queue: Arc<dyn JobQueue>) -> Self {
        Self {
            pg,
            redis,
            queue,
            public_base: None,
        }
    }

    /// Public object origin used for durable document thumbnail URLs. The
    /// corresponding `thumbnails/` prefix must have public-read policy.
    #[must_use]
    pub fn with_public_base(mut self, public_base: impl Into<String>) -> Self {
        let public_base = public_base.into();
        let public_base = public_base.trim().trim_end_matches('/').to_owned();
        self.public_base = (!public_base.is_empty()).then_some(public_base);
        self
    }

    /// Called after a successful Import. If the per-doc throttle key
    /// is free, enqueue a follow-up Export(Thumbnail) job for
    /// `page_id` so the worker renders + stores a preview without
    /// further user action.
    ///
    /// Best-effort: every failure path logs at `warn` and returns —
    /// the import itself is already committed.
    pub async fn enqueue_after_import(&self, workspace_id: Uuid, document_id: Uuid, page_id: &str) {
        // 1. Throttle — `SET thumb:throttle:{doc} 1 NX EX 300`.
        if !self.try_acquire_throttle(document_id).await {
            tracing::debug!(
                document_id = %document_id,
                "auto-thumbnail throttled (recent enqueue still inside 5m window)",
            );
            return;
        }
        // 2. Build the envelope. job_id is derived deterministically
        //    from the throttle window so a process restart that
        //    races the throttle SET (e.g. Redis flush) still
        //    collapses onto the same job_executions row.
        let window = Utc::now().timestamp() / i64::try_from(THROTTLE_TTL_SECS).unwrap_or(300);
        let key = format!("auto-thumbnail:{document_id}:{window}");
        let job_id = idempotent_job_id(workspace_id, Some(document_id), JobKind::Export, &key);
        let payload = ExportInput::new(page_id, ExportFormat::Thumbnail);
        let payload_value = match serde_json::to_value(&payload) {
            Ok(v) => v,
            Err(err) => {
                tracing::warn!(
                    error = %err,
                    document_id = %document_id,
                    "auto-thumbnail: failed to encode payload; skipping",
                );
                return;
            }
        };
        // 3. Reserve the row. Mirrors `figma_api::jobs::enqueue_job`'s
        //    INSERT … ON CONFLICT DO NOTHING shape so a duplicate
        //    enqueue (lost throttle race across pods) is a no-op
        //    rather than an error. `status='queued'` matches the
        //    spec's wording; the worker's claim path treats
        //    'queued' the same as 'in_progress' for this scope.
        let inserted = sqlx::query_scalar!(
            r#"
            INSERT INTO job_executions (id, kind, workspace_id, document_id, status, attempts)
            VALUES ($1, $2, $3, $4, 'queued', 0)
            ON CONFLICT (id) DO NOTHING
            RETURNING id
            "#,
            job_id,
            JobKind::Export.as_str(),
            workspace_id,
            Some(document_id),
        )
        .fetch_optional(&self.pg)
        .await;
        let inserted = match inserted {
            Ok(r) => r,
            Err(err) => {
                tracing::warn!(
                    error = %err,
                    document_id = %document_id,
                    "auto-thumbnail: job_executions INSERT failed; skipping publish",
                );
                return;
            }
        };
        if inserted.is_none() {
            // Same throttle window collapsed onto an existing row —
            // another pod already enqueued. Nothing to publish; the
            // counter only ticks for genuine new enqueues.
            tracing::debug!(
                document_id = %document_id,
                job_id = %job_id,
                "auto-thumbnail: collapsed onto existing job_executions row",
            );
            return;
        }
        // 4. Publish on `jobs.export`. NATS publish failure is
        //    logged: the job_executions row is harmless leftover —
        //    a future enqueue with the same job_id will collapse
        //    onto it once the throttle expires.
        let env = JobEnvelope {
            id: job_id,
            kind: JobKind::Export,
            workspace_id,
            document_id: Some(document_id),
            payload: payload_value,
            created_at: Utc::now(),
            attempts: 0,
        };
        if let Err(err) = self.queue.enqueue(&env).await {
            tracing::warn!(
                error = %err,
                document_id = %document_id,
                job_id = %job_id,
                "auto-thumbnail: NATS publish failed; row left in 'queued'",
            );
            return;
        }
        figma_observability::audit::count_event("figma_thumbnail_auto_generated_total");
        tracing::info!(
            document_id = %document_id,
            page_id = %page_id,
            job_id = %job_id,
            "auto-thumbnail: enqueued follow-up export job",
        );
    }

    /// Inspect a finished Export job. If it was a `Thumbnail`, persist the
    /// artifact's stable public URL onto `documents.thumbnail_url` so the
    /// files-page card picks it up. Best-effort — failures log and return.
    ///
    /// `payload` and `result` are the same JSON shapes the worker
    /// already round-trips through `JobEnvelope.payload` and
    /// `job_executions.result`; we re-parse them here rather than
    /// requiring the caller to thread the typed structs through
    /// because the handler-side `Done { result }` path produces a
    /// `serde_json::Value`, not the typed `ExportResult`.
    pub async fn record_export_completion(
        &self,
        document_id: Uuid,
        payload: &Value,
        result: &Value,
    ) {
        // Format on the payload tells us whether this was a
        // thumbnail-shape export at all. Non-thumbnail exports
        // (Png / Pdf / etc.) must not overwrite the doc's
        // thumbnail_url even when they succeed.
        let format = payload
            .get("format")
            .and_then(|v| v.as_str())
            .unwrap_or_default();
        if format != "thumbnail" {
            return;
        }
        self.record_completion(document_id, result).await;
    }

    /// Persist the artifact from an explicit `JobKind::Thumbnail` request.
    /// Unlike export jobs, the job kind itself already proves this is a
    /// thumbnail, so no payload-format predicate is needed.
    pub async fn record_thumbnail_completion(&self, document_id: Uuid, result: &Value) {
        self.record_completion(document_id, result).await;
    }

    async fn record_completion(&self, document_id: Uuid, result: &Value) {
        let Some(url) = thumbnail_url_from_result(result, self.public_base.as_deref()) else {
            tracing::debug!(
                document_id = %document_id,
                "thumbnail result has no usable artifact URL; nothing to stamp",
            );
            return;
        };
        if let Err(err) = sqlx::query!(
            r#"
            UPDATE documents
            SET thumbnail_url = $2, updated_at = now()
            WHERE id = $1 AND deleted_at IS NULL
            "#,
            document_id,
            url,
        )
        .execute(&self.pg)
        .await
        {
            tracing::warn!(
                error = %err,
                document_id = %document_id,
                "auto-thumbnail: UPDATE documents.thumbnail_url failed",
            );
            return;
        }
        tracing::info!(
            document_id = %document_id,
            "auto-thumbnail: stamped thumbnail_url onto documents row",
        );
    }

    /// `SET thumb:throttle:{doc_id} 1 NX EX 300`. Returns `true`
    /// when the key was newly set (caller should enqueue), `false`
    /// otherwise (recent enqueue still in flight; do nothing).
    ///
    /// Connection / network errors return `false` — we'd rather
    /// occasionally skip a thumbnail than spam the queue when
    /// Redis is unreachable. The next eligible import will retry.
    async fn try_acquire_throttle(&self, document_id: Uuid) -> bool {
        let key = format!("thumb:throttle:{document_id}");
        let mut conn = match self.redis.get().await {
            Ok(c) => c,
            Err(err) => {
                tracing::warn!(
                    error = %err,
                    document_id = %document_id,
                    "auto-thumbnail: redis pool error; skipping throttle SET",
                );
                return false;
            }
        };
        let res: Result<Option<String>, _> = redis::cmd("SET")
            .arg(&key)
            .arg("1")
            .arg("NX")
            .arg("EX")
            .arg(THROTTLE_TTL_SECS)
            .query_async(&mut *conn)
            .await;
        match res {
            Ok(Some(_)) => true,
            Ok(None) => false,
            Err(err) => {
                tracing::warn!(
                    error = %err,
                    document_id = %document_id,
                    "auto-thumbnail: redis SET NX failed; skipping enqueue",
                );
                false
            }
        }
    }
}

/// Result structs flatten `StoredArtifact`, so bucket/object_key live at the
/// top level. Prefer a stable public object URL when configured; the presigned
/// `download_url` is only a compatibility fallback for older deployments.
fn thumbnail_url_from_result(result: &Value, public_base: Option<&str>) -> Option<String> {
    if let Some(public_base) = public_base.filter(|value| !value.is_empty()) {
        if let (Some(bucket), Some(object_key)) = (
            result.get("bucket").and_then(Value::as_str),
            result.get("object_key").and_then(Value::as_str),
        ) {
            let bucket = bucket.trim_matches('/');
            let object_key = object_key.trim_start_matches('/');
            if !bucket.is_empty() && !object_key.is_empty() {
                return Some(format!(
                    "{}/{}/{}",
                    public_base.trim_end_matches('/'),
                    bucket,
                    object_key,
                ));
            }
        }
    }
    let url = result.get("download_url")?.as_str()?;
    if url.is_empty() {
        return None;
    }
    Some(url.to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn thumbnail_url_extracted_from_flat_export_result() {
        let result = json!({
            "bucket": "exports",
            "object_key": "thumbnails/x.png",
            "bytes": 1024,
            "content_type": "image/png",
            "format": "thumbnail",
            "page_id": "p1",
            "download_url": "https://cdn.example/thumb.png",
        });
        assert_eq!(
            thumbnail_url_from_result(&result, None).as_deref(),
            Some("https://cdn.example/thumb.png"),
        );
    }

    #[test]
    fn stable_public_artifact_url_wins_over_expiring_download_url() {
        let result = json!({
            "bucket": "exports",
            "object_key": "thumbnails/doc/thumb.png",
            "download_url": "https://signed.example/thumb.png?expires=soon",
        });
        assert_eq!(
            thumbnail_url_from_result(&result, Some("https://cdn.example/")).as_deref(),
            Some("https://cdn.example/exports/thumbnails/doc/thumb.png"),
        );
    }

    #[test]
    fn thumbnail_url_missing_when_download_url_absent() {
        let result = json!({
            "bucket": "exports",
            "object_key": "x.png",
        });
        assert!(thumbnail_url_from_result(&result, None).is_none());
    }

    #[test]
    fn thumbnail_url_missing_when_download_url_empty() {
        let result = json!({ "download_url": "" });
        assert!(thumbnail_url_from_result(&result, None).is_none());
    }
}
