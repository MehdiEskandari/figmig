//! Workspace membership management.

use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::Json;
use chrono::{DateTime, Utc};
use figma_domain::tenancy::WorkspaceRole;
use figma_protocol::realtime::MemberEventPayload;
use figma_protocol::rest::{
    AddMemberRequest, InviteMemberRequest, MemberResponse, MembersListResponse, UpdateMemberRequest,
};
use serde::Deserialize;

use crate::cursor;
use crate::users;
use figma_storage::PgPool;
use uuid::Uuid;

use crate::audit;
use crate::error::ApiError;
use crate::middleware::AuthClaims;
use crate::permissions::{parse_workspace_role, require_workspace_role};
use crate::state::AppState;

/// Best-effort workspace-membership event fanout. The database row is
/// authoritative; a broker failure must not roll the committed membership
/// mutation back, but it is observable so operators can alert on stale live
/// authorization risk.
pub(crate) async fn publish_member_event(
    state: &AppState,
    kind: &str,
    workspace_id: Uuid,
    target_user_id: Uuid,
    role: Option<&str>,
    actor_user_id: Uuid,
) {
    match figma_storage::authz::bump_realtime_authz_epoch(
        &state.redis,
        workspace_id,
        target_user_id,
    )
    .await
    {
        Ok(_) => {
            figma_observability::audit::count_event("figma_realtime_authz_epoch_bumped_total");
            if let Err(error) = crate::realtime_event_outbox::acknowledge_authz_epoch_bump(
                &state.pg,
                workspace_id,
                target_user_id,
            )
            .await
            {
                tracing::warn!(
                    %error,
                    %workspace_id,
                    %target_user_id,
                    "record member-event fast-path epoch bump failed",
                );
            }
        }
        Err(error) => {
            tracing::error!(
                %error,
                kind,
                %workspace_id,
                %target_user_id,
                "realtime authz epoch bump failed; relying on live event invalidation",
            );
            figma_observability::audit::count_event("figma_realtime_authz_epoch_bump_failed_total");
        }
    }
    let Some(nats) = state.nats.as_ref() else {
        return;
    };
    let payload = MemberEventPayload {
        event_id: Uuid::now_v7(),
        kind: kind.to_owned(),
        workspace_id,
        user_id: target_user_id,
        role: role.map(str::to_owned),
        actor_user_id,
        at: Utc::now(),
    };
    let bytes = match serde_json::to_vec(&payload) {
        Ok(bytes) => bytes,
        Err(error) => {
            tracing::warn!(%error, kind, %workspace_id, %target_user_id, "member event JSON encode failed");
            figma_observability::audit::count_event_kind(
                "figma_member_event_publish_failed_total",
                "kind",
                kind.to_owned(),
            );
            return;
        }
    };
    let subject = format!("events.members.{workspace_id}");
    match figma_storage::collaboration_events::CollaborationEventBus::new(nats.clone())
        .publish(subject, bytes)
        .await
    {
        Ok(_) => figma_observability::audit::count_event_kind(
            "figma_member_event_published_total",
            "kind",
            kind.to_owned(),
        ),
        Err(error) => {
            tracing::warn!(%error, kind, %workspace_id, %target_user_id, "member event publish failed");
            figma_observability::audit::count_event_kind(
                "figma_member_event_publish_failed_total",
                "kind",
                kind.to_owned(),
            );
        }
    }
}

/// Query for `GET /v1/workspaces/:id/members`. Cursor pagination
/// lifts the implicit "everyone fits in one page" assumption from
/// the original handler — workspaces past ~200 members were
/// silently truncated before this change.
#[derive(Debug, Deserialize, Default)]
pub struct ListQuery {
    #[serde(default)]
    pub limit: Option<i64>,
    /// Opaque `base64url(<added_at>;<user_id>)` cursor. Ascending
    /// (oldest member first), so the next-page predicate is `>`
    /// rather than `<`. Bad cursors surface as 400.
    #[serde(default)]
    pub cursor: Option<String>,
}

