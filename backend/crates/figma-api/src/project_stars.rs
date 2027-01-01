//! Per-user project stars (favorites). Mirrors `stars.rs` (which
//! does the same for documents). A workspace member can star any
//! project visible in their All Projects grid; no role gate.
//!
//! Endpoints:
//!   GET    /v1/me/project-stars        → list starred project ids
//!   POST   /v1/projects/{id}/star      → upsert (idempotent)
//!   DELETE /v1/projects/{id}/star      → remove (idempotent)

use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::Json;
use figma_protocol::rest::StarredProjectsResponse;
use figma_storage::PgPool;
use uuid::Uuid;

use crate::error::ApiError;
use crate::middleware::AuthClaims;
use crate::state::AppState;

pub async fn list_stars(
    State(state): State<AppState>,
    claims: AuthClaims,
) -> Result<Json<StarredProjectsResponse>, ApiError> {
    let user_id = claims.user_id()?;
    let rows = sqlx::query!(
        r#"
        SELECT project_id AS "project_id!: Uuid"
        FROM project_stars
        WHERE user_id = $1
        ORDER BY starred_at DESC
        "#,
        user_id,
    )
    .fetch_all(&state.pg)
    .await?;
    let project_ids = rows.into_iter().map(|r| r.project_id).collect();
    Ok(Json(StarredProjectsResponse { project_ids }))
}

pub async fn add_star(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(project_id): Path<Uuid>,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_member_on_project(&state.pg, user_id, project_id).await?;
    sqlx::query!(
        r#"
        INSERT INTO project_stars (user_id, project_id)
        VALUES ($1, $2)
        ON CONFLICT (user_id, project_id) DO NOTHING
        "#,
        user_id,
        project_id,
    )
    .execute(&state.pg)
    .await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn remove_star(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(project_id): Path<Uuid>,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_member_on_project(&state.pg, user_id, project_id).await?;
    sqlx::query!(
        r#"
        DELETE FROM project_stars
        WHERE user_id = $1 AND project_id = $2
        "#,
        user_id,
        project_id,
    )
    .execute(&state.pg)
    .await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Resolve the project → workspace and verify the caller is a
/// member. Returns `NotFound` when the project is missing or
/// soft-deleted, `Forbidden` when the user isn't on the workspace.
async fn require_workspace_member_on_project(
    pool: &PgPool,
    user_id: Uuid,
    project_id: Uuid,
) -> Result<(), ApiError> {
    let project = sqlx::query!(
        r#"
        SELECT workspace_id
        FROM projects
        WHERE id = $1 AND deleted_at IS NULL
        "#,
        project_id,
    )
    .fetch_optional(pool)
    .await?;
    let project = project.ok_or(ApiError::NotFound)?;
    let member = sqlx::query!(
        r#"
        SELECT 1 AS "found!: i32"
        FROM workspace_members m
        JOIN workspaces w ON w.id = m.workspace_id
        WHERE m.workspace_id = $1
          AND m.user_id = $2
          AND w.deleted_at IS NULL
        "#,
        project.workspace_id,
        user_id,
    )
    .fetch_optional(pool)
    .await?;
    if member.is_none() {
        return Err(ApiError::Forbidden);
    }
    Ok(())
}
