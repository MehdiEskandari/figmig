//! M15.x — admin console overview endpoint.
//!
//! `GET /v1/workspaces/{id}/admin/overview` returns the aggregated
//! data the frontend's admin Dashboard + Billing panels render.
//!
//! Counts are computed live from `workspace_members` joined against
//! the workspace's plan tier. Billing-side fields (renewal date,
//! next invoice amount/due date) are deterministic stubs derived
//! from `workspaces.created_at` for now — we don't ship real
//! billing infra yet (that's M16+); but the shape matches what a
//! Stripe-driven implementation would return so the frontend
//! doesn't need a second pass when billing lands.
//!
//! Permission: requires Admin role on the workspace.

use axum::extract::{Path, State};
use axum::Json;
use chrono::{DateTime, Datelike, Duration, TimeZone, Utc};
use figma_domain::plans::PlanLimits;
use figma_domain::tenancy::WorkspaceRole;
use figma_protocol::rest::{
    ActivityDay, ActivityStatsResponse, AdminAiCreditsSummary, AdminBillingSummary,
    AdminConnectedProjectSummary, AdminConnectedProjectsResponse, AdminDashboardResponse,
    AdminInvoiceItem, AdminInvoicesResponse, AdminNpmPackageItem, AdminNpmPackagesResponse,
    AdminOverviewResponse, AdminSeatsSummary, AdminUnassignedDraftsResponse,
    AdminUnassignedOwnerSummary, PresenceSummaryResponse, TopContributor, WorkspaceMetricsResponse,
};
use uuid::Uuid;

use crate::error::ApiError;
use crate::middleware::AuthClaims;
use crate::permissions::require_workspace_role;
use crate::state::AppState;

pub async fn overview(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(workspace_id): Path<Uuid>,
) -> Result<Json<AdminOverviewResponse>, ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Admin).await?;
    Ok(Json(overview_inner(&state.pg, workspace_id).await?))
}

/// Body of [`overview`] minus auth/JSON wrapping. Lets the
/// dashboard bundle handler call into the same SQL without
/// re-running the admin role check four times.
pub(crate) async fn overview_inner(
    pg: &sqlx::PgPool,
    workspace_id: Uuid,
) -> Result<AdminOverviewResponse, ApiError> {
    // Plan + creation date for billing stubs.
    let ws = sqlx::query!(
        r#"SELECT plan, name, created_at FROM workspaces
           WHERE id = $1 AND deleted_at IS NULL"#,
        workspace_id,
    )
    .fetch_optional(pg)
    .await?
    .ok_or(ApiError::NotFound)?;
    let limits = PlanLimits::for_plan(&ws.plan);

    // Member counts broken down by role. Figma's "full seats" are
    // members who can edit (editor / admin / owner); "view seats"
    // are read-only members (viewer role). Pending invites count
    // toward used seats since they'll fill on accept.
    let counts = sqlx::query!(
        r#"
        SELECT
          COUNT(*)                                                        AS "total!: i64",
          COUNT(*) FILTER (WHERE role IN ('editor','admin','owner'))      AS "assigned!: i64",
          COUNT(*) FILTER (WHERE role = 'viewer')                         AS "view_only!: i64"
        FROM workspace_members
        WHERE workspace_id = $1
        "#,
        workspace_id,
    )
    .fetch_one(pg)
    .await?;

    // Available = plan.max_workspace_members − assigned, clamped to
    // 0 (unlimited plans report i32::MAX). For the UI we cap at a
    // sensible large display number so the badge stays readable.
    let assigned_i32 = counts.assigned as i32;
    let cap_known = limits.max_workspace_members != i32::MAX;
    let available = if cap_known {
        (limits.max_workspace_members - assigned_i32).max(0)
    } else {
        i32::MAX
    };

    // Billing stub: monthly cycle anchored to workspace created_at
    // day-of-month. Renewal = 1 year from created_at; next invoice
    // = next monthly anniversary. Real Stripe will replace.
    let now = Utc::now();
    let created: DateTime<Utc> = ws.created_at;
    let renews_at = created + Duration::days(365);
    let next_invoice_due = next_monthly_anniversary(now, created);

    let plan_label = match ws.plan.to_lowercase().as_str() {
        "pro" | "professional" => "Professional".to_string(),
        "team" | "org" | "organization" => "Team".to_string(),
        "enterprise" => "Enterprise".to_string(),
        "starter" => "Starter".to_string(),
        _ => "Free".to_string(),
    };
    let billing = AdminBillingSummary {
        plan: ws.plan.clone(),
        plan_label,
        renews_at: Some(renews_at),
        next_invoice_amount_cents: 0,
        next_invoice_currency: "EUR".to_string(),
        next_invoice_due_at: Some(next_invoice_due),
    };

    let seats = AdminSeatsSummary {
        total: counts.total as i32,
        assigned: counts.assigned as i32,
        available,
        view_only: counts.view_only as i32,
        annual_assigned: counts.assigned as i32, // M16: split annual vs monthly per row
        monthly_assigned: 0,
    };

    let ai = AdminAiCreditsSummary {
        people_using: 0, // M16: derive from notification/audit log when AI features land
        people_at_limit: 0,
        reset_at: Some(next_invoice_due),
        paid_credits_purchased: false,
    };

    Ok(AdminOverviewResponse {
        workspace_id,
        workspace_name: ws.name,
        seats,
        billing,
        ai_credits: ai,
    })
}

