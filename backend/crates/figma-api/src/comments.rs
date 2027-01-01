//! M14.5: document comments + @mentions.
//!
//! Endpoints:
//!   GET    /v1/documents/:id/comments
//!   POST   /v1/documents/:id/comments     { body, parent_id?, node_id? }
//!   PATCH  /v1/comments/:id               { body?, resolved? }
//!   DELETE /v1/comments/:id
//!   POST   /v1/comments/:id/read
//!   DELETE /v1/comments/:id/read
//!   POST   /v1/documents/:id/comments/read
//!
//! Permissions:
//!   - read / write: viewer+ on the doc
//!   - resolve / reopen: editor+ on the doc
//!   - edit / delete own comment: author
//!   - edit / delete any comment: doc owner
//!
//! @mentions: the body is scanned for `@<email>` tokens. Each
//! resolved email lands in `comment_mentions` and fires a
//! `comment_mention` notification via the M14.11 producer
//! pattern. Unresolved @-tokens are left in the body as-is.

use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::Json;
use chrono::{DateTime, Utc};
use figma_domain::documents::DocRole;
use figma_protocol::rest::{
    AddReactionRequest, CommentAttachmentResponse, CommentHistoryResponse, CommentResponse,
    CommentRevisionEntry, CommentsListResponse, CreateCommentRequest, ReactionCount,
    UpdateCommentRequest,
};
use figma_storage::PgPool;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::time::Duration;
use uuid::Uuid;

use crate::middleware::check_user_rate_limit;

/// M14.x — wire shape for the live `CommentEvent` NATS payload.
/// The realtime crate forwards this opaquely; the viewer JSON-
/// decodes it to drive its comments-panel refresh. Keep field
/// names stable — viewer-side decode is name-based.
#[derive(Debug, Serialize)]
struct CommentEventPayload<'a> {
    event_id: Uuid,
    kind: &'a str, // "created" | "updated" | "deleted"
    comment_id: Uuid,
    document_id: Uuid,
    actor_user_id: Uuid,
    #[serde(skip_serializing_if = "Option::is_none")]
    parent_id: Option<Uuid>,
    #[serde(skip_serializing_if = "Option::is_none")]
    body_excerpt: Option<&'a str>,
}

/// M14.x — wire shape for live reaction add/remove pings. Sent on
/// the same `events.comments.{doc_id}` subject so a single viewer
/// subscriber covers both flows; subscribers branch on `kind`.
#[derive(Debug, Serialize)]
struct ReactionEventPayload<'a> {
    event_id: Uuid,
    kind: &'a str, // "reaction.added" | "reaction.removed"
    document_id: Uuid,
    comment_id: Uuid,
    user_id: Uuid,
    emoji: &'a str,
}

/// Best-effort publish of a reaction event onto the comment-events
/// subject. Mirrors `publish_comment_event` — failures are warned
/// but never propagated to the user (the DB row already persisted).
async fn publish_reaction_event(
    state: &AppState,
    kind: &str,
    document_id: Uuid,
    comment_id: Uuid,
    user_id: Uuid,
    emoji: &str,
) {
    let Some(nats) = state.nats.as_ref() else {
        return;
    };
    let payload = ReactionEventPayload {
        event_id: Uuid::now_v7(),
        kind,
        document_id,
        comment_id,
        user_id,
        emoji,
    };
    let bytes = match serde_json::to_vec(&payload) {
        Ok(b) => b,
        Err(err) => {
            tracing::warn!(error = %err, "reaction event JSON encode failed");
            return;
        }
    };
    let subject = format!("events.comments.{document_id}");
    if let Err(err) = figma_storage::collaboration_events::CollaborationEventBus::new(nats.clone())
        .publish(subject, bytes)
        .await
    {
        tracing::warn!(error = ?err, "reaction publish failed");
    }
}

/// Best-effort durable publish onto `events.comments.{doc_id}`. The request
/// waits for JetStream's persistence ACK, but broker failures are still logged
/// rather than returned because the comment already lives in PostgreSQL and
/// the next list/poll heals a missed live ping.
async fn publish_comment_event(
    state: &AppState,
    kind: &str,
    document_id: Uuid,
    comment_id: Uuid,
    actor_user_id: Uuid,
    parent_id: Option<Uuid>,
    body_excerpt: Option<&str>,
) {
    let Some(nats) = state.nats.as_ref() else {
        return;
    };
    let payload = CommentEventPayload {
        event_id: Uuid::now_v7(),
        kind,
        comment_id,
        document_id,
        actor_user_id,
        parent_id,
        body_excerpt,
    };
    let bytes = match serde_json::to_vec(&payload) {
        Ok(b) => b,
        Err(err) => {
            tracing::warn!(error = %err, "comment event JSON encode failed");
            return;
        }
    };
    let subject = format!("events.comments.{document_id}");
    if let Err(err) = figma_storage::collaboration_events::CollaborationEventBus::new(nats.clone())
        .publish(subject, bytes)
        .await
    {
        tracing::warn!(error = %err, "comment event publish failed");
    }
}

use crate::cursor;
use crate::error::ApiError;
use crate::middleware::AuthClaims;
use crate::permissions::require_document_role;
use crate::state::AppState;

const MAX_BODY_LEN: usize = 4000;
const MAX_ANCHOR_ID_LEN: usize = 512;
const MAX_COMMENT_ATTACHMENTS: usize = 5;
const COMMENT_ATTACHMENT_DOWNLOAD_TTL: Duration = Duration::from_secs(60 * 60);

fn comment_attachment_bucket(state: &AppState) -> String {
    std::env::var("S3_BUCKET_ASSETS")
        .ok()
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| state.s3_avatars_bucket.clone())
}

fn comment_attachment_prefix(state: &AppState, document_id: Uuid) -> String {
    format!(
        "{}/{}/assets/{document_id}/",
        state.s3_public_base.trim_end_matches('/'),
        comment_attachment_bucket(state),
    )
}

fn canonical_comment_attachment_url(
    state: &AppState,
    document_id: Uuid,
    asset_url: &str,
) -> Result<String, ApiError> {
    let prefix = comment_attachment_prefix(state, document_id);
    let Some(raw_object_name) = asset_url.strip_prefix(&prefix) else {
        return Err(ApiError::BadRequest(
            "comment attachment URL does not belong to this document".into(),
        ));
    };
    let object_name = raw_object_name
        .split(['?', '#'])
        .next()
        .unwrap_or("")
        .trim();
    if object_name.is_empty() || object_name.contains('/') {
        return Err(ApiError::BadRequest(
            "comment attachment URL has an invalid object key".into(),
        ));
    }
    Ok(format!("{prefix}{object_name}"))
}

fn canonical_comment_attachments(
    state: &AppState,
    document_id: Uuid,
    attachments: &[figma_protocol::rest::CommentAttachmentInput],
) -> Result<Vec<figma_protocol::rest::CommentAttachmentInput>, ApiError> {
    attachments
        .iter()
        .cloned()
        .map(|mut attachment| {
            attachment.asset_url =
                canonical_comment_attachment_url(state, document_id, &attachment.asset_url)?;
            Ok(attachment)
        })
        .collect()
}

async fn with_comment_attachment_download_urls(
    state: &AppState,
    document_id: Uuid,
    mut attachments: Vec<CommentAttachmentResponse>,
) -> Vec<CommentAttachmentResponse> {
    let Some(s3) = state.s3.as_ref() else {
        return attachments;
    };
    let bucket = comment_attachment_bucket(state);
    let storage_prefix = format!("{}/{bucket}/", state.s3_public_base.trim_end_matches('/'),);
    for attachment in &mut attachments {
        let Some(key) = attachment
            .asset_url
            .strip_prefix(&storage_prefix)
            .and_then(|value| value.split(['?', '#']).next())
            .filter(|value| value.starts_with(&format!("assets/{document_id}/")))
        else {
            continue;
        };
        match figma_storage::s3::presign_get_url(s3, &bucket, key, COMMENT_ATTACHMENT_DOWNLOAD_TTL)
            .await
        {
            Ok(url) => attachment.download_url = Some(url),
            Err(error) => tracing::warn!(
                %document_id,
                attachment_id = %attachment.id,
                %error,
                "could not presign comment attachment",
            ),
        }
    }
    attachments
}

