//! Persistent workspace audit log.
//!
//! Distinct from `figma_observability::audit`, which writes
//! structured records to stderr/tracing for the host's log
//! pipeline. This module owns the durable `workspace_audit_log`
//! table that powers the admin Activity panel — rows survive a
//! restart and are queryable per workspace and per actor.
//!
//! Two surfaces:
//! - [`record`] — append-only helper other handlers call after a
//!   state-changing operation succeeds. A single INSERT, fire-and-
//!   forget from the caller's point of view (the caller decides
//!   how to handle the `Result`; logging-and-continuing is fine,
//!   since a missed audit row must never roll back the underlying
//!   operation).
//! - [`get_audit_log`] — admin-only listing endpoint that joins
//!   `users` to resolve the actor's display name so the UI can
//!   render a row without a second round-trip.

use axum::extract::{Path, Query, State};
use axum::Json;
use figma_domain::tenancy::WorkspaceRole;
use figma_protocol::rest::{AuditLogEntry, AuditLogResponse};
use figma_storage::PgPool;
use serde::Deserialize;
use uuid::Uuid;

use crate::error::ApiError;
use crate::middleware::AuthClaims;
use crate::permissions::require_workspace_role;
use crate::state::AppState;

/// Append a row to `workspace_audit_log`.
///
/// Call from a handler *after* the underlying state change has
/// committed successfully. The audit insert runs as its own
/// statement against the shared pool — it isn't wrapped in the
/// caller's transaction, so an audit failure won't poison the
/// surrounding work. Callers should log the error and continue.
///
/// `target_id` is optional because some actions are workspace-
/// scoped (e.g. `"workspace.plan_changed"`) and don't have a
/// single addressable target. `note` is free-form context the
/// UI can render under the headline (e.g. `"viewer → editor"`).
///
/// `nats` is the optional NATS client (`AppState::nats`). When
/// supplied, the audit event is *also* published best-effort to
/// `events.audit.{workspace_id}` so the realtime crate's webhook
/// firer can fan it out to registered receivers. NATS failures
/// are logged and dropped — the durable row already landed in
/// PG, so a missed publish only delays the downstream webhook.
pub async fn record(
    pool: &PgPool,
    nats: Option<&async_nats::Client>,
    workspace_id: Uuid,
    actor_user_id: Option<Uuid>,
    action: &str,
    target_type: &str,
    target_id: Option<Uuid>,
    note: Option<&str>,
) -> sqlx::Result<()> {
    let row = sqlx::query!(
        r#"
        INSERT INTO workspace_audit_log
            (id, workspace_id, actor_user_id, action, target_type, target_id, note)
        VALUES
            (gen_random_uuid(), $1, $2, $3, $4, $5, $6)
        RETURNING created_at AS "created_at!: chrono::DateTime<chrono::Utc>"
        "#,
        workspace_id,
        actor_user_id,
        action,
        target_type,
        target_id,
        note,
    )
    .fetch_one(pool)
    .await?;
    figma_observability::audit::count_event("figma_audit_log_record_total");
    figma_observability::audit::count_event_kind(
        "figma_audit_log_record_kind_total",
        "action",
        action.to_string(),
    );
    publish_audit_event(
        nats,
        workspace_id,
        actor_user_id,
        action,
        target_type,
        target_id,
        note,
        row.created_at,
    )
    .await;
    Ok(())
}

/// Best-effort publish of an audit event onto
/// `events.audit.{workspace_id}`. Mirrors the existing
/// `events.comments.{doc_id}` / `events.members.{ws_id}` shapes —
/// NATS failures are warned and dropped so a missed publish never
/// rolls back the durable INSERT.
///
/// Consumed by the realtime crate's webhook firer
/// (`figma_realtime::webhook_firer`), which subscribes to
/// `events.audit.>`, parses the workspace_id from the subject
/// suffix, and fans the JSON body out to every matching enabled
/// row in `workspace_webhooks`.
#[allow(clippy::too_many_arguments)]
async fn publish_audit_event(
    nats: Option<&async_nats::Client>,
    workspace_id: Uuid,
    actor_user_id: Option<Uuid>,
    action: &str,
    target_type: &str,
    target_id: Option<Uuid>,
    note: Option<&str>,
    created_at: chrono::DateTime<chrono::Utc>,
) {
    let Some(nats) = nats else { return };
    let payload = serde_json::json!({
        "action": action,
        "target_type": target_type,
        "target_id": target_id,
        "actor_user_id": actor_user_id,
        "note": note,
        "created_at": created_at.to_rfc3339(),
    });
    let bytes = match serde_json::to_vec(&payload) {
        Ok(b) => b,
        Err(err) => {
            tracing::warn!(error = %err, "audit event JSON encode failed");
            return;
        }
    };
    let subject = format!("events.audit.{workspace_id}");
    if let Err(err) = nats.publish(subject, bytes.into()).await {
        tracing::warn!(error = %err, "audit event publish failed");
    }
}

/// Query string for `GET /v1/workspaces/{id}/admin/audit-log`.
///
/// Both filters are exact-match (no LIKE/prefix) — the admin UI
/// drives them from a known-vocabulary dropdown / member picker,
/// so a substring search would over-match. Omitting both returns
/// the unfiltered tail.
#[derive(Debug, Default, Deserialize)]
pub struct AuditLogQuery {
    #[serde(default)]
    pub action: Option<String>,
    #[serde(default)]
    pub actor: Option<Uuid>,
}

/// `GET /v1/workspaces/{id}/admin/audit-log` — admin-only.
///
/// Returns the most recent 200 entries, newest first, optionally
/// narrowed by exact `action` and/or `actor` user id. JOINs
/// `users` so the response carries the actor's display name (the
/// admin UI sorts/groups by it and we don't want a per-row lookup
/// on the client). When the actor row is missing (user deleted →
/// `actor_user_id` set NULL by the FK) `actor_display_name`
/// resolves to `None` and the UI shows a "Removed member"
/// placeholder.
pub async fn get_audit_log(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(workspace_id): Path<Uuid>,
    Query(q): Query<AuditLogQuery>,
) -> Result<Json<AuditLogResponse>, ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Admin).await?;

    // Single query with optional filters folded into the WHERE
    // via `$N IS NULL OR <col> = $N`. Postgres' planner constant-
    // folds the unused branch so we don't pay for the OR when a
    // filter isn't supplied; lets us avoid building dynamic SQL
    // and keeps the sqlx!-compile-time check happy.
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
        LEFT JOIN users u ON u.id = a.actor_user_id
        WHERE a.workspace_id = $1
          AND ($2::text IS NULL OR a.action = $2)
          AND ($3::uuid IS NULL OR a.actor_user_id = $3)
        ORDER BY a.created_at DESC
        LIMIT 200
        "#,
        workspace_id,
        q.action.as_deref(),
        q.actor,
    )
    .fetch_all(&state.pg)
    .await?;

    let entries: Vec<AuditLogEntry> = rows
        .into_iter()
        .map(|r| AuditLogEntry {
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

    figma_observability::audit::count_event("figma_admin_audit_log_fetch_total");
    Ok(Json(AuditLogResponse { entries }))
}