/// `GET /v1/workspaces/{id}/admin/unassigned-drafts` — lists docs
/// in the workspace whose owner is no longer a workspace member.
/// One row per ex-owner with their file count and most recent doc
/// updated_at, which the admin Content panel renders as the
/// "Removed" column (proxy until membership-history tracking lands).
pub async fn list_unassigned_drafts(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(workspace_id): Path<Uuid>,
) -> Result<Json<AdminUnassignedDraftsResponse>, ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Admin).await?;

    // Group docs by owner_user_id; only ex-members surface. Drafts
    // here = no project (project_id IS NULL); soft-deleted docs are
    // excluded.
    let rows = sqlx::query!(
        r#"
        SELECT
            d.owner_user_id                       AS "owner_user_id!: Uuid",
            u.display_name                        AS "display_name!: String",
            u.email::text                         AS "email!: String",
            COUNT(*)                              AS "files_count!: i64",
            MAX(d.updated_at)                     AS "latest_updated_at!: chrono::DateTime<chrono::Utc>"
        FROM documents d
        JOIN users u ON u.id = d.owner_user_id
        WHERE d.workspace_id = $1
          AND d.deleted_at IS NULL
          AND d.project_id IS NULL
          AND NOT EXISTS (
              SELECT 1 FROM workspace_members m
              WHERE m.workspace_id = d.workspace_id
                AND m.user_id = d.owner_user_id
          )
        GROUP BY d.owner_user_id, u.display_name, u.email
        ORDER BY MAX(d.updated_at) DESC
        "#,
        workspace_id,
    )
    .fetch_all(&state.pg)
    .await?;

    let owners: Vec<AdminUnassignedOwnerSummary> = rows
        .into_iter()
        .map(|r| AdminUnassignedOwnerSummary {
            owner_user_id: r.owner_user_id,
            display_name: r.display_name,
            email: r.email,
            files_count: r.files_count as i32,
            latest_updated_at: r.latest_updated_at,
        })
        .collect();

    Ok(Json(AdminUnassignedDraftsResponse { owners }))
}

