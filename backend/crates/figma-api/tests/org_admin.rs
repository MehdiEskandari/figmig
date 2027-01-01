//! Integration tests for the organization-scoped admin rollup
//! endpoints:
//!   - `GET /v1/organizations/{id}/admin/overview`
//!   - `GET /v1/organizations/{id}/admin/workspaces`
//!   - `GET /v1/organizations/{id}/admin/audit-log`
//!
//! Coverage: distinct-user roll-up on overview, multi-workspace
//! aggregation on the workspaces list, audit-log spanning, and the
//! shared role gate (`require_org_role("admin")`).
//!
//! Org + workspace setup is seeded directly via the helpers in
//! `common/`. The public attach-workspace endpoint requires owner+
//! on both the org and the workspace and adds nothing to the
//! assertions we care about here.

mod common;

use axum::http::StatusCode;
use figma_protocol::rest::{
    AuditLogResponse, ErrorResponse, OrgOverviewResponse, OrgWorkspacesListResponse,
};

use crate::common::*;

/// Build a two-workspace org under a freshly-seeded owner. Returns
/// the owner, their token, the org id, and the two workspace ids.
/// Each workspace gets the owner + a unique extra user so the org
/// has 3 distinct members in total (owner + extra-1 + extra-2).
async fn fixture_org_two_workspaces(
    env: &TestEnv,
) -> (SeededUser, String, uuid::Uuid, uuid::Uuid, uuid::Uuid) {
    let owner = seed_user(&env.state).await;
    let owner_token = login_user(&env.router, &owner).await.access_token;
    let org_id = seed_organization(&env.state, owner.id).await;

    let ws1 = seed_workspace_for(&env.state, owner.id).await;
    let ws2 = seed_workspace_for(&env.state, owner.id).await;
    attach_workspace_to_org(&env.state, ws1, org_id).await;
    attach_workspace_to_org(&env.state, ws2, org_id).await;

    // Add one extra member to each workspace (distinct from the
    // other workspace) so member_count surfaces the de-duped 3.
    let extra1 = seed_user(&env.state).await;
    let extra2 = seed_user(&env.state).await;
    seed_workspace_member(&env.state, ws1, extra1.id, "editor").await;
    seed_workspace_member(&env.state, ws2, extra2.id, "editor").await;

    (owner, owner_token, org_id, ws1, ws2)
}

