//! Integration tests for the persistent workspace audit log
//! (`GET /v1/workspaces/{id}/admin/audit-log`) plus a few sanity
//! checks that the action-emitting handlers (workspace create,
//! member add) actually write a row.

mod common;

use axum::http::StatusCode;
use figma_protocol::rest::{
    AddMemberRequest, AuditLogResponse, CreateWorkspaceRequest, ErrorResponse, WorkspaceResponse,
};

use crate::common::*;

#[tokio::test]
async fn audit_log_records_workspace_creation() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let owner_token = login_user(&env.router, &owner).await.access_token;

    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest {
            name: "Audit WS".into(),
        },
        Some(&owner_token),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let ws: WorkspaceResponse = decode(&body);

    let (status, body) = send_get(
        &env.router,
        &format!("/v1/workspaces/{}/admin/audit-log", ws.id),
        Some(&owner_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let log: AuditLogResponse = decode(&body);
    let created_row = log
        .entries
        .iter()
        .find(|e| e.action == "workspace.created")
        .expect("workspace.created row must be present in fresh workspace's audit log");
    assert_eq!(created_row.target_type, "workspace");
    assert_eq!(created_row.target_id, Some(ws.id));
    assert_eq!(created_row.actor_user_id, Some(owner.id));
}

#[tokio::test]
async fn audit_log_records_member_added() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let bob = seed_user(&env.state).await;
    let owner_token = login_user(&env.router, &owner).await.access_token;

    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest {
            name: "Member Add WS".into(),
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
            user_id: bob.id,
            role: "editor".into(),
        },
        Some(&owner_token),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);

    let (status, body) = send_get(
        &env.router,
        &format!("/v1/workspaces/{}/admin/audit-log", ws.id),
        Some(&owner_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let log: AuditLogResponse = decode(&body);
    assert!(
        log.entries.iter().any(|e| e.action == "member.added"
            && e.actor_user_id == Some(owner.id)
            && e.target_id == Some(bob.id)),
        "member.added row missing from log: {:?}",
        log.entries.iter().map(|e| &e.action).collect::<Vec<_>>(),
    );
}

#[tokio::test]
async fn audit_log_filters_by_action() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let bob = seed_user(&env.state).await;
    let owner_token = login_user(&env.router, &owner).await.access_token;

    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest {
            name: "Filter Action WS".into(),
        },
        Some(&owner_token),
    )
    .await;
    let ws: WorkspaceResponse = decode(&body);

    // Drive two different actions so the filter actually has something
    // to choose between.
    let (_, _) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{}/members", ws.id),
        &AddMemberRequest {
            user_id: bob.id,
            role: "viewer".into(),
        },
        Some(&owner_token),
    )
    .await;

    let (status, body) = send_get(
        &env.router,
        &format!(
            "/v1/workspaces/{}/admin/audit-log?action=workspace.created",
            ws.id
        ),
        Some(&owner_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let log: AuditLogResponse = decode(&body);
    assert!(!log.entries.is_empty(), "expected at least one row");
    assert!(
        log.entries.iter().all(|e| e.action == "workspace.created"),
        "filter leaked non-matching rows: {:?}",
        log.entries.iter().map(|e| &e.action).collect::<Vec<_>>(),
    );
}

#[tokio::test]
async fn audit_log_filters_by_actor() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let other = seed_user(&env.state).await;
    let owner_token = login_user(&env.router, &owner).await.access_token;

    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest {
            name: "Filter Actor WS".into(),
        },
        Some(&owner_token),
    )
    .await;
    let ws: WorkspaceResponse = decode(&body);

    // Filtering on a user who has produced no audit rows for this
    // workspace must return an empty list — the JOIN to `users` would
    // resolve their display name, but `actor_user_id = $3` filters
    // everyone else out.
    let (status, body) = send_get(
        &env.router,
        &format!(
            "/v1/workspaces/{}/admin/audit-log?actor={}",
            ws.id, other.id
        ),
        Some(&owner_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let log: AuditLogResponse = decode(&body);
    assert!(
        log.entries.is_empty(),
        "expected empty list for non-actor, got: {:?}",
        log.entries.iter().map(|e| &e.action).collect::<Vec<_>>(),
    );

    // Sanity — filtering on the actual actor surfaces at least one row.
    let (status, body) = send_get(
        &env.router,
        &format!(
            "/v1/workspaces/{}/admin/audit-log?actor={}",
            ws.id, owner.id
        ),
        Some(&owner_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let log: AuditLogResponse = decode(&body);
    assert!(
        !log.entries.is_empty(),
        "owner's audit rows should not be empty after workspace creation",
    );
}

#[tokio::test]
async fn audit_log_admin_only() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let viewer = seed_user(&env.state).await;
    let owner_token = login_user(&env.router, &owner).await.access_token;
    let viewer_token = login_user(&env.router, &viewer).await.access_token;

    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest {
            name: "Admin Only WS".into(),
        },
        Some(&owner_token),
    )
    .await;
    let ws: WorkspaceResponse = decode(&body);

    // Add the second user as a viewer — they have access to the
    // workspace but are below the Admin threshold the audit-log
    // handler requires.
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
    assert_eq!(status, StatusCode::CREATED);

    let (status, body) = send_get(
        &env.router,
        &format!("/v1/workspaces/{}/admin/audit-log", ws.id),
        Some(&viewer_token),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "forbidden");
}
