//! Integration tests for the M0+ workspace plugin registry:
//!   - `GET    /v1/workspaces/{id}/plugins`
//!   - `POST   /v1/workspaces/{id}/plugins`
//!   - `PATCH  /v1/workspaces/{id}/plugins/{plugin_id}`
//!   - `DELETE /v1/workspaces/{id}/plugins/{plugin_id}`
//!
//! Install / patch / uninstall are admin-only; list is viewer+ on
//! the owning workspace.

mod common;

use axum::http::StatusCode;
use figma_protocol::rest::{
    AddMemberRequest, CreateWorkspaceRequest, ErrorResponse, InstallPluginRequest, PluginEntry,
    PluginsListResponse, UpdatePluginRequest, WorkspaceResponse,
};

use crate::common::*;

/// Standard fixture: owner + workspace owned by them. Every plugin
/// test starts from this — the owner satisfies Admin+ for install /
/// patch / uninstall, and any other user can be added as a member
/// at a lower role to drive the 403 branches.
async fn fixture_owner_with_ws(env: &TestEnv) -> (SeededUser, String, uuid::Uuid) {
    let owner = seed_user(&env.state).await;
    let token = login_user(&env.router, &owner).await.access_token;
    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest {
            name: "Plugin Test WS".into(),
        },
        Some(&token),
    )
    .await;
    let ws: WorkspaceResponse = decode(&body);
    (owner, token, ws.id)
}

/// Build a manifest URL that's unique per call so two installs in
/// the same test don't collide on any future uniqueness constraint
/// the schema might add.
fn fresh_manifest_url() -> String {
    format!(
        "https://plugins.figma-test.local/{}/manifest.json",
        uuid::Uuid::new_v4()
    )
}

#[tokio::test]
async fn install_plugin_admin_only() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let viewer = seed_user(&env.state).await;
    let owner_token = login_user(&env.router, &owner).await.access_token;
    let viewer_token = login_user(&env.router, &viewer).await.access_token;

    // Owner creates the workspace; viewer is added at the lowest
    // role so they can SEE the workspace (so the failure isn't
    // "you're not a member") but fall short of the Admin floor
    // `install_plugin` enforces.
    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest {
            name: "Plugin Admin Only WS".into(),
        },
        Some(&owner_token),
    )
    .await;
    let ws: WorkspaceResponse = decode(&body);
    let (status, _) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{}/members", ws.id),
        &AddMemberRequest {
            user_id: viewer.id,
            role: "viewer".into(),
        },
        Some(&owner_token),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "seed viewer membership");

    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{}/plugins", ws.id),
        &InstallPluginRequest {
            name: "Test Plugin".into(),
            manifest_url: fresh_manifest_url(),
            version: "1.0.0".into(),
            permissions: serde_json::Value::Array(Vec::new()),
        },
        Some(&viewer_token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::FORBIDDEN,
        "viewer must be rejected; body: {}",
        String::from_utf8_lossy(&body),
    );
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "forbidden");
}

