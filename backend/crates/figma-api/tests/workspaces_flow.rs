//! Integration tests for workspaces + members + projects + documents + share.
//!
//! See `tests/auth_flow.rs` for env-var requirements (DATABASE_URL, REDIS_URL).
//! Each test seeds its own users with UUID-suffixed emails to avoid collisions.

mod common;

use axum::http::StatusCode;
use figma_protocol::rest::{
    AddMemberRequest, CreateDocumentRequest, CreateProjectRequest, CreateWorkspaceRequest,
    DocumentResponse, DocumentsListResponse, ErrorResponse, MembersListResponse, ProjectResponse,
    ProjectsListResponse, RealtimeSessionResponse, ShareEntryResponse, ShareListResponse,
    UpdateDocumentRequest, UpdateMemberRequest, UpdateProjectRequest, UpdateWorkspaceRequest,
    UpsertShareRequest, ViewersResponse, WorkspaceResponse, WorkspacesListResponse,
};
use figma_storage::presence;

use crate::common::*;

#[tokio::test]
async fn workspace_create_makes_caller_owner_and_listable() {
    let env = make_env().await;
    let alice = seed_user(&env.state).await;
    let token = login_user(&env.router, &alice).await.access_token;

    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest {
            name: "Alice's Space".into(),
        },
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let ws: WorkspaceResponse = decode(&body);
    assert_eq!(ws.name, "Alice's Space");
    assert_eq!(ws.plan, "free");
    assert_eq!(ws.your_role.as_deref(), Some("owner"));

    let (status, body) = send_get(&env.router, "/v1/workspaces", Some(&token)).await;
    assert_eq!(status, StatusCode::OK);
    let list: WorkspacesListResponse = decode(&body);
    assert!(list.workspaces.iter().any(|w| w.id == ws.id));
}

#[tokio::test]
async fn workspace_tenant_isolation_other_user_gets_404() {
    let env = make_env().await;
    let alice = seed_user(&env.state).await;
    let bob = seed_user(&env.state).await;

    let alice_token = login_user(&env.router, &alice).await.access_token;
    let bob_token = login_user(&env.router, &bob).await.access_token;

    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest {
            name: "Alice Only".into(),
        },
        Some(&alice_token),
    )
    .await;
    let ws: WorkspaceResponse = decode(&body);

    let (status, body) = send_get(
        &env.router,
        &format!("/v1/workspaces/{}", ws.id),
        Some(&bob_token),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "not_found");
}

#[tokio::test]
async fn workspace_update_requires_admin_role() {
    let env = make_env().await;
    let alice = seed_user(&env.state).await;
    let bob = seed_user(&env.state).await;
    let alice_token = login_user(&env.router, &alice).await.access_token;
    let bob_token = login_user(&env.router, &bob).await.access_token;

    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest { name: "WS".into() },
        Some(&alice_token),
    )
    .await;
    let ws: WorkspaceResponse = decode(&body);

    // Add bob as viewer.
    let (status, _) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{}/members", ws.id),
        &AddMemberRequest {
            user_id: bob.id,
            role: "viewer".into(),
        },
        Some(&alice_token),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);

    // Bob (viewer) cannot rename the workspace.
    let (status, _) = send_json(
        &env.router,
        "PATCH",
        &format!("/v1/workspaces/{}", ws.id),
        &UpdateWorkspaceRequest {
            name: Some("Bob's Rename".into()),
            plan: None,
        },
        Some(&bob_token),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn only_owner_can_delete_workspace() {
    let env = make_env().await;
    let alice = seed_user(&env.state).await;
    let bob = seed_user(&env.state).await;
    let alice_token = login_user(&env.router, &alice).await.access_token;
    let bob_token = login_user(&env.router, &bob).await.access_token;

    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest { name: "WS".into() },
        Some(&alice_token),
    )
    .await;
    let ws: WorkspaceResponse = decode(&body);

    // Add bob as admin (admin can't delete workspace).
    send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{}/members", ws.id),
        &AddMemberRequest {
            user_id: bob.id,
            role: "admin".into(),
        },
        Some(&alice_token),
    )
    .await;

    let (status, _) = send_delete(
        &env.router,
        &format!("/v1/workspaces/{}", ws.id),
        Some(&bob_token),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);

    let (status, _) = send_delete(
        &env.router,
        &format!("/v1/workspaces/{}", ws.id),
        Some(&alice_token),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
}

