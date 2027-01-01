//! Document metadata CRUD. Document content (Yrs subdocs) lands in M3.

use std::time::Duration;

use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;
use base64::Engine as _;
use chrono::{DateTime, Utc};
use figma_domain::documents::{effective_doc_role, DocRole};
use figma_domain::manifest::{manifest_exceeds_size_limit, MAX_MANIFEST_BYTES};
use figma_domain::tenancy::WorkspaceRole;
use figma_protocol::realtime::DocEventPayload;
use figma_protocol::rest::{
    AddTagRequest, BulkDocumentIdsRequest, BulkMoveRequest, BulkMoveResponse, BulkPurgeResponse,
    BulkRestoreResponse, BulkTrashResponse, CreateDocumentRequest, CreateNamedVersionRequest,
    DocumentAssetUploadResponse, DocumentResponse, DocumentVersionEntry,
    DocumentVersionPreviewPage, DocumentVersionPreviewResponse, DocumentVersionsResponse,
    DocumentsListResponse, ForkDocumentRequest, ImportDocumentRequest, RealtimeSessionResponse,
    ResolveDocumentAssetsRequest, ResolveDocumentAssetsResponse, ResolvedDocumentAsset,
    RestoreVersionRequest, RestoreVersionResponse, TagSummary, TransferDocumentRequest,
    UpdateDocumentRequest, UpdateNamedVersionRequest, ViewerEntry, ViewersResponse,
    WorkspaceTagsResponse,
};
use figma_storage::presence;
use figma_storage::PgPool;
use serde::Deserialize;
use sqlx::Row;
use uuid::Uuid;

use crate::error::ApiError;
use crate::middleware::{check_user_rate_limit, AuthClaims};
use crate::permissions::{find_workspace_role, require_document_role, require_workspace_role};
use crate::plan_limits;
use crate::realtime_event_outbox::{enqueue_document_event, publish_document_event_fast_path};
use crate::state::AppState;

const DEFAULT_LIST_LIMIT: i64 = 50;
const MAX_LIST_LIMIT: i64 = 200;
const DEFAULT_STORAGE_BUCKET: &str = "figma-docs";
const IMPORT_MANIFEST_TIMEOUT: Duration = Duration::from_secs(30);

#[derive(Debug, Deserialize)]
pub struct ListQuery {
    pub workspace: Option<Uuid>,
    pub project: Option<Uuid>,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
    /// Opaque cursor from a previous `next_cursor`. When present, the
    /// listing continues *after* the (updated_at, id) pair encoded
    /// in the cursor instead of paging via `offset`. Bad cursors
    /// surface as 400 via `cursor::decode_cursor`. Mutually
    /// orthogonal to `offset`: clients pick one strategy or the
    /// other; passing both lets `cursor` win because it's strictly
    /// more precise.
    #[serde(default)]
    pub cursor: Option<String>,
    /// `?drafts=true` filters to documents with `project_id IS NULL`
    /// — the sidebar "Drafts" view in the files page. Mutually
    /// exclusive with an explicit `project`.
    #[serde(default)]
    pub drafts: bool,
    /// `?trash=true` returns soft-deleted documents (`deleted_at IS
    /// NOT NULL`) instead of the live set. Sidebar "Trash" view.
    #[serde(default)]
    pub trash: bool,
    /// `?query=foo` matches against document names case-
    /// insensitively. ILIKE with a trailing wildcard; the existing
    /// indexes already cover (workspace_id, updated_at DESC) so the
    /// extra predicate runs in-memory on the filtered rows.
    #[serde(default)]
    pub query: Option<String>,
    /// `?shared_with_me=true` (M13.19) returns documents the caller
    /// has an ACL row on but does not own — i.e. files shared TO
    /// them. When no workspace/organization is passed, this lists
    /// direct ACL shares across every accessible workspace.
    #[serde(default)]
    pub shared_with_me: bool,
    /// `?recent=true` returns documents this caller opened before,
    /// ordered by caller-specific viewed time. It can be used without
    /// workspace/organization for the files home Recents tab.
    #[serde(default)]
    pub recent: bool,
    /// `?organization=<uuid>` (M14.x) filters cross-workspace —
    /// returns every doc whose workspace lives under this org and
    /// the caller is a workspace viewer+ of. Mutually exclusive
    /// with `workspace` (the caller passes one or the other).
    #[serde(default)]
    pub organization: Option<Uuid>,
    /// `?tag=foo` filters the listing to documents carrying that
    /// tag. Single-tag only for now — same alphabet as the
    /// `validate_tag` enforcer (lowercase ASCII letters, digits,
    /// hyphen, underscore; 1–32 chars). TODO: future could accept
    /// `?tags=a,b` for AND-style multi-tag filtering once the
    /// frontend grows multi-select chips.
    #[serde(default)]
    pub tag: Option<String>,
    /// `?owner=me` narrows the listing to docs owned by the caller
    /// (`d.owner_user_id = caller_id`). Only the literal string
    /// `"me"` is accepted today — any other value 400s — but the
    /// shape leaves room for future `?owner=<uuid>` semantics
    /// (an admin pulling another user's docs) without breaking
    /// existing clients. Combines with every other filter
    /// (search/tag/drafts/trash/etc.).
    #[serde(default)]
    pub owner: Option<String>,
    /// `?kind=design|board` narrows the listing to one document
    /// kind. Defaults to no-filter (returns every kind) so legacy
    /// clients keep seeing the full file list. Backed by the
    /// `documents_workspace_kind_idx` index from migration 0035.
    #[serde(default)]
    pub kind: Option<String>,
    /// `?content=foo` — full-text search across the BODY of the
    /// document (text harvested from layers/snapshots), not the
    /// filename. Combines AND-style with `?query=` so callers can
    /// narrow by both name and content in a single request.
    ///
    /// Sanitised identically to `?query=` via
    /// [`build_prefix_tsquery`]: whitespace-split, tsquery-special
    /// chars stripped, each token suffixed with `:*` for prefix
    /// matching, joined with `&`. Caps at 64 chars to keep the
    /// scan bounded. Backed by `documents_text_content_fts_idx`
    /// from migration 0042.
    ///
    /// NOTE: `documents.text_content` is populated by a future
    /// worker pass that walks document_snapshots — until that
    /// ships, every row's `text_content` is NULL and the
    /// content-fts predicate matches nothing. A search that
    /// combines `?query=` and `?content=` will therefore return
    /// empty until the worker lands; a search using only `?content=`
    /// will too. This gap is intentional for the API-layer ship.
    #[serde(default)]
    pub content: Option<String>,
}

/// Cap on `?content=` and (implicitly) `?query=` prefix-search
/// input. Matches the soft limit we want on tsquery scans —
/// 64 chars is enough room for "first lastname middle" type
/// searches without letting a 4 KB blob hit `to_tsquery`.
const MAX_SEARCH_INPUT_CHARS: usize = 64;

pub async fn create_document(
    State(state): State<AppState>,
    claims: AuthClaims,
    Json(req): Json<CreateDocumentRequest>,
) -> Result<(StatusCode, Json<DocumentResponse>), ApiError> {
    let user_id = claims.user_id()?;
    crate::middleware::require_scope(&claims, "docs:write")?;
    // M14.x: `draft` documents are personal-space — exempt from
    // both the editor-role check (any signed-in user can create
    // one) and the workspace plan cap (drafts don't count toward
    // the Free-tier ceiling). Matches Figma's "click Design from
    // Drafts always works" pattern. Caller must still own a
    // valid (any-role) membership in the workspace so we have
    // somewhere to anchor the row.
    if req.draft {
        let role =
            crate::permissions::find_workspace_role(&state.pg, user_id, req.workspace_id).await?;
        if role.is_none() {
            return Err(ApiError::Forbidden);
        }
    } else {
        require_workspace_role(&state.pg, user_id, req.workspace_id, WorkspaceRole::Editor).await?;
        plan_limits::check_document_create(&state.pg, req.workspace_id).await?;
    }
    let name = req.name.trim();
    if name.is_empty() {
        return Err(ApiError::BadRequest("name must not be empty".to_owned()));
    }
    // Kind defaults to "design" so pre-M0+ clients that don't yet
    // know about boards keep working. Anything outside the
    // {"design","board"} allow-list 400s before the INSERT so the
    // CHECK constraint never has to reject the row.
    let kind = normalize_document_kind(req.kind.as_deref())?;
    // If a project was supplied, validate it belongs to the workspace.
    if let Some(project_id) = req.project_id {
        let project_ws = sqlx::query!(
            r#"SELECT workspace_id FROM projects WHERE id = $1 AND deleted_at IS NULL"#,
            project_id
        )
        .fetch_optional(&state.pg)
        .await?;
        let Some(project_ws) = project_ws else {
            return Err(ApiError::BadRequest("project not found".to_owned()));
        };
        if project_ws.workspace_id != req.workspace_id {
            return Err(ApiError::BadRequest(
                "project belongs to a different workspace".to_owned(),
            ));
        }
    }
    let row = repo::create_with_kind(
        &state.pg,
        req.workspace_id,
        req.project_id,
        name,
        user_id,
        kind,
    )
    .await?;
    if let Err(e) = crate::audit::record(
        &state.pg,
        state.nats.as_ref(),
        req.workspace_id,
        Some(user_id),
        "document.created",
        "document",
        Some(row.id),
        Some(&format!("name={} kind={}", name, kind)),
    )
    .await
    {
        tracing::warn!(error = ?e, "audit log write failed");
    }
    Ok((
        StatusCode::CREATED,
        Json(into_dto(row, Some(DocRole::Owner))),
    ))
}

/// `POST /v1/documents/import` — manifest ingestion path. Creates a
/// document row exactly like [`create_document`] but first fetches
/// and validates the converter manifest. API import and worker export
/// use the same `figma-domain` wire contract, preventing malformed or
/// incompatible scene data from entering the durable catalogue.
pub async fn import_document(
    State(state): State<AppState>,
    claims: AuthClaims,
    Json(req): Json<ImportDocumentRequest>,
) -> Result<(StatusCode, Json<DocumentResponse>), ApiError> {
    let user_id = claims.user_id()?;
    // Per-user import throttle — manifest imports kick off background
    // converter work, so the per-minute ceiling is intentionally low.
    check_user_rate_limit(&state.redis, user_id, "import_document", 3, 15).await?;
    if req.draft {
        if req.project_id.is_some() {
            return Err(ApiError::BadRequest(
                "draft imports cannot target a project".to_owned(),
            ));
        }
        let role =
            crate::permissions::find_workspace_role(&state.pg, user_id, req.workspace_id).await?;
        if role.is_none() {
            return Err(ApiError::Forbidden);
        }
    } else {
        require_workspace_role(&state.pg, user_id, req.workspace_id, WorkspaceRole::Editor).await?;
        plan_limits::check_document_create(&state.pg, req.workspace_id).await?;
    }
    let name = req.name.trim();
    if name.is_empty() {
        return Err(ApiError::BadRequest("name must not be empty".to_owned()));
    }
    let manifest_url = parse_http_url(req.manifest_url.trim(), "manifest_url")?;
    crate::job_assets::require_import_job_claim(&state, user_id, &manifest_url).await?;
    let manifest = fetch_validated_manifest(&manifest_url).await?;
    let thumbnail_url =
        resolve_import_thumbnail(&manifest, &manifest_url, req.thumbnail_url.as_deref())?;
    if let Some(thumbnail_url) = thumbnail_url.as_deref() {
        let thumbnail_url = parse_http_url(thumbnail_url, "thumbnail_url")?;
        crate::job_assets::require_import_job_claim(&state, user_id, &thumbnail_url).await?;
    }
    if let Some(project_id) = req.project_id {
        let project_ws = sqlx::query!(
            r#"SELECT workspace_id FROM projects WHERE id = $1 AND deleted_at IS NULL"#,
            project_id
        )
        .fetch_optional(&state.pg)
        .await?;
        let Some(project_ws) = project_ws else {
            return Err(ApiError::BadRequest("project not found".to_owned()));
        };
        if project_ws.workspace_id != req.workspace_id {
            return Err(ApiError::BadRequest(
                "project belongs to a different workspace".to_owned(),
            ));
        }
    }
    let row = repo::create_with_manifest(
        &state.pg,
        req.workspace_id,
        req.project_id,
        name,
        user_id,
        Some(manifest_url.as_str()),
        thumbnail_url.as_deref(),
    )
    .await?;
    if let Err(e) = crate::audit::record(
        &state.pg,
        state.nats.as_ref(),
        req.workspace_id,
        Some(user_id),
        "document.imported",
        "document",
        Some(row.id),
        None,
    )
    .await
    {
        tracing::warn!(error = ?e, "audit log write failed");
    }
    Ok((
        StatusCode::CREATED,
        Json(into_dto(row, Some(DocRole::Owner))),
    ))
}

fn parse_http_url(raw: &str, field: &str) -> Result<reqwest::Url, ApiError> {
    let url = reqwest::Url::parse(raw).map_err(|error| {
        ApiError::BadRequest(format!("{field} must be an absolute URL: {error}"))
    })?;
    if !matches!(url.scheme(), "http" | "https") {
        return Err(ApiError::BadRequest(format!(
            "{field} must be an absolute http(s) URL"
        )));
    }
    Ok(url)
}

async fn fetch_validated_manifest(url: &reqwest::Url) -> Result<serde_json::Value, ApiError> {
    let client = reqwest::Client::builder()
        .timeout(IMPORT_MANIFEST_TIMEOUT)
        .redirect(reqwest::redirect::Policy::limited(5))
        .build()
        .map_err(|error| {
            ApiError::ServiceUnavailable(format!("build manifest HTTP client: {error}"))
        })?;
    // Production `/jobs` is protected by an edge auth_request and is not a
    // public object store. The API is the trusted importer, so converter-backed
    // manifests are fetched over the private application network. The public
    // URL remains what is stored on the document and returned to browsers.
    let fetch_url = internal_converter_job_url(url)?;
    let mut response = client
        .get(fetch_url)
        .send()
        .await
        .map_err(|error| ApiError::BadRequest(format!("fetch manifest: {error}")))?;
    if !response.status().is_success() {
        return Err(ApiError::BadRequest(format!(
            "fetch manifest: HTTP {}",
            response.status()
        )));
    }
    if response
        .content_length()
        .is_some_and(manifest_exceeds_size_limit)
    {
        return Err(ApiError::BadRequest(format!(
            "manifest exceeds {} bytes",
            MAX_MANIFEST_BYTES
        )));
    }

    // The body remains bounded even when Content-Length is absent or false.
    // Parsing still materializes the complete JSON Value, so this technical
    // ceiling must remain explicit despite the separate 30-second fetch limit.
    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|error| ApiError::BadRequest(format!("read manifest: {error}")))?
    {
        let next_len = bytes
            .len()
            .checked_add(chunk.len())
            .ok_or_else(|| ApiError::BadRequest("manifest size overflow".to_owned()))?;
        if manifest_exceeds_size_limit(next_len as u64) {
            return Err(ApiError::BadRequest(format!(
                "manifest exceeds {} bytes",
                MAX_MANIFEST_BYTES
            )));
        }
        bytes.extend_from_slice(&chunk);
    }
    let body = std::str::from_utf8(&bytes)
        .map_err(|error| ApiError::BadRequest(format!("manifest must be UTF-8 JSON: {error}")))?;
    figma_domain::manifest::parse_and_validate_manifest(body)
        .map_err(|error| ApiError::BadRequest(format!("invalid manifest: {error}")))
}

fn internal_converter_job_url(url: &reqwest::Url) -> Result<reqwest::Url, ApiError> {
    if !url.path().starts_with("/jobs/") {
        return Ok(url.clone());
    }
    let Ok(base) = std::env::var("FIGMIG_CONVERTER_INTERNAL_BASE_URL") else {
        return Ok(url.clone());
    };
    let mut internal = reqwest::Url::parse(base.trim()).map_err(|error| {
        ApiError::ServiceUnavailable(format!(
            "FIGMIG_CONVERTER_INTERNAL_BASE_URL is invalid: {error}"
        ))
    })?;
    if !matches!(internal.scheme(), "http" | "https") || internal.host_str().is_none() {
        return Err(ApiError::ServiceUnavailable(
            "FIGMIG_CONVERTER_INTERNAL_BASE_URL must be absolute http(s)".into(),
        ));
    }
    internal.set_path(url.path());
    internal.set_query(url.query());
    internal.set_fragment(None);
    Ok(internal)
}

fn resolve_import_thumbnail(
    manifest: &serde_json::Value,
    manifest_url: &reqwest::Url,
    requested: Option<&str>,
) -> Result<Option<String>, ApiError> {
    let candidate = requested
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_owned)
        .or_else(|| {
            manifest
                .get("thumbnailUrl")
                .and_then(serde_json::Value::as_str)
                .or_else(|| {
                    manifest
                        .get("preview")
                        .and_then(|preview| preview.get("thumbnailUrl"))
                        .and_then(serde_json::Value::as_str)
                })
                .map(str::to_owned)
        });
    let Some(candidate) = candidate else {
        return Ok(None);
    };

    let url = reqwest::Url::parse(&candidate)
        .or_else(|_| manifest_url.join(&candidate))
        .map_err(|error| {
            ApiError::BadRequest(format!("thumbnail_url is not a valid URL: {error}"))
        })?;
    if !matches!(url.scheme(), "http" | "https") {
        return Err(ApiError::BadRequest(
            "thumbnail_url must resolve to an absolute http(s) URL".to_owned(),
        ));
    }
    Ok(Some(url.to_string()))
}

