//! Project Trash API contract.
//!
//! Every test creates isolated users/workspaces/projects and only mutates that
//! synthetic data. The contract intentionally keeps Trash listing readable to
//! workspace viewers while restore/permanent purge require workspace admin.

mod common;

use axum::http::StatusCode;
use chrono::{Duration, Utc};
use figma_protocol::rest::{
    AddMemberRequest, CreateDocumentRequest, CreateProjectRequest, CreateWorkspaceRequest,
    DocumentResponse, ErrorResponse, ProjectResponse, ProjectsListResponse, UpdateMemberRequest,
    WorkspaceResponse,
};
use serde_json::json;

use crate::common::*;

async fn create_workspace(env: &TestEnv, token: &str, name: &str) -> WorkspaceResponse {
    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest { name: name.into() },
        Some(token),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    decode(&body)
}

async fn create_project(
    env: &TestEnv,
    token: &str,
    workspace: &WorkspaceResponse,
    name: &str,
) -> ProjectResponse {
    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{}/projects", workspace.id),
        &CreateProjectRequest { name: name.into() },
        Some(token),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    decode(&body)
}

#[tokio::test]
async fn project_trash_list_restore_and_purge_preserve_documents() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let owner_token = login_user(&env.router, &owner).await.access_token;
    let workspace = create_workspace(&env, &owner_token, "Trash lifecycle").await;
    let older = create_project(&env, &owner_token, &workspace, "Older").await;
    let newer = create_project(&env, &owner_token, &workspace, "Newer").await;

    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/documents",
        &CreateDocumentRequest {
            workspace_id: workspace.id,
            project_id: Some(older.id),
            name: "Survives project purge".into(),
            draft: false,
            kind: None,
        },
        Some(&owner_token),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let document: DocumentResponse = decode(&body);

    for project in [&older, &newer] {
        let (status, _) = send_delete(
            &env.router,
            &format!("/v1/projects/{}", project.id),
            Some(&owner_token),
        )
        .await;
        assert_eq!(status, StatusCode::NO_CONTENT);
    }

    // Pin deterministic deletion times so the response-order assertion cannot
    // depend on scheduler or database clock resolution.
    let older_deleted_at = Utc::now() - Duration::minutes(2);
    let newer_deleted_at = Utc::now() - Duration::minutes(1);
    sqlx::query("UPDATE projects SET deleted_at = $2 WHERE id = $1")
        .bind(older.id)
        .bind(older_deleted_at)
        .execute(&env.state.pg)
        .await
        .expect("stamp older project deletion");
    sqlx::query("UPDATE projects SET deleted_at = $2 WHERE id = $1")
        .bind(newer.id)
        .bind(newer_deleted_at)
        .execute(&env.state.pg)
        .await
        .expect("stamp newer project deletion");

    let (status, body) = send_get(
        &env.router,
        &format!("/v1/workspaces/{}/projects?trash=true", workspace.id),
        Some(&owner_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let trash: ProjectsListResponse = decode(&body);
    assert_eq!(
        trash
            .projects
            .iter()
            .map(|project| project.id)
            .collect::<Vec<_>>(),
        vec![newer.id, older.id]
    );
    assert_eq!(trash.projects[0].deleted_at, Some(newer_deleted_at));
    assert_eq!(trash.projects[1].deleted_at, Some(older_deleted_at));

    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/projects/{}/restore", newer.id),
        &json!({}),
        Some(&owner_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let restored: ProjectResponse = decode(&body);
    assert_eq!(restored.id, newer.id);
    assert_eq!(restored.deleted_at, None);

    let (status, _) = send_delete(
        &env.router,
        &format!("/v1/projects/{}?purge=true", newer.id),
        Some(&owner_token),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    let (status, _) = send_delete(
        &env.router,
        &format!("/v1/projects/{}?purge=true", older.id),
        Some(&owner_token),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);

    let (status, body) = send_get(
        &env.router,
        &format!("/v1/documents/{}", document.id),
        Some(&owner_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let surviving_document: DocumentResponse = decode(&body);
    assert_eq!(surviving_document.project_id, None);

    let (status, _) = send_json(
        &env.router,
        "POST",
        &format!("/v1/projects/{}/restore", older.id),
        &json!({}),
        Some(&owner_token),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn project_trash_is_authenticated_tenant_scoped_and_admin_mutated() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let viewer = seed_user(&env.state).await;
    let outsider = seed_user(&env.state).await;
    let owner_token = login_user(&env.router, &owner).await.access_token;
    let viewer_token = login_user(&env.router, &viewer).await.access_token;
    let outsider_token = login_user(&env.router, &outsider).await.access_token;
    let workspace = create_workspace(&env, &owner_token, "Trash permissions").await;
    let project = create_project(&env, &owner_token, &workspace, "Permission target").await;

    let (status, _) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{}/members", workspace.id),
        &AddMemberRequest {
            user_id: viewer.id,
            role: "viewer".into(),
        },
        Some(&owner_token),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);

    let (status, _) = send_delete(
        &env.router,
        &format!("/v1/projects/{}", project.id),
        Some(&owner_token),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);

    let trash_uri = format!("/v1/workspaces/{}/projects?trash=true", workspace.id);
    let (status, _) = send_get(&env.router, &trash_uri, None).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let (status, _) = send_get(&env.router, &trash_uri, Some(&outsider_token)).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (status, body) = send_get(&env.router, &trash_uri, Some(&viewer_token)).await;
    assert_eq!(status, StatusCode::OK);
    let viewer_list: ProjectsListResponse = decode(&body);
    assert_eq!(viewer_list.projects.len(), 1);
    assert_eq!(viewer_list.projects[0].id, project.id);
    assert!(viewer_list.projects[0].deleted_at.is_some());

    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/projects/{}/restore", project.id),
        &json!({}),
        Some(&viewer_token),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let error: ErrorResponse = decode(&body);
    assert_eq!(error.code, "forbidden");

    let (status, _) = send_delete(
        &env.router,
        &format!("/v1/projects/{}?purge=true", project.id),
        Some(&viewer_token),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);

    let (status, _) = send_json(
        &env.router,
        "PATCH",
        &format!("/v1/workspaces/{}/members/{}", workspace.id, viewer.id),
        &UpdateMemberRequest {
            role: "admin".into(),
        },
        Some(&owner_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);

    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/projects/{}/restore", project.id),
        &json!({}),
        Some(&viewer_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let restored: ProjectResponse = decode(&body);
    assert_eq!(restored.deleted_at, None);
}
