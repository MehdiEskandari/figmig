//! Background-job envelope shared between the API (enqueuer) and the
//! worker (consumer). Lives in `figma-domain` because both sides need
//! the same wire shape and no business logic.
//!
//! Versioning: the envelope is serialized as JSON in NATS messages.
//! Adding a new `JobKind` variant requires a worker capable of
//! handling it — keep the worker deployment ahead of any new
//! enqueuer. Removing a variant is a breaking change; mark old
//! variants `#[serde(skip)]` first and drain the queue before
//! deletion.

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

/// UUIDv5 namespace for deterministic job ids derived from an
/// idempotency key. Generated once and pinned here — never change
/// these bytes, or already-issued idempotency keys would map to
/// new (unrecognized) job ids.
pub const JOB_NAMESPACE: Uuid = Uuid::from_bytes([
    0x6a, 0x6f, 0x62, 0x73, 0x46, 0x69, 0x67, 0x6d, 0x61, 0x31, 0x32, 0x33, 0x34, 0x35, 0x36, 0x37,
]);

/// Derive a deterministic `job_id` from a client-supplied
/// idempotency key plus the doc-scoped tuple. Re-issuing the same
/// `(workspace_id, document_id, kind, key)` always returns the
/// same UUID, so two identical requests collapse onto a single
/// `job_executions` row.
#[must_use]
pub fn idempotent_job_id(
    workspace_id: Uuid,
    document_id: Option<Uuid>,
    kind: JobKind,
    key: &str,
) -> Uuid {
    let doc = document_id.map_or_else(|| "-".to_owned(), |d| d.to_string());
    let name = format!("{workspace_id}|{doc}|{kind}|{key}", kind = kind.as_str());
    Uuid::new_v5(&JOB_NAMESPACE, name.as_bytes())
}

/// Discriminator for the job's payload + the NATS subject it lands on.
/// One subject per kind keeps consumers narrow — a worker only
/// subscribes to the kinds it actually handles.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "snake_case")]
pub enum JobKind {
    /// Import an external figma-format file into our document model.
    Import,
    /// Export a document to a portable format (PNG / PDF / SVG /
    /// figma-format).
    Export,
    /// Convert a doc between schema versions or internal
    /// representations (e.g. on a schema bump).
    Convert,
    /// Generate a preview thumbnail for a document.
    Thumbnail,
}

impl JobKind {
    /// NATS subject this kind is enqueued on. One-to-one with the
    /// JetStream consumer the worker pulls from.
    #[must_use]
    pub fn nats_subject(self) -> &'static str {
        match self {
            Self::Import => "jobs.import",
            Self::Export => "jobs.export",
            Self::Convert => "jobs.convert",
            Self::Thumbnail => "jobs.thumbnail",
        }
    }

    /// Short identifier used in stream / consumer / metric names.
    #[must_use]
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Import => "import",
            Self::Export => "export",
            Self::Convert => "convert",
            Self::Thumbnail => "thumbnail",
        }
    }

    /// All variants — handy for the worker's startup wiring.
    #[must_use]
    pub fn all() -> &'static [JobKind] {
        &[Self::Import, Self::Export, Self::Convert, Self::Thumbnail]
    }
}

/// Wire envelope for a single job. Stable JSON shape — consumers older
/// than the producer must tolerate unknown fields, hence
/// `#[serde(default)]` on additive fields.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct JobEnvelope {
    /// Globally unique job identifier; doubles as the idempotency key.
    pub id: Uuid,
    pub kind: JobKind,
    pub workspace_id: Uuid,
    /// Most jobs operate on a single doc. None for workspace-scoped
    /// or cross-doc jobs (e.g. a workspace export bundle).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub document_id: Option<Uuid>,
    /// Kind-specific payload. Each handler defines its own schema;
    /// the envelope stays kind-agnostic.
    #[serde(default)]
    pub payload: serde_json::Value,
    pub created_at: DateTime<Utc>,
    /// Best-effort attempt counter — incremented on each redelivery.
    /// JetStream maintains its own redelivery count too; this field
    /// is for ops visibility and lives inside the envelope so it
    /// follows the message across re-enqueues.
    #[serde(default)]
    pub attempts: u32,
}

