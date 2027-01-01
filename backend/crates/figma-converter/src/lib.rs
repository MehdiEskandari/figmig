//! M7.2 — converter library.
//!
//! The worker dispatches each [`JobKind`] to one of the methods on
//! [`Converter`]. Handlers stay thin orchestration: they deserialize
//! the typed payload, call the right `Converter` method, serialize
//! the typed result back into `job_executions.result`.
//!
//! Each method is **idempotent w.r.t. the `job_id` argument** — a
//! retry of the same job_id produces the same artifact at the same
//! storage location with the same bytes. This makes
//! at-least-once delivery from JetStream safe to combine with the
//! PG `job_executions` claim: even if the PG row is in
//! `in_progress` (a previous attempt crashed before mark_completed),
//! re-running this method overwrites the same S3 object with
//! identical content rather than producing a duplicate artifact.

#![cfg_attr(not(test), deny(clippy::unwrap_used))]

use std::sync::Arc;

use figma_crdt::S3PgDocStore;
use figma_storage::{S3Client, S3Config};
use thiserror::Error;
use uuid::Uuid;

pub mod convert;
pub mod export;
pub mod import;
pub mod thumbnail;

#[derive(Debug, Error)]
pub enum ConverterError {
    /// The payload was syntactically valid JSON but semantically
    /// invalid for this kind (missing field, bad enum, etc.) — a
    /// permanent failure. Operator must re-enqueue with corrected
    /// input.
    #[error("bad input: {0}")]
    BadInput(String),
    /// Underlying storage (S3 / PG) returned an error. Often
    /// transient — the worker maps this to `HandlerOutcome::Retry`.
    #[error("storage: {0}")]
    Storage(String),
    /// Yrs library error encoding / decoding / applying updates.
    /// Treat as permanent: the same bytes will fail again.
    #[error("yrs: {0}")]
    Yrs(String),
    /// Catch-all for anything else. Maps to `Retry` by default;
    /// the worker logs and decides based on type elsewhere.
    #[error("internal: {0}")]
    Internal(String),
}

impl ConverterError {
    /// Whether the error is worth retrying. Storage errors are
    /// usually transient (Redis hiccup, S3 5xx); BadInput / Yrs are
    /// permanent.
    #[must_use]
    pub fn is_transient(&self) -> bool {
        matches!(self, Self::Storage(_) | Self::Internal(_))
    }
}

/// Shared dependencies passed by the worker. Held by `Arc<Converter>`
/// so every handler clones a cheap reference.
pub struct Converter {
    pub s3: S3Client,
    pub s3_config: S3Config,
    pub store: Arc<S3PgDocStore>,
    pub pg: sqlx::PgPool,
}

impl Converter {
    pub fn new(
        s3: S3Client,
        s3_config: S3Config,
        store: Arc<S3PgDocStore>,
        pg: sqlx::PgPool,
    ) -> Self {
        Self {
            s3,
            s3_config,
            store,
            pg,
        }
    }
}

/// Inputs every converter method takes. Pulling these into a struct
/// keeps the call signature uniform and lets handlers thread the
/// envelope's `id` / `workspace_id` / `document_id` through one
/// argument.
#[derive(Debug, Clone, Copy)]
pub struct JobContext {
    pub job_id: Uuid,
    pub workspace_id: Uuid,
    pub document_id: Uuid,
}

/// The structural schema version this crate expects in any imported
/// manifest. Bumping this is a coordinated change with the converter
/// app (`apps/converter_app`) which emits the manifest on the other
/// side of the wire.
pub const MANIFEST_SCHEMA_VERSION: u64 = figma_domain::manifest::MANIFEST_SCHEMA_VERSION;

