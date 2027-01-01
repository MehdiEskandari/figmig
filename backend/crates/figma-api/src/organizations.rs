//! Organizations — tenant above workspaces.
//!
//! Endpoints:
//!   GET    /v1/organizations                       list-mine
//!   POST   /v1/organizations                       create
//!   GET    /v1/organizations/:id
//!   PATCH  /v1/organizations/:id                   admin+
//!   DELETE /v1/organizations/:id                   owner-only, soft
//!   GET    /v1/organizations/:id/members
//!   POST   /v1/organizations/:id/members           email-first
//!   PATCH  /v1/organizations/:id/members/:user_id  role change
//!   DELETE /v1/organizations/:id/members/:user_id  remove
//!   POST   /v1/organizations/:id/workspaces        attach
//!   DELETE /v1/organizations/:id/workspaces/:ws_id detach

use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::Json;
use chrono::{DateTime, Utc};
use figma_protocol::rest::{
    AddOrgMemberRequest, AttachWorkspaceRequest, CreateOrganizationRequest, OrgMemberResponse,
    OrgMembersListResponse, OrganizationResponse, OrganizationsListResponse,
    UpdateOrgMemberRequest, UpdateOrganizationRequest,
};
use figma_storage::PgPool;
use uuid::Uuid;

use crate::error::ApiError;
use crate::middleware::AuthClaims;
use crate::state::AppState;

const MAX_NAME_LEN: usize = 80;
const MAX_SLUG_LEN: usize = 60;
const ROLE_ORDER: &[&str] = &["member", "admin", "owner"];

fn role_rank(role: &str) -> i32 {
    ROLE_ORDER
        .iter()
        .position(|r| *r == role)
        .map(|i| i as i32)
        .unwrap_or(-1)
}

fn parse_role(s: &str) -> Result<&'static str, ApiError> {
    match s {
        "owner" => Ok("owner"),
        "admin" => Ok("admin"),
        "member" => Ok("member"),
        other => Err(ApiError::BadRequest(format!("invalid role: {other}"))),
    }
}

fn validate_slug(slug: &str) -> Result<(), ApiError> {
    if slug.is_empty() {
        return Err(ApiError::BadRequest("slug must not be empty".into()));
    }
    if slug.chars().count() > MAX_SLUG_LEN {
        return Err(ApiError::BadRequest(format!(
            "slug longer than {MAX_SLUG_LEN} characters"
        )));
    }
    if !slug
        .chars()
        .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-' || c == '_')
    {
        return Err(ApiError::BadRequest(
            "slug must be lowercase alphanumeric + - + _".into(),
        ));
    }
    Ok(())
}

// ── handlers ──────────────────────────────────────────────────────

pub async fn list_organizations(
    State(state): State<AppState>,
    claims: AuthClaims,
) -> Result<Json<OrganizationsListResponse>, ApiError> {
    let user_id = claims.user_id()?;
    let rows = repo::list_for_user(&state.pg, user_id).await?;
    Ok(Json(OrganizationsListResponse {
        organizations: rows.into_iter().map(Into::into).collect(),
    }))
}

pub async fn create_organization(
    State(state): State<AppState>,
    claims: AuthClaims,
    Json(req): Json<CreateOrganizationRequest>,
) -> Result<(StatusCode, Json<OrganizationResponse>), ApiError> {
    let user_id = claims.user_id()?;
    let name = req.name.trim();
    if name.is_empty() {
        return Err(ApiError::BadRequest("name must not be empty".into()));
    }
    if name.chars().count() > MAX_NAME_LEN {
        return Err(ApiError::BadRequest(format!(
            "name longer than {MAX_NAME_LEN} characters"
        )));
    }
    let slug = req.slug.trim().to_lowercase();
    validate_slug(&slug)?;
    let id = Uuid::now_v7();
    let row = repo::insert(&state.pg, id, name, &slug, user_id).await?;
    Ok((StatusCode::CREATED, Json(row.into())))
}

