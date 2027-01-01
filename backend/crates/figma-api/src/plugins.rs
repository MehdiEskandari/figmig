//! Workspace plugin registry (M0+).
//!
//! Tracks third-party plugins installed per workspace. The rows here
//! are just bookkeeping — the actual plugin code never runs on the
//! API server. Install flow:
//!
//! 1. An admin opens the Plugins panel and pastes a manifest URL.
//! 2. The frontend POSTs a row here so other workspace members
//!    discover the plugin in their installed-list.
//! 3. To actually run the plugin, the frontend opens
//!    `/plugins/?manifest=<manifest_url>` — that lands in the
//!    `apps/plugin_app/` host page, which fetches + validates the
//!    manifest JSON and renders the manifest's `entry_html` inside
//!    a `sandbox="allow-scripts"` iframe (no `allow-same-origin`),
//!    so the plugin can't reach Figma's localStorage or cookies.
//!
//! All four routes are workspace-scoped. List is viewer+ (anyone in
//! the workspace can see what's installed); install / patch /
//! uninstall are admin-only. The audit log records install +
//! uninstall so admins can later trace where a plugin came from.

use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::Json;
use chrono::{DateTime, Utc};
use figma_domain::tenancy::WorkspaceRole;
use figma_protocol::rest::{
    InstallPluginRequest, PluginEntry, PluginsListResponse, UpdatePluginRequest,
};
use uuid::Uuid;

use crate::error::ApiError;
use crate::middleware::AuthClaims;
use crate::permissions::require_workspace_role;
use crate::state::AppState;

/// `GET /v1/workspaces/{id}/plugins` — list installed plugins for a
/// workspace. Viewer+ on the workspace (anyone who can see the
/// workspace can see which plugins are installed; gating who can
/// *enable* one is the admin's job via the PATCH endpoint).
pub async fn list_plugins(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(workspace_id): Path<Uuid>,
) -> Result<Json<PluginsListResponse>, ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Viewer).await?;

    let rows = sqlx::query!(
        r#"
        SELECT id, name, manifest_url, version, enabled,
               permissions AS "permissions: serde_json::Value",
               installed_at
        FROM workspace_plugins
        WHERE workspace_id = $1
        ORDER BY installed_at DESC
        "#,
        workspace_id,
    )
    .fetch_all(&state.pg)
    .await?;

    let plugins = rows
        .into_iter()
        .map(|r| PluginEntry {
            id: r.id,
            name: r.name,
            manifest_url: r.manifest_url,
            version: r.version,
            enabled: r.enabled,
            permissions: r.permissions,
            installed_at: r.installed_at,
        })
        .collect::<Vec<_>>();

    Ok(Json(PluginsListResponse { plugins }))
}

/// `POST /v1/workspaces/{id}/plugins` — install a plugin into a
/// workspace. Admin-only. The handler trusts the manifest URL —
/// actual manifest fetch + field validation happens client-side in
/// `apps/plugin_app/`. We just record the row so other members can
/// see what's installed and so admins can later disable / uninstall.
pub async fn install_plugin(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(workspace_id): Path<Uuid>,
    Json(req): Json<InstallPluginRequest>,
) -> Result<(StatusCode, Json<PluginEntry>), ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Admin).await?;

    let name = req.name.trim();
    let manifest_url = req.manifest_url.trim();
    let version = req.version.trim();
    if name.is_empty() {
        return Err(ApiError::BadRequest("name is required".into()));
    }
    if manifest_url.is_empty() {
        return Err(ApiError::BadRequest("manifest_url is required".into()));
    }
    if !(manifest_url.starts_with("http://") || manifest_url.starts_with("https://")) {
        return Err(ApiError::BadRequest(
            "manifest_url must be an http(s) URL".into(),
        ));
    }
    if version.is_empty() {
        return Err(ApiError::BadRequest("version is required".into()));
    }

    // Default permissions to `[]` when the caller omits the field
    // entirely (serde gives us `Value::Null`). The column is
    // `NOT NULL DEFAULT '[]'::jsonb`, but a null jsonb literal in
    // the INSERT would 23502 us.
    let permissions = match &req.permissions {
        serde_json::Value::Null => serde_json::Value::Array(Vec::new()),
        other => other.clone(),
    };

    let id = Uuid::new_v4();
    let row = sqlx::query!(
        r#"
        INSERT INTO workspace_plugins
            (id, workspace_id, name, manifest_url, version, installed_by, permissions)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        RETURNING id, name, manifest_url, version, enabled,
                  permissions AS "permissions: serde_json::Value",
                  installed_at AS "installed_at: DateTime<Utc>"
        "#,
        id,
        workspace_id,
        name,
        manifest_url,
        version,
        user_id,
        permissions,
    )
    .fetch_one(&state.pg)
    .await?;

    if let Err(e) = crate::audit::record(
        &state.pg,
        state.nats.as_ref(),
        workspace_id,
        Some(user_id),
        "plugin.installed",
        "plugin",
        Some(row.id),
        Some(&format!("name={} version={}", row.name, row.version)),
    )
    .await
    {
        tracing::warn!(error = ?e, "audit log write failed");
    }

    let entry = PluginEntry {
        id: row.id,
        name: row.name,
        manifest_url: row.manifest_url,
        version: row.version,
        enabled: row.enabled,
        permissions: row.permissions,
        installed_at: row.installed_at,
    };
    Ok((StatusCode::CREATED, Json(entry)))
}