/// Validate the *structure* of a converter-emitted document manifest.
///
/// The manifest is the JSON envelope produced by the Python converter
/// pipeline and consumed by the viewer / worker. This function is a
/// fast sanity check that confirms the top-level shape is well-formed
/// before any downstream code tries to walk it. The contract itself
/// lives in `figma-domain` so API import and worker conversion cannot
/// silently drift apart.
///
/// Specifically it asserts:
///
/// - `schemaVersion` is present and equals [`MANIFEST_SCHEMA_VERSION`]
///   (currently `1`). Historical converter jobs that only carry the former
///   `manifestVersion` alias are accepted so persisted imports remain usable.
/// - `pages` is a JSON array.
/// - `tree` is either a JSON object or `null` (the field may be absent
///   too — we only reject a wrong type when it is present).
/// - `imageMap` is a JSON object.
/// - Scene nodes use either the current converter layout (one top-level
///   `nodes` array whose records carry `pageId`) or the older layout where
///   every page owns its own `nodes` array.
///
/// On any structural mismatch this returns `ConverterError::BadInput`
/// with the offending field path baked into the message so operators
/// reading `job_executions.result` can immediately see which key was
/// wrong. JSON syntax errors map to the same variant: this is a
/// permanent failure that re-running cannot fix.
///
/// # Examples
///
/// ```
/// use figma_converter::validate_manifest;
/// let ok = r#"{
///   "schemaVersion": 1,
///   "pages": [ { "nodes": [] } ],
///   "imageMap": {}
/// }"#;
/// assert!(validate_manifest(ok).is_ok());
/// ```
pub fn validate_manifest(manifest_json: &str) -> Result<(), ConverterError> {
    figma_domain::manifest::parse_and_validate_manifest(manifest_json)
        .map(|_| ())
        .map_err(ConverterError::BadInput)
}

/// Maximum cumulative byte length of the extracted text returned by
/// [`extract_text_from_manifest`]. Caps the result so it stays small
/// enough to fit comfortably inside a PostgreSQL `tsvector` index
/// entry (the hard limit there is ~1 MiB but the per-document
/// budget we want is much tighter to keep search index size sane).
///
/// The walker stops appending as soon as the running buffer would
/// exceed this cap and returns the truncated string. The cap is
/// expressed in **bytes**, not characters, so multibyte UTF-8 still
/// fits the storage budget; truncation always lands on a char
/// boundary because each text chunk is appended whole.
pub const MAX_TEXT_BYTES: usize = 64 * 1024;

/// Walks a manifest JSON tree extracting all `type: "TEXT"` node
/// `characters` (or `text`) field values, concatenated with single
/// newlines. Capped at 64 KB to keep the resulting tsvector index
/// entry reasonable — the cap is configurable via [`MAX_TEXT_BYTES`].
///
/// Returns an empty string if the manifest has no text or fails to
/// parse — never errors; callers can blindly UPDATE the row.
///
/// # Behavior
///
/// - Parses the input with `serde_json`. On parse failure the
///   function returns `String::new()` rather than propagating an
///   error: this lets a future backfill of
///   `documents.text_content` issue a blind `UPDATE` against every
///   row without first sanity-checking the manifest.
/// - Walks the JSON value recursively. A node is considered a text
///   node when its object form carries a `type` field whose
///   (case-insensitive) value is one of `"TEXT"`, `"TEXT_NODE"`, or
///   `"Text"`. For such nodes the walker looks for a non-empty
///   string in `characters`, then `text`, then `content` — the
///   first non-empty match wins. Empty strings are skipped so an
///   explicit `"characters": ""` falls through to `text` / `content`.
/// - Recursion descends into the `children`, `pages`, `tree`, and
///   `nodes` fields when they are arrays or objects, regardless of
///   the parent's `type`. All other fields are ignored to keep the
///   walk O(text-bearing-subtree).
/// - Whitespace is collapsed: leading/trailing whitespace on every
///   extracted chunk is trimmed, then internal runs of ASCII
///   whitespace are collapsed to a single space. Chunks that
///   collapse to empty after trimming are skipped. Chunks are
///   joined with a single `\n`.
/// - The running output is capped at [`MAX_TEXT_BYTES`] bytes. Once
///   the buffer would exceed the cap the walker returns early and
///   the remaining chunks are dropped. Truncation always lands on a
///   char boundary because each chunk is appended whole — if a
///   chunk would push the total past the cap, the chunk is not
///   appended at all.
///
/// # Examples
///
/// ```
/// use figma_converter::extract_text_from_manifest;
/// let manifest = r#"{
///   "schemaVersion": 1,
///   "pages": [
///     { "nodes": [
///       { "type": "TEXT", "characters": "Hello" },
///       { "type": "TEXT", "characters": "world" }
///     ] }
///   ]
/// }"#;
/// assert_eq!(extract_text_from_manifest(manifest), "Hello\nworld");
/// ```
#[must_use]
pub fn extract_text_from_manifest(manifest_json: &str) -> String {
    let Ok(value) = serde_json::from_str::<serde_json::Value>(manifest_json) else {
        return String::new();
    };

    let mut buf = String::new();
    walk_text(&value, &mut buf);
    buf
}

