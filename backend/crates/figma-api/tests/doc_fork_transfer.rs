//! Integration tests for the M0+ document fork + transfer surface:
//!   - `POST /v1/documents/{id}/fork` (copy with lineage)
//!   - `POST /v1/documents/{id}/transfer` (cross-workspace move)
//!
//! Fork is viewer+ on source, editor+ on the target workspace.
//! Transfer is admin+ on BOTH source and target workspaces and
//! clears per-user document ACLs in the same transaction.

mod common;

use axum::http::StatusCode;
use figma_protocol::rest::{
    AddMemberRequest, CreateDocumentRequest, CreateWorkspaceRequest, DocumentResponse,
    ErrorResponse, ForkDocumentRequest, TransferDocumentRequest, UpsertShareRequest,
    WorkspaceResponse,
};

use crate::common::*;

/// Convenience: spin up a workspace owned by a freshly-seeded user.
async fn make_workspace(env: &TestEnv, user_token: &str, name: &str) -> uuid::Uuid {
    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest { name: name.into() },
        Some(user_token),
    )
    .await;
    let ws: WorkspaceResponse = decode(&body);
    ws.id
}

/// Create a fresh document in a workspace using the public API.
async fn make_doc(env: &TestEnv, token: &str, workspace_id: uuid::Uuid, name: &str) -> uuid::Uuid {
    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/documents",
        &CreateDocumentRequest {
            workspace_id,
            project_id: None,
            name: name.into(),
            draft: false,
            kind: None,
        },
        Some(token),
    )
    .await;
    let doc: DocumentResponse = decode(&body);
    doc.id
}

#[tokio::test]
async fn fork_creates_new_doc_with_forked_from() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let token = login_user(&env.router, &owner).await.access_token;
    let ws_id = make_workspace(&env, &token, "Fork Source WS").await;
    let source = make_doc(&env, &token, ws_id, "Original").await;

    // No-body fork (every field defaulted) — the handler inherits
    // workspace + project + "(Fork)"-suffixed name.
    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/documents/{source}/fork"),
        &ForkDocumentRequest::default(),
        Some(&token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::CREATED,
        "fork failed: {}",
        String::from_utf8_lossy(&body),
    );
    let forked: DocumentResponse = decode(&body);
    assert_ne!(forked.id, source, "fork must mint a new id");
    assert_eq!(
        forked.forked_from_document_id,
        Some(source),
        "forked_from_document_id must reference source",
    );
    // Default name = "<source> (Fork)" per the handler contract.
    assert!(
        forked.name.contains("Fork"),
        "default fork name should include '(Fork)'; got {:?}",
        forked.name,
    );
}

#[tokio::test]
async fn fork_to_different_workspace_drops_to_drafts() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let token = login_user(&env.router, &owner).await.access_token;

    // Two workspaces owned by the same user. Source has a project,
    // target does not. Forking across workspaces explicitly drops
    // the project_id (the handler can't carry a project id across
    // workspaces, so it lands in drafts).
    let ws_source = make_workspace(&env, &token, "Source WS").await;
    let ws_target = make_workspace(&env, &token, "Target WS").await;

    // Plant the source doc inside a project so we can prove the
    // cross-workspace fork drops `project_id` to NULL.
    let (_, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{ws_source}/projects"),
        &figma_protocol::rest::CreateProjectRequest {
            name: "Source Project".into(),
        },
        Some(&token),
    )
    .await;
    let project: figma_protocol::rest::ProjectResponse = decode(&body);

    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/documents",
        &CreateDocumentRequest {
            workspace_id: ws_source,
            project_id: Some(project.id),
            name: "Doc In Project".into(),
            draft: false,
            kind: None,
        },
        Some(&token),
    )
    .await;
    let source: DocumentResponse = decode(&body);
    assert_eq!(source.project_id, Some(project.id));

    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/documents/{}/fork", source.id),
        &ForkDocumentRequest {
            target_workspace_id: Some(ws_target),
            target_project_id: None,
            name: None,
        },
        Some(&token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::CREATED,
        "cross-workspace fork failed: {}",
        String::from_utf8_lossy(&body),
    );
    let forked: DocumentResponse = decode(&body);
    assert_eq!(forked.workspace_id, ws_target);
    assert_eq!(
        forked.project_id, None,
        "cross-workspace fork must drop project_id to NULL (drafts)",
    );
    assert_eq!(forked.forked_from_document_id, Some(source.id));
}

