//! Seat upgrade requests — mirrors Figma Pro: a workspace member
//! asks an admin for a higher-tier seat. Approve flips the member's
//! role; deny just records the decision. Pending rows expire after
//! 3 days (M16.x: client-side display only — sweep job is a TODO).

use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::Json;
use chrono::{Duration, Utc};
use figma_domain::tenancy::WorkspaceRole;
use figma_protocol::rest::{
    DecideSeatRequest, SeatRequestResponse, SeatRequestsListResponse, SubmitSeatRequest,
};
use serde::Deserialize;
use uuid::Uuid;

use crate::error::ApiError;
use crate::middleware::AuthClaims;
use crate::notifications;
use crate::permissions::require_workspace_role;
use crate::state::AppState;

/// Window of temporary access granted while a request is pending.
const TEMP_ACCESS_DAYS: i64 = 3;

/// Higher-tier roles a member can request. 'owner' transfer is a
/// separate flow with stricter checks; not exposed here.
fn parse_requested_role(s: &str) -> Result<&'static str, ApiError> {
    match s {
        "editor" => Ok("editor"),
        "admin" => Ok("admin"),
        _ => Err(ApiError::BadRequest(format!(
            "requested_role must be 'editor' or 'admin' (got '{s}')"
        ))),
    }
}

fn parse_source(s: Option<&str>) -> Result<&'static str, ApiError> {
    match s.unwrap_or("dashboard") {
        "dashboard" => Ok("dashboard"),
        "create-file" => Ok("create-file"),
        "edit-access" => Ok("edit-access"),
        "share" => Ok("share"),
        other => Err(ApiError::BadRequest(format!(
            "source must be one of dashboard|create-file|edit-access|share (got '{other}')"
        ))),
    }
}

#[derive(Debug)]
struct SeatRequestRow {
    id: Uuid,
    workspace_id: Uuid,
    user_id: Uuid,
    user_email: String,
    user_display_name: String,
    current_role: String,
    requested_role: String,
    source: String,
    note: Option<String>,
    status: String,
    decided_by: Option<Uuid>,
    decided_at: Option<chrono::DateTime<Utc>>,
    expires_at: chrono::DateTime<Utc>,
    created_at: chrono::DateTime<Utc>,
}

impl From<SeatRequestRow> for SeatRequestResponse {
    fn from(r: SeatRequestRow) -> Self {
        Self {
            id: r.id,
            workspace_id: r.workspace_id,
            user_id: r.user_id,
            user_email: r.user_email,
            user_display_name: r.user_display_name,
            current_role: r.current_role,
            requested_role: r.requested_role,
            source: r.source,
            note: r.note,
            status: r.status,
            decided_by: r.decided_by,
            decided_at: r.decided_at,
            expires_at: r.expires_at,
            created_at: r.created_at,
        }
    }
}

/// `POST /v1/workspaces/{id}/seat-requests` — current user submits a
/// request to upgrade their own seat. Requires existing membership
/// (viewer is enough); admins are not blocked but their requests are
/// pointless and silently allowed (so future automation can submit
/// on their behalf).
pub async fn submit(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(workspace_id): Path<Uuid>,
    Json(req): Json<SubmitSeatRequest>,
) -> Result<(StatusCode, Json<SeatRequestResponse>), ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Viewer).await?;
    let requested = parse_requested_role(&req.requested_role)?;
    let source = parse_source(req.source.as_deref())?;
    let note = req
        .note
        .as_deref()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let expires_at = Utc::now() + Duration::days(TEMP_ACCESS_DAYS);
    let id = Uuid::new_v4();

    // Insert with ON CONFLICT — partial unique index prevents
    // duplicate pending rows for the same (workspace, user). On
    // conflict, refresh expires_at and overwrite requested_role/source/note
    // so a second submit acts like an edit of the open request.
    let row = sqlx::query!(
        r#"
        INSERT INTO seat_requests (id, workspace_id, user_id, requested_role, source, note, expires_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        ON CONFLICT (workspace_id, user_id) WHERE (status = 'pending')
        DO UPDATE SET requested_role = EXCLUDED.requested_role,
                      source         = EXCLUDED.source,
                      note           = EXCLUDED.note,
                      expires_at     = EXCLUDED.expires_at
        RETURNING id, workspace_id, user_id, requested_role, source, note,
                  status, decided_by, decided_at, expires_at, created_at
        "#,
        id,
        workspace_id,
        user_id,
        requested,
        source,
        note,
        expires_at,
    )
    .fetch_one(&state.pg)
    .await?;

    // Join in identity + current role for the response.
    let meta = sqlx::query!(
        r#"
        SELECT u.email AS "email!", COALESCE(u.display_name, '') AS "display_name!",
               COALESCE(wm.role, 'viewer') AS "current_role!"
          FROM users u
          LEFT JOIN workspace_members wm
                 ON wm.user_id = u.id AND wm.workspace_id = $2
         WHERE u.id = $1
        "#,
        user_id,
        workspace_id,
    )
    .fetch_one(&state.pg)
    .await?;

    let resp = SeatRequestResponse::from(SeatRequestRow {
        id: row.id,
        workspace_id: row.workspace_id,
        user_id: row.user_id,
        user_email: meta.email,
        user_display_name: meta.display_name,
        current_role: meta.current_role,
        requested_role: row.requested_role,
        source: row.source,
        note: row.note,
        status: row.status,
        decided_by: row.decided_by,
        decided_at: row.decided_at,
        expires_at: row.expires_at,
        created_at: row.created_at,
    });
    Ok((StatusCode::CREATED, Json(resp)))
}