#[tokio::test]
async fn last_owner_cannot_be_removed() {
    let env = make_env().await;
    let alice = seed_user(&env.state).await;
    let alice_token = login_user(&env.router, &alice).await.access_token;

    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest { name: "WS".into() },
        Some(&alice_token),
    )
    .await;
    let ws: WorkspaceResponse = decode(&body);

    let (status, body) = send_delete(
        &env.router,
        &format!("/v1/workspaces/{}/members/{}", ws.id, alice.id),
        Some(&alice_token),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "conflict");
}

#[tokio::test]
async fn member_role_upgrade_unlocks_create_actions() {
    let env = make_env().await;
    let alice = seed_user(&env.state).await;
    let bob = seed_user(&env.state).await;
    let alice_token = login_user(&env.router, &alice).await.access_token;
    let bob_token = login_user(&env.router, &bob).await.access_token;

    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest { name: "WS".into() },
        Some(&alice_token),
    )
    .await;
    let ws: WorkspaceResponse = decode(&body);

    // Alice adds bob as viewer.
    send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{}/members", ws.id),
        &AddMemberRequest {
            user_id: bob.id,
            role: "viewer".into(),
        },
        Some(&alice_token),
    )
    .await;

    // Viewer cannot create a project.
    let (status, _) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{}/projects", ws.id),
        &CreateProjectRequest { name: "P1".into() },
        Some(&bob_token),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);

    // Promote bob to editor.
    let (status, _) = send_json(
        &env.router,
        "PATCH",
        &format!("/v1/workspaces/{}/members/{}", ws.id, bob.id),
        &UpdateMemberRequest {
            role: "editor".into(),
        },
        Some(&alice_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);

    // Now bob CAN create a project.
    let (status, _) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{}/projects", ws.id),
        &CreateProjectRequest { name: "P1".into() },
        Some(&bob_token),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
}

