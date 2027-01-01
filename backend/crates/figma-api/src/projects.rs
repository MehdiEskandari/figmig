//! Project CRUD scoped to a workspace.

use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::Json;
use chrono::{DateTime, Utc};
use figma_domain::tenancy::WorkspaceRole;
use figma_protocol::rest::{
    CreateProjectRequest, ProjectResponse, ProjectsListResponse, UpdateProjectRequest,
};
use figma_storage::PgPool;
use serde::Deserialize;
use uuid::Uuid;

use crate::error::ApiError;
use crate::middleware::AuthClaims;
use crate::permissions::require_workspace_role;
use crate::state::AppState;

/// Query string for `GET /v1/workspaces/{id}/projects`.
///
/// `include_archived=false` (default) hides projects with a non-null
/// `archived_at`; the sidebar's collapsed Archived section opts in
/// by sending `?include_archived=true` when expanded.
///
/// `trash=true` switches the list to soft-deleted projects, ordered
/// by the time they entered Trash. Archived state is not used to
/// filter Trash because deleted projects no longer belong in either
/// active sidebar section.
#[derive(Debug, Default, Deserialize)]
pub struct ListProjectsQuery {
    #[serde(default)]
    pub include_archived: bool,
    #[serde(default)]
    pub trash: bool,
}

pub async fn create_project(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(workspace_id): Path<Uuid>,
    Json(req): Json<CreateProjectRequest>,
) -> Result<(StatusCode, Json<ProjectResponse>), ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Editor).await?;
    crate::plan_limits::check_project_create(&state.pg, workspace_id).await?;
    let name = req.name.trim();
    if name.is_empty() {
        return Err(ApiError::BadRequest("name must not be empty".to_owned()));
    }
    let row = repo::create(&state.pg, workspace_id, name).await?;
    Ok((StatusCode::CREATED, Json(into_dto(row))))
}

pub async fn list_projects(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(workspace_id): Path<Uuid>,
    Query(query): Query<ListProjectsQuery>,
) -> Result<Json<ProjectsListResponse>, ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Viewer).await?;
    let projects = if query.trash {
        repo::list_trashed(&state.pg, workspace_id)
            .await?
            .into_iter()
            .map(into_record_dto)
            .collect()
    } else {
        repo::list(&state.pg, workspace_id, query.include_archived)
            .await?
            .into_iter()
            .map(into_dto)
            .collect()
    };
    Ok(Json(ProjectsListResponse { projects }))
}