#[derive(Debug, Deserialize, Default)]
pub struct ListQuery {
    /// 'pending' (default) | 'all' | 'approved' | 'denied' | 'expired'.
    #[serde(default)]
    pub status: Option<String>,
}

/// `GET /v1/workspaces/{id}/seat-requests` — admin-only list of
/// requests. Defaults to status='pending' for the dashboard panel.
pub async fn list(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(workspace_id): Path<Uuid>,
    axum::extract::Query(q): axum::extract::Query<ListQuery>,
) -> Result<Json<SeatRequestsListResponse>, ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Admin).await?;
    let filter = q.status.as_deref().unwrap_or("pending");
    let rows = sqlx::query!(
        r#"
        SELECT sr.id, sr.workspace_id, sr.user_id, sr.requested_role,
               sr.source, sr.note, sr.status, sr.decided_by, sr.decided_at,
               sr.expires_at, sr.created_at,
               u.email AS "email!",
               COALESCE(u.display_name, '') AS "display_name!",
               COALESCE(wm.role, 'viewer') AS "current_role!"
          FROM seat_requests sr
          JOIN users u ON u.id = sr.user_id
          LEFT JOIN workspace_members wm
                 ON wm.user_id = sr.user_id AND wm.workspace_id = sr.workspace_id
         WHERE sr.workspace_id = $1
           AND ($2 = 'all' OR sr.status = $2)
         ORDER BY sr.created_at DESC
         LIMIT 200
        "#,
        workspace_id,
        filter,
    )
    .fetch_all(&state.pg)
    .await?;

    let requests = rows
        .into_iter()
        .map(|r| {
            SeatRequestResponse::from(SeatRequestRow {
                id: r.id,
                workspace_id: r.workspace_id,
                user_id: r.user_id,
                user_email: r.email,
                user_display_name: r.display_name,
                current_role: r.current_role,
                requested_role: r.requested_role,
                source: r.source,
                note: r.note,
                status: r.status,
                decided_by: r.decided_by,
                decided_at: r.decided_at,
                expires_at: r.expires_at,
                created_at: r.created_at,
            })
        })
        .collect();
    Ok(Json(SeatRequestsListResponse { requests }))
}

