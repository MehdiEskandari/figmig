//! Integration tests for `GET /v1/workspaces/{id}/admin/metrics` —
//! the admin Dashboard's usage-aggregator surface. Counts docs +
//! drafts + trashed rows, project / member / comment counts,
//! storage bytes (sum of `document_snapshots.byte_len`), and the
//! top 5 contributors by docs-owned.
//!
//! Admin-only. Storage rows are planted directly via the
//! `seed_document_snapshot` helper in `common/mod.rs` — the real
//! rollup pipeline lives in the realtime crate and would require
//! a full Yrs subdoc to invoke.

mod common;

use axum::http::StatusCode;
use figma_protocol::rest::{
    CreateDocumentRequest, CreateProjectRequest, CreateWorkspaceRequest, DocumentResponse,
    ErrorResponse, ProjectResponse, WorkspaceMetricsResponse, WorkspaceResponse,
};

use crate::common::*;

#[tokio::test]
async fn metrics_zero_state() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let token = login_user(&env.router, &owner).await.access_token;

    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest {
            name: "Empty WS".into(),
        },
        Some(&token),
    )
    .await;
    let ws: WorkspaceResponse = decode(&body);

    let (status, body) = send_get(
        &env.router,
        &format!("/v1/workspaces/{}/admin/metrics", ws.id),
        Some(&token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::OK,
        "metrics failed: {}",
        String::from_utf8_lossy(&body),
    );
    let m: WorkspaceMetricsResponse = decode(&body);
    assert_eq!(m.document_count, 0);
    assert_eq!(m.draft_count, 0);
    assert_eq!(m.trashed_count, 0);
    assert_eq!(m.project_count, 0);
    // The creator is auto-added as a workspace member (owner role),
    // so member_count is 1 even in the "zero docs" state.
    assert_eq!(m.member_count, 1);
    assert_eq!(m.admin_count, 1);
    assert_eq!(m.comment_count, 0);
    assert_eq!(m.storage_bytes, 0);
    assert!(m.top_contributors.is_empty(), "no docs → no contributors");
}

#[tokio::test]
async fn metrics_counts_docs_and_drafts() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let token = login_user(&env.router, &owner).await.access_token;

    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest {
            name: "Docs + Drafts WS".into(),
        },
        Some(&token),
    )
    .await;
    let ws: WorkspaceResponse = decode(&body);

    // Project + 2 docs inside it.
    let (_, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{}/projects", ws.id),
        &CreateProjectRequest { name: "P1".into() },
        Some(&token),
    )
    .await;
    let project: ProjectResponse = decode(&body);
    for name in ["d1", "d2"] {
        let (status, _) = send_json(
            &env.router,
            "POST",
            "/v1/documents",
            &CreateDocumentRequest {
                workspace_id: ws.id,
                project_id: Some(project.id),
                name: name.into(),
                draft: false,
                kind: None,
            },
            Some(&token),
        )
        .await;
        assert_eq!(status, StatusCode::CREATED);
    }

    // One draft doc (project_id = None).
    let (status, _) = send_json(
        &env.router,
        "POST",
        "/v1/documents",
        &CreateDocumentRequest {
            workspace_id: ws.id,
            project_id: None,
            name: "draft-1".into(),
            draft: true,
            kind: None,
        },
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);

    let (status, body) = send_get(
        &env.router,
        &format!("/v1/workspaces/{}/admin/metrics", ws.id),
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let m: WorkspaceMetricsResponse = decode(&body);
    assert_eq!(m.document_count, 2, "two project-attached docs");
    assert_eq!(m.draft_count, 1, "one project_id IS NULL doc");
    assert_eq!(m.trashed_count, 0);
    assert_eq!(m.project_count, 1);
}

#[tokio::test]
async fn metrics_counts_storage_bytes() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let token = login_user(&env.router, &owner).await.access_token;

    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest {
            name: "Storage WS".into(),
        },
        Some(&token),
    )
    .await;
    let ws: WorkspaceResponse = decode(&body);

    // Document we'll plant snapshot rows under.
    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/documents",
        &CreateDocumentRequest {
            workspace_id: ws.id,
            project_id: None,
            name: "with-snapshots".into(),
            draft: true,
            kind: None,
        },
        Some(&token),
    )
    .await;
    let doc: DocumentResponse = decode(&body);

    // The realtime rollup pipeline normally writes these; the
    // helper bypasses it and inserts directly so we don't need a
    // running worker. Two pages, three snapshots total — distinct
    // (page_id, snapshot_seq) tuples to satisfy the composite PK.
    seed_document_snapshot(&env.state, doc.id, "page-1", 1, "s3/key-1", 1_000).await;
    seed_document_snapshot(&env.state, doc.id, "page-1", 2, "s3/key-2", 2_000).await;
    seed_document_snapshot(&env.state, doc.id, "page-2", 1, "s3/key-3", 3_000).await;

    let (status, body) = send_get(
        &env.router,
        &format!("/v1/workspaces/{}/admin/metrics", ws.id),
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let m: WorkspaceMetricsResponse = decode(&body);
    assert_eq!(
        m.storage_bytes, 6_000,
        "storage_bytes must be SUM(byte_len)",
    );
    // The prettified companion string is non-empty and includes a
    // unit suffix — exact formatting (e.g. "5.9 KB") is at the
    // handler's discretion.
    assert!(
        !m.storage_bytes_human.is_empty(),
        "storage_bytes_human must be non-empty",
    );
}

#[tokio::test]
async fn metrics_top_contributors_limited_to_5() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let owner_token = login_user(&env.router, &owner).await.access_token;

    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest {
            name: "Top Contributors WS".into(),
        },
        Some(&owner_token),
    )
    .await;
    let ws: WorkspaceResponse = decode(&body);

    // Plant 7 distinct users, each owning exactly 1 doc in the
    // workspace. The handler's `LIMIT 5` should clamp the
    // response. Use the lower-level seed helpers so we don't have
    // to run 7 password logins.
    for _ in 0..7 {
        let contributor = seed_user(&env.state).await;
        seed_workspace_member(&env.state, ws.id, contributor.id, "editor").await;
        seed_doc_in(&env.state, ws.id, contributor.id).await;
    }

    let (status, body) = send_get(
        &env.router,
        &format!("/v1/workspaces/{}/admin/metrics", ws.id),
        Some(&owner_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let m: WorkspaceMetricsResponse = decode(&body);
    assert_eq!(
        m.top_contributors.len(),
        5,
        "LIMIT 5 in the query must cap the array",
    );
    // Sanity: each entry should have document_count >= 1 (we planted
    // exactly one doc per contributor).
    for entry in &m.top_contributors {
        assert!(entry.document_count >= 1);
    }
}

#[tokio::test]
async fn metrics_admin_only() {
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
            name: "Metrics Admin Only WS".into(),
        },
        Some(&owner_token),
    )
    .await;
    let ws: WorkspaceResponse = decode(&body);

    // Add viewer as workspace viewer — workspace membership grants
    // them GET on regular routes, but `get_metrics` floors at Admin.
    let (status, _) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{}/members", ws.id),
        &figma_protocol::rest::AddMemberRequest {
            user_id: viewer.id,
            role: "viewer".into(),
        },
        Some(&owner_token),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);

    let (status, body) = send_get(
        &env.router,
        &format!("/v1/workspaces/{}/admin/metrics", ws.id),
        Some(&viewer_token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::FORBIDDEN,
        "viewer should be blocked from /admin/metrics; body: {}",
        String::from_utf8_lossy(&body),
    );
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "forbidden");
}
