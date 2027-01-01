//! Workspace member groups + document-group ACL.
//!
//! Admin-curated bundles of workspace members ("Design Team",
//! "Marketing", "External Contractors") that can be granted access
//! to a document in one shot. Compared to the per-user
//! `document_acl`:
//!   - same workspace tenancy + cascade-on-delete behaviour
//!   - role limited to `viewer | editor` (no owner/commenter)
//!   - membership in the group is decoupled from doc grants, so a
//!     fresh add to the group inherits every doc the group already
//!     has access to with no extra round-trip.
//!
//! Group CRUD is admin-only. Granting a group access to a doc
//! requires editor+ on the doc (same gate as the single-user
//! `share::upsert_share`).
//!
//! Group grants participate in the same effective-role resolver as direct
//! ACL rows. Every grant, revoke, membership transition, and group deletion
//! also emits targeted document-access invalidations so already-open sessions
//! re-mint rather than retaining stale edit rights.

use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::Json;
use chrono::{DateTime, Utc};
use figma_domain::documents::DocRole;
use figma_domain::tenancy::WorkspaceRole;
use figma_protocol::rest::{
    AddGroupMembersRequest, CreateGroupRequest, GrantGroupAccessRequest, GroupDetailResponse,
    GroupEntry, GroupMemberEntry, GroupsListResponse, UpdateGroupRequest,
};
use figma_storage::PgPool;
use uuid::Uuid;

use crate::audit;
use crate::document_access_events::{publish_document_access_events, DocumentAccessChange};
use crate::error::ApiError;
use crate::middleware::AuthClaims;
use crate::permissions::{require_document_role, require_workspace_role};
use crate::state::AppState;

const MAX_GROUP_NAME_LEN: usize = 64;
const MAX_GROUP_DESCRIPTION_LEN: usize = 512;
const MAX_BULK_GROUP_MEMBERS: usize = 200;

// ── Group CRUD ─────────────────────────────────────────────────────────────

/// `POST /v1/workspaces/{id}/groups` — admin-only.
///
/// `name` is trimmed + bounded to 1..=64 chars (matches the table
/// CHECK so a slip past validation still 22000s rather than 500s).
/// Case-insensitive uniqueness per workspace is enforced by the
/// `workspace_groups_workspace_name_idx` unique index; a collision
/// surfaces as `Conflict` so the UI can render "a group named
/// 'Design' already exists" without a separate lookup.
pub async fn create_group(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(workspace_id): Path<Uuid>,
    Json(req): Json<CreateGroupRequest>,
) -> Result<(StatusCode, Json<GroupEntry>), ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Admin).await?;

    let name = req.name.trim();
    if name.is_empty() {
        return Err(ApiError::BadRequest("name must not be empty".into()));
    }
    if name.chars().count() > MAX_GROUP_NAME_LEN {
        return Err(ApiError::BadRequest(format!(
            "name must be at most {MAX_GROUP_NAME_LEN} characters"
        )));
    }
    let description = sanitize_description(req.description.as_deref())?;

    let id = Uuid::now_v7();
    let row = sqlx::query!(
        r#"
        INSERT INTO workspace_groups (id, workspace_id, name, description, created_by)
        VALUES ($1, $2, $3, $4, $5)
        RETURNING id, name, description, created_at
        "#,
        id,
        workspace_id,
        name,
        description,
        user_id,
    )
    .fetch_one(&state.pg)
    .await
    .map_err(unique_violation_to_conflict)?;

    if let Err(e) = audit::record(
        &state.pg,
        state.nats.as_ref(),
        workspace_id,
        Some(user_id),
        "group.created",
        "group",
        Some(row.id),
        Some(&format!("name={}", row.name)),
    )
    .await
    {
        tracing::warn!(error = ?e, "audit log write failed");
    }

    Ok((
        StatusCode::CREATED,
        Json(GroupEntry {
            id: row.id,
            name: row.name,
            description: row.description,
            member_count: 0,
            created_at: row.created_at,
        }),
    ))
}

