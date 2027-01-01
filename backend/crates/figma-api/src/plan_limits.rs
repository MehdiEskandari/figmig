//! M14.10: enforce per-plan caps at the create endpoints.
//!
//! Each helper looks up the workspace's `plan` column, derives a
//! `PlanLimits` from it, runs a COUNT against the relevant table,
//! and returns `PlanLimitExceeded` when the cap is reached.

use figma_domain::plans::PlanLimits;
use figma_storage::PgPool;
use uuid::Uuid;

use crate::error::ApiError;

async fn plan_for_workspace(pool: &PgPool, workspace_id: Uuid) -> Result<PlanLimits, ApiError> {
    let row = sqlx::query!(
        r#"SELECT plan FROM workspaces WHERE id = $1 AND deleted_at IS NULL"#,
        workspace_id,
    )
    .fetch_optional(pool)
    .await?
    .ok_or(ApiError::NotFound)?;
    Ok(PlanLimits::for_plan(&row.plan))
}

pub async fn check_document_create(pool: &PgPool, workspace_id: Uuid) -> Result<(), ApiError> {
    let limits = plan_for_workspace(pool, workspace_id).await?;
    if limits.max_active_documents == i32::MAX {
        return Ok(());
    }
    let row = sqlx::query!(
        r#"
        SELECT COUNT(*) AS "count!: i64"
        FROM documents
        WHERE workspace_id = $1 AND deleted_at IS NULL
        "#,
        workspace_id,
    )
    .fetch_one(pool)
    .await?;
    if row.count as i32 >= limits.max_active_documents {
        return Err(ApiError::PlanLimitExceeded(format!(
            "workspace plan caps active documents at {} (upgrade to lift)",
            limits.max_active_documents,
        )));
    }
    Ok(())
}

pub async fn check_member_add(pool: &PgPool, workspace_id: Uuid) -> Result<(), ApiError> {
    let limits = plan_for_workspace(pool, workspace_id).await?;
    if limits.max_workspace_members == i32::MAX {
        return Ok(());
    }
    let row = sqlx::query!(
        r#"
        SELECT COUNT(*) AS "count!: i64"
        FROM workspace_members
        WHERE workspace_id = $1
        "#,
        workspace_id,
    )
    .fetch_one(pool)
    .await?;
    if row.count as i32 >= limits.max_workspace_members {
        return Err(ApiError::PlanLimitExceeded(format!(
            "workspace plan caps members at {} (upgrade to lift)",
            limits.max_workspace_members,
        )));
    }
    Ok(())
}

pub async fn check_project_create(pool: &PgPool, workspace_id: Uuid) -> Result<(), ApiError> {
    let limits = plan_for_workspace(pool, workspace_id).await?;
    if limits.max_projects == i32::MAX {
        return Ok(());
    }
    let row = sqlx::query!(
        r#"
        SELECT COUNT(*) AS "count!: i64"
        FROM projects
        WHERE workspace_id = $1 AND deleted_at IS NULL
        "#,
        workspace_id,
    )
    .fetch_one(pool)
    .await?;
    if row.count as i32 >= limits.max_projects {
        return Err(ApiError::PlanLimitExceeded(format!(
            "workspace plan caps projects at {} (upgrade to lift)",
            limits.max_projects,
        )));
    }
    Ok(())
}