pub async fn list_members(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(workspace_id): Path<Uuid>,
    Query(q): Query<ListQuery>,
) -> Result<Json<MembersListResponse>, ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Viewer).await?;
    let limit = cursor::clamp_limit(q.limit);
    let cursor = match q.cursor.as_deref() {
        Some(s) => Some(cursor::decode_cursor(s)?),
        None => None,
    };
    // Same +1 over-fetch trick as the other list handlers — gives
    // us a deterministic "more pages?" signal without a COUNT(*).
    let mut rows = repo::list(&state.pg, workspace_id, limit + 1, cursor).await?;
    let has_more = (rows.len() as i64) > limit;
    if has_more {
        rows.pop();
    }
    let next_cursor = if has_more {
        rows.last()
            .map(|row| cursor::encode_cursor(row.added_at, row.user_id))
    } else {
        None
    };
    let members = rows.into_iter().map(into_dto).collect();
    Ok(Json(MembersListResponse {
        members,
        next_cursor,
    }))
}

pub async fn add_member(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(workspace_id): Path<Uuid>,
    Json(req): Json<AddMemberRequest>,
) -> Result<(StatusCode, Json<MemberResponse>), ApiError> {
    let user_id = claims.user_id()?;
    crate::middleware::require_scope(&claims, "members:write")?;
    let actor_role =
        require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Admin).await?;
    let new_role = parse_workspace_role(&req.role)?;
    // Only owners can create other owners.
    if new_role == WorkspaceRole::Owner && actor_role < WorkspaceRole::Owner {
        return Err(ApiError::Forbidden);
    }
    // M14.10: only gate on net-new additions, not role-changes on
    // an existing member. The upsert below handles either case;
    // we look up the existing role first so a same-user PATCH-by-
    // POST doesn't burn one of the plan slots.
    let previous_role =
        crate::members::repo::find_role(&state.pg, workspace_id, req.user_id).await?;
    if previous_role.is_none() {
        crate::plan_limits::check_member_add(&state.pg, workspace_id).await?;
    }
    let row = repo::upsert(&state.pg, workspace_id, req.user_id, new_role).await?;

    if previous_role != Some(new_role) {
        publish_member_event(
            &state,
            if previous_role.is_some() {
                "role_changed"
            } else {
                "added"
            },
            workspace_id,
            req.user_id,
            Some(new_role.as_str()),
            user_id,
        )
        .await;
    }

    // M14.11: notify the added user. Best-effort; a missing
    // workspace row would already have errored on the role check
    // above. Skip when the actor is adding themselves (rare but
    // not impossible at insert time).
    if req.user_id != user_id {
        let ws = sqlx::query!(
            r#"SELECT name FROM workspaces WHERE id = $1 AND deleted_at IS NULL"#,
            workspace_id,
        )
        .fetch_optional(&state.pg)
        .await?;
        if let Some(ws) = ws {
            let _ = crate::notifications::notify_workspace_member_added(
                &state,
                req.user_id,
                user_id,
                workspace_id,
                &ws.name,
                new_role.as_str(),
            )
            .await;
        }
    }

    if let Err(e) = audit::record(
        &state.pg,
        state.nats.as_ref(),
        workspace_id,
        Some(user_id),
        "member.added",
        "member",
        Some(req.user_id),
        Some(&format!("role={}", new_role.as_str())),
    )
    .await
    {
        tracing::warn!(error = ?e, "audit log write failed");
    }

    Ok((StatusCode::CREATED, Json(into_dto(row))))
}