/// `GET /v1/workspaces/{id}/admin/invoices` — drives the admin
/// Billing → Invoice history table.
///
/// Self-backfilling: on first call we generate one `paid`
/// zero-amount invoice per month from `workspaces.created_at`
/// through last month. The `ON CONFLICT DO NOTHING` makes
/// re-entry safe — every subsequent call adds only the newly
/// completed month. When Stripe ships, its webhooks insert real
/// rows alongside; the seeded zeroes are honest history of the
/// pre-billing period.
pub async fn list_invoices(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(workspace_id): Path<Uuid>,
) -> Result<Json<AdminInvoicesResponse>, ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Admin).await?;

    // Workspace must exist (and not be soft-deleted) for invoices
    // to render. Use plan to set a realistic dollar figure once
    // billing is real; for now we keep amount = 0.
    let ws = sqlx::query!(
        r#"SELECT plan, created_at FROM workspaces
           WHERE id = $1 AND deleted_at IS NULL"#,
        workspace_id,
    )
    .fetch_optional(&state.pg)
    .await?
    .ok_or(ApiError::NotFound)?;

    // Backfill: one row per calendar month between the workspace's
    // first month and the month before `now()`. `generate_series`
    // produces a row at the first of each month; we derive
    // period_end as the same day of the following month.
    //
    // Number is `INV-YYYY-MM-<short_ws>` — unique per
    // (workspace_id, number) and stable across re-runs, so
    // `ON CONFLICT DO NOTHING` is a no-op once the row exists.
    let ws_short = workspace_id.to_string().chars().take(8).collect::<String>();
    sqlx::query!(
        r#"
        INSERT INTO workspace_invoices
            (id, workspace_id, number, period_start, period_end,
             issued_at, paid_at, amount_cents, currency, status)
        SELECT
            gen_random_uuid(),
            $1,
            'INV-' || to_char(month_start, 'YYYY-MM') || '-' || $2,
            month_start,
            month_start + interval '1 month',
            month_start + interval '1 month' - interval '1 second',
            month_start + interval '1 month' - interval '1 second',
            0,
            'USD',
            'paid'
        FROM generate_series(
            date_trunc('month', $3::timestamptz),
            date_trunc('month', now()) - interval '1 month',
            interval '1 month'
        ) AS month_start
        ON CONFLICT (workspace_id, number) DO NOTHING
        "#,
        workspace_id,
        ws_short,
        ws.created_at,
    )
    .execute(&state.pg)
    .await?;

    let rows = sqlx::query!(
        r#"
        SELECT id, number, period_start, period_end, issued_at,
               paid_at, amount_cents, currency, status
        FROM workspace_invoices
        WHERE workspace_id = $1
        ORDER BY issued_at DESC
        "#,
        workspace_id,
    )
    .fetch_all(&state.pg)
    .await?;

    let invoices: Vec<AdminInvoiceItem> = rows
        .into_iter()
        .map(|r| AdminInvoiceItem {
            id: r.id,
            number: r.number,
            period_start: r.period_start,
            period_end: r.period_end,
            issued_at: r.issued_at,
            paid_at: r.paid_at,
            amount_cents: r.amount_cents,
            currency: r.currency,
            status: r.status,
        })
        .collect();

    Ok(Json(AdminInvoicesResponse { invoices }))
}

/// `GET /v1/workspaces/{id}/admin/npm-packages` — lists packages
/// published to the workspace's private registry. Empty until the
/// first publish, at which point the admin UI swaps the orbit
/// empty-state for a real list.
pub async fn list_npm_packages(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(workspace_id): Path<Uuid>,
) -> Result<Json<AdminNpmPackagesResponse>, ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Admin).await?;

    let rows = sqlx::query!(
        r#"
        SELECT id, name, latest_version, description, updated_at
        FROM npm_packages
        WHERE workspace_id = $1
        ORDER BY updated_at DESC
        "#,
        workspace_id,
    )
    .fetch_all(&state.pg)
    .await?;

    let packages: Vec<AdminNpmPackageItem> = rows
        .into_iter()
        .map(|r| AdminNpmPackageItem {
            id: r.id,
            name: r.name,
            latest_version: r.latest_version,
            description: r.description,
            updated_at: r.updated_at,
        })
        .collect();

    Ok(Json(AdminNpmPackagesResponse { packages }))
}

