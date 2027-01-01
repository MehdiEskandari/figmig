//! Per-project member roster. Layered on top of the workspace-wide
//! ACL: anyone in `workspace_members` already has access to every
//! project in that workspace; `project_members` lets you grant a
//! specific user access to a single project without adding them to
//! the whole workspace.
//!
//! Endpoints:
//!   GET    /v1/projects/{id}/members
//!   POST   /v1/projects/{id}/members            { user_id|email, role }
//!   PATCH  /v1/projects/{id}/members/{user_id}  { role }
//!   DELETE /v1/projects/{id}/members/{user_id}
//!
//! Invite-by-email semantics for POST: if the email resolves to an
//! existing user, that user is added to project_members directly.
//! If the email doesn't map to a registered user, we return 404
//! `user_not_found` so the caller can fall back to a workspace
//! invite first. We intentionally don't mint a project-level
//! invite token in MVP — keeps the table count down.

use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::Json;
use chrono::{DateTime, Utc};
use figma_domain::tenancy::WorkspaceRole;
use figma_protocol::rest::{
    AddProjectMemberRequest, ProjectMember, ProjectMembersListResponse, UpdateProjectMemberRequest,
};
use figma_storage::PgPool;
use uuid::Uuid;

use crate::audit;
use crate::error::ApiError;
use crate::middleware::AuthClaims;
use crate::permissions::require_workspace_role;
use crate::state::AppState;

const ALLOWED_ROLES: &[&str] = &["viewer", "editor", "admin"];

pub async fn list_members(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(project_id): Path<Uuid>,
) -> Result<Json<ProjectMembersListResponse>, ApiError> {
    let user_id = claims.user_id()?;
    let project = load_project_workspace(&state.pg, project_id).await?;
    // Viewer of the parent workspace can list — same as projects::list.
    require_workspace_role(
        &state.pg,
        user_id,
        project.workspace_id,
        WorkspaceRole::Viewer,
    )
    .await?;
    let rows = sqlx::query!(
        r#"
        SELECT pm.user_id, pm.role, pm.added_at,
               u.email AS "email!: String",
               u.display_name AS "display_name!: String",
               u.avatar_url
        FROM project_members pm
        JOIN users u ON u.id = pm.user_id
        WHERE pm.project_id = $1
        ORDER BY pm.added_at ASC
        "#,
        project_id,
    )
    .fetch_all(&state.pg)
    .await?;
    let members = rows
        .into_iter()
        .map(|r| ProjectMember {
            user_id: r.user_id,
            email: r.email,
            display_name: r.display_name,
            avatar_url: r.avatar_url,
            role: r.role,
            added_at: r.added_at,
        })
        .collect();
    Ok(Json(ProjectMembersListResponse { members }))
}

pub async fn add_member(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(project_id): Path<Uuid>,
    Json(req): Json<AddProjectMemberRequest>,
) -> Result<(StatusCode, Json<ProjectMember>), ApiError> {
    let actor_id = claims.user_id()?;
    let project = load_project_workspace(&state.pg, project_id).await?;
    // Adding members is an Editor+ action on the parent workspace,
    // matching the existing project-rename permission. Admin not
    // required since project ACL changes don't escalate workspace
    // privileges.
    require_workspace_role(
        &state.pg,
        actor_id,
        project.workspace_id,
        WorkspaceRole::Editor,
    )
    .await?;
    let role = req.role.trim().to_ascii_lowercase();
    if !ALLOWED_ROLES.contains(&role.as_str()) {
        return Err(ApiError::BadRequest(format!(
            "role must be one of {ALLOWED_ROLES:?}"
        )));
    }
    // Resolve the target user — by id or by email. Email is the
    // common path from the share modal; user_id supports admin
    // tooling that already has the id.
    let target_user_id = match (req.user_id, req.email.as_deref()) {
        (Some(id), _) => id,
        (None, Some(email)) => {
            let email = email.trim();
            if email.is_empty() || !email.contains('@') {
                return Err(ApiError::BadRequest("email is not valid".to_owned()));
            }
            let row = sqlx::query!(
                r#"SELECT id AS "id!: Uuid" FROM users WHERE email = $1"#,
                email,
            )
            .fetch_optional(&state.pg)
            .await?;
            match row {
                Some(r) => r.id,
                None => {
                    return Err(ApiError::NotFound);
                }
            }
        }
        (None, None) => {
            return Err(ApiError::BadRequest(
                "user_id or email is required".to_owned(),
            ));
        }
    };
    // Upsert so a re-invite with a different role works as a
    // role change. Returns the row including added_at + user
    // profile fields for the response DTO.
    sqlx::query!(
        r#"
        INSERT INTO project_members (project_id, user_id, role)
        VALUES ($1, $2, $3)
        ON CONFLICT (project_id, user_id) DO UPDATE
          SET role = EXCLUDED.role
        "#,
        project_id,
        target_user_id,
        role,
    )
    .execute(&state.pg)
    .await?;
    let row = sqlx::query!(
        r#"
        SELECT pm.user_id, pm.role, pm.added_at,
               u.email AS "email!: String",
               u.display_name AS "display_name!: String",
               u.avatar_url
        FROM project_members pm
        JOIN users u ON u.id = pm.user_id
        WHERE pm.project_id = $1 AND pm.user_id = $2
        "#,
        project_id,
        target_user_id,
    )
    .fetch_one(&state.pg)
    .await?;
    if let Err(e) = audit::record(
        &state.pg,
        state.nats.as_ref(),
        project.workspace_id,
        Some(actor_id),
        "project.member_added",
        "project",
        Some(project_id),
        Some(&format!("user={target_user_id} role={role}")),
    )
    .await
    {
        tracing::warn!(error = ?e, "audit log write failed");
    }
    Ok((
        StatusCode::CREATED,
        Json(ProjectMember {
            user_id: row.user_id,
            email: row.email,
            display_name: row.display_name,
            avatar_url: row.avatar_url,
            role: row.role,
            added_at: row.added_at,
        }),
    ))
}