impl JobEnvelope {
    /// Build a fresh envelope with `attempts = 0` and `created_at = now`.
    /// Convenience for tests + the API enqueuer.
    pub fn new(
        id: Uuid,
        kind: JobKind,
        workspace_id: Uuid,
        document_id: Option<Uuid>,
        payload: serde_json::Value,
    ) -> Self {
        Self {
            id,
            kind,
            workspace_id,
            document_id,
            payload,
            created_at: Utc::now(),
            attempts: 0,
        }
    }
}

/// Lifecycle state of a job in the durable `job_executions` PG table.
/// NATS tracks queue state separately; this is the worker's own
/// idempotency / observability record.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum JobStatus {
    /// Worker has reserved the row; processing in flight.
    InProgress,
    /// Handler finished successfully. Re-deliveries are a no-op.
    Completed,
    /// Handler returned a permanent error. Operator follow-up.
    Failed,
}

/// Per-`JobKind` typed payload shapes.
///
/// The `JobEnvelope.payload` field carries one of these as a
/// `serde_json::Value` on the wire. Handlers deserialize the
/// payload into the matching concrete type up front — a deserialize
/// failure means a malformed enqueue and lands in
/// `HandlerOutcome::Failed` (no retry).
pub mod payload {
    use serde::{Deserialize, Serialize};

    /// Encoded output format requested for an export job.
    /// `YrsBinary` is the canonical lossless dump (v2 update bytes
    /// that can be reapplied to recreate the doc); other formats
    /// arrive in later milestones.
    #[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
    #[serde(rename_all = "snake_case")]
    pub enum ExportFormat {
        /// Whole-document state encoded as a Yrs v2 update.
        YrsBinary,
        Json,
        Png,
        Pdf,
        Svg,
        /// Multi-file archive (ZIP) containing manifest metadata,
        /// the latest snapshot bytes, and a list of asset URLs. The
        /// portable "give me everything about this doc" format.
        Bundle,
        /// Figma-style 16:9 preview PNG (1920x1080) intended for auto-
        /// thumbnail generation. Shares the PNG content type but uses a
        /// distinct extension so list-style consumers can tell a
        /// full-resolution PNG export from a preview at a glance.
        Thumbnail,
    }

    impl ExportFormat {
        #[must_use]
        pub fn content_type(self) -> &'static str {
            match self {
                Self::YrsBinary => "application/octet-stream",
                Self::Json => "application/json",
                Self::Png => "image/png",
                Self::Pdf => "application/pdf",
                Self::Svg => "image/svg+xml",
                Self::Bundle => "application/zip",
                Self::Thumbnail => "image/png",
            }
        }

        #[must_use]
        pub fn extension(self) -> &'static str {
            match self {
                Self::YrsBinary => "yrs",
                Self::Json => "json",
                Self::Png => "png",
                Self::Pdf => "pdf",
                Self::Svg => "svg",
                Self::Bundle => "zip",
                Self::Thumbnail => "thumb.png",
            }
        }
    }

    #[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
    pub struct ExportBounds {
        pub x: f64,
        pub y: f64,
        pub width: f64,
        pub height: f64,
    }

    #[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
    pub struct ExportInput {
        /// Subdoc / page to export.
        pub page_id: String,
        pub format: ExportFormat,
        /// Document-wide durable revision. Omitted means pin the head revision
        /// when the worker first handles the job.
        #[serde(default)]
        pub revision: Option<i64>,
        /// Figma-style raster scale. SVG/PDF retain vector geometry but report
        /// the requested pixel dimensions in their root viewport.
        #[serde(default)]
        pub scale: Option<f64>,
        /// Optional layer/frame selection. Empty means the full page.
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        pub node_ids: Vec<String>,
        /// Explicit export/slice bounds in scene coordinates.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        pub bounds: Option<ExportBounds>,
        /// Override page/background paint. Node exports normally omit it.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        pub include_background: Option<bool>,
        /// Filename suffix retained in canonical metadata/bundles. The storage
        /// key remains job-id based for idempotency.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        pub suffix: Option<String>,
    }

    impl ExportInput {
        #[must_use]
        pub fn new(page_id: impl Into<String>, format: ExportFormat) -> Self {
            Self {
                page_id: page_id.into(),
                format,
                revision: None,
                scale: None,
                node_ids: Vec::new(),
                bounds: None,
                include_background: None,
                suffix: None,
            }
        }
    }

    /// Source format for an import job.
    #[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
    #[serde(rename_all = "snake_case")]
    pub enum ImportFormat {
        /// A `YrsBinary` payload (v2 update bytes) — the inverse of
        /// `ExportFormat::YrsBinary`.
        YrsBinary,
    }

    #[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
    pub struct ImportInput {
        /// S3 bucket the source object lives in. Defaults to the
        /// configured imports bucket when omitted; explicit so
        /// cross-bucket imports work.
        #[serde(default)]
        pub source_bucket: Option<String>,
        /// Object key inside `source_bucket`. Required.
        pub source_object_key: String,
        pub source_format: ImportFormat,
        pub page_id: String,
    }

    #[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
    pub struct ConvertInput {
        /// Target `documents.schema_version`. Bump only — convert is
        /// a one-way op for M7.2.
        pub target_schema_version: i32,
    }

    #[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
    pub struct ThumbnailInput {
        pub page_id: String,
        /// Requested width / height in pixels.
        pub width: u32,
        pub height: u32,
        #[serde(default)]
        pub revision: Option<i64>,
        /// Optional custom-thumbnail frame. Figma custom thumbnails are frame
        /// crops; omitted means the canonical page preview bounds.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        pub node_id: Option<String>,
        #[serde(default)]
        pub fit: ThumbnailFit,
    }

    #[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
    #[serde(rename_all = "snake_case")]
    pub enum ThumbnailFit {
        #[default]
        Cover,
        Contain,
    }
}