/// `GET /v1/workspaces/{id}/groups` — admin-only listing with
/// per-group member counts. A single query (LEFT JOIN + GROUP BY)
/// keeps the response a single round-trip — the alternative would
/// have been one COUNT per group, N+1 on the worst day.
pub async fn list_groups(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(workspace_id): Path<Uuid>,
) -> Result<Json<GroupsListResponse>, ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Admin).await?;

    let rows = sqlx::query!(
        r#"
        SELECT
            g.id                                  AS "id!: Uuid",
            g.name                                AS "name!: String",
            g.description                         AS "description: String",
            g.created_at                          AS "created_at!: DateTime<Utc>",
            COUNT(m.user_id)                      AS "member_count!: i64"
        FROM workspace_groups g
        LEFT JOIN workspace_group_members m ON m.group_id = g.id
        WHERE g.workspace_id = $1
        GROUP BY g.id
        ORDER BY g.created_at DESC
        "#,
        workspace_id,
    )
    .fetch_all(&state.pg)
    .await?;

    let groups = rows
        .into_iter()
        .map(|r| GroupEntry {
            id: r.id,
            name: r.name,
            description: r.description,
            member_count: r.member_count,
            created_at: r.created_at,
        })
        .collect();
    Ok(Json(GroupsListResponse { groups }))
}

/// `PATCH /v1/workspaces/{id}/groups/{group_id}` — admin-only.
///
/// Either field optional so a rename can land without re-sending
/// the description and vice-versa. When `description` is provided
/// as an explicit empty string the column is cleared (NULL); the
/// UI uses this to wipe a previously-set tagline.
pub async fn update_group(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path((workspace_id, group_id)): Path<(Uuid, Uuid)>,
    Json(req): Json<UpdateGroupRequest>,
) -> Result<Json<GroupEntry>, ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Admin).await?;
    require_group_in_workspace(&state.pg, workspace_id, group_id).await?;

    if req.name.is_none() && req.description.is_none() {
        return Err(ApiError::BadRequest(
            "at least one of name or description must be provided".into(),
        ));
    }

    let new_name = if let Some(raw) = req.name.as_deref() {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            return Err(ApiError::BadRequest("name must not be empty".into()));
        }
        if trimmed.chars().count() > MAX_GROUP_NAME_LEN {
            return Err(ApiError::BadRequest(format!(
                "name must be at most {MAX_GROUP_NAME_LEN} characters"
            )));
        }
        Some(trimmed.to_owned())
    } else {
        None
    };
    // The DTO splits `Option<Option<String>>` into a single
    // Option<String>; an explicit empty string clears the column.
    let description_provided = req.description.is_some();
    let new_description = if let Some(raw) = req.description.as_deref() {
        sanitize_description(Some(raw))?
    } else {
        None
    };

    // Single UPDATE with COALESCE so we don't double-fire the
    // unique-index check on a description-only edit.
    let row = sqlx::query!(
        r#"
        UPDATE workspace_groups
        SET name = COALESCE($3, name),
            description = CASE
                WHEN $4::bool THEN $5
                ELSE description
            END
        WHERE id = $1 AND workspace_id = $2
        RETURNING id, name, description, created_at
        "#,
        group_id,
        workspace_id,
        new_name.as_deref(),
        description_provided,
        new_description,
    )
    .fetch_one(&state.pg)
    .await
    .map_err(unique_violation_to_conflict)?;

    let member_count = group_member_count(&state.pg, group_id).await?;

    if let Err(e) = audit::record(
        &state.pg,
        state.nats.as_ref(),
        workspace_id,
        Some(user_id),
        "group.updated",
        "group",
        Some(group_id),
        Some(&format!("name={}", row.name)),
    )
    .await
    {
        tracing::warn!(error = ?e, "audit log write failed");
    }

    Ok(Json(GroupEntry {
        id: row.id,
        name: row.name,
        description: row.description,
        member_count,
        created_at: row.created_at,
    }))
}