pub async fn update_member_role(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path((project_id, user_id_path)): Path<(Uuid, Uuid)>,
    Json(req): Json<UpdateProjectMemberRequest>,
) -> Result<StatusCode, ApiError> {
    let actor_id = claims.user_id()?;
    let project = load_project_workspace(&state.pg, project_id).await?;
    require_workspace_role(
        &state.pg,
        actor_id,
        project.workspace_id,
        WorkspaceRole::Editor,
    )
    .await?;
    let role = req.role.trim().to_ascii_lowercase();
    if !ALLOWED_ROLES.contains(&role.as_str()) {
        return Err(ApiError::BadRequest(format!(
            "role must be one of {ALLOWED_ROLES:?}"
        )));
    }
    let affected = sqlx::query!(
        r#"
        UPDATE project_members
        SET role = $3
        WHERE project_id = $1 AND user_id = $2
        "#,
        project_id,
        user_id_path,
        role,
    )
    .execute(&state.pg)
    .await?
    .rows_affected();
    if affected == 0 {
        return Err(ApiError::NotFound);
    }
    if let Err(e) = audit::record(
        &state.pg,
        state.nats.as_ref(),
        project.workspace_id,
        Some(actor_id),
        "project.member_role_changed",
        "project",
        Some(project_id),
        Some(&format!("user={user_id_path} role={role}")),
    )
    .await
    {
        tracing::warn!(error = ?e, "audit log write failed");
    }
    Ok(StatusCode::NO_CONTENT)
}

pub async fn remove_member(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path((project_id, user_id_path)): Path<(Uuid, Uuid)>,
) -> Result<StatusCode, ApiError> {
    let actor_id = claims.user_id()?;
    let project = load_project_workspace(&state.pg, project_id).await?;
    require_workspace_role(
        &state.pg,
        actor_id,
        project.workspace_id,
        WorkspaceRole::Editor,
    )
    .await?;
    sqlx::query!(
        r#"
        DELETE FROM project_members
        WHERE project_id = $1 AND user_id = $2
        "#,
        project_id,
        user_id_path,
    )
    .execute(&state.pg)
    .await?;
    if let Err(e) = audit::record(
        &state.pg,
        state.nats.as_ref(),
        project.workspace_id,
        Some(actor_id),
        "project.member_removed",
        "project",
        Some(project_id),
        Some(&format!("user={user_id_path}")),
    )
    .await
    {
        tracing::warn!(error = ?e, "audit log write failed");
    }
    Ok(StatusCode::NO_CONTENT)
}

struct ProjectWorkspace {
    workspace_id: Uuid,
}

async fn load_project_workspace(
    pool: &PgPool,
    project_id: Uuid,
) -> Result<ProjectWorkspace, ApiError> {
    let row = sqlx::query!(
        r#"
        SELECT workspace_id
        FROM projects
        WHERE id = $1 AND deleted_at IS NULL
        "#,
        project_id,
    )
    .fetch_optional(pool)
    .await?
    .ok_or(ApiError::NotFound)?;
    Ok(ProjectWorkspace {
        workspace_id: row.workspace_id,
    })
}

// Silences unused-import warnings on `DateTime`/`Utc` when the
// project_members table's `added_at` field is the only chrono use.
#[allow(dead_code)]
fn _chrono_alive(_: DateTime<Utc>) {}