/// `POST /v1/workspaces/:id/invite` — email-first variant of
/// add_member. The admin UI calls this; the recipient flow has
/// two branches:
///
/// - email maps to an email-verified user → upsert the membership +
///   send a `workspace_member_added` notification (legacy
///   behavior; returns `InviteMemberResponse::Member`)
/// - email does not exist or is not verified → drop a pending row in
///   `workspace_invites` and return the one-time token URL the
///   admin can email out (`InviteMemberResponse::Pending`).
pub async fn invite_member(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(workspace_id): Path<Uuid>,
    Json(req): Json<InviteMemberRequest>,
) -> Result<(StatusCode, Json<figma_protocol::rest::InviteMemberResponse>), ApiError> {
    let user_id = claims.user_id()?;
    let actor_role =
        require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Admin).await?;
    let new_role = parse_workspace_role(&req.role)?;
    if new_role == WorkspaceRole::Owner && actor_role < WorkspaceRole::Owner {
        return Err(ApiError::Forbidden);
    }
    let email = req.email.trim();
    if email.is_empty() {
        return Err(ApiError::BadRequest("email is required".into()));
    }

    // Branch A: only a known, independently email-verified user may be added
    // immediately. Treating an unverified signup as the recipient would let an
    // attacker squat the target address before the invite is created.
    let candidate = users::find_by_email(&state.pg, email).await?;
    let verified_user = if let Some(user) = candidate {
        users::email_is_verified(&state.pg, user.id)
            .await?
            .then_some(user)
    } else {
        None
    };
    if let Some(user) = verified_user {
        let previous_role =
            crate::members::repo::find_role(&state.pg, workspace_id, user.id).await?;
        if previous_role.is_none() {
            crate::plan_limits::check_member_add(&state.pg, workspace_id).await?;
        }
        let row = repo::upsert(&state.pg, workspace_id, user.id, new_role).await?;

        if previous_role != Some(new_role) {
            publish_member_event(
                &state,
                if previous_role.is_some() {
                    "role_changed"
                } else {
                    "added"
                },
                workspace_id,
                user.id,
                Some(new_role.as_str()),
                user_id,
            )
            .await;
        }

        let ws = sqlx::query!(
            r#"SELECT name FROM workspaces WHERE id = $1 AND deleted_at IS NULL"#,
            workspace_id,
        )
        .fetch_optional(&state.pg)
        .await?;
        if let Some(ws) = ws {
            let _ = crate::notifications::notify_workspace_member_added(
                &state,
                user.id,
                user_id,
                workspace_id,
                &ws.name,
                new_role.as_str(),
            )
            .await;
        }

        if let Err(e) = audit::record(
            &state.pg,
            state.nats.as_ref(),
            workspace_id,
            Some(user_id),
            "member.invited",
            "member",
            Some(user.id),
            Some(&format!("email={},role={}", email, new_role.as_str())),
        )
        .await
        {
            tracing::warn!(error = ?e, "audit log write failed");
        }

        return Ok((
            StatusCode::CREATED,
            Json(figma_protocol::rest::InviteMemberResponse::Member(
                into_dto(row),
            )),
        ));
    }

    // Branch B: unregistered email → pending invite row.
    let pending =
        crate::invites::create_pending(&state, workspace_id, user_id, email, new_role).await?;

    if let Err(e) = audit::record(
        &state.pg,
        state.nats.as_ref(),
        workspace_id,
        Some(user_id),
        "member.invited",
        "member",
        None,
        Some(&format!("email={},role={}", email, new_role.as_str())),
    )
    .await
    {
        tracing::warn!(error = ?e, "audit log write failed");
    }

    Ok((
        StatusCode::CREATED,
        Json(figma_protocol::rest::InviteMemberResponse::Pending(pending)),
    ))
}