pub async fn get_organization(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(id): Path<Uuid>,
) -> Result<Json<OrganizationResponse>, ApiError> {
    let user_id = claims.user_id()?;
    require_org_role(&state.pg, user_id, id, "member").await?;
    let row = repo::find_with_role(&state.pg, id, user_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    Ok(Json(row.into()))
}

pub async fn update_organization(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(id): Path<Uuid>,
    Json(req): Json<UpdateOrganizationRequest>,
) -> Result<Json<OrganizationResponse>, ApiError> {
    let user_id = claims.user_id()?;
    require_org_role(&state.pg, user_id, id, "admin").await?;
    if let Some(name) = req.name.as_deref() {
        let trimmed = name.trim();
        if trimmed.is_empty() {
            return Err(ApiError::BadRequest("name must not be empty".into()));
        }
        repo::set_name(&state.pg, id, trimmed).await?;
    }
    if let Some(slug) = req.slug.as_deref() {
        let lower = slug.trim().to_lowercase();
        validate_slug(&lower)?;
        repo::set_slug(&state.pg, id, &lower).await?;
    }
    let row = repo::find_with_role(&state.pg, id, user_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    Ok(Json(row.into()))
}

pub async fn delete_organization(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(id): Path<Uuid>,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;
    require_org_role(&state.pg, user_id, id, "owner").await?;
    repo::soft_delete(&state.pg, id).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn list_members(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(id): Path<Uuid>,
) -> Result<Json<OrgMembersListResponse>, ApiError> {
    let user_id = claims.user_id()?;
    require_org_role(&state.pg, user_id, id, "member").await?;
    let rows = repo::list_members(&state.pg, id).await?;
    Ok(Json(OrgMembersListResponse {
        members: rows.into_iter().map(Into::into).collect(),
    }))
}

pub async fn add_member(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(id): Path<Uuid>,
    Json(req): Json<AddOrgMemberRequest>,
) -> Result<(StatusCode, Json<OrgMemberResponse>), ApiError> {
    let user_id = claims.user_id()?;
    let actor_role = require_org_role(&state.pg, user_id, id, "admin").await?;
    let new_role = parse_role(&req.role)?;
    // Only owners can add other owners.
    if new_role == "owner" && actor_role != "owner" {
        return Err(ApiError::Forbidden);
    }
    let email = req.email.trim();
    if email.is_empty() {
        return Err(ApiError::BadRequest("email is required".into()));
    }
    let user = crate::users::find_by_email(&state.pg, email)
        .await?
        .ok_or(ApiError::NotFound)?;
    repo::upsert_member(&state.pg, id, user.id, new_role).await?;
    let row = repo::find_member(&state.pg, id, user.id)
        .await?
        .ok_or(ApiError::Internal(anyhow::anyhow!("member row vanished")))?;
    Ok((StatusCode::CREATED, Json(row.into())))
}

pub async fn update_member(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path((id, target_user_id)): Path<(Uuid, Uuid)>,
    Json(req): Json<UpdateOrgMemberRequest>,
) -> Result<Json<OrgMemberResponse>, ApiError> {
    let user_id = claims.user_id()?;
    let actor_role = require_org_role(&state.pg, user_id, id, "admin").await?;
    let new_role = parse_role(&req.role)?;
    let existing = repo::find_member_role(&state.pg, id, target_user_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    // Only owners can demote/promote owners or grant new owner.
    if (existing == "owner" || new_role == "owner") && actor_role != "owner" {
        return Err(ApiError::Forbidden);
    }
    repo::upsert_member(&state.pg, id, target_user_id, new_role).await?;
    let row = repo::find_member(&state.pg, id, target_user_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    Ok(Json(row.into()))
}

pub async fn remove_member(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path((id, target_user_id)): Path<(Uuid, Uuid)>,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;
    let actor_role = require_org_role(&state.pg, user_id, id, "admin").await?;
    let existing = repo::find_member_role(&state.pg, id, target_user_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    if existing == "owner" && actor_role != "owner" {
        return Err(ApiError::Forbidden);
    }
    repo::delete_member(&state.pg, id, target_user_id).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn attach_workspace(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(id): Path<Uuid>,
    Json(req): Json<AttachWorkspaceRequest>,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;
    require_org_role(&state.pg, user_id, id, "admin").await?;
    // Caller must also be owner+ on the target workspace to move it.
    use figma_domain::tenancy::WorkspaceRole;
    crate::permissions::require_workspace_role(
        &state.pg,
        user_id,
        req.workspace_id,
        WorkspaceRole::Owner,
    )
    .await?;
    sqlx::query!(
        r#"UPDATE workspaces SET organization_id = $1, updated_at = now() WHERE id = $2 AND deleted_at IS NULL"#,
        id, req.workspace_id,
    )
    .execute(&state.pg)
    .await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn detach_workspace(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path((id, ws_id)): Path<(Uuid, Uuid)>,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;
    require_org_role(&state.pg, user_id, id, "admin").await?;
    sqlx::query!(
        r#"UPDATE workspaces SET organization_id = NULL, updated_at = now()
           WHERE id = $1 AND organization_id = $2 AND deleted_at IS NULL"#,
        ws_id,
        id,
    )
    .execute(&state.pg)
    .await?;
    Ok(StatusCode::NO_CONTENT)
}

// ── permissions ───────────────────────────────────────────────────

async fn require_org_role(
    pool: &PgPool,
    user_id: Uuid,
    org_id: Uuid,
    min_role: &str,
) -> Result<String, ApiError> {
    let row = sqlx::query!(
        r#"
        SELECT m.role
        FROM organization_members m
        JOIN organizations o ON o.id = m.organization_id
        WHERE m.organization_id = $1
          AND m.user_id = $2
          AND o.deleted_at IS NULL
        "#,
        org_id,
        user_id,
    )
    .fetch_optional(pool)
    .await?
    .ok_or(ApiError::NotFound)?;
    if role_rank(&row.role) < role_rank(min_role) {
        return Err(ApiError::Forbidden);
    }
    Ok(row.role)
}

// ── repo ──────────────────────────────────────────────────────────

pub(crate) mod repo {
    use super::*;

    pub struct OrgRow {
        pub id: Uuid,
        pub name: String,
        pub slug: String,
        pub owner_user_id: Uuid,
        pub created_at: DateTime<Utc>,
        pub updated_at: DateTime<Utc>,
        pub your_role: Option<String>,
        pub workspace_count: i64,
    }

    pub struct MemberRow {
        pub organization_id: Uuid,
        pub user_id: Uuid,
        pub display_name: String,
        pub email: String,
        pub role: String,
        pub added_at: DateTime<Utc>,
    }

    pub async fn list_for_user(pool: &PgPool, user_id: Uuid) -> Result<Vec<OrgRow>, ApiError> {
        Ok(sqlx::query_as!(
            OrgRow,
            r#"
            SELECT o.id, o.name, o.slug, o.owner_user_id, o.created_at, o.updated_at,
                   m.role AS "your_role?: String",
                   (SELECT COUNT(*) FROM workspaces w
                      WHERE w.organization_id = o.id AND w.deleted_at IS NULL)
                     AS "workspace_count!: i64"
            FROM organizations o
            JOIN organization_members m
              ON m.organization_id = o.id AND m.user_id = $1
            WHERE o.deleted_at IS NULL
            ORDER BY o.created_at ASC
            "#,
            user_id,
        )
        .fetch_all(pool)
        .await?)
    }

    pub async fn find_with_role(
        pool: &PgPool,
        id: Uuid,
        viewer_id: Uuid,
    ) -> Result<Option<OrgRow>, ApiError> {
        Ok(sqlx::query_as!(
            OrgRow,
            r#"
            SELECT o.id, o.name, o.slug, o.owner_user_id, o.created_at, o.updated_at,
                   (SELECT role FROM organization_members WHERE organization_id = o.id AND user_id = $2)
                     AS "your_role?: String",
                   (SELECT COUNT(*) FROM workspaces w
                      WHERE w.organization_id = o.id AND w.deleted_at IS NULL)
                     AS "workspace_count!: i64"
            FROM organizations o
            WHERE o.id = $1 AND o.deleted_at IS NULL
            "#,
            id, viewer_id,
        )
        .fetch_optional(pool)
        .await?)
    }

    pub async fn insert(
        pool: &PgPool,
        id: Uuid,
        name: &str,
        slug: &str,
        owner_user_id: Uuid,
    ) -> Result<OrgRow, ApiError> {
        let mut tx = pool.begin().await?;
        sqlx::query!(
            r#"INSERT INTO organizations (id, name, slug, owner_user_id) VALUES ($1, $2, $3, $4)"#,
            id,
            name,
            slug,
            owner_user_id,
        )
        .execute(&mut *tx)
        .await
        .map_err(|e| match &e {
            sqlx::Error::Database(db) if db.constraint() == Some("organizations_slug_key") => {
                ApiError::Conflict(format!("slug '{slug}' is already taken"))
            }
            _ => ApiError::from(e),
        })?;
        sqlx::query!(
            r#"INSERT INTO organization_members (organization_id, user_id, role) VALUES ($1, $2, 'owner')"#,
            id, owner_user_id,
        )
        .execute(&mut *tx)
        .await?;
        tx.commit().await?;
        find_with_role(pool, id, owner_user_id)
            .await?
            .ok_or(ApiError::NotFound)
    }

    pub async fn set_name(pool: &PgPool, id: Uuid, name: &str) -> Result<(), ApiError> {
        sqlx::query!(r#"UPDATE organizations SET name = $2, updated_at = now() WHERE id = $1 AND deleted_at IS NULL"#, id, name)
            .execute(pool).await?;
        Ok(())
    }

    pub async fn set_slug(pool: &PgPool, id: Uuid, slug: &str) -> Result<(), ApiError> {
        sqlx::query!(r#"UPDATE organizations SET slug = $2, updated_at = now() WHERE id = $1 AND deleted_at IS NULL"#, id, slug)
            .execute(pool)
            .await
            .map_err(|e| match &e {
                sqlx::Error::Database(db) if db.constraint() == Some("organizations_slug_key") => {
                    ApiError::Conflict(format!("slug '{slug}' is already taken"))
                }
                _ => ApiError::from(e),
            })?;
        Ok(())
    }

    pub async fn soft_delete(pool: &PgPool, id: Uuid) -> Result<(), ApiError> {
        sqlx::query!(
            r#"UPDATE organizations SET deleted_at = now() WHERE id = $1"#,
            id
        )
        .execute(pool)
        .await?;
        Ok(())
    }

    pub async fn list_members(pool: &PgPool, org_id: Uuid) -> Result<Vec<MemberRow>, ApiError> {
        Ok(sqlx::query_as!(
            MemberRow,
            r#"
            SELECT m.organization_id, m.user_id,
                   u.display_name AS "display_name!: String",
                   u.email::text  AS "email!: String",
                   m.role, m.added_at
            FROM organization_members m
            JOIN users u ON u.id = m.user_id
            WHERE m.organization_id = $1
            ORDER BY m.added_at ASC
            "#,
            org_id,
        )
        .fetch_all(pool)
        .await?)
    }

    pub async fn find_member(
        pool: &PgPool,
        org_id: Uuid,
        user_id: Uuid,
    ) -> Result<Option<MemberRow>, ApiError> {
        Ok(sqlx::query_as!(
            MemberRow,
            r#"
            SELECT m.organization_id, m.user_id,
                   u.display_name AS "display_name!: String",
                   u.email::text  AS "email!: String",
                   m.role, m.added_at
            FROM organization_members m
            JOIN users u ON u.id = m.user_id
            WHERE m.organization_id = $1 AND m.user_id = $2
            "#,
            org_id,
            user_id,
        )
        .fetch_optional(pool)
        .await?)
    }

    pub async fn find_member_role(
        pool: &PgPool,
        org_id: Uuid,
        user_id: Uuid,
    ) -> Result<Option<String>, ApiError> {
        Ok(sqlx::query!(
            r#"SELECT role FROM organization_members WHERE organization_id = $1 AND user_id = $2"#,
            org_id,
            user_id,
        )
        .fetch_optional(pool)
        .await?
        .map(|r| r.role))
    }

    pub async fn upsert_member(
        pool: &PgPool,
        org_id: Uuid,
        user_id: Uuid,
        role: &str,
    ) -> Result<(), ApiError> {
        sqlx::query!(
            r#"
            INSERT INTO organization_members (organization_id, user_id, role)
            VALUES ($1, $2, $3)
            ON CONFLICT (organization_id, user_id) DO UPDATE SET role = EXCLUDED.role
            "#,
            org_id,
            user_id,
            role,
        )
        .execute(pool)
        .await?;
        Ok(())
    }

    pub async fn delete_member(pool: &PgPool, org_id: Uuid, user_id: Uuid) -> Result<(), ApiError> {
        sqlx::query!(
            r#"DELETE FROM organization_members WHERE organization_id = $1 AND user_id = $2"#,
            org_id,
            user_id,
        )
        .execute(pool)
        .await?;
        Ok(())
    }
}

// ── DTOs ──────────────────────────────────────────────────────────

impl From<repo::OrgRow> for OrganizationResponse {
    fn from(r: repo::OrgRow) -> Self {
        Self {
            id: r.id,
            name: r.name,
            slug: r.slug,
            owner_user_id: r.owner_user_id,
            created_at: r.created_at,
            updated_at: r.updated_at,
            your_role: r.your_role,
            workspace_count: r.workspace_count,
        }
    }
}

impl From<repo::MemberRow> for OrgMemberResponse {
    fn from(r: repo::MemberRow) -> Self {
        Self {
            organization_id: r.organization_id,
            user_id: r.user_id,
            display_name: r.display_name,
            email: r.email,
            role: r.role,
            added_at: r.added_at,
        }
    }
}

// ── org admin endpoints (rollup across workspaces) ────────────────
//
// These mirror the workspace-scoped admin endpoints (`admin::*` and
// `audit::*`) but aggregate across every workspace that belongs to
// the org via `workspaces.organization_id`. Permission gate: caller
// must be `admin` or `owner` on the org. Returning `NotFound` from
// `require_org_role` keeps the response indistinguishable from "no
// such org" when the caller isn't a member at all.

/// `GET /v1/organizations/{id}/admin/overview` — admin-only rollup
/// of workspace count, distinct-member count, admin/owner count,
/// total live-doc count, and aggregate storage (snapshot bytes).
pub async fn admin_overview(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(id): Path<Uuid>,
) -> Result<Json<figma_protocol::rest::OrgOverviewResponse>, ApiError> {
    let user_id = claims.user_id()?;
    require_org_role(&state.pg, user_id, id, "admin").await?;

    // Org must exist (and not be soft-deleted) to return a body.
    let org = sqlx::query!(
        r#"SELECT name FROM organizations WHERE id = $1 AND deleted_at IS NULL"#,
        id,
    )
    .fetch_optional(&state.pg)
    .await?
    .ok_or(ApiError::NotFound)?;

    // Live workspace count under this org.
    let ws = sqlx::query!(
        r#"
        SELECT COUNT(*) AS "workspace_count!: i64"
        FROM workspaces
        WHERE organization_id = $1 AND deleted_at IS NULL
        "#,
        id,
    )
    .fetch_one(&state.pg)
    .await?;

    // Distinct workspace_members.user_id across every workspace in
    // the org (live workspaces only, mirroring workspace_count).
    let mem = sqlx::query!(
        r#"
        SELECT COUNT(DISTINCT m.user_id) AS "member_count!: i64"
        FROM workspace_members m
        JOIN workspaces w ON w.id = m.workspace_id
        WHERE w.organization_id = $1 AND w.deleted_at IS NULL
        "#,
        id,
    )
    .fetch_one(&state.pg)
    .await?;

    // Org-level admins/owners (NOT workspace admins — this is the
    // count of who can manage the org itself).
    let admins = sqlx::query!(
        r#"
        SELECT COUNT(*) AS "admin_count!: i64"
        FROM organization_members
        WHERE organization_id = $1 AND role IN ('admin','owner')
        "#,
        id,
    )
    .fetch_one(&state.pg)
    .await?;

    // Total live documents across every workspace in the org.
    let docs = sqlx::query!(
        r#"
        SELECT COUNT(*) AS "document_count!: i64"
        FROM documents d
        JOIN workspaces w ON w.id = d.workspace_id
        WHERE w.organization_id = $1
          AND w.deleted_at IS NULL
          AND d.deleted_at IS NULL
        "#,
        id,
    )
    .fetch_one(&state.pg)
    .await?;

    // Storage: sum of snapshot byte_len over live docs in live
    // workspaces under this org. Same shape as the per-workspace
    // metrics query in `admin::get_metrics`.
    let stor = sqlx::query!(
        r#"
        SELECT COALESCE(SUM(s.byte_len), 0) AS "storage_bytes!: i64"
        FROM document_snapshots s
        JOIN documents d ON d.id = s.document_id
        JOIN workspaces w ON w.id = d.workspace_id
        WHERE w.organization_id = $1
          AND w.deleted_at IS NULL
          AND d.deleted_at IS NULL
        "#,
        id,
    )
    .fetch_one(&state.pg)
    .await?;

    figma_observability::audit::count_event("figma_org_admin_overview_fetch_total");
    Ok(Json(figma_protocol::rest::OrgOverviewResponse {
        organization_id: id,
        organization_name: org.name,
        workspace_count: ws.workspace_count,
        member_count: mem.member_count,
        admin_count: admins.admin_count,
        document_count: docs.document_count,
        storage_bytes: stor.storage_bytes,
        storage_bytes_human: human_bytes(stor.storage_bytes),
    }))
}

/// `GET /v1/organizations/{id}/admin/audit-log` — admin-only,
/// returns the most recent 200 audit-log entries across every
/// workspace in the org, newest first. Shape matches the
/// workspace-scoped audit-log so the UI can reuse the same row
/// renderer.
pub async fn admin_audit_log(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(id): Path<Uuid>,
) -> Result<Json<figma_protocol::rest::AuditLogResponse>, ApiError> {
    let user_id = claims.user_id()?;
    require_org_role(&state.pg, user_id, id, "admin").await?;

    let rows = sqlx::query!(
        r#"
        SELECT
            a.id                                        AS "id!: Uuid",
            a.action                                    AS "action!: String",
            a.target_type                               AS "target_type!: String",
            a.target_id                                 AS "target_id: Uuid",
            a.actor_user_id                             AS "actor_user_id: Uuid",
            u.display_name                              AS "actor_display_name?: String",
            a.note                                      AS "note: String",
            a.created_at                                AS "created_at!: chrono::DateTime<chrono::Utc>"
        FROM workspace_audit_log a
        JOIN workspaces w ON w.id = a.workspace_id
        LEFT JOIN users u ON u.id = a.actor_user_id
        WHERE w.organization_id = $1
          AND w.deleted_at IS NULL
        ORDER BY a.created_at DESC
        LIMIT 200
        "#,
        id,
    )
    .fetch_all(&state.pg)
    .await?;

    let entries: Vec<figma_protocol::rest::AuditLogEntry> = rows
        .into_iter()
        .map(|r| figma_protocol::rest::AuditLogEntry {
            id: r.id,
            action: r.action,
            target_type: r.target_type,
            target_id: r.target_id,
            actor_user_id: r.actor_user_id,
            actor_display_name: r.actor_display_name,
            note: r.note,
            created_at: r.created_at,
        })
        .collect();

    figma_observability::audit::count_event("figma_org_admin_audit_log_fetch_total");
    Ok(Json(figma_protocol::rest::AuditLogResponse { entries }))
}

/// `GET /v1/organizations/{id}/admin/workspaces` — admin-only.
/// Returns one row per live workspace in the org with name, plan,
/// per-workspace member + document counts, and created_at. Ordered
/// by created_at ASC so the org's first workspace anchors the top
/// of the list.
pub async fn admin_list_workspaces(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(id): Path<Uuid>,
) -> Result<Json<figma_protocol::rest::OrgWorkspacesListResponse>, ApiError> {
    let user_id = claims.user_id()?;
    require_org_role(&state.pg, user_id, id, "admin").await?;

    let rows = sqlx::query!(
        r#"
        SELECT
            w.id                                         AS "id!: Uuid",
            w.name                                       AS "name!: String",
            w.plan                                       AS "plan!: String",
            w.created_at                                 AS "created_at!: chrono::DateTime<chrono::Utc>",
            (SELECT COUNT(*) FROM workspace_members m
              WHERE m.workspace_id = w.id)               AS "member_count!: i64",
            (SELECT COUNT(*) FROM documents d
              WHERE d.workspace_id = w.id
                AND d.deleted_at IS NULL)                AS "document_count!: i64"
        FROM workspaces w
        WHERE w.organization_id = $1
          AND w.deleted_at IS NULL
        ORDER BY w.created_at ASC
        "#,
        id,
    )
    .fetch_all(&state.pg)
    .await?;

    let workspaces: Vec<figma_protocol::rest::OrgWorkspaceRow> = rows
        .into_iter()
        .map(|r| figma_protocol::rest::OrgWorkspaceRow {
            id: r.id,
            name: r.name,
            plan: r.plan,
            member_count: r.member_count,
            document_count: r.document_count,
            created_at: r.created_at,
        })
        .collect();

    figma_observability::audit::count_event("figma_org_admin_workspaces_fetch_total");
    Ok(Json(figma_protocol::rest::OrgWorkspacesListResponse {
        workspaces,
    }))
}

/// Pretty-print a byte count as `B` / `KB` / `MB` / `GB`. Base-1024
/// — matches the formatter used by the workspace-scoped admin
/// metrics endpoint so frontend strings line up regardless of
/// scope.
fn human_bytes(b: i64) -> String {
    const KB: f64 = 1024.0;
    let bf = b as f64;
    if bf < KB {
        format!("{} B", b)
    } else if bf < KB * KB {
        format!("{:.1} KB", bf / KB)
    } else if bf < KB * KB * KB {
        format!("{:.1} MB", bf / (KB * KB))
    } else {
        format!("{:.2} GB", bf / (KB * KB * KB))
    }
}