/// `DELETE /v1/workspaces/{id}/groups/{group_id}` — admin-only.
/// `ON DELETE CASCADE` on `workspace_group_members` and
/// `document_group_acl` tears down memberships + grants for free.
pub async fn delete_group(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path((workspace_id, group_id)): Path<(Uuid, Uuid)>,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Admin).await?;
    require_group_in_workspace(&state.pg, workspace_id, group_id).await?;

    // Capture affected user/document pairs before ON DELETE CASCADE removes
    // the evidence we need for live authorization invalidation.
    let access_changes = sqlx::query_as::<_, (Uuid, Uuid)>(
        r#"
        SELECT ga.document_id, gm.user_id
        FROM document_group_acl ga
        JOIN workspace_group_members gm ON gm.group_id = ga.group_id
        WHERE ga.group_id = $1
        "#,
    )
    .bind(group_id)
    .fetch_all(&state.pg)
    .await?;

    let deleted = sqlx::query!(
        r#"DELETE FROM workspace_groups WHERE id = $1 AND workspace_id = $2"#,
        group_id,
        workspace_id,
    )
    .execute(&state.pg)
    .await?;

    if let Err(e) = audit::record(
        &state.pg,
        state.nats.as_ref(),
        workspace_id,
        Some(user_id),
        "group.deleted",
        "group",
        Some(group_id),
        None,
    )
    .await
    {
        tracing::warn!(error = ?e, "audit log write failed");
    }

    if deleted.rows_affected() > 0 {
        publish_document_access_events(
            &state,
            "access_removed",
            workspace_id,
            user_id,
            access_changes
                .into_iter()
                .map(|(document_id, target_user_id)| {
                    DocumentAccessChange::new(document_id, target_user_id, None)
                }),
        )
        .await;
    }

    Ok(StatusCode::NO_CONTENT)
}

/// `GET /v1/workspaces/{id}/groups/{group_id}` — admin-only.
///
/// Returns the group plus its full member list with display_name +
/// email joined in. Caller uses this to populate the "Manage
/// members" sub-modal in one fetch.
pub async fn get_group(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path((workspace_id, group_id)): Path<(Uuid, Uuid)>,
) -> Result<Json<GroupDetailResponse>, ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Admin).await?;

    let group_row = sqlx::query!(
        r#"
        SELECT id            AS "id!: Uuid",
               name          AS "name!: String",
               description   AS "description: String",
               created_at    AS "created_at!: DateTime<Utc>"
        FROM workspace_groups
        WHERE id = $1 AND workspace_id = $2
        "#,
        group_id,
        workspace_id,
    )
    .fetch_optional(&state.pg)
    .await?
    .ok_or(ApiError::NotFound)?;

    let member_rows = sqlx::query!(
        r#"
        SELECT
            gm.user_id      AS "user_id!: Uuid",
            u.display_name  AS "display_name!: String",
            u.email::text   AS "email!: String",
            gm.added_at     AS "added_at!: DateTime<Utc>"
        FROM workspace_group_members gm
        JOIN users u ON u.id = gm.user_id
        WHERE gm.group_id = $1
        ORDER BY gm.added_at ASC
        "#,
        group_id,
    )
    .fetch_all(&state.pg)
    .await?;

    let members: Vec<GroupMemberEntry> = member_rows
        .into_iter()
        .map(|r| GroupMemberEntry {
            user_id: r.user_id,
            display_name: r.display_name,
            email: r.email,
            added_at: r.added_at,
        })
        .collect();
    let member_count = members.len() as i64;

    Ok(Json(GroupDetailResponse {
        group: GroupEntry {
            id: group_row.id,
            name: group_row.name,
            description: group_row.description,
            member_count,
            created_at: group_row.created_at,
        },
        members,
    }))
}

// ── Group membership ───────────────────────────────────────────────────────