pub async fn update_member(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path((workspace_id, target_user_id)): Path<(Uuid, Uuid)>,
    Json(req): Json<UpdateMemberRequest>,
) -> Result<Json<MemberResponse>, ApiError> {
    let user_id = claims.user_id()?;
    let actor_role =
        require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Admin).await?;
    let new_role = parse_workspace_role(&req.role)?;
    if new_role == WorkspaceRole::Owner && actor_role < WorkspaceRole::Owner {
        return Err(ApiError::Forbidden);
    }
    // Existing target role guard: only owners can demote another owner.
    let existing = repo::find_role(&state.pg, workspace_id, target_user_id).await?;
    if let Some(existing_role) = existing {
        if existing_role == WorkspaceRole::Owner && actor_role < WorkspaceRole::Owner {
            return Err(ApiError::Forbidden);
        }
    } else {
        return Err(ApiError::NotFound);
    }
    let row = repo::upsert(&state.pg, workspace_id, target_user_id, new_role).await?;

    if existing != Some(new_role) {
        publish_member_event(
            &state,
            "role_changed",
            workspace_id,
            target_user_id,
            Some(new_role.as_str()),
            user_id,
        )
        .await;
    }

    if let Err(e) = audit::record(
        &state.pg,
        state.nats.as_ref(),
        workspace_id,
        Some(user_id),
        "member.role_changed",
        "member",
        Some(target_user_id),
        Some(&format!("role={}", new_role.as_str())),
    )
    .await
    {
        tracing::warn!(error = ?e, "audit log write failed");
    }

    Ok(Json(into_dto(row)))
}

pub async fn remove_member(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path((workspace_id, target_user_id)): Path<(Uuid, Uuid)>,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;
    let actor_role =
        require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Admin).await?;
    let existing = repo::find_role(&state.pg, workspace_id, target_user_id).await?;
    let Some(existing) = existing else {
        return Err(ApiError::NotFound);
    };
    // Owners can only be removed by another owner.
    if existing == WorkspaceRole::Owner && actor_role < WorkspaceRole::Owner {
        return Err(ApiError::Forbidden);
    }
    // Don't allow removing the last owner.
    if existing == WorkspaceRole::Owner {
        let owner_count = repo::owner_count(&state.pg, workspace_id).await?;
        if owner_count <= 1 {
            return Err(ApiError::Conflict(
                "cannot remove the last owner; transfer ownership first".into(),
            ));
        }
    }
    repo::remove(&state.pg, workspace_id, target_user_id).await?;

    publish_member_event(
        &state,
        "removed",
        workspace_id,
        target_user_id,
        None,
        user_id,
    )
    .await;

    if let Err(e) = audit::record(
        &state.pg,
        state.nats.as_ref(),
        workspace_id,
        Some(user_id),
        "member.removed",
        "member",
        Some(target_user_id),
        None,
    )
    .await
    {
        tracing::warn!(error = ?e, "audit log write failed");
    }

    Ok(StatusCode::NO_CONTENT)
}

// ── Repo ───────────────────────────────────────────────────────────────────

pub(crate) struct MemberRow {
    pub workspace_id: Uuid,
    pub user_id: Uuid,
    pub role: String,
    pub display_name: String,
    pub email: String,
    pub added_at: DateTime<Utc>,
    /// Latest session.created_at for the member's user. None when
    /// the user has never logged in since session tracking landed.
    pub last_active_at: Option<DateTime<Utc>>,
    /// `users.last_seen_at` — best-effort heartbeat updated by the
    /// auth middleware (throttled to once-per-minute-per-user).
    /// None until the user makes their first authenticated request
    /// after the column landed (M16 migration 0031).
    pub last_seen_at: Option<DateTime<Utc>>,
}

pub(crate) mod repo {
    use super::*;