#[tokio::test]
async fn project_lifecycle_in_workspace() {
    let env = make_env().await;
    let alice = seed_user(&env.state).await;
    let alice_token = login_user(&env.router, &alice).await.access_token;

    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest {
            name: "WS-proj".into(),
        },
        Some(&alice_token),
    )
    .await;
    let ws: WorkspaceResponse = decode(&body);

    // Create
    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{}/projects", ws.id),
        &CreateProjectRequest {
            name: "Design Sprint".into(),
        },
        Some(&alice_token),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let project: ProjectResponse = decode(&body);
    assert_eq!(project.name, "Design Sprint");
    assert_eq!(project.workspace_id, ws.id);

    // List
    let (status, body) = send_get(
        &env.router,
        &format!("/v1/workspaces/{}/projects", ws.id),
        Some(&alice_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let list: ProjectsListResponse = decode(&body);
    assert!(list.projects.iter().any(|p| p.id == project.id));

    // Rename
    let (status, body) = send_json(
        &env.router,
        "PATCH",
        &format!("/v1/projects/{}", project.id),
        &UpdateProjectRequest {
            name: Some("Renamed".into()),
            archived: None,
            description: None,
        },
        Some(&alice_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let renamed: ProjectResponse = decode(&body);
    assert_eq!(renamed.name, "Renamed");

    // Delete
    let (status, _) = send_delete(
        &env.router,
        &format!("/v1/projects/{}", project.id),
        Some(&alice_token),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);

    // List again — should be empty.
    let (_, body) = send_get(
        &env.router,
        &format!("/v1/workspaces/{}/projects", ws.id),
        Some(&alice_token),
    )
    .await;
    let list: ProjectsListResponse = decode(&body);
    assert!(!list.projects.iter().any(|p| p.id == project.id));
}

#[tokio::test]
async fn document_lifecycle_scoped_to_workspace() {
    let env = make_env().await;
    let alice = seed_user(&env.state).await;
    let alice_token = login_user(&env.router, &alice).await.access_token;

    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest { name: "WS".into() },
        Some(&alice_token),
    )
    .await;
    let ws: WorkspaceResponse = decode(&body);

    // Create
    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/documents",
        &CreateDocumentRequest {
            workspace_id: ws.id,
            project_id: None,
            name: "Untitled".into(),
            draft: false,
            kind: None,
        },
        Some(&alice_token),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let doc: DocumentResponse = decode(&body);
    assert_eq!(doc.owner_user_id, alice.id);
    assert_eq!(doc.your_role.as_deref(), Some("owner"));

    // Get
    let (status, body) = send_get(
        &env.router,
        &format!("/v1/documents/{}", doc.id),
        Some(&alice_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let fetched: DocumentResponse = decode(&body);
    assert_eq!(fetched.id, doc.id);
    assert_eq!(fetched.document_revision, Some(0));

    // List by workspace
    let (status, body) = send_get(
        &env.router,
        &format!("/v1/documents?workspace={}", ws.id),
        Some(&alice_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let list: DocumentsListResponse = decode(&body);
    assert!(list.documents.iter().any(|d| d.id == doc.id));

    // Rename
    let (status, _) = send_json(
        &env.router,
        "PATCH",
        &format!("/v1/documents/{}", doc.id),
        &UpdateDocumentRequest {
            name: Some("Renamed Doc".into()),
            project_id: None,
        },
        Some(&alice_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);

    // Soft-delete
    let (status, _) = send_delete(
        &env.router,
        &format!("/v1/documents/{}", doc.id),
        Some(&alice_token),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);

    // After delete: list excludes it; get returns 404
    let (_, body) = send_get(
        &env.router,
        &format!("/v1/documents?workspace={}", ws.id),
        Some(&alice_token),
    )
    .await;
    let list: DocumentsListResponse = decode(&body);
    assert!(!list.documents.iter().any(|d| d.id == doc.id));

    let (status, _) = send_get(
        &env.router,
        &format!("/v1/documents/{}", doc.id),
        Some(&alice_token),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn document_share_grants_access_to_non_member() {
    let env = make_env().await;
    let alice = seed_user(&env.state).await;
    let charlie = seed_user(&env.state).await; // not a workspace member
    let alice_token = login_user(&env.router, &alice).await.access_token;
    let charlie_token = login_user(&env.router, &charlie).await.access_token;

    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest { name: "WS".into() },
        Some(&alice_token),
    )
    .await;
    let ws: WorkspaceResponse = decode(&body);

    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/documents",
        &CreateDocumentRequest {
            workspace_id: ws.id,
            project_id: None,
            name: "Shared Doc".into(),
            draft: false,
            kind: None,
        },
        Some(&alice_token),
    )
    .await;
    let doc: DocumentResponse = decode(&body);

    // Charlie cannot see it.
    let (status, _) = send_get(
        &env.router,
        &format!("/v1/documents/{}", doc.id),
        Some(&charlie_token),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);

    // Alice shares as viewer.
    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/documents/{}/share", doc.id),
        &UpsertShareRequest {
            principal_type: "user".into(),
            principal_id: charlie.id,
            role: "viewer".into(),
        },
        Some(&alice_token),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let share: ShareEntryResponse = decode(&body);
    assert_eq!(share.principal_id, charlie.id);

    let invite_receipt = sqlx::query_as::<_, (String, String, Option<uuid::Uuid>, String, String)>(
        r#"
        SELECT flow, source_kind, recipient_user_id, recipient_domain, provider
        FROM email_delivery_receipts
        WHERE flow = 'document_invite'
          AND source_id = $1
          AND recipient_user_id = $2
        "#,
    )
    .bind(doc.id)
    .bind(charlie.id)
    .fetch_one(&env.state.pg)
    .await
    .expect("read document-invite provider acceptance receipt");
    assert_eq!(invite_receipt.0, "document_invite");
    assert_eq!(invite_receipt.1, "document");
    assert_eq!(invite_receipt.2, Some(charlie.id));
    assert_eq!(invite_receipt.3, "figma-test.local");
    assert_eq!(invite_receipt.4, "log");

    // Charlie can now read.
    let (status, body) = send_get(
        &env.router,
        &format!("/v1/documents/{}", doc.id),
        Some(&charlie_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let fetched: DocumentResponse = decode(&body);
    assert_eq!(fetched.your_role.as_deref(), Some("viewer"));

    // Global Shared files: caller can discover direct ACL shares
    // without the files app knowing or selecting the document's
    // home workspace.
    let (status, body) = send_get(
        &env.router,
        "/v1/documents?shared_with_me=true",
        Some(&charlie_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let global_shared: DocumentsListResponse = decode(&body);
    assert!(global_shared.documents.iter().any(|d| d.id == doc.id));

    // Opening the document stamps caller-specific recents. It must
    // not depend on workspace membership because explicit file ACL is
    // enough to view the doc.
    let (status, _) = send_json(
        &env.router,
        "POST",
        &format!("/v1/documents/{}/viewed", doc.id),
        &serde_json::json!({}),
        Some(&charlie_token),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);

    let (status, body) = send_get(
        &env.router,
        "/v1/documents?recent=true",
        Some(&charlie_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let recents: DocumentsListResponse = decode(&body);
    let recent = recents
        .documents
        .iter()
        .find(|d| d.id == doc.id)
        .expect("shared opened doc appears in global recents");
    assert!(recent.last_viewed_at.is_some());

    // Share list visible to alice.
    let (status, body) = send_get(
        &env.router,
        &format!("/v1/documents/{}/share", doc.id),
        Some(&alice_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let list: ShareListResponse = decode(&body);
    assert!(list.shares.iter().any(|s| s.principal_id == charlie.id));

    // Alice unshares.
    let (status, _) = send_delete(
        &env.router,
        &format!("/v1/documents/{}/share/{}", doc.id, charlie.id),
        Some(&alice_token),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);

    // Charlie loses access.
    let (status, _) = send_get(
        &env.router,
        &format!("/v1/documents/{}", doc.id),
        Some(&charlie_token),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn moving_a_draft_requires_workspace_editor_access() {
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
            name: "Move permission workspace".into(),
        },
        Some(&owner_token),
    )
    .await;
    let workspace: WorkspaceResponse = decode(&body);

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

    let (_, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{}/projects", workspace.id),
        &CreateProjectRequest {
            name: "Destination".into(),
        },
        Some(&owner_token),
    )
    .await;
    let project: ProjectResponse = decode(&body);

    // Viewers may create personal drafts, and remain the file owner, but file
    // ownership must not let them change project-inherited permissions.
    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/documents",
        &CreateDocumentRequest {
            workspace_id: workspace.id,
            project_id: None,
            name: "Viewer draft".into(),
            draft: true,
            kind: None,
        },
        Some(&viewer_token),
    )
    .await;
    let draft: DocumentResponse = decode(&body);
    assert_eq!(draft.owner_user_id, viewer.id);

    let (status, _) = send_json(
        &env.router,
        "PATCH",
        &format!("/v1/documents/{}", draft.id),
        &UpdateDocumentRequest {
            name: None,
            project_id: Some(Some(project.id)),
        },
        Some(&viewer_token),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);

    let (status, _) = send_json(
        &env.router,
        "PATCH",
        &format!("/v1/workspaces/{}/members/{}", workspace.id, viewer.id),
        &UpdateMemberRequest {
            role: "editor".into(),
        },
        Some(&owner_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);

    let (status, body) = send_json(
        &env.router,
        "PATCH",
        &format!("/v1/documents/{}", draft.id),
        &UpdateDocumentRequest {
            name: None,
            project_id: Some(Some(project.id)),
        },
        Some(&viewer_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let moved: DocumentResponse = decode(&body);
    assert_eq!(moved.project_id, Some(project.id));
}

#[tokio::test]
async fn create_document_with_project_in_other_workspace_is_rejected() {
    let env = make_env().await;
    let alice = seed_user(&env.state).await;
    let alice_token = login_user(&env.router, &alice).await.access_token;

    // ws_a + project_a
    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest { name: "A".into() },
        Some(&alice_token),
    )
    .await;
    let ws_a: WorkspaceResponse = decode(&body);
    let (_, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{}/projects", ws_a.id),
        &CreateProjectRequest { name: "PA".into() },
        Some(&alice_token),
    )
    .await;
    let project_a: ProjectResponse = decode(&body);

    // ws_b (alice owns both)
    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest { name: "B".into() },
        Some(&alice_token),
    )
    .await;
    let ws_b: WorkspaceResponse = decode(&body);

    // Creating a doc in ws_b that references project_a (in ws_a) must fail.
    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/documents",
        &CreateDocumentRequest {
            workspace_id: ws_b.id,
            project_id: Some(project_a.id),
            name: "wrong".into(),
            draft: false,
            kind: None,
        },
        Some(&alice_token),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "bad_request");
}

#[tokio::test]
async fn members_list_includes_owner_and_added() {
    let env = make_env().await;
    let alice = seed_user(&env.state).await;
    let bob = seed_user(&env.state).await;
    let alice_token = login_user(&env.router, &alice).await.access_token;

    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest { name: "WS".into() },
        Some(&alice_token),
    )
    .await;
    let ws: WorkspaceResponse = decode(&body);

    send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{}/members", ws.id),
        &AddMemberRequest {
            user_id: bob.id,
            role: "editor".into(),
        },
        Some(&alice_token),
    )
    .await;

    let (status, body) = send_get(
        &env.router,
        &format!("/v1/workspaces/{}/members", ws.id),
        Some(&alice_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let list: MembersListResponse = decode(&body);
    assert_eq!(list.members.len(), 2);
    assert!(list
        .members
        .iter()
        .any(|m| m.user_id == alice.id && m.role == "owner"));
    assert!(list
        .members
        .iter()
        .any(|m| m.user_id == bob.id && m.role == "editor"));
}

#[tokio::test]
async fn acl_strict_precedence_can_downgrade_workspace_admin() {
    // Per the locked rule: doc owner > document ACL > workspace role.
    // A workspace admin with an explicit ACL of "viewer" on a doc is
    // effectively a viewer for that doc and cannot edit it.
    let env = make_env().await;
    let alice = seed_user(&env.state).await;
    let bob = seed_user(&env.state).await;
    let alice_token = login_user(&env.router, &alice).await.access_token;
    let bob_token = login_user(&env.router, &bob).await.access_token;

    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest { name: "WS".into() },
        Some(&alice_token),
    )
    .await;
    let ws: WorkspaceResponse = decode(&body);

    // Bob is a workspace admin — by workspace role alone he'd be doc owner.
    send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{}/members", ws.id),
        &AddMemberRequest {
            user_id: bob.id,
            role: "admin".into(),
        },
        Some(&alice_token),
    )
    .await;

    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/documents",
        &CreateDocumentRequest {
            workspace_id: ws.id,
            project_id: None,
            name: "Sensitive".into(),
            draft: false,
            kind: None,
        },
        Some(&alice_token),
    )
    .await;
    let doc: DocumentResponse = decode(&body);

    // Alice (doc owner) pins bob to viewer via ACL.
    send_json(
        &env.router,
        "POST",
        &format!("/v1/documents/{}/share", doc.id),
        &UpsertShareRequest {
            principal_type: "user".into(),
            principal_id: bob.id,
            role: "viewer".into(),
        },
        Some(&alice_token),
    )
    .await;

    // Bob reads the doc as viewer (workspace admin -> downgraded).
    let (status, body) = send_get(
        &env.router,
        &format!("/v1/documents/{}", doc.id),
        Some(&bob_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let fetched: DocumentResponse = decode(&body);
    assert_eq!(fetched.your_role.as_deref(), Some("viewer"));

    // The short-lived realtime token must preserve that downgrade;
    // otherwise a viewer could bypass REST permissions by sending a
    // raw CRDT update over WebSocket.
    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/documents/{}/session", doc.id),
        &serde_json::json!({}),
        Some(&bob_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let session: RealtimeSessionResponse = decode(&body);
    assert_eq!(session.role, "viewer");

    // Bob (now effectively viewer) cannot rename.
    let (status, _) = send_json(
        &env.router,
        "PATCH",
        &format!("/v1/documents/{}", doc.id),
        &UpdateDocumentRequest {
            name: Some("renamed by bob".into()),
            project_id: None,
        },
        Some(&bob_token),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);

    // Listing shows accurate per-row role too (the JOIN brings ACL in).
    let (_, body) = send_get(
        &env.router,
        &format!("/v1/documents?workspace={}", ws.id),
        Some(&bob_token),
    )
    .await;
    let list: DocumentsListResponse = decode(&body);
    let row = list
        .documents
        .iter()
        .find(|d| d.id == doc.id)
        .expect("bob can see the doc in the workspace listing");
    assert_eq!(row.your_role.as_deref(), Some("viewer"));
}

#[tokio::test]
async fn viewers_endpoint_returns_seeded_presence_entries() {
    let env = make_env().await;
    let alice = seed_user(&env.state).await;
    let alice_token = login_user(&env.router, &alice).await.access_token;

    // Workspace + doc.
    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest { name: "WS".into() },
        Some(&alice_token),
    )
    .await;
    let ws: WorkspaceResponse = decode(&body);
    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/documents",
        &CreateDocumentRequest {
            workspace_id: ws.id,
            project_id: None,
            name: "Doc".into(),
            draft: false,
            kind: None,
        },
        Some(&alice_token),
    )
    .await;
    let doc: DocumentResponse = decode(&body);

    // Seed presence directly into Redis (skip realtime). The viewers
    // endpoint reads back through `presence::list` and joins user
    // metadata from PG.
    presence::touch(&env.state.redis, doc.id, alice.id, 12345)
        .await
        .expect("touch presence");

    let (status, body) = send_get(
        &env.router,
        &format!("/v1/documents/{}/viewers", doc.id),
        Some(&alice_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let resp: ViewersResponse = decode(&body);
    assert_eq!(resp.viewers.len(), 1);
    let viewer = &resp.viewers[0];
    assert_eq!(viewer.user_id, alice.id);
    assert!(!viewer.display_name.is_empty());
}

#[tokio::test]
async fn viewers_endpoint_rejects_non_member() {
    let env = make_env().await;
    let alice = seed_user(&env.state).await;
    let bob = seed_user(&env.state).await;
    let alice_token = login_user(&env.router, &alice).await.access_token;
    let bob_token = login_user(&env.router, &bob).await.access_token;

    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest { name: "WS".into() },
        Some(&alice_token),
    )
    .await;
    let ws: WorkspaceResponse = decode(&body);
    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/documents",
        &CreateDocumentRequest {
            workspace_id: ws.id,
            project_id: None,
            name: "Doc".into(),
            draft: false,
            kind: None,
        },
        Some(&alice_token),
    )
    .await;
    let doc: DocumentResponse = decode(&body);

    let (status, _) = send_get(
        &env.router,
        &format!("/v1/documents/{}/viewers", doc.id),
        Some(&bob_token),
    )
    .await;
    // Non-members get NOT_FOUND, matching the rest of the doc API.
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn realtime_session_token_minted_for_doc_viewer() {
    let env = make_env().await;
    let alice = seed_user(&env.state).await;
    let alice_token = login_user(&env.router, &alice).await.access_token;

    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest { name: "WS".into() },
        Some(&alice_token),
    )
    .await;
    let ws: WorkspaceResponse = decode(&body);

    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/documents",
        &CreateDocumentRequest {
            workspace_id: ws.id,
            project_id: None,
            name: "Doc".into(),
            draft: false,
            kind: None,
        },
        Some(&alice_token),
    )
    .await;
    let doc: DocumentResponse = decode(&body);

    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/documents/{}/session", doc.id),
        &serde_json::json!({}),
        Some(&alice_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let session: RealtimeSessionResponse = decode(&body);
    assert_eq!(session.doc_id, doc.id);
    assert_eq!(session.workspace_id, ws.id);
    assert_eq!(session.role, "owner");
    assert_eq!(session.protocol_version, 3);
    assert_eq!(session.expires_in, 90);
    assert!(session.ws_url.starts_with("ws://"));
    // Token should be a JWT (three base64url segments separated by dots).
    assert_eq!(session.token.split('.').count(), 3);
}

#[tokio::test]
async fn realtime_session_rejects_non_member() {
    let env = make_env().await;
    let alice = seed_user(&env.state).await;
    let bob = seed_user(&env.state).await;
    let alice_token = login_user(&env.router, &alice).await.access_token;
    let bob_token = login_user(&env.router, &bob).await.access_token;

    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest { name: "WS".into() },
        Some(&alice_token),
    )
    .await;
    let ws: WorkspaceResponse = decode(&body);
    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/documents",
        &CreateDocumentRequest {
            workspace_id: ws.id,
            project_id: None,
            name: "Doc".into(),
            draft: false,
            kind: None,
        },
        Some(&alice_token),
    )
    .await;
    let doc: DocumentResponse = decode(&body);

    let (status, _) = send_json(
        &env.router,
        "POST",
        &format!("/v1/documents/{}/session", doc.id),
        &serde_json::json!({}),
        Some(&bob_token),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn db_rejects_inserting_doc_referencing_project_from_other_workspace() {
    // The application-level guard catches this with a 400, but the user
    // requested a DB-level guarantee too. This test verifies the composite
    // foreign key by attempting a raw INSERT that bypasses the API check.
    let env = make_env().await;
    let alice = seed_user(&env.state).await;
    let alice_token = login_user(&env.router, &alice).await.access_token;

    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest { name: "A".into() },
        Some(&alice_token),
    )
    .await;
    let ws_a: WorkspaceResponse = decode(&body);
    let (_, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{}/projects", ws_a.id),
        &CreateProjectRequest { name: "PA".into() },
        Some(&alice_token),
    )
    .await;
    let project_a: ProjectResponse = decode(&body);
    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest { name: "B".into() },
        Some(&alice_token),
    )
    .await;
    let ws_b: WorkspaceResponse = decode(&body);

    let attempt = sqlx::query!(
        r#"
        INSERT INTO documents (id, workspace_id, project_id, name, owner_user_id, storage_bucket)
        VALUES ($1, $2, $3, $4, $5, 'figma-docs')
        "#,
        uuid::Uuid::now_v7(),
        ws_b.id,
        project_a.id,
        "should-fail",
        alice.id
    )
    .execute(&env.state.pg)
    .await;

    assert!(
        attempt.is_err(),
        "raw INSERT should violate the documents_project_workspace_fk constraint"
    );
    let err = attempt.unwrap_err().to_string().to_ascii_lowercase();
    assert!(
        err.contains("foreign key") || err.contains("documents_project_workspace_fk"),
        "expected FK violation, got: {err}"
    );
}