fn validate_comment_attachments(
    state: &AppState,
    document_id: Uuid,
    attachments: &[figma_protocol::rest::CommentAttachmentInput],
) -> Result<(), ApiError> {
    if attachments.len() > MAX_COMMENT_ATTACHMENTS {
        return Err(ApiError::BadRequest(format!(
            "comments support at most {MAX_COMMENT_ATTACHMENTS} attachments",
        )));
    }
    for attachment in attachments {
        if !matches!(
            attachment.content_type.as_str(),
            "image/png" | "image/jpeg" | "image/gif"
        ) {
            return Err(ApiError::BadRequest(
                "comment attachments must be PNG, JPEG, or GIF".into(),
            ));
        }
        if attachment.byte_size <= 0 || attachment.byte_size > 10 * 1024 * 1024 {
            return Err(ApiError::BadRequest(
                "comment attachment must be between 1 byte and 10 MiB".into(),
            ));
        }
        if attachment.sha256.len() != 64
            || !attachment
                .sha256
                .bytes()
                .all(|byte| byte.is_ascii_hexdigit() && !byte.is_ascii_uppercase())
        {
            return Err(ApiError::BadRequest(
                "comment attachment sha256 must be 64 lowercase hex characters".into(),
            ));
        }
        canonical_comment_attachment_url(state, document_id, &attachment.asset_url)?;
    }
    Ok(())
}

/// Accept one fully-qualified Unicode emoji sequence. The viewer exposes the
/// same broad catalog Figma uses for comments, including flags, skin tones,
/// and ZWJ sequences; a short server allow-list made most visible choices
/// fail after selection. `emojis::get` is generated from the Unicode emoji
/// specification and rejects ordinary text, arbitrary symbol strings, and
/// concatenated emoji while still recognizing the complex sequences the
/// picker renders.
fn is_supported_reaction_emoji(value: &str) -> bool {
    emojis::get(value).is_some()
}

/// Query parameters for `GET /v1/documents/:id/comments`. Both knobs
/// are optional — a bare call still returns the first page using the
/// shared `cursor::DEFAULT_LIMIT`, preserving existing client
/// behaviour. The cursor is opaque and round-tripped from the
/// previous response's `next_cursor`.
#[derive(Debug, Deserialize)]
pub struct ListQuery {
    #[serde(default)]
    pub limit: Option<i64>,
    /// Opaque `base64url(<created_at>;<id>)` cursor from the previous
    /// response's `next_cursor`. Decoded into a `(created_at, id)`
    /// pair so paging across ties on `created_at` stays stable. The
    /// thread is ascending (oldest-first) so the next-page predicate
    /// uses `>`. Bad cursors → 400.
    #[serde(default)]
    pub cursor: Option<String>,
}

pub async fn list_comments(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(document_id): Path<Uuid>,
    Query(q): Query<ListQuery>,
) -> Result<Json<CommentsListResponse>, ApiError> {
    let user_id = claims.user_id()?;
    require_document_role(&state.pg, user_id, document_id, DocRole::Viewer).await?;
    let limit = cursor::clamp_limit(q.limit);
    let cur = match q.cursor.as_deref() {
        Some(s) => Some(cursor::decode_cursor(s)?),
        None => None,
    };
    // Over-fetch one row to detect "there's more" without a separate
    // COUNT. The cursor must identify the last row returned to the client;
    // using the hidden extra row would skip it on the next request.
    let mut rows = repo::list(&state.pg, document_id, user_id, limit + 1, cur).await?;
    let has_more = (rows.len() as i64) > limit;
    if has_more {
        rows.pop();
    }
    let next_cursor = if has_more {
        rows.last()
            .map(|row| cursor::encode_cursor(row.created_at, row.id))
    } else {
        None
    };
    // Batch-fetch reactions for every comment in this doc in a
    // single round-trip — the per-row LIMIT-then-loop pattern from
    // mentions stays for now because the mentions table doesn't yet
    // index well across batches, but reactions DO and would N+1
    // hard on a busy thread.
    let ids: Vec<Uuid> = rows.iter().map(|r| r.id).collect();
    let mut reactions_by_comment = repo::reactions_for_many(&state.pg, &ids, user_id).await?;
    let mut out = Vec::with_capacity(rows.len());
    for row in rows {
        let mentions = repo::mentions_for(&state.pg, row.id).await?;
        let reactions = reactions_by_comment.remove(&row.id).unwrap_or_default();
        let attachments = repo::attachments_for(&state.pg, row.id).await?;
        let attachments =
            with_comment_attachment_download_urls(&state, document_id, attachments).await;
        out.push(into_dto(row, mentions, reactions, attachments));
    }
    Ok(Json(CommentsListResponse {
        comments: out,
        next_cursor,
    }))
}

