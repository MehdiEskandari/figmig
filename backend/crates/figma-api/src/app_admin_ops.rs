use axum::extract::{Path, Query, State};
use axum::http::HeaderMap;
use axum::Json;
use chrono::{DateTime, Utc};
use figma_protocol::rest::{
    AppAdminAccessItemResponse, AppAdminAccessResponse, AppAdminAuditEntry, AppAdminAuditResponse,
    AppAdminCancelInviteRequest, AppAdminDecideSeatRequest, AppAdminDocumentResponse,
    AppAdminDocumentsResponse, AppAdminJobResponse, AppAdminJobsResponse,
    AppAdminOperationResponse, AppAdminOrganizationDetailResponse, AppAdminOrganizationMember,
    AppAdminOrganizationResponse, AppAdminOrganizationWorkspace, AppAdminOrganizationsResponse,
    AppAdminOverviewResponse, AppAdminOverviewStats, AppAdminProjectDetailResponse,
    AppAdminProjectDocument, AppAdminProjectMember, AppAdminProjectResponse,
    AppAdminProjectsResponse, AppAdminSecurityActionRequest, AppAdminSecuritySummary,
    AppAdminUpdateDocumentRequest, AppAdminUpdateOrganizationRequest, AppAdminUpdateProjectRequest,
    AppAdminUpdateWorkspaceRequest, AppAdminUserDetailResponse, AppAdminUserDocument,
    AppAdminUserResponse, AppAdminUserWorkspace, AppAdminWorkspaceResponse,
    AppAdminWorkspacesResponse, SessionEntryResponse,
};
use serde::Deserialize;
use sqlx::{FromRow, Row};
use uuid::Uuid;

use crate::app_admin::{require_app_admin, send_admin_telegram_notice};
use crate::error::ApiError;
use crate::state::AppState;
use crate::tokens::sha256_hex;

const DEFAULT_LIMIT: i64 = 100;
const MAX_LIMIT: i64 = 500;