/// `PATCH /v1/workspaces/{id}/seat-requests/{request_id}` — admin
/// decides on a pending request. On approve: flip the corresponding
/// workspace_members.role to the requested role (insert with the
/// requested role if not yet a member). On deny: record the decision
/// only.
pub async fn decide(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path((workspace_id, request_id)): Path<(Uuid, Uuid)>,
    Json(req): Json<DecideSeatRequest>,
) -> Result<Json<SeatRequestResponse>, ApiError> {
    let admin_id = claims.user_id()?;
    require_workspace_role(&state.pg, admin_id, workspace_id, WorkspaceRole::Admin).await?;
    let action = match req.action.as_str() {
        "approve" => "approved",
        "deny" => "denied",
        other => {
            return Err(ApiError::BadRequest(format!(
                "action must be 'approve' or 'deny' (got '{other}')"
            )));
        }
    };

    // Fetch the request first to learn user_id + requested_role, and
    // assert it's still pending.
    let pending = sqlx::query!(
        r#"
        SELECT id, user_id, requested_role, status
          FROM seat_requests
         WHERE id = $1 AND workspace_id = $2
         FOR UPDATE
        "#,
        request_id,
        workspace_id,
    )
    .fetch_optional(&state.pg)
    .await?;
    let pending = match pending {
        Some(p) => p,
        None => return Err(ApiError::NotFound),
    };
    if pending.status != "pending" {
        return Err(ApiError::BadRequest(format!(
            "request is already '{}'; only pending requests can be decided",
            pending.status
        )));
    }

    let previous_role =
        crate::members::repo::find_role(&state.pg, workspace_id, pending.user_id).await?;

    let mut tx = state.pg.begin().await?;

    // Mark decided.
    sqlx::query!(
        r#"
        UPDATE seat_requests
           SET status = $1, decided_by = $2, decided_at = now()
         WHERE id = $3
        "#,
        action,
        admin_id,
        request_id,
    )
    .execute(&mut *tx)
    .await?;

    if action == "approved" {
        // Insert-or-update workspace_members to the requested role.
        // Don't downgrade an existing 'owner' — but our role check
        // already rejects requesting owner.
        sqlx::query!(
            r#"
            INSERT INTO workspace_members (workspace_id, user_id, role)
            VALUES ($1, $2, $3)
            ON CONFLICT (workspace_id, user_id)
            DO UPDATE SET role = EXCLUDED.role
                          WHERE workspace_members.role <> 'owner'
            "#,
            workspace_id,
            pending.user_id,
            pending.requested_role,
        )
        .execute(&mut *tx)
        .await?;
    }

    tx.commit().await?;

    if action == "approved"
        && previous_role != Some(WorkspaceRole::Owner)
        && previous_role.map(WorkspaceRole::as_str) != Some(pending.requested_role.as_str())
    {
        crate::members::publish_member_event(
            &state,
            if previous_role.is_some() {
                "role_changed"
            } else {
                "added"
            },
            workspace_id,
            pending.user_id,
            Some(&pending.requested_role),
            admin_id,
        )
        .await;
    }

    // Fire an in-app notification to the requester so the bell-
    // popover Requests tab lights up. Best-effort: failures here
    // shouldn't roll back the decision.
    let ws_name: String = sqlx::query_scalar!(
        r#"SELECT name FROM workspaces WHERE id = $1 AND deleted_at IS NULL"#,
        workspace_id,
    )
    .fetch_optional(&state.pg)
    .await?
    .unwrap_or_else(|| "your workspace".to_string());
    if let Err(err) = notifications::notify_seat_request_decision(
        &state,
        pending.user_id,
        admin_id,
        workspace_id,
        &ws_name,
        &pending.requested_role,
        action == "approved",
    )
    .await
    {
        tracing::warn!(error = %err, "seat-request decision notification failed");
    }

    // Re-load the request joined to identity for response.
    let row = sqlx::query!(
        r#"
        SELECT sr.id, sr.workspace_id, sr.user_id, sr.requested_role,
               sr.source, sr.note, sr.status, sr.decided_by, sr.decided_at,
               sr.expires_at, sr.created_at,
               u.email AS "email!",
               COALESCE(u.display_name, '') AS "display_name!",
               COALESCE(wm.role, 'viewer') AS "current_role!"
          FROM seat_requests sr
          JOIN users u ON u.id = sr.user_id
          LEFT JOIN workspace_members wm
                 ON wm.user_id = sr.user_id AND wm.workspace_id = sr.workspace_id
         WHERE sr.id = $1
        "#,
        request_id,
    )
    .fetch_one(&state.pg)
    .await?;

    Ok(Json(SeatRequestResponse::from(SeatRequestRow {
        id: row.id,
        workspace_id: row.workspace_id,
        user_id: row.user_id,
        user_email: row.email,
        user_display_name: row.display_name,
        current_role: row.current_role,
        requested_role: row.requested_role,
        source: row.source,
        note: row.note,
        status: row.status,
        decided_by: row.decided_by,
        decided_at: row.decided_at,
        expires_at: row.expires_at,
        created_at: row.created_at,
    })))
}