pub async fn create_comment(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(document_id): Path<Uuid>,
    Json(req): Json<CreateCommentRequest>,
) -> Result<(StatusCode, Json<CommentResponse>), ApiError> {
    let user_id = claims.user_id()?;
    require_document_role(&state.pg, user_id, document_id, DocRole::Viewer).await?;
    let body = req.body.trim();
    if body.is_empty() {
        return Err(ApiError::BadRequest("body must not be empty".into()));
    }
    if body.chars().count() > MAX_BODY_LEN {
        return Err(ApiError::BadRequest(format!(
            "body longer than {MAX_BODY_LEN} characters",
        )));
    }
    let page_id = req
        .page_id
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty());
    let node_id = req
        .node_id
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty());
    if page_id.is_some_and(|value| value.chars().count() > MAX_ANCHOR_ID_LEN) {
        return Err(ApiError::BadRequest(format!(
            "page_id longer than {MAX_ANCHOR_ID_LEN} characters",
        )));
    }
    if node_id.is_some_and(|value| value.chars().count() > MAX_ANCHOR_ID_LEN) {
        return Err(ApiError::BadRequest(format!(
            "node_id longer than {MAX_ANCHOR_ID_LEN} characters",
        )));
    }
    match (req.position_x, req.position_y) {
        (Some(x), Some(y)) if x.is_finite() && y.is_finite() => {}
        (None, None) => {}
        (Some(_), Some(_)) => {
            return Err(ApiError::BadRequest(
                "comment position must contain finite coordinates".into(),
            ));
        }
        _ => {
            return Err(ApiError::BadRequest(
                "position_x and position_y must be provided together".into(),
            ));
        }
    }
    if req.position_x.is_some() && page_id.is_none() {
        return Err(ApiError::BadRequest(
            "page_id is required for a canvas position".into(),
        ));
    }
    match (req.anchor_offset_x, req.anchor_offset_y) {
        (Some(x), Some(y)) if x.is_finite() && y.is_finite() => {}
        (None, None) => {}
        (Some(_), Some(_)) => {
            return Err(ApiError::BadRequest(
                "comment anchor offset must contain finite coordinates".into(),
            ));
        }
        _ => {
            return Err(ApiError::BadRequest(
                "anchor_offset_x and anchor_offset_y must be provided together".into(),
            ));
        }
    }
    if req.anchor_offset_x.is_some() && node_id.is_none() {
        return Err(ApiError::BadRequest(
            "node_id is required for a relative comment anchor".into(),
        ));
    }
    match (req.region_width, req.region_height) {
        (Some(width), Some(height))
            if width.is_finite() && height.is_finite() && width > 0.0 && height > 0.0 => {}
        (None, None) => {}
        (Some(_), Some(_)) => {
            return Err(ApiError::BadRequest(
                "comment region must contain finite positive dimensions".into(),
            ));
        }
        _ => {
            return Err(ApiError::BadRequest(
                "region_width and region_height must be provided together".into(),
            ));
        }
    }
    if req.region_width.is_some() && req.position_x.is_none() {
        return Err(ApiError::BadRequest(
            "a comment region requires a canvas position".into(),
        ));
    }
    validate_comment_attachments(&state, document_id, &req.attachments)?;
    let canonical_attachments =
        canonical_comment_attachments(&state, document_id, &req.attachments)?;
    // Figma's documented product limit is 100 new comments or
    // replies per user per hour across all files. Both top-level
    // comments and replies use this endpoint, so one user-scoped
    // bucket enforces the same cross-document ceiling.
    check_user_rate_limit(&state.redis, user_id, "create_comment", 100, 100).await?;
    // Parent author is captured here so the reply-notification
    // fan-out below can target them without re-querying.
    let mut parent_author_user_id: Option<Uuid> = None;
    if let Some(parent_id) = req.parent_id {
        // Parent must belong to the same doc — quick guard against
        // a malicious cross-doc thread injection.
        let parent_doc = sqlx::query!(
            r#"SELECT document_id, author_user_id FROM comments WHERE id = $1"#,
            parent_id,
        )
        .fetch_optional(&state.pg)
        .await?
        .ok_or(ApiError::NotFound)?;
        if parent_doc.document_id != document_id {
            return Err(ApiError::BadRequest(
                "parent_id belongs to a different document".into(),
            ));
        }
        parent_author_user_id = parent_doc.author_user_id;
    }
    let id = Uuid::now_v7();
    let mut row = repo::insert(
        &state.pg,
        id,
        document_id,
        req.parent_id,
        user_id,
        body,
        node_id,
        page_id,
        req.position_x,
        req.position_y,
        req.anchor_offset_x,
        req.anchor_offset_y,
        req.region_width,
        req.region_height,
    )
    .await?;
    // Persist the author's default read state instead of synthesizing it in
    // list queries. An explicit Mark as unread can then delete this receipt
    // just like any collaborator receipt, including on threads the caller
    // authored themselves.
    repo::mark_thread_read(&state.pg, user_id, id).await?;
    row.read_at = Some(row.updated_at);
    for attachment in &canonical_attachments {
        repo::insert_attachment(
            &state.pg,
            Uuid::now_v7(),
            id,
            &attachment.asset_url,
            &attachment.content_type,
            attachment.byte_size,
            &attachment.sha256,
        )
        .await?;
    }
    let attachments = repo::attachments_for(&state.pg, id).await?;
    let attachments = with_comment_attachment_download_urls(&state, document_id, attachments).await;
    let mention_uids = resolve_mentions(&state.pg, body).await?;
    for &uid in &mention_uids {
        let _ = sqlx::query!(
            r#"
            INSERT INTO comment_mentions (comment_id, mentioned_user_id)
            VALUES ($1, $2)
            ON CONFLICT DO NOTHING
            "#,
            id,
            uid,
        )
        .execute(&state.pg)
        .await;
    }
    // Notification fan-out. Best-effort; failures here don't
    // roll back the comment. Each insert is logged at warn level
    // so an outage shows up in tracing without surfacing to the
    // commenter as a 5xx.
    //
    // Reply targets are the parent comment's author (when this is
    // a reply). Mentions on the body always fire as well; if the
    // parent author also appears in `mention_uids` we let the
    // mention path win and skip the reply notification for them
    // to avoid a double-bell on the same event.
    let needs_notify = !mention_uids.is_empty() || parent_author_user_id.is_some();
    if needs_notify {
        let actor = sqlx::query!(r#"SELECT display_name FROM users WHERE id = $1"#, user_id,)
            .fetch_optional(&state.pg)
            .await?;
        let doc = sqlx::query!(
            r#"SELECT name FROM documents WHERE id = $1 AND deleted_at IS NULL"#,
            document_id,
        )
        .fetch_optional(&state.pg)
        .await?;
        if let (Some(actor), Some(doc)) = (actor, doc) {
            for &uid in &mention_uids {
                if let Err(e) = crate::notifications::notify_comment_mention(
                    &state,
                    uid,
                    user_id,
                    document_id,
                    id,
                    &actor.display_name,
                    &doc.name,
                    body,
                )
                .await
                {
                    tracing::warn!(error = ?e, "notify_comment_mention failed");
                }
            }
            // Reply fan-out: parent author gets a "<actor> replied"
            // bell unless they're the actor themselves or were
            // already pinged via @mention on this same comment.
            if let Some(parent_uid) = parent_author_user_id {
                if parent_uid != user_id && !mention_uids.contains(&parent_uid) {
                    if let Err(e) = crate::notifications::notify_comment_reply(
                        &state,
                        parent_uid,
                        user_id,
                        document_id,
                        id,
                        &actor.display_name,
                        &doc.name,
                        body,
                    )
                    .await
                    {
                        tracing::warn!(error = ?e, "notify_comment_reply failed");
                    }
                }
            }
        }
    }
    publish_comment_event(
        &state,
        "created",
        document_id,
        id,
        user_id,
        req.parent_id,
        Some(body),
    )
    .await;
    figma_observability::audit::count_event("figma_comments_created_total");
    // A freshly-created comment has no reactions yet — pass an
    // empty map rather than re-query the (still-empty) aggregate.
    Ok((
        StatusCode::CREATED,
        Json(into_dto(row, mention_uids, HashMap::new(), attachments)),
    ))
}