#[derive(Debug, Default, Deserialize)]
pub struct ListWorkspacesQuery {
    pub q: Option<String>,
    pub status: Option<String>,
    pub plan: Option<String>,
    pub organization_id: Option<Uuid>,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

#[derive(Debug, Default, Deserialize)]
pub struct ListOrganizationsQuery {
    pub q: Option<String>,
    pub status: Option<String>,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

#[derive(Debug, Default, Deserialize)]
pub struct ListProjectsQuery {
    pub q: Option<String>,
    pub status: Option<String>,
    pub workspace_id: Option<Uuid>,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

#[derive(Debug, Default, Deserialize)]
pub struct ListDocumentsQuery {
    pub q: Option<String>,
    pub status: Option<String>,
    pub kind: Option<String>,
    pub workspace_id: Option<Uuid>,
    pub project_id: Option<Uuid>,
    pub owner_id: Option<Uuid>,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

#[derive(Debug, Default, Deserialize)]
pub struct ListAccessQuery {
    pub q: Option<String>,
    pub kind: Option<String>,
    pub status: Option<String>,
    pub workspace_id: Option<Uuid>,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

#[derive(Debug, Default, Deserialize)]
pub struct ListJobsQuery {
    pub q: Option<String>,
    pub status: Option<String>,
    pub kind: Option<String>,
    pub workspace_id: Option<Uuid>,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

#[derive(Debug, Default, Deserialize)]
pub struct ListAuditQuery {
    pub q: Option<String>,
    pub action: Option<String>,
    pub target_type: Option<String>,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

#[derive(FromRow)]
struct WorkspaceRow {
    id: Uuid,
    name: String,
    plan: String,
    logo_url: Option<String>,
    organization_id: Option<Uuid>,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
    deleted_at: Option<DateTime<Utc>>,
    member_count: i64,
    owner_count: i64,
    project_count: i64,
    document_count: i64,
    trashed_document_count: i64,
}

#[derive(FromRow)]
struct OrganizationRow {
    id: Uuid,
    name: String,
    slug: String,
    owner_user_id: Uuid,
    owner_display_name: String,
    owner_email: String,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
    deleted_at: Option<DateTime<Utc>>,
    member_count: i64,
    admin_count: i64,
    workspace_count: i64,
    project_count: i64,
    document_count: i64,
}

#[derive(FromRow)]
struct OrganizationMemberRow {
    user_id: Uuid,
    display_name: String,
    email: String,
    role: String,
    added_at: DateTime<Utc>,
    disabled_at: Option<DateTime<Utc>>,
}

#[derive(FromRow)]
struct OrganizationWorkspaceRow {
    id: Uuid,
    name: String,
    plan: String,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
    deleted_at: Option<DateTime<Utc>>,
    member_count: i64,
    project_count: i64,
    document_count: i64,
}

#[derive(FromRow)]
struct ProjectRow {
    id: Uuid,
    workspace_id: Uuid,
    workspace_name: String,
    name: String,
    description: Option<String>,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
    archived_at: Option<DateTime<Utc>>,
    deleted_at: Option<DateTime<Utc>>,
    member_count: i64,
    document_count: i64,
    trashed_document_count: i64,
}

#[derive(FromRow)]
struct ProjectMemberRow {
    user_id: Uuid,
    display_name: String,
    email: String,
    role: String,
    added_at: DateTime<Utc>,
    disabled_at: Option<DateTime<Utc>>,
}

#[derive(FromRow)]
struct ProjectDocumentRow {
    id: Uuid,
    name: String,
    kind: String,
    owner_user_id: Uuid,
    owner_display_name: String,
    owner_email: String,
    updated_at: DateTime<Utc>,
    deleted_at: Option<DateTime<Utc>>,
}

#[derive(FromRow)]
struct AccessRow {
    id: Uuid,
    kind: String,
    status: String,
    workspace_id: Uuid,
    workspace_name: String,
    email: String,
    display_name: Option<String>,
    user_id: Option<Uuid>,
    role: String,
    current_role: Option<String>,
    source: Option<String>,
    note: Option<String>,
    invited_by_id: Option<Uuid>,
    invited_by_label: Option<String>,
    token_prefix: Option<String>,
    created_at: DateTime<Utc>,
    expires_at: DateTime<Utc>,
    decided_at: Option<DateTime<Utc>>,
    decided_by_label: Option<String>,
}

#[derive(FromRow)]
struct SeatDecisionRow {
    id: Uuid,
    workspace_id: Uuid,
    workspace_name: String,
    user_id: Uuid,
    user_email: String,
    user_display_name: String,
    requested_role: String,
    current_role: String,
    source: String,
    request_note: Option<String>,
    status: String,
    expires_at: DateTime<Utc>,
}

#[derive(FromRow)]
struct DocumentRow {
    id: Uuid,
    workspace_id: Uuid,
    workspace_name: String,
    project_id: Option<Uuid>,
    project_name: Option<String>,
    name: String,
    owner_user_id: Uuid,
    owner_display_name: String,
    owner_email: String,
    kind: String,
    manifest_url: Option<String>,
    thumbnail_url: Option<String>,
    latest_update_seq: i64,
    latest_snapshot_seq: i64,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
    deleted_at: Option<DateTime<Utc>>,
}

#[derive(FromRow)]
struct JobRow {
    id: Uuid,
    kind: String,
    workspace_id: Uuid,
    workspace_name: String,
    document_id: Option<Uuid>,
    document_name: Option<String>,
    status: String,
    attempts: i32,
    started_at: DateTime<Utc>,
    finished_at: Option<DateTime<Utc>>,
    error: Option<String>,
    result: Option<serde_json::Value>,
}

#[derive(FromRow)]
struct AuditRow {
    id: Uuid,
    actor_label: String,
    action: String,
    target_type: String,
    target_id: Option<String>,
    target_label: Option<String>,
    note: Option<String>,
    metadata: serde_json::Value,
    created_at: DateTime<Utc>,
}

#[derive(FromRow)]
struct UserRow {
    id: Uuid,
    email: String,
    display_name: String,
    avatar_url: Option<String>,
    created_at: DateTime<Utc>,
    role: String,
    last_seen_at: Option<DateTime<Utc>>,
    disabled_at: Option<DateTime<Utc>>,
    disabled_reason: Option<String>,
    phone_e164: Option<String>,
    phone_verified_at: Option<DateTime<Utc>>,
    totp_enabled_at: Option<DateTime<Utc>>,
    workspace_count: i64,
    document_count: i64,
}

#[derive(FromRow)]
struct UserWorkspaceRow {
    id: Uuid,
    name: String,
    plan: String,
    role: String,
    deleted_at: Option<DateTime<Utc>>,
}

#[derive(FromRow)]
struct UserDocumentRow {
    id: Uuid,
    name: String,
    kind: String,
    workspace_id: Uuid,
    workspace_name: String,
    updated_at: DateTime<Utc>,
    deleted_at: Option<DateTime<Utc>>,
}

pub async fn overview(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<AppAdminOverviewResponse>, ApiError> {
    require_app_admin(&state, &headers).await?;
    let row = sqlx::query(
        r#"
        SELECT
            (SELECT COUNT(*) FROM users) AS total_users,
            (SELECT COUNT(*) FROM users WHERE disabled_at IS NULL) AS active_users,
            (SELECT COUNT(*) FROM users WHERE disabled_at IS NOT NULL) AS disabled_users,
            (SELECT COUNT(*) FROM users WHERE last_seen_at > now() - interval '24 hours') AS online_24h_users,
            (SELECT COUNT(*) FROM organizations) AS total_organizations,
            (SELECT COUNT(*) FROM organizations WHERE deleted_at IS NULL) AS active_organizations,
            (SELECT COUNT(*) FROM organizations WHERE deleted_at IS NOT NULL) AS deleted_organizations,
            (SELECT COUNT(*) FROM workspaces) AS total_workspaces,
            (SELECT COUNT(*) FROM workspaces WHERE deleted_at IS NULL) AS active_workspaces,
            (SELECT COUNT(*) FROM workspaces WHERE deleted_at IS NOT NULL) AS deleted_workspaces,
            (SELECT COUNT(*) FROM projects) AS total_projects,
            (SELECT COUNT(*) FROM projects WHERE deleted_at IS NULL AND archived_at IS NULL) AS active_projects,
            (SELECT COUNT(*) FROM projects WHERE deleted_at IS NULL AND archived_at IS NOT NULL) AS archived_projects,
            (SELECT COUNT(*) FROM projects WHERE deleted_at IS NOT NULL) AS deleted_projects,
            (SELECT COUNT(*) FROM documents) AS total_documents,
            (SELECT COUNT(*) FROM documents WHERE deleted_at IS NULL) AS live_documents,
            (SELECT COUNT(*) FROM documents WHERE deleted_at IS NOT NULL) AS trashed_documents,
            (SELECT COUNT(*) FROM documents WHERE deleted_at IS NULL AND kind = 'design') AS design_documents,
            (SELECT COUNT(*) FROM documents WHERE deleted_at IS NULL AND kind = 'board') AS board_documents,
            (SELECT COUNT(*) FROM job_executions) AS total_jobs,
            (SELECT COUNT(*) FROM job_executions WHERE status = 'in_progress') AS in_progress_jobs,
            (SELECT COUNT(*) FROM job_executions WHERE status = 'completed') AS completed_jobs,
            (SELECT COUNT(*) FROM job_executions WHERE status = 'failed') AS failed_jobs,
            (SELECT COUNT(*) FROM job_executions WHERE status = 'failed' AND started_at > now() - interval '24 hours') AS failed_jobs_24h,
            (
                SELECT COUNT(*)
                FROM workspace_invites
                WHERE accepted_at IS NULL AND cancelled_at IS NULL AND expires_at > now()
            ) AS pending_workspace_invites,
            (
                SELECT COUNT(*)
                FROM seat_requests
                WHERE status = 'pending' AND expires_at > now()
            ) AS pending_seat_requests,
            (
                (SELECT COUNT(*) FROM workspace_invites
                 WHERE accepted_at IS NULL AND cancelled_at IS NULL AND expires_at <= now())
                +
                (SELECT COUNT(*) FROM seat_requests
                 WHERE status = 'expired' OR (status = 'pending' AND expires_at <= now()))
            ) AS expired_access_requests
        "#,
    )
    .fetch_one(&state.pg)
    .await?;
    let stats = AppAdminOverviewStats {
        total_users: row.try_get("total_users")?,
        active_users: row.try_get("active_users")?,
        disabled_users: row.try_get("disabled_users")?,
        online_24h_users: row.try_get("online_24h_users")?,
        total_organizations: row.try_get("total_organizations")?,
        active_organizations: row.try_get("active_organizations")?,
        deleted_organizations: row.try_get("deleted_organizations")?,
        total_workspaces: row.try_get("total_workspaces")?,
        active_workspaces: row.try_get("active_workspaces")?,
        deleted_workspaces: row.try_get("deleted_workspaces")?,
        total_projects: row.try_get("total_projects")?,
        active_projects: row.try_get("active_projects")?,
        archived_projects: row.try_get("archived_projects")?,
        deleted_projects: row.try_get("deleted_projects")?,
        total_documents: row.try_get("total_documents")?,
        live_documents: row.try_get("live_documents")?,
        trashed_documents: row.try_get("trashed_documents")?,
        design_documents: row.try_get("design_documents")?,
        board_documents: row.try_get("board_documents")?,
        total_jobs: row.try_get("total_jobs")?,
        in_progress_jobs: row.try_get("in_progress_jobs")?,
        completed_jobs: row.try_get("completed_jobs")?,
        failed_jobs: row.try_get("failed_jobs")?,
        failed_jobs_24h: row.try_get("failed_jobs_24h")?,
        pending_workspace_invites: row.try_get("pending_workspace_invites")?,
        pending_seat_requests: row.try_get("pending_seat_requests")?,
        expired_access_requests: row.try_get("expired_access_requests")?,
    };
    let security = load_security_summary(&state).await?;
    let recent_activity = load_audit_rows(&state, None, None, None, 8, 0).await?;
    Ok(Json(AppAdminOverviewResponse {
        ok: true,
        generated_at: Utc::now(),
        stats,
        security,
        recent_activity: recent_activity
            .into_iter()
            .map(into_audit_response)
            .collect(),
    }))
}

pub async fn list_organizations(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<ListOrganizationsQuery>,
) -> Result<Json<AppAdminOrganizationsResponse>, ApiError> {
    require_app_admin(&state, &headers).await?;
    let search = normalize_search(query.q);
    let status = normalize_organization_status(query.status.as_deref())?;
    let limit = query.limit.unwrap_or(DEFAULT_LIMIT).clamp(1, MAX_LIMIT);
    let offset = query.offset.unwrap_or(0).max(0);
    let rows = sqlx::query_as::<_, OrganizationRow>(
        r#"
        SELECT
            o.id, o.name, o.slug, o.owner_user_id,
            u.display_name AS owner_display_name,
            u.email::text AS owner_email,
            o.created_at, o.updated_at, o.deleted_at,
            COALESCE((SELECT COUNT(*) FROM organization_members om WHERE om.organization_id = o.id), 0) AS member_count,
            COALESCE((SELECT COUNT(*) FROM organization_members om WHERE om.organization_id = o.id AND om.role IN ('owner', 'admin')), 0) AS admin_count,
            COALESCE((SELECT COUNT(*) FROM workspaces w WHERE w.organization_id = o.id AND w.deleted_at IS NULL), 0) AS workspace_count,
            COALESCE((
                SELECT COUNT(*)
                FROM projects p
                JOIN workspaces w ON w.id = p.workspace_id
                WHERE w.organization_id = o.id AND p.deleted_at IS NULL
            ), 0) AS project_count,
            COALESCE((
                SELECT COUNT(*)
                FROM documents d
                JOIN workspaces w ON w.id = d.workspace_id
                WHERE w.organization_id = o.id AND d.deleted_at IS NULL
            ), 0) AS document_count
        FROM organizations o
        JOIN users u ON u.id = o.owner_user_id
        WHERE (
            $1::text IS NULL
            OR o.name ILIKE ('%' || $1::text || '%')
            OR o.slug ILIKE ('%' || $1::text || '%')
            OR u.email::text ILIKE ('%' || $1::text || '%')
            OR o.id::text = $1::text
        )
          AND (
            $2::text = 'all'
            OR ($2::text = 'active' AND o.deleted_at IS NULL)
            OR ($2::text = 'deleted' AND o.deleted_at IS NOT NULL)
          )
        ORDER BY o.deleted_at NULLS FIRST, o.updated_at DESC, o.id DESC
        LIMIT $3 OFFSET $4
        "#,
    )
    .bind(search.as_deref())
    .bind(status.as_str())
    .bind(limit)
    .bind(offset)
    .fetch_all(&state.pg)
    .await?;
    let total = sqlx::query_scalar::<_, i64>(
        r#"
        SELECT COUNT(*)
        FROM organizations o
        JOIN users u ON u.id = o.owner_user_id
        WHERE (
            $1::text IS NULL
            OR o.name ILIKE ('%' || $1::text || '%')
            OR o.slug ILIKE ('%' || $1::text || '%')
            OR u.email::text ILIKE ('%' || $1::text || '%')
            OR o.id::text = $1::text
        )
          AND (
            $2::text = 'all'
            OR ($2::text = 'active' AND o.deleted_at IS NULL)
            OR ($2::text = 'deleted' AND o.deleted_at IS NOT NULL)
          )
        "#,
    )
    .bind(search.as_deref())
    .bind(status.as_str())
    .fetch_one(&state.pg)
    .await?;
    Ok(Json(AppAdminOrganizationsResponse {
        organizations: rows.into_iter().map(into_organization_response).collect(),
        total,
        limit,
        offset,
    }))
}

pub async fn organization_detail(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(organization_id): Path<Uuid>,
) -> Result<Json<AppAdminOrganizationDetailResponse>, ApiError> {
    require_app_admin(&state, &headers).await?;
    let organization = fetch_organization(&state, organization_id).await?;
    let members = sqlx::query_as::<_, OrganizationMemberRow>(
        r#"
        SELECT
            u.id AS user_id, u.display_name, u.email::text AS email,
            om.role, om.added_at, u.disabled_at
        FROM organization_members om
        JOIN users u ON u.id = om.user_id
        WHERE om.organization_id = $1
        ORDER BY
            CASE om.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END,
            lower(u.display_name), lower(u.email::text)
        LIMIT 250
        "#,
    )
    .bind(organization_id)
    .fetch_all(&state.pg)
    .await?;
    let workspaces = sqlx::query_as::<_, OrganizationWorkspaceRow>(
        r#"
        SELECT
            w.id, w.name, w.plan, w.created_at, w.updated_at, w.deleted_at,
            COALESCE((SELECT COUNT(*) FROM workspace_members wm WHERE wm.workspace_id = w.id), 0) AS member_count,
            COALESCE((SELECT COUNT(*) FROM projects p WHERE p.workspace_id = w.id AND p.deleted_at IS NULL), 0) AS project_count,
            COALESCE((SELECT COUNT(*) FROM documents d WHERE d.workspace_id = w.id AND d.deleted_at IS NULL), 0) AS document_count
        FROM workspaces w
        WHERE w.organization_id = $1
        ORDER BY w.deleted_at NULLS FIRST, w.updated_at DESC
        LIMIT 250
        "#,
    )
    .bind(organization_id)
    .fetch_all(&state.pg)
    .await?;
    Ok(Json(AppAdminOrganizationDetailResponse {
        organization: into_organization_response(organization),
        members: members
            .into_iter()
            .map(|row| AppAdminOrganizationMember {
                user_id: row.user_id,
                display_name: row.display_name,
                email: row.email,
                role: row.role,
                added_at: row.added_at,
                disabled_at: row.disabled_at,
            })
            .collect(),
        workspaces: workspaces
            .into_iter()
            .map(|row| AppAdminOrganizationWorkspace {
                id: row.id,
                name: row.name,
                plan: row.plan,
                created_at: row.created_at,
                updated_at: row.updated_at,
                deleted_at: row.deleted_at,
                member_count: row.member_count,
                project_count: row.project_count,
                document_count: row.document_count,
            })
            .collect(),
    }))
}

pub async fn update_organization(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(organization_id): Path<Uuid>,
    Json(request): Json<AppAdminUpdateOrganizationRequest>,
) -> Result<Json<AppAdminOrganizationResponse>, ApiError> {
    require_app_admin(&state, &headers).await?;
    let before = fetch_organization(&state, organization_id).await?;
    let mut changed = Vec::new();
    if let Some(name) = request.name.as_deref() {
        let value = name.trim();
        if value.is_empty() {
            return Err(ApiError::BadRequest(
                "organization name cannot be empty".into(),
            ));
        }
        if value.chars().count() > 80 {
            return Err(ApiError::BadRequest(
                "organization name cannot exceed 80 characters".into(),
            ));
        }
        if value != before.name {
            sqlx::query("UPDATE organizations SET name = $2, updated_at = now() WHERE id = $1")
                .bind(organization_id)
                .bind(value)
                .execute(&state.pg)
                .await?;
            changed.push("name");
        }
    }
    if let Some(slug) = request.slug.as_deref() {
        let value = canonical_organization_slug(slug)?;
        if value != before.slug {
            sqlx::query("UPDATE organizations SET slug = $2, updated_at = now() WHERE id = $1")
                .bind(organization_id)
                .bind(&value)
                .execute(&state.pg)
                .await
                .map_err(|error| organization_slug_error(error, &value))?;
            changed.push("slug");
        }
    }
    if let Some(deleted) = request.deleted {
        if deleted && before.deleted_at.is_none() {
            sqlx::query(
                "UPDATE organizations SET deleted_at = now(), updated_at = now() WHERE id = $1",
            )
            .bind(organization_id)
            .execute(&state.pg)
            .await?;
            changed.push("deleted");
        } else if !deleted && before.deleted_at.is_some() {
            sqlx::query(
                "UPDATE organizations SET deleted_at = NULL, updated_at = now() WHERE id = $1",
            )
            .bind(organization_id)
            .execute(&state.pg)
            .await?;
            changed.push("restored");
        }
    }
    if changed.is_empty() {
        return Ok(Json(into_organization_response(before)));
    }
    let after = fetch_organization(&state, organization_id).await?;
    record_admin_audit(
        &state,
        "organization.updated",
        "organization",
        Some(organization_id.to_string()),
        Some(after.name.clone()),
        clean_note(request.note),
        serde_json::json!({
            "changed": changed,
            "owner_user_id": after.owner_user_id,
            "before": {
                "name": before.name,
                "slug": before.slug,
                "deleted": before.deleted_at.is_some()
            },
            "after": {
                "name": after.name,
                "slug": after.slug,
                "deleted": after.deleted_at.is_some()
            }
        }),
    )
    .await?;
    Ok(Json(into_organization_response(after)))
}

pub async fn security(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<AppAdminSecuritySummary>, ApiError> {
    require_app_admin(&state, &headers).await?;
    Ok(Json(load_security_summary(&state).await?))
}

pub async fn user_detail(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(user_id): Path<Uuid>,
) -> Result<Json<AppAdminUserDetailResponse>, ApiError> {
    require_app_admin(&state, &headers).await?;
    let user = sqlx::query_as::<_, UserRow>(
        r#"
        SELECT
            u.id,
            u.email::text AS email,
            u.display_name,
            u.avatar_url,
            u.created_at,
            u.role,
            u.last_seen_at,
            u.disabled_at,
            u.disabled_reason,
            u.phone_e164,
            u.phone_verified_at,
            u.totp_enabled_at,
            COALESCE((SELECT COUNT(*) FROM workspace_members wm WHERE wm.user_id = u.id), 0) AS workspace_count,
            COALESCE((SELECT COUNT(*) FROM documents d WHERE d.owner_user_id = u.id AND d.deleted_at IS NULL), 0) AS document_count
        FROM users u
        WHERE u.id = $1
        "#,
    )
    .bind(user_id)
    .fetch_optional(&state.pg)
    .await?
    .ok_or(ApiError::NotFound)?;
    let workspaces = sqlx::query_as::<_, UserWorkspaceRow>(
        r#"
        SELECT w.id, w.name, w.plan, wm.role, w.deleted_at
        FROM workspace_members wm
        JOIN workspaces w ON w.id = wm.workspace_id
        WHERE wm.user_id = $1
        ORDER BY w.deleted_at NULLS FIRST, w.updated_at DESC
        LIMIT 100
        "#,
    )
    .bind(user_id)
    .fetch_all(&state.pg)
    .await?;
    let recent_documents = sqlx::query_as::<_, UserDocumentRow>(
        r#"
        SELECT d.id, d.name, d.kind, d.workspace_id, w.name AS workspace_name,
               d.updated_at, d.deleted_at
        FROM documents d
        JOIN workspaces w ON w.id = d.workspace_id
        WHERE d.owner_user_id = $1
        ORDER BY d.updated_at DESC
        LIMIT 25
        "#,
    )
    .bind(user_id)
    .fetch_all(&state.pg)
    .await?;
    let active_sessions = state
        .sessions
        .list_for_user(user_id)
        .await
        .map_err(|error| ApiError::Internal(anyhow::anyhow!("list user sessions: {error}")))?
        .into_iter()
        .map(|session| SessionEntryResponse {
            id: session.id,
            created_at: session.created_at,
            expires_at: session.expires_at,
            user_agent: session.user_agent,
            last_seen_ip: session.last_seen_ip,
            is_current: false,
        })
        .collect();
    Ok(Json(AppAdminUserDetailResponse {
        user: into_user_response(user),
        active_sessions,
        workspaces: workspaces
            .into_iter()
            .map(|row| AppAdminUserWorkspace {
                id: row.id,
                name: row.name,
                plan: row.plan,
                role: row.role,
                deleted_at: row.deleted_at,
            })
            .collect(),
        recent_documents: recent_documents
            .into_iter()
            .map(|row| AppAdminUserDocument {
                id: row.id,
                name: row.name,
                kind: row.kind,
                workspace_id: row.workspace_id,
                workspace_name: row.workspace_name,
                updated_at: row.updated_at,
                deleted_at: row.deleted_at,
            })
            .collect(),
    }))
}

pub async fn revoke_user_sessions(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(user_id): Path<Uuid>,
) -> Result<Json<AppAdminOperationResponse>, ApiError> {
    require_app_admin(&state, &headers).await?;
    let label = user_label(&state, user_id).await?;
    let sessions = state
        .sessions
        .list_for_user(user_id)
        .await
        .map_err(|error| ApiError::Internal(anyhow::anyhow!("list user sessions: {error}")))?;
    let mut affected = 0;
    for session in sessions {
        if state
            .sessions
            .revoke_by_id(user_id, session.id)
            .await
            .unwrap_or(false)
        {
            affected += 1;
        }
    }
    record_admin_audit(
        &state,
        "user.sessions_revoked",
        "user",
        Some(user_id.to_string()),
        Some(label.clone()),
        Some(format!("{affected} active sessions revoked")),
        serde_json::json!({ "affected": affected }),
    )
    .await?;
    Ok(Json(AppAdminOperationResponse {
        ok: true,
        message: format!("Revoked {affected} active session(s) for {label}."),
        affected,
    }))
}

pub async fn list_workspaces(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<ListWorkspacesQuery>,
) -> Result<Json<AppAdminWorkspacesResponse>, ApiError> {
    require_app_admin(&state, &headers).await?;
    let search = normalize_search(query.q);
    let status = normalize_workspace_status(query.status.as_deref())?;
    let plan = normalize_optional_filter(query.plan);
    let limit = query.limit.unwrap_or(DEFAULT_LIMIT).clamp(1, MAX_LIMIT);
    let offset = query.offset.unwrap_or(0).max(0);
    let rows = sqlx::query_as::<_, WorkspaceRow>(
        r#"
        SELECT
            w.id, w.name, w.plan, w.logo_url, w.organization_id,
            w.created_at, w.updated_at, w.deleted_at,
            COALESCE((SELECT COUNT(*) FROM workspace_members wm WHERE wm.workspace_id = w.id), 0) AS member_count,
            COALESCE((SELECT COUNT(*) FROM workspace_members wm WHERE wm.workspace_id = w.id AND wm.role = 'owner'), 0) AS owner_count,
            COALESCE((SELECT COUNT(*) FROM projects p WHERE p.workspace_id = w.id AND p.deleted_at IS NULL), 0) AS project_count,
            COALESCE((SELECT COUNT(*) FROM documents d WHERE d.workspace_id = w.id AND d.deleted_at IS NULL), 0) AS document_count,
            COALESCE((SELECT COUNT(*) FROM documents d WHERE d.workspace_id = w.id AND d.deleted_at IS NOT NULL), 0) AS trashed_document_count
        FROM workspaces w
        WHERE (
            $1::text IS NULL
            OR w.name ILIKE ('%' || $1::text || '%')
            OR w.id::text = $1::text
        )
          AND (
            $2::text = 'all'
            OR ($2::text = 'active' AND w.deleted_at IS NULL)
            OR ($2::text = 'deleted' AND w.deleted_at IS NOT NULL)
          )
          AND ($3::text IS NULL OR lower(w.plan) = $3::text)
          AND ($4::uuid IS NULL OR w.organization_id = $4)
        ORDER BY w.deleted_at NULLS FIRST, w.updated_at DESC, w.id DESC
        LIMIT $5 OFFSET $6
        "#,
    )
    .bind(search.as_deref())
    .bind(status.as_str())
    .bind(plan.as_deref())
    .bind(query.organization_id)
    .bind(limit)
    .bind(offset)
    .fetch_all(&state.pg)
    .await?;
    let total = sqlx::query_scalar::<_, i64>(
        r#"
        SELECT COUNT(*)
        FROM workspaces w
        WHERE (
            $1::text IS NULL
            OR w.name ILIKE ('%' || $1::text || '%')
            OR w.id::text = $1::text
        )
          AND (
            $2::text = 'all'
            OR ($2::text = 'active' AND w.deleted_at IS NULL)
            OR ($2::text = 'deleted' AND w.deleted_at IS NOT NULL)
          )
          AND ($3::text IS NULL OR lower(w.plan) = $3::text)
          AND ($4::uuid IS NULL OR w.organization_id = $4)
        "#,
    )
    .bind(search.as_deref())
    .bind(status.as_str())
    .bind(plan.as_deref())
    .bind(query.organization_id)
    .fetch_one(&state.pg)
    .await?;
    Ok(Json(AppAdminWorkspacesResponse {
        workspaces: rows.into_iter().map(into_workspace_response).collect(),
        total,
        limit,
        offset,
    }))
}

pub async fn update_workspace(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(workspace_id): Path<Uuid>,
    Json(request): Json<AppAdminUpdateWorkspaceRequest>,
) -> Result<Json<AppAdminWorkspaceResponse>, ApiError> {
    require_app_admin(&state, &headers).await?;
    let before = fetch_workspace(&state, workspace_id).await?;
    let mut changed = Vec::new();
    if let Some(name) = request.name.as_deref() {
        let value = name.trim();
        if value.is_empty() {
            return Err(ApiError::BadRequest(
                "workspace name cannot be empty".into(),
            ));
        }
        if value.chars().count() > 120 {
            return Err(ApiError::BadRequest(
                "workspace name cannot exceed 120 characters".into(),
            ));
        }
        if value != before.name {
            sqlx::query("UPDATE workspaces SET name = $2, updated_at = now() WHERE id = $1")
                .bind(workspace_id)
                .bind(value)
                .execute(&state.pg)
                .await?;
            changed.push("name");
        }
    }
    if let Some(plan) = request.plan.as_deref() {
        let value = canonical_plan(plan)?;
        if value != before.plan {
            sqlx::query("UPDATE workspaces SET plan = $2, updated_at = now() WHERE id = $1")
                .bind(workspace_id)
                .bind(&value)
                .execute(&state.pg)
                .await?;
            changed.push("plan");
        }
    }
    if let Some(deleted) = request.deleted {
        if deleted && before.deleted_at.is_none() {
            sqlx::query(
                "UPDATE workspaces SET deleted_at = now(), updated_at = now() WHERE id = $1",
            )
            .bind(workspace_id)
            .execute(&state.pg)
            .await?;
            changed.push("deleted");
        } else if !deleted && before.deleted_at.is_some() {
            sqlx::query(
                "UPDATE workspaces SET deleted_at = NULL, updated_at = now() WHERE id = $1",
            )
            .bind(workspace_id)
            .execute(&state.pg)
            .await?;
            changed.push("restored");
        }
    }
    if changed.is_empty() {
        return Ok(Json(into_workspace_response(before)));
    }
    let after = fetch_workspace(&state, workspace_id).await?;
    record_admin_audit(
        &state,
        "workspace.updated",
        "workspace",
        Some(workspace_id.to_string()),
        Some(after.name.clone()),
        clean_note(request.note),
        serde_json::json!({
            "changed": changed,
            "before": { "name": before.name, "plan": before.plan, "deleted": before.deleted_at.is_some() },
            "after": { "name": after.name, "plan": after.plan, "deleted": after.deleted_at.is_some() }
        }),
    )
    .await?;
    Ok(Json(into_workspace_response(after)))
}

pub async fn list_projects(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<ListProjectsQuery>,
) -> Result<Json<AppAdminProjectsResponse>, ApiError> {
    require_app_admin(&state, &headers).await?;
    let search = normalize_search(query.q);
    let status = normalize_project_status(query.status.as_deref())?;
    let limit = query.limit.unwrap_or(DEFAULT_LIMIT).clamp(1, MAX_LIMIT);
    let offset = query.offset.unwrap_or(0).max(0);
    let rows = sqlx::query_as::<_, ProjectRow>(
        r#"
        SELECT
            p.id, p.workspace_id, w.name AS workspace_name,
            p.name, p.description, p.created_at, p.updated_at,
            p.archived_at, p.deleted_at,
            COALESCE((SELECT COUNT(*) FROM project_members pm WHERE pm.project_id = p.id), 0) AS member_count,
            COALESCE((SELECT COUNT(*) FROM documents d WHERE d.project_id = p.id AND d.deleted_at IS NULL), 0) AS document_count,
            COALESCE((SELECT COUNT(*) FROM documents d WHERE d.project_id = p.id AND d.deleted_at IS NOT NULL), 0) AS trashed_document_count
        FROM projects p
        JOIN workspaces w ON w.id = p.workspace_id
        WHERE (
            $1::text IS NULL
            OR p.name ILIKE ('%' || $1::text || '%')
            OR COALESCE(p.description, '') ILIKE ('%' || $1::text || '%')
            OR w.name ILIKE ('%' || $1::text || '%')
            OR p.id::text = $1::text
        )
          AND (
            $2::text = 'all'
            OR ($2::text = 'active' AND p.deleted_at IS NULL AND p.archived_at IS NULL)
            OR ($2::text = 'archived' AND p.deleted_at IS NULL AND p.archived_at IS NOT NULL)
            OR ($2::text = 'deleted' AND p.deleted_at IS NOT NULL)
          )
          AND ($3::uuid IS NULL OR p.workspace_id = $3)
        ORDER BY p.deleted_at NULLS FIRST, p.archived_at NULLS FIRST, p.updated_at DESC, p.id DESC
        LIMIT $4 OFFSET $5
        "#,
    )
    .bind(search.as_deref())
    .bind(status.as_str())
    .bind(query.workspace_id)
    .bind(limit)
    .bind(offset)
    .fetch_all(&state.pg)
    .await?;
    let total = sqlx::query_scalar::<_, i64>(
        r#"
        SELECT COUNT(*)
        FROM projects p
        JOIN workspaces w ON w.id = p.workspace_id
        WHERE (
            $1::text IS NULL
            OR p.name ILIKE ('%' || $1::text || '%')
            OR COALESCE(p.description, '') ILIKE ('%' || $1::text || '%')
            OR w.name ILIKE ('%' || $1::text || '%')
            OR p.id::text = $1::text
        )
          AND (
            $2::text = 'all'
            OR ($2::text = 'active' AND p.deleted_at IS NULL AND p.archived_at IS NULL)
            OR ($2::text = 'archived' AND p.deleted_at IS NULL AND p.archived_at IS NOT NULL)
            OR ($2::text = 'deleted' AND p.deleted_at IS NOT NULL)
          )
          AND ($3::uuid IS NULL OR p.workspace_id = $3)
        "#,
    )
    .bind(search.as_deref())
    .bind(status.as_str())
    .bind(query.workspace_id)
    .fetch_one(&state.pg)
    .await?;
    Ok(Json(AppAdminProjectsResponse {
        projects: rows.into_iter().map(into_project_response).collect(),
        total,
        limit,
        offset,
    }))
}

pub async fn project_detail(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(project_id): Path<Uuid>,
) -> Result<Json<AppAdminProjectDetailResponse>, ApiError> {
    require_app_admin(&state, &headers).await?;
    let project = fetch_project(&state, project_id).await?;
    let members = sqlx::query_as::<_, ProjectMemberRow>(
        r#"
        SELECT
            u.id AS user_id, u.display_name, u.email::text AS email,
            pm.role, pm.added_at, u.disabled_at
        FROM project_members pm
        JOIN users u ON u.id = pm.user_id
        WHERE pm.project_id = $1
        ORDER BY
            CASE pm.role WHEN 'admin' THEN 0 WHEN 'editor' THEN 1 ELSE 2 END,
            lower(u.display_name), lower(u.email::text)
        LIMIT 250
        "#,
    )
    .bind(project_id)
    .fetch_all(&state.pg)
    .await?;
    let documents = sqlx::query_as::<_, ProjectDocumentRow>(
        r#"
        SELECT
            d.id, d.name, d.kind, d.owner_user_id,
            u.display_name AS owner_display_name,
            u.email::text AS owner_email,
            d.updated_at, d.deleted_at
        FROM documents d
        JOIN users u ON u.id = d.owner_user_id
        WHERE d.project_id = $1
        ORDER BY d.deleted_at NULLS FIRST, d.updated_at DESC
        LIMIT 250
        "#,
    )
    .bind(project_id)
    .fetch_all(&state.pg)
    .await?;
    Ok(Json(AppAdminProjectDetailResponse {
        project: into_project_response(project),
        members: members
            .into_iter()
            .map(|row| AppAdminProjectMember {
                user_id: row.user_id,
                display_name: row.display_name,
                email: row.email,
                role: row.role,
                added_at: row.added_at,
                disabled_at: row.disabled_at,
            })
            .collect(),
        documents: documents
            .into_iter()
            .map(|row| AppAdminProjectDocument {
                id: row.id,
                name: row.name,
                kind: row.kind,
                owner_user_id: row.owner_user_id,
                owner_display_name: row.owner_display_name,
                owner_email: row.owner_email,
                updated_at: row.updated_at,
                deleted_at: row.deleted_at,
            })
            .collect(),
    }))
}

pub async fn update_project(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(project_id): Path<Uuid>,
    Json(request): Json<AppAdminUpdateProjectRequest>,
) -> Result<Json<AppAdminProjectResponse>, ApiError> {
    require_app_admin(&state, &headers).await?;
    let before = fetch_project(&state, project_id).await?;
    let mut changed = Vec::new();
    if let Some(name) = request.name.as_deref() {
        let value = name.trim();
        if value.is_empty() {
            return Err(ApiError::BadRequest("project name cannot be empty".into()));
        }
        if value.chars().count() > 120 {
            return Err(ApiError::BadRequest(
                "project name cannot exceed 120 characters".into(),
            ));
        }
        if value != before.name {
            sqlx::query("UPDATE projects SET name = $2, updated_at = now() WHERE id = $1")
                .bind(project_id)
                .bind(value)
                .execute(&state.pg)
                .await?;
            changed.push("name");
        }
    }
    if let Some(description) = request.description.as_ref() {
        let value = description
            .as_deref()
            .map(str::trim)
            .filter(|entry| !entry.is_empty());
        if value.is_some_and(|entry| entry.chars().count() > 2_000) {
            return Err(ApiError::BadRequest(
                "project description cannot exceed 2000 characters".into(),
            ));
        }
        if value != before.description.as_deref() {
            sqlx::query("UPDATE projects SET description = $2, updated_at = now() WHERE id = $1")
                .bind(project_id)
                .bind(value)
                .execute(&state.pg)
                .await?;
            changed.push("description");
        }
    }
    if let Some(archived) = request.archived {
        if before.deleted_at.is_some() {
            return Err(ApiError::Conflict(
                "restore a deleted project before changing archive state".into(),
            ));
        }
        if archived && before.archived_at.is_none() {
            sqlx::query(
                "UPDATE projects SET archived_at = now(), updated_at = now() WHERE id = $1",
            )
            .bind(project_id)
            .execute(&state.pg)
            .await?;
            changed.push("archived");
        } else if !archived && before.archived_at.is_some() {
            sqlx::query("UPDATE projects SET archived_at = NULL, updated_at = now() WHERE id = $1")
                .bind(project_id)
                .execute(&state.pg)
                .await?;
            changed.push("unarchived");
        }
    }
    if let Some(deleted) = request.deleted {
        if deleted && before.deleted_at.is_none() {
            sqlx::query("UPDATE projects SET deleted_at = now(), updated_at = now() WHERE id = $1")
                .bind(project_id)
                .execute(&state.pg)
                .await?;
            changed.push("deleted");
        } else if !deleted && before.deleted_at.is_some() {
            sqlx::query("UPDATE projects SET deleted_at = NULL, updated_at = now() WHERE id = $1")
                .bind(project_id)
                .execute(&state.pg)
                .await?;
            changed.push("restored");
        }
    }
    if changed.is_empty() {
        return Ok(Json(into_project_response(before)));
    }
    let after = fetch_project(&state, project_id).await?;
    record_admin_audit(
        &state,
        "project.updated",
        "project",
        Some(project_id.to_string()),
        Some(after.name.clone()),
        clean_note(request.note),
        serde_json::json!({
            "changed": changed,
            "workspace_id": after.workspace_id,
            "before": {
                "name": before.name,
                "description": before.description,
                "archived": before.archived_at.is_some(),
                "deleted": before.deleted_at.is_some()
            },
            "after": {
                "name": after.name,
                "description": after.description,
                "archived": after.archived_at.is_some(),
                "deleted": after.deleted_at.is_some()
            }
        }),
    )
    .await?;
    Ok(Json(into_project_response(after)))
}

pub async fn list_documents(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<ListDocumentsQuery>,
) -> Result<Json<AppAdminDocumentsResponse>, ApiError> {
    require_app_admin(&state, &headers).await?;
    let search = normalize_search(query.q);
    let status = normalize_document_status(query.status.as_deref())?;
    let kind = normalize_document_kind(query.kind.as_deref())?;
    let limit = query.limit.unwrap_or(DEFAULT_LIMIT).clamp(1, MAX_LIMIT);
    let offset = query.offset.unwrap_or(0).max(0);
    let rows = sqlx::query_as::<_, DocumentRow>(
        r#"
        SELECT
            d.id, d.workspace_id, w.name AS workspace_name,
            d.project_id, p.name AS project_name, d.name,
            d.owner_user_id, u.display_name AS owner_display_name,
            u.email::text AS owner_email, d.kind, d.manifest_url,
            d.thumbnail_url, d.latest_update_seq, d.latest_snapshot_seq,
            d.created_at, d.updated_at, d.deleted_at
        FROM documents d
        JOIN workspaces w ON w.id = d.workspace_id
        JOIN users u ON u.id = d.owner_user_id
        LEFT JOIN projects p ON p.id = d.project_id
        WHERE (
            $1::text IS NULL
            OR d.name ILIKE ('%' || $1::text || '%')
            OR w.name ILIKE ('%' || $1::text || '%')
            OR u.email::text ILIKE ('%' || $1::text || '%')
            OR d.id::text = $1::text
        )
          AND (
            $2::text = 'all'
            OR ($2::text = 'live' AND d.deleted_at IS NULL)
            OR ($2::text = 'trashed' AND d.deleted_at IS NOT NULL)
          )
          AND ($3::text = 'all' OR d.kind = $3::text)
          AND ($4::uuid IS NULL OR d.workspace_id = $4)
          AND ($5::uuid IS NULL OR d.project_id = $5)
          AND ($6::uuid IS NULL OR d.owner_user_id = $6)
        ORDER BY d.deleted_at NULLS FIRST, d.updated_at DESC, d.id DESC
        LIMIT $7 OFFSET $8
        "#,
    )
    .bind(search.as_deref())
    .bind(status.as_str())
    .bind(kind.as_str())
    .bind(query.workspace_id)
    .bind(query.project_id)
    .bind(query.owner_id)
    .bind(limit)
    .bind(offset)
    .fetch_all(&state.pg)
    .await?;
    let total = sqlx::query_scalar::<_, i64>(
        r#"
        SELECT COUNT(*)
        FROM documents d
        JOIN workspaces w ON w.id = d.workspace_id
        JOIN users u ON u.id = d.owner_user_id
        WHERE (
            $1::text IS NULL
            OR d.name ILIKE ('%' || $1::text || '%')
            OR w.name ILIKE ('%' || $1::text || '%')
            OR u.email::text ILIKE ('%' || $1::text || '%')
            OR d.id::text = $1::text
        )
          AND (
            $2::text = 'all'
            OR ($2::text = 'live' AND d.deleted_at IS NULL)
            OR ($2::text = 'trashed' AND d.deleted_at IS NOT NULL)
          )
          AND ($3::text = 'all' OR d.kind = $3::text)
          AND ($4::uuid IS NULL OR d.workspace_id = $4)
          AND ($5::uuid IS NULL OR d.project_id = $5)
          AND ($6::uuid IS NULL OR d.owner_user_id = $6)
        "#,
    )
    .bind(search.as_deref())
    .bind(status.as_str())
    .bind(kind.as_str())
    .bind(query.workspace_id)
    .bind(query.project_id)
    .bind(query.owner_id)
    .fetch_one(&state.pg)
    .await?;
    Ok(Json(AppAdminDocumentsResponse {
        documents: rows.into_iter().map(into_document_response).collect(),
        total,
        limit,
        offset,
    }))
}

pub async fn update_document(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(document_id): Path<Uuid>,
    Json(request): Json<AppAdminUpdateDocumentRequest>,
) -> Result<Json<AppAdminDocumentResponse>, ApiError> {
    require_app_admin(&state, &headers).await?;
    let before = fetch_document(&state, document_id).await?;
    let mut changed = Vec::new();
    if let Some(name) = request.name.as_deref() {
        let value = name.trim();
        if value.is_empty() {
            return Err(ApiError::BadRequest("document name cannot be empty".into()));
        }
        if value.chars().count() > 200 {
            return Err(ApiError::BadRequest(
                "document name cannot exceed 200 characters".into(),
            ));
        }
        if value != before.name {
            sqlx::query("UPDATE documents SET name = $2, updated_at = now() WHERE id = $1")
                .bind(document_id)
                .bind(value)
                .execute(&state.pg)
                .await?;
            changed.push("name");
        }
    }
    if let Some(deleted) = request.deleted {
        if deleted && before.deleted_at.is_none() {
            sqlx::query(
                "UPDATE documents SET deleted_at = now(), updated_at = now() WHERE id = $1",
            )
            .bind(document_id)
            .execute(&state.pg)
            .await?;
            changed.push("trashed");
        } else if !deleted && before.deleted_at.is_some() {
            sqlx::query("UPDATE documents SET deleted_at = NULL, updated_at = now() WHERE id = $1")
                .bind(document_id)
                .execute(&state.pg)
                .await?;
            changed.push("restored");
        }
    }
    if changed.is_empty() {
        return Ok(Json(into_document_response(before)));
    }
    let after = fetch_document(&state, document_id).await?;
    record_admin_audit(
        &state,
        "document.updated",
        "document",
        Some(document_id.to_string()),
        Some(after.name.clone()),
        clean_note(request.note),
        serde_json::json!({
            "changed": changed,
            "workspace_id": after.workspace_id,
            "before": { "name": before.name, "deleted": before.deleted_at.is_some() },
            "after": { "name": after.name, "deleted": after.deleted_at.is_some() }
        }),
    )
    .await?;
    Ok(Json(into_document_response(after)))
}

pub async fn list_jobs(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<ListJobsQuery>,
) -> Result<Json<AppAdminJobsResponse>, ApiError> {
    require_app_admin(&state, &headers).await?;
    let search = normalize_search(query.q);
    let status = normalize_job_status(query.status.as_deref())?;
    let kind = normalize_job_kind(query.kind.as_deref())?;
    let limit = query.limit.unwrap_or(DEFAULT_LIMIT).clamp(1, MAX_LIMIT);
    let offset = query.offset.unwrap_or(0).max(0);
    let rows = sqlx::query_as::<_, JobRow>(
        r#"
        SELECT
            j.id, j.kind, j.workspace_id,
            COALESCE(w.name, 'Removed workspace') AS workspace_name,
            j.document_id, d.name AS document_name,
            j.status, j.attempts, j.started_at, j.finished_at,
            j.error, j.result
        FROM job_executions j
        LEFT JOIN workspaces w ON w.id = j.workspace_id
        LEFT JOIN documents d ON d.id = j.document_id
        WHERE (
            $1::text IS NULL
            OR j.id::text = $1::text
            OR COALESCE(w.name, '') ILIKE ('%' || $1::text || '%')
            OR COALESCE(d.name, '') ILIKE ('%' || $1::text || '%')
            OR COALESCE(j.error, '') ILIKE ('%' || $1::text || '%')
        )
          AND ($2::text = 'all' OR j.status = $2::text)
          AND ($3::text = 'all' OR j.kind = $3::text)
          AND ($4::uuid IS NULL OR j.workspace_id = $4)
        ORDER BY j.started_at DESC, j.id DESC
        LIMIT $5 OFFSET $6
        "#,
    )
    .bind(search.as_deref())
    .bind(status.as_str())
    .bind(kind.as_str())
    .bind(query.workspace_id)
    .bind(limit)
    .bind(offset)
    .fetch_all(&state.pg)
    .await?;
    let total = sqlx::query_scalar::<_, i64>(
        r#"
        SELECT COUNT(*)
        FROM job_executions j
        LEFT JOIN workspaces w ON w.id = j.workspace_id
        LEFT JOIN documents d ON d.id = j.document_id
        WHERE (
            $1::text IS NULL
            OR j.id::text = $1::text
            OR COALESCE(w.name, '') ILIKE ('%' || $1::text || '%')
            OR COALESCE(d.name, '') ILIKE ('%' || $1::text || '%')
            OR COALESCE(j.error, '') ILIKE ('%' || $1::text || '%')
        )
          AND ($2::text = 'all' OR j.status = $2::text)
          AND ($3::text = 'all' OR j.kind = $3::text)
          AND ($4::uuid IS NULL OR j.workspace_id = $4)
        "#,
    )
    .bind(search.as_deref())
    .bind(status.as_str())
    .bind(kind.as_str())
    .bind(query.workspace_id)
    .fetch_one(&state.pg)
    .await?;
    Ok(Json(AppAdminJobsResponse {
        jobs: rows.into_iter().map(into_job_response).collect(),
        total,
        limit,
        offset,
    }))
}

pub async fn delete_job(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(job_id): Path<Uuid>,
) -> Result<Json<AppAdminOperationResponse>, ApiError> {
    require_app_admin(&state, &headers).await?;
    let job = fetch_job(&state, job_id).await?;
    if job.status == "in_progress" {
        return Err(ApiError::Conflict(
            "in-progress jobs cannot be deleted".into(),
        ));
    }
    let deleted = sqlx::query("DELETE FROM job_executions WHERE id = $1")
        .bind(job_id)
        .execute(&state.pg)
        .await?
        .rows_affected() as i64;
    record_admin_audit(
        &state,
        "job.record_deleted",
        "job",
        Some(job_id.to_string()),
        Some(format!("{} · {}", job.kind, job.status)),
        job.error.clone(),
        serde_json::json!({
            "workspace_id": job.workspace_id,
            "document_id": job.document_id,
            "attempts": job.attempts
        }),
    )
    .await?;
    Ok(Json(AppAdminOperationResponse {
        ok: true,
        message: format!("Deleted job record {job_id}."),
        affected: deleted,
    }))
}

pub async fn list_access(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<ListAccessQuery>,
) -> Result<Json<AppAdminAccessResponse>, ApiError> {
    require_app_admin(&state, &headers).await?;
    let search = normalize_search(query.q);
    let kind = normalize_access_kind(query.kind.as_deref())?;
    let status = normalize_access_status(query.status.as_deref())?;
    let limit = query.limit.unwrap_or(DEFAULT_LIMIT).clamp(1, MAX_LIMIT);
    let offset = query.offset.unwrap_or(0).max(0);
    let rows = sqlx::query_as::<_, AccessRow>(
        r#"
        WITH access_items AS (
            SELECT
                i.id,
                'workspace_invite'::text AS kind,
                CASE
                    WHEN i.accepted_at IS NOT NULL THEN 'accepted'
                    WHEN i.cancelled_at IS NOT NULL THEN 'cancelled'
                    WHEN i.expires_at <= now() THEN 'expired'
                    ELSE 'pending'
                END::text AS status,
                i.workspace_id,
                w.name AS workspace_name,
                i.email::text AS email,
                NULL::text AS display_name,
                NULL::uuid AS user_id,
                i.role::text AS role,
                NULL::text AS current_role,
                NULL::text AS source,
                NULL::text AS note,
                i.invited_by AS invited_by_id,
                inviter.display_name || ' <' || inviter.email::text || '>' AS invited_by_label,
                i.token_prefix,
                i.created_at,
                i.expires_at,
                COALESCE(i.accepted_at, i.cancelled_at) AS decided_at,
                CASE
                    WHEN accepter.id IS NULL THEN NULL
                    ELSE accepter.display_name || ' <' || accepter.email::text || '>'
                END AS decided_by_label
            FROM workspace_invites i
            JOIN workspaces w ON w.id = i.workspace_id
            JOIN users inviter ON inviter.id = i.invited_by
            LEFT JOIN users accepter ON accepter.id = i.accepted_by

            UNION ALL

            SELECT
                sr.id,
                'seat_request'::text AS kind,
                CASE
                    WHEN sr.status = 'pending' AND sr.expires_at <= now() THEN 'expired'
                    ELSE sr.status
                END::text AS status,
                sr.workspace_id,
                w.name AS workspace_name,
                u.email::text AS email,
                u.display_name AS display_name,
                sr.user_id,
                sr.requested_role::text AS role,
                COALESCE(wm.role, 'viewer')::text AS current_role,
                sr.source::text AS source,
                sr.note,
                NULL::uuid AS invited_by_id,
                NULL::text AS invited_by_label,
                NULL::text AS token_prefix,
                sr.created_at,
                sr.expires_at,
                sr.decided_at,
                CASE
                    WHEN decider.id IS NULL THEN NULL
                    ELSE decider.display_name || ' <' || decider.email::text || '>'
                END AS decided_by_label
            FROM seat_requests sr
            JOIN workspaces w ON w.id = sr.workspace_id
            JOIN users u ON u.id = sr.user_id
            LEFT JOIN workspace_members wm
                   ON wm.workspace_id = sr.workspace_id AND wm.user_id = sr.user_id
            LEFT JOIN users decider ON decider.id = sr.decided_by
        )
        SELECT *
        FROM access_items
        WHERE (
            $1::text IS NULL
            OR email ILIKE ('%' || $1::text || '%')
            OR COALESCE(display_name, '') ILIKE ('%' || $1::text || '%')
            OR workspace_name ILIKE ('%' || $1::text || '%')
            OR COALESCE(token_prefix, '') ILIKE ('%' || $1::text || '%')
            OR id::text = $1::text
        )
          AND ($2::text = 'all' OR kind = $2::text)
          AND ($3::text = 'all' OR status = $3::text)
          AND ($4::uuid IS NULL OR workspace_id = $4)
        ORDER BY
            CASE status WHEN 'pending' THEN 0 WHEN 'expired' THEN 1 ELSE 2 END,
            created_at DESC,
            id DESC
        LIMIT $5 OFFSET $6
        "#,
    )
    .bind(search.as_deref())
    .bind(kind.as_str())
    .bind(status.as_str())
    .bind(query.workspace_id)
    .bind(limit)
    .bind(offset)
    .fetch_all(&state.pg)
    .await?;
    let total = sqlx::query_scalar::<_, i64>(
        r#"
        WITH access_items AS (
            SELECT
                i.id,
                'workspace_invite'::text AS kind,
                CASE
                    WHEN i.accepted_at IS NOT NULL THEN 'accepted'
                    WHEN i.cancelled_at IS NOT NULL THEN 'cancelled'
                    WHEN i.expires_at <= now() THEN 'expired'
                    ELSE 'pending'
                END::text AS status,
                i.workspace_id,
                w.name AS workspace_name,
                i.email::text AS email,
                NULL::text AS display_name,
                i.token_prefix
            FROM workspace_invites i
            JOIN workspaces w ON w.id = i.workspace_id

            UNION ALL

            SELECT
                sr.id,
                'seat_request'::text AS kind,
                CASE
                    WHEN sr.status = 'pending' AND sr.expires_at <= now() THEN 'expired'
                    ELSE sr.status
                END::text AS status,
                sr.workspace_id,
                w.name AS workspace_name,
                u.email::text AS email,
                u.display_name AS display_name,
                NULL::text AS token_prefix
            FROM seat_requests sr
            JOIN workspaces w ON w.id = sr.workspace_id
            JOIN users u ON u.id = sr.user_id
        )
        SELECT COUNT(*)
        FROM access_items
        WHERE (
            $1::text IS NULL
            OR email ILIKE ('%' || $1::text || '%')
            OR COALESCE(display_name, '') ILIKE ('%' || $1::text || '%')
            OR workspace_name ILIKE ('%' || $1::text || '%')
            OR COALESCE(token_prefix, '') ILIKE ('%' || $1::text || '%')
            OR id::text = $1::text
        )
          AND ($2::text = 'all' OR kind = $2::text)
          AND ($3::text = 'all' OR status = $3::text)
          AND ($4::uuid IS NULL OR workspace_id = $4)
        "#,
    )
    .bind(search.as_deref())
    .bind(kind.as_str())
    .bind(status.as_str())
    .bind(query.workspace_id)
    .fetch_one(&state.pg)
    .await?;
    let stats = sqlx::query(
        r#"
        SELECT
            (
                SELECT COUNT(*)
                FROM workspace_invites
                WHERE accepted_at IS NULL AND cancelled_at IS NULL AND expires_at > now()
            ) AS pending_invites,
            (
                SELECT COUNT(*)
                FROM seat_requests
                WHERE status = 'pending' AND expires_at > now()
            ) AS pending_seat_requests,
            (
                (SELECT COUNT(*) FROM workspace_invites
                 WHERE accepted_at IS NULL AND cancelled_at IS NULL AND expires_at <= now())
                +
                (SELECT COUNT(*) FROM seat_requests
                 WHERE status = 'expired' OR (status = 'pending' AND expires_at <= now()))
            ) AS expired_requests
        "#,
    )
    .fetch_one(&state.pg)
    .await?;
    Ok(Json(AppAdminAccessResponse {
        items: rows.into_iter().map(into_access_response).collect(),
        total,
        limit,
        offset,
        pending_invites: stats.try_get("pending_invites")?,
        pending_seat_requests: stats.try_get("pending_seat_requests")?,
        expired_requests: stats.try_get("expired_requests")?,
    }))
}

pub async fn cancel_invite(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(invite_id): Path<Uuid>,
    Json(request): Json<AppAdminCancelInviteRequest>,
) -> Result<Json<AppAdminOperationResponse>, ApiError> {
    require_app_admin(&state, &headers).await?;
    let invite = sqlx::query(
        r#"
        SELECT i.id, i.workspace_id, w.name AS workspace_name,
               i.email::text AS email, i.role, i.token_prefix,
               i.expires_at, i.accepted_at, i.cancelled_at
        FROM workspace_invites i
        JOIN workspaces w ON w.id = i.workspace_id
        WHERE i.id = $1
        "#,
    )
    .bind(invite_id)
    .fetch_optional(&state.pg)
    .await?
    .ok_or(ApiError::NotFound)?;
    let email: String = invite.try_get("email")?;
    require_confirmation(&request.confirmation, &email)?;
    let accepted_at: Option<DateTime<Utc>> = invite.try_get("accepted_at")?;
    let cancelled_at: Option<DateTime<Utc>> = invite.try_get("cancelled_at")?;
    let expires_at: DateTime<Utc> = invite.try_get("expires_at")?;
    if accepted_at.is_some() {
        return Err(ApiError::Conflict(
            "accepted invites cannot be cancelled".into(),
        ));
    }
    if cancelled_at.is_some() {
        return Err(ApiError::Conflict(
            "this invite has already been cancelled".into(),
        ));
    }
    if expires_at <= Utc::now() {
        return Err(ApiError::Conflict(
            "expired invites do not need cancellation".into(),
        ));
    }
    let affected = sqlx::query(
        r#"
        UPDATE workspace_invites
        SET cancelled_at = now()
        WHERE id = $1
          AND accepted_at IS NULL
          AND cancelled_at IS NULL
          AND expires_at > now()
        "#,
    )
    .bind(invite_id)
    .execute(&state.pg)
    .await?
    .rows_affected() as i64;
    if affected == 0 {
        return Err(ApiError::Conflict(
            "invite changed before it could be cancelled".into(),
        ));
    }
    let workspace_id: Uuid = invite.try_get("workspace_id")?;
    let workspace_name: String = invite.try_get("workspace_name")?;
    let role: String = invite.try_get("role")?;
    let token_prefix: String = invite.try_get("token_prefix")?;
    record_admin_audit(
        &state,
        "access.workspace_invite_cancelled",
        "workspace_invite",
        Some(invite_id.to_string()),
        Some(format!("{email} · {workspace_name}")),
        clean_note(request.note),
        serde_json::json!({
            "workspace_id": workspace_id,
            "workspace_name": workspace_name,
            "email": email,
            "role": role,
            "token_prefix": token_prefix
        }),
    )
    .await?;
    Ok(Json(AppAdminOperationResponse {
        ok: true,
        message: format!("Cancelled the pending invite for {email}."),
        affected,
    }))
}

pub async fn decide_seat_request(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(request_id): Path<Uuid>,
    Json(request): Json<AppAdminDecideSeatRequest>,
) -> Result<Json<AppAdminOperationResponse>, ApiError> {
    require_app_admin(&state, &headers).await?;
    let decision = match request.action.trim().to_ascii_lowercase().as_str() {
        "approve" => "approved",
        "deny" => "denied",
        _ => {
            return Err(ApiError::BadRequest(
                "action must be approve or deny".into(),
            ));
        }
    };
    let mut tx = state.pg.begin().await?;
    let seat = sqlx::query_as::<_, SeatDecisionRow>(
        r#"
        SELECT
            sr.id, sr.workspace_id, w.name AS workspace_name,
            sr.user_id, u.email::text AS user_email,
            u.display_name AS user_display_name,
            sr.requested_role,
            COALESCE(wm.role, 'viewer') AS current_role,
            sr.source, sr.note AS request_note,
            sr.status, sr.expires_at
        FROM seat_requests sr
        JOIN workspaces w ON w.id = sr.workspace_id
        JOIN users u ON u.id = sr.user_id
        LEFT JOIN workspace_members wm
               ON wm.workspace_id = sr.workspace_id AND wm.user_id = sr.user_id
        WHERE sr.id = $1
        FOR UPDATE OF sr
        "#,
    )
    .bind(request_id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(ApiError::NotFound)?;
    require_confirmation(&request.confirmation, &seat.user_email)?;
    if seat.status != "pending" {
        return Err(ApiError::Conflict(format!(
            "seat request is already {}",
            seat.status
        )));
    }
    if seat.expires_at <= Utc::now() {
        return Err(ApiError::Conflict("seat request has expired".into()));
    }
    sqlx::query(
        "UPDATE seat_requests SET status = $2, decided_at = now(), decided_by = NULL WHERE id = $1",
    )
    .bind(request_id)
    .bind(decision)
    .execute(&mut *tx)
    .await?;
    if decision == "approved" {
        sqlx::query(
            r#"
            INSERT INTO workspace_members (workspace_id, user_id, role)
            VALUES ($1, $2, $3)
            ON CONFLICT (workspace_id, user_id)
            DO UPDATE SET role = EXCLUDED.role
            WHERE workspace_members.role <> 'owner'
            "#,
        )
        .bind(seat.workspace_id)
        .bind(seat.user_id)
        .bind(&seat.requested_role)
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;
    if decision == "approved"
        && seat.current_role != "owner"
        && seat.current_role != seat.requested_role
    {
        // Product-admin authentication is not tied to a product user UUID.
        // A nil actor explicitly marks the system control-plane origin while
        // preserving the stable MemberEvent payload shape.
        crate::members::publish_member_event(
            &state,
            "role_changed",
            seat.workspace_id,
            seat.user_id,
            Some(&seat.requested_role),
            Uuid::nil(),
        )
        .await;
    }
    if let Err(error) = crate::notifications::notify_system_seat_request_decision(
        &state,
        seat.user_id,
        seat.workspace_id,
        &seat.workspace_name,
        &seat.requested_role,
        decision == "approved",
    )
    .await
    {
        tracing::warn!(%error, "product-admin seat decision notification failed");
    }
    let action = if decision == "approved" {
        "access.seat_request_approved"
    } else {
        "access.seat_request_denied"
    };
    record_admin_audit(
        &state,
        action,
        "seat_request",
        Some(seat.id.to_string()),
        Some(format!(
            "{} <{}> · {}",
            seat.user_display_name, seat.user_email, seat.workspace_name
        )),
        clean_note(request.note),
        serde_json::json!({
            "workspace_id": seat.workspace_id,
            "workspace_name": seat.workspace_name,
            "user_id": seat.user_id,
            "user_email": seat.user_email,
            "current_role": seat.current_role,
            "requested_role": seat.requested_role,
            "source": seat.source,
            "request_note": seat.request_note,
            "decision": decision,
            "actor_user_id": null
        }),
    )
    .await?;
    Ok(Json(AppAdminOperationResponse {
        ok: true,
        message: format!(
            "{} {} access for {}.",
            if decision == "approved" {
                "Approved"
            } else {
                "Denied"
            },
            seat.requested_role,
            seat.user_email
        ),
        affected: 1,
    }))
}

pub async fn list_audit(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<ListAuditQuery>,
) -> Result<Json<AppAdminAuditResponse>, ApiError> {
    require_app_admin(&state, &headers).await?;
    let search = normalize_search(query.q);
    let action = normalize_optional_filter(query.action);
    let target_type = normalize_optional_filter(query.target_type);
    let limit = query.limit.unwrap_or(DEFAULT_LIMIT).clamp(1, MAX_LIMIT);
    let offset = query.offset.unwrap_or(0).max(0);
    let rows = load_audit_rows(
        &state,
        search.as_deref(),
        action.as_deref(),
        target_type.as_deref(),
        limit,
        offset,
    )
    .await?;
    let total = sqlx::query_scalar::<_, i64>(
        r#"
        SELECT COUNT(*)
        FROM app_admin_audit_log
        WHERE (
            $1::text IS NULL
            OR action ILIKE ('%' || $1::text || '%')
            OR target_type ILIKE ('%' || $1::text || '%')
            OR COALESCE(target_label, '') ILIKE ('%' || $1::text || '%')
            OR COALESCE(note, '') ILIKE ('%' || $1::text || '%')
        )
          AND ($2::text IS NULL OR action = $2::text)
          AND ($3::text IS NULL OR target_type = $3::text)
        "#,
    )
    .bind(search.as_deref())
    .bind(action.as_deref())
    .bind(target_type.as_deref())
    .fetch_one(&state.pg)
    .await?;
    Ok(Json(AppAdminAuditResponse {
        entries: rows.into_iter().map(into_audit_response).collect(),
        total,
        limit,
        offset,
    }))
}

pub async fn clear_rate_limits(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<AppAdminSecurityActionRequest>,
) -> Result<Json<AppAdminOperationResponse>, ApiError> {
    require_app_admin(&state, &headers).await?;
    require_confirmation(&request.confirmation, "CLEAR RATE LIMITS")?;
    let affected = delete_redis_patterns(
        &state,
        &[
            "rl.*",
            "auth.phone_otp.resend:*",
            "app_admin:telegram_resend:*",
        ],
    )
    .await?;
    record_admin_audit(
        &state,
        "security.rate_limits_cleared",
        "security",
        Some("rate-limits".into()),
        Some("Authentication rate limits".into()),
        clean_note(request.note),
        serde_json::json!({ "affected": affected }),
    )
    .await?;
    Ok(Json(AppAdminOperationResponse {
        ok: true,
        message: format!("Cleared {affected} rate-limit and resend-cooldown key(s)."),
        affected,
    }))
}

pub async fn revoke_all_user_sessions(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<AppAdminSecurityActionRequest>,
) -> Result<Json<AppAdminOperationResponse>, ApiError> {
    require_app_admin(&state, &headers).await?;
    require_confirmation(&request.confirmation, "REVOKE USER SESSIONS")?;
    let affected = delete_redis_patterns(&state, &["sess:*"]).await?;
    let _ = delete_redis_patterns(&state, &["user_sess_idx:*"]).await?;
    let _ = sqlx::query("DELETE FROM sessions")
        .execute(&state.pg)
        .await?;
    record_admin_audit(
        &state,
        "security.user_sessions_revoked",
        "security",
        Some("all-user-sessions".into()),
        Some("All application user sessions".into()),
        clean_note(request.note),
        serde_json::json!({ "affected": affected }),
    )
    .await?;
    Ok(Json(AppAdminOperationResponse {
        ok: true,
        message: format!("Revoked {affected} active application session(s)."),
        affected,
    }))
}

pub async fn revoke_other_admin_sessions(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<AppAdminSecurityActionRequest>,
) -> Result<Json<AppAdminOperationResponse>, ApiError> {
    require_app_admin(&state, &headers).await?;
    require_confirmation(&request.confirmation, "REVOKE ADMIN SESSIONS")?;
    let current_key = current_admin_session_key(&headers)?;
    let affected =
        delete_redis_patterns_except(&state, &["app_admin:session:*"], Some(&current_key)).await?;
    record_admin_audit(
        &state,
        "security.admin_sessions_revoked",
        "security",
        Some("other-admin-sessions".into()),
        Some("Other product-admin sessions".into()),
        clean_note(request.note),
        serde_json::json!({ "affected": affected }),
    )
    .await?;
    Ok(Json(AppAdminOperationResponse {
        ok: true,
        message: format!("Revoked {affected} other product-admin session(s)."),
        affected,
    }))
}

pub async fn test_telegram(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<AppAdminSecurityActionRequest>,
) -> Result<Json<AppAdminOperationResponse>, ApiError> {
    require_app_admin(&state, &headers).await?;
    require_confirmation(&request.confirmation, "SEND TELEGRAM TEST")?;
    send_admin_telegram_notice(&format!(
        "✅ Figmig product-admin delivery test\n\nSent at {}.",
        Utc::now().to_rfc3339()
    ))
    .await?;
    record_admin_audit(
        &state,
        "security.telegram_test_sent",
        "security",
        Some("telegram".into()),
        Some("Telegram admin delivery".into()),
        clean_note(request.note),
        serde_json::json!({}),
    )
    .await?;
    Ok(Json(AppAdminOperationResponse {
        ok: true,
        message: "Telegram delivery test sent.".into(),
        affected: 1,
    }))
}

pub(crate) async fn record_admin_audit(
    state: &AppState,
    action: &str,
    target_type: &str,
    target_id: Option<String>,
    target_label: Option<String>,
    note: Option<String>,
    metadata: serde_json::Value,
) -> Result<(), ApiError> {
    sqlx::query(
        r#"
        INSERT INTO app_admin_audit_log
            (id, actor_label, action, target_type, target_id, target_label, note, metadata)
        VALUES
            (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7)
        "#,
    )
    .bind(admin_actor_label())
    .bind(action)
    .bind(target_type)
    .bind(target_id)
    .bind(target_label)
    .bind(note)
    .bind(metadata)
    .execute(&state.pg)
    .await?;
    Ok(())
}

async fn fetch_workspace(state: &AppState, id: Uuid) -> Result<WorkspaceRow, ApiError> {
    sqlx::query_as::<_, WorkspaceRow>(
        r#"
        SELECT
            w.id, w.name, w.plan, w.logo_url, w.organization_id,
            w.created_at, w.updated_at, w.deleted_at,
            COALESCE((SELECT COUNT(*) FROM workspace_members wm WHERE wm.workspace_id = w.id), 0) AS member_count,
            COALESCE((SELECT COUNT(*) FROM workspace_members wm WHERE wm.workspace_id = w.id AND wm.role = 'owner'), 0) AS owner_count,
            COALESCE((SELECT COUNT(*) FROM projects p WHERE p.workspace_id = w.id AND p.deleted_at IS NULL), 0) AS project_count,
            COALESCE((SELECT COUNT(*) FROM documents d WHERE d.workspace_id = w.id AND d.deleted_at IS NULL), 0) AS document_count,
            COALESCE((SELECT COUNT(*) FROM documents d WHERE d.workspace_id = w.id AND d.deleted_at IS NOT NULL), 0) AS trashed_document_count
        FROM workspaces w
        WHERE w.id = $1
        "#,
    )
    .bind(id)
    .fetch_optional(&state.pg)
    .await?
    .ok_or(ApiError::NotFound)
}

async fn fetch_organization(state: &AppState, id: Uuid) -> Result<OrganizationRow, ApiError> {
    sqlx::query_as::<_, OrganizationRow>(
        r#"
        SELECT
            o.id, o.name, o.slug, o.owner_user_id,
            u.display_name AS owner_display_name,
            u.email::text AS owner_email,
            o.created_at, o.updated_at, o.deleted_at,
            COALESCE((SELECT COUNT(*) FROM organization_members om WHERE om.organization_id = o.id), 0) AS member_count,
            COALESCE((SELECT COUNT(*) FROM organization_members om WHERE om.organization_id = o.id AND om.role IN ('owner', 'admin')), 0) AS admin_count,
            COALESCE((SELECT COUNT(*) FROM workspaces w WHERE w.organization_id = o.id AND w.deleted_at IS NULL), 0) AS workspace_count,
            COALESCE((
                SELECT COUNT(*)
                FROM projects p
                JOIN workspaces w ON w.id = p.workspace_id
                WHERE w.organization_id = o.id AND p.deleted_at IS NULL
            ), 0) AS project_count,
            COALESCE((
                SELECT COUNT(*)
                FROM documents d
                JOIN workspaces w ON w.id = d.workspace_id
                WHERE w.organization_id = o.id AND d.deleted_at IS NULL
            ), 0) AS document_count
        FROM organizations o
        JOIN users u ON u.id = o.owner_user_id
        WHERE o.id = $1
        "#,
    )
    .bind(id)
    .fetch_optional(&state.pg)
    .await?
    .ok_or(ApiError::NotFound)
}

async fn fetch_project(state: &AppState, id: Uuid) -> Result<ProjectRow, ApiError> {
    sqlx::query_as::<_, ProjectRow>(
        r#"
        SELECT
            p.id, p.workspace_id, w.name AS workspace_name,
            p.name, p.description, p.created_at, p.updated_at,
            p.archived_at, p.deleted_at,
            COALESCE((SELECT COUNT(*) FROM project_members pm WHERE pm.project_id = p.id), 0) AS member_count,
            COALESCE((SELECT COUNT(*) FROM documents d WHERE d.project_id = p.id AND d.deleted_at IS NULL), 0) AS document_count,
            COALESCE((SELECT COUNT(*) FROM documents d WHERE d.project_id = p.id AND d.deleted_at IS NOT NULL), 0) AS trashed_document_count
        FROM projects p
        JOIN workspaces w ON w.id = p.workspace_id
        WHERE p.id = $1
        "#,
    )
    .bind(id)
    .fetch_optional(&state.pg)
    .await?
    .ok_or(ApiError::NotFound)
}

async fn fetch_document(state: &AppState, id: Uuid) -> Result<DocumentRow, ApiError> {
    sqlx::query_as::<_, DocumentRow>(
        r#"
        SELECT
            d.id, d.workspace_id, w.name AS workspace_name,
            d.project_id, p.name AS project_name, d.name,
            d.owner_user_id, u.display_name AS owner_display_name,
            u.email::text AS owner_email, d.kind, d.manifest_url,
            d.thumbnail_url, d.latest_update_seq, d.latest_snapshot_seq,
            d.created_at, d.updated_at, d.deleted_at
        FROM documents d
        JOIN workspaces w ON w.id = d.workspace_id
        JOIN users u ON u.id = d.owner_user_id
        LEFT JOIN projects p ON p.id = d.project_id
        WHERE d.id = $1
        "#,
    )
    .bind(id)
    .fetch_optional(&state.pg)
    .await?
    .ok_or(ApiError::NotFound)
}

async fn fetch_job(state: &AppState, id: Uuid) -> Result<JobRow, ApiError> {
    sqlx::query_as::<_, JobRow>(
        r#"
        SELECT
            j.id, j.kind, j.workspace_id,
            COALESCE(w.name, 'Removed workspace') AS workspace_name,
            j.document_id, d.name AS document_name,
            j.status, j.attempts, j.started_at, j.finished_at,
            j.error, j.result
        FROM job_executions j
        LEFT JOIN workspaces w ON w.id = j.workspace_id
        LEFT JOIN documents d ON d.id = j.document_id
        WHERE j.id = $1
        "#,
    )
    .bind(id)
    .fetch_optional(&state.pg)
    .await?
    .ok_or(ApiError::NotFound)
}

async fn user_label(state: &AppState, id: Uuid) -> Result<String, ApiError> {
    sqlx::query_scalar::<_, String>(
        "SELECT display_name || ' <' || email::text || '>' FROM users WHERE id = $1",
    )
    .bind(id)
    .fetch_optional(&state.pg)
    .await?
    .ok_or(ApiError::NotFound)
}

async fn load_security_summary(state: &AppState) -> Result<AppAdminSecuritySummary, ApiError> {
    let row = sqlx::query(
        r#"
        SELECT
            COUNT(*) FILTER (WHERE totp_enabled_at IS NOT NULL) AS users_with_totp,
            COUNT(*) FILTER (WHERE phone_verified_at IS NOT NULL) AS users_with_verified_phone
        FROM users
        "#,
    )
    .fetch_one(&state.pg)
    .await?;
    let active_user_sessions = count_redis_patterns(state, &["sess:*"]).await?;
    let active_admin_sessions = count_redis_patterns(state, &["app_admin:session:*"]).await?;
    let rate_limit_keys = count_redis_patterns(
        state,
        &[
            "rl.*",
            "auth.phone_otp.resend:*",
            "app_admin:telegram_resend:*",
        ],
    )
    .await?;
    let bot = std::env::var("FIGMA_ADMIN_TELEGRAM_BOT_TOKEN").unwrap_or_default();
    let chat = std::env::var("FIGMA_ADMIN_TELEGRAM_CHAT_ID").unwrap_or_default();
    Ok(AppAdminSecuritySummary {
        active_user_sessions,
        active_admin_sessions,
        rate_limit_keys,
        users_with_totp: row.try_get("users_with_totp")?,
        users_with_verified_phone: row.try_get("users_with_verified_phone")?,
        telegram_configured: !bot.trim().is_empty() && !chat.trim().is_empty(),
        telegram_chat_id_masked: mask_identifier(&chat),
    })
}

async fn load_audit_rows(
    state: &AppState,
    search: Option<&str>,
    action: Option<&str>,
    target_type: Option<&str>,
    limit: i64,
    offset: i64,
) -> Result<Vec<AuditRow>, ApiError> {
    Ok(sqlx::query_as::<_, AuditRow>(
        r#"
        SELECT id, actor_label, action, target_type, target_id,
               target_label, note, metadata, created_at
        FROM app_admin_audit_log
        WHERE (
            $1::text IS NULL
            OR action ILIKE ('%' || $1::text || '%')
            OR target_type ILIKE ('%' || $1::text || '%')
            OR COALESCE(target_label, '') ILIKE ('%' || $1::text || '%')
            OR COALESCE(note, '') ILIKE ('%' || $1::text || '%')
        )
          AND ($2::text IS NULL OR action = $2::text)
          AND ($3::text IS NULL OR target_type = $3::text)
        ORDER BY created_at DESC, id DESC
        LIMIT $4 OFFSET $5
        "#,
    )
    .bind(search)
    .bind(action)
    .bind(target_type)
    .bind(limit)
    .bind(offset)
    .fetch_all(&state.pg)
    .await?)
}

async fn count_redis_patterns(state: &AppState, patterns: &[&str]) -> Result<i64, ApiError> {
    let mut conn = state
        .redis
        .get()
        .await
        .map_err(|error| ApiError::Internal(anyhow::anyhow!("redis pool: {error}")))?;
    let mut total = 0;
    for pattern in patterns {
        let mut cursor = 0u64;
        loop {
            let (next_cursor, keys): (u64, Vec<String>) = redis::cmd("SCAN")
                .arg(cursor)
                .arg("MATCH")
                .arg(pattern)
                .arg("COUNT")
                .arg(250)
                .query_async(&mut *conn)
                .await
                .map_err(|error| ApiError::Internal(anyhow::anyhow!("redis SCAN: {error}")))?;
            total += keys.len() as i64;
            if next_cursor == 0 {
                break;
            }
            cursor = next_cursor;
        }
    }
    Ok(total)
}

async fn delete_redis_patterns(state: &AppState, patterns: &[&str]) -> Result<i64, ApiError> {
    delete_redis_patterns_except(state, patterns, None).await
}

async fn delete_redis_patterns_except(
    state: &AppState,
    patterns: &[&str],
    preserved_key: Option<&str>,
) -> Result<i64, ApiError> {
    let mut conn = state
        .redis
        .get()
        .await
        .map_err(|error| ApiError::Internal(anyhow::anyhow!("redis pool: {error}")))?;
    let mut deleted = 0;
    for pattern in patterns {
        let mut cursor = 0u64;
        loop {
            let (next_cursor, keys): (u64, Vec<String>) = redis::cmd("SCAN")
                .arg(cursor)
                .arg("MATCH")
                .arg(pattern)
                .arg("COUNT")
                .arg(250)
                .query_async(&mut *conn)
                .await
                .map_err(|error| ApiError::Internal(anyhow::anyhow!("redis SCAN: {error}")))?;
            let removable: Vec<String> = keys
                .into_iter()
                .filter(|key| preserved_key != Some(key.as_str()))
                .collect();
            if !removable.is_empty() {
                let count: i64 = redis::cmd("DEL")
                    .arg(&removable)
                    .query_async(&mut *conn)
                    .await
                    .map_err(|error| ApiError::Internal(anyhow::anyhow!("redis DEL: {error}")))?;
                deleted += count;
            }
            if next_cursor == 0 {
                break;
            }
            cursor = next_cursor;
        }
    }
    Ok(deleted)
}

fn current_admin_session_key(headers: &HeaderMap) -> Result<String, ApiError> {
    let token = headers
        .get("x-figma-admin-session")
        .and_then(|value| value.to_str().ok())
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .ok_or(ApiError::MissingAuth)?;
    Ok(format!("app_admin:session:{}", sha256_hex(token)))
}

fn require_confirmation(value: &str, expected: &str) -> Result<(), ApiError> {
    if value.trim() == expected {
        Ok(())
    } else {
        Err(ApiError::BadRequest(format!(
            "confirmation must exactly match {expected}"
        )))
    }
}

fn normalize_workspace_status(value: Option<&str>) -> Result<String, ApiError> {
    normalize_enum(
        value,
        "all",
        &["all", "active", "deleted"],
        "workspace status",
    )
}

fn normalize_organization_status(value: Option<&str>) -> Result<String, ApiError> {
    normalize_enum(
        value,
        "all",
        &["all", "active", "deleted"],
        "organization status",
    )
}

fn normalize_project_status(value: Option<&str>) -> Result<String, ApiError> {
    normalize_enum(
        value,
        "all",
        &["all", "active", "archived", "deleted"],
        "project status",
    )
}

fn normalize_document_status(value: Option<&str>) -> Result<String, ApiError> {
    normalize_enum(value, "all", &["all", "live", "trashed"], "document status")
}

fn normalize_access_kind(value: Option<&str>) -> Result<String, ApiError> {
    normalize_enum(
        value,
        "all",
        &["all", "workspace_invite", "seat_request"],
        "access kind",
    )
}

fn normalize_access_status(value: Option<&str>) -> Result<String, ApiError> {
    normalize_enum(
        value,
        "all",
        &[
            "all",
            "pending",
            "accepted",
            "approved",
            "denied",
            "cancelled",
            "expired",
        ],
        "access status",
    )
}

fn normalize_document_kind(value: Option<&str>) -> Result<String, ApiError> {
    normalize_enum(value, "all", &["all", "design", "board"], "document kind")
}

fn normalize_job_status(value: Option<&str>) -> Result<String, ApiError> {
    normalize_enum(
        value,
        "all",
        &["all", "in_progress", "completed", "failed"],
        "job status",
    )
}

fn normalize_job_kind(value: Option<&str>) -> Result<String, ApiError> {
    normalize_enum(
        value,
        "all",
        &["all", "import", "export", "convert", "thumbnail"],
        "job kind",
    )
}

fn normalize_enum(
    value: Option<&str>,
    default: &str,
    allowed: &[&str],
    label: &str,
) -> Result<String, ApiError> {
    let normalized = value.unwrap_or(default).trim().to_ascii_lowercase();
    if allowed.contains(&normalized.as_str()) {
        Ok(normalized)
    } else {
        Err(ApiError::BadRequest(format!(
            "{label} must be one of {}",
            allowed.join(", ")
        )))
    }
}

fn canonical_plan(value: &str) -> Result<String, ApiError> {
    match value.trim().to_ascii_lowercase().as_str() {
        "free" => Ok("free".into()),
        "starter" => Ok("starter".into()),
        "pro" | "professional" => Ok("professional".into()),
        "team" | "org" | "organization" => Ok("team".into()),
        "enterprise" => Ok("enterprise".into()),
        _ => Err(ApiError::BadRequest(
            "plan must be one of free, starter, professional, team, enterprise".into(),
        )),
    }
}

fn canonical_organization_slug(value: &str) -> Result<String, ApiError> {
    let slug = value.trim().to_ascii_lowercase();
    if slug.is_empty() {
        return Err(ApiError::BadRequest(
            "organization slug cannot be empty".into(),
        ));
    }
    if slug.chars().count() > 60 {
        return Err(ApiError::BadRequest(
            "organization slug cannot exceed 60 characters".into(),
        ));
    }
    if !slug.chars().all(|character| {
        character.is_ascii_lowercase()
            || character.is_ascii_digit()
            || character == '-'
            || character == '_'
    }) {
        return Err(ApiError::BadRequest(
            "organization slug must use lowercase letters, numbers, hyphens, or underscores".into(),
        ));
    }
    Ok(slug)
}

fn organization_slug_error(error: sqlx::Error, slug: &str) -> ApiError {
    match &error {
        sqlx::Error::Database(database)
            if database.constraint() == Some("organizations_slug_key") =>
        {
            ApiError::Conflict(format!("organization slug '{slug}' is already in use"))
        }
        _ => ApiError::from(error),
    }
}

fn normalize_search(value: Option<String>) -> Option<String> {
    value
        .map(|entry| entry.trim().to_owned())
        .filter(|entry| !entry.is_empty())
}

fn normalize_optional_filter(value: Option<String>) -> Option<String> {
    value
        .map(|entry| entry.trim().to_ascii_lowercase())
        .filter(|entry| !entry.is_empty() && entry != "all")
}

fn clean_note(value: Option<String>) -> Option<String> {
    value
        .map(|entry| entry.trim().to_owned())
        .filter(|entry| !entry.is_empty())
        .map(|entry| entry.chars().take(500).collect())
}

fn admin_actor_label() -> String {
    let username = std::env::var("FIGMA_ADMIN_USERNAME").unwrap_or_else(|_| "product-admin".into());
    let email = std::env::var("FIGMA_ADMIN_EMAIL").unwrap_or_default();
    if email.trim().is_empty() {
        username
    } else {
        format!("{username} <{}>", email.trim())
    }
}

fn mask_identifier(value: &str) -> Option<String> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return None;
    }
    let chars: Vec<char> = trimmed.chars().collect();
    if chars.len() <= 6 {
        return Some("••••••".into());
    }
    Some(format!(
        "{}…{}",
        chars.iter().take(3).collect::<String>(),
        chars.iter().skip(chars.len() - 3).collect::<String>()
    ))
}

fn into_workspace_response(row: WorkspaceRow) -> AppAdminWorkspaceResponse {
    AppAdminWorkspaceResponse {
        id: row.id,
        name: row.name,
        plan: row.plan,
        logo_url: row.logo_url,
        organization_id: row.organization_id,
        created_at: row.created_at,
        updated_at: row.updated_at,
        deleted_at: row.deleted_at,
        member_count: row.member_count,
        owner_count: row.owner_count,
        project_count: row.project_count,
        document_count: row.document_count,
        trashed_document_count: row.trashed_document_count,
    }
}

fn into_organization_response(row: OrganizationRow) -> AppAdminOrganizationResponse {
    AppAdminOrganizationResponse {
        id: row.id,
        name: row.name,
        slug: row.slug,
        owner_user_id: row.owner_user_id,
        owner_display_name: row.owner_display_name,
        owner_email: row.owner_email,
        created_at: row.created_at,
        updated_at: row.updated_at,
        deleted_at: row.deleted_at,
        member_count: row.member_count,
        admin_count: row.admin_count,
        workspace_count: row.workspace_count,
        project_count: row.project_count,
        document_count: row.document_count,
    }
}

fn into_project_response(row: ProjectRow) -> AppAdminProjectResponse {
    AppAdminProjectResponse {
        id: row.id,
        workspace_id: row.workspace_id,
        workspace_name: row.workspace_name,
        name: row.name,
        description: row.description,
        created_at: row.created_at,
        updated_at: row.updated_at,
        archived_at: row.archived_at,
        deleted_at: row.deleted_at,
        member_count: row.member_count,
        document_count: row.document_count,
        trashed_document_count: row.trashed_document_count,
    }
}

fn into_document_response(row: DocumentRow) -> AppAdminDocumentResponse {
    AppAdminDocumentResponse {
        id: row.id,
        workspace_id: row.workspace_id,
        workspace_name: row.workspace_name,
        project_id: row.project_id,
        project_name: row.project_name,
        name: row.name,
        owner_user_id: row.owner_user_id,
        owner_display_name: row.owner_display_name,
        owner_email: row.owner_email,
        kind: row.kind,
        manifest_url: row.manifest_url,
        thumbnail_url: row.thumbnail_url,
        latest_update_seq: row.latest_update_seq,
        latest_snapshot_seq: row.latest_snapshot_seq,
        created_at: row.created_at,
        updated_at: row.updated_at,
        deleted_at: row.deleted_at,
    }
}

fn into_access_response(row: AccessRow) -> AppAdminAccessItemResponse {
    AppAdminAccessItemResponse {
        id: row.id,
        kind: row.kind,
        status: row.status,
        workspace_id: row.workspace_id,
        workspace_name: row.workspace_name,
        email: row.email,
        display_name: row.display_name,
        user_id: row.user_id,
        role: row.role,
        current_role: row.current_role,
        source: row.source,
        note: row.note,
        invited_by_id: row.invited_by_id,
        invited_by_label: row.invited_by_label,
        token_prefix: row.token_prefix,
        created_at: row.created_at,
        expires_at: row.expires_at,
        decided_at: row.decided_at,
        decided_by_label: row.decided_by_label,
    }
}

fn into_job_response(row: JobRow) -> AppAdminJobResponse {
    AppAdminJobResponse {
        id: row.id,
        kind: row.kind,
        workspace_id: row.workspace_id,
        workspace_name: row.workspace_name,
        document_id: row.document_id,
        document_name: row.document_name,
        status: row.status,
        attempts: row.attempts,
        started_at: row.started_at,
        finished_at: row.finished_at,
        error: row.error,
        result: row.result,
    }
}

fn into_audit_response(row: AuditRow) -> AppAdminAuditEntry {
    AppAdminAuditEntry {
        id: row.id,
        actor_label: row.actor_label,
        action: row.action,
        target_type: row.target_type,
        target_id: row.target_id,
        target_label: row.target_label,
        note: row.note,
        metadata: row.metadata,
        created_at: row.created_at,
    }
}

fn into_user_response(row: UserRow) -> AppAdminUserResponse {
    AppAdminUserResponse {
        id: row.id,
        email: row.email,
        display_name: row.display_name,
        avatar_url: row.avatar_url,
        created_at: row.created_at,
        role: row.role,
        last_seen_at: row.last_seen_at,
        disabled_at: row.disabled_at,
        disabled_reason: row.disabled_reason,
        phone_e164: row.phone_e164,
        phone_verified_at: row.phone_verified_at,
        totp_enabled_at: row.totp_enabled_at,
        workspace_count: row.workspace_count,
        document_count: row.document_count,
    }
}