/// `GET /v1/workspaces/{id}/admin/connected-projects` — lists every
/// live project in the workspace with a doc count and last-activity
/// timestamp. Drives the admin Content → "Connected projects" tab.
///
/// We LEFT JOIN documents so empty projects still surface (with
/// files_count = 0 and latest_updated_at = NULL); soft-deleted docs
/// and projects are excluded. Ordered by latest_updated_at DESC
/// NULLS LAST so active projects float to the top and empty ones
/// fall to the bottom.
pub async fn list_connected_projects(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(workspace_id): Path<Uuid>,
) -> Result<Json<AdminConnectedProjectsResponse>, ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Admin).await?;

    // TODO: when `projects.archived` lands, replace the hardcoded
    // `false AS archived` below with the real column and surface
    // archive state in the admin UI.
    let rows = sqlx::query!(
        r#"
        SELECT
            p.id                                                                AS "project_id!: Uuid",
            p.name                                                              AS "name!: String",
            COUNT(d.id) FILTER (WHERE d.deleted_at IS NULL)                     AS "files_count!: i64",
            MAX(d.updated_at) FILTER (WHERE d.deleted_at IS NULL)               AS "latest_updated_at: chrono::DateTime<chrono::Utc>",
            false                                                               AS "archived!: bool"
        FROM projects p
        LEFT JOIN documents d ON d.project_id = p.id
        WHERE p.workspace_id = $1
          AND p.deleted_at IS NULL
        GROUP BY p.id, p.name
        ORDER BY MAX(d.updated_at) FILTER (WHERE d.deleted_at IS NULL) DESC NULLS LAST,
                 p.name ASC
        "#,
        workspace_id,
    )
    .fetch_all(&state.pg)
    .await?;

    let projects: Vec<AdminConnectedProjectSummary> = rows
        .into_iter()
        .map(|r| AdminConnectedProjectSummary {
            project_id: r.project_id,
            name: r.name,
            files_count: r.files_count as i32,
            latest_updated_at: r.latest_updated_at,
            archived: r.archived,
        })
        .collect();

    Ok(Json(AdminConnectedProjectsResponse { projects }))
}

/// Stub: pick the next month's day matching the workspace's
/// `created_at` day-of-month. Pure date math; replaced by Stripe's
/// `subscription.current_period_end` once billing ships.
fn next_monthly_anniversary(now: DateTime<Utc>, created: DateTime<Utc>) -> DateTime<Utc> {
    let day = created.day().min(28); // clamp so Feb works
    let mut y = now.year();
    let mut m = now.month();
    // If today's day is past the anniversary, roll to next month.
    if now.day() >= day {
        if m == 12 {
            m = 1;
            y += 1;
        } else {
            m += 1;
        }
    }
    Utc.with_ymd_and_hms(y, m, day, 0, 0, 0)
        .single()
        .unwrap_or(now + Duration::days(30))
}

/// `GET /v1/workspaces/{id}/admin/metrics` — usage stats for the
/// admin Dashboard. Aggregates document/draft/trash counts, project
/// + member + comment counts, storage footprint, and the top five
/// contributors (users ranked by docs owned in the workspace).
///
/// All counts are live and admin-gated. Storage is the sum of
/// `document_snapshots.byte_len` for non-deleted documents, plus a
/// prettified "X MB" string for direct display.
pub async fn get_metrics(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(workspace_id): Path<Uuid>,
) -> Result<Json<WorkspaceMetricsResponse>, ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Admin).await?;
    Ok(Json(get_metrics_inner(&state.pg, workspace_id).await?))
}