/// GET /v1/comments/:id — single-comment lookup. Returns the same
/// `CommentResponse` shape as the list/update paths so the viewer can
/// reuse its existing decoder. Permission floor matches the rest of
/// the comment endpoints: viewer+ on the owning document. Mentions
/// and reactions are eagerly hydrated so the response is self-
/// contained (no follow-up call required to render an inbox/permalink
/// landing).
pub async fn get_comment(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(comment_id): Path<Uuid>,
) -> Result<Json<CommentResponse>, ApiError> {
    let user_id = claims.user_id()?;
    let row = repo::find(&state.pg, comment_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    require_document_role(&state.pg, user_id, row.document_id, DocRole::Viewer).await?;
    let mentions = repo::mentions_for(&state.pg, comment_id).await?;
    let reactions = repo::reactions_for_one(&state.pg, comment_id, user_id).await?;
    let attachments = repo::attachments_for(&state.pg, comment_id).await?;
    let attachments =
        with_comment_attachment_download_urls(&state, row.document_id, attachments).await;
    figma_observability::audit::count_event("figma_comment_fetch_total");
    Ok(Json(into_dto(row, mentions, reactions, attachments)))
}

/// GET /v1/comments/:id/history — chronological edit history for a
/// single comment. Returns the `comment_revisions` rows oldest-first
/// (each one a snapshot of the prior body before the edit that
/// produced it) joined against `users` for the editor's display name.
/// Same access floor as `get_comment` (viewer+ on the owning doc) so
/// the history surface honors per-doc share ACLs identically to the
/// live body read. Empty `revisions` means the comment has never
/// been edited.
pub async fn get_comment_history(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(comment_id): Path<Uuid>,
) -> Result<Json<CommentHistoryResponse>, ApiError> {
    let user_id = claims.user_id()?;
    let row = repo::find(&state.pg, comment_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    require_document_role(&state.pg, user_id, row.document_id, DocRole::Viewer).await?;
    let revisions = repo::list_revisions(&state.pg, comment_id).await?;
    figma_observability::audit::count_event("figma_comment_history_fetch_total");
    Ok(Json(CommentHistoryResponse { revisions }))
}

/// Mark the selected comment's complete thread as read for the caller.
/// Replies may be selected directly from notifications, so the repository
/// resolves the root and marks every current descendant atomically.
pub async fn mark_comment_read(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(comment_id): Path<Uuid>,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;
    let row = repo::find(&state.pg, comment_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    require_document_role(&state.pg, user_id, row.document_id, DocRole::Viewer).await?;
    repo::mark_thread_read(&state.pg, user_id, comment_id).await?;
    figma_observability::audit::count_event("figma_comment_thread_read_total");
    Ok(StatusCode::NO_CONTENT)
}

/// Mark the selected comment's complete thread as unread for the caller.
/// This is the per-user inverse of `mark_comment_read`: resolving a reply to
/// its root and deleting every receipt in that thread leaves other users'
/// receipts untouched.
pub async fn mark_comment_unread(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(comment_id): Path<Uuid>,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;
    let row = repo::find(&state.pg, comment_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    require_document_role(&state.pg, user_id, row.document_id, DocRole::Viewer).await?;
    repo::mark_thread_unread(&state.pg, user_id, comment_id).await?;
    figma_observability::audit::count_event("figma_comment_thread_unread_total");
    Ok(StatusCode::NO_CONTENT)
}

/// Mark every currently visible comment in one document as read for the
/// caller. Future comments/edits remain unread because no row exists at their
/// later `updated_at`.
pub async fn mark_all_comments_read(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(document_id): Path<Uuid>,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;
    require_document_role(&state.pg, user_id, document_id, DocRole::Viewer).await?;
    repo::mark_document_read(&state.pg, user_id, document_id).await?;
    figma_observability::audit::count_event("figma_comments_mark_all_read_total");
    Ok(StatusCode::NO_CONTENT)
}

pub async fn update_comment(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(comment_id): Path<Uuid>,
    Json(req): Json<UpdateCommentRequest>,
) -> Result<Json<CommentResponse>, ApiError> {
    let user_id = claims.user_id()?;
    let row = repo::find(&state.pg, comment_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    let doc_role =
        require_document_role(&state.pg, user_id, row.document_id, DocRole::Viewer).await?;
    let is_author = row.author_user_id == Some(user_id);
    let is_owner = doc_role >= DocRole::Owner;
    let can_edit_body = is_author || is_owner;
    let can_resolve = doc_role >= DocRole::Editor;
    let mut newly_mentioned_user_ids = Vec::new();
    let relocates_comment = req.node_id.is_some()
        || req.detach_node
        || req.page_id.is_some()
        || req.position_x.is_some()
        || req.position_y.is_some()
        || req.clear_position
        || req.anchor_offset_x.is_some()
        || req.anchor_offset_y.is_some()
        || req.clear_anchor_offset
        || req.region_width.is_some()
        || req.region_height.is_some()
        || req.clear_region;
    if req.attachments.is_some() && !can_edit_body {
        return Err(ApiError::Forbidden);
    }
    if relocates_comment && !can_edit_body {
        return Err(ApiError::Forbidden);
    }
    if let Some(body) = req.body.as_deref() {
        if !can_edit_body {
            return Err(ApiError::Forbidden);
        }
        let trimmed = body.trim();
        if trimmed.is_empty() {
            return Err(ApiError::BadRequest("body must not be empty".into()));
        }
        if trimmed.chars().count() > MAX_BODY_LEN {
            return Err(ApiError::BadRequest(format!(
                "body longer than {MAX_BODY_LEN} characters",
            )));
        }
        // M0+: edit-history capture. Snapshot the CURRENT body into
        // `comment_revisions` BEFORE running the UPDATE so the first
        // edit preserves the "as-authored" body and each subsequent
        // edit chains another row. No-op edits (same body) skip the
        // insert so the table stays a real diff log rather than a
        // PATCH-call ledger.
        if trimmed != row.body {
            let previous_mentions = resolve_mentions(&state.pg, &row.body).await?;
            let next_mentions = resolve_mentions(&state.pg, trimmed).await?;
            repo::insert_revision(&state.pg, comment_id, &row.body, user_id).await?;
            repo::update_body(&state.pg, comment_id, trimmed).await?;
            repo::replace_mentions(&state.pg, comment_id, &next_mentions).await?;
            newly_mentioned_user_ids = next_mentions
                .into_iter()
                .filter(|mentioned| !previous_mentions.contains(mentioned))
                .collect();
        }
    }
    if let Some(resolved) = req.resolved {
        if !can_resolve {
            return Err(ApiError::Forbidden);
        }
        repo::set_resolved(&state.pg, comment_id, resolved).await?;
    }
    if relocates_comment {
        if req.position_x.is_some() != req.position_y.is_some() {
            return Err(ApiError::BadRequest(
                "position_x and position_y must be patched together".into(),
            ));
        }
        if req.anchor_offset_x.is_some() != req.anchor_offset_y.is_some() {
            return Err(ApiError::BadRequest(
                "anchor_offset_x and anchor_offset_y must be patched together".into(),
            ));
        }
        if req.region_width.is_some() != req.region_height.is_some() {
            return Err(ApiError::BadRequest(
                "region_width and region_height must be patched together".into(),
            ));
        }
        if req.clear_region && req.region_width.is_some() {
            return Err(ApiError::BadRequest(
                "region dimensions and clear_region cannot be combined".into(),
            ));
        }
        if req.detach_node && req.node_id.is_some() {
            return Err(ApiError::BadRequest(
                "node_id and detach_node cannot be combined".into(),
            ));
        }
        let node_id = if req.detach_node {
            None
        } else {
            match req.node_id.as_ref() {
                Some(value) => {
                    let value = value.trim();
                    if value.is_empty() {
                        None
                    } else {
                        if value.chars().count() > MAX_ANCHOR_ID_LEN {
                            return Err(ApiError::BadRequest(format!(
                                "node_id longer than {MAX_ANCHOR_ID_LEN} characters",
                            )));
                        }
                        Some(value.to_owned())
                    }
                }
                None => row.node_id.clone(),
            }
        };
        let page_id = match req.page_id.as_ref() {
            Some(value) => {
                let value = value.trim();
                if value.is_empty() {
                    None
                } else {
                    if value.chars().count() > MAX_ANCHOR_ID_LEN {
                        return Err(ApiError::BadRequest(format!(
                            "page_id longer than {MAX_ANCHOR_ID_LEN} characters",
                        )));
                    }
                    Some(value.to_owned())
                }
            }
            None => row.page_id.clone(),
        };
        let position = match (req.position_x, req.position_y) {
            (Some(x), Some(y)) if x.is_finite() && y.is_finite() => Some((x, y)),
            (None, None) if req.clear_position => None,
            (None, None) => row.position_x.zip(row.position_y),
            (Some(_), Some(_)) => {
                return Err(ApiError::BadRequest(
                    "comment position must contain finite coordinates".into(),
                ));
            }
            _ => {
                return Err(ApiError::BadRequest(
                    "position_x and position_y must both be provided".into(),
                ));
            }
        };
        let anchor_offset = match (req.anchor_offset_x, req.anchor_offset_y) {
            (Some(x), Some(y)) if x.is_finite() && y.is_finite() => Some((x, y)),
            (None, None) if req.clear_anchor_offset || req.detach_node => None,
            (None, None) => row.anchor_offset_x.zip(row.anchor_offset_y),
            (Some(_), Some(_)) => {
                return Err(ApiError::BadRequest(
                    "comment anchor offset must contain finite coordinates".into(),
                ));
            }
            _ => {
                return Err(ApiError::BadRequest(
                    "anchor_offset_x and anchor_offset_y must both be provided".into(),
                ));
            }
        };
        let region = match (req.region_width, req.region_height) {
            (Some(width), Some(height))
                if width.is_finite() && height.is_finite() && width > 0.0 && height > 0.0 =>
            {
                Some((width, height))
            }
            (None, None) if req.clear_region => None,
            (None, None) => row.region_width.zip(row.region_height),
            (Some(_), Some(_)) => {
                return Err(ApiError::BadRequest(
                    "comment region must contain finite positive dimensions".into(),
                ));
            }
            _ => {
                return Err(ApiError::BadRequest(
                    "region_width and region_height must both be provided".into(),
                ));
            }
        };
        if position.is_some() && page_id.is_none() {
            return Err(ApiError::BadRequest(
                "page_id is required for a canvas position".into(),
            ));
        }
        if anchor_offset.is_some() && node_id.is_none() {
            return Err(ApiError::BadRequest(
                "node_id is required for a relative comment anchor".into(),
            ));
        }
        if region.is_some() && position.is_none() {
            return Err(ApiError::BadRequest(
                "a comment region requires a canvas position".into(),
            ));
        }
        repo::update_anchor(
            &state.pg,
            comment_id,
            node_id.as_deref(),
            page_id.as_deref(),
            position.map(|value| value.0),
            position.map(|value| value.1),
            anchor_offset.map(|value| value.0),
            anchor_offset.map(|value| value.1),
            region.map(|value| value.0),
            region.map(|value| value.1),
        )
        .await?;
    }
    if let Some(attachments) = req.attachments.as_ref() {
        validate_comment_attachments(&state, row.document_id, attachments)?;
        let canonical = canonical_comment_attachments(&state, row.document_id, attachments)?;
        repo::replace_attachments(&state.pg, comment_id, &canonical).await?;
    }
    // The actor has necessarily seen the mutation they just made. Keeping a
    // real receipt current preserves that default while still allowing the
    // user to explicitly mark the thread unread afterward.
    repo::mark_thread_read(&state.pg, user_id, comment_id).await?;
    let updated = repo::find(&state.pg, comment_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    let mentions = repo::mentions_for(&state.pg, comment_id).await?;
    // Re-fetch reactions so an edit doesn't blank them in the
    // response payload. Single-comment lookup, not the batch path.
    let reactions = repo::reactions_for_one(&state.pg, comment_id, user_id).await?;
    let attachments = repo::attachments_for(&state.pg, comment_id).await?;
    let attachments =
        with_comment_attachment_download_urls(&state, updated.document_id, attachments).await;
    if !newly_mentioned_user_ids.is_empty() {
        let actor = sqlx::query!(r#"SELECT display_name FROM users WHERE id = $1"#, user_id,)
            .fetch_optional(&state.pg)
            .await?;
        let doc = sqlx::query!(
            r#"SELECT name FROM documents WHERE id = $1 AND deleted_at IS NULL"#,
            updated.document_id,
        )
        .fetch_optional(&state.pg)
        .await?;
        if let (Some(actor), Some(doc)) = (actor, doc) {
            for mentioned_user_id in newly_mentioned_user_ids {
                if let Err(error) = crate::notifications::notify_comment_mention(
                    &state,
                    mentioned_user_id,
                    user_id,
                    updated.document_id,
                    comment_id,
                    &actor.display_name,
                    &doc.name,
                    &updated.body,
                )
                .await
                {
                    tracing::warn!(?error, "notify edited-comment mention failed");
                }
            }
        }
    }
    publish_comment_event(
        &state,
        "updated",
        updated.document_id,
        comment_id,
        user_id,
        updated.parent_id,
        Some(&updated.body),
    )
    .await;
    Ok(Json(into_dto(updated, mentions, reactions, attachments)))
}

pub async fn delete_comment(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(comment_id): Path<Uuid>,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;
    let row = repo::find(&state.pg, comment_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    let doc_role =
        require_document_role(&state.pg, user_id, row.document_id, DocRole::Viewer).await?;
    let is_author = row.author_user_id == Some(user_id);
    let is_owner = doc_role >= DocRole::Owner;
    if !(is_author || is_owner) {
        return Err(ApiError::Forbidden);
    }
    repo::delete(&state.pg, comment_id).await?;
    publish_comment_event(
        &state,
        "deleted",
        row.document_id,
        comment_id,
        user_id,
        row.parent_id,
        None,
    )
    .await;
    Ok(StatusCode::NO_CONTENT)
}

// ── mention parsing ───────────────────────────────────────────────────

/// Scan `body` for `@<email>` tokens (e.g. `@alice@figma.local`)
/// and return the matching user ids. Order matters for the
/// notification fan-out but we de-duplicate.
async fn resolve_mentions(pool: &PgPool, body: &str) -> Result<Vec<Uuid>, ApiError> {
    let emails = parse_mention_emails(body);
    if emails.is_empty() {
        return Ok(Vec::new());
    }
    let mut out = Vec::new();
    for email in emails {
        if let Ok(Some(user)) = crate::users::find_by_email(pool, &email).await {
            if !out.contains(&user.id) {
                out.push(user.id);
            }
        }
    }
    Ok(out)
}

pub(crate) fn parse_mention_emails(body: &str) -> Vec<String> {
    let mut out = Vec::new();
    let chars: Vec<char> = body.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        if chars[i] == '@' && (i == 0 || !is_email_char(chars[i - 1])) {
            // Consume an email-shaped run after the @.
            let mut j = i + 1;
            while j < chars.len() && is_email_char(chars[j]) {
                j += 1;
            }
            if j > i + 1 {
                let email: String = chars[i + 1..j].iter().collect();
                // Require at least one '.' after an '@' inside the
                // captured text to keep this tight (foo@bar.local
                // matches; @just-a-word doesn't).
                let inner_at = email.find('@');
                if let Some(idx) = inner_at {
                    if email[idx + 1..].contains('.') {
                        out.push(email);
                    }
                }
            }
            i = j;
        } else {
            i += 1;
        }
    }
    out
}

fn is_email_char(c: char) -> bool {
    c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-' | '+' | '@')
}

// ── DTO ───────────────────────────────────────────────────────────────

fn into_dto(
    row: repo::CommentRow,
    mentions: Vec<Uuid>,
    reactions: HashMap<String, ReactionCount>,
    attachments: Vec<CommentAttachmentResponse>,
) -> CommentResponse {
    let edit_count = row.edit_count;
    CommentResponse {
        id: row.id,
        document_id: row.document_id,
        parent_id: row.parent_id,
        author_user_id: row.author_user_id,
        author_display_name: row.author_display_name,
        author_avatar_url: row.author_avatar_url,
        body: row.body,
        node_id: row.node_id,
        page_id: row.page_id,
        position_x: row.position_x,
        position_y: row.position_y,
        anchor_offset_x: row.anchor_offset_x,
        anchor_offset_y: row.anchor_offset_y,
        region_width: row.region_width,
        region_height: row.region_height,
        attachments,
        resolved_at: row.resolved_at,
        read_at: row.read_at,
        created_at: row.created_at,
        updated_at: row.updated_at,
        mentions,
        reactions,
        edited: edit_count > 0,
        edit_count,
    }
}

// ── Reaction handlers ─────────────────────────────────────────────────

/// Per-reaction emoji length cap. Enforced both at the API boundary
/// (400 on oversize input) and by the migration's CHECK constraint;
/// keeping the constant in sync with the DB is intentional — defense
/// in depth catches anyone who bypasses the API layer (psql poke,
/// future internal caller, etc.).
const MAX_EMOJI_LEN: usize = 16;

pub async fn add_reaction(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(comment_id): Path<Uuid>,
    Json(req): Json<AddReactionRequest>,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;
    let emoji = req.emoji.trim();
    if emoji.is_empty() {
        return Err(ApiError::BadRequest("emoji must not be empty".into()));
    }
    if emoji.chars().count() > MAX_EMOJI_LEN {
        return Err(ApiError::BadRequest(format!(
            "emoji longer than {MAX_EMOJI_LEN} characters",
        )));
    }
    // Unicode lookup is the policy gate. The 16-character limit above and
    // the matching database CHECK remain defense in depth against oversized
    // input even if a future Unicode sequence grows more complex.
    if !is_supported_reaction_emoji(emoji) {
        return Err(ApiError::BadRequest(
            "emoji must be one supported Unicode emoji".into(),
        ));
    }
    // Same workspace-membership check as the existing comment
    // endpoints: look the comment up, then gate by doc role. Viewer+
    // is the floor (commenters and viewers can react too).
    let row = repo::find(&state.pg, comment_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    require_document_role(&state.pg, user_id, row.document_id, DocRole::Viewer).await?;
    // INSERT ON CONFLICT DO NOTHING — the composite PK collapses
    // double-tap retries to a single row.
    let insert_result = sqlx::query!(
        r#"
        INSERT INTO comment_reactions (comment_id, user_id, emoji)
        VALUES ($1, $2, $3)
        ON CONFLICT (comment_id, user_id, emoji) DO NOTHING
        "#,
        comment_id,
        user_id,
        emoji,
    )
    .execute(&state.pg)
    .await?;
    if insert_result.rows_affected() == 0 {
        // Idempotent retry: the reaction already existed, so do not emit a
        // duplicate realtime event, bell notification, or email source event.
        return Ok(StatusCode::NO_CONTENT);
    }
    publish_reaction_event(
        &state,
        "reaction.added",
        row.document_id,
        comment_id,
        user_id,
        emoji,
    )
    .await;
    figma_observability::audit::count_event("figma_comment_reaction_added_total");
    // Notify the comment author (skip self-reactions; pref-gated by
    // `inapp.reactions`). Same best-effort pattern as the mention /
    // reply fan-out from create_comment — a failed notification must
    // not flip the user-facing 204 into a 5xx.
    if let Some(author_uid) = row.author_user_id {
        if author_uid != user_id {
            let actor = sqlx::query!(r#"SELECT display_name FROM users WHERE id = $1"#, user_id,)
                .fetch_optional(&state.pg)
                .await?;
            let doc = sqlx::query!(
                r#"SELECT name FROM documents WHERE id = $1 AND deleted_at IS NULL"#,
                row.document_id,
            )
            .fetch_optional(&state.pg)
            .await?;
            if let (Some(actor), Some(doc)) = (actor, doc) {
                if let Err(e) = crate::notifications::notify_comment_reaction(
                    &state,
                    author_uid,
                    user_id,
                    row.document_id,
                    comment_id,
                    emoji,
                    &actor.display_name,
                    &doc.name,
                )
                .await
                {
                    tracing::warn!(error = ?e, "notify_comment_reaction failed");
                }
            }
        }
    }
    Ok(StatusCode::NO_CONTENT)
}

pub async fn remove_reaction(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path((comment_id, emoji)): Path<(Uuid, String)>,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;
    // Axum's Path extractor already URL-decoded the emoji segment.
    // We still gate on doc viewer-role so an attacker can't probe
    // for comment existence by trying random UUIDs.
    let row = repo::find(&state.pg, comment_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    require_document_role(&state.pg, user_id, row.document_id, DocRole::Viewer).await?;
    let delete_result = sqlx::query!(
        r#"
        DELETE FROM comment_reactions
        WHERE comment_id = $1 AND user_id = $2 AND emoji = $3
        "#,
        comment_id,
        user_id,
        emoji,
    )
    .execute(&state.pg)
    .await?;
    if delete_result.rows_affected() == 0 {
        // Idempotent retry: no row changed, so do not generate a second
        // realtime refresh or inflate removal metrics.
        return Ok(StatusCode::NO_CONTENT);
    }
    publish_reaction_event(
        &state,
        "reaction.removed",
        row.document_id,
        comment_id,
        user_id,
        &emoji,
    )
    .await;
    figma_observability::audit::count_event("figma_comment_reaction_removed_total");
    Ok(StatusCode::NO_CONTENT)
}

// ── Repo ──────────────────────────────────────────────────────────────

pub(crate) mod repo {
    use super::*;

    pub struct CommentRow {
        pub id: Uuid,
        pub document_id: Uuid,
        pub parent_id: Option<Uuid>,
        pub author_user_id: Option<Uuid>,
        pub author_display_name: Option<String>,
        pub author_avatar_url: Option<String>,
        pub body: String,
        pub node_id: Option<String>,
        pub page_id: Option<String>,
        pub position_x: Option<f64>,
        pub position_y: Option<f64>,
        pub anchor_offset_x: Option<f64>,
        pub anchor_offset_y: Option<f64>,
        pub region_width: Option<f64>,
        pub region_height: Option<f64>,
        pub resolved_at: Option<DateTime<Utc>>,
        pub read_at: Option<DateTime<Utc>>,
        pub created_at: DateTime<Utc>,
        pub updated_at: DateTime<Utc>,
        /// Number of historical body revisions stored in
        /// `comment_revisions` for this comment. Computed via a
        /// LEFT JOIN + COUNT in the read queries so `into_dto` can
        /// surface `edited` + `edit_count` without an N+1.
        pub edit_count: i32,
    }

    pub async fn attachments_for(
        pool: &PgPool,
        comment_id: Uuid,
    ) -> Result<Vec<CommentAttachmentResponse>, ApiError> {
        Ok(sqlx::query_as!(
            CommentAttachmentResponse,
            r#"
            SELECT id, asset_url, NULL::text AS "download_url?",
                   content_type, byte_size, sha256, created_at
            FROM comment_attachments
            WHERE comment_id = $1
            ORDER BY created_at ASC, id ASC
            "#,
            comment_id,
        )
        .fetch_all(pool)
        .await?)
    }

    pub async fn list(
        pool: &PgPool,
        document_id: Uuid,
        user_id: Uuid,
        limit: i64,
        cursor: Option<(DateTime<Utc>, Uuid)>,
    ) -> Result<Vec<CommentRow>, ApiError> {
        // Ascending thread order (oldest-first) — the cursor walk
        // uses `>` and adds `c.id` as the tiebreaker on the
        // `created_at` column so pages never skip or repeat a row
        // when two comments share a timestamp.
        let (cur_ts, cur_id) = match cursor {
            Some((ts, id)) => (Some(ts), Some(id)),
            None => (None, None),
        };
        Ok(sqlx::query_as!(
            CommentRow,
            r#"
            SELECT c.id, c.document_id, c.parent_id,
                   c.author_user_id,
                   u.display_name AS "author_display_name?: String",
                   u.avatar_url   AS "author_avatar_url?: String",
                   c.body, c.node_id, c.page_id, c.position_x, c.position_y,
                   c.anchor_offset_x, c.anchor_offset_y,
                   c.region_width, c.region_height,
                   c.resolved_at,
                   CASE
                     WHEN cr.read_at >= c.updated_at THEN cr.read_at
                     ELSE NULL
                   END AS "read_at?: DateTime<Utc>",
                   c.created_at, c.updated_at,
                   COALESCE(rev.cnt, 0)::int4 AS "edit_count!"
            FROM comments c
            LEFT JOIN users u ON u.id = c.author_user_id
            LEFT JOIN comment_reads cr
              ON cr.comment_id = c.id
             AND cr.user_id = $2
            LEFT JOIN LATERAL (
                SELECT COUNT(*)::int8 AS cnt
                FROM comment_revisions r
                WHERE r.comment_id = c.id
            ) rev ON TRUE
            WHERE c.document_id = $1
              AND ($4::timestamptz IS NULL OR (c.created_at, c.id) > ($4, $5))
            ORDER BY c.created_at ASC, c.id ASC
            LIMIT $3
            "#,
            document_id,
            user_id,
            limit,
            cur_ts,
            cur_id,
        )
        .fetch_all(pool)
        .await?)
    }

    pub async fn find(pool: &PgPool, id: Uuid) -> Result<Option<CommentRow>, ApiError> {
        Ok(sqlx::query_as!(
            CommentRow,
            r#"
            SELECT c.id, c.document_id, c.parent_id,
                   c.author_user_id,
                   u.display_name AS "author_display_name?: String",
                   u.avatar_url   AS "author_avatar_url?: String",
                   c.body, c.node_id, c.page_id, c.position_x, c.position_y,
                   c.anchor_offset_x, c.anchor_offset_y,
                   c.region_width, c.region_height,
                   c.resolved_at,
                   NULL::timestamptz AS "read_at?: DateTime<Utc>",
                   c.created_at, c.updated_at,
                   COALESCE((
                       SELECT COUNT(*)::int4
                       FROM comment_revisions r
                       WHERE r.comment_id = c.id
                   ), 0) AS "edit_count!"
            FROM comments c
            LEFT JOIN users u ON u.id = c.author_user_id
            WHERE c.id = $1
            "#,
            id,
        )
        .fetch_optional(pool)
        .await?)
    }

    pub async fn insert(
        pool: &PgPool,
        id: Uuid,
        document_id: Uuid,
        parent_id: Option<Uuid>,
        author_user_id: Uuid,
        body: &str,
        node_id: Option<&str>,
        page_id: Option<&str>,
        position_x: Option<f64>,
        position_y: Option<f64>,
        anchor_offset_x: Option<f64>,
        anchor_offset_y: Option<f64>,
        region_width: Option<f64>,
        region_height: Option<f64>,
    ) -> Result<CommentRow, ApiError> {
        sqlx::query!(
            r#"
            INSERT INTO comments (
                id, document_id, parent_id, author_user_id, body, node_id,
                page_id, position_x, position_y, anchor_offset_x, anchor_offset_y,
                region_width, region_height
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
            "#,
            id,
            document_id,
            parent_id,
            author_user_id,
            body,
            node_id,
            page_id,
            position_x,
            position_y,
            anchor_offset_x,
            anchor_offset_y,
            region_width,
            region_height,
        )
        .execute(pool)
        .await?;
        find(pool, id).await?.ok_or(ApiError::NotFound)
    }

    pub async fn insert_attachment(
        pool: &PgPool,
        id: Uuid,
        comment_id: Uuid,
        asset_url: &str,
        content_type: &str,
        byte_size: i64,
        sha256: &str,
    ) -> Result<(), ApiError> {
        sqlx::query!(
            r#"
            INSERT INTO comment_attachments (
                id, comment_id, asset_url, content_type, byte_size, sha256
            )
            VALUES ($1, $2, $3, $4, $5, $6)
            "#,
            id,
            comment_id,
            asset_url,
            content_type,
            byte_size,
            sha256,
        )
        .execute(pool)
        .await?;
        Ok(())
    }

    pub async fn replace_attachments(
        pool: &PgPool,
        comment_id: Uuid,
        attachments: &[figma_protocol::rest::CommentAttachmentInput],
    ) -> Result<(), ApiError> {
        sqlx::query!(
            r#"DELETE FROM comment_attachments WHERE comment_id = $1"#,
            comment_id,
        )
        .execute(pool)
        .await?;
        for attachment in attachments {
            insert_attachment(
                pool,
                Uuid::now_v7(),
                comment_id,
                &attachment.asset_url,
                &attachment.content_type,
                attachment.byte_size,
                &attachment.sha256,
            )
            .await?;
        }
        Ok(())
    }

    pub async fn update_body(pool: &PgPool, id: Uuid, body: &str) -> Result<(), ApiError> {
        sqlx::query!(
            r#"UPDATE comments SET body = $2, updated_at = now() WHERE id = $1"#,
            id,
            body,
        )
        .execute(pool)
        .await?;
        Ok(())
    }

    pub async fn set_resolved(pool: &PgPool, id: Uuid, resolved: bool) -> Result<(), ApiError> {
        if resolved {
            sqlx::query!(
                r#"UPDATE comments SET resolved_at = now(), updated_at = now() WHERE id = $1"#,
                id,
            )
            .execute(pool)
            .await?;
        } else {
            sqlx::query!(
                r#"UPDATE comments SET resolved_at = NULL, updated_at = now() WHERE id = $1"#,
                id,
            )
            .execute(pool)
            .await?;
        }
        Ok(())
    }

    pub async fn update_anchor(
        pool: &PgPool,
        id: Uuid,
        node_id: Option<&str>,
        page_id: Option<&str>,
        position_x: Option<f64>,
        position_y: Option<f64>,
        anchor_offset_x: Option<f64>,
        anchor_offset_y: Option<f64>,
        region_width: Option<f64>,
        region_height: Option<f64>,
    ) -> Result<(), ApiError> {
        sqlx::query!(
            r#"
            UPDATE comments
            SET node_id = $2,
                page_id = $3,
                position_x = $4,
                position_y = $5,
                anchor_offset_x = $6,
                anchor_offset_y = $7,
                region_width = $8,
                region_height = $9,
                updated_at = now()
            WHERE id = $1
            "#,
            id,
            node_id,
            page_id,
            position_x,
            position_y,
            anchor_offset_x,
            anchor_offset_y,
            region_width,
            region_height,
        )
        .execute(pool)
        .await?;
        Ok(())
    }

    pub async fn delete(pool: &PgPool, id: Uuid) -> Result<(), ApiError> {
        sqlx::query!(r#"DELETE FROM comments WHERE id = $1"#, id)
            .execute(pool)
            .await?;
        Ok(())
    }

    pub async fn mark_thread_read(
        pool: &PgPool,
        user_id: Uuid,
        comment_id: Uuid,
    ) -> Result<(), ApiError> {
        sqlx::query!(
            r#"
            WITH RECURSIVE ancestors AS (
                SELECT id, parent_id
                FROM comments
                WHERE id = $2
                UNION ALL
                SELECT parent.id, parent.parent_id
                FROM comments parent
                JOIN ancestors child ON child.parent_id = parent.id
            ),
            root AS (
                SELECT id
                FROM ancestors
                WHERE parent_id IS NULL
                LIMIT 1
            ),
            thread AS (
                SELECT c.id
                FROM comments c
                JOIN root ON c.id = root.id
                UNION ALL
                SELECT child.id
                FROM comments child
                JOIN thread parent ON child.parent_id = parent.id
            )
            INSERT INTO comment_reads (user_id, comment_id, read_at)
            SELECT $1, id, now()
            FROM thread
            ON CONFLICT (user_id, comment_id) DO UPDATE
              SET read_at = EXCLUDED.read_at
            "#,
            user_id,
            comment_id,
        )
        .execute(pool)
        .await?;
        Ok(())
    }

    pub async fn mark_thread_unread(
        pool: &PgPool,
        user_id: Uuid,
        comment_id: Uuid,
    ) -> Result<(), ApiError> {
        sqlx::query(
            r#"
            WITH RECURSIVE ancestors AS (
                SELECT id, parent_id
                FROM comments
                WHERE id = $2
                UNION ALL
                SELECT parent.id, parent.parent_id
                FROM comments parent
                JOIN ancestors child ON child.parent_id = parent.id
            ),
            root AS (
                SELECT id
                FROM ancestors
                WHERE parent_id IS NULL
                LIMIT 1
            ),
            thread AS (
                SELECT c.id
                FROM comments c
                JOIN root ON c.id = root.id
                UNION ALL
                SELECT child.id
                FROM comments child
                JOIN thread parent ON child.parent_id = parent.id
            )
            DELETE FROM comment_reads
            WHERE user_id = $1
              AND comment_id IN (SELECT id FROM thread)
            "#,
        )
        .bind(user_id)
        .bind(comment_id)
        .execute(pool)
        .await?;
        Ok(())
    }

    pub async fn mark_document_read(
        pool: &PgPool,
        user_id: Uuid,
        document_id: Uuid,
    ) -> Result<(), ApiError> {
        sqlx::query!(
            r#"
            INSERT INTO comment_reads (user_id, comment_id, read_at)
            SELECT $1, c.id, now()
            FROM comments c
            WHERE c.document_id = $2
            ON CONFLICT (user_id, comment_id) DO UPDATE
              SET read_at = EXCLUDED.read_at
            "#,
            user_id,
            document_id,
        )
        .execute(pool)
        .await?;
        Ok(())
    }

    /// M0+: stamp a snapshot of the prior comment body into
    /// `comment_revisions`. The caller invokes this BEFORE the
    /// UPDATE that overwrites `comments.body`, so each row carries
    /// the body that was visible just before the edit. UUIDv7 keeps
    /// the synthetic PK temporally sortable for the by-comment index.
    pub async fn insert_revision(
        pool: &PgPool,
        comment_id: Uuid,
        body: &str,
        edited_by: Uuid,
    ) -> Result<(), ApiError> {
        sqlx::query!(
            r#"
            INSERT INTO comment_revisions (id, comment_id, body, edited_by)
            VALUES ($1, $2, $3, $4)
            "#,
            Uuid::now_v7(),
            comment_id,
            body,
            edited_by,
        )
        .execute(pool)
        .await?;
        Ok(())
    }

    /// M0+: full revision trail for a single comment, oldest-first.
    /// LEFT JOINs `users` so the editor's display name surfaces in
    /// the response even when the comment lives under a doc the
    /// caller doesn't otherwise share with that user. The editor's
    /// row may have been deleted (FK cascade only fires on user
    /// DELETE, not soft-delete) so `edited_by_display_name` is
    /// nullable on the wire.
    pub async fn list_revisions(
        pool: &PgPool,
        comment_id: Uuid,
    ) -> Result<Vec<CommentRevisionEntry>, ApiError> {
        let rows = sqlx::query!(
            r#"
            SELECT r.id,
                   r.body,
                   r.edited_by,
                   u.display_name AS "edited_by_display_name?: String",
                   r.edited_at
            FROM comment_revisions r
            LEFT JOIN users u ON u.id = r.edited_by
            WHERE r.comment_id = $1
            ORDER BY r.edited_at ASC, r.id ASC
            "#,
            comment_id,
        )
        .fetch_all(pool)
        .await?;
        Ok(rows
            .into_iter()
            .map(|r| CommentRevisionEntry {
                id: r.id,
                body: r.body,
                edited_by: r.edited_by,
                edited_by_display_name: r.edited_by_display_name,
                edited_at: r.edited_at,
            })
            .collect())
    }

    pub async fn mentions_for(pool: &PgPool, comment_id: Uuid) -> Result<Vec<Uuid>, ApiError> {
        let rows = sqlx::query!(
            r#"SELECT mentioned_user_id FROM comment_mentions WHERE comment_id = $1"#,
            comment_id,
        )
        .fetch_all(pool)
        .await?;
        Ok(rows.into_iter().map(|r| r.mentioned_user_id).collect())
    }

    /// Keep the normalized mention mirror aligned with an edited body. The
    /// delete + inserts share one transaction so list/get responses never
    /// observe a half-replaced set.
    pub async fn replace_mentions(
        pool: &PgPool,
        comment_id: Uuid,
        mentioned_user_ids: &[Uuid],
    ) -> Result<(), ApiError> {
        let mut tx = pool.begin().await?;
        sqlx::query("DELETE FROM comment_mentions WHERE comment_id = $1")
            .bind(comment_id)
            .execute(&mut *tx)
            .await?;
        for mentioned_user_id in mentioned_user_ids {
            sqlx::query(
                r#"
                INSERT INTO comment_mentions (comment_id, mentioned_user_id)
                VALUES ($1, $2)
                ON CONFLICT DO NOTHING
                "#,
            )
            .bind(comment_id)
            .bind(mentioned_user_id)
            .execute(&mut *tx)
            .await?;
        }
        tx.commit().await?;
        Ok(())
    }

    /// Single-comment reaction aggregation. Used by the update path
    /// where we already have one specific comment id in hand.
    pub async fn reactions_for_one(
        pool: &PgPool,
        comment_id: Uuid,
        me: Uuid,
    ) -> Result<HashMap<String, ReactionCount>, ApiError> {
        let rows = sqlx::query!(
            r#"
            SELECT emoji,
                   COUNT(*)::int8                 AS "count!",
                   BOOL_OR(user_id = $2)::bool    AS "me_reacted!"
            FROM comment_reactions
            WHERE comment_id = $1
            GROUP BY emoji
            "#,
            comment_id,
            me,
        )
        .fetch_all(pool)
        .await?;
        let mut out = HashMap::with_capacity(rows.len());
        for r in rows {
            out.insert(
                r.emoji,
                ReactionCount {
                    count: r.count as i32,
                    me_reacted: r.me_reacted,
                },
            );
        }
        Ok(out)
    }

    /// Batched aggregation for `GET /v1/documents/:id/comments`. One
    /// SQL round-trip for the entire thread; the caller dispatches
    /// the resulting map back onto each row by comment id.
    pub async fn reactions_for_many(
        pool: &PgPool,
        comment_ids: &[Uuid],
        me: Uuid,
    ) -> Result<HashMap<Uuid, HashMap<String, ReactionCount>>, ApiError> {
        if comment_ids.is_empty() {
            return Ok(HashMap::new());
        }
        let rows = sqlx::query!(
            r#"
            SELECT comment_id,
                   emoji,
                   COUNT(*)::int8              AS "count!",
                   BOOL_OR(user_id = $2)::bool AS "me_reacted!"
            FROM comment_reactions
            WHERE comment_id = ANY($1)
            GROUP BY comment_id, emoji
            "#,
            comment_ids,
            me,
        )
        .fetch_all(pool)
        .await?;
        let mut out: HashMap<Uuid, HashMap<String, ReactionCount>> = HashMap::new();
        for r in rows {
            out.entry(r.comment_id).or_default().insert(
                r.emoji,
                ReactionCount {
                    count: r.count as i32,
                    me_reacted: r.me_reacted,
                },
            );
        }
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::{is_supported_reaction_emoji, parse_mention_emails};

    #[test]
    fn accepts_single_rgi_reaction_sequences() {
        for emoji in ["👍", "👍🏽", "😶‍🌫️", "🏳️‍⚧️", "🇮🇷"] {
            assert!(
                is_supported_reaction_emoji(emoji),
                "expected {emoji:?} to be a supported reaction"
            );
        }
    }

    #[test]
    fn rejects_text_symbols_and_multiple_emoji() {
        for value in ["hello", "+", "👍👍", " 👍 ", ""] {
            assert!(
                !is_supported_reaction_emoji(value),
                "expected {value:?} to be rejected as a reaction"
            );
        }
    }

    #[test]
    fn finds_at_email() {
        let v = parse_mention_emails("hey @alice@figma.local what do you think?");
        assert_eq!(v, vec!["alice@figma.local"]);
    }

    #[test]
    fn finds_multiple() {
        let v = parse_mention_emails("@bob@x.com and @alice@y.com please");
        assert_eq!(v, vec!["bob@x.com", "alice@y.com"]);
    }

    #[test]
    fn ignores_bare_at_word() {
        let v = parse_mention_emails("@notanemail says hi");
        assert!(v.is_empty());
    }

    #[test]
    fn ignores_email_without_leading_at() {
        let v = parse_mention_emails("contact me at alice@figma.local later");
        assert!(v.is_empty());
    }

    #[test]
    fn requires_dot_after_at() {
        let v = parse_mention_emails("@alice@localhost");
        assert!(v.is_empty());
    }
}