/// `POST /v1/workspaces/{id}/groups/{group_id}/members` — admin-only.
///
/// Body carries the set of user ids to add. Every id must already
/// be a `workspace_members` row of the owning workspace — the
/// handler rejects the whole batch (400) if any id isn't a member,
/// so a typo can't sneak a non-member into the group. The insert
/// is `ON CONFLICT DO NOTHING` so re-adding an existing member is
/// idempotent.
pub async fn add_group_members(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path((workspace_id, group_id)): Path<(Uuid, Uuid)>,
    Json(req): Json<AddGroupMembersRequest>,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Admin).await?;
    require_group_in_workspace(&state.pg, workspace_id, group_id).await?;

    if req.user_ids.is_empty() {
        return Err(ApiError::BadRequest("user_ids must not be empty".into()));
    }
    if req.user_ids.len() > MAX_BULK_GROUP_MEMBERS {
        return Err(ApiError::BadRequest(format!(
            "user_ids exceeds max of {MAX_BULK_GROUP_MEMBERS}"
        )));
    }

    // Dedup before the membership check so the same id repeated 5x
    // doesn't fan into 5 lookups.
    let mut unique = req.user_ids.clone();
    unique.sort_unstable();
    unique.dedup();

    // Verify every id is a workspace member in one round-trip.
    let valid = sqlx::query!(
        r#"
        SELECT user_id AS "user_id!: Uuid"
        FROM workspace_members
        WHERE workspace_id = $1 AND user_id = ANY($2)
        "#,
        workspace_id,
        &unique,
    )
    .fetch_all(&state.pg)
    .await?;
    if valid.len() != unique.len() {
        let valid_set: std::collections::HashSet<Uuid> = valid.iter().map(|r| r.user_id).collect();
        let missing: Vec<Uuid> = unique
            .iter()
            .copied()
            .filter(|id| !valid_set.contains(id))
            .collect();
        return Err(ApiError::BadRequest(format!(
            "user(s) not in workspace: {}",
            missing
                .iter()
                .map(Uuid::to_string)
                .collect::<Vec<_>>()
                .join(",")
        )));
    }

    // Single multi-row INSERT (UNNEST) keeps this one round-trip
    // regardless of batch size.
    let added_user_ids = sqlx::query_scalar::<_, Uuid>(
        r#"
        INSERT INTO workspace_group_members (group_id, user_id)
        SELECT $1, * FROM UNNEST($2::uuid[])
        ON CONFLICT (group_id, user_id) DO NOTHING
        RETURNING user_id
        "#,
    )
    .bind(group_id)
    .bind(&unique)
    .fetch_all(&state.pg)
    .await?;

    let document_ids = sqlx::query_scalar::<_, Uuid>(
        r#"SELECT document_id FROM document_group_acl WHERE group_id = $1"#,
    )
    .bind(group_id)
    .fetch_all(&state.pg)
    .await?;

    for added in &added_user_ids {
        if let Err(e) = audit::record(
            &state.pg,
            state.nats.as_ref(),
            workspace_id,
            Some(user_id),
            "group.member_added",
            "group",
            Some(group_id),
            Some(&format!("user={added}")),
        )
        .await
        {
            tracing::warn!(error = ?e, "audit log write failed");
        }
    }

    let access_changes: Vec<DocumentAccessChange> = added_user_ids
        .iter()
        .copied()
        .flat_map(|target_user_id| {
            document_ids.iter().copied().map(move |document_id| {
                DocumentAccessChange::new(document_id, target_user_id, None)
            })
        })
        .collect();
    publish_document_access_events(
        &state,
        "access_changed",
        workspace_id,
        user_id,
        access_changes,
    )
    .await;

    Ok(StatusCode::NO_CONTENT)
}