/// `PATCH /v1/workspaces/{id}/plugins/{plugin_id}` — toggle a
/// plugin's `enabled` flag. Admin-only. Returns the updated row so
/// the admin UI doesn't need a re-fetch.
pub async fn update_plugin(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path((workspace_id, plugin_id)): Path<(Uuid, Uuid)>,
    Json(req): Json<UpdatePluginRequest>,
) -> Result<Json<PluginEntry>, ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Admin).await?;

    let Some(enabled) = req.enabled else {
        return Err(ApiError::BadRequest("no patchable fields supplied".into()));
    };

    let row = sqlx::query!(
        r#"
        UPDATE workspace_plugins
        SET enabled = $1
        WHERE id = $2 AND workspace_id = $3
        RETURNING id, name, manifest_url, version, enabled,
                  permissions AS "permissions: serde_json::Value",
                  installed_at AS "installed_at: DateTime<Utc>"
        "#,
        enabled,
        plugin_id,
        workspace_id,
    )
    .fetch_optional(&state.pg)
    .await?;
    let row = row.ok_or(ApiError::NotFound)?;

    if let Err(e) = crate::audit::record(
        &state.pg,
        state.nats.as_ref(),
        workspace_id,
        Some(user_id),
        if enabled {
            "plugin.enabled"
        } else {
            "plugin.disabled"
        },
        "plugin",
        Some(row.id),
        Some(&format!("name={}", row.name)),
    )
    .await
    {
        tracing::warn!(error = ?e, "audit log write failed");
    }

    Ok(Json(PluginEntry {
        id: row.id,
        name: row.name,
        manifest_url: row.manifest_url,
        version: row.version,
        enabled: row.enabled,
        permissions: row.permissions,
        installed_at: row.installed_at,
    }))
}

/// `DELETE /v1/workspaces/{id}/plugins/{plugin_id}` — uninstall a
/// plugin. Admin-only. 204 on success; 404 if the row is already
/// gone so the call is naturally idempotent from the client's POV.
pub async fn uninstall_plugin(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path((workspace_id, plugin_id)): Path<(Uuid, Uuid)>,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Admin).await?;

    // Pull `name` out before the delete so the audit row carries a
    // human-readable label without a second query.
    let row = sqlx::query!(
        r#"
        DELETE FROM workspace_plugins
        WHERE id = $1 AND workspace_id = $2
        RETURNING name
        "#,
        plugin_id,
        workspace_id,
    )
    .fetch_optional(&state.pg)
    .await?;

    let Some(row) = row else {
        return Err(ApiError::NotFound);
    };

    if let Err(e) = crate::audit::record(
        &state.pg,
        state.nats.as_ref(),
        workspace_id,
        Some(user_id),
        "plugin.uninstalled",
        "plugin",
        Some(plugin_id),
        Some(&format!("name={}", row.name)),
    )
    .await
    {
        tracing::warn!(error = ?e, "audit log write failed");
    }

    Ok(StatusCode::NO_CONTENT)
}