pub async fn list_documents(
    State(state): State<AppState>,
    claims: AuthClaims,
    Query(q): Query<ListQuery>,
) -> Result<Json<DocumentsListResponse>, ApiError> {
    let user_id = claims.user_id()?;
    crate::middleware::require_scope(&claims, "docs:read")?;
    let limit = q
        .limit
        .unwrap_or(DEFAULT_LIST_LIMIT)
        .clamp(1, MAX_LIST_LIMIT);
    let offset = q.offset.unwrap_or(0).max(0);
    // Decode the opaque cursor up-front so a malformed cursor 400s
    // before we ever touch the DB. The `(updated_at, id)` composite
    // mirrors the ORDER BY tail so paging is stable across ties.
    let cursor = match q.cursor.as_deref() {
        Some(s) => Some(crate::cursor::decode_cursor(s)?),
        None => None,
    };
    // Validate `?tag=` against the same alphabet `validate_tag`
    // enforces on attach/detach, so a malformed value 400s before
    // we ever touch the DB. Empty / whitespace-only values are
    // treated as "no filter" so a stray `?tag=` doesn't fight the
    // caller.
    let tag_filter = match q.tag.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(raw) => Some(validate_tag(raw)?),
        None => None,
    };
    // `?owner=me` is the only legal value today. Anything else
    // 400s before we touch the DB; an empty/whitespace value is
    // treated as "no filter" so a stray `?owner=` doesn't fight
    // the caller. When set, the SQL gets an extra
    // `d.owner_user_id = $caller_id` predicate so the listing is
    // narrowed to documents the caller owns.
    let owner_is_me = match q.owner.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some("me") => true,
        Some(_) => {
            return Err(ApiError::BadRequest("owner must be 'me'".to_owned()));
        }
        None => false,
    };
    // `?kind=design|board` — when present, validate before we
    // touch the DB so a typo 400s cleanly. Absent / empty value
    // means "no filter": legacy clients keep seeing every kind.
    let kind_filter: Option<&'static str> =
        match q.kind.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            Some(raw) => Some(normalize_document_kind(Some(raw))?),
            None => None,
        };
    // `?content=foo` — name-search's sibling, scoped to the body
    // text harvested from snapshots. Sanitised exactly like
    // `?query=`: trim, cap at MAX_SEARCH_INPUT_CHARS, then push
    // through `build_prefix_tsquery` so multi-word input becomes
    // `tok1:* & tok2:*`. Empty / whitespace-only / sanitised-to-
    // empty values are treated as "no filter" (None) so the SQL
    // can short-circuit. Combined with `?query=` via AND in the
    // SELECT.
    let content_fts_query: Option<String> = match q
        .content
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        Some(raw) => {
            if raw.chars().count() > MAX_SEARCH_INPUT_CHARS {
                return Err(ApiError::BadRequest(format!(
                    "content must be at most {} characters",
                    MAX_SEARCH_INPUT_CHARS
                )));
            }
            build_prefix_tsquery(raw)
        }
        None => None,
    };

    // M14.x: cross-workspace mode. `?organization=<uuid>` returns
    // docs from every workspace under that org that the caller is
    // a member of (viewer+). No `workspace=` required.
    if let Some(org_id) = q.organization {
        let documents = repo::list_for_org(
            &state.pg,
            org_id,
            user_id,
            q.drafts,
            q.trash,
            q.query.as_deref().map(str::trim).filter(|s| !s.is_empty()),
            q.shared_with_me,
            limit,
            offset,
            cursor,
            tag_filter.as_deref(),
            owner_is_me,
            kind_filter,
            content_fts_query.as_deref(),
        )
        .await?;
        // Cursor-mode pagination is purely additive — we still emit
        // `next_offset` for legacy clients. `next_cursor` rides on
        // the trailing row's (updated_at, id) and is only minted
        // when `list_for_org` returned a full page (the +1 trick is
        // applied inside the repo helper).
        let next_offset = if (documents.len() as i64) == limit {
            Some(offset + limit)
        } else {
            None
        };
        let next_cursor = documents
            .last()
            .filter(|_| (documents.len() as i64) == limit)
            .map(|d| crate::cursor::encode_cursor(d.updated_at, d.id));
        return Ok(Json(DocumentsListResponse {
            documents,
            next_offset,
            next_cursor,
        }));
    }

    if q.workspace.is_none() && (q.recent || q.shared_with_me) {
        let documents = repo::list_accessible(
            &state.pg,
            user_id,
            q.drafts,
            q.trash,
            q.project,
            q.query.as_deref().map(str::trim).filter(|s| !s.is_empty()),
            q.shared_with_me,
            q.recent,
            limit,
            offset,
            cursor,
            tag_filter.as_deref(),
            owner_is_me,
            kind_filter,
            content_fts_query.as_deref(),
        )
        .await?;
        let next_offset = if (documents.len() as i64) == limit {
            Some(offset + limit)
        } else {
            None
        };
        let next_cursor = documents
            .last()
            .filter(|_| (documents.len() as i64) == limit)
            .map(|d| {
                let cursor_ts = if q.recent {
                    d.last_viewed_at.unwrap_or(d.updated_at)
                } else {
                    d.updated_at
                };
                crate::cursor::encode_cursor(cursor_ts, d.id)
            });
        return Ok(Json(DocumentsListResponse {
            documents,
            next_offset,
            next_cursor,
        }));
    }

    let workspace_id = q.workspace.ok_or_else(|| {
        ApiError::BadRequest("workspace or organization query parameter is required".to_owned())
    })?;
    // M13.19: shared_with_me lists docs the caller has an ACL row
    // on without requiring workspace membership — explicit invites
    // grant the privilege. For every other view the caller must be
    // at least a workspace Viewer.
    let workspace_role = if q.shared_with_me {
        find_workspace_role(&state.pg, user_id, workspace_id).await?
    } else {
        Some(require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Viewer).await?)
    };
    let filter = repo::ListFilter {
        workspace_id,
        project: q.project,
        drafts_only: q.drafts,
        trash: q.trash,
        query: q.query.as_deref().map(str::trim).filter(|s| !s.is_empty()),
        shared_with_me: q.shared_with_me,
        user_id,
        limit,
        offset,
        cursor,
        tag: tag_filter.as_deref(),
        owner_is_me,
        kind: kind_filter,
        content_fts: content_fts_query.as_deref(),
    };
    let rows = repo::list(&state.pg, filter).await?;
    let next_offset = if (rows.len() as i64) == limit {
        Some(offset + limit)
    } else {
        None
    };
    // Mint a cursor from the trailing row only when the page is
    // full — same rule as `next_offset`, so the two pagination
    // strategies agree on "there is more data".
    let next_cursor = rows
        .last()
        .filter(|_| (rows.len() as i64) == limit)
        .map(|r| crate::cursor::encode_cursor(r.updated_at, r.id));
    // Batch-fetch tags for every doc on this page in one round-trip
    // so the files-page grid can render tag chips without an N+1
    // walk. Empty page → skip the SELECT and hand back an empty map.
    let doc_ids: Vec<Uuid> = rows.iter().map(|r| r.id).collect();
    let mut tags_by_doc: std::collections::HashMap<Uuid, Vec<String>> =
        std::collections::HashMap::new();
    if !doc_ids.is_empty() {
        let tag_rows = sqlx::query!(
            r#"SELECT document_id, tag FROM document_tags WHERE document_id = ANY($1)"#,
            &doc_ids,
        )
        .fetch_all(&state.pg)
        .await?;
        for row in tag_rows {
            tags_by_doc
                .entry(row.document_id)
                .or_default()
                .push(row.tag);
        }
    }

    let documents = rows
        .into_iter()
        .map(|r| {
            let acl_role = r.acl_role.as_deref().and_then(|s| s.parse().ok());
            let effective =
                effective_doc_role(workspace_role, acl_role, r.owner_user_id == user_id);
            let mut dto = into_dto(r.into_document_row(), effective);
            if let Some(tags) = tags_by_doc.remove(&dto.id) {
                dto.tags = tags;
            }
            dto
        })
        .collect();
    Ok(Json(DocumentsListResponse {
        documents,
        next_offset,
        next_cursor,
    }))
}