/// Recursive worker for [`extract_text_from_manifest`]. Appends any
/// text found at or beneath `value` into `buf`. Returns `true` when
/// the byte cap has been reached and further recursion should stop.
fn walk_text(value: &serde_json::Value, buf: &mut String) -> bool {
    if buf.len() >= MAX_TEXT_BYTES {
        return true;
    }
    match value {
        serde_json::Value::Object(map) => {
            // If this node looks like a TEXT node, pull its characters
            // / text / content field first. We do this before
            // recursing so the natural document order roughly
            // matches the extracted order.
            if is_text_node(map) {
                if let Some(chunk) = pick_text_chunk(map) {
                    if append_chunk(buf, &chunk) {
                        return true;
                    }
                }
            }
            // Recurse into the known container fields. Anything
            // else (geometry, style, etc.) is skipped — this keeps
            // the walk roughly O(text-bearing subtree).
            for key in ["children", "pages", "tree", "nodes"] {
                if let Some(child) = map.get(key) {
                    if walk_text(child, buf) {
                        return true;
                    }
                }
            }
        }
        serde_json::Value::Array(items) => {
            for item in items {
                if walk_text(item, buf) {
                    return true;
                }
            }
        }
        _ => {}
    }
    false
}

/// Does this object's `type` field name it as a text node?
fn is_text_node(map: &serde_json::Map<String, serde_json::Value>) -> bool {
    let Some(t) = map.get("type").and_then(|v| v.as_str()) else {
        return false;
    };
    // Case-insensitive match against the common variants emitted by
    // the upstream converter and various Figma export shapes.
    let lower = t.to_ascii_lowercase();
    matches!(lower.as_str(), "text" | "text_node")
}

/// Pull the first non-empty string out of `characters` → `text` →
/// `content`. Returns `None` if none of the three carries content.
fn pick_text_chunk(map: &serde_json::Map<String, serde_json::Value>) -> Option<String> {
    for key in ["characters", "text", "content"] {
        if let Some(s) = map.get(key).and_then(|v| v.as_str()) {
            let normalized = normalize_whitespace(s);
            if !normalized.is_empty() {
                return Some(normalized);
            }
        }
    }
    None
}

/// Trim ends and collapse internal whitespace runs to a single space.
/// Matches the lightweight normalization tsvector indexing wants.
fn normalize_whitespace(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut prev_ws = false;
    for ch in s.trim().chars() {
        if ch.is_whitespace() {
            if !prev_ws {
                out.push(' ');
                prev_ws = true;
            }
        } else {
            out.push(ch);
            prev_ws = false;
        }
    }
    out
}

/// Append a normalized chunk to `buf`, prefixing it with `\n` when
/// the buffer is non-empty. Returns `true` when appending would
/// exceed [`MAX_TEXT_BYTES`] — in that case the chunk is dropped
/// and the caller should stop walking.
fn append_chunk(buf: &mut String, chunk: &str) -> bool {
    let sep_len = if buf.is_empty() { 0 } else { 1 };
    if buf.len() + sep_len + chunk.len() > MAX_TEXT_BYTES {
        return true;
    }
    if sep_len == 1 {
        buf.push('\n');
    }
    buf.push_str(chunk);
    buf.len() >= MAX_TEXT_BYTES
}

