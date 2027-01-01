//! Workspace CRUD: handlers + repo functions.

use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;
use chrono::{DateTime, Utc};
use figma_domain::tenancy::WorkspaceRole;
use figma_protocol::rest::{
    CreateWorkspaceRequest, ErrorResponse, ExportedDocument, ExportedMember, ExportedProject,
    ExportedWorkspace, PlanOverrideRequest, RestoredCounts, TransferOwnershipRequest,
    UpdateWorkspaceRequest, WorkspaceCloneRequest, WorkspaceCloneResponse, WorkspaceExportResponse,
    WorkspaceResponse, WorkspaceRestoreRequest, WorkspaceRestoreResponse, WorkspacesListResponse,
};
use figma_storage::PgPool;
use serde::Deserialize;
use uuid::Uuid;

use crate::audit;
use crate::error::ApiError;
use crate::middleware::{check_user_rate_limit, AuthClaims};
use crate::permissions::require_workspace_role;
use crate::state::AppState;

// ── Handlers ───────────────────────────────────────────────────────────────

pub async fn create_workspace(
    State(state): State<AppState>,
    claims: AuthClaims,
    Json(req): Json<CreateWorkspaceRequest>,
) -> Result<(StatusCode, Json<WorkspaceResponse>), ApiError> {
    let name = req.name.trim();
    if name.is_empty() {
        return Err(ApiError::BadRequest("name must not be empty".to_owned()));
    }
    let user_id = claims.user_id()?;
    let row = repo::create_with_owner(&state.pg, name, user_id).await?;

    if let Err(e) = audit::record(
        &state.pg,
        state.nats.as_ref(),
        row.id,
        Some(user_id),
        "workspace.created",
        "workspace",
        Some(row.id),
        None,
    )
    .await
    {
        tracing::warn!(error = ?e, "audit log write failed");
    }

    Ok((
        StatusCode::CREATED,
        Json(to_response(row, Some(WorkspaceRole::Owner))),
    ))
}

#[derive(Debug, Deserialize, Default)]
pub struct ListQuery {
    /// Optional case-insensitive substring filter on workspace name.
    /// Trimmed, length-capped at 64, and stripped of SQL LIKE
    /// wildcards (`%`, `_`) so callers can't smuggle pattern syntax.
    #[serde(default)]
    pub search: Option<String>,
}

/// Trim, cap at 64 chars, strip `%` and `_` so the value is safe to
/// drop into `ILIKE '%' || $N || '%'`. Returns `None` when the
/// sanitized value is empty so the SQL guard short-circuits to "no
/// filter".
fn sanitize_search(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let capped: String = trimmed.chars().take(64).collect();
    let cleaned: String = capped.chars().filter(|c| *c != '%' && *c != '_').collect();
    if cleaned.is_empty() {
        None
    } else {
        Some(cleaned)
    }
}

pub async fn list_workspaces(
    State(state): State<AppState>,
    claims: AuthClaims,
    Query(q): Query<ListQuery>,
) -> Result<Json<WorkspacesListResponse>, ApiError> {
    let user_id = claims.user_id()?;
    let search = q.search.as_deref().and_then(sanitize_search);
    figma_observability::audit::count_event_kind(
        "figma_workspaces_list_total",
        "search",
        if search.is_some() { "yes" } else { "no" }.to_string(),
    );
    let rows = repo::list_for_user(&state.pg, user_id, search.as_deref()).await?;
    let workspaces = rows
        .into_iter()
        .map(|r| {
            let role: WorkspaceRole = r.role.parse().unwrap_or(WorkspaceRole::Viewer);
            to_response(
                WorkspaceRow {
                    id: r.id,
                    name: r.name,
                    plan: r.plan,
                    created_at: r.created_at,
                    updated_at: r.updated_at,
                    logo_url: r.logo_url,
                },
                Some(role),
            )
        })
        .collect();
    Ok(Json(WorkspacesListResponse { workspaces }))
}

pub async fn get_workspace(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(workspace_id): Path<Uuid>,
) -> Result<Json<WorkspaceResponse>, ApiError> {
    let user_id = claims.user_id()?;
    let role =
        require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Viewer).await?;
    let row = repo::find(&state.pg, workspace_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    Ok(Json(to_response(row, Some(role))))
}

pub async fn update_workspace(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(workspace_id): Path<Uuid>,
    Json(req): Json<UpdateWorkspaceRequest>,
) -> Result<Json<WorkspaceResponse>, ApiError> {
    let user_id = claims.user_id()?;
    let role =
        require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Admin).await?;
    // Billing is authoritative. The separate development override endpoint is
    // explicitly gated; the ordinary workspace PATCH must never bypass it.
    if req.plan.is_some() {
        return Err(ApiError::Forbidden);
    }
    let mut changed_fields: Vec<&'static str> = Vec::new();
    if let Some(name) = req.name.as_deref() {
        let trimmed = name.trim();
        if trimmed.is_empty() {
            return Err(ApiError::BadRequest("name must not be empty".to_owned()));
        }
        repo::rename(&state.pg, workspace_id, trimmed).await?;
        changed_fields.push("name");
    }

    if !changed_fields.is_empty() {
        let note = format!("changed={}", changed_fields.join(","));
        if let Err(e) = audit::record(
            &state.pg,
            state.nats.as_ref(),
            workspace_id,
            Some(user_id),
            "workspace.updated",
            "workspace",
            Some(workspace_id),
            Some(&note),
        )
        .await
        {
            tracing::warn!(error = ?e, "audit log write failed");
        }
    }

    let row = repo::find(&state.pg, workspace_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    Ok(Json(to_response(row, Some(role))))
}

