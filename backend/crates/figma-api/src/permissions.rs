//! Role resolution + authorization checks.
//!
//! Every check returns:
//! - `Ok(role)` on success (gives caller the actual role for downstream use)
//! - `Err(ApiError::NotFound)` when the user has no access at all (don't leak
//!   resource existence to non-members)
//! - `Err(ApiError::Forbidden)` when the user has some access but not enough
//!   for the requested action.

use anyhow::anyhow;
use figma_domain::documents::{effective_doc_role, DocRole};
use figma_domain::tenancy::WorkspaceRole;
use figma_storage::PgPool;
use uuid::Uuid;

use crate::error::ApiError;

/// Look up the user's workspace role without enforcing a minimum.
/// Returns `Ok(None)` when the user has no membership on a live
/// workspace. Used by M13.19 `shared_with_me` so a non-member can
/// still list ACL-shared docs in the workspace.
pub async fn find_workspace_role(
    pool: &PgPool,
    user_id: Uuid,
    workspace_id: Uuid,
) -> Result<Option<WorkspaceRole>, ApiError> {
    let row = sqlx::query!(
        r#"
        SELECT m.role
        FROM workspace_members m
        JOIN workspaces w ON w.id = m.workspace_id
        WHERE m.workspace_id = $1
          AND m.user_id = $2
          AND w.deleted_at IS NULL
        "#,
        workspace_id,
        user_id
    )
    .fetch_optional(pool)
    .await?;
    let Some(row) = row else { return Ok(None) };
    let role: WorkspaceRole = row
        .role
        .parse()
        .map_err(|e| ApiError::Internal(anyhow!("workspace_members.role invalid: {e}")))?;
    Ok(Some(role))
}

pub async fn require_workspace_role(
    pool: &PgPool,
    user_id: Uuid,
    workspace_id: Uuid,
    min_role: WorkspaceRole,
) -> Result<WorkspaceRole, ApiError> {
    let row = sqlx::query!(
        r#"
        SELECT m.role
        FROM workspace_members m
        JOIN workspaces w ON w.id = m.workspace_id
        WHERE m.workspace_id = $1
          AND m.user_id = $2
          AND w.deleted_at IS NULL
        "#,
        workspace_id,
        user_id
    )
    .fetch_optional(pool)
    .await?;

    let row = row.ok_or(ApiError::NotFound)?;
    let role: WorkspaceRole = row
        .role
        .parse()
        .map_err(|e| ApiError::Internal(anyhow!("workspace_members.role invalid: {e}")))?;
    if role < min_role {
        return Err(ApiError::Forbidden);
    }
    Ok(role)
}

pub async fn require_document_role(
    pool: &PgPool,
    user_id: Uuid,
    document_id: Uuid,
    min_role: DocRole,
) -> Result<DocRole, ApiError> {
    let row = sqlx::query!(
        r#"
        SELECT
            (d.owner_user_id = $2)                                AS "is_owner!",
            (SELECT role FROM workspace_members
              WHERE workspace_id = d.workspace_id AND user_id = $2) AS workspace_role,
            (SELECT role FROM document_acl
              WHERE document_id = d.id
                AND principal_type = 'user'
                AND principal_id = $2)                            AS acl_role,
            (SELECT g.role
               FROM workspace_group_members gm
               JOIN document_group_acl g ON g.group_id = gm.group_id
              WHERE gm.user_id = $2 AND g.document_id = d.id
              ORDER BY (CASE g.role WHEN 'editor' THEN 1 ELSE 2 END) ASC
              LIMIT 1)                                            AS group_role
        FROM documents d
        JOIN workspaces w ON w.id = d.workspace_id
        WHERE d.id = $1
          AND d.deleted_at IS NULL
          AND w.deleted_at IS NULL
        "#,
        document_id,
        user_id
    )
    .fetch_optional(pool)
    .await?;

    let row = row.ok_or(ApiError::NotFound)?;
    let workspace_role: Option<WorkspaceRole> = row.workspace_role.and_then(|s| s.parse().ok());
    let acl_role: Option<DocRole> = row.acl_role.and_then(|s| s.parse().ok());
    let group_role: Option<DocRole> = row.group_role.and_then(|s| s.parse().ok());

    // Resolve the user-specific path first (owner > per-user ACL > workspace role).
    let user_effective = effective_doc_role(workspace_role, acl_role, row.is_owner);

    // Group ACL grants are additive: a user who only sits in a group with an
    // `editor`/`viewer` grant on this doc inherits that role. When the user
    // also has a direct path, we take MAX(user_path, group_role) so a group
    // grant can never *downgrade* the user's effective role
    // (owner > admin/owner-mapped > editor > viewer).
    let effective = match (user_effective, group_role) {
        (Some(u), Some(g)) => Some(u.max(g)),
        (Some(u), None) => Some(u),
        (None, Some(g)) => Some(g),
        (None, None) => None,
    }
    .ok_or(ApiError::NotFound)?;

    if effective < min_role {
        return Err(ApiError::Forbidden);
    }
    Ok(effective)
}

pub fn parse_workspace_role(s: &str) -> Result<WorkspaceRole, ApiError> {
    s.parse()
        .map_err(|_| ApiError::BadRequest(format!("invalid workspace role: {s}")))
}

pub fn parse_doc_role(s: &str) -> Result<DocRole, ApiError> {
    s.parse()
        .map_err(|_| ApiError::BadRequest(format!("invalid document role: {s}")))
}