#[tokio::test]
async fn install_plugin_creates_row() {
    let env = make_env().await;
    let (_owner, token, ws_id) = fixture_owner_with_ws(&env).await;

    let manifest_url = fresh_manifest_url();
    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{ws_id}/plugins"),
        &InstallPluginRequest {
            name: "My Plugin".into(),
            manifest_url: manifest_url.clone(),
            version: "0.3.1".into(),
            permissions: serde_json::json!(["read_doc"]),
        },
        Some(&token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::CREATED,
        "install failed: {}",
        String::from_utf8_lossy(&body),
    );
    let created: PluginEntry = decode(&body);
    assert_eq!(created.name, "My Plugin");
    assert_eq!(created.manifest_url, manifest_url);
    assert_eq!(created.version, "0.3.1");
    // Default `enabled` is true at the DB layer; install handler
    // doesn't override.
    assert!(created.enabled);

    // List must surface the freshly-installed plugin.
    let (status, body) = send_get(
        &env.router,
        &format!("/v1/workspaces/{ws_id}/plugins"),
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let list: PluginsListResponse = decode(&body);
    assert!(
        list.plugins.iter().any(|p| p.id == created.id),
        "newly-installed plugin missing from list",
    );
}

#[tokio::test]
async fn list_plugins_returns_all() {
    let env = make_env().await;
    let (_owner, token, ws_id) = fixture_owner_with_ws(&env).await;

    // Install three distinct plugins so the list query has to walk
    // multiple rows. Manifest URLs are uuid-suffixed so the
    // INSERTs can't collide.
    let mut installed_ids = Vec::new();
    for i in 1..=3 {
        let (status, body) = send_json(
            &env.router,
            "POST",
            &format!("/v1/workspaces/{ws_id}/plugins"),
            &InstallPluginRequest {
                name: format!("Plugin {i}"),
                manifest_url: fresh_manifest_url(),
                version: format!("1.0.{i}"),
                permissions: serde_json::Value::Array(Vec::new()),
            },
            Some(&token),
        )
        .await;
        assert_eq!(status, StatusCode::CREATED, "install {i} failed");
        let p: PluginEntry = decode(&body);
        installed_ids.push(p.id);
    }

    let (status, body) = send_get(
        &env.router,
        &format!("/v1/workspaces/{ws_id}/plugins"),
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let list: PluginsListResponse = decode(&body);
    for id in &installed_ids {
        assert!(
            list.plugins.iter().any(|p| p.id == *id),
            "expected plugin {id} in list",
        );
    }
    // The list may contain other rows from other tests sharing the
    // workspace pool — assert lower bound rather than exact count.
    assert!(
        list.plugins.len() >= installed_ids.len(),
        "list size shrank below installed set",
    );
}

#[tokio::test]
async fn patch_plugin_toggles_enabled() {
    let env = make_env().await;
    let (_owner, token, ws_id) = fixture_owner_with_ws(&env).await;

    let (_, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{ws_id}/plugins"),
        &InstallPluginRequest {
            name: "Togglable".into(),
            manifest_url: fresh_manifest_url(),
            version: "1.0.0".into(),
            permissions: serde_json::Value::Array(Vec::new()),
        },
        Some(&token),
    )
    .await;
    let created: PluginEntry = decode(&body);
    assert!(created.enabled, "newly-installed plugin should be enabled");

    // Flip `enabled = false` via PATCH.
    let (status, body) = send_json(
        &env.router,
        "PATCH",
        &format!("/v1/workspaces/{ws_id}/plugins/{}", created.id),
        &UpdatePluginRequest {
            enabled: Some(false),
        },
        Some(&token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::OK,
        "patch failed: {}",
        String::from_utf8_lossy(&body),
    );
    let updated: PluginEntry = decode(&body);
    assert!(!updated.enabled, "PATCH response should show enabled=false");

    // Re-fetch via list and confirm the row is persisted.
    let (_, body) = send_get(
        &env.router,
        &format!("/v1/workspaces/{ws_id}/plugins"),
        Some(&token),
    )
    .await;
    let list: PluginsListResponse = decode(&body);
    let row = list
        .plugins
        .iter()
        .find(|p| p.id == created.id)
        .expect("plugin still in list");
    assert!(!row.enabled, "list should reflect enabled=false");
}

#[tokio::test]
async fn delete_plugin_removes_row() {
    let env = make_env().await;
    let (_owner, token, ws_id) = fixture_owner_with_ws(&env).await;

    let (_, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{ws_id}/plugins"),
        &InstallPluginRequest {
            name: "Removable".into(),
            manifest_url: fresh_manifest_url(),
            version: "1.0.0".into(),
            permissions: serde_json::Value::Array(Vec::new()),
        },
        Some(&token),
    )
    .await;
    let created: PluginEntry = decode(&body);

    let (status, _) = send_delete(
        &env.router,
        &format!("/v1/workspaces/{ws_id}/plugins/{}", created.id),
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);

    let (status, body) = send_get(
        &env.router,
        &format!("/v1/workspaces/{ws_id}/plugins"),
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let list: PluginsListResponse = decode(&body);
    assert!(
        !list.plugins.iter().any(|p| p.id == created.id),
        "deleted plugin must not appear in list",
    );
}
