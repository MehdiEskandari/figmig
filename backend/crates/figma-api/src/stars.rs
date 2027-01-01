//! Per-user document stars (favorites).
//!
//! Replaces the localStorage-only stars the files page used to keep.
//! Membership of the doc's workspace is enough to star/unstar — we
//! don't gate on document_acl here so a workspace member can star
//! anything they can already see in their files grid.

use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::Json;
use figma_protocol::rest::StarredDocumentsResponse;
use figma_storage::PgPool;
use uuid::Uuid;

use crate::error::ApiError;
use crate::middleware::AuthClaims;
use crate::state::AppState;

pub async fn list_stars(
    State(state): State<AppState>,
    claims: AuthClaims,
) -> Result<Json<StarredDocumentsResponse>, ApiError> {
    let user_id = claims.user_id()?;
    let rows = sqlx::query!(
        r#"
        SELECT document_id AS "document_id!: Uuid"
        FROM document_stars
        WHERE user_id = $1
        ORDER BY starred_at DESC
        "#,
        user_id,
    )
    .fetch_all(&state.pg)
    .await?;
    let document_ids = rows.into_iter().map(|r| r.document_id).collect();
    Ok(Json(StarredDocumentsResponse { document_ids }))
}

pub async fn add_star(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(document_id): Path<Uuid>,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_member_on_doc(&state.pg, user_id, document_id).await?;
    sqlx::query!(
        r#"
        INSERT INTO document_stars (user_id, document_id)
        VALUES ($1, $2)
        ON CONFLICT (user_id, document_id) DO NOTHING
        "#,
        user_id,
        document_id,
    )
    .execute(&state.pg)
    .await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn remove_star(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(document_id): Path<Uuid>,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;
    // Unstar is symmetric with star — same membership check, no
    // 404 if the row is already absent (idempotent DELETE).
    require_workspace_member_on_doc(&state.pg, user_id, document_id).await?;
    sqlx::query!(
        r#"
        DELETE FROM document_stars
        WHERE user_id = $1 AND document_id = $2
        "#,
        user_id,
        document_id,
    )
    .execute(&state.pg)
    .await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Resolve the doc → workspace and verify the caller is a member.
/// Returns `NotFound` when the doc is missing/soft-deleted (don't
/// leak existence) and `Forbidden` when the user isn't on the
/// workspace_members roster.
async fn require_workspace_member_on_doc(
    pool: &PgPool,
    user_id: Uuid,
    document_id: Uuid,
) -> Result<(), ApiError> {
    let doc = sqlx::query!(
        r#"
        SELECT workspace_id
        FROM documents
        WHERE id = $1 AND deleted_at IS NULL
        "#,
        document_id,
    )
    .fetch_optional(pool)
    .await?;
    let doc = doc.ok_or(ApiError::NotFound)?;
    let member = sqlx::query!(
        r#"
        SELECT 1 AS "found!: i32"
        FROM workspace_members m
        JOIN workspaces w ON w.id = m.workspace_id
        WHERE m.workspace_id = $1
          AND m.user_id = $2
          AND w.deleted_at IS NULL
        "#,
        doc.workspace_id,
        user_id,
    )
    .fetch_optional(pool)
    .await?;
    if member.is_none() {
        return Err(ApiError::Forbidden);
    }
    Ok(())
}