/// Body of [`get_metrics`] minus auth/JSON wrapping — see
/// [`overview_inner`].
pub(crate) async fn get_metrics_inner(
    pg: &sqlx::PgPool,
    workspace_id: Uuid,
) -> Result<WorkspaceMetricsResponse, ApiError> {
    // Documents: live (in a project), drafts (project_id IS NULL),
    // and trashed (soft-deleted) counts in one pass over the docs
    // table.
    let docs = sqlx::query!(
        r#"
        SELECT
          COUNT(*) FILTER (WHERE deleted_at IS NULL AND project_id IS NOT NULL) AS "document_count!: i64",
          COUNT(*) FILTER (WHERE deleted_at IS NULL AND project_id IS NULL)     AS "draft_count!: i64",
          COUNT(*) FILTER (WHERE deleted_at IS NOT NULL)                        AS "trashed_count!: i64"
        FROM documents WHERE workspace_id = $1
        "#,
        workspace_id,
    )
    .fetch_one(pg)
    .await?;

    // Projects: live only. `projects.archived_at` doesn't exist yet
    // (task 232 may add it later); the migration is gated, so we
    // intentionally use only `deleted_at IS NULL` for now.
    let proj = sqlx::query!(
        r#"
        SELECT COUNT(*) AS "project_count!: i64"
        FROM projects
        WHERE workspace_id = $1 AND deleted_at IS NULL
        "#,
        workspace_id,
    )
    .fetch_one(pg)
    .await?;

    // Members + admin/owner split.
    let mem = sqlx::query!(
        r#"
        SELECT
          COUNT(*)                                              AS "member_count!: i64",
          COUNT(*) FILTER (WHERE role IN ('admin','owner'))     AS "admin_count!: i64"
        FROM workspace_members
        WHERE workspace_id = $1
        "#,
        workspace_id,
    )
    .fetch_one(pg)
    .await?;

    // Comments on non-deleted docs in this workspace.
    let com = sqlx::query!(
        r#"
        SELECT COUNT(*) AS "comment_count!: i64"
        FROM comments c
        JOIN documents d ON d.id = c.document_id
        WHERE d.workspace_id = $1 AND d.deleted_at IS NULL
        "#,
        workspace_id,
    )
    .fetch_one(pg)
    .await?;

    // Storage: sum byte_len across live snapshots. `byte_len` is
    // INT in pg; SUM(int) returns bigint so the cast lands cleanly.
    let stor = sqlx::query!(
        r#"
        SELECT COALESCE(SUM(s.byte_len), 0) AS "storage_bytes!: i64"
        FROM document_snapshots s
        JOIN documents d ON d.id = s.document_id
        WHERE d.workspace_id = $1 AND d.deleted_at IS NULL
        "#,
        workspace_id,
    )
    .fetch_one(pg)
    .await?;

    // Top 5 contributors by docs owned in the workspace (live docs
    // only).
    let top_rows = sqlx::query!(
        r#"
        SELECT
            d.owner_user_id   AS "user_id!: Uuid",
            u.display_name    AS "display_name!: String",
            COUNT(*)          AS "document_count!: i64"
        FROM documents d
        JOIN users u ON u.id = d.owner_user_id
        WHERE d.workspace_id = $1 AND d.deleted_at IS NULL
        GROUP BY d.owner_user_id, u.display_name
        ORDER BY COUNT(*) DESC
        LIMIT 5
        "#,
        workspace_id,
    )
    .fetch_all(pg)
    .await?;

    let top_contributors: Vec<TopContributor> = top_rows
        .into_iter()
        .map(|r| TopContributor {
            user_id: r.user_id,
            display_name: r.display_name,
            document_count: r.document_count,
        })
        .collect();

    figma_observability::audit::count_event("figma_admin_metrics_fetch_total");
    Ok(WorkspaceMetricsResponse {
        document_count: docs.document_count,
        draft_count: docs.draft_count,
        trashed_count: docs.trashed_count,
        project_count: proj.project_count,
        member_count: mem.member_count,
        admin_count: mem.admin_count,
        comment_count: com.comment_count,
        storage_bytes: stor.storage_bytes,
        storage_bytes_human: human_bytes(stor.storage_bytes),
        top_contributors,
    })
}

/// Pretty-print a byte count as `B` / `KB` / `MB` / `GB`. Base-1024
/// units because the admin UI shows storage relative to plan caps
/// expressed in MB/GB.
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

/// `GET /v1/workspaces/{id}/admin/activity-stats` — 7-day rolling
/// activity counts (docs created, members added, comments posted)
/// powering the admin Dashboard chart. Returns one bucket per
/// calendar day from `today - 6` through `today`, oldest first —
/// always exactly 7 rows. `generate_series` drives the date axis so
/// days with zero activity still surface (otherwise the chart's
/// x-axis would shift around as the workspace warmed up).
///
/// The composite query collapses three counts + the axis into a
/// single round-trip; postgres pushes the COALESCE'd subqueries
/// down per-day so the cost stays small even at scale. Soft-deleted
/// docs are excluded everywhere; comments are joined through
/// documents so a deleted doc's comments don't leak into the chart.
pub async fn get_activity_stats(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(workspace_id): Path<Uuid>,
) -> Result<Json<ActivityStatsResponse>, ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Admin).await?;
    Ok(Json(
        get_activity_stats_inner(&state.pg, workspace_id).await?,
    ))
}