    pub async fn list(
        pool: &PgPool,
        workspace_id: Uuid,
        limit: i64,
        cursor: Option<(DateTime<Utc>, Uuid)>,
    ) -> Result<Vec<MemberRow>, ApiError> {
        // last_active is the latest session.created_at for the
        // user — proxies "last logged in" so the admin People
        // table shows real activity instead of placeholders.
        //
        // Cursor pagination is ascending on (added_at, user_id),
        // so the next-page predicate uses `>` instead of the `<`
        // the documents / notifications endpoints use. Adding
        // `user_id` to the ORDER BY breaks ties deterministically
        // so the cursor walk never skips or repeats a row.
        let (cur_ts, cur_id) = match cursor {
            Some((ts, id)) => (Some(ts), Some(id)),
            None => (None, None),
        };
        Ok(sqlx::query_as!(
            MemberRow,
            r#"
            SELECT
                m.workspace_id,
                m.user_id,
                m.role,
                u.display_name,
                u.email::text AS "email!: String",
                m.added_at,
                (SELECT max(s.created_at) FROM sessions s
                 WHERE s.user_id = m.user_id)
                    AS "last_active_at?: chrono::DateTime<chrono::Utc>",
                u.last_seen_at AS "last_seen_at?: chrono::DateTime<chrono::Utc>"
            FROM workspace_members m
            JOIN users u ON u.id = m.user_id
            WHERE m.workspace_id = $1
              AND ($3::timestamptz IS NULL OR (m.added_at, m.user_id) > ($3, $4))
            ORDER BY m.added_at ASC, m.user_id ASC
            LIMIT $2
            "#,
            workspace_id,
            limit,
            cur_ts,
            cur_id,
        )
        .fetch_all(pool)
        .await?)
    }

    pub async fn upsert(
        pool: &PgPool,
        workspace_id: Uuid,
        user_id: Uuid,
        role: WorkspaceRole,
    ) -> Result<MemberRow, ApiError> {
        sqlx::query!(
            r#"
            INSERT INTO workspace_members (workspace_id, user_id, role)
            VALUES ($1, $2, $3)
            ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = EXCLUDED.role
            "#,
            workspace_id,
            user_id,
            role.as_str()
        )
        .execute(pool)
        .await?;
        let row = sqlx::query_as!(
            MemberRow,
            r#"
            SELECT
                m.workspace_id,
                m.user_id,
                m.role,
                u.display_name,
                u.email::text AS "email!: String",
                m.added_at,
                (SELECT max(s.created_at) FROM sessions s
                 WHERE s.user_id = m.user_id)
                    AS "last_active_at?: chrono::DateTime<chrono::Utc>",
                u.last_seen_at AS "last_seen_at?: chrono::DateTime<chrono::Utc>"
            FROM workspace_members m
            JOIN users u ON u.id = m.user_id
            WHERE m.workspace_id = $1 AND m.user_id = $2
            "#,
            workspace_id,
            user_id
        )
        .fetch_one(pool)
        .await?;
        Ok(row)
    }

    pub async fn find_one(
        pool: &PgPool,
        workspace_id: Uuid,
        user_id: Uuid,
    ) -> Result<Option<MemberRow>, ApiError> {
        Ok(sqlx::query_as!(
            MemberRow,
            r#"
            SELECT
                m.workspace_id,
                m.user_id,
                m.role,
                u.display_name,
                u.email::text AS "email!: String",
                m.added_at,
                (SELECT max(s.created_at) FROM sessions s
                 WHERE s.user_id = m.user_id)
                    AS "last_active_at?: chrono::DateTime<chrono::Utc>",
                u.last_seen_at AS "last_seen_at?: chrono::DateTime<chrono::Utc>"
            FROM workspace_members m
            JOIN users u ON u.id = m.user_id
            WHERE m.workspace_id = $1 AND m.user_id = $2
            "#,
            workspace_id,
            user_id,
        )
        .fetch_optional(pool)
        .await?)
    }

    pub async fn find_role(
        pool: &PgPool,
        workspace_id: Uuid,
        user_id: Uuid,
    ) -> Result<Option<WorkspaceRole>, ApiError> {
        let row = sqlx::query!(
            r#"
            SELECT role FROM workspace_members
            WHERE workspace_id = $1 AND user_id = $2
            "#,
            workspace_id,
            user_id
        )
        .fetch_optional(pool)
        .await?;
        Ok(row.and_then(|r| r.role.parse().ok()))
    }

    pub async fn owner_count(pool: &PgPool, workspace_id: Uuid) -> Result<i64, ApiError> {
        let row = sqlx::query!(
            r#"
            SELECT COUNT(*) AS "count!"
            FROM workspace_members
            WHERE workspace_id = $1 AND role = 'owner'
            "#,
            workspace_id
        )
        .fetch_one(pool)
        .await?;
        Ok(row.count)
    }

