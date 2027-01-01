//! Per-user notification feed (M13.17).
//!
//! MVP scope: one producer (`document_shared`, emitted by
//! `share::upsert_share`) plus list + mark-read endpoints. The
//! schema is producer-agnostic so future events (mentions, comment
//! replies, doc renames) just need a `kind` + insert helper.
//!
//! Live push (M14.x): after the row is persisted the helpers also
//! publish the DTO onto `events.user.{recipient_user_id}` via NATS.
//! The realtime crate exposes a per-user WebSocket
//! (`GET /ws/user-events`) that subscribes to that subject and fans
//! every payload out to the connected client so the bell badge
//! updates without polling.

use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::Json;
use chrono::{DateTime, Utc};
use figma_protocol::rest::{NotificationResponse, NotificationsListResponse, UnreadCountResponse};
use figma_storage::PgPool;
use serde::Deserialize;
use uuid::Uuid;

use crate::cursor;
use crate::error::ApiError;
use crate::middleware::AuthClaims;
use crate::state::AppState;

const DEFAULT_LIMIT: i64 = 50;
const MAX_LIMIT: i64 = 200;

#[derive(Debug, Deserialize)]
pub struct ListQuery {
    /// `?unread=true` filters to rows with `read_at IS NULL`.
    #[serde(default)]
    pub unread: bool,
    #[serde(default)]
    pub limit: Option<i64>,
    /// Opaque `base64url(<created_at>;<id>)` cursor from the
    /// previous response's `next_cursor`. Decoded into a
    /// `(created_at, id)` pair so paging across ties on
    /// `created_at` stays stable. Bad cursors → 400.
    #[serde(default)]
    pub cursor: Option<String>,
    /// N1: `?workspace=<uuid>` filters to notifications stamped
    /// with that workspace_id. Absent / null = no filter (legacy
    /// "all sources" behavior).
    #[serde(default)]
    pub workspace: Option<Uuid>,
    /// `?request=true` narrows to the "request" kinds the bell-
    /// popover's Requests sub-tab cares about (`document_shared`,
    /// `workspace_member_added`). Defined server-side so the
    /// client doesn't have to maintain its own kind list; the
    /// set of qualifying kinds is `REQUEST_KINDS` below.
    #[serde(default)]
    pub request: bool,
}

/// Notification `kind` values surfaced under the bell-popover's
/// "Requests" sub-tab. These are the rows that get Accept /
/// Decline action buttons. Frontend's `isRequestKind` mirrors
/// this list; keep them in sync if you add a new request kind.
const REQUEST_KINDS: &[&str] = &[
    "document_shared",
    "document_edit_requested",
    "document_edit_request_approved",
    "document_edit_request_denied",
    "workspace_member_added",
    "seat_request_approved",
    "seat_request_denied",
];

/// Helper for cross-module consumers (DTO + read-all handler).
fn kind_is_request(kind: &str) -> bool {
    REQUEST_KINDS.iter().any(|k| *k == kind)
}

pub async fn list_notifications(
    State(state): State<AppState>,
    claims: AuthClaims,
    Query(q): Query<ListQuery>,
) -> Result<Json<NotificationsListResponse>, ApiError> {
    let user_id = claims.user_id()?;
    let limit = q.limit.unwrap_or(DEFAULT_LIMIT).clamp(1, MAX_LIMIT);
    let cursor = match q.cursor.as_deref() {
        Some(s) => Some(cursor::decode_cursor(s)?),
        None => None,
    };
    // Over-fetch one row so we can detect "there's more" without an
    // extra COUNT. Drop the trailing row, then mint the cursor from
    // the LAST RETURNED row (not the dropped extra). The query
    // predicate is `(created_at, id) < ($4, $5)` — strict less-than
    // in DESC order — so the next call needs a cursor strictly
    // greater than (in DESC, "newer than") the row that follows.
    // Encoding from the popped extra would skip it; encoding from
    // the last returned row makes the next page start with what
    // we dropped (the row immediately older). See cursor_pagination
    // test that walks the full set.
    let mut rows = repo::list(
        &state.pg,
        user_id,
        q.unread,
        q.workspace,
        q.request,
        limit + 1,
        cursor,
    )
    .await?;
    let has_more = (rows.len() as i64) > limit;
    if has_more {
        rows.pop();
    }
    let next_cursor = if has_more {
        rows.last()
            .map(|r| cursor::encode_cursor(r.created_at, r.id))
    } else {
        None
    };
    let unread_count = repo::unread_count(&state.pg, user_id).await?;
    let notifications = rows.into_iter().map(into_dto).collect();
    Ok(Json(NotificationsListResponse {
        notifications,
        unread_count,
        next_cursor,
    }))
}