#[tokio::test]
async fn fork_requires_editor_on_target() {
    let env = make_env().await;
    let admin = seed_user(&env.state).await;
    let viewer_on_target = seed_user(&env.state).await;
    let admin_token = login_user(&env.router, &admin).await.access_token;
    let viewer_token = login_user(&env.router, &viewer_on_target)
        .await
        .access_token;

    // Admin owns BOTH workspaces; they add the second user as a
    // viewer of the target workspace. The second user has admin-like
    // capability on the SOURCE (they own it themselves), but only
    // Viewer on the target, so the editor+ check on the target
    // workspace 403s.
    let ws_source_for_viewer = make_workspace(&env, &viewer_token, "Source Owned By Viewer").await;
    let ws_target_owned_by_admin =
        make_workspace(&env, &admin_token, "Target Owned By Admin").await;
    let (status, _) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{ws_target_owned_by_admin}/members"),
        &AddMemberRequest {
            user_id: viewer_on_target.id,
            role: "viewer".into(),
        },
        Some(&admin_token),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);

    let source_doc = make_doc(&env, &viewer_token, ws_source_for_viewer, "Caller-Owned").await;

    // Viewer attempts to fork their own doc into a workspace where
    // they only have Viewer role. `require_workspace_role(Editor)`
    // on the target rejects with 403.
    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/documents/{source_doc}/fork"),
        &ForkDocumentRequest {
            target_workspace_id: Some(ws_target_owned_by_admin),
            target_project_id: None,
            name: None,
        },
        Some(&viewer_token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::FORBIDDEN,
        "viewer on target must be rejected; body: {}",
        String::from_utf8_lossy(&body),
    );
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "forbidden");
}

#[tokio::test]
async fn transfer_admin_required_both_ends() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let helper = seed_user(&env.state).await;
    let owner_token = login_user(&env.router, &owner).await.access_token;
    let helper_token = login_user(&env.router, &helper).await.access_token;

    // Owner makes BOTH workspaces (so they're owner of source by
    // default). Helper is added as admin on SOURCE (passing the
    // source-side admin check) but only viewer on TARGET — the
    // target-side admin check then 403s.
    let ws_source = make_workspace(&env, &owner_token, "Transfer Source WS").await;
    let ws_target = make_workspace(&env, &owner_token, "Transfer Target WS").await;
    for (ws, role) in [(ws_source, "admin"), (ws_target, "viewer")] {
        let (status, _) = send_json(
            &env.router,
            "POST",
            &format!("/v1/workspaces/{ws}/members"),
            &AddMemberRequest {
                user_id: helper.id,
                role: role.into(),
            },
            Some(&owner_token),
        )
        .await;
        assert_eq!(status, StatusCode::CREATED, "seed helper at {role}");
    }

    let source_doc = make_doc(&env, &owner_token, ws_source, "Doc To Transfer").await;

    // Helper attempts to transfer. Source-side admin check passes;
    // target-side admin check 403s.
    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/documents/{source_doc}/transfer"),
        &TransferDocumentRequest {
            target_workspace_id: ws_target,
            target_project_id: None,
        },
        Some(&helper_token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::FORBIDDEN,
        "admin on source but viewer on target must 403; body: {}",
        String::from_utf8_lossy(&body),
    );
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "forbidden");
}

#[tokio::test]
async fn transfer_clears_acls() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let collaborator = seed_user(&env.state).await;
    let token = login_user(&env.router, &owner).await.access_token;

    let ws_source = make_workspace(&env, &token, "ACL Source WS").await;
    let ws_target = make_workspace(&env, &token, "ACL Target WS").await;

    // Collaborator must be a member of both workspaces so a per-user
    // share grant lands; also a member of the target so the
    // "owner-must-be-member-of-target" check passes after transfer.
    for ws in [ws_source, ws_target] {
        let (status, _) = send_json(
            &env.router,
            "POST",
            &format!("/v1/workspaces/{ws}/members"),
            &AddMemberRequest {
                user_id: collaborator.id,
                role: "editor".into(),
            },
            Some(&token),
        )
        .await;
        assert_eq!(status, StatusCode::CREATED);
    }

    let doc_id = make_doc(&env, &token, ws_source, "Doc With ACL").await;

    // Plant a per-user share on the source-side doc.
    let (status, _) = send_json(
        &env.router,
        "POST",
        &format!("/v1/documents/{doc_id}/share"),
        &UpsertShareRequest {
            principal_type: "user".into(),
            principal_id: collaborator.id,
            role: "viewer".into(),
        },
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "seed per-user share");

    // Sanity — the ACL row is there.
    let before: i64 = sqlx::query_scalar!(
        r#"SELECT COUNT(*) AS "c!: i64" FROM document_acl WHERE document_id = $1"#,
        doc_id,
    )
    .fetch_one(&env.state.pg)
    .await
    .expect("count acl pre-transfer");
    assert_eq!(before, 1, "expected one document_acl row before transfer");

    // Transfer the doc cross-workspace. Owner satisfies admin on
    // both ends (they own each workspace) and is also a member of
    // the target (owners are auto-members of their own workspaces).
    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/documents/{doc_id}/transfer"),
        &TransferDocumentRequest {
            target_workspace_id: ws_target,
            target_project_id: None,
        },
        Some(&token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::OK,
        "transfer failed: {}",
        String::from_utf8_lossy(&body),
    );

    // Per-user ACL must be empty: the move-tx truncates
    // `document_acl` for the row because the new workspace's member
    // pool differs from the source's.
    let after: i64 = sqlx::query_scalar!(
        r#"SELECT COUNT(*) AS "c!: i64" FROM document_acl WHERE document_id = $1"#,
        doc_id,
    )
    .fetch_one(&env.state.pg)
    .await
    .expect("count acl post-transfer");
    assert_eq!(after, 0, "document_acl must be cleared by transfer");
}