/// `DELETE /v1/workspaces/{id}/groups/{group_id}/members/{user_id}` — admin-only.
/// Idempotent: the DELETE 204s whether or not the row existed so
/// the frontend can fire-and-forget a removal click.
pub async fn remove_group_member(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path((workspace_id, group_id, target_user_id)): Path<(Uuid, Uuid, Uuid)>,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Admin).await?;
    require_group_in_workspace(&state.pg, workspace_id, group_id).await?;

    let document_ids = sqlx::query_scalar::<_, Uuid>(
        r#"SELECT document_id FROM document_group_acl WHERE group_id = $1"#,
    )
    .bind(group_id)
    .fetch_all(&state.pg)
    .await?;

    let deleted = sqlx::query_scalar::<_, Uuid>(
        r#"
        DELETE FROM workspace_group_members
        WHERE group_id = $1 AND user_id = $2
        RETURNING user_id
        "#,
    )
    .bind(group_id)
    .bind(target_user_id)
    .fetch_optional(&state.pg)
    .await?;

    if let Err(e) = audit::record(
        &state.pg,
        state.nats.as_ref(),
        workspace_id,
        Some(user_id),
        "group.member_removed",
        "group",
        Some(group_id),
        Some(&format!("user={target_user_id}")),
    )
    .await
    {
        tracing::warn!(error = ?e, "audit log write failed");
    }

    if deleted.is_some() {
        publish_document_access_events(
            &state,
            "access_removed",
            workspace_id,
            user_id,
            document_ids
                .into_iter()
                .map(|document_id| DocumentAccessChange::new(document_id, target_user_id, None)),
        )
        .await;
    }

    Ok(StatusCode::NO_CONTENT)
}

// ── Document-group ACL ─────────────────────────────────────────────────────

/// `POST /v1/documents/{id}/share/groups` — editor+ on the doc.
///
/// Grants a group access to a document with the requested role.
/// Role is restricted to `viewer | editor` (the DB CHECK enforces
/// the same constraint; we pre-validate here so a bad role 400s
/// instead of 22000-ing).
///
/// Same workspace tenancy as the doc: the group must live in the
/// document's workspace so a workspace-A admin can't sneak a
/// workspace-B group onto a doc they share read-access to.
pub async fn grant_group_access(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(document_id): Path<Uuid>,
    Json(req): Json<GrantGroupAccessRequest>,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;
    require_document_role(&state.pg, user_id, document_id, DocRole::Editor).await?;

    let role = match req.role.as_str() {
        "viewer" | "editor" => req.role.clone(),
        other => {
            return Err(ApiError::BadRequest(format!(
                "invalid role: {other} (expected viewer or editor)"
            )));
        }
    };

    // Resolve the doc → workspace and verify the group lives in the
    // same workspace before stamping the grant. Two queries kept
    // separate so we can return a useful NotFound for either side.
    let doc = sqlx::query!(
        r#"
        SELECT workspace_id AS "workspace_id!: Uuid"
        FROM documents
        WHERE id = $1 AND deleted_at IS NULL
        "#,
        document_id,
    )
    .fetch_optional(&state.pg)
    .await?
    .ok_or(ApiError::NotFound)?;
    let group = sqlx::query!(
        r#"
        SELECT workspace_id AS "workspace_id!: Uuid"
        FROM workspace_groups
        WHERE id = $1
        "#,
        req.group_id,
    )
    .fetch_optional(&state.pg)
    .await?
    .ok_or(ApiError::NotFound)?;
    if group.workspace_id != doc.workspace_id {
        return Err(ApiError::BadRequest(
            "group does not belong to the document's workspace".into(),
        ));
    }

    sqlx::query!(
        r#"
        INSERT INTO document_group_acl (document_id, group_id, role)
        VALUES ($1, $2, $3)
        ON CONFLICT (document_id, group_id) DO UPDATE SET role = EXCLUDED.role
        "#,
        document_id,
        req.group_id,
        role,
    )
    .execute(&state.pg)
    .await?;

    let affected_users = sqlx::query_scalar::<_, Uuid>(
        r#"SELECT user_id FROM workspace_group_members WHERE group_id = $1"#,
    )
    .bind(req.group_id)
    .fetch_all(&state.pg)
    .await?;

    if let Err(e) = audit::record(
        &state.pg,
        state.nats.as_ref(),
        doc.workspace_id,
        Some(user_id),
        "group.access_granted",
        "document",
        Some(document_id),
        Some(&format!("group={},role={}", req.group_id, role)),
    )
    .await
    {
        tracing::warn!(error = ?e, "audit log write failed");
    }

    publish_document_access_events(
        &state,
        "access_changed",
        doc.workspace_id,
        user_id,
        affected_users
            .into_iter()
            .map(|target_user_id| DocumentAccessChange::new(document_id, target_user_id, None)),
    )
    .await;

    Ok(StatusCode::NO_CONTENT)
}

