//! Integration tests for the M0+ workspace groups + document-group
//! ACL surface:
//!   - `POST /v1/workspaces/{id}/groups`
//!   - `GET  /v1/workspaces/{id}/groups` (list)
//!   - `POST /v1/workspaces/{id}/groups/{group_id}/members`
//!   - `DELETE /v1/workspaces/{id}/groups/{group_id}` (cascade)
//!   - `POST /v1/documents/{id}/share/groups` (grant)
//!   - `DELETE /v1/documents/{id}/share/groups/{group_id}` (revoke)
//!
//! Group CRUD is admin-only on the workspace; granting / revoking
//! group access to a document requires editor+ on the document.

mod common;

use axum::http::StatusCode;
use figma_protocol::rest::{
    AddGroupMembersRequest, AddMemberRequest, CreateDocumentRequest, CreateGroupRequest,
    CreateWorkspaceRequest, DocumentResponse, ErrorResponse, GrantGroupAccessRequest, GroupEntry,
    GroupsListResponse, WorkspaceResponse,
};

use crate::common::*;

/// Spin up a workspace owned by a freshly-seeded user. Owner role
/// satisfies Admin+ for every group endpoint.
async fn fixture_owner_with_ws(env: &TestEnv) -> (SeededUser, String, uuid::Uuid) {
    let owner = seed_user(&env.state).await;
    let token = login_user(&env.router, &owner).await.access_token;
    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest {
            name: "Groups Test WS".into(),
        },
        Some(&token),
    )
    .await;
    let ws: WorkspaceResponse = decode(&body);
    (owner, token, ws.id)
}

/// Generate a uuid-suffixed group name so parallel tests don't
/// collide on the workspace-scoped unique-name index.
fn fresh_group_name(prefix: &str) -> String {
    format!("{prefix}-{}", uuid::Uuid::new_v4())
}

#[tokio::test]
async fn create_group_admin_only() {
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
            name: "Groups Non-Admin WS".into(),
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
    assert_eq!(status, StatusCode::CREATED);

    // Viewer attempts to create — `require_workspace_role(Admin)`
    // rejects with 403.
    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{}/groups", ws.id),
        &CreateGroupRequest {
            name: fresh_group_name("design"),
            description: None,
        },
        Some(&viewer_token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::FORBIDDEN,
        "viewer-role caller must 403; body: {}",
        String::from_utf8_lossy(&body),
    );
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "forbidden");
}

#[tokio::test]
async fn create_group_dedup_name() {
    let env = make_env().await;
    let (_owner, token, ws_id) = fixture_owner_with_ws(&env).await;

    let name = fresh_group_name("dedup");

    // First create lands fine.
    let (status, _) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{ws_id}/groups"),
        &CreateGroupRequest {
            name: name.clone(),
            description: None,
        },
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);

    // Re-using the same name in the same workspace must 409 — the
    // handler maps the unique-violation to `Conflict` so the share
    // modal can render "name already exists" without parsing prose.
    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{ws_id}/groups"),
        &CreateGroupRequest {
            name: name.clone(),
            description: None,
        },
        Some(&token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::CONFLICT,
        "duplicate name must 409; body: {}",
        String::from_utf8_lossy(&body),
    );
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "conflict");
}

#[tokio::test]
async fn add_members_filters_non_workspace_users() {
    let env = make_env().await;
    let (_owner, token, ws_id) = fixture_owner_with_ws(&env).await;

    // Group exists; member-add attempt below targets a user who is
    // NOT in the workspace — the handler rejects the whole batch
    // (400) with a message naming the missing user(s).
    let (_, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{ws_id}/groups"),
        &CreateGroupRequest {
            name: fresh_group_name("filter"),
            description: None,
        },
        Some(&token),
    )
    .await;
    let group: GroupEntry = decode(&body);

    // Stranger lives in the global users table but has no
    // `workspace_members` row for `ws_id`. The handler verifies
    // every supplied id with a single ANY($1) lookup; a missing id
    // surfaces as `bad_request`.
    let stranger = seed_user(&env.state).await;
    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{ws_id}/groups/{}/members", group.id),
        &AddGroupMembersRequest {
            user_ids: vec![stranger.id],
        },
        Some(&token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::BAD_REQUEST,
        "non-workspace user must be filtered; body: {}",
        String::from_utf8_lossy(&body),
    );
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "bad_request");
    // Message names the rejected user id so the admin UI can render
    // it inline next to the offending row.
    assert!(
        err.message.contains(&stranger.id.to_string())
            || err.message.to_lowercase().contains("not in workspace"),
        "expected 'not in workspace' or stranger id in message; got {:?}",
        err.message,
    );
}

