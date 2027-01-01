//! Integration tests for the M16+ owner handoff endpoint
//! (`POST /v1/workspaces/{id}/transfer-owner`). Covers role-swap
//! happy path, the four 400/403 validation branches, and the audit
//! row the handler writes after a successful transfer.

mod common;

use axum::http::StatusCode;
use figma_protocol::rest::{
    AddMemberRequest, AuditLogResponse, CreateWorkspaceRequest, ErrorResponse,
    TransferOwnershipRequest, WorkspaceResponse,
};

use crate::common::*;

/// Standard fixture: owner + workspace + target user already a member
/// at `editor`. Returns the owner, the target, and the workspace id.
async fn fixture_transfer(env: &TestEnv) -> (SeededUser, SeededUser, String, String, uuid::Uuid) {
    let owner = seed_user(&env.state).await;
    let target = seed_user(&env.state).await;
    let owner_token = login_user(&env.router, &owner).await.access_token;
    let target_token = login_user(&env.router, &target).await.access_token;

    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest {
            name: "Transfer WS".into(),
        },
        Some(&owner_token),
    )
    .await;
    let ws: WorkspaceResponse = decode(&body);
    // Add the target as an editor — any role below owner satisfies
    // the "must already be a member" precondition.
    let (status, _) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{}/members", ws.id),
        &AddMemberRequest {
            user_id: target.id,
            role: "editor".into(),
        },
        Some(&owner_token),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "seed member should succeed");

    (owner, target, owner_token, target_token, ws.id)
}

#[tokio::test]
async fn owner_can_transfer_to_existing_member() {
    let env = make_env().await;
    let (_owner, target, owner_token, target_token, ws_id) = fixture_transfer(&env).await;

    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{ws_id}/transfer-owner"),
        &TransferOwnershipRequest {
            new_owner_user_id: target.id,
        },
        Some(&owner_token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::OK,
        "transfer should succeed; got {status}: {}",
        String::from_utf8_lossy(&body),
    );
    // The response shape is the WorkspaceResponse with the caller's
    // new role (`admin`) folded in.
    let ws: WorkspaceResponse = decode(&body);
    assert_eq!(ws.id, ws_id);
    assert_eq!(
        ws.your_role.as_deref(),
        Some("admin"),
        "caller's `your_role` must now be admin"
    );

    // Re-fetch from the target's perspective — `your_role` must now
    // be "owner".
    let (status, body) = send_get(
        &env.router,
        &format!("/v1/workspaces/{ws_id}"),
        Some(&target_token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::OK,
        "target should be able to GET workspace after promotion; got {status}: {}",
        String::from_utf8_lossy(&body),
    );
    let ws: WorkspaceResponse = decode(&body);
    assert_eq!(
        ws.your_role.as_deref(),
        Some("owner"),
        "target's `your_role` must now be owner"
    );
}

#[tokio::test]
async fn transfer_to_non_member_400() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let stranger = seed_user(&env.state).await; // never joins the workspace
    let owner_token = login_user(&env.router, &owner).await.access_token;

    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest {
            name: "Non-Member Transfer WS".into(),
        },
        Some(&owner_token),
    )
    .await;
    let ws: WorkspaceResponse = decode(&body);

    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{}/transfer-owner", ws.id),
        &TransferOwnershipRequest {
            new_owner_user_id: stranger.id,
        },
        Some(&owner_token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::BAD_REQUEST,
        "expected 400 when target is not a member; got {status}: {}",
        String::from_utf8_lossy(&body),
    );
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "bad_request");
    // Defensive: handler returns "target user is not a member of this workspace".
    assert!(
        err.message.to_lowercase().contains("member"),
        "400 message should mention membership; got {:?}",
        err.message,
    );
}

#[tokio::test]
async fn transfer_to_self_400() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let owner_token = login_user(&env.router, &owner).await.access_token;

    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest {
            name: "Self Transfer WS".into(),
        },
        Some(&owner_token),
    )
    .await;
    let ws: WorkspaceResponse = decode(&body);

    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{}/transfer-owner", ws.id),
        &TransferOwnershipRequest {
            new_owner_user_id: owner.id,
        },
        Some(&owner_token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::BAD_REQUEST,
        "expected 400 for self-transfer; got {status}: {}",
        String::from_utf8_lossy(&body),
    );
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "bad_request");
    assert!(
        err.message.to_lowercase().contains("self"),
        "400 message should mention 'self'; got {:?}",
        err.message,
    );
}