#[cfg(test)]
mod manifest_tests {
    use super::*;

    /// Happy path: a tiny minimal manifest with every required field
    /// (and a present-but-null `tree`) must pass.
    #[test]
    fn validate_manifest_accepts_minimal_manifest() {
        let json = r#"{
            "schemaVersion": 1,
            "pages": [ { "id": "page-1", "topLevelIds": [] } ],
            "nodes": [],
            "tree": null,
            "imageMap": {}
        }"#;
        assert!(validate_manifest(json).is_ok());
    }

    /// `tree` may also be a JSON object, and may be omitted entirely.
    #[test]
    fn validate_manifest_accepts_tree_as_object_or_absent() {
        let with_object = r#"{
            "schemaVersion": 1,
            "pages": [ { "id": "page-1" } ],
            "nodes": [],
            "tree": { "root": "x" },
            "imageMap": {}
        }"#;
        assert!(validate_manifest(with_object).is_ok());

        let without_tree = r#"{
            "schemaVersion": 1,
            "pages": [ { "id": "page-1" } ],
            "nodes": [],
            "imageMap": {}
        }"#;
        assert!(validate_manifest(without_tree).is_ok());
    }

    #[test]
    fn validate_manifest_accepts_legacy_version_and_page_owned_nodes() {
        let json = r#"{
            "manifestVersion": 1,
            "pages": [ { "id": "page-1", "nodes": [] } ],
            "imageMap": {}
        }"#;
        assert!(validate_manifest(json).is_ok());
    }

    #[test]
    fn validate_manifest_rejects_missing_schema_version() {
        let json = r#"{
            "pages": [ { "id": "page-1" } ],
            "nodes": [],
            "imageMap": {}
        }"#;
        let err = validate_manifest(json).expect_err("must fail");
        let msg = err.to_string();
        assert!(msg.contains("schemaVersion"), "msg was: {msg}");
    }

    #[test]
    fn validate_manifest_rejects_wrong_schema_version() {
        let json = r#"{
            "schemaVersion": 2,
            "pages": [ { "id": "page-1" } ],
            "nodes": [],
            "imageMap": {}
        }"#;
        let err = validate_manifest(json).expect_err("must fail");
        let msg = err.to_string();
        assert!(msg.contains("schemaVersion"), "msg was: {msg}");
        assert!(msg.contains("1"), "msg was: {msg}");
        assert!(msg.contains('2'), "msg was: {msg}");
    }

    #[test]
    fn validate_manifest_rejects_non_integer_schema_version() {
        let json = r#"{
            "schemaVersion": "1",
            "pages": [ { "id": "page-1" } ],
            "nodes": [],
            "imageMap": {}
        }"#;
        let err = validate_manifest(json).expect_err("must fail");
        assert!(err.to_string().contains("schemaVersion"));
    }

    #[test]
    fn validate_manifest_rejects_pages_not_array() {
        let json = r#"{
            "schemaVersion": 1,
            "pages": "not-an-array",
            "imageMap": {}
        }"#;
        let err = validate_manifest(json).expect_err("must fail");
        let msg = err.to_string();
        assert!(msg.contains("pages"), "msg was: {msg}");
        assert!(msg.contains("array"), "msg was: {msg}");
    }

    #[test]
    fn validate_manifest_rejects_manifest_without_any_node_collection() {
        let json = r#"{
            "schemaVersion": 1,
            "pages": [ { "name": "p" } ],
            "imageMap": {}
        }"#;
        let err = validate_manifest(json).expect_err("must fail");
        let msg = err.to_string();
        assert!(msg.contains("nodes"), "msg was: {msg}");
    }

    #[test]
    fn validate_manifest_rejects_missing_image_map() {
        let json = r#"{
            "schemaVersion": 1,
            "pages": [ { "id": "page-1" } ],
            "nodes": []
        }"#;
        let err = validate_manifest(json).expect_err("must fail");
        assert!(err.to_string().contains("imageMap"));
    }

    #[test]
    fn validate_manifest_rejects_non_object_image_map() {
        let json = r#"{
            "schemaVersion": 1,
            "pages": [ { "id": "page-1" } ],
            "nodes": [],
            "imageMap": []
        }"#;
        let err = validate_manifest(json).expect_err("must fail");
        let msg = err.to_string();
        assert!(msg.contains("imageMap"), "msg was: {msg}");
        assert!(msg.contains("object"), "msg was: {msg}");
    }

    #[test]
    fn validate_manifest_rejects_non_object_tree() {
        let json = r#"{
            "schemaVersion": 1,
            "pages": [ { "id": "page-1" } ],
            "nodes": [],
            "tree": [],
            "imageMap": {}
        }"#;
        let err = validate_manifest(json).expect_err("must fail");
        let msg = err.to_string();
        assert!(msg.contains("tree"), "msg was: {msg}");
    }

    #[test]
    fn validate_manifest_rejects_invalid_json() {
        let err = validate_manifest("{ not json").expect_err("must fail");
        assert!(err.to_string().contains("not valid JSON"));
    }

    #[test]
    fn validate_manifest_rejects_non_object_root() {
        let err = validate_manifest("[]").expect_err("must fail");
        let msg = err.to_string();
        assert!(msg.contains("root"), "msg was: {msg}");
        assert!(msg.contains("array"), "msg was: {msg}");
    }

    /// All `validate_manifest` failures are permanent `BadInput`
    /// errors — never transient. The worker relies on this to short-
    /// circuit retries on manifest issues.
    #[test]
    fn validate_manifest_errors_are_permanent() {
        let err = validate_manifest("{}").expect_err("must fail");
        assert!(!err.is_transient());
        assert!(matches!(err, ConverterError::BadInput(_)));
    }
}