pub async fn update_project(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(project_id): Path<Uuid>,
    Json(req): Json<UpdateProjectRequest>,
) -> Result<Json<ProjectResponse>, ApiError> {
    let user_id = claims.user_id()?;
    let existing = repo::find(&state.pg, project_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    require_workspace_role(
        &state.pg,
        user_id,
        existing.workspace_id,
        WorkspaceRole::Editor,
    )
    .await?;
    if let Some(name) = req.name.as_deref() {
        let trimmed = name.trim();
        if trimmed.is_empty() {
            return Err(ApiError::BadRequest("name must not be empty".to_owned()));
        }
        repo::rename(&state.pg, project_id, trimmed).await?;
    }
    // Description: double-Option semantics. `Some(Some(s))` writes
    // the (trimmed) text — empty string normalizes to NULL so a
    // "clear" via empty form input has the same effect as an
    // explicit `null`. `Some(None)` clears. `None` (absent) skips.
    if let Some(desc_opt) = req.description.as_ref() {
        let to_write: Option<&str> = match desc_opt {
            Some(s) => {
                let trimmed = s.trim();
                if trimmed.is_empty() {
                    None
                } else {
                    Some(trimmed)
                }
            }
            None => None,
        };
        repo::set_description(&state.pg, project_id, to_write).await?;
    }
    // Apply archive toggle independently of rename so a single PATCH
    // can do both. We only flip + audit when the requested state
    // differs from the current state, so a no-op `archived: true` on
    // an already-archived project doesn't generate noise.
    let mut archive_action: Option<&'static str> = None;
    if let Some(want_archived) = req.archived {
        let currently_archived = existing.archived_at.is_some();
        match (want_archived, currently_archived) {
            (true, false) => {
                repo::set_archived(&state.pg, project_id, true).await?;
                archive_action = Some("project.archived");
            }
            (false, true) => {
                repo::set_archived(&state.pg, project_id, false).await?;
                archive_action = Some("project.unarchived");
            }
            _ => {}
        }
    }
    let row = repo::find(&state.pg, project_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    if let Some(action) = archive_action {
        if let Err(e) = crate::audit::record(
            &state.pg,
            state.nats.as_ref(),
            row.workspace_id,
            Some(user_id),
            action,
            "project",
            Some(row.id),
            Some(&format!("name={}", row.name)),
        )
        .await
        {
            tracing::warn!(error = ?e, "audit log write failed");
        }
    }
    Ok(Json(into_dto(row)))
}

#[derive(Debug, Default, Deserialize)]
pub struct DeleteProjectQuery {
    #[serde(default)]
    pub purge: bool,
}

pub async fn delete_project(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(project_id): Path<Uuid>,
    Query(query): Query<DeleteProjectQuery>,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;
    let existing = repo::find_any(&state.pg, project_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    require_workspace_role(
        &state.pg,
        user_id,
        existing.workspace_id,
        WorkspaceRole::Admin,
    )
    .await?;
    if query.purge {
        if existing.deleted_at.is_none() {
            return Err(ApiError::BadRequest(
                "project must be in trash before it can be purged".to_owned(),
            ));
        }
        repo::purge(&state.pg, project_id).await?;
        if let Err(error) = crate::audit::record(
            &state.pg,
            state.nats.as_ref(),
            existing.workspace_id,
            Some(user_id),
            "project.purged",
            "project",
            Some(project_id),
            Some(&format!("name={}", existing.name)),
        )
        .await
        {
            tracing::warn!(error = ?error, "audit log write failed");
        }
        return Ok(StatusCode::NO_CONTENT);
    }
    if existing.deleted_at.is_some() {
        return Err(ApiError::NotFound);
    }
    repo::soft_delete(&state.pg, project_id).await?;
    if let Err(error) = crate::audit::record(
        &state.pg,
        state.nats.as_ref(),
        existing.workspace_id,
        Some(user_id),
        "project.trashed",
        "project",
        Some(project_id),
        Some(&format!("name={}", existing.name)),
    )
    .await
    {
        tracing::warn!(error = ?error, "audit log write failed");
    }
    Ok(StatusCode::NO_CONTENT)
}

pub async fn restore_project(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(project_id): Path<Uuid>,
) -> Result<Json<ProjectResponse>, ApiError> {
    let user_id = claims.user_id()?;
    let existing = repo::find_any(&state.pg, project_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    require_workspace_role(
        &state.pg,
        user_id,
        existing.workspace_id,
        WorkspaceRole::Admin,
    )
    .await?;
    if existing.deleted_at.is_some() {
        repo::restore(&state.pg, project_id).await?;
        if let Err(error) = crate::audit::record(
            &state.pg,
            state.nats.as_ref(),
            existing.workspace_id,
            Some(user_id),
            "project.restored",
            "project",
            Some(project_id),
            Some(&format!("name={}", existing.name)),
        )
        .await
        {
            tracing::warn!(error = ?error, "audit log write failed");
        }
    }
    let restored = repo::find(&state.pg, project_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    Ok(Json(into_dto(restored)))
}

// ── Repo ───────────────────────────────────────────────────────────────────

pub(crate) struct ProjectRow {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub name: String,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub archived_at: Option<DateTime<Utc>>,
    pub description: Option<String>,
}

#[derive(sqlx::FromRow)]
pub(crate) struct ProjectRecordRow {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub name: String,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub deleted_at: Option<DateTime<Utc>>,
    pub archived_at: Option<DateTime<Utc>>,
    pub description: Option<String>,
}

pub(crate) mod repo {
    use super::*;

    pub async fn create(
        pool: &PgPool,
        workspace_id: Uuid,
        name: &str,
    ) -> Result<ProjectRow, ApiError> {
        let id = Uuid::now_v7();
        let row = sqlx::query_as!(
            ProjectRow,
            r#"
            INSERT INTO projects (id, workspace_id, name)
            VALUES ($1, $2, $3)
            RETURNING id, workspace_id, name, created_at, updated_at, archived_at, description
            "#,
            id,
            workspace_id,
            name
        )
        .fetch_one(pool)
        .await?;
        Ok(row)
    }

    pub async fn find(pool: &PgPool, id: Uuid) -> Result<Option<ProjectRow>, ApiError> {
        Ok(sqlx::query_as!(
            ProjectRow,
            r#"
            SELECT id, workspace_id, name, created_at, updated_at, archived_at, description
            FROM projects
            WHERE id = $1 AND deleted_at IS NULL
            "#,
            id
        )
        .fetch_optional(pool)
        .await?)
    }

    pub async fn find_any(pool: &PgPool, id: Uuid) -> Result<Option<ProjectRecordRow>, ApiError> {
        Ok(sqlx::query_as::<_, ProjectRecordRow>(
            r#"
            SELECT id, workspace_id, name, created_at, updated_at, deleted_at,
                   archived_at, description
            FROM projects
            WHERE id = $1
            "#,
        )
        .bind(id)
        .fetch_optional(pool)
        .await?)
    }

    pub async fn list(
        pool: &PgPool,
        workspace_id: Uuid,
        include_archived: bool,
    ) -> Result<Vec<ProjectRow>, ApiError> {
        // Two distinct queries keeps the SQL legible (no `OR archived
        // IS NULL` gymnastics) and lets the planner pick the right
        // partial index for each path.
        if include_archived {
            Ok(sqlx::query_as!(
                ProjectRow,
                r#"
                SELECT id, workspace_id, name, created_at, updated_at, archived_at, description
                FROM projects
                WHERE workspace_id = $1 AND deleted_at IS NULL
                ORDER BY created_at DESC
                "#,
                workspace_id
            )
            .fetch_all(pool)
            .await?)
        } else {
            Ok(sqlx::query_as!(
                ProjectRow,
                r#"
                SELECT id, workspace_id, name, created_at, updated_at, archived_at, description
                FROM projects
                WHERE workspace_id = $1 AND deleted_at IS NULL AND archived_at IS NULL
                ORDER BY created_at DESC
                "#,
                workspace_id
            )
            .fetch_all(pool)
            .await?)
        }
    }

    pub async fn list_trashed(
        pool: &PgPool,
        workspace_id: Uuid,
    ) -> Result<Vec<ProjectRecordRow>, ApiError> {
        Ok(sqlx::query_as::<_, ProjectRecordRow>(
            r#"
            SELECT id, workspace_id, name, created_at, updated_at, deleted_at,
                   archived_at, description
            FROM projects
            WHERE workspace_id = $1 AND deleted_at IS NOT NULL
            ORDER BY deleted_at DESC, id DESC
            "#,
        )
        .bind(workspace_id)
        .fetch_all(pool)
        .await?)
    }

    pub async fn rename(pool: &PgPool, id: Uuid, name: &str) -> Result<(), ApiError> {
        sqlx::query!(
            r#"
            UPDATE projects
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

    /// Set / clear the description text. `None` writes NULL.
    pub async fn set_description(
        pool: &PgPool,
        id: Uuid,
        description: Option<&str>,
    ) -> Result<(), ApiError> {
        sqlx::query!(
            r#"
            UPDATE projects
            SET description = $2, updated_at = now()
            WHERE id = $1 AND deleted_at IS NULL
            "#,
            id,
            description,
        )
        .execute(pool)
        .await?;
        Ok(())
    }

    /// Stamp or clear `archived_at`. Caller is responsible for
    /// checking the current state to avoid pointless writes (so we
    /// don't bump `updated_at` on a no-op toggle).
    pub async fn set_archived(pool: &PgPool, id: Uuid, archived: bool) -> Result<(), ApiError> {
        if archived {
            sqlx::query!(
                r#"
                UPDATE projects
                SET archived_at = now(), updated_at = now()
                WHERE id = $1 AND deleted_at IS NULL
                "#,
                id
            )
            .execute(pool)
            .await?;
        } else {
            sqlx::query!(
                r#"
                UPDATE projects
                SET archived_at = NULL, updated_at = now()
                WHERE id = $1 AND deleted_at IS NULL
                "#,
                id
            )
            .execute(pool)
            .await?;
        }
        Ok(())
    }

    pub async fn soft_delete(pool: &PgPool, id: Uuid) -> Result<(), ApiError> {
        sqlx::query!(
            r#"
            UPDATE projects
            SET deleted_at = now()
            WHERE id = $1 AND deleted_at IS NULL
            "#,
            id
        )
        .execute(pool)
        .await?;
        Ok(())
    }

    pub async fn restore(pool: &PgPool, id: Uuid) -> Result<(), ApiError> {
        sqlx::query(
            r#"
            UPDATE projects
            SET deleted_at = NULL, updated_at = now()
            WHERE id = $1 AND deleted_at IS NOT NULL
            "#,
        )
        .bind(id)
        .execute(pool)
        .await?;
        Ok(())
    }

    pub async fn purge(pool: &PgPool, id: Uuid) -> Result<(), ApiError> {
        sqlx::query(
            r#"
            DELETE FROM projects
            WHERE id = $1 AND deleted_at IS NOT NULL
            "#,
        )
        .bind(id)
        .execute(pool)
        .await?;
        Ok(())
    }
}

fn into_dto(row: ProjectRow) -> ProjectResponse {
    let archived = row.archived_at.is_some();
    ProjectResponse {
        id: row.id,
        workspace_id: row.workspace_id,
        name: row.name,
        created_at: row.created_at,
        updated_at: row.updated_at,
        deleted_at: None,
        archived,
        archived_at: row.archived_at,
        description: row.description,
    }
}

fn into_record_dto(row: ProjectRecordRow) -> ProjectResponse {
    let archived = row.archived_at.is_some();
    ProjectResponse {
        id: row.id,
        workspace_id: row.workspace_id,
        name: row.name,
        created_at: row.created_at,
        updated_at: row.updated_at,
        deleted_at: row.deleted_at,
        archived,
        archived_at: row.archived_at,
        description: row.description,
    }
}