#[tokio::test]
async fn transfer_when_target_already_owner_400() {
    let env = make_env().await;
    let owner_a = seed_user(&env.state).await;
    let owner_b = seed_user(&env.state).await;
    let owner_a_token = login_user(&env.router, &owner_a).await.access_token;

    // Create the workspace under A and directly insert B as a second
    // 'owner' row — this is an illegal state in normal flow (the
    // role enum forbids it via business logic, not a DB CHECK), but
    // it's the cleanest way to exercise the "target already owner"
    // branch without driving a successful transfer first.
    let ws_id = seed_workspace_for(&env.state, owner_a.id).await;
    seed_workspace_member(&env.state, ws_id, owner_b.id, "owner").await;

    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{ws_id}/transfer-owner"),
        &TransferOwnershipRequest {
            new_owner_user_id: owner_b.id,
        },
        Some(&owner_a_token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::BAD_REQUEST,
        "expected 400 when target is already owner; got {status}: {}",
        String::from_utf8_lossy(&body),
    );
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "bad_request");
    assert!(
        err.message.to_lowercase().contains("owner"),
        "400 message should mention 'owner'; got {:?}",
        err.message,
    );
}

#[tokio::test]
async fn non_owner_cannot_transfer() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let admin = seed_user(&env.state).await;
    let target = seed_user(&env.state).await;
    let owner_token = login_user(&env.router, &owner).await.access_token;
    let admin_token = login_user(&env.router, &admin).await.access_token;

    // Owner creates the workspace, adds admin (the would-be caller)
    // and target both as members.
    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest {
            name: "Admin Cannot Transfer WS".into(),
        },
        Some(&owner_token),
    )
    .await;
    let ws: WorkspaceResponse = decode(&body);
    for (u, role) in [(admin.id, "admin"), (target.id, "editor")] {
        let (status, _) = send_json(
            &env.router,
            "POST",
            &format!("/v1/workspaces/{}/members", ws.id),
            &AddMemberRequest {
                user_id: u,
                role: role.into(),
            },
            Some(&owner_token),
        )
        .await;
        assert_eq!(status, StatusCode::CREATED);
    }

    // Admin attempts transfer — `require_workspace_role(Owner)` must
    // reject this with 403.
    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{}/transfer-owner", ws.id),
        &TransferOwnershipRequest {
            new_owner_user_id: target.id,
        },
        Some(&admin_token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::FORBIDDEN,
        "expected 403 from admin-role caller; got {status}: {}",
        String::from_utf8_lossy(&body),
    );
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "forbidden");
}

#[tokio::test]
async fn audit_row_recorded() {
    let env = make_env().await;
    let (owner, target, owner_token, _target_token, ws_id) = fixture_transfer(&env).await;

    let (status, _) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{ws_id}/transfer-owner"),
        &TransferOwnershipRequest {
            new_owner_user_id: target.id,
        },
        Some(&owner_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);

    // The caller is now `admin` — still ≥ Admin floor the audit-log
    // handler requires, so GET succeeds.
    let (status, body) = send_get(
        &env.router,
        &format!("/v1/workspaces/{ws_id}/admin/audit-log"),
        Some(&owner_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let log: AuditLogResponse = decode(&body);
    let row = log
        .entries
        .iter()
        .find(|e| e.action == "workspace.owner_transferred")
        .expect("workspace.owner_transferred row must be present");
    assert_eq!(row.actor_user_id, Some(owner.id));
    assert_eq!(row.target_type, "workspace");
    assert_eq!(row.target_id, Some(ws_id));
    // The handler stamps `from=<old>,to=<new>` in `note`; assert the
    // shape without pinning the exact format so a future tweak to
    // the separator doesn't break the test.
    let note = row.note.as_deref().unwrap_or("");
    assert!(
        note.contains(&owner.id.to_string()) && note.contains(&target.id.to_string()),
        "audit note should reference both old + new owner ids; got {note:?}",
    );
}