#[tokio::test]
async fn overview_rolls_up_workspaces_and_members() {
    let env = make_env().await;
    let (_owner, owner_token, org_id, _ws1, _ws2) = fixture_org_two_workspaces(&env).await;

    let (status, body) = send_get(
        &env.router,
        &format!("/v1/organizations/{org_id}/admin/overview"),
        Some(&owner_token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::OK,
        "overview should be 200 for org owner; got {status}: {}",
        String::from_utf8_lossy(&body),
    );
    let resp: OrgOverviewResponse = decode(&body);
    assert_eq!(resp.organization_id, org_id);
    assert_eq!(resp.workspace_count, 2, "two attached workspaces");
    // Distinct users across both workspaces:
    //   - owner (in ws1 + ws2)
    //   - extra1 (only ws1)
    //   - extra2 (only ws2)
    // = 3 distinct user_ids.
    assert_eq!(
        resp.member_count, 3,
        "member_count must dedupe overlapping users across workspaces",
    );
    // The org owner is the sole admin/owner at the ORG layer (not
    // workspace). Confirm we surface them so the UI's seat panel
    // renders something.
    assert!(
        resp.admin_count >= 1,
        "admin_count should reflect the org owner; got {}",
        resp.admin_count,
    );
}

#[tokio::test]
async fn workspaces_list_returns_all() {
    let env = make_env().await;
    let (_owner, owner_token, org_id, ws1, ws2) = fixture_org_two_workspaces(&env).await;

    // Seed one document in each workspace so document_count is non-zero
    // — verifies the per-row aggregate query.
    let _d1 = seed_doc_in(&env.state, ws1, _owner.id).await;
    let _d2a = seed_doc_in(&env.state, ws2, _owner.id).await;
    let _d2b = seed_doc_in(&env.state, ws2, _owner.id).await;
    let _ = (_d1, _d2a, _d2b);

    let (status, body) = send_get(
        &env.router,
        &format!("/v1/organizations/{org_id}/admin/workspaces"),
        Some(&owner_token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::OK,
        "workspaces list should be 200; got {status}: {}",
        String::from_utf8_lossy(&body),
    );
    let list: OrgWorkspacesListResponse = decode(&body);
    assert_eq!(
        list.workspaces.len(),
        2,
        "expected exactly two workspaces in org rollup; got {}",
        list.workspaces.len(),
    );

    let r1 = list
        .workspaces
        .iter()
        .find(|w| w.id == ws1)
        .expect("ws1 should be in list");
    let r2 = list
        .workspaces
        .iter()
        .find(|w| w.id == ws2)
        .expect("ws2 should be in list");
    // Each workspace has owner + 1 extra editor = 2 members.
    assert_eq!(r1.member_count, 2, "ws1 should have 2 members");
    assert_eq!(r2.member_count, 2, "ws2 should have 2 members");
    // Seeded doc counts. ws1 has 1, ws2 has 2.
    assert_eq!(r1.document_count, 1, "ws1 should report 1 doc");
    assert_eq!(r2.document_count, 2, "ws2 should report 2 docs");
}

#[tokio::test]
async fn audit_log_spans_workspaces() {
    let env = make_env().await;
    let (owner, owner_token, org_id, ws1, ws2) = fixture_org_two_workspaces(&env).await;

    // Write one audit row in each workspace via the same helper the
    // handlers use. Two distinct actions so we can pick out both
    // entries unambiguously.
    figma_api::audit::record(
        &env.state.pg,
        env.state.nats.as_ref(),
        ws1,
        Some(owner.id),
        "test.org_admin_audit_ws1",
        "workspace",
        Some(ws1),
        Some("seed-ws1"),
    )
    .await
    .expect("seed audit row in ws1");
    figma_api::audit::record(
        &env.state.pg,
        env.state.nats.as_ref(),
        ws2,
        Some(owner.id),
        "test.org_admin_audit_ws2",
        "workspace",
        Some(ws2),
        Some("seed-ws2"),
    )
    .await
    .expect("seed audit row in ws2");

    let (status, body) = send_get(
        &env.router,
        &format!("/v1/organizations/{org_id}/admin/audit-log"),
        Some(&owner_token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::OK,
        "org audit-log should be 200; got {status}: {}",
        String::from_utf8_lossy(&body),
    );
    let log: AuditLogResponse = decode(&body);
    assert!(
        log.entries
            .iter()
            .any(|e| e.action == "test.org_admin_audit_ws1"),
        "audit log should include the row from ws1: {:?}",
        log.entries.iter().map(|e| &e.action).collect::<Vec<_>>(),
    );
    assert!(
        log.entries
            .iter()
            .any(|e| e.action == "test.org_admin_audit_ws2"),
        "audit log should include the row from ws2: {:?}",
        log.entries.iter().map(|e| &e.action).collect::<Vec<_>>(),
    );
}

#[tokio::test]
async fn non_admin_blocked() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let member = seed_user(&env.state).await;
    let _owner_token = login_user(&env.router, &owner).await.access_token;
    let member_token = login_user(&env.router, &member).await.access_token;

    let org_id = seed_organization(&env.state, owner.id).await;
    seed_organization_member(&env.state, org_id, member.id, "member").await;
    let ws = seed_workspace_for(&env.state, owner.id).await;
    attach_workspace_to_org(&env.state, ws, org_id).await;

    // Each of the three admin endpoints must reject a `'member'`
    // role caller with 403. (`require_org_role` returns NotFound for
    // *non-members*, but a real member below the admin floor gets
    // Forbidden — that's what we assert here.)
    for path in [
        format!("/v1/organizations/{org_id}/admin/overview"),
        format!("/v1/organizations/{org_id}/admin/workspaces"),
        format!("/v1/organizations/{org_id}/admin/audit-log"),
    ] {
        let (status, body) = send_get(&env.router, &path, Some(&member_token)).await;
        assert_eq!(
            status,
            StatusCode::FORBIDDEN,
            "member-role caller must be 403 on {path}; got {status}: {}",
            String::from_utf8_lossy(&body),
        );
        let err: ErrorResponse = decode(&body);
        assert_eq!(
            err.code, "forbidden",
            "wrong code on {path}: {:?}",
            err.code
        );
    }
}