/// `PATCH /v1/workspaces/{id}/plan` — dev-only plan-tier override.
///
/// Lets the upgrade-flow UI + admin-overview reactions be tested
/// without going through Stripe. Admin-only AND gated by the
/// `DEV_ALLOW_PLAN_OVERRIDE` env var so production deployments
/// can't accidentally bypass billing — if the env var is not the
/// literal string `"true"`, the handler returns 403.
///
/// On success, persists the new plan tag, writes a
/// `workspace.plan_overridden` audit row, and returns the updated
/// `WorkspaceResponse`. The frontend already refetches workspace
/// data on switch, so the admin overview cache invalidates
/// implicitly.
pub async fn override_plan(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(workspace_id): Path<Uuid>,
    Json(req): Json<PlanOverrideRequest>,
) -> Result<Response, ApiError> {
    // Hard gate first so we never leak whether the workspace
    // exists / the caller is admin when the env flag is off.
    // The `ApiError::Forbidden` variant is a unit struct that
    // always renders the body as `"forbidden"` — to surface the
    // explanatory note the spec asks for, we build the 403
    // response manually here instead of going through ApiError.
    let allow = std::env::var("DEV_ALLOW_PLAN_OVERRIDE")
        .ok()
        .map(|v| v == "true")
        .unwrap_or(false);
    if !allow {
        let body = ErrorResponse::new(
            "forbidden",
            "plan override disabled — set DEV_ALLOW_PLAN_OVERRIDE=true on the server to enable",
        );
        return Ok((StatusCode::FORBIDDEN, Json(body)).into_response());
    }

    let user_id = claims.user_id()?;
    let role =
        require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Admin).await?;

    // Stricter allowlist than `update_workspace`: this is the
    // dev-test fixture surface, so only the canonical 5 tiers the
    // upgrade-flow UI knows about are valid.
    let normalized = req.plan.trim().to_lowercase();
    const ALLOWED_PLANS: &[&str] = &["free", "starter", "professional", "team", "enterprise"];
    if !ALLOWED_PLANS.contains(&normalized.as_str()) {
        return Err(ApiError::BadRequest(format!(
            "unknown plan: {} (expected one of {ALLOWED_PLANS:?})",
            req.plan,
        )));
    }

    repo::set_plan(&state.pg, workspace_id, &normalized).await?;

    if let Err(e) = audit::record(
        &state.pg,
        state.nats.as_ref(),
        workspace_id,
        Some(user_id),
        "workspace.plan_overridden",
        "workspace",
        Some(workspace_id),
        Some(&format!("plan={}", normalized)),
    )
    .await
    {
        tracing::warn!(error = ?e, "audit log write failed");
    }

    let row = repo::find(&state.pg, workspace_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    Ok(Json(to_response(row, Some(role))).into_response())
}

pub async fn delete_workspace(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(workspace_id): Path<Uuid>,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Owner).await?;
    repo::soft_delete(&state.pg, workspace_id).await?;

    if let Err(e) = audit::record(
        &state.pg,
        state.nats.as_ref(),
        workspace_id,
        Some(user_id),
        "workspace.deleted",
        "workspace",
        Some(workspace_id),
        None,
    )
    .await
    {
        tracing::warn!(error = ?e, "audit log write failed");
    }

    Ok(StatusCode::NO_CONTENT)
}