    pub async fn remove(pool: &PgPool, workspace_id: Uuid, user_id: Uuid) -> Result<(), ApiError> {
        sqlx::query!(
            r#"
            DELETE FROM workspace_members
            WHERE workspace_id = $1 AND user_id = $2
            "#,
            workspace_id,
            user_id
        )
        .execute(pool)
        .await?;
        Ok(())
    }
}

fn into_dto(row: MemberRow) -> MemberResponse {
    // Viewer rows are "view" seats; everyone else (editor / admin /
    // owner) is a "full" seat. Mirror the seat distinction the
    // admin People panel renders.
    let seat_type = if row.role == "viewer" { "view" } else { "full" }.to_string();
    MemberResponse {
        workspace_id: row.workspace_id,
        user_id: row.user_id,
        role: row.role,
        display_name: row.display_name,
        email: row.email,
        added_at: row.added_at,
        seat_type,
        // No billing-cycle column yet — stub annual until the
        // workspace_subscriptions table lands in M15.x.
        billing_cycle: "annual".to_string(),
        last_active_at: row.last_active_at,
        last_seen_at: row.last_seen_at,
    }
}

/// `POST /v1/workspaces/{id}/members/bulk-role` — promote / demote up
/// to 50 members at once. Admin-only. "owner" is rejected here; the
/// dedicated transfer-owner endpoint is the only path that mints a
/// new owner, and we never silently rip the seat out from the current
/// owner via a bulk update.
///
/// Skip semantics (rather than 400) keep the call idempotent against
/// concurrent removals: non-members, the caller's own user_id, and the
/// existing owner are filtered server-side so a partially-stale UI
/// payload still succeeds and the response counts tell the admin how
/// many rows actually moved.
pub async fn bulk_update_member_roles(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(workspace_id): Path<Uuid>,
    Json(req): Json<figma_protocol::rest::BulkMemberRoleRequest>,
) -> Result<Json<figma_protocol::rest::BulkMemberRoleResponse>, ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Admin).await?;

    if req.user_ids.is_empty() {
        return Err(ApiError::BadRequest("user_ids must not be empty".into()));
    }
    if req.user_ids.len() > 50 {
        return Err(ApiError::BadRequest(
            "user_ids cannot exceed 50 per request".into(),
        ));
    }

    // Validate role: must parse, and must not be `owner`. Owner moves
    // go through `POST /v1/workspaces/{id}/transfer-owner`, which has
    // its own single-owner-invariant guard.
    let new_role = parse_workspace_role(&req.role)?;
    if new_role == WorkspaceRole::Owner {
        return Err(ApiError::BadRequest(
            "role 'owner' is not allowed here; use POST /v1/workspaces/{id}/transfer-owner".into(),
        ));
    }

    let requested = req.user_ids.len() as i64;

    // Single-statement update so the whole batch lands in one round
    // trip. The WHERE clause filters out:
    //   - the existing owner (role <> 'owner')   → owner transfer only
    //   - the caller themselves (user_id <> $4)  → no self-demotion
    //   - non-members are naturally excluded by the workspace_id +
    //     user_id = ANY($3) join.
    // Rows already at the target role still count as "updated" — the
    // call is idempotent for the admin's mental model.
    let user_ids: Vec<Uuid> = req.user_ids.clone();
    let updated_user_ids = sqlx::query_scalar::<_, Uuid>(
        r#"
        UPDATE workspace_members
           SET role = $1
         WHERE workspace_id = $2
           AND user_id = ANY($3)
           AND role <> 'owner'
           AND user_id <> $4
        RETURNING user_id
        "#,
    )
    .bind(new_role.as_str())
    .bind(workspace_id)
    .bind(&user_ids)
    .bind(user_id)
    .fetch_all(&state.pg)
    .await?;

    let updated_count = i64::try_from(updated_user_ids.len()).unwrap_or(i64::MAX);

    let skipped_count = requested - updated_count;

    if let Err(e) = audit::record(
        &state.pg,
        state.nats.as_ref(),
        workspace_id,
        Some(user_id),
        "workspace.members_bulk_role",
        "workspace",
        Some(workspace_id),
        Some(&format!(
            "role={},count={}",
            new_role.as_str(),
            updated_count
        )),
    )
    .await
    {
        tracing::warn!(error = ?e, "audit log write failed");
    }

    figma_observability::audit::count_event_kind(
        "figma_workspace_members_bulk_role_total",
        "role",
        new_role.as_str().to_string(),
    );

    for updated_user_id in updated_user_ids {
        publish_member_event(
            &state,
            "role_changed",
            workspace_id,
            updated_user_id,
            Some(new_role.as_str()),
            user_id,
        )
        .await;
    }

    Ok(Json(figma_protocol::rest::BulkMemberRoleResponse {
        updated_count,
        skipped_count,
    }))
}