/// Per-`JobKind` typed result shapes. Serialized into
/// `job_executions.result` and surfaced via the API in M7.3.
pub mod result {
    use serde::{Deserialize, Serialize};

    /// Common shape for "we wrote bytes to a storage location".
    #[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
    pub struct StoredArtifact {
        pub bucket: String,
        pub object_key: String,
        pub bytes: u64,
        pub content_type: String,
    }

    #[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
    pub struct ExportResult {
        #[serde(flatten)]
        pub artifact: StoredArtifact,
        pub format: super::payload::ExportFormat,
        pub page_id: String,
        /// Exact durable document revision used to build this artifact.
        #[serde(default)]
        pub source_revision: i64,
        /// SHA-256 of canonical page inputs + export geometry. Older results
        /// omit it; new visual/JSON/bundle artifacts always carry one.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        pub scene_digest: Option<String>,
        /// Pre-signed HTTPS download URL for the artifact. Set when
        /// the worker was able to mint one; omitted for older
        /// (M7.2) results that only stored the bucket/key tuple.
        /// Clients should fall back to `bucket`+`object_key` if
        /// this is absent. Expires server-side (default 1h).
        #[serde(default, skip_serializing_if = "Option::is_none")]
        pub download_url: Option<String>,
    }

    #[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
    pub struct ImportResult {
        pub page_id: String,
        /// Size of the imported update in bytes.
        pub applied_bytes: u64,
        /// `batch_seq` returned by the `DocStore::append_update`.
        pub batch_seq: i64,
    }

    #[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
    pub struct ConvertResult {
        pub from_schema_version: i32,
        pub to_schema_version: i32,
        /// `true` when the target version already matched.
        pub noop: bool,
    }

    #[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
    pub struct ThumbnailResult {
        #[serde(flatten)]
        pub artifact: StoredArtifact,
        pub page_id: String,
        pub width: u32,
        pub height: u32,
        #[serde(default)]
        pub source_revision: i64,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        pub scene_digest: Option<String>,
        /// Short-lived browser download URL. The worker persists a stable
        /// public thumbnail URL separately on the document record.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        pub download_url: Option<String>,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn job_kind_subject_is_stable() {
        assert_eq!(JobKind::Import.nats_subject(), "jobs.import");
        assert_eq!(JobKind::Export.nats_subject(), "jobs.export");
        assert_eq!(JobKind::Convert.nats_subject(), "jobs.convert");
        assert_eq!(JobKind::Thumbnail.nats_subject(), "jobs.thumbnail");
    }

    #[test]
    fn envelope_roundtrips_through_json() {
        let env = JobEnvelope::new(
            Uuid::nil(),
            JobKind::Export,
            Uuid::nil(),
            Some(Uuid::nil()),
            serde_json::json!({ "format": "png", "scale": 2 }),
        );
        let s = serde_json::to_string(&env).unwrap();
        let back: JobEnvelope = serde_json::from_str(&s).unwrap();
        assert_eq!(back, env);
    }