#[cfg(test)]
mod extract_text_tests {
    use super::*;

    /// Empty input string parses as an error and yields "".
    #[test]
    fn empty_input_returns_empty() {
        assert_eq!(extract_text_from_manifest(""), "");
    }

    /// Malformed JSON must never panic; it must yield "" so the
    /// future backfill can blindly UPDATE every row regardless of
    /// manifest health.
    #[test]
    fn invalid_json_returns_empty() {
        assert_eq!(extract_text_from_manifest("{ not json"), "");
        assert_eq!(extract_text_from_manifest("not json at all"), "");
        assert_eq!(extract_text_from_manifest("[1, 2"), "");
    }

    /// A flat document with three sibling TEXT nodes returns all
    /// three concatenated by single newlines, in document order.
    #[test]
    fn flat_doc_with_three_text_nodes_concatenates_all() {
        let json = r#"{
            "nodes": [
                { "type": "TEXT", "characters": "alpha" },
                { "type": "TEXT", "characters": "beta" },
                { "type": "TEXT", "characters": "gamma" }
            ]
        }"#;
        assert_eq!(extract_text_from_manifest(json), "alpha\nbeta\ngamma");
    }

    /// Deeply nested TEXT nodes under arbitrary `children` / `pages`
    /// hierarchy must still be reached.
    #[test]
    fn nested_children_walks_recursively() {
        let json = r#"{
            "pages": [
                {
                    "nodes": [
                        {
                            "type": "FRAME",
                            "children": [
                                { "type": "TEXT", "characters": "outer" },
                                {
                                    "type": "GROUP",
                                    "children": [
                                        { "type": "TEXT", "characters": "inner-1" },
                                        {
                                            "type": "FRAME",
                                            "children": [
                                                { "type": "TEXT", "characters": "inner-2" }
                                            ]
                                        }
                                    ]
                                }
                            ]
                        }
                    ]
                }
            ]
        }"#;
        assert_eq!(extract_text_from_manifest(json), "outer\ninner-1\ninner-2");
    }

    /// A document mixing TEXT with FRAME / RECTANGLE / GROUP nodes
    /// must only extract the TEXT characters; sibling node types
    /// are ignored even when they carry a `characters` field of
    /// their own.
    #[test]
    fn mixed_node_types_only_extracts_text() {
        let json = r#"{
            "nodes": [
                { "type": "FRAME", "characters": "ignored-frame" },
                { "type": "RECTANGLE", "name": "rect" },
                { "type": "TEXT", "characters": "kept" },
                {
                    "type": "GROUP",
                    "children": [
                        { "type": "VECTOR", "characters": "ignored-vector" },
                        { "type": "TEXT", "characters": "also-kept" }
                    ]
                }
            ]
        }"#;
        assert_eq!(extract_text_from_manifest(json), "kept\nalso-kept");
    }

    /// When the document carries more text than the byte cap, the
    /// walker must stop short and return the truncated buffer
    /// without exceeding [`MAX_TEXT_BYTES`].
    #[test]
    fn hits_cap_returns_truncated() {
        // Build ~200 KB of text — enough to blow past the 64 KB cap.
        let chunk = "x".repeat(1024); // 1 KB per node
        let mut nodes = String::new();
        for _ in 0..200 {
            if !nodes.is_empty() {
                nodes.push(',');
            }
            nodes.push_str(&format!(r#"{{"type":"TEXT","characters":"{chunk}"}}"#));
        }
        let json = format!(r#"{{"nodes":[{nodes}]}}"#);
        let out = extract_text_from_manifest(&json);
        assert!(
            out.len() <= MAX_TEXT_BYTES,
            "result {} exceeded cap {}",
            out.len(),
            MAX_TEXT_BYTES
        );
        // We should have collected *most* of the cap — proves the
        // walker actually ran, didn't bail at the first node.
        assert!(
            out.len() > MAX_TEXT_BYTES - 2048,
            "result was suspiciously short: {} bytes",
            out.len()
        );
    }

    /// `text` and `content` fall back when `characters` is missing
    /// or empty. Confirms the field-precedence rule documented on
    /// [`extract_text_from_manifest`].
    #[test]
    fn falls_back_to_text_and_content_fields() {
        let json = r#"{
            "nodes": [
                { "type": "TEXT", "text": "from-text" },
                { "type": "TEXT", "content": "from-content" },
                { "type": "TEXT", "characters": "", "text": "fallback-when-empty" },
                { "type": "text", "characters": "lowercase-type" },
                { "type": "TEXT_NODE", "characters": "text-node-variant" }
            ]
        }"#;
        assert_eq!(
            extract_text_from_manifest(json),
            "from-text\nfrom-content\nfallback-when-empty\nlowercase-type\ntext-node-variant"
        );
    }

    /// Whitespace inside characters is collapsed: leading/trailing
    /// is trimmed and internal runs collapse to a single space.
    /// Chunks that collapse to empty are dropped entirely.
    #[test]
    fn collapses_whitespace_and_drops_empty_chunks() {
        let json = r#"{
            "nodes": [
                { "type": "TEXT", "characters": "  hello   world  " },
                { "type": "TEXT", "characters": "   " },
                { "type": "TEXT", "characters": "\n\nlines\tand\ttabs\n" }
            ]
        }"#;
        assert_eq!(
            extract_text_from_manifest(json),
            "hello world\nlines and tabs"
        );
    }

    /// A manifest with no text nodes at all returns the empty
    /// string — confirms the no-text fast path mirrors the
    /// parse-error fast path.
    #[test]
    fn no_text_nodes_returns_empty() {
        let json = r#"{
            "nodes": [
                { "type": "FRAME", "name": "f" },
                { "type": "RECTANGLE", "name": "r" }
            ]
        }"#;
        assert_eq!(extract_text_from_manifest(json), "");
    }
}