#[tokio::test]
async fn delete_group_cascades() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let token = login_user(&env.router, &owner).await.access_token;

    // Spin up a workspace + doc + group, plant a member in the group,
    // grant the group viewer access to the doc, then delete the group
    // and confirm cascade across workspace_group_members and
    // document_group_acl.
    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest {
            name: "Cascade WS".into(),
        },
        Some(&token),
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
            name: "Cascade Doc".into(),
            draft: false,
            kind: None,
        },
        Some(&token),
    )
    .await;
    let doc: DocumentResponse = decode(&body);

    let (_, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{}/groups", ws.id),
        &CreateGroupRequest {
            name: fresh_group_name("cascade"),
            description: None,
        },
        Some(&token),
    )
    .await;
    let group: GroupEntry = decode(&body);

    // Owner is a workspace_members row → adding them to the group
    // is allowed.
    let (status, _) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{}/groups/{}/members", ws.id, group.id),
        &AddGroupMembersRequest {
            user_ids: vec![owner.id],
        },
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);

    // Grant the group viewer access to the doc.
    let (status, _) = send_json(
        &env.router,
        "POST",
        &format!("/v1/documents/{}/share/groups", doc.id),
        &GrantGroupAccessRequest {
            group_id: group.id,
            role: "viewer".into(),
        },
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);

    // Sanity — preconditions are correct: one membership + one ACL.
    let pre_members: i64 = sqlx::query_scalar!(
        r#"SELECT COUNT(*) AS "c!: i64" FROM workspace_group_members WHERE group_id = $1"#,
        group.id,
    )
    .fetch_one(&env.state.pg)
    .await
    .expect("count members");
    assert_eq!(pre_members, 1);
    let pre_acl: i64 = sqlx::query_scalar!(
        r#"SELECT COUNT(*) AS "c!: i64" FROM document_group_acl WHERE group_id = $1"#,
        group.id,
    )
    .fetch_one(&env.state.pg)
    .await
    .expect("count acl");
    assert_eq!(pre_acl, 1);

    // Delete the group → ON DELETE CASCADE on the two child tables.
    let (status, _) = send_delete(
        &env.router,
        &format!("/v1/workspaces/{}/groups/{}", ws.id, group.id),
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);

    let post_members: i64 = sqlx::query_scalar!(
        r#"SELECT COUNT(*) AS "c!: i64" FROM workspace_group_members WHERE group_id = $1"#,
        group.id,
    )
    .fetch_one(&env.state.pg)
    .await
    .expect("count members post");
    assert_eq!(post_members, 0, "membership rows must cascade");
    let post_acl: i64 = sqlx::query_scalar!(
        r#"SELECT COUNT(*) AS "c!: i64" FROM document_group_acl WHERE group_id = $1"#,
        group.id,
    )
    .fetch_one(&env.state.pg)
    .await
    .expect("count acl post");
    assert_eq!(post_acl, 0, "ACL rows must cascade");
}

#[tokio::test]
async fn grant_group_access_then_revoke() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let token = login_user(&env.router, &owner).await.access_token;

    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest {
            name: "Grant-Revoke WS".into(),
        },
        Some(&token),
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
            name: "Grant Doc".into(),
            draft: false,
            kind: None,
        },
        Some(&token),
    )
    .await;
    let doc: DocumentResponse = decode(&body);

    let (_, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{}/groups", ws.id),
        &CreateGroupRequest {
            name: fresh_group_name("grant"),
            description: None,
        },
        Some(&token),
    )
    .await;
    let group: GroupEntry = decode(&body);

    // Grant viewer access.
    let (status, _) = send_json(
        &env.router,
        "POST",
        &format!("/v1/documents/{}/share/groups", doc.id),
        &GrantGroupAccessRequest {
            group_id: group.id,
            role: "viewer".into(),
        },
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);

    // Inspect the underlying table — no public read endpoint exists
    // for the doc's group grants, so we walk SQL directly to lock
    // in the contract.
    let after_grant: i64 = sqlx::query_scalar!(
        r#"
        SELECT COUNT(*) AS "c!: i64"
        FROM document_group_acl
        WHERE document_id = $1 AND group_id = $2 AND role = 'viewer'
        "#,
        doc.id,
        group.id,
    )
    .fetch_one(&env.state.pg)
    .await
    .expect("count acl after grant");
    assert_eq!(after_grant, 1, "grant must insert exactly one ACL row");

    // Revoke and confirm the row is gone.
    let (status, _) = send_delete(
        &env.router,
        &format!("/v1/documents/{}/share/groups/{}", doc.id, group.id),
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let after_revoke: i64 = sqlx::query_scalar!(
        r#"
        SELECT COUNT(*) AS "c!: i64"
        FROM document_group_acl
        WHERE document_id = $1 AND group_id = $2
        "#,
        doc.id,
        group.id,
    )
    .fetch_one(&env.state.pg)
    .await
    .expect("count acl after revoke");
    assert_eq!(after_revoke, 0, "revoke must remove the ACL row");

    // Sanity — `list_groups` (admin-only) still surfaces the group
    // itself; revoking a doc grant doesn't delete the group.
    let (status, body) = send_get(
        &env.router,
        &format!("/v1/workspaces/{}/groups", ws.id),
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let list: GroupsListResponse = decode(&body);
    assert!(list.groups.iter().any(|g| g.id == group.id));
}

#[tokio::test]
async fn non_admin_cannot_grant() {
    // `grant_group_access` requires editor+ on the document. A
    // viewer-role caller therefore must be rejected with 403 — this
    // test plants a workspace where the doc owner shares only viewer
    // access with a second user, then verifies that user can't grant
    // a group access to the doc.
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
            name: "Viewer Grant WS".into(),
        },
        Some(&owner_token),
    )
    .await;
    let ws: WorkspaceResponse = decode(&body);

    // Viewer is a workspace member at the lowest role.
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

    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/documents",
        &CreateDocumentRequest {
            workspace_id: ws.id,
            project_id: None,
            name: "Viewer Doc".into(),
            draft: false,
            kind: None,
        },
        Some(&owner_token),
    )
    .await;
    let doc: DocumentResponse = decode(&body);

    // Owner creates a group (admin-only); viewer can't see this
    // endpoint anyway, but we need a group id for the grant test.
    let (_, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{}/groups", ws.id),
        &CreateGroupRequest {
            name: fresh_group_name("viewer-grant"),
            description: None,
        },
        Some(&owner_token),
    )
    .await;
    let group: GroupEntry = decode(&body);

    // Viewer (workspace_role=viewer, resolves to doc_role≤Viewer)
    // attempts to grant. `require_document_role(Editor)` 403s.
    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/documents/{}/share/groups", doc.id),
        &GrantGroupAccessRequest {
            group_id: group.id,
            role: "viewer".into(),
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