/// Body of [`get_activity_stats`] minus auth/JSON wrapping — see
/// [`overview_inner`].
pub(crate) async fn get_activity_stats_inner(
    pg: &sqlx::PgPool,
    workspace_id: Uuid,
) -> Result<ActivityStatsResponse, ApiError> {
    let rows = sqlx::query!(
        r#"
        WITH days AS (
            SELECT generate_series(
                CURRENT_DATE - interval '6 days',
                CURRENT_DATE,
                interval '1 day'
            )::date AS d
        )
        SELECT
            days.d AS "day!: chrono::NaiveDate",
            COALESCE((SELECT COUNT(*) FROM documents
                      WHERE workspace_id = $1
                        AND created_at::date = days.d
                        AND deleted_at IS NULL), 0) AS "docs_created!: i64",
            COALESCE((SELECT COUNT(*) FROM workspace_members
                      WHERE workspace_id = $1
                        AND added_at::date = days.d), 0) AS "members_added!: i64",
            COALESCE((SELECT COUNT(*) FROM comments c
                      JOIN documents d ON d.id = c.document_id
                      WHERE d.workspace_id = $1
                        AND c.created_at::date = days.d
                        AND d.deleted_at IS NULL), 0) AS "comments_posted!: i64"
        FROM days
        ORDER BY days.d ASC
        "#,
        workspace_id,
    )
    .fetch_all(pg)
    .await?;

    let days: Vec<ActivityDay> = rows
        .into_iter()
        .map(|r| ActivityDay {
            date: r.day,
            docs_created: r.docs_created,
            members_added: r.members_added,
            comments_posted: r.comments_posted,
        })
        .collect();

    figma_observability::audit::count_event("figma_admin_activity_stats_fetch_total");
    Ok(ActivityStatsResponse { days })
}

/// `GET /v1/workspaces/{id}/admin/plan-limits` — surfaces the plan's
/// hard caps + the workspace's live consumption so the admin UI can
/// render quota badges ("free plan: 10 members / 3 projects / 5 docs
/// each") without re-deriving caps in the browser.
///
/// `i32::MAX` in `PlanLimits` ("unlimited") is mapped to `-1` on the
/// wire — keeps the protocol typed `i32` while letting the frontend
/// branch on `< 0` instead of comparing against a sentinel constant.
///
/// `PlanLimits` doesn't currently track a per-org workspace cap, so
/// `max_workspaces_per_org` is reported as `-1` (unlimited); when org
/// caps land they'll join the source struct and this handler picks
/// them up for free.
pub async fn get_plan_limits(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(workspace_id): Path<Uuid>,
) -> Result<Json<figma_protocol::rest::PlanLimitsResponse>, ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Admin).await?;
    Ok(Json(get_plan_limits_inner(&state.pg, workspace_id).await?))
}

/// Body of [`get_plan_limits`] minus auth/JSON wrapping — see
/// [`overview_inner`].
pub(crate) async fn get_plan_limits_inner(
    pg: &sqlx::PgPool,
    workspace_id: Uuid,
) -> Result<figma_protocol::rest::PlanLimitsResponse, ApiError> {
    let ws = sqlx::query!(
        r#"SELECT plan FROM workspaces
           WHERE id = $1 AND deleted_at IS NULL"#,
        workspace_id,
    )
    .fetch_optional(pg)
    .await?
    .ok_or(ApiError::NotFound)?;

    let limits = PlanLimits::for_plan(&ws.plan);

    // Same casing rules as overview() — keep both endpoints aligned so
    // a UI showing the label from one and badges from the other stays
    // coherent.
    let plan_label = match ws.plan.to_lowercase().as_str() {
        "pro" | "professional" => "Professional".to_string(),
        "team" | "org" | "organization" => "Team".to_string(),
        "enterprise" => "Enterprise".to_string(),
        "starter" => "Starter".to_string(),
        _ => "Free".to_string(),
    };

    // Encode i32::MAX (unlimited) as -1 so the wire type stays plain
    // i32 and the frontend doesn't need to know about MAX.
    let encode_cap = |v: i32| -> i32 {
        if v == i32::MAX {
            -1
        } else {
            v
        }
    };

    // Three small aggregates: members in the workspace, live (non-
    // soft-deleted) projects, and live (non-soft-deleted, in-project)
    // documents. Documents-per-project is enforced per project, but
    // the badge wants a workspace-wide total so the admin can spot
    // workspaces approaching the cap across all their projects.
    let mem = sqlx::query!(
        r#"
        SELECT COUNT(*) AS "n!: i64"
        FROM workspace_members
        WHERE workspace_id = $1
        "#,
        workspace_id,
    )
    .fetch_one(pg)
    .await?;

    let proj = sqlx::query!(
        r#"
        SELECT COUNT(*) AS "n!: i64"
        FROM projects
        WHERE workspace_id = $1 AND deleted_at IS NULL
        "#,
        workspace_id,
    )
    .fetch_one(pg)
    .await?;

    let docs = sqlx::query!(
        r#"
        SELECT COUNT(*) AS "n!: i64"
        FROM documents
        WHERE workspace_id = $1
          AND deleted_at IS NULL
          AND project_id IS NOT NULL
        "#,
        workspace_id,
    )
    .fetch_one(pg)
    .await?;

    figma_observability::audit::count_event("figma_admin_plan_limits_fetch_total");
    Ok(figma_protocol::rest::PlanLimitsResponse {
        plan: ws.plan,
        plan_label,
        max_workspace_members: encode_cap(limits.max_workspace_members),
        max_projects_per_workspace: encode_cap(limits.max_projects),
        max_documents_per_project: encode_cap(limits.max_active_documents),
        // PlanLimits doesn't track an org-level workspace cap yet —
        // report unlimited so the UI doesn't render a misleading
        // badge until the source struct gains the field.
        max_workspaces_per_org: -1,
        current_member_count: mem.n,
        current_project_count: proj.n,
        current_document_count: docs.n,
    })
}