/// `POST /v1/workspaces/{id}/invite-bulk` — admin pastes a list of
/// emails + a single role; we categorize each entry into one of four
/// buckets in a single round-trip.
///
/// Per-email categorization:
///   * empty after trim+lowercase, or caller's own email → `skipped`
///   * email maps to an existing user already in this workspace
///     → `already_members` (no role change)
///   * email maps to an existing user not yet a member → upsert at
///     `role` → `added`
///   * email doesn't resolve to any user → write a pending row via
///     `invites::create_pending` → `pending_invites`
///
/// Plan-limit budget is checked once up front via
/// `check_member_add`; rejecting one over-limit attempt rather than
/// short-circuiting per email keeps the call simple — admins fixing
/// a too-large paste re-issue with a smaller list.
///
/// Owner is not a legal target role here. The dedicated transfer-owner
/// endpoint is the only path that mints a new owner.
pub async fn invite_bulk(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(workspace_id): Path<Uuid>,
    Json(req): Json<figma_protocol::rest::BulkInviteRequest>,
) -> Result<Json<figma_protocol::rest::BulkInviteResponse>, ApiError> {
    let user_id = claims.user_id()?;
    let actor_role =
        require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Admin).await?;

    // Validate role: must parse, must not be `owner`. Owner promotion
    // goes through `transfer-owner` so it never sneaks in via paste.
    let new_role = parse_workspace_role(&req.role)?;
    if new_role == WorkspaceRole::Owner {
        return Err(ApiError::BadRequest(
            "role 'owner' is not allowed; use POST /v1/workspaces/{id}/transfer-owner".into(),
        ));
    }
    // Defense in depth: parse_workspace_role + actor_role check
    // already gate admin-creation, but mirror the invite_member rule
    // explicitly so the contract is obvious.
    if new_role == WorkspaceRole::Admin && actor_role < WorkspaceRole::Admin {
        return Err(ApiError::Forbidden);
    }

    if req.emails.is_empty() {
        return Err(ApiError::BadRequest("emails must not be empty".into()));
    }
    if req.emails.len() > 100 {
        return Err(ApiError::BadRequest(
            "emails cannot exceed 100 per request".into(),
        ));
    }

    // Single plan-limit check up front. If the workspace is already
    // at its member cap, reject the whole batch rather than racing
    // per email — the admin can prune their list and retry. Pending
    // invites also count against the cap (see `create_pending`), so
    // this is the correct gate for the mixed-bucket workload.
    crate::plan_limits::check_member_add(&state.pg, workspace_id).await?;

    // Caller's own email — used to skip self-invites without an
    // extra round-trip per row.
    let self_email = crate::users::find_by_id(&state.pg, user_id)
        .await?
        .map(|u| u.email.to_ascii_lowercase());

    // Normalize + dedup. Empty rows are dropped at this stage so they
    // don't burn a `skipped` slot per duplicate paste; instead the
    // difference between the request count and the normalized count
    // is rolled into `skipped` below.
    let total_requested = req.emails.len() as i32;
    let mut seen = std::collections::HashSet::<String>::new();
    let mut normalized: Vec<String> = Vec::with_capacity(req.emails.len());
    for raw in &req.emails {
        let cleaned = raw.trim().to_ascii_lowercase();
        if cleaned.is_empty() {
            continue;
        }
        if seen.insert(cleaned.clone()) {
            normalized.push(cleaned);
        }
    }

    let mut added: i32 = 0;
    let mut already_members: i32 = 0;
    let mut pending_invites: i32 = 0;
    // Seed `skipped` with the rows we dropped during normalize (empty
    // entries + duplicate rows the admin's paste contained).
    let mut skipped: i32 = total_requested - normalized.len() as i32;

    for email in normalized {
        // Self-invite skip.
        if self_email.as_deref() == Some(email.as_str()) {
            skipped += 1;
            continue;
        }

        match crate::users::find_by_email(&state.pg, &email).await? {
            Some(user) => {
                // Known user → either upsert membership or count as
                // existing. `find_role` short-circuits the no-op case
                // so we don't burn an UPDATE on a row that's already
                // at the target role.
                match repo::find_role(&state.pg, workspace_id, user.id).await? {
                    Some(_) => {
                        already_members += 1;
                    }
                    None => {
                        // Per-row upsert failure shouldn't poison the
                        // whole batch — log + count as skipped so the
                        // admin sees a deterministic total.
                        match repo::upsert(&state.pg, workspace_id, user.id, new_role).await {
                            Ok(_) => {
                                added += 1;
                                publish_member_event(
                                    &state,
                                    "added",
                                    workspace_id,
                                    user.id,
                                    Some(new_role.as_str()),
                                    user_id,
                                )
                                .await;
                            }
                            Err(e) => {
                                tracing::warn!(
                                    target: "figma_api::members",
                                    workspace_id = %workspace_id,
                                    email = %email,
                                    error = ?e,
                                    "bulk invite: member upsert failed",
                                );
                                skipped += 1;
                            }
                        }
                    }
                }
            }
            None => {
                // Unregistered email → pending invite row. The helper
                // can fail with Conflict if a pending row already
                // exists for this email — that's effectively the
                // "already pending" branch, which we fold into
                // `already_members` for the admin's tally. Other
                // failures (DB / plan) bubble out per-row as skipped.
                match crate::invites::create_pending(
                    &state,
                    workspace_id,
                    user_id,
                    &email,
                    new_role,
                )
                .await
                {
                    Ok(_) => {
                        pending_invites += 1;
                    }
                    Err(ApiError::Conflict(_)) => {
                        already_members += 1;
                    }
                    Err(e) => {
                        tracing::warn!(
                            target: "figma_api::members",
                            workspace_id = %workspace_id,
                            email = %email,
                            error = ?e,
                            "bulk invite: pending invite create failed",
                        );
                        skipped += 1;
                    }
                }
            }
        }
    }

    if let Err(e) = audit::record(
        &state.pg,
        state.nats.as_ref(),
        workspace_id,
        Some(user_id),
        "workspace.bulk_invited",
        "workspace",
        Some(workspace_id),
        Some(&format!(
            "count={},role={}",
            req.emails.len(),
            new_role.as_str()
        )),
    )
    .await
    {
        tracing::warn!(error = ?e, "audit log write failed");
    }

    figma_observability::audit::count_event_kind(
        "figma_workspace_bulk_invite_total",
        "role",
        new_role.as_str().to_string(),
    );

    Ok(Json(figma_protocol::rest::BulkInviteResponse {
        added,
        already_members,
        pending_invites,
        skipped,
    }))
}

pub async fn get_member(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path((workspace_id, target_user_id)): Path<(Uuid, Uuid)>,
) -> Result<Json<MemberResponse>, ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Viewer).await?;
    let row = repo::find_one(&state.pg, workspace_id, target_user_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    figma_observability::audit::count_event("figma_workspace_member_fetch_total");
    Ok(Json(into_dto(row)))
}