    #[test]
    fn envelope_tolerates_missing_optional_fields() {
        // Older producer might omit document_id / attempts entirely.
        let json = serde_json::json!({
            "id": Uuid::nil(),
            "kind": "export",
            "workspace_id": Uuid::nil(),
            "created_at": Utc::now(),
        });
        let env: JobEnvelope = serde_json::from_value(json).unwrap();
        assert_eq!(env.document_id, None);
        assert_eq!(env.attempts, 0);
        assert_eq!(env.payload, serde_json::Value::Null);
    }

    #[test]
    fn all_returns_every_variant() {
        let all = JobKind::all();
        assert_eq!(all.len(), 4);
        assert!(all.contains(&JobKind::Import));
        assert!(all.contains(&JobKind::Export));
        assert!(all.contains(&JobKind::Convert));
        assert!(all.contains(&JobKind::Thumbnail));
    }

    #[test]
    fn export_format_extension_and_content_type_are_consistent() {
        use payload::ExportFormat;
        for fmt in [
            ExportFormat::YrsBinary,
            ExportFormat::Json,
            ExportFormat::Png,
            ExportFormat::Pdf,
            ExportFormat::Svg,
            ExportFormat::Bundle,
            ExportFormat::Thumbnail,
        ] {
            assert!(!fmt.content_type().is_empty(), "{fmt:?} has content_type");
            assert!(!fmt.extension().is_empty(), "{fmt:?} has extension");
        }
    }

    #[test]
    fn export_input_and_result_roundtrip() {
        let input = payload::ExportInput::new("page-1", payload::ExportFormat::YrsBinary);
        let json = serde_json::to_string(&input).unwrap();
        let back: payload::ExportInput = serde_json::from_str(&json).unwrap();
        assert_eq!(back, input);

        let r = result::ExportResult {
            artifact: result::StoredArtifact {
                bucket: "exports".into(),
                object_key: "doc/page.yrs".into(),
                bytes: 42,
                content_type: "application/octet-stream".into(),
            },
            format: payload::ExportFormat::YrsBinary,
            page_id: "page-1".into(),
            source_revision: 7,
            scene_digest: Some("abc123".into()),
            download_url: Some("https://example.com/signed".into()),
        };
        let json = serde_json::to_string(&r).unwrap();
        let back: result::ExportResult = serde_json::from_str(&json).unwrap();
        assert_eq!(back, r);
        // Older M7.2 results omit download_url. Make sure deserialize
        // tolerates that — the field defaults to None.
        let legacy = serde_json::json!({
            "bucket": "exports",
            "object_key": "doc/page.yrs",
            "bytes": 42,
            "content_type": "application/octet-stream",
            "format": "yrs_binary",
            "page_id": "page-1",
        });
        let parsed: result::ExportResult = serde_json::from_value(legacy).unwrap();
        assert_eq!(parsed.download_url, None);
        // `#[serde(flatten)]` on `artifact` means StoredArtifact's
        // fields are top-level — assert that contract so the wire
        // shape doesn't drift.
        assert!(json.contains("\"bucket\":"));
        assert!(json.contains("\"object_key\":"));
        assert!(json.contains("\"page_id\":"));
    }

    #[test]
    fn idempotent_job_id_is_deterministic() {
        let ws = Uuid::now_v7();
        let doc = Uuid::now_v7();
        let a = idempotent_job_id(ws, Some(doc), JobKind::Export, "client-key-1");
        let b = idempotent_job_id(ws, Some(doc), JobKind::Export, "client-key-1");
        assert_eq!(a, b);
        // Changing any input changes the derived id.
        let c = idempotent_job_id(ws, Some(doc), JobKind::Export, "client-key-2");
        assert_ne!(a, c);
        let d = idempotent_job_id(ws, Some(doc), JobKind::Import, "client-key-1");
        assert_ne!(a, d);
    }

    #[test]
    fn import_input_source_bucket_is_optional() {
        let with: payload::ImportInput = serde_json::from_value(serde_json::json!({
            "source_bucket": "elsewhere",
            "source_object_key": "blob.yrs",
            "source_format": "yrs_binary",
            "page_id": "p",
        }))
        .unwrap();
        assert_eq!(with.source_bucket.as_deref(), Some("elsewhere"));
        let without: payload::ImportInput = serde_json::from_value(serde_json::json!({
            "source_object_key": "blob.yrs",
            "source_format": "yrs_binary",
            "page_id": "p",
        }))
        .unwrap();
        assert_eq!(without.source_bucket, None);
    }
}