/// `DELETE /v1/documents/{id}/share/groups/{group_id}` — editor+
/// on the doc. Idempotent.
pub async fn revoke_group_access(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path((document_id, group_id)): Path<(Uuid, Uuid)>,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;
    require_document_role(&state.pg, user_id, document_id, DocRole::Editor).await?;

    let doc = sqlx::query!(
        r#"
        SELECT workspace_id AS "workspace_id!: Uuid"
        FROM documents
        WHERE id = $1 AND deleted_at IS NULL
        "#,
        document_id,
    )
    .fetch_optional(&state.pg)
    .await?;

    let affected_users = sqlx::query_scalar::<_, Uuid>(
        r#"SELECT user_id FROM workspace_group_members WHERE group_id = $1"#,
    )
    .bind(group_id)
    .fetch_all(&state.pg)
    .await?;

    let deleted = sqlx::query!(
        r#"
        DELETE FROM document_group_acl
        WHERE document_id = $1 AND group_id = $2
        "#,
        document_id,
        group_id,
    )
    .execute(&state.pg)
    .await?;

    if let Some(doc) = doc {
        if let Err(e) = audit::record(
            &state.pg,
            state.nats.as_ref(),
            doc.workspace_id,
            Some(user_id),
            "group.access_revoked",
            "document",
            Some(document_id),
            Some(&format!("group={group_id}")),
        )
        .await
        {
            tracing::warn!(error = ?e, "audit log write failed");
        }
        if deleted.rows_affected() > 0 {
            publish_document_access_events(
                &state,
                "access_removed",
                doc.workspace_id,
                user_id,
                affected_users.into_iter().map(|target_user_id| {
                    DocumentAccessChange::new(document_id, target_user_id, None)
                }),
            )
            .await;
        }
    }

    Ok(StatusCode::NO_CONTENT)
}

// ── Helpers ────────────────────────────────────────────────────────────────

/// Ensure the group exists *and* lives in the requested workspace.
/// Used by every group-scoped handler so a workspace-A admin can't
/// poke at workspace-B's groups by URL-guessing the id.
async fn require_group_in_workspace(
    pool: &PgPool,
    workspace_id: Uuid,
    group_id: Uuid,
) -> Result<(), ApiError> {
    let row = sqlx::query!(
        r#"
        SELECT 1 AS "found!: i32"
        FROM workspace_groups
        WHERE id = $1 AND workspace_id = $2
        "#,
        group_id,
        workspace_id,
    )
    .fetch_optional(pool)
    .await?;
    row.map(|_| ()).ok_or(ApiError::NotFound)
}

async fn group_member_count(pool: &PgPool, group_id: Uuid) -> Result<i64, ApiError> {
    let row = sqlx::query!(
        r#"
        SELECT COUNT(*) AS "count!: i64"
        FROM workspace_group_members
        WHERE group_id = $1
        "#,
        group_id,
    )
    .fetch_one(pool)
    .await?;
    Ok(row.count)
}

/// Trim + length-cap a description string, mapping an explicit
/// empty string to `None` (== clear the column).
fn sanitize_description(raw: Option<&str>) -> Result<Option<String>, ApiError> {
    let Some(raw) = raw else { return Ok(None) };
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    if trimmed.chars().count() > MAX_GROUP_DESCRIPTION_LEN {
        return Err(ApiError::BadRequest(format!(
            "description must be at most {MAX_GROUP_DESCRIPTION_LEN} characters"
        )));
    }
    Ok(Some(trimmed.to_owned()))
}

/// Translate Postgres' unique-violation (23505) into a friendlier
/// 409 so the share modal can render "a group named 'Design'
/// already exists" without parsing prose.
fn unique_violation_to_conflict(err: sqlx::Error) -> ApiError {
    if let Some(db_err) = err.as_database_error() {
        if db_err.code().as_deref() == Some("23505") {
            return ApiError::Conflict(
                "a group with that name already exists in this workspace".into(),
            );
        }
    }
    ApiError::Internal(anyhow::Error::new(err))
}