pub async fn get_document(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(document_id): Path<Uuid>,
) -> Result<Json<DocumentResponse>, ApiError> {
    let user_id = claims.user_id()?;
    let role = require_document_role(&state.pg, user_id, document_id, DocRole::Viewer).await?;
    let row = repo::find(&state.pg, document_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    let document_revision = sqlx::query_scalar::<_, i64>(
        "SELECT collaboration_revision FROM documents WHERE id = $1 AND deleted_at IS NULL",
    )
    .bind(document_id)
    .fetch_optional(&state.pg)
    .await?
    .ok_or(ApiError::NotFound)?;
    let mut response = into_dto(row, Some(role));
    response.document_revision = Some(document_revision);
    Ok(Json(response))
}

pub async fn mark_document_viewed(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(document_id): Path<Uuid>,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;
    require_document_role(&state.pg, user_id, document_id, DocRole::Viewer).await?;
    repo::touch_recent_view(&state.pg, document_id, user_id).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn update_document(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(document_id): Path<Uuid>,
    Json(req): Json<UpdateDocumentRequest>,
) -> Result<Json<DocumentResponse>, ApiError> {
    let user_id = claims.user_id()?;
    let role = require_document_role(&state.pg, user_id, document_id, DocRole::Editor).await?;
    let mut renamed_from: Option<(String, String)> = None;
    let mut changed_fields: Vec<&'static str> = Vec::new();
    if let Some(name) = req.name.as_deref() {
        let trimmed = name.trim();
        if trimmed.is_empty() {
            return Err(ApiError::BadRequest("name must not be empty".to_owned()));
        }
        // Capture the old name before the UPDATE so M14.11 can
        // include it in the notification body. Skip the lookup
        // when the name isn't actually changing.
        let old = repo::find(&state.pg, document_id).await?;
        if let Some(prev) = old {
            if prev.name != trimmed {
                renamed_from = Some((prev.name, trimmed.to_owned()));
            }
        }
        repo::rename(&state.pg, document_id, trimmed).await?;
        changed_fields.push("name");
    }
    if let Some(project_id_opt) = req.project_id {
        // File-level edit access is not enough to relocate a file. Moving a
        // draft into a project (or detaching a project file back to drafts)
        // changes inherited access, so mirror the project-move contract and
        // require Editor+ on the containing workspace as well.
        let doc = repo::find(&state.pg, document_id)
            .await?
            .ok_or(ApiError::NotFound)?;
        require_workspace_role(&state.pg, user_id, doc.workspace_id, WorkspaceRole::Editor).await?;
        // Validate project (if Some) is in the same workspace.
        if let Some(project_id) = project_id_opt {
            let project_ws = sqlx::query!(
                r#"SELECT workspace_id FROM projects WHERE id = $1 AND deleted_at IS NULL"#,
                project_id
            )
            .fetch_optional(&state.pg)
            .await?
            .ok_or_else(|| ApiError::BadRequest("project not found".to_owned()))?;
            if project_ws.workspace_id != doc.workspace_id {
                return Err(ApiError::BadRequest(
                    "project belongs to a different workspace".to_owned(),
                ));
            }
        }
        repo::move_project(&state.pg, document_id, project_id_opt).await?;
        changed_fields.push("project_id");
    }
    let row = repo::find(&state.pg, document_id)
        .await?
        .ok_or(ApiError::NotFound)?;

    // Audit the mutation. Only emit when at least one field actually
    // changed — empty PATCH bodies shouldn't litter the log.
    if !changed_fields.is_empty() {
        let note = format!("fields={}", changed_fields.join(","));
        if let Err(e) = crate::audit::record(
            &state.pg,
            state.nats.as_ref(),
            row.workspace_id,
            Some(user_id),
            "document.updated",
            "document",
            Some(document_id),
            Some(&note),
        )
        .await
        {
            tracing::warn!(error = ?e, "audit log write failed");
        }
    }

    // M14.11: fan out rename notification to everyone with ACL +
    // owner (except the actor). Best-effort.
    if let Some((old_name, new_name)) = renamed_from {
        let actor = sqlx::query!(r#"SELECT display_name FROM users WHERE id = $1"#, user_id)
            .fetch_optional(&state.pg)
            .await?;
        if let Some(actor) = actor {
            let _ = crate::notifications::notify_document_renamed(
                &state.pg,
                document_id,
                user_id,
                &actor.display_name,
                &old_name,
                &new_name,
            )
            .await;
        }
    }

    Ok(Json(into_dto(row, Some(role))))
}

/// Query for `DELETE /v1/documents/:id`. `?purge=true` requires the
/// document to already be soft-deleted and physically removes it
/// (cascading children via FK). Default is soft-delete.
#[derive(Debug, Deserialize)]
pub struct DeleteQuery {
    #[serde(default)]
    pub purge: bool,
}

pub async fn delete_document(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(document_id): Path<Uuid>,
    Query(q): Query<DeleteQuery>,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;
    if q.purge {
        // Owner walk that includes already-trashed rows — same shape
        // as restore_document, since require_document_role filters
        // out soft-deleted documents.
        let mut tx = state.pg.begin().await?;
        let row = sqlx::query_as::<_, (Uuid, Uuid, Option<DateTime<Utc>>, i64)>(
            r#"SELECT owner_user_id, workspace_id, deleted_at, latest_snapshot_seq
               FROM documents WHERE id = $1 FOR UPDATE"#,
        )
        .bind(document_id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or(ApiError::NotFound)?;
        if row.0 != user_id {
            return Err(ApiError::Forbidden);
        }
        if row.2.is_none() {
            return Err(ApiError::BadRequest(
                "document must be in trash before it can be purged".into(),
            ));
        }
        let event = DocEventPayload {
            event_id: Uuid::now_v7(),
            kind: "purged".to_owned(),
            document_id,
            actor_user_id: user_id,
            at: Utc::now(),
            revision: Some(row.3),
            previous_revision: Some(row.3),
            source_snapshot_seq: None,
            operation_id: None,
            branch_id: None,
            reload_required: true,
        };
        enqueue_document_event(&mut tx, &event).await?;
        sqlx::query!(r#"DELETE FROM documents WHERE id = $1"#, document_id)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        publish_document_event_fast_path(&state, &event).await;
        if let Err(e) = crate::audit::record(
            &state.pg,
            state.nats.as_ref(),
            row.1,
            Some(user_id),
            "document.purged",
            "document",
            Some(document_id),
            None,
        )
        .await
        {
            tracing::warn!(error = ?e, "audit log write failed");
        }
        return Ok(StatusCode::NO_CONTENT);
    }
    require_document_role(&state.pg, user_id, document_id, DocRole::Owner).await?;
    // Pull workspace_id for the audit row before the soft-delete; the
    // helper hides the document while still NULL-deleted, so we can
    // still look it up afterward, but doing it first keeps the SELECT
    // adjacent to its use.
    let doc = repo::find(&state.pg, document_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    let workspace_id = doc.workspace_id;
    let mut tx = state.pg.begin().await?;
    let event_at = Utc::now();
    let latest_snapshot_seq = sqlx::query_scalar::<_, i64>(
        r#"
        UPDATE documents
        SET deleted_at = $2
        WHERE id = $1 AND deleted_at IS NULL
        RETURNING latest_snapshot_seq
        "#,
    )
    .bind(document_id)
    .bind(event_at)
    .fetch_one(&mut *tx)
    .await?;
    let event = DocEventPayload {
        event_id: Uuid::now_v7(),
        kind: "trashed".to_owned(),
        document_id,
        actor_user_id: user_id,
        at: event_at,
        revision: Some(latest_snapshot_seq),
        previous_revision: Some(latest_snapshot_seq),
        source_snapshot_seq: None,
        operation_id: None,
        branch_id: None,
        reload_required: true,
    };
    enqueue_document_event(&mut tx, &event).await?;
    tx.commit().await?;
    publish_document_event_fast_path(&state, &event).await;
    if let Err(e) = crate::audit::record(
        &state.pg,
        state.nats.as_ref(),
        workspace_id,
        Some(user_id),
        "document.trashed",
        "document",
        Some(document_id),
        None,
    )
    .await
    {
        tracing::warn!(error = ?e, "audit log write failed");
    }
    Ok(StatusCode::NO_CONTENT)
}

/// `POST /v1/workspaces/:id/trash/empty` — hard-delete every
/// already-trashed document the caller owns in this workspace.
/// Returns `{ "purged": <count> }`. No-op when nothing is trashed.
pub async fn empty_workspace_trash(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(workspace_id): Path<Uuid>,
) -> Result<Json<EmptyTrashResponse>, ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Editor).await?;
    let mut tx = state.pg.begin().await?;
    let rows = sqlx::query_as::<_, (Uuid, i64)>(
        r#"
        SELECT id, latest_snapshot_seq
        FROM documents
        WHERE workspace_id = $1
          AND owner_user_id = $2
          AND deleted_at IS NOT NULL
        FOR UPDATE
        "#,
    )
    .bind(workspace_id)
    .bind(user_id)
    .fetch_all(&mut *tx)
    .await?;
    let event_at = Utc::now();
    let events: Vec<DocEventPayload> = rows
        .iter()
        .map(|row| DocEventPayload {
            event_id: Uuid::now_v7(),
            kind: "purged".to_owned(),
            document_id: row.0,
            actor_user_id: user_id,
            at: event_at,
            revision: Some(row.1),
            previous_revision: Some(row.1),
            source_snapshot_seq: None,
            operation_id: None,
            branch_id: None,
            reload_required: true,
        })
        .collect();
    for event in &events {
        enqueue_document_event(&mut tx, event).await?;
    }
    let purge_ids: Vec<Uuid> = rows.iter().map(|row| row.0).collect();
    let purged = if purge_ids.is_empty() {
        0
    } else {
        sqlx::query!(r#"DELETE FROM documents WHERE id = ANY($1)"#, &purge_ids)
            .execute(&mut *tx)
            .await?
            .rows_affected() as i64
    };
    tx.commit().await?;
    for event in &events {
        publish_document_event_fast_path(&state, event).await;
    }
    if let Err(e) = crate::audit::record(
        &state.pg,
        state.nats.as_ref(),
        workspace_id,
        Some(user_id),
        "workspace.trash_emptied",
        "workspace",
        Some(workspace_id),
        Some(&format!("count={}", purged)),
    )
    .await
    {
        tracing::warn!(error = ?e, "audit log write failed");
    }
    Ok(Json(EmptyTrashResponse { purged }))
}

#[derive(Debug, serde::Serialize)]
pub struct EmptyTrashResponse {
    pub purged: i64,
}

/// `POST /v1/documents/:id/refresh-thumbnail` — M14.3.
///
/// Fetches the document's manifest_url, extracts the converter-
/// emitted `thumbnailUrl` (top-level or `preview.thumbnailUrl`)
/// and stamps it onto the row. Used to backfill docs imported
/// before M13.15 (when thumbnail_url didn't exist as a column
/// yet) without having to re-run the converter. Owner+ only.
pub async fn refresh_thumbnail(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(document_id): Path<Uuid>,
) -> Result<Json<DocumentResponse>, ApiError> {
    let user_id = claims.user_id()?;
    let role = require_document_role(&state.pg, user_id, document_id, DocRole::Owner).await?;
    let row = repo::find(&state.pg, document_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    let Some(manifest_url) = row.manifest_url.as_deref() else {
        return Err(ApiError::BadRequest(
            "document has no manifest_url to backfill from".into(),
        ));
    };
    let manifest_url = parse_http_url(manifest_url, "manifest_url")?;
    let manifest = fetch_validated_manifest(&manifest_url).await?;
    let thumbnail_url = resolve_import_thumbnail(&manifest, &manifest_url, None)?;
    let Some(thumbnail_url) = thumbnail_url else {
        return Err(ApiError::BadRequest(
            "manifest has no thumbnailUrl to backfill from".into(),
        ));
    };
    repo::set_thumbnail(&state.pg, document_id, &thumbnail_url).await?;
    let updated = repo::find(&state.pg, document_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    if let Err(e) = crate::audit::record(
        &state.pg,
        state.nats.as_ref(),
        updated.workspace_id,
        Some(user_id),
        "document.thumbnail_refreshed",
        "document",
        Some(document_id),
        None,
    )
    .await
    {
        tracing::warn!(error = ?e, "audit log write failed");
    }
    Ok(Json(into_dto(updated, Some(role))))
}

/// `POST /v1/documents/:id/duplicate` — copy a document row,
/// inheriting workspace, project, manifest URL, and thumbnail URL.
/// Caller must have at least viewer access to the source; the new
/// row is owned by the caller and named "Copy of <orig>" by default
/// (overridable via `?name=` later). The underlying manifest +
/// assets stay shared until the CRDT edit path forks them — same
/// trade-off the M13 import path makes.
pub async fn duplicate_document(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(document_id): Path<Uuid>,
) -> Result<(StatusCode, Json<DocumentResponse>), ApiError> {
    let user_id = claims.user_id()?;
    require_document_role(&state.pg, user_id, document_id, DocRole::Viewer).await?;
    let source = repo::find(&state.pg, document_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    require_workspace_role(
        &state.pg,
        user_id,
        source.workspace_id,
        WorkspaceRole::Editor,
    )
    .await?;
    plan_limits::check_document_create(&state.pg, source.workspace_id).await?;
    let new_name = format!("Copy of {}", source.name);
    // Inherit the source's `kind` so a "board" duplicate stays a
    // board (and a "design" duplicate stays a design). The
    // append-only repo helper composes onto `create_full` so the
    // manifest/thumbnail/kind triple is set in one INSERT.
    let row = repo::create_full_for_duplicate(
        &state.pg,
        source.workspace_id,
        source.project_id,
        &new_name,
        user_id,
        source.manifest_url.as_deref(),
        source.thumbnail_url.as_deref(),
        source.kind.as_str(),
    )
    .await?;
    if let Err(e) = crate::audit::record(
        &state.pg,
        state.nats.as_ref(),
        source.workspace_id,
        Some(user_id),
        "document.duplicated",
        "document",
        Some(row.id),
        Some(&format!("source={}", document_id)),
    )
    .await
    {
        tracing::warn!(error = ?e, "audit log write failed");
    }
    Ok((
        StatusCode::CREATED,
        Json(into_dto(row, Some(DocRole::Owner))),
    ))
}

/// `POST /v1/documents/{id}/fork` — clone a doc + its latest snapshot
/// into a NEW doc that records the source via
/// `forked_from_document_id`. Sibling of `/duplicate` with two extra
/// affordances:
///
///   1. The fork can land in a DIFFERENT workspace/project (caller
///      must have editor+ on the destination). Duplicate is pinned
///      to the source workspace; fork is the "copy into my own
///      workspace" surface community files / templates use.
///   2. The latest `document_snapshots` row (by snapshot_seq DESC,
///      across pages) is copied by metadata only — same `s3_key`,
///      so the bytes stay content-addressed and we don't push
///      anything new to object storage. `documents.latest_snapshot_seq`
///      on the new row is bumped to match so the realtime loader
///      bootstraps from the inherited bytes on first session.
///
/// Body is fully optional: every field falls back to the source row
/// so the common "fork into the same place with a (Fork) suffix"
/// case is a zero-body POST. Audit: `document.forked` with
/// `source=<src_id>` note. Counter: `figma_document_forked_total`.
pub async fn fork_document(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(document_id): Path<Uuid>,
    Json(req): Json<ForkDocumentRequest>,
) -> Result<(StatusCode, Json<DocumentResponse>), ApiError> {
    let user_id = claims.user_id()?;
    // Viewer+ on the source is the minimum bar — anyone who can see
    // the doc is allowed to fork it. Owners of the source see the
    // same surface as community-share viewers do.
    require_document_role(&state.pg, user_id, document_id, DocRole::Viewer).await?;
    let source = repo::find(&state.pg, document_id)
        .await?
        .ok_or(ApiError::NotFound)?;

    // Resolve target workspace: explicit override else inherit. Then
    // confirm editor+ on whichever workspace the row lands in — this
    // is the rule that gates "fork into MY workspace" cross-tenant.
    let target_workspace_id = req.target_workspace_id.unwrap_or(source.workspace_id);
    require_workspace_role(
        &state.pg,
        user_id,
        target_workspace_id,
        WorkspaceRole::Editor,
    )
    .await?;
    plan_limits::check_document_create(&state.pg, target_workspace_id).await?;

    // Target project: explicit override else inherit. When provided,
    // validate it belongs to the target workspace — pre-flight before
    // we open the tx, same as `create_document` does. When inheriting
    // and the source's project lives in a different workspace
    // (cross-workspace fork), drop it back to drafts (NULL) rather
    // than carrying a stale FK across workspaces.
    let target_project_id = if let Some(pid) = req.target_project_id {
        let project_ws = sqlx::query!(
            r#"SELECT workspace_id FROM projects WHERE id = $1 AND deleted_at IS NULL"#,
            pid,
        )
        .fetch_optional(&state.pg)
        .await?
        .ok_or_else(|| ApiError::BadRequest("target_project_id not found".to_owned()))?;
        if project_ws.workspace_id != target_workspace_id {
            return Err(ApiError::BadRequest(
                "target_project_id belongs to a different workspace".to_owned(),
            ));
        }
        Some(pid)
    } else if target_workspace_id == source.workspace_id {
        source.project_id
    } else {
        // Source project lives in a different workspace — can't carry
        // it across, so the fork starts in drafts of the new workspace.
        None
    };

    // Name: explicit-trimmed override else "<source> (Fork)". Reject
    // an explicit empty string so the wire surface matches every
    // other create path (`create_document` etc.).
    let new_name = match req.name.as_deref().map(str::trim) {
        Some(s) if s.is_empty() => {
            return Err(ApiError::BadRequest("name must not be empty".to_owned()));
        }
        Some(s) => s.to_owned(),
        None => format!("{} (Fork)", source.name),
    };

    // INSERT the new row + latest-snapshot metadata copy in one tx
    // so a fork either lands fully or not at all. Snapshot bytes
    // stay content-addressed in S3 (we copy the `s3_key` reference,
    // not the bytes) — same trade-off the version-restore handler
    // makes when promoting an old snapshot to HEAD.
    let new_doc_id = Uuid::now_v7();
    let mut tx = state.pg.begin().await?;

    let row = sqlx::query_as!(
        DocumentRow,
        r#"
        INSERT INTO documents (
            id, workspace_id, project_id, name, owner_user_id,
            storage_bucket, manifest_url, thumbnail_url, kind,
            forked_from_document_id
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        RETURNING id, workspace_id, project_id, name, owner_user_id,
                  schema_version, created_at, updated_at,
                  manifest_url, thumbnail_url, kind, forked_from_document_id
        "#,
        new_doc_id,
        target_workspace_id,
        target_project_id,
        new_name,
        user_id,
        DEFAULT_STORAGE_BUCKET,
        source.manifest_url.as_deref(),
        source.thumbnail_url.as_deref(),
        source.kind.as_str(),
        document_id,
    )
    .fetch_one(&mut *tx)
    .await?;

    // Copy the latest snapshot row (one row, top of `snapshot_seq`).
    // If the source has no snapshots yet (M0 doc, never edited),
    // there's nothing to carry — the realtime side will bootstrap a
    // fresh Y.Doc on first session.
    let latest_snap = sqlx::query!(
        r#"
        SELECT page_id, snapshot_seq, s3_key, byte_len
        FROM document_snapshots
        WHERE document_id = $1
        ORDER BY snapshot_seq DESC
        LIMIT 1
        "#,
        document_id,
    )
    .fetch_optional(&mut *tx)
    .await?;

    if let Some(snap) = latest_snap {
        // Reuse the same s3_key — bytes are immutable and
        // content-addressed, so two docs pointing at the same
        // object is fine and saves a real S3 copy. The
        // `(document_id, page_id, snapshot_seq)` PK is per-doc so
        // there's no collision risk on the new row.
        sqlx::query(
            r#"
            INSERT INTO document_snapshots
                (document_id, page_id, snapshot_seq, s3_key, byte_len)
            VALUES ($1, $2, $3, $4, $5)
            "#,
        )
        .bind(new_doc_id)
        .bind(snap.page_id)
        .bind(snap.snapshot_seq)
        .bind(snap.s3_key)
        .bind(snap.byte_len)
        .execute(&mut *tx)
        .await?;

        // Bump the new doc's pointer so the realtime loader picks
        // the inherited snapshot on first session. Matches what
        // `restore_document_version` does for its inserted row.
        sqlx::query(
            r#"
            UPDATE documents
            SET latest_snapshot_seq = GREATEST(latest_snapshot_seq, $2),
                latest_update_seq = GREATEST(latest_update_seq, $2)
            WHERE id = $1
            "#,
        )
        .bind(new_doc_id)
        .bind(snap.snapshot_seq)
        .execute(&mut *tx)
        .await?;
    }

    tx.commit().await?;

    if let Err(e) = crate::audit::record(
        &state.pg,
        state.nats.as_ref(),
        target_workspace_id,
        Some(user_id),
        "document.forked",
        "document",
        Some(row.id),
        Some(&format!("source={}", document_id)),
    )
    .await
    {
        tracing::warn!(error = ?e, "audit log write failed");
    }

    figma_observability::audit::count_event("figma_document_forked_total");

    Ok((
        StatusCode::CREATED,
        Json(into_dto(row, Some(DocRole::Owner))),
    ))
}

/// `POST /v1/documents/{id}/transfer` — move a document from its
/// current workspace into a different one, optionally landing in a
/// specific project of the target. Sibling of `/fork` (which copies)
/// and the in-workspace `update_document` project move — this one is
/// the cross-workspace MOVE surface admins use to reorganise files.
///
/// Permission model: the caller must be at least `Admin` on BOTH the
/// source AND the target workspace. We enforce this BEFORE we touch
/// any row so a denied request never leaves the doc in a weird state.
///
/// What we clear: per-user document ACLs (`document_acl`) and group
/// ACLs (`document_group_acl`). The user pool changes across
/// workspaces — a grant to Alice in the source workspace may either
/// reference a non-member of the target workspace (dangling) or, more
/// dangerously, hand access to someone who happens to be Alice in
/// both workspaces but shouldn't have seen the file. Same logic for
/// group ACLs. The caller can re-share inside the target workspace
/// once the move lands.
///
/// Edge cases:
///   * `target_workspace_id == source` → 400 (use `update_document`
///     for in-workspace project moves).
///   * `target_project_id` doesn't belong to `target_workspace_id`
///     → 400.
///   * Owner of the document isn't a member of the target workspace
///     → 400 (the safer alternative to auto-adding a membership; the
///     admin who's transferring can run the invite flow first).
///
/// Audit: two rows — `document.transferred_out` on the source
/// workspace and `document.transferred_in` on the target — both
/// with `direction=out/in, peer=<other_ws_id>` notes so the Activity
/// panels on both sides surface the move.
///
/// Counter: `figma_document_transferred_total`.
pub async fn transfer_document(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(document_id): Path<Uuid>,
    Json(req): Json<TransferDocumentRequest>,
) -> Result<Json<DocumentResponse>, ApiError> {
    let user_id = claims.user_id()?;

    // Load the document up front so we know the source workspace and
    // who owns it. Soft-deleted docs are off-limits — restore first.
    let source = repo::find(&state.pg, document_id)
        .await?
        .ok_or(ApiError::NotFound)?;

    if req.target_workspace_id == source.workspace_id {
        return Err(ApiError::BadRequest(
            "target must differ from source workspace".to_owned(),
        ));
    }

    // Dual admin check: source AND target. `require_workspace_role`
    // 403s on missing/insufficient role, so failing either side
    // bails out before we open the transaction.
    require_workspace_role(
        &state.pg,
        user_id,
        source.workspace_id,
        WorkspaceRole::Admin,
    )
    .await?;
    require_workspace_role(
        &state.pg,
        user_id,
        req.target_workspace_id,
        WorkspaceRole::Admin,
    )
    .await?;

    // Owner must already be a member of the target workspace. Picking
    // "reject 400" over "auto-add membership" because membership
    // implies a role/seat decision (and a plan-seat cost) the
    // transfer caller isn't authoritative on. The admin can invite
    // the owner first via the existing flow, then retry.
    let owner_member =
        find_workspace_role(&state.pg, source.owner_user_id, req.target_workspace_id).await?;
    if owner_member.is_none() {
        return Err(ApiError::BadRequest(
            "owner must join the target workspace first".to_owned(),
        ));
    }

    // Validate the optional target project lives in target workspace.
    if let Some(project_id) = req.target_project_id {
        let project_ws = sqlx::query!(
            r#"SELECT workspace_id FROM projects WHERE id = $1 AND deleted_at IS NULL"#,
            project_id,
        )
        .fetch_optional(&state.pg)
        .await?
        .ok_or_else(|| ApiError::BadRequest("target_project_id not found".to_owned()))?;
        if project_ws.workspace_id != req.target_workspace_id {
            return Err(ApiError::BadRequest(
                "target_project_id belongs to a different workspace".to_owned(),
            ));
        }
    }

    let source_workspace_id = source.workspace_id;
    let target_workspace_id = req.target_workspace_id;

    // Single transaction: move the row, drop both ACL tables. Either
    // all three land or none do — a partial state would either leak
    // ACLs cross-workspace or leave the doc orphaned mid-move.
    let mut tx = state.pg.begin().await?;
    let transferred_at = Utc::now();

    let latest_snapshot_seq = sqlx::query_scalar::<_, i64>(
        r#"
        UPDATE documents
        SET workspace_id = $2,
            project_id = $3,
            updated_at = $4
        WHERE id = $1 AND deleted_at IS NULL
        RETURNING latest_snapshot_seq
        "#,
    )
    .bind(document_id)
    .bind(target_workspace_id)
    .bind(req.target_project_id)
    .bind(transferred_at)
    .fetch_one(&mut *tx)
    .await?;

    sqlx::query!(
        r#"DELETE FROM document_acl WHERE document_id = $1"#,
        document_id,
    )
    .execute(&mut *tx)
    .await?;

    sqlx::query!(
        r#"DELETE FROM document_group_acl WHERE document_id = $1"#,
        document_id,
    )
    .execute(&mut *tx)
    .await?;

    let event = DocEventPayload {
        event_id: Uuid::now_v7(),
        kind: "transferred".to_owned(),
        document_id,
        actor_user_id: user_id,
        at: transferred_at,
        revision: Some(latest_snapshot_seq),
        previous_revision: Some(latest_snapshot_seq),
        source_snapshot_seq: None,
        operation_id: None,
        branch_id: None,
        reload_required: true,
    };
    enqueue_document_event(&mut tx, &event).await?;
    tx.commit().await?;
    publish_document_event_fast_path(&state, &event).await;

    // Two audit rows — one on each side so the move shows up in both
    // Activity panels without a cross-workspace join. Best-effort:
    // audit-log failures don't roll back a completed move.
    if let Err(e) = crate::audit::record(
        &state.pg,
        state.nats.as_ref(),
        source_workspace_id,
        Some(user_id),
        "document.transferred_out",
        "document",
        Some(document_id),
        Some(&format!("direction=out,peer={}", target_workspace_id)),
    )
    .await
    {
        tracing::warn!(error = ?e, "audit log write failed");
    }
    if let Err(e) = crate::audit::record(
        &state.pg,
        state.nats.as_ref(),
        target_workspace_id,
        Some(user_id),
        "document.transferred_in",
        "document",
        Some(document_id),
        Some(&format!("direction=in,peer={}", source_workspace_id)),
    )
    .await
    {
        tracing::warn!(error = ?e, "audit log write failed");
    }

    figma_observability::audit::count_event("figma_document_transferred_total");

    let updated = repo::find(&state.pg, document_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    // Caller is admin on the target workspace, which resolves to
    // `Owner`-equivalent on the document (admin ≥ editor ≥ viewer
    // via the workspace-role ladder). Stamp Owner so the response
    // mirrors `fork_document` etc.
    Ok(Json(into_dto(updated, Some(DocRole::Owner))))
}

/// `POST /v1/documents/:id/restore` — flip `deleted_at` back to
/// NULL so the doc returns to the live document list. Only the
/// owner can restore. Idempotent: restoring an already-live doc
/// is a no-op and still returns the current row.
pub async fn restore_document(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(document_id): Path<Uuid>,
) -> Result<Json<DocumentResponse>, ApiError> {
    let user_id = claims.user_id()?;
    // Owner check has to walk the row regardless of deleted state,
    // because the standard `require_document_role` filters out
    // soft-deleted rows (it relies on `repo::find`).
    let mut tx = state.pg.begin().await?;
    let row = sqlx::query_as::<_, (Uuid, Uuid, Option<DateTime<Utc>>, i64)>(
        r#"SELECT owner_user_id, workspace_id, deleted_at, latest_snapshot_seq
           FROM documents WHERE id = $1 FOR UPDATE"#,
    )
    .bind(document_id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(ApiError::NotFound)?;
    if row.0 != user_id {
        return Err(ApiError::Forbidden);
    }
    let mut committed_event = None;
    if row.2.is_some() {
        let event_at = Utc::now();
        sqlx::query(r#"UPDATE documents SET deleted_at = NULL, updated_at = $2 WHERE id = $1"#)
            .bind(document_id)
            .bind(event_at)
            .execute(&mut *tx)
            .await?;
        let event = DocEventPayload {
            event_id: Uuid::now_v7(),
            kind: "restored".to_owned(),
            document_id,
            actor_user_id: user_id,
            at: event_at,
            revision: Some(row.3),
            previous_revision: Some(row.3),
            source_snapshot_seq: None,
            operation_id: None,
            branch_id: None,
            reload_required: false,
        };
        enqueue_document_event(&mut tx, &event).await?;
        committed_event = Some(event);
    }
    tx.commit().await?;
    if let Some(event) = committed_event.as_ref() {
        publish_document_event_fast_path(&state, event).await;
    }
    let restored = repo::find(&state.pg, document_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    if let Err(e) = crate::audit::record(
        &state.pg,
        state.nats.as_ref(),
        restored.workspace_id,
        Some(user_id),
        "document.restored",
        "document",
        Some(document_id),
        None,
    )
    .await
    {
        tracing::warn!(error = ?e, "audit log write failed");
    }
    Ok(Json(into_dto(restored, Some(DocRole::Owner))))
}

/// Mint a short-lived realtime-scoped token for this document. The
/// caller must have at least `viewer` access on the document; the realtime
/// service verifies the same token and joins the corresponding doc room.
///
/// Routing is resolved per request via `crate::routing::resolve_route`
/// (owner-hit → rendezvous over alive ∩ known) so the issued token
/// always points at a live pod that the API knows how to reach. The
/// stamped `RealtimeClaims.node` matches the destination URL.
pub async fn create_realtime_session(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(document_id): Path<Uuid>,
) -> Result<Json<RealtimeSessionResponse>, ApiError> {
    let user_id = claims.user_id()?;
    let role = require_document_role(&state.pg, user_id, document_id, DocRole::Viewer).await?;
    let merged_branch: bool = sqlx::query_scalar(
        r#"SELECT EXISTS(
             SELECT 1 FROM document_branches
             WHERE branch_document_id=$1 AND status='merged'
           )"#,
    )
    .bind(document_id)
    .fetch_one(&state.pg)
    .await?;
    if merged_branch {
        return Err(ApiError::Conflict(
            "merged branch documents are locked".to_owned(),
        ));
    }
    let doc = repo::find(&state.pg, document_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    let document_revision = sqlx::query_scalar::<_, i64>(
        "SELECT collaboration_revision FROM documents WHERE id = $1 AND deleted_at IS NULL",
    )
    .bind(document_id)
    .fetch_optional(&state.pg)
    .await?
    .ok_or(ApiError::NotFound)?;

    let route = crate::routing::resolve_route(
        &state.redis,
        &state.realtime_pool,
        &state.realtime_node_urls,
        crate::routing::SingleNodeFallback {
            node_id: &state.realtime_node_id,
            ws_url: &state.realtime_ws_url,
        },
        document_id,
    )
    .await?;

    let authz_epoch =
        figma_storage::authz::current_realtime_authz_epoch(&state.redis, doc.workspace_id, user_id)
            .await
            .map_err(ApiError::Internal)?;
    let token = state
        .jwt_issuer
        .issue_realtime_with_authz_epoch(
            user_id,
            document_id,
            doc.workspace_id,
            role.as_str(),
            &route.node_id,
            &state.realtime_audience,
            state.realtime_ttl,
            authz_epoch,
        )
        .map_err(ApiError::Internal)?;

    Ok(Json(RealtimeSessionResponse {
        doc_id: document_id,
        workspace_id: doc.workspace_id,
        document_revision,
        role: role.as_str().to_owned(),
        protocol_version: 3,
        ws_url: route.ws_url,
        token,
        expires_in: state.realtime_ttl.num_seconds(),
    }))
}

/// List current viewers for a document. Requires `DocRole::Viewer`
/// (same predicate as `GET /v1/documents/:id`). Reads the live
/// presence mirror from Redis and joins user metadata so the
/// frontend can render avatars + names without a second round-trip.
pub async fn list_viewers(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(document_id): Path<Uuid>,
) -> Result<Json<ViewersResponse>, ApiError> {
    let user_id = claims.user_id()?;
    require_document_role(&state.pg, user_id, document_id, DocRole::Viewer).await?;

    let entries = presence::list(&state.redis, document_id)
        .await
        .map_err(ApiError::Internal)?;
    if entries.is_empty() {
        return Ok(Json(ViewersResponse { viewers: vec![] }));
    }

    let user_ids: Vec<Uuid> = entries.iter().map(|e| e.user_id).collect();
    let names = sqlx::query!(
        r#"
        SELECT id, display_name
        FROM users
        WHERE id = ANY($1)
        "#,
        &user_ids
    )
    .fetch_all(&state.pg)
    .await?;
    let name_by_id: std::collections::HashMap<Uuid, String> =
        names.into_iter().map(|r| (r.id, r.display_name)).collect();

    let viewers = entries
        .into_iter()
        .filter_map(|e| {
            name_by_id
                .get(&e.user_id)
                .cloned()
                .map(|display_name| ViewerEntry {
                    user_id: e.user_id,
                    session_id: Some(format!("{}:{}", e.user_id, e.conn_id)),
                    display_name,
                    last_active: e.last_active,
                })
        })
        .collect();
    Ok(Json(ViewersResponse { viewers }))
}

// ── Version history (M14.x) ────────────────────────────────────────────────
//
// `document_snapshots` rows are the CRDT-checkpoint trail the realtime
// crate maintains: every rollup that crosses the snapshot threshold
// writes one row pointing at a self-contained zstd-compressed Y.Doc
// update in object storage. We surface those rows here as "versions"
// the user can browse, preview, and restore from.
//
// The composite key `(document_id, page_id, snapshot_seq)` means we
// list every page's checkpoints interleaved by `snapshot_seq DESC` —
// the UI shows them as one timeline because pages share a monotonic
// `snapshot_seq` namespace within the document.
//
// `created_by_user_id` doesn't have a backing column on
// `document_snapshots` yet (the crate that writes the row doesn't
// carry the authoring user through the rollup pipeline). We expose
// the field nullable so the schema bump can land later without
// breaking clients.

/// Cap on the number of versions returned per list call. Tracks the
/// "50 most recent" requirement in the M14.x ticket.
const VERSIONS_LIST_LIMIT: i64 = 50;

/// Synthesise a stable UUID for a snapshot row from its composite key.
/// Uses v5/SHA-1 over the document URN namespace so the same triple
/// always maps to the same id across processes. Pure projection — no
/// db round-trip.
fn snapshot_handle(document_id: Uuid, page_id: &str, snapshot_seq: i64) -> Uuid {
    let mut buf = String::with_capacity(64 + page_id.len());
    buf.push_str(&document_id.to_string());
    buf.push('/');
    buf.push_str(page_id);
    buf.push('@');
    buf.push_str(&snapshot_seq.to_string());
    Uuid::new_v5(&Uuid::NAMESPACE_URL, buf.as_bytes())
}

/// `GET /v1/documents/{id}/versions` — list snapshot rows for the doc.
/// Viewer+ on the document. Ordered newest first, capped at 50.
pub async fn list_document_versions(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(document_id): Path<Uuid>,
) -> Result<Json<DocumentVersionsResponse>, ApiError> {
    let user_id = claims.user_id()?;
    require_document_role(&state.pg, user_id, document_id, DocRole::Viewer).await?;

    let rows = sqlx::query(
        r#"
        SELECT s.snapshot_seq,
               MIN(s.page_id) AS page_id,
               ARRAY_AGG(s.page_id ORDER BY s.page_id) AS page_ids,
               SUM(s.byte_len)::bigint AS byte_size,
               e.kind, e.title, e.description, e.actor_user_id,
               e.operation_id, e.source_snapshot_seq,
               COALESCE(e.created_at, MAX(s.created_at)) AS created_at,
               u.display_name
        FROM document_snapshots s
        LEFT JOIN document_version_events e
          ON e.document_id = s.document_id AND e.snapshot_seq = s.snapshot_seq
        LEFT JOIN users u ON u.id = e.actor_user_id
        WHERE s.document_id = $1
        GROUP BY s.snapshot_seq, e.kind, e.title, e.description,
                 e.actor_user_id, e.operation_id, e.source_snapshot_seq,
                 e.created_at, u.display_name
        ORDER BY s.snapshot_seq DESC
        LIMIT $2
        "#,
    )
    .bind(document_id)
    .bind(VERSIONS_LIST_LIMIT)
    .fetch_all(&state.pg)
    .await?;

    let versions = rows
        .into_iter()
        .map(|r| {
            let snapshot_seq: i64 = r.get("snapshot_seq");
            let page_id: String = r.get("page_id");
            DocumentVersionEntry {
                id: snapshot_handle(document_id, &page_id, snapshot_seq),
                snapshot_seq,
                page_id,
                page_ids: r.get("page_ids"),
                created_at: r.get("created_at"),
                created_by_user_id: r.get("actor_user_id"),
                created_by_display_name: r.get("display_name"),
                byte_size: r.get("byte_size"),
                label: r.get("title"),
                description: r.get("description"),
                kind: r.get("kind"),
                operation_id: r.get("operation_id"),
                source_snapshot_seq: r.get("source_snapshot_seq"),
            }
        })
        .collect();
    Ok(Json(DocumentVersionsResponse { versions }))
}

fn normalize_named_version_title(title: &str) -> Result<String, ApiError> {
    let title = title.trim();
    if title.is_empty() || title.chars().count() > 120 {
        return Err(ApiError::BadRequest(
            "version title must contain 1–120 characters".to_owned(),
        ));
    }
    Ok(title.to_owned())
}

fn normalize_named_version_description(
    description: Option<&str>,
) -> Result<Option<String>, ApiError> {
    let Some(description) = description else {
        return Ok(None);
    };
    let description = description.trim();
    if description.chars().count() > 1_000 {
        return Err(ApiError::BadRequest(
            "version description must contain at most 1000 characters".to_owned(),
        ));
    }
    Ok((!description.is_empty()).then(|| description.to_owned()))
}

fn named_version_entry_from_rows(
    document_id: Uuid,
    snapshot_seq: i64,
    rows: &[sqlx::postgres::PgRow],
    created_at: DateTime<Utc>,
    actor_user_id: Option<Uuid>,
    actor_display_name: Option<String>,
    operation_id: Uuid,
    source_snapshot_seq: i64,
    title: String,
    description: Option<String>,
) -> DocumentVersionEntry {
    let page_ids: Vec<String> = rows.iter().map(|row| row.get("page_id")).collect();
    let page_id = page_ids.first().cloned().unwrap_or_default();
    DocumentVersionEntry {
        id: snapshot_handle(document_id, &page_id, snapshot_seq),
        snapshot_seq,
        page_id,
        page_ids,
        created_at,
        created_by_user_id: actor_user_id,
        created_by_display_name: actor_display_name,
        byte_size: rows
            .iter()
            .map(|row| i64::from(row.get::<i32, _>("byte_len")))
            .sum(),
        label: Some(title),
        description,
        kind: Some("named".to_owned()),
        operation_id: Some(operation_id),
        source_snapshot_seq: Some(source_snapshot_seq),
    }
}

/// `POST /v1/documents/{id}/versions` — append a full-document named
/// checkpoint at the current authoritative head. The snapshot objects remain
/// immutable; every page row points at the same object as its current head.
pub async fn create_named_version(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(document_id): Path<Uuid>,
    Json(req): Json<CreateNamedVersionRequest>,
) -> Result<(StatusCode, Json<DocumentVersionEntry>), ApiError> {
    let user_id = claims.user_id()?;
    require_document_role(&state.pg, user_id, document_id, DocRole::Editor).await?;
    let title = normalize_named_version_title(&req.title)?;
    let description = normalize_named_version_description(req.description.as_deref())?;
    let operation_id = req.operation_id.unwrap_or_else(Uuid::now_v7);
    let mut tx = state.pg.begin().await?;
    let doc = sqlx::query(
        r#"SELECT latest_update_seq,latest_snapshot_seq,workspace_id,storage_bucket
           FROM documents WHERE id=$1 AND deleted_at IS NULL FOR UPDATE"#,
    )
    .bind(document_id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(ApiError::NotFound)?;
    let current_head: i64 = doc.get("latest_snapshot_seq");
    let latest_update_seq: i64 = doc.get("latest_update_seq");
    let workspace_id: Uuid = doc.get("workspace_id");
    let storage_bucket: String = doc.get("storage_bucket");
    let actor_display_name =
        sqlx::query_scalar::<_, String>("SELECT display_name FROM users WHERE id=$1")
            .bind(user_id)
            .fetch_optional(&mut *tx)
            .await?;

    // Recover a completed request before applying its now-stale head fence.
    let existing = sqlx::query(
        r#"SELECT e.snapshot_seq,e.created_at,e.actor_user_id,e.source_snapshot_seq,
                  e.title,e.description,u.display_name AS actor_display_name
           FROM document_version_events e
           LEFT JOIN users u ON u.id=e.actor_user_id
           WHERE e.document_id=$1 AND e.operation_id=$2 AND e.kind='named'"#,
    )
    .bind(document_id)
    .bind(operation_id)
    .fetch_optional(&mut *tx)
    .await?;
    if let Some(existing) = existing {
        let snapshot_seq: i64 = existing.get("snapshot_seq");
        let rows = sqlx::query(
            "SELECT page_id,byte_len FROM document_snapshots WHERE document_id=$1 AND snapshot_seq=$2 ORDER BY page_id",
        )
        .bind(document_id)
        .bind(snapshot_seq)
        .fetch_all(&mut *tx)
        .await?;
        let entry = named_version_entry_from_rows(
            document_id,
            snapshot_seq,
            &rows,
            existing.get("created_at"),
            existing.get("actor_user_id"),
            existing.get("actor_display_name"),
            operation_id,
            existing
                .get::<Option<i64>, _>("source_snapshot_seq")
                .unwrap_or(snapshot_seq.saturating_sub(1)),
            existing
                .get::<Option<String>, _>("title")
                .unwrap_or_else(|| "Named version".to_owned()),
            existing.get("description"),
        );
        tx.commit().await?;
        return Ok((StatusCode::OK, Json(entry)));
    }
    if let Some(expected) = req.expected_head_seq {
        if expected != current_head {
            return Err(ApiError::Conflict(format!(
                "version history moved from {expected} to {current_head}; refresh before naming"
            )));
        }
    }
    let mut current_rows = sqlx::query(
        r#"SELECT DISTINCT ON (page_id) page_id,snapshot_seq,s3_key,byte_len
           FROM document_snapshots WHERE document_id=$1
           ORDER BY page_id,snapshot_seq DESC"#,
    )
    .bind(document_id)
    .fetch_all(&mut *tx)
    .await?;
    let mut max_seq: i64 = sqlx::query_scalar(
        "SELECT COALESCE(MAX(snapshot_seq),0)::bigint FROM document_snapshots WHERE document_id=$1",
    )
    .bind(document_id)
    .fetch_one(&mut *tx)
    .await?;
    let mut source_head = current_head;

    // A fresh or recently edited document may not have crossed the realtime
    // compaction threshold yet. Naming must capture the authoritative Yjs
    // head, not reject the request or silently copy a stale checkpoint.
    if current_rows.is_empty() || latest_update_seq > current_head {
        let s3 = state.s3.clone().ok_or_else(|| {
            ApiError::ServiceUnavailable(
                "object storage is required to create a version checkpoint".to_owned(),
            )
        })?;
        let store = figma_crdt::S3PgDocStore::new(
            state.pg.clone(),
            s3,
            state.redis.clone(),
            storage_bucket,
        );
        let mut page_ids = sqlx::query_scalar::<_, String>(
            r#"SELECT page_id FROM (
                 SELECT DISTINCT page_id FROM document_updates WHERE document_id=$1
                 UNION
                 SELECT DISTINCT page_id FROM document_snapshots WHERE document_id=$1
               ) pages ORDER BY page_id"#,
        )
        .bind(document_id)
        .fetch_all(&mut *tx)
        .await?;
        // Blank design documents have a stable first-page owner in the
        // viewer even before their first mutation reaches PostgreSQL.
        if page_ids.is_empty() {
            page_ids.push("page-1".to_owned());
        }
        let autosave_seq = if latest_update_seq > max_seq {
            latest_update_seq
        } else {
            max_seq.saturating_add(1)
        };
        let autosave_at = Utc::now();
        for page_id in &page_ids {
            let object = store
                .materialize_snapshot_object_at(
                    workspace_id,
                    document_id,
                    page_id,
                    latest_update_seq,
                    autosave_seq,
                )
                .await
                .map_err(|error| {
                    ApiError::ServiceUnavailable(format!(
                        "could not materialize version checkpoint: {error}"
                    ))
                })?;
            let byte_len = i32::try_from(object.bytes_written).unwrap_or(i32::MAX);
            sqlx::query(
                r#"INSERT INTO document_snapshots
                     (document_id,page_id,snapshot_seq,s3_key,byte_len,created_at)
                   VALUES ($1,$2,$3,$4,$5,$6)"#,
            )
            .bind(document_id)
            .bind(page_id)
            .bind(autosave_seq)
            .bind(object.s3_key)
            .bind(byte_len)
            .bind(autosave_at)
            .execute(&mut *tx)
            .await?;
        }
        sqlx::query(
            r#"INSERT INTO document_version_events
                 (document_id,snapshot_seq,kind,title,source_snapshot_seq,
                  actor_user_id,operation_id,created_at)
               VALUES ($1,$2,'autosave',NULL,$3,$4,$5,$6)"#,
        )
        .bind(document_id)
        .bind(autosave_seq)
        .bind(current_head)
        .bind(user_id)
        .bind(Uuid::now_v7())
        .bind(autosave_at)
        .execute(&mut *tx)
        .await?;
        sqlx::query(
            r#"UPDATE documents
               SET latest_snapshot_seq=$2,
                   latest_update_seq=GREATEST(latest_update_seq,$2),
                   updated_at=$3
               WHERE id=$1"#,
        )
        .bind(document_id)
        .bind(autosave_seq)
        .bind(autosave_at)
        .execute(&mut *tx)
        .await?;
        source_head = autosave_seq;
        max_seq = autosave_seq;
        current_rows = sqlx::query(
            r#"SELECT page_id,snapshot_seq,s3_key,byte_len
               FROM document_snapshots
               WHERE document_id=$1 AND snapshot_seq=$2
               ORDER BY page_id"#,
        )
        .bind(document_id)
        .bind(autosave_seq)
        .fetch_all(&mut *tx)
        .await?;
    }
    let named_seq = max_seq + 1;
    let created_at = Utc::now();
    for row in &current_rows {
        sqlx::query(
            "INSERT INTO document_snapshots (document_id,page_id,snapshot_seq,s3_key,byte_len,created_at) VALUES ($1,$2,$3,$4,$5,$6)",
        )
        .bind(document_id)
        .bind(row.get::<String, _>("page_id"))
        .bind(named_seq)
        .bind(row.get::<String, _>("s3_key"))
        .bind(row.get::<i32, _>("byte_len"))
        .bind(created_at)
        .execute(&mut *tx)
        .await?;
    }
    sqlx::query(
        r#"INSERT INTO document_version_events
             (document_id,snapshot_seq,kind,title,description,source_snapshot_seq,
              actor_user_id,operation_id,created_at)
           VALUES ($1,$2,'named',$3,$4,$5,$6,$7,$8)"#,
    )
    .bind(document_id)
    .bind(named_seq)
    .bind(&title)
    .bind(description.as_deref())
    .bind(source_head)
    .bind(user_id)
    .bind(operation_id)
    .bind(created_at)
    .execute(&mut *tx)
    .await?;
    sqlx::query(
        r#"UPDATE documents
           SET latest_snapshot_seq=$2,
               latest_update_seq=GREATEST(latest_update_seq,$2),
               updated_at=$3
           WHERE id=$1"#,
    )
    .bind(document_id)
    .bind(named_seq)
    .bind(created_at)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    if let Err(error) = crate::audit::record(
        &state.pg,
        state.nats.as_ref(),
        workspace_id,
        Some(user_id),
        "document.version_named",
        "document",
        Some(document_id),
        Some(&format!(
            "snapshot_seq={named_seq},source={source_head},operation={operation_id}"
        )),
    )
    .await
    {
        tracing::warn!(?error, "named version audit log write failed");
    }
    Ok((
        StatusCode::CREATED,
        Json(named_version_entry_from_rows(
            document_id,
            named_seq,
            &current_rows,
            created_at,
            Some(user_id),
            actor_display_name,
            operation_id,
            source_head,
            title,
            description,
        )),
    ))
}

/// `PATCH /v1/documents/{id}/versions/{snapshot_seq}` — edit the title or
/// description of an existing named checkpoint without changing its bytes.
pub async fn update_named_version(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path((document_id, snapshot_seq)): Path<(Uuid, i64)>,
    Json(req): Json<UpdateNamedVersionRequest>,
) -> Result<Json<DocumentVersionEntry>, ApiError> {
    let user_id = claims.user_id()?;
    require_document_role(&state.pg, user_id, document_id, DocRole::Editor).await?;
    if req.title.is_none() && req.description.is_none() {
        return Err(ApiError::BadRequest(
            "title or description is required".to_owned(),
        ));
    }
    let title = req
        .title
        .as_deref()
        .map(normalize_named_version_title)
        .transpose()?;
    let description_supplied = req.description.is_some();
    let description = match req.description.as_ref() {
        Some(Some(value)) => normalize_named_version_description(Some(value))?,
        Some(None) | None => None,
    };
    let event = sqlx::query(
        r#"UPDATE document_version_events
           SET title=COALESCE($3,title),
               description=CASE WHEN $4 THEN $5 ELSE description END
           WHERE document_id=$1 AND snapshot_seq=$2 AND kind='named'
           RETURNING created_at,actor_user_id,operation_id,source_snapshot_seq,
                     title,description"#,
    )
    .bind(document_id)
    .bind(snapshot_seq)
    .bind(title.as_deref())
    .bind(description_supplied)
    .bind(description.as_deref())
    .fetch_optional(&state.pg)
    .await?
    .ok_or(ApiError::NotFound)?;
    let rows = sqlx::query(
        "SELECT page_id,byte_len FROM document_snapshots WHERE document_id=$1 AND snapshot_seq=$2 ORDER BY page_id",
    )
    .bind(document_id)
    .bind(snapshot_seq)
    .fetch_all(&state.pg)
    .await?;
    let event_actor_user_id: Option<Uuid> = event.get("actor_user_id");
    let event_actor_display_name = match event_actor_user_id {
        Some(actor_user_id) => {
            sqlx::query_scalar::<_, String>("SELECT display_name FROM users WHERE id=$1")
                .bind(actor_user_id)
                .fetch_optional(&state.pg)
                .await?
        }
        None => None,
    };
    Ok(Json(named_version_entry_from_rows(
        document_id,
        snapshot_seq,
        &rows,
        event.get("created_at"),
        event_actor_user_id,
        event_actor_display_name,
        event.get("operation_id"),
        event
            .get::<Option<i64>, _>("source_snapshot_seq")
            .unwrap_or(snapshot_seq.saturating_sub(1)),
        event
            .get::<Option<String>, _>("title")
            .unwrap_or_else(|| "Named version".to_owned()),
        event.get("description"),
    )))
}

/// `GET /v1/documents/{id}/versions/{snapshot_seq}/preview` — reconstruct every
/// page at the requested document revision and return each immutable
/// zstd-wrapped Yjs update as base64. Viewer+ on the document.
///
/// The frontend uses this to drive a read-only "preview this version"
/// dry-run without writing the snapshot back to HEAD. We don't try to
/// decompress here — the viewer's existing Y.Doc apply path already
/// knows how to consume zstd-wrapped updates.
///
pub async fn preview_document_version(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path((document_id, snapshot_seq)): Path<(Uuid, i64)>,
) -> Result<Json<DocumentVersionPreviewResponse>, ApiError> {
    let user_id = claims.user_id()?;
    require_document_role(&state.pg, user_id, document_id, DocRole::Viewer).await?;

    let Some(s3) = state.s3.clone() else {
        return Err(ApiError::ServiceUnavailable(
            "object storage not configured".to_owned(),
        ));
    };

    let rows = sqlx::query(
        r#"
        SELECT d.storage_bucket,s.page_id,s.snapshot_seq,s.s3_key,s.byte_len
        FROM documents d
        JOIN LATERAL (
          SELECT DISTINCT ON (page_id) page_id,snapshot_seq,s3_key,byte_len
          FROM document_snapshots
          WHERE document_id=d.id AND snapshot_seq <= $2
          ORDER BY page_id,snapshot_seq DESC
        ) s ON true
        WHERE d.id=$1
          AND EXISTS (
            SELECT 1 FROM document_snapshots exact
            WHERE exact.document_id=d.id AND exact.snapshot_seq=$2
          )
        ORDER BY s.page_id
        "#,
    )
    .bind(document_id)
    .bind(snapshot_seq)
    .fetch_all(&state.pg)
    .await?;
    if rows.is_empty() {
        return Err(ApiError::NotFound);
    }
    let mut pages = Vec::with_capacity(rows.len());
    for row in rows {
        let bucket: String = row.get("storage_bucket");
        let key: String = row.get("s3_key");
        let bytes = figma_storage::s3::get_object(&s3, &bucket, &key)
            .await
            .map_err(|error| ApiError::Internal(anyhow::anyhow!("snapshot fetch: {error}")))?;
        pages.push(DocumentVersionPreviewPage {
            page_id: row.get("page_id"),
            source_snapshot_seq: row.get("snapshot_seq"),
            byte_size: i64::from(row.get::<i32, _>("byte_len")),
            update_base64: base64::engine::general_purpose::STANDARD.encode(bytes),
        });
    }
    Ok(Json(DocumentVersionPreviewResponse {
        document_id,
        snapshot_seq,
        pages,
    }))
}

/// `POST /v1/documents/{id}/versions/{snapshot_seq}/restore` — promote
/// a past snapshot to the new HEAD. Editor+ on the document.
///
/// The restore is append-only: rather than physically moving pointers
/// or rewriting `document_snapshots`, we INSERT a fresh row carrying
/// the original snapshot's `s3_key` at a sequence number greater than
/// any existing row. New realtime sessions and reconnects load the
/// highest snapshot_seq, so the next bootstrap pulls the restored
/// state without touching live in-flight CRDT updates. Clients
/// connected through realtime keep editing on the old in-memory state
/// until they reconnect; we don't push the restore to peers in this
/// milestone (a full-reload UX on the restoring client is enough for
/// M0). Live peers will resync on their next reconnect.
///
/// We also bump `documents.latest_snapshot_seq` so the loader picks the
/// new row, and we *do not* delete the older rows — that's what makes
/// the history browsable for repeated restores.
#[cfg(any())]
pub async fn restore_document_version_legacy(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path((document_id, snapshot_seq)): Path<(Uuid, i64)>,
) -> Result<Json<RestoreVersionResponse>, ApiError> {
    let user_id = claims.user_id()?;
    require_document_role(&state.pg, user_id, document_id, DocRole::Editor).await?;

    // The snapshot we're restoring from. Carry the s3_key forward so
    // the new row points at the same object — there's no need to
    // re-encode or re-upload; the bytes are immutable.
    let source = sqlx::query!(
        r#"
        SELECT page_id, s3_key, byte_len
        FROM document_snapshots
        WHERE document_id = $1 AND snapshot_seq = $2
        ORDER BY page_id ASC
        LIMIT 1
        "#,
        document_id,
        snapshot_seq,
    )
    .fetch_optional(&state.pg)
    .await?
    .ok_or(ApiError::NotFound)?;

    let mut tx = state.pg.begin().await?;

    // Allocate a fresh snapshot_seq that beats every existing row for
    // this document. Reading MAX inside the transaction is safe because
    // realtime writes happen out-of-band; if a writer races us and
    // wins the COALESCE+1 slot, the INSERT below collides on the PK
    // and we retry with the bumped MAX. In practice the surface for
    // collisions is tiny (snapshots are minute-scale events), but the
    // ON CONFLICT keeps us idempotent.
    let max_row = sqlx::query!(
        r#"
        SELECT COALESCE(MAX(snapshot_seq), 0)::bigint AS "max_seq!"
        FROM document_snapshots
        WHERE document_id = $1
        "#,
        document_id,
    )
    .fetch_one(&mut *tx)
    .await?;
    let new_seq = max_row.max_seq + 1;

    sqlx::query!(
        r#"
        INSERT INTO document_snapshots
            (document_id, page_id, snapshot_seq, s3_key, byte_len)
        VALUES ($1, $2, $3, $4, $5)
        "#,
        document_id,
        source.page_id,
        new_seq,
        source.s3_key,
        source.byte_len,
    )
    .execute(&mut *tx)
    .await?;

    // Reading the row back lets us hand the canonical timestamp + key
    // to the client (the INSERT default for created_at is `now()`, so
    // we'd have to round-trip anyway).
    let inserted = sqlx::query!(
        r#"
        SELECT page_id, snapshot_seq, byte_len, created_at
        FROM document_snapshots
        WHERE document_id = $1 AND page_id = $2 AND snapshot_seq = $3
        "#,
        document_id,
        source.page_id,
        new_seq,
    )
    .fetch_one(&mut *tx)
    .await?;

    sqlx::query!(
        r#"
        UPDATE documents
        SET latest_snapshot_seq = GREATEST(latest_snapshot_seq, $2),
            latest_update_seq = GREATEST(latest_update_seq, $2),
            updated_at = now()
        WHERE id = $1
        "#,
        document_id,
        new_seq,
    )
    .execute(&mut *tx)
    .await?;

    tx.commit().await?;

    // Audit needs workspace_id; the existing scope doesn't carry it
    // (the source-row SELECT pulled `page_id, s3_key, byte_len` only).
    // One extra round-trip after commit, scoped narrowly.
    if let Ok(Some(doc_row)) = sqlx::query!(
        r#"SELECT workspace_id FROM documents WHERE id = $1"#,
        document_id,
    )
    .fetch_optional(&state.pg)
    .await
    {
        if let Err(e) = crate::audit::record(
            &state.pg,
            state.nats.as_ref(),
            doc_row.workspace_id,
            Some(user_id),
            "document.version_restored",
            "document",
            Some(document_id),
            Some(&format!("snapshot_seq={}", snapshot_seq)),
        )
        .await
        {
            tracing::warn!(error = ?e, "audit log write failed");
        }
    }

    let version = DocumentVersionEntry {
        id: snapshot_handle(document_id, &inserted.page_id, inserted.snapshot_seq),
        snapshot_seq: inserted.snapshot_seq,
        page_id: inserted.page_id,
        created_at: inserted.created_at,
        created_by_user_id: None,
        created_by_display_name: None,
        byte_size: i64::from(inserted.byte_len),
        label: None,
    };
    Ok(Json(RestoreVersionResponse { version }))
}

fn document_version_entry_from_rows(
    document_id: Uuid,
    snapshot_seq: i64,
    rows: &[sqlx::postgres::PgRow],
    created_at: DateTime<Utc>,
    actor_user_id: Option<Uuid>,
    actor_display_name: Option<String>,
    operation_id: Uuid,
    source_snapshot_seq: i64,
    kind: &str,
    title: &str,
) -> DocumentVersionEntry {
    let page_ids: Vec<String> = rows.iter().map(|row| row.get("page_id")).collect();
    let page_id = page_ids.first().cloned().unwrap_or_default();
    DocumentVersionEntry {
        id: snapshot_handle(document_id, &page_id, snapshot_seq),
        snapshot_seq,
        page_id,
        page_ids,
        created_at,
        created_by_user_id: actor_user_id,
        created_by_display_name: actor_display_name,
        byte_size: rows
            .iter()
            .map(|row| i64::from(row.get::<i32, _>("byte_len")))
            .sum(),
        label: Some(title.to_owned()),
        description: None,
        kind: Some(kind.to_owned()),
        operation_id: Some(operation_id),
        source_snapshot_seq: Some(source_snapshot_seq),
    }
}

/// Collaboration-safe restore.
///
/// The document row is locked as the revision fence, every page is restored as
/// one document-level operation, and two same-time append-only checkpoints are
/// written: the state immediately before restore and the chosen historical
/// state. A realtime `version_restored` event then forces every connected peer
/// to discard its old CRDT and bootstrap the new authoritative head.
pub async fn restore_document_version(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path((document_id, snapshot_seq)): Path<(Uuid, i64)>,
    Json(req): Json<RestoreVersionRequest>,
) -> Result<Json<RestoreVersionResponse>, ApiError> {
    let user_id = claims.user_id()?;
    require_document_role(&state.pg, user_id, document_id, DocRole::Editor).await?;
    let operation_id = req.operation_id.unwrap_or_else(Uuid::now_v7);
    let mut tx = state.pg.begin().await?;

    // Realtime snapshot writers also advance this row. FOR UPDATE therefore
    // serializes restore/merge/update against both HTTP and realtime writers.
    let doc = sqlx::query(
        "SELECT latest_snapshot_seq, workspace_id FROM documents WHERE id = $1 AND deleted_at IS NULL FOR UPDATE",
    )
    .bind(document_id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(ApiError::NotFound)?;
    let previous_head_seq: i64 = doc.get("latest_snapshot_seq");
    let workspace_id: Uuid = doc.get("workspace_id");
    let actor_display_name =
        sqlx::query_scalar::<_, String>("SELECT display_name FROM users WHERE id=$1")
            .bind(user_id)
            .fetch_optional(&mut *tx)
            .await?;
    // A client may safely retry the same operation after a timeout.
    let existing = sqlx::query(
        r#"SELECT e.snapshot_seq,e.created_at,e.source_snapshot_seq,
                  e.actor_user_id,u.display_name AS actor_display_name
           FROM document_version_events e
           LEFT JOIN users u ON u.id=e.actor_user_id
           WHERE e.document_id=$1 AND e.operation_id=$2 AND e.kind='restored'"#,
    )
    .bind(document_id)
    .bind(operation_id)
    .fetch_optional(&mut *tx)
    .await?;
    if let Some(existing) = existing {
        let restored_head_seq: i64 = existing.get("snapshot_seq");
        let created_at: DateTime<Utc> = existing.get("created_at");
        let restored_actor_user_id: Option<Uuid> = existing.get("actor_user_id");
        let restored_actor_display_name: Option<String> = existing.get("actor_display_name");
        let restored_source_seq: i64 = existing
            .get::<Option<i64>, _>("source_snapshot_seq")
            .unwrap_or(snapshot_seq);
        let before_restore_seq = sqlx::query_scalar::<_, i64>(
            r#"SELECT snapshot_seq FROM document_version_events
               WHERE document_id = $1 AND operation_id = $2 AND kind = 'before_restore'"#,
        )
        .bind(document_id)
        .bind(operation_id)
        .fetch_one(&mut *tx)
        .await?;
        let before_rows = sqlx::query(
            "SELECT page_id, byte_len FROM document_snapshots WHERE document_id = $1 AND snapshot_seq = $2 ORDER BY page_id",
        )
        .bind(document_id)
        .bind(before_restore_seq)
        .fetch_all(&mut *tx)
        .await?;
        let restored_rows = sqlx::query(
            "SELECT page_id, byte_len FROM document_snapshots WHERE document_id = $1 AND snapshot_seq = $2 ORDER BY page_id",
        )
        .bind(document_id)
        .bind(restored_head_seq)
        .fetch_all(&mut *tx)
        .await?;
        tx.commit().await?;
        return Ok(Json(RestoreVersionResponse {
            before_restore_version: document_version_entry_from_rows(
                document_id,
                before_restore_seq,
                &before_rows,
                created_at,
                restored_actor_user_id,
                restored_actor_display_name.clone(),
                operation_id,
                restored_source_seq,
                "before_restore",
                "Before restore",
            ),
            version: document_version_entry_from_rows(
                document_id,
                restored_head_seq,
                &restored_rows,
                created_at,
                restored_actor_user_id,
                restored_actor_display_name,
                operation_id,
                restored_source_seq,
                "restored",
                "Restored version",
            ),
            previous_head_seq: before_restore_seq.saturating_sub(1),
            restored_head_seq,
            operation_id,
            reload_required: true,
        }));
    }

    // Check the optimistic fence only after idempotency recovery. A retry of a
    // completed restore necessarily carries the old expected head and must
    // return the original success rather than a false stale-history conflict.
    if let Some(expected) = req.expected_head_seq {
        if expected != previous_head_seq {
            return Err(ApiError::Conflict(format!(
                "version history moved from {expected} to {previous_head_seq}; refresh before restoring"
            )));
        }
    }

    let target_exists: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM document_snapshots WHERE document_id = $1 AND snapshot_seq = $2)",
    )
    .bind(document_id)
    .bind(snapshot_seq)
    .fetch_one(&mut *tx)
    .await?;
    if !target_exists {
        return Err(ApiError::NotFound);
    }

    // A document version is reconstructed page-by-page at the requested
    // revision, not from whichever page happened to sort first.
    let source_rows = sqlx::query(
        r#"SELECT DISTINCT ON (page_id) page_id, snapshot_seq, s3_key, byte_len
           FROM document_snapshots
           WHERE document_id = $1 AND snapshot_seq <= $2
           ORDER BY page_id, snapshot_seq DESC"#,
    )
    .bind(document_id)
    .bind(snapshot_seq)
    .fetch_all(&mut *tx)
    .await?;
    let current_rows = sqlx::query(
        r#"SELECT DISTINCT ON (page_id) page_id, snapshot_seq, s3_key, byte_len
           FROM document_snapshots
           WHERE document_id = $1
           ORDER BY page_id, snapshot_seq DESC"#,
    )
    .bind(document_id)
    .fetch_all(&mut *tx)
    .await?;
    let max_seq: i64 = sqlx::query_scalar(
        "SELECT COALESCE(MAX(snapshot_seq), 0)::bigint FROM document_snapshots WHERE document_id = $1",
    )
    .bind(document_id)
    .fetch_one(&mut *tx)
    .await?;
    let before_restore_seq = max_seq + 1;
    let restored_head_seq = max_seq + 2;
    let created_at = Utc::now();

    for row in &current_rows {
        sqlx::query(
            "INSERT INTO document_snapshots (document_id,page_id,snapshot_seq,s3_key,byte_len,created_at) VALUES ($1,$2,$3,$4,$5,$6)",
        )
        .bind(document_id)
        .bind(row.get::<String, _>("page_id"))
        .bind(before_restore_seq)
        .bind(row.get::<String, _>("s3_key"))
        .bind(row.get::<i32, _>("byte_len"))
        .bind(created_at)
        .execute(&mut *tx)
        .await?;
    }
    for row in &source_rows {
        sqlx::query(
            "INSERT INTO document_snapshots (document_id,page_id,snapshot_seq,s3_key,byte_len,created_at) VALUES ($1,$2,$3,$4,$5,$6)",
        )
        .bind(document_id)
        .bind(row.get::<String, _>("page_id"))
        .bind(restored_head_seq)
        .bind(row.get::<String, _>("s3_key"))
        .bind(row.get::<i32, _>("byte_len"))
        .bind(created_at)
        .execute(&mut *tx)
        .await?;
    }
    for (seq, kind, title) in [
        (before_restore_seq, "before_restore", "Before restore"),
        (restored_head_seq, "restored", "Restored version"),
    ] {
        sqlx::query(
            "INSERT INTO document_version_events (document_id,snapshot_seq,kind,title,source_snapshot_seq,actor_user_id,operation_id,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
        )
        .bind(document_id)
        .bind(seq)
        .bind(kind)
        .bind(title)
        .bind(snapshot_seq)
        .bind(user_id)
        .bind(operation_id)
        .bind(created_at)
        .execute(&mut *tx)
        .await?;
    }
    sqlx::query(
        r#"UPDATE documents
           SET latest_snapshot_seq=$2,
               latest_update_seq=GREATEST(latest_update_seq,$2),
               updated_at=$3
           WHERE id=$1"#,
    )
    .bind(document_id)
    .bind(restored_head_seq)
    .bind(created_at)
    .execute(&mut *tx)
    .await?;
    let event = DocEventPayload {
        event_id: Uuid::now_v7(),
        kind: "version_restored".to_owned(),
        document_id,
        actor_user_id: user_id,
        at: created_at,
        revision: Some(restored_head_seq),
        previous_revision: Some(previous_head_seq),
        source_snapshot_seq: Some(snapshot_seq),
        operation_id: Some(operation_id),
        branch_id: None,
        reload_required: true,
    };
    enqueue_document_event(&mut tx, &event).await?;
    tx.commit().await?;
    publish_document_event_fast_path(&state, &event).await;

    if let Err(error) = crate::audit::record(
        &state.pg,
        state.nats.as_ref(),
        workspace_id,
        Some(user_id),
        "document.version_restored",
        "document",
        Some(document_id),
        Some(&format!(
            "source={snapshot_seq},before={before_restore_seq},head={restored_head_seq},operation={operation_id}"
        )),
    )
    .await
    {
        tracing::warn!(?error, "audit log write failed");
    }
    Ok(Json(RestoreVersionResponse {
        before_restore_version: document_version_entry_from_rows(
            document_id,
            before_restore_seq,
            &current_rows,
            created_at,
            Some(user_id),
            actor_display_name.clone(),
            operation_id,
            snapshot_seq,
            "before_restore",
            "Before restore",
        ),
        version: document_version_entry_from_rows(
            document_id,
            restored_head_seq,
            &source_rows,
            created_at,
            Some(user_id),
            actor_display_name,
            operation_id,
            snapshot_seq,
            "restored",
            "Restored version",
        ),
        previous_head_seq,
        restored_head_seq,
        operation_id,
        reload_required: true,
    }))
}

// ── Repo ───────────────────────────────────────────────────────────────────

pub(crate) struct DocumentRow {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub project_id: Option<Uuid>,
    pub name: String,
    pub owner_user_id: Uuid,
    pub schema_version: i32,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    /// URL of the converter-produced manifest, if this document was
    /// created via `/v1/documents/import`. M13 path; nullable
    /// because `/v1/documents` (M2 path) still creates docs without
    /// one. M14 plans to backfill via a converter→Yrs job.
    pub manifest_url: Option<String>,
    pub thumbnail_url: Option<String>,
    /// Document kind — `"design"` (default) or `"board"`. Set on
    /// create; never NULL thanks to the column's DEFAULT + CHECK.
    pub kind: String,
    /// Source document for forks (migration 0039). NULL for every
    /// row that wasn't created via `POST /v1/documents/{id}/fork`.
    pub forked_from_document_id: Option<Uuid>,
}

/// Row shape from the list query, augmented with the requesting user's
/// optional per-doc ACL role so the handler can apply the precedence rule
/// without an N+1 lookup.
pub(crate) struct DocumentListRow {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub project_id: Option<Uuid>,
    pub name: String,
    pub owner_user_id: Uuid,
    pub schema_version: i32,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub manifest_url: Option<String>,
    pub thumbnail_url: Option<String>,
    pub kind: String,
    pub forked_from_document_id: Option<Uuid>,
    pub acl_role: Option<String>,
}

impl DocumentListRow {
    pub fn into_document_row(self) -> DocumentRow {
        DocumentRow {
            id: self.id,
            workspace_id: self.workspace_id,
            project_id: self.project_id,
            name: self.name,
            owner_user_id: self.owner_user_id,
            schema_version: self.schema_version,
            created_at: self.created_at,
            updated_at: self.updated_at,
            manifest_url: self.manifest_url,
            thumbnail_url: self.thumbnail_url,
            kind: self.kind,
            forked_from_document_id: self.forked_from_document_id,
        }
    }
}

/// Build a prefix-matching tsquery string from raw user input.
///
/// Splits on whitespace, escapes each token's tsquery-special chars,
/// appends `:*` so partial typing ("navi" → "Navigation") still
/// matches, and ANDs the tokens together with `&`. Returns `None`
/// when the input has no tokens after sanitisation, which lets the
/// SQL fall back to the no-filter branch cleanly.
///
/// The escape pass strips characters with structural meaning in
/// `to_tsquery` (`& | ! ( ) : * ' \\`) rather than escaping them,
/// because `to_tsquery` rejects malformed input outright and there
/// is no useful interpretation of those characters in a Figma file
/// name. `websearch_to_tsquery` would be more forgiving but it
/// doesn't support prefix matching, and prefix is the whole point
/// of typing "navi" into the search box.
pub(crate) fn build_prefix_tsquery(q: &str) -> Option<String> {
    let tokens: Vec<String> = q
        .split_whitespace()
        .map(|word| {
            word.chars()
                .filter(|c| !matches!(c, '&' | '|' | '!' | '(' | ')' | ':' | '*' | '\'' | '\\'))
                .collect::<String>()
        })
        .filter(|s| !s.is_empty())
        .map(|s| format!("{s}:*"))
        .collect();
    if tokens.is_empty() {
        None
    } else {
        Some(tokens.join(" & "))
    }
}

/// How the SELECT should filter on `query`. Centralises the
/// empty/short-input/long-input decision so `list` and `list_for_org`
/// stay aligned and the SQL only has to handle one boolean per branch.
pub(crate) enum SearchMode {
    /// No `query` (or it sanitised to nothing) — skip name filtering.
    None,
    /// Single-character input. tsquery prefix matching tends to drop
    /// stop-letters under the 'simple' config; ILIKE on a trailing
    /// wildcard is more predictable for "n" → "Navigation".
    Ilike(String),
    /// Multi-character input. Use prefix tsquery so partial words
    /// rank correctly.
    Fts(String),
}

impl SearchMode {
    pub(crate) fn from(query: Option<&str>) -> Self {
        let Some(q) = query.map(str::trim).filter(|s| !s.is_empty()) else {
            return Self::None;
        };
        if q.chars().count() == 1 {
            return Self::Ilike(format!("%{q}%"));
        }
        match build_prefix_tsquery(q) {
            Some(fts) => Self::Fts(fts),
            // Sanitisation stripped everything — fall back to ILIKE
            // so the user still gets *some* result rather than a
            // silently-empty page.
            None => Self::Ilike(format!("%{q}%")),
        }
    }

    pub(crate) fn ilike_pattern(&self) -> Option<&str> {
        match self {
            Self::Ilike(p) => Some(p.as_str()),
            _ => None,
        }
    }

    pub(crate) fn fts_query(&self) -> Option<&str> {
        match self {
            Self::Fts(p) => Some(p.as_str()),
            _ => None,
        }
    }
}

pub(crate) mod repo {
    use super::*;

    /// Create an empty design or board.
    pub async fn create_with_kind(
        pool: &PgPool,
        workspace_id: Uuid,
        project_id: Option<Uuid>,
        name: &str,
        owner_user_id: Uuid,
        kind: &str,
    ) -> Result<DocumentRow, ApiError> {
        create_full(
            pool,
            workspace_id,
            project_id,
            name,
            owner_user_id,
            None,
            None,
            kind,
        )
        .await
    }

    /// A duplicate inherits the source manifest, thumbnail, and document kind.
    #[allow(clippy::too_many_arguments)]
    pub async fn create_full_for_duplicate(
        pool: &PgPool,
        workspace_id: Uuid,
        project_id: Option<Uuid>,
        name: &str,
        owner_user_id: Uuid,
        manifest_url: Option<&str>,
        thumbnail_url: Option<&str>,
        kind: &str,
    ) -> Result<DocumentRow, ApiError> {
        create_full(
            pool,
            workspace_id,
            project_id,
            name,
            owner_user_id,
            manifest_url,
            thumbnail_url,
            kind,
        )
        .await
    }

    /// Create an imported design with its converted manifest and thumbnail.
    pub async fn create_with_manifest(
        pool: &PgPool,
        workspace_id: Uuid,
        project_id: Option<Uuid>,
        name: &str,
        owner_user_id: Uuid,
        manifest_url: Option<&str>,
        thumbnail_url: Option<&str>,
    ) -> Result<DocumentRow, ApiError> {
        // Imports always produce design documents; boards never
        // come in via the converter today. If that changes the
        // import handler can switch to `create_full` directly.
        create_full(
            pool,
            workspace_id,
            project_id,
            name,
            owner_user_id,
            manifest_url,
            thumbnail_url,
            "design",
        )
        .await
    }

    /// Single point that owns the documents INSERT — every other
    /// create_* helper composes onto this so the column list,
    /// RETURNING shape, and CHECK-constraint surface stay aligned.
    #[allow(clippy::too_many_arguments)]
    async fn create_full(
        pool: &PgPool,
        workspace_id: Uuid,
        project_id: Option<Uuid>,
        name: &str,
        owner_user_id: Uuid,
        manifest_url: Option<&str>,
        thumbnail_url: Option<&str>,
        kind: &str,
    ) -> Result<DocumentRow, ApiError> {
        let id = Uuid::now_v7();
        Ok(sqlx::query_as!(
            DocumentRow,
            r#"
            INSERT INTO documents (id, workspace_id, project_id, name, owner_user_id, storage_bucket, manifest_url, thumbnail_url, kind)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
            RETURNING id, workspace_id, project_id, name, owner_user_id, schema_version, created_at, updated_at, manifest_url, thumbnail_url, kind, forked_from_document_id
            "#,
            id,
            workspace_id,
            project_id,
            name,
            owner_user_id,
            DEFAULT_STORAGE_BUCKET,
            manifest_url,
            thumbnail_url,
            kind,
        )
        .fetch_one(pool)
        .await?)
    }

    pub async fn find(pool: &PgPool, id: Uuid) -> Result<Option<DocumentRow>, ApiError> {
        Ok(sqlx::query_as!(
            DocumentRow,
            r#"
            SELECT id, workspace_id, project_id, name, owner_user_id, schema_version, created_at, updated_at, manifest_url, thumbnail_url, kind, forked_from_document_id
            FROM documents
            WHERE id = $1 AND deleted_at IS NULL
            "#,
            id
        )
        .fetch_optional(pool)
        .await?)
    }

    /// Aggregated filter shape consumed by [`list`]. Keeps the
    /// public-facing handler readable as new filters land and
    /// lets us pass any subset without an explosion of overloads.
    pub struct ListFilter<'a> {
        pub workspace_id: Uuid,
        pub project: Option<Uuid>,
        pub drafts_only: bool,
        pub trash: bool,
        pub query: Option<&'a str>,
        pub shared_with_me: bool,
        pub user_id: Uuid,
        pub limit: i64,
        pub offset: i64,
        /// Optional cursor `(updated_at, id)` — when set, the
        /// SELECT appends `(updated_at, id) < ($ts, $id)` to keep
        /// paging stable across ties on `updated_at`.
        pub cursor: Option<(DateTime<Utc>, Uuid)>,
        /// Optional `?tag=foo` — when `Some`, narrows the result
        /// to docs carrying that tag via an EXISTS subquery on
        /// `document_tags`. Already validated by the handler so
        /// the repo layer can trust the value verbatim. Single
        /// tag only for now; future could accept `?tags=a,b` for
        /// AND-style multi-tag filtering.
        pub tag: Option<&'a str>,
        /// Optional `?owner=me` — when `true`, the SQL adds
        /// `d.owner_user_id = $user_id` so the listing is
        /// narrowed to docs the caller owns. Handler validates
        /// the value is exactly `"me"` (any other string 400s)
        /// before flipping this flag.
        pub owner_is_me: bool,
        /// Optional `?kind=design|board` — when `Some`, narrows
        /// the listing to that kind. Already validated against
        /// the {"design","board"} allow-list by the handler so
        /// the repo can substitute it into the SQL verbatim.
        pub kind: Option<&'a str>,
        /// Optional pre-built prefix tsquery string targeting the
        /// `documents.text_content_fts` column. When `Some`, the
        /// SELECT adds an extra `text_content_fts @@ to_tsquery(...)`
        /// predicate AND-ed with the existing name filter so both
        /// must match. The handler already ran the value through
        /// `build_prefix_tsquery`, so the repo can hand it to
        /// `to_tsquery` verbatim. `None` short-circuits the
        /// predicate. NOTE: until the snapshot-walker worker ships,
        /// `text_content` is NULL on every row and this predicate
        /// matches nothing — see the `?content=` doc on
        /// [`ListQuery`] for the gap.
        pub content_fts: Option<&'a str>,
    }

    /// M14.x: cross-workspace listing scoped to an organization.
    /// The caller's role is computed per row via the same
    /// (acl,owner,workspace) precedence rule the per-workspace
    /// path uses. Rows where the caller has no effective access
    /// are filtered out.
    #[allow(clippy::too_many_arguments)]
    pub async fn list_for_org(
        pool: &PgPool,
        org_id: Uuid,
        user_id: Uuid,
        drafts_only: bool,
        trash: bool,
        query: Option<&str>,
        shared_with_me: bool,
        limit: i64,
        offset: i64,
        cursor: Option<(DateTime<Utc>, Uuid)>,
        tag: Option<&str>,
        owner_is_me: bool,
        kind: Option<&str>,
        // Pre-built prefix tsquery for `documents.text_content_fts`.
        // See [`ListFilter::content_fts`] for the contract. NULL =
        // no body-text filter, so legacy callers (and every
        // pre-0042 client) keep their existing semantics.
        content_fts: Option<&str>,
    ) -> Result<Vec<DocumentResponse>, ApiError> {
        // Same mode-pick as `list` — see comment there.
        let mode = SearchMode::from(query);
        let ilike_pattern = mode.ilike_pattern();
        let fts_query = mode.fts_query();
        // Split the cursor into per-column scalars so the SQL can
        // short-circuit when either side is NULL — matches the
        // pattern used for `ilike_pattern` / `fts_query`.
        let (cur_ts, cur_id) = match cursor {
            Some((ts, id)) => (Some(ts), Some(id)),
            None => (None, None),
        };
        let rows = sqlx::query!(
            r#"
            SELECT d.id, d.workspace_id, d.project_id, d.name, d.owner_user_id,
                   d.schema_version, d.created_at, d.updated_at, d.manifest_url,
                   d.thumbnail_url, d.kind, d.forked_from_document_id,
                   a.role AS "acl_role?: String",
                   wm.role AS "ws_role?: String"
            FROM documents d
            JOIN workspaces w ON w.id = d.workspace_id
            LEFT JOIN document_acl a
                   ON a.document_id = d.id
                  AND a.principal_type = 'user'
                  AND a.principal_id = $2
            LEFT JOIN workspace_members wm
                   ON wm.workspace_id = d.workspace_id
                  AND wm.user_id = $2
            WHERE w.organization_id = $1
              AND w.deleted_at IS NULL
              AND (CASE WHEN $5::bool THEN d.deleted_at IS NOT NULL
                                      ELSE d.deleted_at IS NULL
                   END)
              AND (NOT $6::bool OR d.project_id IS NULL)
              AND ($7::text IS NULL OR d.name ILIKE $7)
              AND ($8::text IS NULL OR d.name_fts @@ to_tsquery('simple', $8))
              AND (NOT $9::bool OR (a.role IS NOT NULL AND d.owner_user_id <> $2))
              -- Caller must have some effective access on the row:
              -- workspace member OR ACL grant OR is the owner.
              AND (wm.role IS NOT NULL OR a.role IS NOT NULL OR d.owner_user_id = $2)
              AND ($10::timestamptz IS NULL OR (d.updated_at, d.id) < ($10, $11))
              -- ?tag=foo: narrow to docs that carry the tag. EXISTS
              -- keeps the row de-duplicated even when a doc carries
              -- multiple tags. TODO: future could accept
              -- `?tags=a,b` and chain EXISTS clauses for AND.
              AND ($12::text IS NULL OR EXISTS (
                SELECT 1 FROM document_tags dt
                WHERE dt.document_id = d.id AND dt.tag = $12
              ))
              -- ?owner=me: narrow to docs the caller owns. The flag
              -- short-circuits to `TRUE` (no-op) when unset, so the
              -- predicate is free on the default list path.
              AND (NOT $13::bool OR d.owner_user_id = $2)
              -- ?kind=design|board: same predicate the workspace-
              -- scoped `list` uses. NULL = no filter.
              AND ($14::text IS NULL OR d.kind = $14)
              -- ?content=foo: full-text search across the doc
              -- body (text harvested from snapshots) via the GIN
              -- index from migration 0042. AND-combines with the
              -- name filter so both must match when both are set.
              -- NOTE: `text_content` is NULL on every row until
              -- the snapshot-walker worker ships — see the gap
              -- doc on `ListQuery::content`.
              AND ($15::text IS NULL OR d.text_content_fts @@ to_tsquery('simple', $15))
            ORDER BY
              CASE WHEN $8::text IS NULL THEN 0
                   ELSE ts_rank(d.name_fts, to_tsquery('simple', $8))
              END DESC,
              d.sort_order DESC,
              d.updated_at DESC
            LIMIT $3 OFFSET $4
            "#,
            org_id,
            user_id,
            limit,
            offset,
            trash,
            drafts_only,
            ilike_pattern,
            fts_query,
            shared_with_me,
            cur_ts,
            cur_id,
            tag,
            owner_is_me,
            kind,
            content_fts,
        )
        .fetch_all(pool)
        .await?;
        let out = rows
            .into_iter()
            .map(|r| {
                let acl_role = r.acl_role.as_deref().and_then(|s| s.parse().ok());
                let ws_role: Option<figma_domain::tenancy::WorkspaceRole> =
                    r.ws_role.as_deref().and_then(|s| s.parse().ok());
                let effective = effective_doc_role(ws_role, acl_role, r.owner_user_id == user_id);
                DocumentResponse {
                    id: r.id,
                    workspace_id: r.workspace_id,
                    project_id: r.project_id,
                    name: r.name,
                    owner_user_id: r.owner_user_id,
                    schema_version: r.schema_version,
                    created_at: r.created_at,
                    updated_at: r.updated_at,
                    document_revision: None,
                    last_viewed_at: None,
                    your_role: effective.map(|e| e.as_str().to_owned()),
                    manifest_url: r.manifest_url,
                    thumbnail_url: r.thumbnail_url,
                    // Cross-org listing emits empty tag arrays; the
                    // org-scoped UI doesn't render the tag column
                    // today. Workspace-scoped `list_documents`
                    // hydrates tags via a batched fan-out (M0+).
                    tags: Vec::new(),
                    kind: r.kind,
                    forked_from_document_id: r.forked_from_document_id,
                }
            })
            .collect();
        Ok(out)
    }

    pub async fn list(pool: &PgPool, f: ListFilter<'_>) -> Result<Vec<DocumentListRow>, ApiError> {
        // Translate `query` into one of three modes:
        //   1. None/empty   → no name filter, sort by sort_order+updated_at.
        //   2. 1 char       → ILIKE fallback (prefix tsquery is too noisy
        //                     for single-character input and 'simple'
        //                     tokeniser tends to drop stop-letters).
        //   3. ≥2 chars     → tsvector + ts_rank with prefix matching so
        //                     "navi" still resolves to "Navigation".
        // We materialise both shapes as Optionals and let the SQL pick
        // exactly one via NULL guards — keeps query_as! happy with a
        // single compile-time-checked statement.
        let mode = SearchMode::from(f.query);
        let ilike_pattern = mode.ilike_pattern();
        let fts_query = mode.fts_query();
        // Cursor → (updated_at, id) scalars, mirroring the
        // org-scoped helper. NULL params let the SQL skip the
        // predicate on cursor-less first-page calls.
        let (cur_ts, cur_id) = match f.cursor {
            Some((ts, id)) => (Some(ts), Some(id)),
            None => (None, None),
        };
        // Single SQL keeps query planning simple. The filter
        // flags ride as scalar params; predicates short-circuit
        // when the corresponding param is NULL/false. The base
        // (workspace_id, updated_at DESC) index covers the hot
        // path; the extra predicates run on the already-narrow
        // row set. The GIN(name_fts) index from migration 0028
        // backs the FTS branch.
        Ok(sqlx::query_as!(
            DocumentListRow,
            r#"
            SELECT d.id, d.workspace_id, d.project_id, d.name, d.owner_user_id,
                   d.schema_version, d.created_at, d.updated_at, d.manifest_url,
                   d.thumbnail_url, d.kind, d.forked_from_document_id,
                   a.role AS "acl_role?: String"
            FROM documents d
            LEFT JOIN document_acl a
                   ON a.document_id = d.id
                  AND a.principal_type = 'user'
                  AND a.principal_id = $3
            WHERE d.workspace_id = $1
              AND (CASE WHEN $6::bool THEN d.deleted_at IS NOT NULL
                                      ELSE d.deleted_at IS NULL
                   END)
              AND ($2::uuid IS NULL OR d.project_id = $2)
              AND (NOT $7::bool OR d.project_id IS NULL)
              AND ($8::text IS NULL OR d.name ILIKE $8)
              AND ($9::text IS NULL OR d.name_fts @@ to_tsquery('simple', $9))
              AND (NOT $10::bool OR (a.role IS NOT NULL AND d.owner_user_id <> $3))
              AND ($11::timestamptz IS NULL OR (d.updated_at, d.id) < ($11, $12))
              -- ?tag=foo: narrow to docs that carry the tag. EXISTS
              -- keeps the row de-duplicated even when a doc carries
              -- multiple tags. TODO: future could accept
              -- `?tags=a,b` and chain EXISTS clauses for AND.
              AND ($13::text IS NULL OR EXISTS (
                SELECT 1 FROM document_tags dt
                WHERE dt.document_id = d.id AND dt.tag = $13
              ))
              -- ?owner=me: narrow to docs the caller owns. The flag
              -- short-circuits to `TRUE` (no-op) when unset, so the
              -- predicate is free on the default list path.
              AND (NOT $14::bool OR d.owner_user_id = $3)
              -- ?kind=design|board: narrow to docs of the given
              -- kind. NULL param = no filter, so legacy clients
              -- that don't know about boards still see every row.
              -- Backed by the `documents_workspace_kind_idx`
              -- partial index from migration 0035.
              AND ($15::text IS NULL OR d.kind = $15)
              -- ?content=foo: full-text search across the doc
              -- body (text harvested from snapshots) via the GIN
              -- index from migration 0042. AND-combines with the
              -- $9 name predicate so both must match when both
              -- are set. NOTE: until the snapshot-walker worker
              -- backfills `text_content`, every row's body is
              -- NULL and this predicate matches nothing — see
              -- the gap doc on `ListQuery::content`.
              AND ($16::text IS NULL OR d.text_content_fts @@ to_tsquery('simple', $16))
            ORDER BY
              CASE WHEN $9::text IS NULL THEN 0
                   ELSE ts_rank(d.name_fts, to_tsquery('simple', $9))
              END DESC,
              d.sort_order DESC,
              d.updated_at DESC
            LIMIT $4 OFFSET $5
            "#,
            f.workspace_id,
            f.project,
            f.user_id,
            f.limit,
            f.offset,
            f.trash,
            f.drafts_only,
            ilike_pattern,
            fts_query,
            f.shared_with_me,
            cur_ts,
            cur_id,
            f.tag,
            f.owner_is_me,
            f.kind,
            f.content_fts,
        )
        .fetch_all(pool)
        .await?)
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn list_accessible(
        pool: &PgPool,
        user_id: Uuid,
        drafts_only: bool,
        trash: bool,
        project: Option<Uuid>,
        query: Option<&str>,
        shared_with_me: bool,
        recent: bool,
        limit: i64,
        offset: i64,
        cursor: Option<(DateTime<Utc>, Uuid)>,
        tag: Option<&str>,
        owner_is_me: bool,
        kind: Option<&str>,
        content_fts: Option<&str>,
    ) -> Result<Vec<DocumentResponse>, ApiError> {
        let mode = SearchMode::from(query);
        let ilike_pattern = mode.ilike_pattern();
        let fts_query = mode.fts_query();
        let (cur_ts, cur_id) = match cursor {
            Some((ts, id)) => (Some(ts), Some(id)),
            None => (None, None),
        };
        let rows = sqlx::query(
            r#"
            SELECT d.id, d.workspace_id, d.project_id, d.name, d.owner_user_id,
                   d.schema_version, d.created_at, d.updated_at, d.manifest_url,
                   d.thumbnail_url, d.kind, d.forked_from_document_id,
                   rv.viewed_at AS last_viewed_at,
                   a.role AS acl_role,
                   wm.role AS ws_role
            FROM documents d
            JOIN workspaces w ON w.id = d.workspace_id
            LEFT JOIN document_acl a
                   ON a.document_id = d.id
                  AND a.principal_type = 'user'
                  AND a.principal_id = $1
            LEFT JOIN workspace_members wm
                   ON wm.workspace_id = d.workspace_id
                  AND wm.user_id = $1
            LEFT JOIN document_recent_views rv
                   ON rv.document_id = d.id
                  AND rv.user_id = $1
            WHERE w.deleted_at IS NULL
              AND (CASE WHEN $4::bool THEN d.deleted_at IS NOT NULL
                                      ELSE d.deleted_at IS NULL
                   END)
              AND ($5::uuid IS NULL OR d.project_id = $5)
              AND (NOT $6::bool OR d.project_id IS NULL)
              AND ($7::text IS NULL OR d.name ILIKE $7)
              AND ($8::text IS NULL OR d.name_fts @@ to_tsquery('simple', $8))
              AND (NOT $9::bool OR (a.role IS NOT NULL AND d.owner_user_id <> $1))
              AND (NOT $10::bool OR rv.viewed_at IS NOT NULL)
              AND (wm.role IS NOT NULL OR a.role IS NOT NULL OR d.owner_user_id = $1)
              AND ($11::timestamptz IS NULL OR ((CASE WHEN $10::bool THEN rv.viewed_at ELSE d.updated_at END), d.id) < ($11, $12))
              AND ($13::text IS NULL OR EXISTS (
                SELECT 1 FROM document_tags dt
                WHERE dt.document_id = d.id AND dt.tag = $13
              ))
              AND (NOT $14::bool OR d.owner_user_id = $1)
              AND ($15::text IS NULL OR d.kind = $15)
              AND ($16::text IS NULL OR d.text_content_fts @@ to_tsquery('simple', $16))
            ORDER BY
              CASE WHEN $10::bool THEN rv.viewed_at END DESC NULLS LAST,
              CASE WHEN $8::text IS NULL THEN 0
                   ELSE ts_rank(d.name_fts, to_tsquery('simple', $8))
              END DESC,
              d.sort_order DESC,
              d.updated_at DESC
            LIMIT $2 OFFSET $3
            "#,
        )
        .bind(user_id)
        .bind(limit)
        .bind(offset)
        .bind(trash)
        .bind(project)
        .bind(drafts_only)
        .bind(ilike_pattern)
        .bind(fts_query)
        .bind(shared_with_me)
        .bind(recent)
        .bind(cur_ts)
        .bind(cur_id)
        .bind(tag)
        .bind(owner_is_me)
        .bind(kind)
        .bind(content_fts)
        .fetch_all(pool)
        .await?;

        rows.into_iter()
            .map(|row| {
                let acl_role: Option<String> = row.try_get("acl_role")?;
                let ws_role_raw: Option<String> = row.try_get("ws_role")?;
                let acl_role_parsed = acl_role.as_deref().and_then(|s| s.parse().ok());
                let ws_role = ws_role_raw.as_deref().and_then(|s| s.parse().ok());
                let owner_user_id: Uuid = row.try_get("owner_user_id")?;
                let effective =
                    effective_doc_role(ws_role, acl_role_parsed, owner_user_id == user_id);
                Ok(DocumentResponse {
                    id: row.try_get("id")?,
                    workspace_id: row.try_get("workspace_id")?,
                    project_id: row.try_get("project_id")?,
                    name: row.try_get("name")?,
                    owner_user_id,
                    schema_version: row.try_get("schema_version")?,
                    created_at: row.try_get("created_at")?,
                    updated_at: row.try_get("updated_at")?,
                    document_revision: None,
                    last_viewed_at: row.try_get("last_viewed_at")?,
                    your_role: effective.map(|e| e.as_str().to_owned()),
                    manifest_url: row.try_get("manifest_url")?,
                    thumbnail_url: row.try_get("thumbnail_url")?,
                    tags: Vec::new(),
                    kind: row.try_get("kind")?,
                    forked_from_document_id: row.try_get("forked_from_document_id")?,
                })
            })
            .collect::<Result<Vec<_>, sqlx::Error>>()
            .map_err(ApiError::from)
    }

    pub async fn touch_recent_view(
        pool: &PgPool,
        document_id: Uuid,
        user_id: Uuid,
    ) -> Result<(), ApiError> {
        sqlx::query(
            r#"
            INSERT INTO document_recent_views (document_id, user_id, viewed_at)
            VALUES ($1, $2, now())
            ON CONFLICT (document_id, user_id)
            DO UPDATE SET viewed_at = EXCLUDED.viewed_at
            "#,
        )
        .bind(document_id)
        .bind(user_id)
        .execute(pool)
        .await?;
        Ok(())
    }

    pub async fn set_thumbnail(pool: &PgPool, id: Uuid, url: &str) -> Result<(), ApiError> {
        sqlx::query!(
            r#"UPDATE documents SET thumbnail_url = $2, updated_at = now() WHERE id = $1 AND deleted_at IS NULL"#,
            id,
            url,
        )
        .execute(pool)
        .await?;
        Ok(())
    }

    pub async fn rename(pool: &PgPool, id: Uuid, name: &str) -> Result<(), ApiError> {
        sqlx::query!(
            r#"
            UPDATE documents
            SET name = $2, updated_at = now()
            WHERE id = $1 AND deleted_at IS NULL
            "#,
            id,
            name
        )
        .execute(pool)
        .await?;
        Ok(())
    }

    pub async fn move_project(
        pool: &PgPool,
        id: Uuid,
        project_id: Option<Uuid>,
    ) -> Result<(), ApiError> {
        sqlx::query!(
            r#"
            UPDATE documents
            SET project_id = $2, updated_at = now()
            WHERE id = $1 AND deleted_at IS NULL
            "#,
            id,
            project_id
        )
        .execute(pool)
        .await?;
        Ok(())
    }
}

fn into_dto(row: DocumentRow, role: Option<DocRole>) -> DocumentResponse {
    DocumentResponse {
        id: row.id,
        workspace_id: row.workspace_id,
        project_id: row.project_id,
        name: row.name,
        owner_user_id: row.owner_user_id,
        schema_version: row.schema_version,
        created_at: row.created_at,
        updated_at: row.updated_at,
        document_revision: None,
        last_viewed_at: None,
        your_role: role.map(|r| r.as_str().to_owned()),
        manifest_url: row.manifest_url,
        thumbnail_url: row.thumbnail_url,
        // Per-doc paths (get / create / import / duplicate) don't
        // hydrate tags — they're attached during list_documents via
        // a batched fan-out and stay empty otherwise. Clients that
        // need tags on a single doc can read them off the list
        // response or hit `GET /v1/workspaces/{id}/tags`.
        tags: Vec::new(),
        kind: row.kind,
        forked_from_document_id: row.forked_from_document_id,
    }
}

/// Document-kind allow-list. The DB CHECK enforces this in the
/// last line of defence; the API layer validates earlier so the
/// caller gets a 400 instead of a raw constraint violation.
pub(crate) fn normalize_document_kind(raw: Option<&str>) -> Result<&'static str, ApiError> {
    match raw
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("design")
    {
        "design" => Ok("design"),
        "board" => Ok("board"),
        _ => Err(ApiError::BadRequest(
            "kind must be 'design' or 'board'".to_owned(),
        )),
    }
}

/// `POST /v1/documents/reorder` — bulk-update `documents.sort_order`
/// for a set of documents in a single transaction.
///
/// Body: `ReorderDocumentsRequest { orders: [{ document_id, sort_order }] }`.
///
/// Caller must have at least Editor on EACH document's workspace.
/// We collect every distinct (document, workspace) pair, fetch the
/// rows + their workspaces in one round-trip, then do the role check
/// per-distinct-workspace so a 200-doc reorder doesn't issue 200
/// member-table lookups. Returns 204 on success.
///
/// Validation:
///   * `orders` ≤ 200 entries (matches the file-grid's 200-doc cap).
///   * `orders` non-empty.
///   * `document_id`s must be unique within the request — accepting
///     duplicates would race within the same transaction and the
///     resulting order would depend on insert order, so we reject
///     up front with a 400.
///
/// The cap is intentionally cheap to enforce — a 201-row reorder is
/// almost certainly a frontend bug, and a chunked client can split
/// the payload across calls.
pub async fn reorder_documents(
    State(state): State<AppState>,
    claims: AuthClaims,
    Json(req): Json<figma_protocol::rest::ReorderDocumentsRequest>,
) -> Result<StatusCode, ApiError> {
    const MAX_REORDER_ENTRIES: usize = 200;

    let user_id = claims.user_id()?;

    if req.orders.is_empty() {
        return Err(ApiError::BadRequest("orders must not be empty".to_owned()));
    }
    if req.orders.len() > MAX_REORDER_ENTRIES {
        return Err(ApiError::BadRequest(format!(
            "orders must contain at most {} entries",
            MAX_REORDER_ENTRIES
        )));
    }

    // Reject duplicates so the transaction is deterministic — see
    // doc-comment. HashSet over a small Vec is fine at n≤200.
    let mut seen = std::collections::HashSet::with_capacity(req.orders.len());
    for entry in &req.orders {
        if !seen.insert(entry.document_id) {
            return Err(ApiError::BadRequest(format!(
                "duplicate document_id in orders: {}",
                entry.document_id
            )));
        }
    }
    drop(seen);

    let doc_ids: Vec<Uuid> = req.orders.iter().map(|e| e.document_id).collect();

    // Pull each row's workspace in one round-trip so the auth check
    // below is O(distinct workspaces) rather than O(docs). Includes
    // soft-deleted rows on purpose — reordering trash is harmless,
    // and any client that wanted to do it has already paid the
    // editor-role tax for that workspace.
    let rows = sqlx::query!(
        r#"SELECT id, workspace_id FROM documents WHERE id = ANY($1)"#,
        &doc_ids,
    )
    .fetch_all(&state.pg)
    .await?;

    if rows.len() != doc_ids.len() {
        // At least one document was missing — surfaces as 404 to
        // match the per-document handlers' convention.
        return Err(ApiError::NotFound);
    }

    // Deduplicate workspaces before hitting the membership table.
    let mut workspaces: Vec<Uuid> = rows.iter().map(|r| r.workspace_id).collect();
    workspaces.sort();
    workspaces.dedup();
    for workspace_id in &workspaces {
        require_workspace_role(&state.pg, user_id, *workspace_id, WorkspaceRole::Editor).await?;
    }

    // Single transaction so partial failure can't leave the grid in
    // a half-reordered state. Each UPDATE is a primary-key hit, so
    // the loop is cheap even at the 200-row cap.
    let mut tx = state.pg.begin().await?;
    for entry in &req.orders {
        sqlx::query!(
            r#"UPDATE documents SET sort_order = $2 WHERE id = $1 AND deleted_at IS NULL"#,
            entry.document_id,
            entry.sort_order,
        )
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;

    // Audit one row per touched workspace. The reorder call almost
    // always targets a single grid (i.e. one workspace), but the
    // permission walk above already dedupes the Vec so this loop is
    // bounded by `workspaces.len()`, not `orders.len()`.
    let count = req.orders.len();
    for workspace_id in &workspaces {
        if let Err(e) = crate::audit::record(
            &state.pg,
            state.nats.as_ref(),
            *workspace_id,
            Some(user_id),
            "workspace.docs_reordered",
            "workspace",
            Some(*workspace_id),
            Some(&format!("count={}", count)),
        )
        .await
        {
            tracing::warn!(error = ?e, "audit log write failed");
        }
    }

    Ok(StatusCode::NO_CONTENT)
}

// ── Bulk operations ────────────────────────────────────────────────────────
//
// The files-page multi-select UI fans out trash / restore / move
// over up to 200 docs at a time. Each handler shares the same
// permission walk: pull every (id, workspace_id) pair in one
// SELECT, group the distinct workspaces, then verify Editor+ in
// each one via the existing helper. After that the mutation runs
// inside a single transaction so partial failures can't leave a
// half-applied batch.

/// Hard cap on the document_ids vec. Matches the M14.x reorder
/// cap (the file grid maxes out at 200 selectable rows).
const MAX_BULK_ENTRIES: usize = 200;

/// Pre-flight for the bulk handlers. Validates the input vec
/// (non-empty + within cap), pulls every doc row's workspace,
/// enforces Editor+ on each distinct workspace, and returns the
/// `(doc_id → workspace_id)` mapping plus the deduped workspace
/// list (handy for the audit fan-out).
///
/// Missing rows surface as 404. Wrong workspace role surfaces as
/// 403 via `require_workspace_role`.
async fn bulk_doc_permission_walk(
    pool: &PgPool,
    user_id: Uuid,
    document_ids: &[Uuid],
) -> Result<(Vec<(Uuid, Uuid)>, Vec<Uuid>), ApiError> {
    if document_ids.is_empty() {
        return Err(ApiError::BadRequest(
            "document_ids must not be empty".to_owned(),
        ));
    }
    if document_ids.len() > MAX_BULK_ENTRIES {
        return Err(ApiError::BadRequest(format!(
            "document_ids must contain at most {} entries",
            MAX_BULK_ENTRIES
        )));
    }

    // Dedup the input list — accepting duplicates would skew the
    // audit `count=` and the response totals, and the underlying
    // UPDATE would touch the same row twice for no reason.
    let mut seen = std::collections::HashSet::with_capacity(document_ids.len());
    for id in document_ids {
        if !seen.insert(*id) {
            return Err(ApiError::BadRequest(format!(
                "duplicate document_id in document_ids: {}",
                id
            )));
        }
    }
    drop(seen);

    // One round-trip pulls every owning workspace; include
    // soft-deleted rows because `bulk-restore` operates on them.
    let rows = sqlx::query!(
        r#"SELECT id, workspace_id FROM documents WHERE id = ANY($1)"#,
        document_ids,
    )
    .fetch_all(pool)
    .await?;

    if rows.len() != document_ids.len() {
        return Err(ApiError::NotFound);
    }

    let pairs: Vec<(Uuid, Uuid)> = rows.iter().map(|r| (r.id, r.workspace_id)).collect();

    let mut workspaces: Vec<Uuid> = pairs.iter().map(|(_, ws)| *ws).collect();
    workspaces.sort();
    workspaces.dedup();
    // O(distinct workspaces) membership lookups rather than O(docs).
    for workspace_id in &workspaces {
        require_workspace_role(pool, user_id, *workspace_id, WorkspaceRole::Editor).await?;
    }

    Ok((pairs, workspaces))
}

/// Fan out audit rows over the touched workspaces. Each call gets
/// the same action + note=`count=<docs in workspace>`. Best-effort;
/// audit write failures don't block the response.
async fn audit_bulk_workspaces(
    pool: &PgPool,
    nats: Option<&async_nats::Client>,
    user_id: Uuid,
    pairs: &[(Uuid, Uuid)],
    workspaces: &[Uuid],
    action: &'static str,
    extra_note: Option<&str>,
) {
    for workspace_id in workspaces {
        let count = pairs.iter().filter(|(_, ws)| ws == workspace_id).count();
        let note = match extra_note {
            Some(extra) => format!("{},count={}", extra, count),
            None => format!("count={}", count),
        };
        if let Err(e) = crate::audit::record(
            pool,
            nats,
            *workspace_id,
            Some(user_id),
            action,
            "workspace",
            Some(*workspace_id),
            Some(&note),
        )
        .await
        {
            tracing::warn!(error = ?e, "audit log write failed");
        }
    }
}

/// `POST /v1/documents/bulk-trash` — soft-delete every doc in the
/// batch. Already-trashed rows are silently skipped and counted
/// separately so the UI can render an informative toast. Editor+
/// on each owning workspace; up to 200 docs per call. Single tx.
pub async fn bulk_trash_documents(
    State(state): State<AppState>,
    claims: AuthClaims,
    Json(req): Json<BulkDocumentIdsRequest>,
) -> Result<Json<BulkTrashResponse>, ApiError> {
    let user_id = claims.user_id()?;
    let (pairs, workspaces) =
        bulk_doc_permission_walk(&state.pg, user_id, &req.document_ids).await?;

    let mut tx = state.pg.begin().await?;
    // The WHERE deleted_at IS NULL guard makes the UPDATE a no-op
    // for already-trashed rows; `rows_affected` then tells us how
    // many we actually flipped so the response totals stay honest.
    let event_at = Utc::now();
    let changed = sqlx::query_as::<_, (Uuid, i64)>(
        r#"
        UPDATE documents
        SET deleted_at = $2
        WHERE id = ANY($1) AND deleted_at IS NULL
        RETURNING id, latest_snapshot_seq
        "#,
    )
    .bind(&req.document_ids)
    .bind(event_at)
    .fetch_all(&mut *tx)
    .await?;
    let events: Vec<DocEventPayload> = changed
        .iter()
        .map(|row| DocEventPayload {
            event_id: Uuid::now_v7(),
            kind: "trashed".to_owned(),
            document_id: row.0,
            actor_user_id: user_id,
            at: event_at,
            revision: Some(row.1),
            previous_revision: Some(row.1),
            source_snapshot_seq: None,
            operation_id: None,
            branch_id: None,
            reload_required: true,
        })
        .collect();
    for event in &events {
        enqueue_document_event(&mut tx, event).await?;
    }
    tx.commit().await?;
    for event in &events {
        publish_document_event_fast_path(&state, event).await;
    }

    let trashed_count = changed.len() as i64;
    let total = req.document_ids.len() as i64;
    let skipped_count = total - trashed_count;

    audit_bulk_workspaces(
        &state.pg,
        state.nats.as_ref(),
        user_id,
        &pairs,
        &workspaces,
        "workspace.docs_bulk_trashed",
        None,
    )
    .await;

    Ok(Json(BulkTrashResponse {
        trashed_count,
        skipped_count,
    }))
}

/// `POST /v1/documents/bulk-restore` — flip `deleted_at` back to
/// NULL for every doc in the batch. Already-live rows are silently
/// skipped. Editor+ on each owning workspace; up to 200 docs.
pub async fn bulk_restore_documents(
    State(state): State<AppState>,
    claims: AuthClaims,
    Json(req): Json<BulkDocumentIdsRequest>,
) -> Result<Json<BulkRestoreResponse>, ApiError> {
    let user_id = claims.user_id()?;
    let (pairs, workspaces) =
        bulk_doc_permission_walk(&state.pg, user_id, &req.document_ids).await?;

    let mut tx = state.pg.begin().await?;
    let event_at = Utc::now();
    let changed = sqlx::query_as::<_, (Uuid, i64)>(
        r#"
        UPDATE documents
        SET deleted_at = NULL, updated_at = $2
        WHERE id = ANY($1) AND deleted_at IS NOT NULL
        RETURNING id, latest_snapshot_seq
        "#,
    )
    .bind(&req.document_ids)
    .bind(event_at)
    .fetch_all(&mut *tx)
    .await?;
    let events: Vec<DocEventPayload> = changed
        .iter()
        .map(|row| DocEventPayload {
            event_id: Uuid::now_v7(),
            kind: "restored".to_owned(),
            document_id: row.0,
            actor_user_id: user_id,
            at: event_at,
            revision: Some(row.1),
            previous_revision: Some(row.1),
            source_snapshot_seq: None,
            operation_id: None,
            branch_id: None,
            reload_required: false,
        })
        .collect();
    for event in &events {
        enqueue_document_event(&mut tx, event).await?;
    }
    tx.commit().await?;
    for event in &events {
        publish_document_event_fast_path(&state, event).await;
    }

    let restored_count = changed.len() as i64;
    let total = req.document_ids.len() as i64;
    let skipped_count = total - restored_count;

    audit_bulk_workspaces(
        &state.pg,
        state.nats.as_ref(),
        user_id,
        &pairs,
        &workspaces,
        "workspace.docs_bulk_restored",
        None,
    )
    .await;

    Ok(Json(BulkRestoreResponse {
        restored_count,
        skipped_count,
    }))
}

/// `POST /v1/documents/bulk-move` — set `project_id` on every doc
/// in the batch. `None` moves to drafts (`project_id IS NULL`);
/// otherwise the project must belong to the same workspace as
/// every doc. A single mismatched workspace rejects the whole
/// batch with 400 — we'd rather make the client retry with a
/// clean payload than silently leave some docs behind. Editor+
/// on each owning workspace; up to 200 docs.
pub async fn bulk_move_documents(
    State(state): State<AppState>,
    claims: AuthClaims,
    Json(req): Json<BulkMoveRequest>,
) -> Result<Json<BulkMoveResponse>, ApiError> {
    let user_id = claims.user_id()?;
    let (pairs, workspaces) =
        bulk_doc_permission_walk(&state.pg, user_id, &req.document_ids).await?;

    // Same-workspace validation runs before we open the tx. If
    // the caller supplied a project_id, look it up once and make
    // sure every doc's workspace matches it; otherwise we're
    // moving to drafts and there's nothing to validate.
    if let Some(project_id) = req.project_id {
        let project_ws = sqlx::query!(
            r#"SELECT workspace_id FROM projects WHERE id = $1 AND deleted_at IS NULL"#,
            project_id,
        )
        .fetch_optional(&state.pg)
        .await?
        .ok_or_else(|| ApiError::BadRequest("project not found".to_owned()))?;
        // Distinct workspaces would already trip the editor walk,
        // but we still need to confirm the project lives in the
        // same one as each doc — even a single foreign-workspace
        // doc invalidates the batch.
        for (_, ws) in &pairs {
            if *ws != project_ws.workspace_id {
                return Err(ApiError::BadRequest(
                    "project belongs to a different workspace than at least one document"
                        .to_owned(),
                ));
            }
        }
    }

    let mut tx = state.pg.begin().await?;
    let result = sqlx::query!(
        r#"
        UPDATE documents
        SET project_id = $2, updated_at = now()
        WHERE id = ANY($1) AND deleted_at IS NULL
        "#,
        &req.document_ids,
        req.project_id,
    )
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    let moved_count = result.rows_affected() as i64;

    // `project=` in the note keeps the admin Activity panel
    // useful — `null` for drafts, UUID otherwise.
    let project_note = match req.project_id {
        Some(id) => format!("project={}", id),
        None => "project=null".to_owned(),
    };
    audit_bulk_workspaces(
        &state.pg,
        state.nats.as_ref(),
        user_id,
        &pairs,
        &workspaces,
        "workspace.docs_bulk_moved",
        Some(&project_note),
    )
    .await;

    Ok(Json(BulkMoveResponse { moved_count }))
}

/// `POST /v1/documents/{id}/assets` — M15.x.
///
/// Content-addressed media upload bound to a single document. The viewer's
/// image/video placement and drag-drop handlers call this to stash media bytes
/// server-side so the doc CRDT can carry a stable URL
/// instead of inlining base64. Editor+ on the doc's workspace.
///
/// Storage layout: `assets/{doc_id}/{sha256_hex}.{ext}` in the bucket
/// identified by `S3_BUCKET_ASSETS` (falls back to the same bucket the
/// user-avatar handler uses — `state.s3_avatars_bucket`). Because the
/// SHA-256 of the upload is embedded in the key, two clients pasting
/// identical bytes converge on the same object and the second upload is
/// short-circuited via HeadObject (`deduped=true` in the response).
///
/// Limits:
///   - 10 MiB per image or 300 MiB per video (`413` past that)
///   - PNG / JPEG / WEBP / GIF / SVG / MP4 / MOV / WEBM only (`400` otherwise)
///   - SVG bodies containing `<script` are rejected as a basic XSS guard —
///     real sanitization is a follow-up; for now we refuse the surface.
#[derive(Debug, Deserialize, Default)]
pub struct UploadAssetQuery {
    #[serde(default)]
    pub purpose: Option<String>,
}

const DOCUMENT_ASSET_DOWNLOAD_TTL: Duration = Duration::from_secs(60 * 60);
const MAX_RESOLVED_ASSETS: usize = 100;
const MAX_IMAGE_ASSET_BYTES: usize = 10 * 1024 * 1024;
const MAX_VIDEO_ASSET_BYTES: usize = 300 * 1024 * 1024;

fn document_asset_policy(mime: &str) -> Option<(&'static str, usize)> {
    match mime {
        "image/png" => Some(("png", MAX_IMAGE_ASSET_BYTES)),
        "image/jpeg" | "image/jpg" => Some(("jpg", MAX_IMAGE_ASSET_BYTES)),
        "image/webp" => Some(("webp", MAX_IMAGE_ASSET_BYTES)),
        "image/gif" => Some(("gif", MAX_IMAGE_ASSET_BYTES)),
        "image/svg+xml" => Some(("svg", MAX_IMAGE_ASSET_BYTES)),
        "video/mp4" => Some(("mp4", MAX_VIDEO_ASSET_BYTES)),
        "video/quicktime" => Some(("mov", MAX_VIDEO_ASSET_BYTES)),
        "video/webm" => Some(("webm", MAX_VIDEO_ASSET_BYTES)),
        _ => None,
    }
}

#[cfg(test)]
mod document_asset_policy_tests {
    use super::{document_asset_policy, MAX_IMAGE_ASSET_BYTES, MAX_VIDEO_ASSET_BYTES};

    #[test]
    fn accepts_figma_image_and_video_media_types_with_kind_specific_limits() {
        assert_eq!(
            document_asset_policy("image/png"),
            Some(("png", MAX_IMAGE_ASSET_BYTES))
        );
        assert_eq!(
            document_asset_policy("video/mp4"),
            Some(("mp4", MAX_VIDEO_ASSET_BYTES))
        );
        assert_eq!(
            document_asset_policy("video/quicktime"),
            Some(("mov", MAX_VIDEO_ASSET_BYTES)),
        );
        assert_eq!(
            document_asset_policy("video/webm"),
            Some(("webm", MAX_VIDEO_ASSET_BYTES))
        );
        assert_eq!(document_asset_policy("video/x-msvideo"), None);
        assert_eq!(MAX_VIDEO_ASSET_BYTES, 300 * 1024 * 1024);
    }
}

fn document_asset_bucket(state: &AppState) -> String {
    std::env::var("S3_BUCKET_ASSETS")
        .ok()
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| state.s3_avatars_bucket.clone())
}

fn canonical_document_asset_url(
    state: &AppState,
    document_id: Uuid,
    asset_url: &str,
) -> Result<(String, String), ApiError> {
    let bucket = document_asset_bucket(state);
    let prefix = format!(
        "{}/{bucket}/assets/{document_id}/",
        state.s3_public_base.trim_end_matches('/'),
    );
    let Some(raw_object_name) = asset_url.strip_prefix(&prefix) else {
        return Err(ApiError::BadRequest(
            "asset URL does not belong to this document".into(),
        ));
    };
    let object_name = raw_object_name
        .split(['?', '#'])
        .next()
        .unwrap_or("")
        .trim();
    let valid_name = object_name
        .rsplit_once('.')
        .is_some_and(|(sha256, extension)| {
            sha256.len() == 64
                && sha256
                    .bytes()
                    .all(|byte| byte.is_ascii_hexdigit() && !byte.is_ascii_uppercase())
                && matches!(
                    extension,
                    "png" | "jpg" | "webp" | "gif" | "svg" | "mp4" | "mov" | "webm"
                )
        });
    if !valid_name || object_name.contains('/') {
        return Err(ApiError::BadRequest(
            "asset URL has an invalid content-addressed object key".into(),
        ));
    }
    let key = format!("assets/{document_id}/{object_name}");
    Ok((format!("{prefix}{object_name}"), key))
}

/// Regenerate browser-readable URLs for canonical asset references stored in
/// Yjs node records. Viewer+ permission is required, and every requested URL
/// must remain under this document's content-addressed asset prefix.
pub async fn resolve_asset_urls(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(document_id): Path<Uuid>,
    Json(req): Json<ResolveDocumentAssetsRequest>,
) -> Result<Json<ResolveDocumentAssetsResponse>, ApiError> {
    let user_id = claims.user_id()?;
    require_document_role(&state.pg, user_id, document_id, DocRole::Viewer).await?;
    if req.asset_urls.len() > MAX_RESOLVED_ASSETS {
        return Err(ApiError::BadRequest(format!(
            "at most {MAX_RESOLVED_ASSETS} asset URLs can be resolved at once",
        )));
    }
    let mut seen = std::collections::HashSet::with_capacity(req.asset_urls.len());
    let mut resolved_keys = Vec::with_capacity(req.asset_urls.len());
    for raw_url in req.asset_urls {
        let (asset_url, key) = canonical_document_asset_url(&state, document_id, &raw_url)?;
        if !seen.insert(asset_url.clone()) {
            continue;
        }
        resolved_keys.push((asset_url, key));
    }
    if resolved_keys.is_empty() {
        return Ok(Json(ResolveDocumentAssetsResponse { assets: Vec::new() }));
    }
    let Some(s3) = state.s3.as_ref() else {
        return Err(ApiError::ServiceUnavailable("S3 not configured".into()));
    };
    let bucket = document_asset_bucket(&state);
    let mut assets = Vec::with_capacity(resolved_keys.len());
    for (asset_url, key) in resolved_keys {
        let download_url =
            figma_storage::s3::presign_get_url(s3, &bucket, &key, DOCUMENT_ASSET_DOWNLOAD_TTL)
                .await
                .map_err(ApiError::Internal)?;
        assets.push(ResolvedDocumentAsset {
            asset_url,
            download_url,
        });
    }
    Ok(Json(ResolveDocumentAssetsResponse { assets }))
}

pub async fn upload_asset(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(document_id): Path<Uuid>,
    Query(query): Query<UploadAssetQuery>,
    mut multipart: axum::extract::Multipart,
) -> Result<Response, ApiError> {
    let user_id = claims.user_id()?;

    // Per-user upload throttle — media placement is bursty (a user can
    // drop a dozen assets into a canvas in a few seconds), so the
    // per-minute ceiling is high but the per-hour cap still bounds
    // sustained abuse.
    check_user_rate_limit(&state.redis, user_id, "upload_asset", 30, 300).await?;

    // Comment attachments are available to viewer+ just like comments.
    // Ordinary canvas assets remain editor-only.
    let required_role = if query.purpose.as_deref() == Some("comment") {
        DocRole::Viewer
    } else {
        DocRole::Editor
    };
    require_document_role(&state.pg, user_id, document_id, required_role).await?;

    let doc = repo::find(&state.pg, document_id)
        .await?
        .ok_or(ApiError::NotFound)?;

    let Some(s3) = state.s3.as_ref() else {
        return Err(ApiError::ServiceUnavailable("S3 not configured".into()));
    };

    let mut bytes: Vec<u8> = Vec::new();
    let mut mime: String = String::new();
    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|e| ApiError::BadRequest(format!("multipart parse: {e}")))?
    {
        let field_name = field.name().unwrap_or("").to_string();
        if field_name != "file" {
            continue;
        }
        mime = field
            .content_type()
            .map(|s| s.to_string())
            .unwrap_or_else(|| "application/octet-stream".to_string());
        bytes = field
            .bytes()
            .await
            .map_err(|e| ApiError::BadRequest(format!("read body: {e}")))?
            .to_vec();
        break;
    }
    if bytes.is_empty() {
        return Err(ApiError::BadRequest(
            "missing `file` part in multipart body".into(),
        ));
    }

    // Closed allowlist mapping MIME → extension + kind-specific limit. This is
    // intentionally provider-bounded; arbitrary bucket content remains closed.
    let Some((ext, max_asset_bytes)) = document_asset_policy(&mime) else {
        return Err(ApiError::BadRequest(format!(
            "asset must be png|jpeg|webp|gif|svg+xml|mp4|quicktime|webm (got {mime})",
        )));
    };

    // Size cap: must return 413 explicitly per the contract, which our
    // ApiError enum doesn't carry — build the response by hand.
    if bytes.len() > max_asset_bytes {
        let body = figma_protocol::rest::ErrorResponse::new(
            "payload_too_large",
            format!("asset larger than {} KiB", max_asset_bytes / 1024),
        );
        return Ok((StatusCode::PAYLOAD_TOO_LARGE, Json(body)).into_response());
    }

    // SVG XSS guard. Real defense is sanitization (strip <script>, event
    // attributes, foreignObject, javascript: URLs, …); that's a bigger
    // dependency than we want to take here. Reject anything containing the
    // literal `<script` substring (case-insensitive) so the obvious attack
    // surface is closed. The frontend can sanitize+re-upload later.
    if ext == "svg" {
        let head = std::str::from_utf8(&bytes).unwrap_or("");
        let needle = "<script";
        let lower = head.to_ascii_lowercase();
        if lower.contains(needle) {
            return Err(ApiError::BadRequest(
                "svg contains <script>; sanitize before upload".into(),
            ));
        }
    }

    // Content-addressed key: SHA-256 hex of the payload becomes the file
    // stem, so identical bytes from any client land on one object. Mirrors
    // the hex-format pattern already used by `tokens::hash_token`.
    use sha2::{Digest, Sha256};
    use std::fmt::Write as _;
    let digest = Sha256::digest(&bytes);
    let mut sha256_hex = String::with_capacity(digest.len() * 2);
    for byte in digest.iter() {
        let _ = write!(sha256_hex, "{byte:02x}");
    }
    let key = format!("assets/{document_id}/{sha256_hex}.{ext}");

    // Bucket selection: prefer the asset-specific bucket if the operator
    // wired one up, otherwise share the avatar bucket — matches the
    // existing handler's env discipline and avoids a hard dependency on a
    // new bucket in dev / test deployments.
    let bucket = document_asset_bucket(&state);

    // Dedup check. HeadObject succeeds → bytes are already there; surface
    // the existing URL without re-uploading. Anything other than NotFound
    // is treated as the bucket being unavailable and propagates as 500 so
    // we don't quietly drop a real S3 outage.
    let head = s3.head_object().bucket(&bucket).key(&key).send().await;
    let deduped = match head {
        Ok(_) => true,
        Err(err) => {
            let is_not_found = err
                .as_service_error()
                .map(|e| e.is_not_found())
                .unwrap_or(false);
            if !is_not_found {
                // MinIO + several S3-compat servers return a bare 404 that
                // the SDK can't parse into NotFound; fall back to treating
                // *any* HeadObject failure as "not found, please re-upload"
                // rather than 500ing on every first upload. Log the raw
                // error so we keep visibility on credential / network
                // problems.
                tracing::debug!(
                    error = ?err,
                    %bucket,
                    %key,
                    "head_object errored (treating as missing for re-upload)",
                );
            }
            false
        }
    };

    let byte_size: i64 = bytes.len() as i64;
    let content_type = mime.clone();

    if !deduped {
        s3.put_object()
            .bucket(&bucket)
            .key(&key)
            .body(aws_sdk_s3::primitives::ByteStream::from(bytes))
            .content_type(&content_type)
            .send()
            .await
            .map_err(|e| ApiError::Internal(anyhow::anyhow!("s3 put_object: {e}")))?;
    }

    let base = state.s3_public_base.trim_end_matches('/');
    let asset_url = format!("{base}/{bucket}/{key}");
    let download_url =
        match figma_storage::s3::presign_get_url(s3, &bucket, &key, DOCUMENT_ASSET_DOWNLOAD_TTL)
            .await
        {
            Ok(url) => Some(url),
            Err(error) => {
                tracing::warn!(
                    %document_id,
                    %bucket,
                    %key,
                    %error,
                    "could not presign uploaded document asset",
                );
                None
            }
        };

    // Audit: hash is long, slice the leading 12 chars so the note column
    // stays readable in the admin timeline.
    let short_hash: String = sha256_hex.chars().take(12).collect();
    let note = format!("sha={short_hash},size={byte_size}");
    if let Err(e) = crate::audit::record(
        &state.pg,
        state.nats.as_ref(),
        doc.workspace_id,
        Some(user_id),
        "document.asset_uploaded",
        "document",
        Some(document_id),
        Some(&note),
    )
    .await
    {
        tracing::warn!(error = ?e, "audit log write failed");
    }

    Ok(Json(DocumentAssetUploadResponse {
        asset_url,
        download_url,
        content_type,
        byte_size,
        sha256: sha256_hex,
        deduped,
    })
    .into_response())
}

/// `POST /v1/documents/bulk-purge` — permanent hard-delete for every
/// already-trashed doc the caller owns in the batch. Pairs with the
/// existing single-doc `?purge=true` branch in `delete_document`,
/// but in one round-trip so the multi-select "Delete permanently"
/// action in the files page doesn't have to loop per row.
///
/// Unlike the sibling bulk-trash / bulk-restore handlers, this one
/// requires *owner* on every touched doc (purging is destructive
/// and can't be reversed). Rows that are missing, not in trash, or
/// not owned by the caller are silently dropped from the batch and
/// folded into `skipped_count` rather than 404/403-ing the whole
/// call — that matches how the UI treats a partially stale grid
/// selection. The caller still gets a hard 403 if *any* returned
/// row is owned by someone else, since that's a genuine permission
/// error rather than a stale-cache slip.
///
/// Hard cap of 200 doc ids per call (matches the other bulk
/// handlers). Duplicate ids are deduped silently; empty input is
/// a 400. Single transaction; child rows
/// (`document_snapshots`, `document_acl`, `document_owners`,
/// `comments`, `comment_mentions`, `document_updates`, …) cascade
/// via the FKs. One audit row per touched workspace with
/// `action="workspace.docs_bulk_purged"` and `note="count=<n>"`.
pub async fn bulk_purge_documents(
    State(state): State<AppState>,
    claims: AuthClaims,
    Json(req): Json<BulkDocumentIdsRequest>,
) -> Result<Json<BulkPurgeResponse>, ApiError> {
    let user_id = claims.user_id()?;

    if req.document_ids.is_empty() {
        return Err(ApiError::BadRequest("no document_ids provided".to_owned()));
    }
    if req.document_ids.len() > MAX_BULK_ENTRIES {
        return Err(ApiError::BadRequest(format!(
            "document_ids must contain at most {} entries",
            MAX_BULK_ENTRIES
        )));
    }

    // Dedup the input list silently — purge is idempotent, so a
    // repeated id is harmless; we just don't want it to skew the
    // audit `count=` or the response totals.
    let mut seen = std::collections::HashSet::with_capacity(req.document_ids.len());
    let mut requested: Vec<Uuid> = Vec::with_capacity(req.document_ids.len());
    for id in &req.document_ids {
        if seen.insert(*id) {
            requested.push(*id);
        }
    }
    drop(seen);
    let requested_count = requested.len() as i64;

    let mut tx = state.pg.begin().await?;

    // Lock only rows that are already trashed — purging a live doc
    // is illegal (the single-doc handler rejects it with 400) and
    // here we just count it as a skip. FOR UPDATE so a concurrent
    // restore can't unfreeze a row mid-purge.
    let rows = sqlx::query_as::<_, (Uuid, Uuid, Uuid, i64)>(
        r#"
        SELECT id, workspace_id, owner_user_id, latest_snapshot_seq
        FROM documents
        WHERE id = ANY($1) AND deleted_at IS NOT NULL
        FOR UPDATE
        "#,
    )
    .bind(&requested)
    .fetch_all(&mut *tx)
    .await?;

    // Any row owned by somebody else is a permission error, not a
    // stale-cache skip — surface it as 403 so the client can show a
    // proper "you're not the owner" toast rather than a silent
    // partial purge. Matches the single-doc `?purge=true` check.
    if rows.iter().any(|row| row.2 != user_id) {
        return Err(ApiError::Forbidden);
    }

    // The lock-and-filter SELECT already trimmed the batch down to
    // owned + trashed rows; the actual DELETE just needs those ids.
    // FK cascades on documents.id handle the related tables
    // (document_snapshots, document_acl, document_owners, comments,
    // comment_mentions, document_updates, …).
    let purge_ids: Vec<Uuid> = rows.iter().map(|row| row.0).collect();
    let event_at = Utc::now();
    let events: Vec<DocEventPayload> = rows
        .iter()
        .map(|row| DocEventPayload {
            event_id: Uuid::now_v7(),
            kind: "purged".to_owned(),
            document_id: row.0,
            actor_user_id: user_id,
            at: event_at,
            revision: Some(row.3),
            previous_revision: Some(row.3),
            source_snapshot_seq: None,
            operation_id: None,
            branch_id: None,
            reload_required: true,
        })
        .collect();
    for event in &events {
        enqueue_document_event(&mut tx, event).await?;
    }
    let purged_count = if purge_ids.is_empty() {
        0i64
    } else {
        let result = sqlx::query!(r#"DELETE FROM documents WHERE id = ANY($1)"#, &purge_ids,)
            .execute(&mut *tx)
            .await?;
        result.rows_affected() as i64
    };

    tx.commit().await?;
    for event in &events {
        publish_document_event_fast_path(&state, event).await;
    }

    let skipped_count = requested_count - purged_count;

    // One audit row per distinct workspace touched. Best-effort —
    // an audit-log failure shouldn't roll back a completed purge.
    let mut workspaces: Vec<Uuid> = rows.iter().map(|row| row.1).collect();
    workspaces.sort();
    workspaces.dedup();
    for workspace_id in &workspaces {
        let count = rows.iter().filter(|row| row.1 == *workspace_id).count();
        if let Err(e) = crate::audit::record(
            &state.pg,
            state.nats.as_ref(),
            *workspace_id,
            Some(user_id),
            "workspace.docs_bulk_purged",
            "workspace",
            Some(*workspace_id),
            Some(&format!("count={}", count)),
        )
        .await
        {
            tracing::warn!(error = ?e, "audit log write failed");
        }
    }

    Ok(Json(BulkPurgeResponse {
        purged_count,
        skipped_count,
    }))
}

// ── Document tags (M0+) ────────────────────────────────────────────────────
//
// Free-form short labels users attach to docs ("wip", "review",
// "client-x"). Stored in `document_tags` (migration 0032), keyed
// by (document_id, tag) so a tag can never duplicate on a single
// doc. The aggregated workspace-wide list under
// `GET /v1/workspaces/{id}/tags` powers the future "filter by tag"
// UI; today's surface only attaches + removes + lists.

const TAG_MAX_LEN: usize = 32;

/// Enforce the allowed tag character set: lowercase ASCII letters,
/// digits, ASCII hyphen, ASCII underscore. Rejects anything else
/// with a stable 400 message the frontend can render verbatim.
///
/// We intentionally keep the rule strict (no spaces, no uppercase,
/// no punctuation): tags eventually feed a URL query parameter,
/// so a narrow alphabet keeps URL encoding + dedup behaviour
/// predictable.
fn validate_tag(raw: &str) -> Result<String, ApiError> {
    let trimmed = raw.trim();
    let len = trimmed.chars().count();
    if !(1..=TAG_MAX_LEN).contains(&len) {
        return Err(ApiError::BadRequest(format!(
            "tag must be between 1 and {} characters",
            TAG_MAX_LEN
        )));
    }
    let ok = trimmed
        .chars()
        .all(|c| matches!(c, 'a'..='z' | '0'..='9' | '-' | '_'));
    if !ok {
        return Err(ApiError::BadRequest(
            "tag must be lowercase alphanumeric, hyphen, or underscore".to_owned(),
        ));
    }
    Ok(trimmed.to_owned())
}

/// `POST /v1/documents/{id}/tags` — attach a tag to the document.
/// Editor+ on the doc's workspace. INSERT ON CONFLICT DO NOTHING
/// so repeated calls with the same tag are idempotent. Returns
/// 204 on success.
pub async fn add_document_tag(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(document_id): Path<Uuid>,
    Json(req): Json<AddTagRequest>,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;
    let tag = validate_tag(&req.tag)?;
    // require_document_role walks the ACL + workspace membership,
    // so workspace-editor and shared-editor both pass naturally.
    require_document_role(&state.pg, user_id, document_id, DocRole::Editor).await?;
    sqlx::query!(
        r#"
        INSERT INTO document_tags (document_id, tag, created_by)
        VALUES ($1, $2, $3)
        ON CONFLICT (document_id, tag) DO NOTHING
        "#,
        document_id,
        tag,
        user_id,
    )
    .execute(&state.pg)
    .await?;
    Ok(StatusCode::NO_CONTENT)
}

/// `DELETE /v1/documents/{id}/tags/{tag}` — strip a tag from a doc.
/// Editor+. URL-encoded `tag` segment is decoded by axum's Path
/// extractor before it reaches us. Idempotent — deleting an
/// already-absent tag still returns 204 so the frontend doesn't
/// have to special-case a 404.
pub async fn delete_document_tag(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path((document_id, tag)): Path<(Uuid, String)>,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;
    // Validate the tag the same way as add so a malformed value
    // can't sneak past via DELETE — keeps the surface symmetrical
    // and avoids a needless DB round-trip on garbage paths.
    let tag = validate_tag(&tag)?;
    require_document_role(&state.pg, user_id, document_id, DocRole::Editor).await?;
    sqlx::query!(
        r#"DELETE FROM document_tags WHERE document_id = $1 AND tag = $2"#,
        document_id,
        tag,
    )
    .execute(&state.pg)
    .await?;
    Ok(StatusCode::NO_CONTENT)
}

/// `GET /v1/workspaces/{id}/tags` — aggregate every tag in use
/// across live (non-trashed) documents in the workspace, with the
/// doc count per tag. Viewer+ on the workspace. The future
/// "filter docs by tag" UI binds against this listing.
pub async fn list_workspace_tags(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(workspace_id): Path<Uuid>,
) -> Result<Json<WorkspaceTagsResponse>, ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Viewer).await?;
    // GROUP BY tag with an alphabetical sort gives the sidebar a
    // stable order across pages. COUNT(*) on a (document_id, tag)
    // PK is bounded by `document_tags` size, indexed via the
    // `document_tags_workspace_tag_idx` from migration 0032.
    let rows = sqlx::query!(
        r#"
        SELECT dt.tag AS "tag!", COUNT(*)::int4 AS "doc_count!"
        FROM document_tags dt
        JOIN documents d ON d.id = dt.document_id
        WHERE d.workspace_id = $1 AND d.deleted_at IS NULL
        GROUP BY dt.tag
        ORDER BY dt.tag ASC
        "#,
        workspace_id,
    )
    .fetch_all(&state.pg)
    .await?;
    let tags = rows
        .into_iter()
        .map(|r| TagSummary {
            tag: r.tag,
            doc_count: r.doc_count,
        })
        .collect();
    Ok(Json(WorkspaceTagsResponse { tags }))
}