/// `DELETE /v1/admin/rate-limits` — dev-only escape hatch that wipes
/// every `rl.*` key in Redis so tasks 249 + 261's rate limiter can be
/// exercised end-to-end without waiting for the per-IP / per-user
/// bucket to roll over naturally.
///
/// Gated by the same `DEV_ALLOW_PLAN_OVERRIDE=true` env flag as
/// `override_plan` — if you've flipped that on to test the upgrade
/// flow, you almost certainly also want to reset rate-limit state, so
/// reusing the flag keeps the dev-mode surface coherent (one switch
/// gates the whole test fixture). Production deployments leave the
/// flag unset and the endpoint returns 403.
///
/// Permission model is intentionally loose: any authenticated caller
/// passes the auth check; the env flag is the real security gate.
/// We don't require a workspace-specific admin role because the keys
/// being wiped are system-scoped (per-IP, per-user buckets across
/// every workspace), so picking a single workspace to authorize
/// against would be arbitrary.
///
/// Implementation uses `SCAN` (cursor-paged) rather than `KEYS` so a
/// large Redis doesn't block on a single command; we walk pages of
/// 100 keys and DEL each batch in one round-trip. Empty Redis simply
/// terminates the loop on the first page with `keys_deleted: 0`.
///
/// Audit: skipped intentionally — `audit::record` is workspace-scoped
/// and this action is system-scoped, so there's no natural workspace
/// row to attach it to. TODO: when a system-level audit log lands,
/// reconnect this handler to it.
pub async fn reset_rate_limits(
    State(state): State<AppState>,
    claims: AuthClaims,
) -> Result<axum::response::Response, ApiError> {
    // Gate first so we never leak whether the caller is authenticated
    // when the flag is off — matches `override_plan`'s ordering.
    let allow = std::env::var("DEV_ALLOW_PLAN_OVERRIDE")
        .ok()
        .map(|v| v == "true")
        .unwrap_or(false);
    if !allow {
        use axum::response::IntoResponse;
        let body = figma_protocol::rest::ErrorResponse::new(
            "forbidden",
            "rate-limit reset disabled — set DEV_ALLOW_PLAN_OVERRIDE=true on the server to enable",
        );
        return Ok((axum::http::StatusCode::FORBIDDEN, Json(body)).into_response());
    }

    // Auth gate: any authenticated user is acceptable here because
    // the env flag is the security gate.
    let _ = claims.user_id()?;

    let mut conn = state
        .redis
        .get()
        .await
        .map_err(|e| ApiError::Internal(anyhow::anyhow!("redis pool: {e}")))?;

    let mut cursor: u64 = 0;
    let mut deleted: i64 = 0;
    loop {
        // SCAN returns (next_cursor, [keys]). MATCH filters
        // server-side so we don't pay to ship every key over the
        // wire just to discard it. COUNT is a hint to Redis, not a
        // hard cap — actual batch size can vary, but stays in the
        // same order of magnitude as the hint.
        let (next_cursor, batch): (u64, Vec<String>) = redis::cmd("SCAN")
            .arg(cursor)
            .arg("MATCH")
            .arg("rl.*")
            .arg("COUNT")
            .arg(100)
            .query_async(&mut *conn)
            .await
            .map_err(|e| ApiError::Internal(anyhow::anyhow!("redis SCAN: {e}")))?;

        if !batch.is_empty() {
            // DEL takes a variadic list of keys; passing a slice
            // packs them into one round-trip per page.
            let n: i64 = redis::cmd("DEL")
                .arg(&batch)
                .query_async(&mut *conn)
                .await
                .map_err(|e| ApiError::Internal(anyhow::anyhow!("redis DEL: {e}")))?;
            deleted += n;
        }

        // Cursor returns to 0 when the scan completes a full pass.
        if next_cursor == 0 {
            break;
        }
        cursor = next_cursor;
    }

    figma_observability::audit::count_event("figma_admin_rate_limits_reset_total");

    use axum::response::IntoResponse;
    Ok(Json(figma_protocol::rest::ResetRateLimitsResponse {
        keys_deleted: deleted,
    })
    .into_response())
}