pub async fn mark_read(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(id): Path<Uuid>,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;
    let touched = repo::mark_read(&state.pg, user_id, id).await?;
    if touched {
        Ok(StatusCode::NO_CONTENT)
    } else {
        Err(ApiError::NotFound)
    }
}

/// Optional `?workspace=<uuid>` + `?request=true` scope the mark-
/// all-read so it touches the same set the bell popover is
/// currently showing. When both are absent the handler matches its
/// legacy behavior (every unread row for the user). The frontend's
/// confirm modal forwards whichever filters are active so the user
/// only marks what they can see.
#[derive(Debug, Default, Deserialize)]
pub struct MarkAllReadQuery {
    #[serde(default)]
    pub workspace: Option<Uuid>,
    #[serde(default)]
    pub request: bool,
}

pub async fn mark_all_read(
    State(state): State<AppState>,
    claims: AuthClaims,
    Query(q): Query<MarkAllReadQuery>,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;
    repo::mark_all_read(&state.pg, user_id, q.workspace, q.request).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Inverse of [`mark_read`] — clears `read_at` so the bell badge
/// re-counts the row. Lets users "save for later" without a
/// separate snooze table. 404 when the row doesn't exist or
/// belongs to another user; the WHERE clause checks both, so the
/// caller can't probe foreign IDs.
pub async fn mark_unread(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(id): Path<Uuid>,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;
    let touched = repo::mark_unread(&state.pg, user_id, id).await?;
    if touched {
        figma_observability::audit::count_event("figma_notifications_unread_total");
        Ok(StatusCode::NO_CONTENT)
    } else {
        Err(ApiError::NotFound)
    }
}

/// Cheap integer-only endpoint the bell badge polls. Single
/// `COUNT(*)` over `notifications WHERE user_id = $1 AND
/// read_at IS NULL` — no joins, no DTO list construction.
pub async fn unread_count(
    State(state): State<AppState>,
    claims: AuthClaims,
) -> Result<Json<UnreadCountResponse>, ApiError> {
    let user_id = claims.user_id()?;
    let unread_count = repo::unread_count(&state.pg, user_id).await?;
    figma_observability::audit::count_event("figma_notifications_unread_count_fetch_total");
    Ok(Json(UnreadCountResponse { unread_count }))
}

// ── Producer helpers ───────────────────────────────────────────────────────

/// Returns true if the recipient has the named pref enabled
/// (or has no row → defaults to true). Best-effort: a DB error
/// returns true so a transient failure doesn't silently drop
/// notifications.
async fn pref_enabled(pool: &PgPool, user_id: Uuid, key: &str) -> bool {
    let row = sqlx::query!(
        r#"SELECT enabled FROM user_notification_prefs
           WHERE user_id = $1 AND key = $2"#,
        user_id,
        key,
    )
    .fetch_optional(pool)
    .await;
    match row {
        Ok(Some(r)) => r.enabled,
        Ok(None) => true, // default: enabled
        Err(_) => true,   // best-effort: don't silently drop on transient DB error
    }
}

/// M14.11: notify everyone with an ACL on the doc (except the
/// actor + the owner) that the doc was renamed. Best-effort: a
/// failed lookup or insert is logged but doesn't roll back the
/// rename itself.
pub async fn notify_document_renamed(
    pool: &PgPool,
    document_id: Uuid,
    actor_user_id: Uuid,
    actor_display_name: &str,
    old_name: &str,
    new_name: &str,
) -> Result<(), ApiError> {
    if old_name == new_name {
        return Ok(());
    }
    // Recipients: every user-principal on the doc's ACL who isn't
    // the actor. Owner gets one too (so they see "Bob renamed your
    // file") unless they're the actor. SQLx's UNION type inference
    // widens the column to nullable; cast to declare it NOT NULL.
    let rows = sqlx::query!(
        r#"
        SELECT principal_id AS "principal_id!: Uuid" FROM (
            SELECT DISTINCT principal_id
            FROM document_acl
            WHERE document_id = $1
              AND principal_type = 'user'
              AND principal_id <> $2
            UNION
            SELECT owner_user_id AS principal_id
            FROM documents
            WHERE id = $1 AND owner_user_id <> $2
        ) AS recipients
        "#,
        document_id,
        actor_user_id,
    )
    .fetch_all(pool)
    .await?;

    let title = format!("{actor_display_name} renamed “{old_name}” → “{new_name}”",);
    let link = format!("/design/?doc={document_id}");
    for row in rows {
        let rid = row.principal_id;
        if rid == actor_user_id {
            continue;
        }
        if !pref_enabled(pool, rid, "inapp.docs").await {
            tracing::debug!(
                recipient_user_id = %rid,
                key = "inapp.docs",
                "notification suppressed by user pref",
            );
            continue;
        }
        let _ = repo::insert(
            pool,
            rid,
            "document_renamed",
            &title,
            "",
            Some(&link),
            Some(actor_user_id),
            Some(document_id),
            None,
        )
        .await;
    }
    Ok(())
}

/// M14.5: notify a mentioned user that they're tagged in a
/// comment. Body excerpt is truncated to ~140 chars so the
/// notification stays compact.
#[allow(clippy::too_many_arguments)]
pub async fn notify_comment_mention(
    state: &AppState,
    recipient_user_id: Uuid,
    actor_user_id: Uuid,
    document_id: Uuid,
    comment_id: Uuid,
    actor_display_name: &str,
    document_name: &str,
    body: &str,
) -> Result<(), ApiError> {
    if recipient_user_id == actor_user_id {
        return Ok(());
    }
    // Figma's comment-notification contract keeps in-app notifications on
    // even when email is set to Nothing. Email eligibility is handled by the
    // durable comment-email dispatcher; the bell row must not share that
    // suppression state.
    let title = format!("{actor_display_name} mentioned you in “{document_name}”",);
    let mut excerpt: String = body.chars().take(140).collect();
    if body.chars().count() > 140 {
        excerpt.push('…');
    }
    // Link deep-anchors the comment so the viewer can scroll to it
    // (or just open the panel for now).
    let link = format!("/design/?doc={document_id}#comment={comment_id}");
    let row = repo::insert(
        &state.pg,
        recipient_user_id,
        "comment_mention",
        &title,
        &excerpt,
        Some(&link),
        Some(actor_user_id),
        Some(document_id),
        None,
    )
    .await?;
    publish_user_event(state, recipient_user_id, &row).await;
    Ok(())
}

/// M14.5: notify a user that someone replied to their comment (or
/// to an ancestor in the thread they participated in). Same shape
/// as `notify_comment_mention` but uses kind `"comment_reply"` so
/// the bell popover can render a distinct icon / verb. Skipped
/// when the recipient is the actor (replying to your own thread).
#[allow(clippy::too_many_arguments)]
pub async fn notify_comment_reply(
    state: &AppState,
    recipient_user_id: Uuid,
    actor_user_id: Uuid,
    document_id: Uuid,
    comment_id: Uuid,
    actor_display_name: &str,
    document_name: &str,
    body: &str,
) -> Result<(), ApiError> {
    if recipient_user_id == actor_user_id {
        return Ok(());
    }
    // In-app comment notifications cannot be disabled. Per-file/global
    // comment preferences only govern outbound email.
    let title = format!("{actor_display_name} replied in “{document_name}”",);
    let mut excerpt: String = body.chars().take(140).collect();
    if body.chars().count() > 140 {
        excerpt.push('…');
    }
    let link = format!("/design/?doc={document_id}#comment={comment_id}");
    let row = repo::insert(
        &state.pg,
        recipient_user_id,
        "comment_reply",
        &title,
        &excerpt,
        Some(&link),
        Some(actor_user_id),
        Some(document_id),
        None,
    )
    .await?;
    publish_user_event(state, recipient_user_id, &row).await;
    Ok(())
}

/// M14.x: notify a comment author that someone reacted to their
/// comment. Skipped when the reactor is the author (no self-bell).
/// Gated by `inapp.reactions` (default: enabled). The body is left
/// empty — the title already carries the emoji, so the notification
/// row reads cleanly in the bell popover without redundant text.
#[allow(clippy::too_many_arguments)]
pub async fn notify_comment_reaction(
    state: &AppState,
    recipient_user_id: Uuid,
    actor_user_id: Uuid,
    document_id: Uuid,
    comment_id: Uuid,
    emoji: &str,
    actor_display_name: &str,
    document_name: &str,
) -> Result<(), ApiError> {
    if recipient_user_id == actor_user_id {
        return Ok(());
    }
    // In-app reaction notifications remain enabled independently of email
    // preferences, matching Figma's documented behavior.
    let _ = document_name; // reserved for future title variants; kept in signature for parity with other helpers
    let title = format!("{actor_display_name} reacted {emoji} to your comment",);
    let link = format!("/design/?doc={document_id}#comment={comment_id}");
    let row = repo::insert(
        &state.pg,
        recipient_user_id,
        "comment_reaction",
        &title,
        "",
        Some(&link),
        Some(actor_user_id),
        Some(document_id),
        None,
    )
    .await?;
    publish_user_event(state, recipient_user_id, &row).await;
    Ok(())
}

/// M14.11: notify a user that they've been added to a workspace.
/// `workspace_id` is stamped on the notification row so the bell-
/// popover source filter (N1) can group by workspace and the
/// Decline button (N3) knows which membership to drop.
pub async fn notify_workspace_member_added(
    state: &AppState,
    recipient_user_id: Uuid,
    actor_user_id: Uuid,
    workspace_id: Uuid,
    workspace_name: &str,
    role: &str,
) -> Result<(), ApiError> {
    if recipient_user_id == actor_user_id {
        return Ok(());
    }
    if !pref_enabled(&state.pg, recipient_user_id, "inapp.workspace").await {
        tracing::debug!(
            recipient_user_id = %recipient_user_id,
            key = "inapp.workspace",
            "notification suppressed by user pref",
        );
        return Ok(());
    }
    // N2: the bell-popover "Invites and requests" radio maps to
    // `inapp.requests`. When set to "None" the user wants all
    // request-kind notifications suppressed regardless of other
    // category toggles, so this AND-gate runs last.
    if !pref_enabled(&state.pg, recipient_user_id, "inapp.requests").await {
        tracing::debug!(
            recipient_user_id = %recipient_user_id,
            key = "inapp.requests",
            "notification suppressed by user pref",
        );
        return Ok(());
    }
    let title = format!("You were added to “{workspace_name}”");
    let body = format!("Role: {role}");
    // Link to /files anchored on the workspace; sidebar switcher
    // can react to the hash when M14 adds workspace deep-linking.
    let link = "/files/".to_string();
    let row = repo::insert(
        &state.pg,
        recipient_user_id,
        "workspace_member_added",
        &title,
        &body,
        Some(&link),
        Some(actor_user_id),
        None,
        Some(workspace_id),
    )
    .await?;
    publish_user_event(state, recipient_user_id, &row).await;
    Ok(())
}

/// M16.x: seat-request decision — fires after an admin approves or
/// denies a pending request. `decided` is true for approve, false
/// for deny. Gates on the same `inapp.workspace` + `inapp.requests`
/// prefs as workspace_member_added since they're the same flavor.
/// No-op when the admin decided their own request (corner case from
/// edits or admin-on-admin submits).
pub async fn notify_seat_request_decision(
    state: &AppState,
    recipient_user_id: Uuid,
    actor_user_id: Uuid,
    workspace_id: Uuid,
    workspace_name: &str,
    requested_role: &str,
    approved: bool,
) -> Result<(), ApiError> {
    if recipient_user_id == actor_user_id {
        return Ok(());
    }
    if !pref_enabled(&state.pg, recipient_user_id, "inapp.workspace").await {
        return Ok(());
    }
    if !pref_enabled(&state.pg, recipient_user_id, "inapp.requests").await {
        return Ok(());
    }
    let (kind, title, body) = if approved {
        (
            "seat_request_approved",
            format!("Your seat request for “{workspace_name}” was approved"),
            format!(
                "You're now {} in {}.",
                role_article(requested_role),
                workspace_name
            ),
        )
    } else {
        (
            "seat_request_denied",
            format!("Your seat request for “{workspace_name}” was declined"),
            format!(
                "Your request for {} access was declined.",
                role_article(requested_role)
            ),
        )
    };
    let link = "/files/".to_string();
    let row = repo::insert(
        &state.pg,
        recipient_user_id,
        kind,
        &title,
        &body,
        Some(&link),
        Some(actor_user_id),
        None,
        Some(workspace_id),
    )
    .await?;
    publish_user_event(state, recipient_user_id, &row).await;
    Ok(())
}

/// Product-owner variant of the seat decision notification. The
/// owner console is deployment-authenticated and has no application
/// user identity, so the notification is explicitly system-authored
/// (`actor_user_id = NULL`) instead of impersonating a workspace
/// administrator.
pub async fn notify_system_seat_request_decision(
    state: &AppState,
    recipient_user_id: Uuid,
    workspace_id: Uuid,
    workspace_name: &str,
    requested_role: &str,
    approved: bool,
) -> Result<(), ApiError> {
    if !pref_enabled(&state.pg, recipient_user_id, "inapp.workspace").await {
        return Ok(());
    }
    if !pref_enabled(&state.pg, recipient_user_id, "inapp.requests").await {
        return Ok(());
    }
    let (kind, title, body) = if approved {
        (
            "seat_request_approved",
            format!("Your seat request for “{workspace_name}” was approved"),
            format!(
                "Product administration granted you {} access in {}.",
                role_article(requested_role),
                workspace_name
            ),
        )
    } else {
        (
            "seat_request_denied",
            format!("Your seat request for “{workspace_name}” was declined"),
            format!(
                "Product administration declined your request for {} access.",
                role_article(requested_role)
            ),
        )
    };
    let row = repo::insert(
        &state.pg,
        recipient_user_id,
        kind,
        &title,
        &body,
        Some("/files/"),
        None,
        None,
        Some(workspace_id),
    )
    .await?;
    publish_user_event(state, recipient_user_id, &row).await;
    Ok(())
}

/// "an editor" / "an admin" / "a viewer". Trivial but keeps the
/// notification copy grammatical without leaking a/an logic into
/// every callsite.
fn role_article(role: &str) -> String {
    match role {
        "admin" | "editor" => format!("an {role}"),
        other => format!("a {other}"),
    }
}

/// Insert a `document_shared` notification. Called from
/// `share::upsert_share` after the ACL row lands. No-op when the
/// recipient equals the actor (sharing-to-self).
pub async fn notify_document_shared(
    state: &AppState,
    recipient_user_id: Uuid,
    actor_user_id: Uuid,
    document_id: Uuid,
    actor_display_name: &str,
    document_name: &str,
    role: &str,
) -> Result<(), ApiError> {
    if recipient_user_id == actor_user_id {
        return Ok(());
    }
    if !pref_enabled(&state.pg, recipient_user_id, "inapp.share").await {
        tracing::debug!(
            recipient_user_id = %recipient_user_id,
            key = "inapp.share",
            "notification suppressed by user pref",
        );
        return Ok(());
    }
    // N2: the bell-popover "Invites and requests = None" radio
    // also suppresses share-with-you events (they appear under
    // the Requests sub-tab as actionable items, same as workspace
    // member-added).
    if !pref_enabled(&state.pg, recipient_user_id, "inapp.requests").await {
        tracing::debug!(
            recipient_user_id = %recipient_user_id,
            key = "inapp.requests",
            "notification suppressed by user pref",
        );
        return Ok(());
    }
    let title = format!("{actor_display_name} shared “{document_name}” with you",);
    let body = format!("Role: {role}");
    let link = format!("/design/?doc={document_id}");
    let row = repo::insert(
        &state.pg,
        recipient_user_id,
        "document_shared",
        &title,
        &body,
        Some(&link),
        Some(actor_user_id),
        Some(document_id),
        None,
    )
    .await?;
    publish_user_event(state, recipient_user_id, &row).await;
    Ok(())
}

/// A viewer asked to edit a document. Every effective editor receives this
/// actionable request; the document owner additionally receives email from
/// the edit-request handler.
#[allow(clippy::too_many_arguments)]
pub async fn notify_document_edit_requested(
    state: &AppState,
    recipient_user_id: Uuid,
    requester_user_id: Uuid,
    document_id: Uuid,
    request_id: Uuid,
    requester_display_name: &str,
    document_name: &str,
) -> Result<(), ApiError> {
    if recipient_user_id == requester_user_id {
        return Ok(());
    }
    if !pref_enabled(&state.pg, recipient_user_id, "inapp.share").await
        || !pref_enabled(&state.pg, recipient_user_id, "inapp.requests").await
    {
        return Ok(());
    }
    let title = format!("{requester_display_name} wants to edit “{document_name}”");
    let body = "Review this edit access request";
    let link = format!("/design/?doc={document_id}&edit-request={request_id}");
    let row = repo::insert(
        &state.pg,
        recipient_user_id,
        "document_edit_requested",
        &title,
        body,
        Some(&link),
        Some(requester_user_id),
        Some(document_id),
        None,
    )
    .await?;
    publish_user_event(state, recipient_user_id, &row).await;
    Ok(())
}

/// Notify the requester after an editor approves or denies document access.
pub async fn notify_document_edit_request_decision(
    state: &AppState,
    requester_user_id: Uuid,
    actor_user_id: Uuid,
    document_id: Uuid,
    document_name: &str,
    approved: bool,
) -> Result<(), ApiError> {
    if requester_user_id == actor_user_id {
        return Ok(());
    }
    if !pref_enabled(&state.pg, requester_user_id, "inapp.share").await
        || !pref_enabled(&state.pg, requester_user_id, "inapp.requests").await
    {
        return Ok(());
    }
    let (kind, title, body) = if approved {
        (
            "document_edit_request_approved",
            format!("You can now edit “{document_name}”"),
            "Your edit access request was approved",
        )
    } else {
        (
            "document_edit_request_denied",
            format!("Your request to edit “{document_name}” was declined"),
            "You still have view access",
        )
    };
    let link = format!("/design/?doc={document_id}");
    let row = repo::insert(
        &state.pg,
        requester_user_id,
        kind,
        &title,
        body,
        Some(&link),
        Some(actor_user_id),
        Some(document_id),
        None,
    )
    .await?;
    publish_user_event(state, requester_user_id, &row).await;
    Ok(())
}

/// Best-effort publish onto `events.user.{recipient_user_id}`.
/// The realtime crate exposes `GET /ws/user-events` which
/// subscribes to that subject and forwards the payload to the
/// authenticated client. NATS failures are logged at warn level
/// and dropped — the row is already persisted, so the bell badge
/// will catch up on the next `GET /v1/notifications` poll.
///
/// Wire shape mirrors `NotificationResponse` so the frontend can
/// share the render code path between WS frames and REST results.
async fn publish_user_event(state: &AppState, recipient_user_id: Uuid, row: &NotificationRow) {
    let Some(nats) = state.nats.as_ref() else {
        return;
    };
    let dto = build_dto(row);
    let bytes = match serde_json::to_vec(&dto) {
        Ok(b) => b,
        Err(err) => {
            tracing::warn!(error = %err, "user-events JSON encode failed");
            return;
        }
    };
    let subject = format!("events.user.{recipient_user_id}");
    match nats.publish(subject, bytes.into()).await {
        Ok(()) => {
            figma_observability::audit::count_event("figma_notification_pushed_total");
        }
        Err(e) => {
            tracing::warn!(error = ?e, "user-events nats publish failed");
        }
    }
}

// ── Repo ───────────────────────────────────────────────────────────────────

pub(crate) struct NotificationRow {
    pub id: Uuid,
    pub kind: String,
    pub title: String,
    pub body: String,
    pub link: Option<String>,
    pub actor_user_id: Option<Uuid>,
    pub actor_display_name: Option<String>,
    pub actor_email: Option<String>,
    pub actor_avatar_url: Option<String>,
    pub document_id: Option<Uuid>,
    pub document_name: Option<String>,
    /// N1: source workspace for the bell-popover filter chip.
    /// Nullable so legacy rows + account-wide alerts keep working.
    pub workspace_id: Option<Uuid>,
    pub workspace_name: Option<String>,
    pub read_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
}

pub(crate) mod repo {
    use super::*;

    pub async fn list(
        pool: &PgPool,
        user_id: Uuid,
        unread_only: bool,
        workspace_filter: Option<Uuid>,
        request_only: bool,
        limit: i64,
        cursor: Option<(DateTime<Utc>, Uuid)>,
    ) -> Result<Vec<NotificationRow>, ApiError> {
        // Split into per-column NULLable scalars so a cursor-less
        // call still hits the simple plan (predicate folds away).
        let (cur_ts, cur_id) = match cursor {
            Some((ts, id)) => (Some(ts), Some(id)),
            None => (None, None),
        };
        // Materialize the request-kind set once per call so the
        // SQL stays readable. Empty Vec when `request_only=false`
        // means the `kind = ANY($7)` predicate is short-circuited
        // by the OR `NOT $8`.
        let request_kinds: Vec<String> = if request_only {
            REQUEST_KINDS.iter().map(|s| s.to_string()).collect()
        } else {
            Vec::new()
        };
        Ok(sqlx::query_as!(
            NotificationRow,
            r#"
            SELECT n.id, n.kind, n.title, n.body, n.link,
                   n.actor_user_id,
                   u.display_name AS "actor_display_name?: String",
                   u.email        AS "actor_email?: String",
                   u.avatar_url   AS "actor_avatar_url?: String",
                   n.document_id,
                   d.name         AS "document_name?: String",
                   n.workspace_id,
                   w.name         AS "workspace_name?: String",
                   n.read_at, n.created_at
            FROM notifications n
            LEFT JOIN users      u ON u.id = n.actor_user_id
            LEFT JOIN documents  d ON d.id = n.document_id
            LEFT JOIN workspaces w ON w.id = n.workspace_id
            WHERE n.user_id = $1
              AND (NOT $2::bool OR n.read_at IS NULL)
              AND ($6::uuid IS NULL OR n.workspace_id = $6)
              AND (NOT $8::bool OR n.kind = ANY($7))
              AND ($4::timestamptz IS NULL OR (n.created_at, n.id) < ($4, $5))
            ORDER BY n.created_at DESC, n.id DESC
            LIMIT $3
            "#,
            user_id,
            unread_only,
            limit,
            cur_ts,
            cur_id,
            workspace_filter,
            &request_kinds,
            request_only,
        )
        .fetch_all(pool)
        .await?)
    }

    pub async fn unread_count(pool: &PgPool, user_id: Uuid) -> Result<i64, ApiError> {
        let row = sqlx::query!(
            r#"
            SELECT COUNT(*) AS "count!: i64"
            FROM notifications
            WHERE user_id = $1 AND read_at IS NULL
            "#,
            user_id,
        )
        .fetch_one(pool)
        .await?;
        Ok(row.count)
    }

    pub async fn mark_read(pool: &PgPool, user_id: Uuid, id: Uuid) -> Result<bool, ApiError> {
        let res = sqlx::query!(
            r#"
            UPDATE notifications
            SET read_at = now()
            WHERE id = $1 AND user_id = $2 AND read_at IS NULL
            "#,
            id,
            user_id,
        )
        .execute(pool)
        .await?;
        Ok(res.rows_affected() > 0)
    }

    pub async fn mark_unread(pool: &PgPool, user_id: Uuid, id: Uuid) -> Result<bool, ApiError> {
        let res = sqlx::query!(
            r#"
            UPDATE notifications
            SET read_at = NULL
            WHERE id = $1 AND user_id = $2
            "#,
            id,
            user_id,
        )
        .execute(pool)
        .await?;
        Ok(res.rows_affected() > 0)
    }

    pub async fn mark_all_read(
        pool: &PgPool,
        user_id: Uuid,
        workspace_filter: Option<Uuid>,
        request_only: bool,
    ) -> Result<(), ApiError> {
        let request_kinds: Vec<String> = if request_only {
            REQUEST_KINDS.iter().map(|s| s.to_string()).collect()
        } else {
            Vec::new()
        };
        sqlx::query!(
            r#"
            UPDATE notifications
            SET read_at = now()
            WHERE user_id = $1
              AND read_at IS NULL
              AND ($2::uuid IS NULL OR workspace_id = $2)
              AND (NOT $4::bool OR kind = ANY($3))
            "#,
            user_id,
            workspace_filter,
            &request_kinds,
            request_only,
        )
        .execute(pool)
        .await?;
        Ok(())
    }

    /// Insert a row and return it with the same joined fields the
    /// list query exposes (`actor_*`, `document_name`). The extra
    /// SELECT keeps the publish payload self-contained — the WS
    /// subscriber doesn't have to do a follow-up REST fetch to
    /// resolve display names.
    #[allow(clippy::too_many_arguments)]
    pub async fn insert(
        pool: &PgPool,
        user_id: Uuid,
        kind: &str,
        title: &str,
        body: &str,
        link: Option<&str>,
        actor_user_id: Option<Uuid>,
        document_id: Option<Uuid>,
        workspace_id: Option<Uuid>,
    ) -> Result<NotificationRow, ApiError> {
        let id = Uuid::now_v7();
        // Best-effort: when the caller didn't pass workspace_id but
        // did pass document_id, derive it from the doc so the
        // bell-popover source filter has something to group by.
        let resolved_workspace_id = match (workspace_id, document_id) {
            (Some(w), _) => Some(w),
            (None, Some(doc_id)) => sqlx::query!(
                r#"SELECT workspace_id FROM documents WHERE id = $1"#,
                doc_id,
            )
            .fetch_optional(pool)
            .await?
            .map(|r| r.workspace_id),
            (None, None) => None,
        };
        sqlx::query!(
            r#"
            INSERT INTO notifications
                (id, user_id, kind, title, body, link, actor_user_id, document_id, workspace_id)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
            "#,
            id,
            user_id,
            kind,
            title,
            body,
            link,
            actor_user_id,
            document_id,
            resolved_workspace_id,
        )
        .execute(pool)
        .await?;
        // Same SELECT shape as `list()` so the resulting row drops
        // straight into `NotificationResponse`. Missing joins are
        // expected for `actor_user_id IS NULL` / no document, so we
        // use `LEFT JOIN`.
        let row = sqlx::query_as!(
            NotificationRow,
            r#"
            SELECT n.id, n.kind, n.title, n.body, n.link,
                   n.actor_user_id,
                   u.display_name AS "actor_display_name?: String",
                   u.email        AS "actor_email?: String",
                   u.avatar_url   AS "actor_avatar_url?: String",
                   n.document_id,
                   d.name         AS "document_name?: String",
                   n.workspace_id,
                   w.name         AS "workspace_name?: String",
                   n.read_at, n.created_at
            FROM notifications n
            LEFT JOIN users      u ON u.id = n.actor_user_id
            LEFT JOIN documents  d ON d.id = n.document_id
            LEFT JOIN workspaces w ON w.id = n.workspace_id
            WHERE n.id = $1
            "#,
            id,
        )
        .fetch_one(pool)
        .await?;
        Ok(row)
    }
}

fn into_dto(row: NotificationRow) -> NotificationResponse {
    let is_request = kind_is_request(&row.kind);
    NotificationResponse {
        id: row.id,
        kind: row.kind,
        title: row.title,
        body: row.body,
        link: row.link,
        actor_user_id: row.actor_user_id,
        actor_display_name: row.actor_display_name,
        actor_email: row.actor_email,
        actor_avatar_url: row.actor_avatar_url,
        document_id: row.document_id,
        document_name: row.document_name,
        workspace_id: row.workspace_id,
        workspace_name: row.workspace_name,
        is_request,
        read_at: row.read_at,
        created_at: row.created_at,
    }
}

/// Borrowing version of `into_dto` used by the publish path.
/// Kept separate from `into_dto` because the REST `list` path can
/// move out of its rows while the publish path needs the row to
/// stay live (the caller still owns the row by-reference).
fn build_dto(row: &NotificationRow) -> NotificationResponse {
    NotificationResponse {
        id: row.id,
        kind: row.kind.clone(),
        title: row.title.clone(),
        body: row.body.clone(),
        link: row.link.clone(),
        actor_user_id: row.actor_user_id,
        actor_display_name: row.actor_display_name.clone(),
        actor_email: row.actor_email.clone(),
        actor_avatar_url: row.actor_avatar_url.clone(),
        document_id: row.document_id,
        document_name: row.document_name.clone(),
        workspace_id: row.workspace_id,
        workspace_name: row.workspace_name.clone(),
        is_request: kind_is_request(&row.kind),
        read_at: row.read_at,
        created_at: row.created_at,
    }
}

// === delete_read_notifs_v1 ===
/// `DELETE /v1/notifications/read` — purge every notification for
/// the caller whose `read_at IS NOT NULL`. Unread rows are
/// preserved so the bell badge count stays accurate. Returns the
/// number of rows deleted so the UI can flash a quick "cleared N"
/// toast and decide whether to re-fetch the list. No date filter —
/// the user wants everything they've already seen gone, even rows
/// from years ago.
///
/// SQL lives next to the handler (rather than in the `repo` module
/// above) because re-opening that module from outside would touch
/// the agent-owned block; the inline `sqlx::query!` keeps this
/// change additive at the end of the file.
pub async fn delete_read_notifications(
    State(state): State<AppState>,
    claims: AuthClaims,
) -> Result<Json<figma_protocol::rest::DeleteReadNotificationsResponse>, ApiError> {
    let user_id = claims.user_id()?;
    let res = sqlx::query!(
        r#"
        DELETE FROM notifications
        WHERE user_id = $1 AND read_at IS NOT NULL
        "#,
        user_id,
    )
    .execute(&state.pg)
    .await?;
    let deleted_count = res.rows_affected() as i64;
    figma_observability::audit::count_event("figma_notifications_read_purged_total");
    Ok(Json(
        figma_protocol::rest::DeleteReadNotificationsResponse { deleted_count },
    ))
}
// === /delete_read_notifs_v1 ===

// === bulk_mark_read_v1 ===
/// `POST /v1/notifications/bulk-read` — flip up to 200 notifications
/// from unread to read in a single round-trip. The bell popover's
/// "mark these as read" multi-select drives this; doing 200 single
/// POSTs would saturate the connection pool and visibly stagger the
/// badge count.
///
/// Validation: the body's `ids` must hold between 1 and 200 entries.
/// Empty payloads would just no-op but they almost always indicate a
/// client bug, so we 400 to surface it. The cap matches the existing
/// `MAX_LIMIT` on the list endpoint so a "select all visible" action
/// can be replayed safely.
///
/// The UPDATE filters on `user_id = $1` so a caller can't sneak
/// foreign ids through, and on `read_at IS NULL` so re-sending an
/// already-read row is a no-op (rather than touching `read_at` again
/// and re-ordering the audit trail).
pub async fn bulk_mark_read(
    State(state): State<AppState>,
    claims: AuthClaims,
    Json(req): Json<figma_protocol::rest::BulkMarkReadRequest>,
) -> Result<Json<figma_protocol::rest::BulkMarkReadResponse>, ApiError> {
    let user_id = claims.user_id()?;
    if req.ids.is_empty() || req.ids.len() > 200 {
        return Err(ApiError::BadRequest(
            "ids must contain between 1 and 200 entries".into(),
        ));
    }
    let res = sqlx::query!(
        r#"
        UPDATE notifications
        SET read_at = now()
        WHERE user_id = $1
          AND id = ANY($2)
          AND read_at IS NULL
        "#,
        user_id,
        &req.ids,
    )
    .execute(&state.pg)
    .await?;
    let updated_count = res.rows_affected() as i64;
    figma_observability::audit::count_event("figma_notifications_bulk_read_total");
    Ok(Json(figma_protocol::rest::BulkMarkReadResponse {
        updated_count,
    }))
}
// === /bulk_mark_read_v1 ===