/// `POST /v1/workspaces/{id}/logo` — multipart upload of a workspace
/// (team) logo. Mirrors `POST /v1/me/avatar`: streams the body to S3
/// under `workspace-avatars/{workspace_id}/{ts}.{ext}`, updates
/// `workspaces.logo_url`, audit-logs `workspace.logo_updated`, and
/// returns the resulting `WorkspaceResponse`. Admin-only.
///
/// Cap at 5 MiB. Only image/jpeg, image/png, image/webp are accepted
/// (the workspace logo is rendered as a static raster — no SVG/GIF
/// to keep the surface small and avoid XSS via inline SVG).
pub async fn upload_logo(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(workspace_id): Path<Uuid>,
    mut multipart: axum::extract::Multipart,
) -> Result<Json<WorkspaceResponse>, ApiError> {
    let user_id = claims.user_id()?;
    // Per-user logo throttle — workspace logos rarely change, so the
    // ceilings sit just above what a frustrated admin retrying a
    // failed upload would need.
    check_user_rate_limit(&state.redis, user_id, "upload_logo", 6, 20).await?;
    let role =
        require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Admin).await?;

    let Some(s3) = state.s3.as_ref() else {
        return Err(ApiError::ServiceUnavailable(
            "S3 not configured on this deployment".into(),
        ));
    };

    const MAX_LOGO_BYTES: usize = 5 * 1024 * 1024;
    let mut bytes: Vec<u8> = Vec::new();
    let mut mime: String = String::new();
    let mut original_name: String = String::new();
    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|e| ApiError::BadRequest(format!("multipart parse: {e}")))?
    {
        let field_name = field.name().unwrap_or("").to_string();
        if field_name != "file" {
            continue;
        }
        original_name = field.file_name().unwrap_or("logo.png").to_string();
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
    if bytes.len() > MAX_LOGO_BYTES {
        return Err(ApiError::BadRequest(format!(
            "logo larger than {} KiB",
            MAX_LOGO_BYTES / 1024,
        )));
    }
    // Restrict to a closed allowlist so the bucket never serves
    // unexpected content types.
    let ext = match mime.as_str() {
        "image/png" => "png",
        "image/jpeg" | "image/jpg" => "jpg",
        "image/webp" => "webp",
        other => {
            return Err(ApiError::BadRequest(format!(
                "logo must be image/png, image/jpeg, or image/webp (got {other})",
            )));
        }
    };
    // Cache-buster-safe key — every upload is a fresh object so
    // stale CDN copies can't shadow the new logo, and listing the
    // prefix gives us a per-workspace history if we ever need it.
    let _ = original_name;
    let timestamp = chrono::Utc::now().timestamp();
    let key = format!("workspace-avatars/{workspace_id}/{timestamp}.{ext}");

    s3.put_object()
        .bucket(&state.s3_avatars_bucket)
        .key(&key)
        .body(aws_sdk_s3::primitives::ByteStream::from(bytes))
        .content_type(mime)
        .send()
        .await
        .map_err(|e| ApiError::Internal(anyhow::anyhow!("s3 put_object: {e}")))?;

    let base = state.s3_public_base.trim_end_matches('/');
    let url = format!("{base}/{}/{key}", state.s3_avatars_bucket);
    // The timestamp already lives in the key so callers don't strictly
    // need a `?v=` query, but we keep one for parity with the user-
    // avatar handler — clients that compare URLs character-by-character
    // see a fresh value on every re-upload.
    let url_with_cb = format!("{url}?v={timestamp}");

    repo::set_logo_url(&state.pg, workspace_id, &url_with_cb).await?;

    if let Err(e) = audit::record(
        &state.pg,
        state.nats.as_ref(),
        workspace_id,
        Some(user_id),
        "workspace.logo_updated",
        "workspace",
        Some(workspace_id),
        None,
    )
    .await
    {
        tracing::warn!(error = ?e, "audit log write failed");
    }

    let row = repo::find(&state.pg, workspace_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    Ok(Json(to_response(row, Some(role))))
}

/// `POST /v1/workspaces/{id}/transfer-owner` — owner-only handoff of
/// the workspace's `owner` role to another existing member. The
/// current owner is demoted to `admin` in the same transaction so
/// the workspace ends with exactly one owner row.
///
/// Validation:
/// - Caller must be the current `owner` (not just an admin).
/// - Target must already be a `workspace_member` (any role).
/// - Target must not already be the owner.
/// - Caller cannot transfer to themselves.
///
/// On success, writes a `workspace.owner_transferred` audit row and
/// best-effort notifies the new owner via
/// `notify_workspace_member_added(role="owner")`. Returns the
/// updated `WorkspaceResponse` with the caller's new role (`admin`).
pub async fn transfer_owner(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(workspace_id): Path<Uuid>,
    Json(req): Json<TransferOwnershipRequest>,
) -> Result<Json<WorkspaceResponse>, ApiError> {
    let caller_id = claims.user_id()?;
    let new_owner_id = req.new_owner_user_id;

    if caller_id == new_owner_id {
        return Err(ApiError::BadRequest("cannot transfer to self".to_owned()));
    }

    // Caller must be the current owner — `require_workspace_role`
    // with `Owner` returns either Owner (ok) or Forbidden when the
    // caller is admin/editor/viewer.
    let caller_role =
        require_workspace_role(&state.pg, caller_id, workspace_id, WorkspaceRole::Owner).await?;
    if caller_role != WorkspaceRole::Owner {
        // `require_workspace_role` already enforces ≥ Owner; this
        // branch is defensive in case the role lattice ever gains
        // a tier above Owner.
        return Err(ApiError::Forbidden);
    }

    // Target must be an existing member of this workspace.
    let target_role_row = sqlx::query!(
        r#"
        SELECT role
        FROM workspace_members
        WHERE workspace_id = $1 AND user_id = $2
        "#,
        workspace_id,
        new_owner_id,
    )
    .fetch_optional(&state.pg)
    .await?;
    let Some(target_row) = target_role_row else {
        return Err(ApiError::BadRequest(
            "target user is not a member of this workspace".to_owned(),
        ));
    };
    if target_row.role == "owner" {
        return Err(ApiError::BadRequest("already owner".to_owned()));
    }

    // Role swap in a single transaction so we never end up with
    // zero or two owners.
    let mut tx = state.pg.begin().await?;
    sqlx::query!(
        r#"
        UPDATE workspace_members
        SET role = 'owner'
        WHERE workspace_id = $1 AND user_id = $2
        "#,
        workspace_id,
        new_owner_id,
    )
    .execute(&mut *tx)
    .await?;
    sqlx::query!(
        r#"
        UPDATE workspace_members
        SET role = 'admin'
        WHERE workspace_id = $1 AND user_id = $2
        "#,
        workspace_id,
        caller_id,
    )
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    // Both sides already have live workspace sessions, so publish two
    // independent role transitions. The realtime service fail-closes each
    // target connection and forces a fresh effective-document-role mint.
    crate::members::publish_member_event(
        &state,
        "role_changed",
        workspace_id,
        new_owner_id,
        Some("owner"),
        caller_id,
    )
    .await;
    crate::members::publish_member_event(
        &state,
        "role_changed",
        workspace_id,
        caller_id,
        Some("admin"),
        caller_id,
    )
    .await;

    if let Err(e) = audit::record(
        &state.pg,
        state.nats.as_ref(),
        workspace_id,
        Some(caller_id),
        "workspace.owner_transferred",
        "workspace",
        Some(workspace_id),
        Some(&format!("from={},to={}", caller_id, new_owner_id)),
    )
    .await
    {
        tracing::warn!(error = ?e, "audit log write failed");
    }

    // Best-effort notification — pull the workspace name first so
    // the recipient sees the same surface used by member-add.
    if let Ok(Some(ws)) = sqlx::query!(
        r#"SELECT name FROM workspaces WHERE id = $1 AND deleted_at IS NULL"#,
        workspace_id,
    )
    .fetch_optional(&state.pg)
    .await
    {
        let _ = crate::notifications::notify_workspace_member_added(
            &state,
            new_owner_id,
            caller_id,
            workspace_id,
            &ws.name,
            "owner",
        )
        .await;
    }

    let row = repo::find(&state.pg, workspace_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    // The caller's role is now admin — reflect that in the response.
    Ok(Json(to_response(row, Some(WorkspaceRole::Admin))))
}

// ── Repo ───────────────────────────────────────────────────────────────────

pub(crate) struct WorkspaceRow {
    pub id: Uuid,
    pub name: String,
    pub plan: String,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub logo_url: Option<String>,
}

pub(crate) struct WorkspaceWithRole {
    pub id: Uuid,
    pub name: String,
    pub plan: String,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub role: String,
    pub logo_url: Option<String>,
}

pub(crate) mod repo {
    use super::*;

    pub async fn create_with_owner(
        pool: &PgPool,
        name: &str,
        owner_id: Uuid,
    ) -> Result<WorkspaceRow, ApiError> {
        let id = Uuid::now_v7();
        let mut tx = pool.begin().await?;
        let row = sqlx::query_as!(
            WorkspaceRow,
            r#"
            INSERT INTO workspaces (id, name)
            VALUES ($1, $2)
            RETURNING id, name, plan, created_at, updated_at, logo_url
            "#,
            id,
            name
        )
        .fetch_one(&mut *tx)
        .await?;
        sqlx::query!(
            r#"
            INSERT INTO workspace_members (workspace_id, user_id, role)
            VALUES ($1, $2, 'owner')
            "#,
            id,
            owner_id
        )
        .execute(&mut *tx)
        .await?;
        tx.commit().await?;
        Ok(row)
    }

    pub async fn find(pool: &PgPool, id: Uuid) -> Result<Option<WorkspaceRow>, ApiError> {
        Ok(sqlx::query_as!(
            WorkspaceRow,
            r#"
            SELECT id, name, plan, created_at, updated_at, logo_url
            FROM workspaces
            WHERE id = $1 AND deleted_at IS NULL
            "#,
            id
        )
        .fetch_optional(pool)
        .await?)
    }

    pub async fn list_for_user(
        pool: &PgPool,
        user_id: Uuid,
        search: Option<&str>,
    ) -> Result<Vec<WorkspaceWithRole>, ApiError> {
        Ok(sqlx::query_as!(
            WorkspaceWithRole,
            r#"
            SELECT w.id, w.name, w.plan, w.created_at, w.updated_at, m.role, w.logo_url
            FROM workspaces w
            JOIN workspace_members m ON m.workspace_id = w.id
            WHERE m.user_id = $1
              AND w.deleted_at IS NULL
              AND ($2::text IS NULL OR w.name ILIKE '%' || $2 || '%')
            ORDER BY w.updated_at DESC
            "#,
            user_id,
            search,
        )
        .fetch_all(pool)
        .await?)
    }

    pub async fn rename(pool: &PgPool, id: Uuid, name: &str) -> Result<(), ApiError> {
        sqlx::query!(
            r#"
            UPDATE workspaces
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

    pub async fn set_plan(pool: &PgPool, id: Uuid, plan: &str) -> Result<(), ApiError> {
        sqlx::query!(
            r#"
            UPDATE workspaces
            SET plan = $2, updated_at = now()
            WHERE id = $1 AND deleted_at IS NULL
            "#,
            id,
            plan
        )
        .execute(pool)
        .await?;
        Ok(())
    }

    pub async fn soft_delete(pool: &PgPool, id: Uuid) -> Result<(), ApiError> {
        sqlx::query!(
            r#"
            UPDATE workspaces
            SET deleted_at = now()
            WHERE id = $1 AND deleted_at IS NULL
            "#,
            id
        )
        .execute(pool)
        .await?;
        Ok(())
    }

    pub async fn set_logo_url(pool: &PgPool, id: Uuid, url: &str) -> Result<(), ApiError> {
        sqlx::query!(
            r#"
            UPDATE workspaces
            SET logo_url = $2, updated_at = now()
            WHERE id = $1 AND deleted_at IS NULL
            "#,
            id,
            url
        )
        .execute(pool)
        .await?;
        Ok(())
    }
}

fn to_response(row: WorkspaceRow, role: Option<WorkspaceRole>) -> WorkspaceResponse {
    WorkspaceResponse {
        id: row.id,
        name: row.name,
        plan: row.plan,
        created_at: row.created_at,
        updated_at: row.updated_at,
        your_role: role.map(|r| r.as_str().to_owned()),
        logo_url: row.logo_url,
    }
}

/// `POST /v1/workspaces/{id}/export` — JSON dump of the workspace's
/// settings, members, projects, and document metadata for backup +
/// data-portability. Admin-only.
///
/// The response carries a `schema_version` so future shape changes
/// stay backwards-compatible for offline tools that consume the
/// dump. Includes archived projects (`archived_at IS NOT NULL`) and
/// trashed documents (`deleted_at IS NOT NULL`) so the export is a
/// complete snapshot — restoring a workspace from a partial dump
/// would silently lose state otherwise.
///
/// Per-document `byte_size_estimate` is the SUM of
/// `document_snapshots.byte_len` rows belonging to the doc (LEFT
/// JOIN so docs that never persisted a snapshot surface as `0`).
/// We use a LEFT JOIN + GROUP BY rather than a correlated subquery
/// so a workspace with thousands of docs runs in one round-trip.
///
/// Writes a `workspace.exported` audit row and increments
/// `figma_workspace_export_total`.
pub async fn export_workspace(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(workspace_id): Path<Uuid>,
) -> Result<Json<WorkspaceExportResponse>, ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Admin).await?;

    // 1) Workspace settings.
    let ws_row = sqlx::query!(
        r#"
        SELECT id, name, plan, logo_url, created_at
        FROM workspaces
        WHERE id = $1 AND deleted_at IS NULL
        "#,
        workspace_id,
    )
    .fetch_optional(&state.pg)
    .await?
    .ok_or(ApiError::NotFound)?;

    let workspace = ExportedWorkspace {
        id: ws_row.id,
        name: ws_row.name,
        plan: ws_row.plan,
        logo_url: ws_row.logo_url,
        created_at: ws_row.created_at,
    };

    // 2) Members — join `users` so the dump is self-contained
    //    (email + display_name without a follow-up lookup).
    let member_rows = sqlx::query!(
        r#"
        SELECT m.user_id, u.email::TEXT AS "email!", u.display_name,
               m.role, m.added_at
        FROM workspace_members m
        JOIN users u ON u.id = m.user_id
        WHERE m.workspace_id = $1
        ORDER BY m.added_at ASC
        "#,
        workspace_id,
    )
    .fetch_all(&state.pg)
    .await?;
    let members: Vec<ExportedMember> = member_rows
        .into_iter()
        .map(|r| ExportedMember {
            user_id: r.user_id,
            email: r.email,
            display_name: r.display_name,
            role: r.role,
            added_at: r.added_at,
        })
        .collect();

    // 3) Projects — include archived (`archived_at IS NOT NULL`),
    //    but exclude soft-deleted rows so the dump matches what an
    //    admin can recover via the UI.
    let project_rows = sqlx::query!(
        r#"
        SELECT id, name, archived_at, created_at
        FROM projects
        WHERE workspace_id = $1 AND deleted_at IS NULL
        ORDER BY created_at ASC
        "#,
        workspace_id,
    )
    .fetch_all(&state.pg)
    .await?;
    let projects: Vec<ExportedProject> = project_rows
        .into_iter()
        .map(|r| ExportedProject {
            id: r.id,
            name: r.name,
            archived_at: r.archived_at,
            created_at: r.created_at,
        })
        .collect();

    // 4) Documents — include trashed (`deleted_at IS NOT NULL`).
    //    LEFT JOIN document_snapshots and SUM byte_len so the
    //    export reflects accumulated storage even when the doc has
    //    multiple pages or snapshot generations. COALESCE keeps the
    //    column non-null for docs that never persisted bytes (e.g.
    //    a fresh import that hasn't run a checkpoint yet).
    let doc_rows = sqlx::query!(
        r#"
        SELECT d.id, d.name, d.project_id, d.owner_user_id,
               d.thumbnail_url,
               COALESCE(SUM(s.byte_len)::BIGINT, 0) AS "byte_size_estimate!",
               d.created_at, d.updated_at, d.deleted_at
        FROM documents d
        LEFT JOIN document_snapshots s ON s.document_id = d.id
        WHERE d.workspace_id = $1
        GROUP BY d.id
        ORDER BY d.created_at ASC
        "#,
        workspace_id,
    )
    .fetch_all(&state.pg)
    .await?;
    let documents: Vec<ExportedDocument> = doc_rows
        .into_iter()
        .map(|r| ExportedDocument {
            id: r.id,
            name: r.name,
            project_id: r.project_id,
            owner_user_id: r.owner_user_id,
            thumbnail_url: r.thumbnail_url,
            byte_size_estimate: r.byte_size_estimate,
            created_at: r.created_at,
            updated_at: r.updated_at,
            deleted_at: r.deleted_at,
        })
        .collect();

    if let Err(e) = audit::record(
        &state.pg,
        state.nats.as_ref(),
        workspace_id,
        Some(user_id),
        "workspace.exported",
        "workspace",
        Some(workspace_id),
        None,
    )
    .await
    {
        tracing::warn!(error = ?e, "audit log write failed");
    }
    figma_observability::audit::count_event("figma_workspace_export_total");

    Ok(Json(WorkspaceExportResponse {
        schema_version: 1,
        exported_at: Utc::now(),
        workspace,
        members,
        projects,
        documents,
    }))
}

/// `DELETE /v1/workspaces/{id}/membership` — current user voluntarily
/// leaves a workspace. Distinct from the admin-removes-member flow
/// (`DELETE /v1/workspaces/{id}/members/{user_id}`): there is no
/// admin gate here, only a self-service gate, and an owner cannot
/// leave without first transferring ownership.
///
/// Rejections:
/// - Not a member of the workspace → 404 (do not leak existence to
///   non-members).
/// - Caller is the owner → 400 with an explanatory message asking
///   them to transfer ownership first. This mirrors the
///   `transfer_owner` flow so the workspace never ends up ownerless.
///
/// On success, removes the `workspace_members` row, writes a
/// `workspace.member_left` audit row, and increments
/// `figma_workspace_member_left_total`. Documents the caller owns
/// inside the workspace are NOT touched — they remain in the
/// workspace as "unassigned drafts" from the membership-removal
/// task's POV.
pub async fn leave_workspace(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(workspace_id): Path<Uuid>,
) -> Result<StatusCode, ApiError> {
    let caller_id = claims.user_id()?;

    // Look up the caller's role directly rather than going through
    // `require_workspace_role` — we need to differentiate "not a
    // member" (404) from "is owner" (400), and `require_workspace_role`
    // collapses both into 403/404 depending on the threshold.
    let row = sqlx::query!(
        r#"
        SELECT role
        FROM workspace_members
        WHERE workspace_id = $1 AND user_id = $2
        "#,
        workspace_id,
        caller_id,
    )
    .fetch_optional(&state.pg)
    .await?;
    let Some(membership) = row else {
        return Err(ApiError::NotFound);
    };
    if membership.role == "owner" {
        return Err(ApiError::BadRequest(
            "owners must transfer ownership before leaving".to_owned(),
        ));
    }

    sqlx::query!(
        r#"
        DELETE FROM workspace_members
        WHERE workspace_id = $1 AND user_id = $2
        "#,
        workspace_id,
        caller_id,
    )
    .execute(&state.pg)
    .await?;

    crate::members::publish_member_event(
        &state,
        "removed",
        workspace_id,
        caller_id,
        None,
        caller_id,
    )
    .await;

    if let Err(e) = audit::record(
        &state.pg,
        state.nats.as_ref(),
        workspace_id,
        Some(caller_id),
        "workspace.member_left",
        "member",
        Some(caller_id),
        Some(&format!("workspace={}", workspace_id)),
    )
    .await
    {
        tracing::warn!(error = ?e, "audit log write failed");
    }
    figma_observability::audit::count_event("figma_workspace_member_left_total");

    Ok(StatusCode::NO_CONTENT)
}

/// `POST /v1/workspaces/{id}/clone` — owner-only fast path to spin
/// up a sibling workspace from an existing one. Copies the project
/// list and (optionally) the member roster, but NEVER copies
/// documents. The new workspace always lands on the `free` plan
/// regardless of the source's plan so the operation can't be used
/// to bypass billing.
///
/// Single transaction:
///   1. INSERT a new `workspaces` row (plan='free').
///   2. INSERT a `workspace_members` row for the caller as owner.
///   3. If `include_members`: SELECT every non-owner row from the
///      source and copy each into the new workspace. The source
///      owner is skipped because the caller is already owner on
///      the new side.
///   4. If `include_projects`: SELECT every live (`deleted_at IS
///      NULL`) project from the source and copy each `name` into
///      a fresh row under the new workspace. Documents are NOT
///      cloned — projects land empty.
///
/// Writes a `workspace.cloned` audit row stamped with
/// `source={src_id},members={N},projects={N}` and increments
/// `figma_workspace_cloned_total`.
pub async fn clone_workspace(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(source_workspace_id): Path<Uuid>,
    Json(req): Json<WorkspaceCloneRequest>,
) -> Result<(StatusCode, Json<WorkspaceCloneResponse>), ApiError> {
    let caller_id = claims.user_id()?;
    require_workspace_role(
        &state.pg,
        caller_id,
        source_workspace_id,
        WorkspaceRole::Owner,
    )
    .await?;

    let name = req.name.trim();
    if name.is_empty() {
        return Err(ApiError::BadRequest("name must not be empty".to_owned()));
    }

    let new_id = Uuid::now_v7();
    let mut tx = state.pg.begin().await?;

    // 1) New workspace, plan='free' regardless of source plan.
    let row = sqlx::query_as!(
        WorkspaceRow,
        r#"
        INSERT INTO workspaces (id, name, plan)
        VALUES ($1, $2, 'free')
        RETURNING id, name, plan, created_at, updated_at, logo_url
        "#,
        new_id,
        name,
    )
    .fetch_one(&mut *tx)
    .await?;

    // 2) Caller is the owner of the new workspace.
    sqlx::query!(
        r#"
        INSERT INTO workspace_members (workspace_id, user_id, role)
        VALUES ($1, $2, 'owner')
        "#,
        new_id,
        caller_id,
    )
    .execute(&mut *tx)
    .await?;

    // 3) Optional member copy — skip the source owner (caller is
    //    already owner of the new ws) AND any row whose user_id
    //    matches the caller (defensive: caller might have been a
    //    second admin on a multi-owner workspace, no row should
    //    collide with the INSERT above).
    let mut members_copied: i32 = 0;
    if req.include_members {
        let copied = sqlx::query!(
            r#"
            INSERT INTO workspace_members (workspace_id, user_id, role)
            SELECT $1, m.user_id, m.role
            FROM workspace_members m
            WHERE m.workspace_id = $2
              AND m.role <> 'owner'
              AND m.user_id <> $3
            "#,
            new_id,
            source_workspace_id,
            caller_id,
        )
        .execute(&mut *tx)
        .await?;
        members_copied = copied.rows_affected() as i32;
    }

    // 4) Optional project copy — names only, no docs. Excludes
    //    soft-deleted projects so the new workspace mirrors the
    //    UI-visible project list. IDs are minted in Rust as
    //    UUIDv7 to match the rest of the codebase (projects.rs
    //    uses the same pattern); doing the INSERT row-by-row keeps
    //    the new ids deterministic + traceable in audit logs.
    let mut projects_copied: i32 = 0;
    if req.include_projects {
        let source_projects = sqlx::query!(
            r#"
            SELECT name
            FROM projects
            WHERE workspace_id = $1 AND deleted_at IS NULL
            ORDER BY created_at ASC
            "#,
            source_workspace_id,
        )
        .fetch_all(&mut *tx)
        .await?;
        for src in source_projects {
            let pid = Uuid::now_v7();
            sqlx::query!(
                r#"
                INSERT INTO projects (id, workspace_id, name)
                VALUES ($1, $2, $3)
                "#,
                pid,
                new_id,
                src.name,
            )
            .execute(&mut *tx)
            .await?;
            projects_copied += 1;
        }
    }

    tx.commit().await?;

    if let Err(e) = audit::record(
        &state.pg,
        state.nats.as_ref(),
        new_id,
        Some(caller_id),
        "workspace.cloned",
        "workspace",
        Some(new_id),
        Some(&format!(
            "source={},members={},projects={}",
            source_workspace_id, members_copied, projects_copied,
        )),
    )
    .await
    {
        tracing::warn!(error = ?e, "audit log write failed");
    }
    figma_observability::audit::count_event("figma_workspace_cloned_total");

    let workspace = to_response(row, Some(WorkspaceRole::Owner));
    Ok((
        StatusCode::CREATED,
        Json(WorkspaceCloneResponse {
            workspace,
            members_copied,
            projects_copied,
        }),
    ))
}

/// `POST /v1/workspaces/restore` — reconstruct a workspace from a
/// `figma-cli backup-dump` JSON blob. Any signed-in user can call
/// this; the caller becomes the owner of the new workspace
/// regardless of who owned the source. The new workspace is named
/// `<orig_name> (Restored)` and forced onto the `free` plan so this
/// path can't be used to escalate billing tier via a doctored dump.
///
/// Restored content (everything happens in a single PG transaction):
///   1. New `workspaces` row + caller as `owner` member.
///   2. Every NON-owner backup member that still has a row in
///      `users` (matched by `user_id`). Backup-members whose user
///      account was deleted between dump + restore land in
///      `skipped_users` (returned as email or display_name) instead
///      of failing the whole restore.
///   3. Projects (name only; new UUIDs are minted server-side).
///   4. Documents (name, owner_user_id mapped via the backup→new
///      user_id set, project_id mapped via a `HashMap<orig_id,
///      new_id>`). Documents whose backup-side owner is in
///      `skipped_users` fall back to the caller as owner so the
///      doc stub isn't lost.
///
/// TODO: Document bytes / snapshots are NOT restored. The dump
/// contains only metadata (sizes + counts), not the actual
/// `document_snapshots.body`. Users must manually re-import each
/// doc's `.fig` (POST `/v1/documents/import`) — the restored stubs
/// land with `manifest_url IS NULL`, so the viewer's empty-canvas
/// path takes over until a manifest is attached.
///
/// Structural validation mirrors `figma-cli validate-backup`:
/// schema_version, required top-level sections, per-section row
/// shape, and cross-references (documents → projects + members).
/// Failures surface as `400 Bad Request` with the offending error
/// inline so the caller can fix the dump and retry.
///
/// Audit row: `workspace.restored` with note
/// `source_id=<orig>,docs=<N>`.
pub async fn restore_workspace(
    State(state): State<AppState>,
    claims: AuthClaims,
    Json(req): Json<WorkspaceRestoreRequest>,
) -> Result<(StatusCode, Json<WorkspaceRestoreResponse>), ApiError> {
    let caller_id = claims.user_id()?;
    let backup = &req.backup;

    // ── 1. Structural validation (mirror figma-cli validate-backup) ─────
    // Pinned to schema_version == 1; bump in lockstep with the
    // producer when the dump shape changes. We hard-fail on any
    // structural defect: the alternative (best-effort restore from
    // a broken dump) silently loses data, which is exactly what
    // the validator exists to prevent.
    const SUPPORTED_SCHEMA_VERSION: u64 = 1;

    if !backup.is_object() {
        return Err(ApiError::BadRequest(
            "backup: expected a JSON object".to_owned(),
        ));
    }

    match backup.get("schema_version").and_then(|v| v.as_u64()) {
        Some(v) if v == SUPPORTED_SCHEMA_VERSION => {}
        Some(v) => {
            return Err(ApiError::BadRequest(format!(
                "schema_version mismatch: expected {SUPPORTED_SCHEMA_VERSION}, got {v}"
            )));
        }
        None => {
            return Err(ApiError::BadRequest(
                "missing top-level field: schema_version".to_owned(),
            ));
        }
    }

    for field in ["workspace", "members", "projects", "documents"] {
        if backup.get(field).is_none() {
            return Err(ApiError::BadRequest(format!(
                "missing top-level field: {field}"
            )));
        }
    }

    let ws_obj = backup
        .get("workspace")
        .and_then(|v| v.as_object())
        .ok_or_else(|| ApiError::BadRequest("workspace: expected an object".to_owned()))?;
    let orig_name = ws_obj
        .get("name")
        .and_then(|v| v.as_str())
        .ok_or_else(|| ApiError::BadRequest("workspace: missing field name".to_owned()))?
        .to_string();
    let orig_id = ws_obj
        .get("id")
        .and_then(|v| v.as_str())
        .and_then(|s| Uuid::parse_str(s).ok());

    let member_arr = backup
        .get("members")
        .and_then(|v| v.as_array())
        .ok_or_else(|| ApiError::BadRequest("members: expected an array".to_owned()))?;
    let project_arr = backup
        .get("projects")
        .and_then(|v| v.as_array())
        .ok_or_else(|| ApiError::BadRequest("projects: expected an array".to_owned()))?;
    let document_arr = backup
        .get("documents")
        .and_then(|v| v.as_array())
        .ok_or_else(|| ApiError::BadRequest("documents: expected an array".to_owned()))?;

    // Build the project_id and member_user_id reference sets so
    // documents can be cross-referenced without re-scanning the
    // arrays per-row.
    let mut backup_project_ids: std::collections::HashSet<Uuid> = std::collections::HashSet::new();
    for (i, row) in project_arr.iter().enumerate() {
        let obj = row
            .as_object()
            .ok_or_else(|| ApiError::BadRequest(format!("projects[{i}]: expected an object")))?;
        for field in ["id", "name", "created_at"] {
            if !obj.contains_key(field) {
                return Err(ApiError::BadRequest(format!(
                    "projects[{i}]: missing field {field}"
                )));
            }
        }
        if let Some(id) = obj.get("id").and_then(|v| v.as_str()) {
            if let Ok(uid) = Uuid::parse_str(id) {
                backup_project_ids.insert(uid);
            }
        }
    }

    let mut backup_member_user_ids: std::collections::HashSet<Uuid> =
        std::collections::HashSet::new();
    for (i, row) in member_arr.iter().enumerate() {
        let obj = row
            .as_object()
            .ok_or_else(|| ApiError::BadRequest(format!("members[{i}]: expected an object")))?;
        for field in ["user_id", "email", "role"] {
            if !obj.contains_key(field) {
                return Err(ApiError::BadRequest(format!(
                    "members[{i}]: missing field {field}"
                )));
            }
        }
        if let Some(id) = obj.get("user_id").and_then(|v| v.as_str()) {
            if let Ok(uid) = Uuid::parse_str(id) {
                backup_member_user_ids.insert(uid);
            }
        }
    }

    // Validate document cross-refs up front so the transaction
    // never has to roll back on a structural problem.
    for (i, row) in document_arr.iter().enumerate() {
        let obj = row
            .as_object()
            .ok_or_else(|| ApiError::BadRequest(format!("documents[{i}]: expected an object")))?;
        for field in ["id", "name", "owner_user_id", "created_at"] {
            if !obj.contains_key(field) {
                return Err(ApiError::BadRequest(format!(
                    "documents[{i}]: missing field {field}"
                )));
            }
        }
        if !obj.contains_key("project_id") {
            return Err(ApiError::BadRequest(format!(
                "documents[{i}]: missing field project_id"
            )));
        }
        if let Some(pid_val) = obj.get("project_id") {
            if !pid_val.is_null() {
                let pid_str = pid_val.as_str().ok_or_else(|| {
                    ApiError::BadRequest(format!(
                        "documents[{i}]: project_id has unexpected JSON type"
                    ))
                })?;
                let pid = Uuid::parse_str(pid_str).map_err(|_| {
                    ApiError::BadRequest(format!("documents[{i}]: project_id is not a valid UUID"))
                })?;
                if !backup_project_ids.contains(&pid) {
                    return Err(ApiError::BadRequest(format!(
                        "documents[{i}]: project_id {pid} not present in projects[]"
                    )));
                }
            }
        }
        if let Some(oid_str) = obj.get("owner_user_id").and_then(|v| v.as_str()) {
            let oid = Uuid::parse_str(oid_str).map_err(|_| {
                ApiError::BadRequest(format!("documents[{i}]: owner_user_id is not a valid UUID"))
            })?;
            if !backup_member_user_ids.contains(&oid) {
                return Err(ApiError::BadRequest(format!(
                    "documents[{i}]: owner_user_id {oid} not present in members[]"
                )));
            }
        }
    }

    // ── 2. Single TX: workspace + members + projects + document stubs ──
    let new_workspace_id = Uuid::now_v7();
    let new_name = format!("{orig_name} (Restored)");
    let mut tx = state.pg.begin().await?;

    // 2a) Workspace row (forced plan='free') + caller as owner.
    let row = sqlx::query_as!(
        WorkspaceRow,
        r#"
        INSERT INTO workspaces (id, name, plan)
        VALUES ($1, $2, 'free')
        RETURNING id, name, plan, created_at, updated_at, logo_url
        "#,
        new_workspace_id,
        new_name,
    )
    .fetch_one(&mut *tx)
    .await?;
    sqlx::query!(
        r#"
        INSERT INTO workspace_members (workspace_id, user_id, role)
        VALUES ($1, $2, 'owner')
        "#,
        new_workspace_id,
        caller_id,
    )
    .execute(&mut *tx)
    .await?;

    // 2b) Members. Skip any backup-side user_id that no longer
    //     exists in `users` (deleted account between dump + restore)
    //     — we record the email / display_name so the caller can
    //     re-invite them by hand. Also skip the source owner and
    //     any row whose user_id collides with the caller (already
    //     inserted as owner above).
    let mut members_count: i32 = 0;
    let mut skipped_users: Vec<String> = Vec::new();
    let mut restored_user_ids: std::collections::HashSet<Uuid> =
        std::collections::HashSet::from([caller_id]);

    for row in member_arr {
        let obj = row.as_object().expect("validated above");
        let Some(uid_str) = obj.get("user_id").and_then(|v| v.as_str()) else {
            continue;
        };
        let Ok(uid) = Uuid::parse_str(uid_str) else {
            continue;
        };
        let backup_role = obj.get("role").and_then(|v| v.as_str()).unwrap_or("viewer");
        let email = obj.get("email").and_then(|v| v.as_str()).unwrap_or("");
        let display_name = obj
            .get("display_name")
            .and_then(|v| v.as_str())
            .unwrap_or("");

        // The source owner is collapsed onto the caller — only
        // non-owner rows are eligible for copy. Likewise we never
        // double-insert the caller themselves.
        if backup_role == "owner" || uid == caller_id {
            continue;
        }

        // Confirm the user still exists. Doing this inside the TX
        // keeps the foreign-key check + INSERT atomic.
        let exists = sqlx::query!(r#"SELECT 1 AS "one!" FROM users WHERE id = $1"#, uid,)
            .fetch_optional(&mut *tx)
            .await?
            .is_some();
        if !exists {
            let label = if !email.is_empty() {
                email.to_string()
            } else if !display_name.is_empty() {
                display_name.to_string()
            } else {
                uid.to_string()
            };
            tracing::warn!(
                user_id = %uid,
                "restore: backup member user no longer exists, skipping",
            );
            skipped_users.push(label);
            continue;
        }

        // Demote anything funkier than the canonical roles back to
        // viewer so a corrupted dump can't smuggle an invalid value
        // past the CHECK constraint.
        let role = match backup_role {
            "admin" | "editor" | "viewer" => backup_role,
            _ => "viewer",
        };

        sqlx::query!(
            r#"
            INSERT INTO workspace_members (workspace_id, user_id, role)
            VALUES ($1, $2, $3)
            ON CONFLICT (workspace_id, user_id) DO NOTHING
            "#,
            new_workspace_id,
            uid,
            role,
        )
        .execute(&mut *tx)
        .await?;
        restored_user_ids.insert(uid);
        members_count += 1;
    }

    // 2c) Projects — map backup project_id → new project_id so
    //     document inserts can rewrite the column.
    let mut project_id_map: std::collections::HashMap<Uuid, Uuid> =
        std::collections::HashMap::new();
    let mut projects_count: i32 = 0;
    for row in project_arr {
        let obj = row.as_object().expect("validated above");
        let Some(orig_pid_str) = obj.get("id").and_then(|v| v.as_str()) else {
            continue;
        };
        let Ok(orig_pid) = Uuid::parse_str(orig_pid_str) else {
            continue;
        };
        let name = obj.get("name").and_then(|v| v.as_str()).unwrap_or("");
        let new_pid = Uuid::now_v7();
        sqlx::query!(
            r#"
            INSERT INTO projects (id, workspace_id, name)
            VALUES ($1, $2, $3)
            "#,
            new_pid,
            new_workspace_id,
            name,
        )
        .execute(&mut *tx)
        .await?;
        project_id_map.insert(orig_pid, new_pid);
        projects_count += 1;
    }

    // 2d) Documents — name + owner + project_id only. NO manifest_url,
    //     NO snapshots. The user must re-import each doc's bytes by
    //     hand (see TODO at the top of this handler).
    let mut documents_count: i32 = 0;
    for row in document_arr {
        let obj = row.as_object().expect("validated above");
        let name = obj.get("name").and_then(|v| v.as_str()).unwrap_or("");

        // Map owner: if the backup owner was skipped (deleted user),
        // fall back to the caller so the doc stub still lands.
        let owner_id = obj
            .get("owner_user_id")
            .and_then(|v| v.as_str())
            .and_then(|s| Uuid::parse_str(s).ok())
            .filter(|uid| restored_user_ids.contains(uid))
            .unwrap_or(caller_id);

        // Map project_id via the HashMap built above. A null or
        // missing source project_id lands the doc as a draft.
        let project_id = obj
            .get("project_id")
            .and_then(|v| v.as_str())
            .and_then(|s| Uuid::parse_str(s).ok())
            .and_then(|pid| project_id_map.get(&pid).copied());

        // Preserve the doc kind when the dump carries it; default
        // back to "design" otherwise (matches the table default).
        let kind = obj.get("kind").and_then(|v| v.as_str()).unwrap_or("design");

        let new_doc_id = Uuid::now_v7();
        sqlx::query!(
            r#"
            INSERT INTO documents (
                id, workspace_id, project_id, name, owner_user_id,
                storage_bucket, kind
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7)
            "#,
            new_doc_id,
            new_workspace_id,
            project_id,
            name,
            owner_id,
            "figma-docs",
            kind,
        )
        .execute(&mut *tx)
        .await?;
        documents_count += 1;
    }

    tx.commit().await?;

    // ── 3. Audit + metrics ─────────────────────────────────────────────
    let source_label = orig_id
        .map(|id| id.to_string())
        .unwrap_or_else(|| "unknown".to_string());
    if let Err(e) = audit::record(
        &state.pg,
        state.nats.as_ref(),
        new_workspace_id,
        Some(caller_id),
        "workspace.restored",
        "workspace",
        Some(new_workspace_id),
        Some(&format!(
            "source_id={},docs={}",
            source_label, documents_count
        )),
    )
    .await
    {
        tracing::warn!(error = ?e, "audit log write failed");
    }
    figma_observability::audit::count_event("figma_workspace_restored_total");

    let workspace = to_response(row, Some(WorkspaceRole::Owner));
    Ok((
        StatusCode::CREATED,
        Json(WorkspaceRestoreResponse {
            workspace,
            restored_counts: RestoredCounts {
                members: members_count,
                projects: projects_count,
                documents: documents_count,
            },
            skipped_users,
        }),
    ))
}