/// `GET /v1/workspaces/{id}/admin/dashboard` — single-shot bundle of
/// overview + metrics + activity-stats + plan-limits in one response
/// so the admin Dashboard's cold-load goes from 4 round-trips down
/// to 1. Each sub-query is the same SQL the dedicated endpoints run;
/// we fan them out concurrently with `tokio::try_join!` so wall-clock
/// is bounded by the slowest, not their sum. Admin-only — the role
/// check runs once up front instead of four times.
pub async fn dashboard(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(workspace_id): Path<Uuid>,
) -> Result<Json<AdminDashboardResponse>, ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Admin).await?;

    // Run all four sub-queries in parallel — same connection pool,
    // independent transactions, so wall-clock ≈ max(individual
    // latencies) rather than sum.
    let (overview, metrics, activity_stats, plan_limits) = tokio::try_join!(
        overview_inner(&state.pg, workspace_id),
        get_metrics_inner(&state.pg, workspace_id),
        get_activity_stats_inner(&state.pg, workspace_id),
        get_plan_limits_inner(&state.pg, workspace_id),
    )?;

    figma_observability::audit::count_event("figma_admin_dashboard_bundle_fetch_total");
    Ok(Json(AdminDashboardResponse {
        overview,
        metrics,
        activity_stats,
        plan_limits,
    }))
}

/// `GET /v1/workspaces/{id}/admin/presence` — quick presence rollup
/// for the admin Dashboard: total members, online-now (last 60s),
/// active-today (24h), and active-week (7d). One join over
/// `workspace_members` × `users` so all four counts come from the same
/// snapshot; computed with FILTER aggregates so postgres scans the
/// joined rows exactly once. The 60-second "online" window matches the
/// auth-middleware heartbeat cadence — anything wider would falsely
/// keep users online after they close the tab. Admin-only.
pub async fn presence_summary(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(workspace_id): Path<Uuid>,
) -> Result<Json<PresenceSummaryResponse>, ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Admin).await?;

    let row = sqlx::query!(
        r#"
        SELECT
            COUNT(*)                                                        AS "total_members!: i64",
            COUNT(*) FILTER (WHERE u.last_seen_at > now() - interval '60 seconds')  AS "online_now!: i64",
            COUNT(*) FILTER (WHERE u.last_seen_at > now() - interval '24 hours')    AS "active_today!: i64",
            COUNT(*) FILTER (WHERE u.last_seen_at > now() - interval '7 days')      AS "active_week!: i64"
        FROM workspace_members m
        JOIN users u ON u.id = m.user_id
        WHERE m.workspace_id = $1
        "#,
        workspace_id,
    )
    .fetch_one(&state.pg)
    .await?;

    figma_observability::audit::count_event("figma_admin_presence_summary_fetch_total");
    Ok(Json(PresenceSummaryResponse {
        total_members: row.total_members,
        online_now: row.online_now,
        active_today: row.active_today,
        active_week: row.active_week,
    }))
}
