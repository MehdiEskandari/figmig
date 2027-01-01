//! Runtime integration coverage for collaboration-safe history branches.
//!
//! These tests exercise the HTTP router and PostgreSQL state together. They
//! intentionally seed immutable snapshot references directly so branch/update/
//! merge semantics can be proven without requiring an object-store download.

mod common;

use axum::http::StatusCode;
use figma_api::build_router;
use figma_protocol::realtime::DocEventPayload;
use figma_protocol::rest::{
    BranchConflictsResponse, BranchListResponse, BranchOperationResponse, BranchResponse,
    BranchReviewResponse, ErrorResponse,
};
use futures::StreamExt;
use uuid::Uuid;

use crate::common::*;

async fn grant_direct_document_role(
    env: &TestEnv,
    workspace_id: Uuid,
    document_id: Uuid,
    user_id: Uuid,
    role: &str,
) {
    sqlx::query(
        r#"INSERT INTO document_acl
             (workspace_id,document_id,principal_type,principal_id,role)
           VALUES ($1,$2,'user',$3,$4)"#,
    )
    .bind(workspace_id)
    .bind(document_id)
    .bind(user_id)
    .bind(role)
    .execute(&env.state.pg)
    .await
    .expect("grant direct document role");
}

async fn create_branch(
    env: &TestEnv,
    main_document_id: Uuid,
    name: &str,
    token: &str,
) -> BranchResponse {
    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/documents/{main_document_id}/branches"),
        &serde_json::json!({ "name": name }),
        Some(token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::CREATED,
        "create branch failed: {}",
        String::from_utf8_lossy(&body)
    );
    decode(&body)
}

#[tokio::test]
async fn branch_create_preserves_collaborators_and_supports_review_lifecycle() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let editor = seed_user(&env.state).await;
    let viewer = seed_user(&env.state).await;
    let grouped_viewer = seed_user(&env.state).await;
    let owner_token = login_user(&env.router, &owner).await.access_token;
    let editor_token = login_user(&env.router, &editor).await.access_token;
    let viewer_token = login_user(&env.router, &viewer).await.access_token;
    let grouped_viewer_token = login_user(&env.router, &grouped_viewer).await.access_token;
    let workspace_id = seed_workspace_for(&env.state, owner.id).await;
    let main_document_id = seed_doc_in(&env.state, workspace_id, owner.id).await;
    grant_direct_document_role(&env, workspace_id, main_document_id, editor.id, "editor").await;
    grant_direct_document_role(&env, workspace_id, main_document_id, viewer.id, "viewer").await;
    let group_id = Uuid::now_v7();
    sqlx::query(
        "INSERT INTO workspace_groups (id,workspace_id,name,created_by) VALUES ($1,$2,$3,$4)",
    )
    .bind(group_id)
    .bind(workspace_id)
    .bind(format!("Branch reviewers {group_id}"))
    .bind(owner.id)
    .execute(&env.state.pg)
    .await
    .expect("seed group");
    sqlx::query("INSERT INTO workspace_group_members (group_id,user_id) VALUES ($1,$2)")
        .bind(group_id)
        .bind(grouped_viewer.id)
        .execute(&env.state.pg)
        .await
        .expect("seed group member");
    sqlx::query(
        "INSERT INTO document_group_acl (document_id,group_id,role) VALUES ($1,$2,'viewer')",
    )
    .bind(main_document_id)
    .bind(group_id)
    .execute(&env.state.pg)
    .await
    .expect("grant source group access");
    seed_document_snapshot(
        &env.state,
        main_document_id,
        "page-a",
        1,
        "main/base-a.zst",
        80,
    )
    .await;
    seed_document_snapshot(
        &env.state,
        main_document_id,
        "page-b",
        1,
        "main/base-b.zst",
        40,
    )
    .await;

    // Read access must not be convertible into an owned writable branch.
    let (status, _) = send_json(
        &env.router,
        "POST",
        &format!("/v1/documents/{main_document_id}/branches"),
        &serde_json::json!({ "name": "Read-only escalation" }),
        Some(&viewer_token),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);

    let branch = create_branch(&env, main_document_id, "Exploration", &editor_token).await;
    assert_eq!(branch.main_document_id, main_document_id);
    assert_eq!(branch.created_by_user_id, editor.id);
    assert_eq!(branch.status, "active");
    assert_eq!(branch.base_main_snapshot_seq, 2);

    let inherited_direct: Vec<(Uuid, String)> = sqlx::query_as(
        r#"SELECT principal_id,role FROM document_acl
           WHERE document_id=$1 ORDER BY role,principal_id"#,
    )
    .bind(branch.branch_document_id)
    .fetch_all(&env.state.pg)
    .await
    .expect("read inherited direct ACL");
    assert!(inherited_direct.contains(&(editor.id, "editor".to_owned())));
    assert!(inherited_direct.contains(&(viewer.id, "viewer".to_owned())));
    let inherited_group_role: Option<String> = sqlx::query_scalar(
        "SELECT role FROM document_group_acl WHERE document_id=$1 AND group_id=$2",
    )
    .bind(branch.branch_document_id)
    .bind(group_id)
    .fetch_optional(&env.state.pg)
    .await
    .expect("read inherited group ACL");
    assert_eq!(inherited_group_role.as_deref(), Some("viewer"));

    // The copied ACL is functionally consumed by normal document loading, not
    // merely present as a database artifact.
    for token in [&viewer_token, &grouped_viewer_token] {
        let (status, _) = send_get(
            &env.router,
            &format!("/v1/documents/{}", branch.branch_document_id),
            Some(token),
        )
        .await;
        assert_eq!(status, StatusCode::OK);
    }

    let (status, body) = send_get(
        &env.router,
        &format!("/v1/documents/{main_document_id}/branches"),
        Some(&viewer_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let list: BranchListResponse = decode(&body);
    assert_eq!(list.branches.len(), 1);
    assert_eq!(list.branches[0].id, branch.id);

    let (status, body) = send_json(
        &env.router,
        "PATCH",
        &format!("/v1/branches/{}", branch.id),
        &serde_json::json!({ "name": "Exploration v2" }),
        Some(&editor_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let renamed: BranchResponse = decode(&body);
    assert_eq!(renamed.name, "Exploration v2");

    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/branches/{}/archive", branch.id),
        &serde_json::json!({}),
        Some(&editor_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let archived: BranchResponse = decode(&body);
    assert_eq!(archived.status, "archived");
    assert!(archived.archived_at.is_some());

    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/branches/{}/restore", branch.id),
        &serde_json::json!({}),
        Some(&editor_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let restored: BranchResponse = decode(&body);
    assert_eq!(restored.status, "active");
    assert!(restored.archived_at.is_none());

    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/branches/{}/reviews", branch.id),
        &serde_json::json!({ "reviewer_ids": [] }),
        Some(&editor_token),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let error: ErrorResponse = decode(&body);
    assert_eq!(error.code, "bad_request");

    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/branches/{}/reviews", branch.id),
        &serde_json::json!({
            "reviewer_ids": [owner.id],
            "description": "Ready for owner review",
        }),
        Some(&editor_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let review: BranchReviewResponse = decode(&body);
    assert_eq!(review.branch.review_status, "in_review");
    assert_eq!(review.reviewers.len(), 1);
    assert_eq!(review.reviewers[0].status, "pending");

    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/branches/{}/reviews/respond", branch.id),
        &serde_json::json!({ "status": "approved", "note": "Ship it" }),
        Some(&owner_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let approved: BranchReviewResponse = decode(&body);
    assert_eq!(approved.branch.review_status, "approved");
    assert_eq!(approved.reviewers[0].status, "approved");
}

#[tokio::test]
async fn branch_update_and_merge_fence_heads_recover_conflicts_and_retry_safely() {
    let mut env = make_env().await;
    let nats_url = std::env::var("NATS_URL").unwrap_or_else(|_| "nats://127.0.0.1:4222".to_owned());
    let nats = async_nats::connect(nats_url)
        .await
        .expect("connect test NATS");
    env.state.nats = Some(nats.clone());
    env.router = build_router(env.state.clone());
    let owner = seed_user(&env.state).await;
    let token = login_user(&env.router, &owner).await.access_token;
    let workspace_id = seed_workspace_for(&env.state, owner.id).await;
    let main_document_id = seed_doc_in(&env.state, workspace_id, owner.id).await;
    seed_document_snapshot(
        &env.state,
        main_document_id,
        "page-a",
        1,
        "snap/base.zst",
        100,
    )
    .await;
    let branch = create_branch(&env, main_document_id, "Feature", &token).await;
    assert_eq!(branch.base_main_snapshot_seq, 2);

    // Both sides edit the same page after the branch base.
    seed_document_snapshot(
        &env.state,
        main_document_id,
        "page-a",
        3,
        "snap/main-change.zst",
        110,
    )
    .await;
    seed_document_snapshot(
        &env.state,
        branch.branch_document_id,
        "page-a",
        3,
        "snap/branch-change.zst",
        120,
    )
    .await;
    let (status, body) = send_get(
        &env.router,
        &format!("/v1/branches/{}/review", branch.id),
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let review: BranchReviewResponse = decode(&body);
    assert_eq!((review.main_head_seq, review.branch_head_seq), (3, 3));
    assert_eq!(review.changed_count, 1);
    assert_eq!(review.conflict_count, 1);

    let stale_operation = Uuid::now_v7();
    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/branches/{}/update-from-main", branch.id),
        &serde_json::json!({
            "expected_main_head_seq": 2,
            "expected_branch_head_seq": 3,
            "operation_id": stale_operation,
        }),
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    let stale_error: ErrorResponse = decode(&body);
    assert_eq!(stale_error.code, "conflict");
    let stale_events: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM document_version_events WHERE operation_id=$1")
            .bind(stale_operation)
            .fetch_one(&env.state.pg)
            .await
            .expect("count stale operation events");
    assert_eq!(stale_events, 0);

    let update_operation = Uuid::now_v7();
    let unresolved_update = serde_json::json!({
        "expected_main_head_seq": 3,
        "expected_branch_head_seq": 3,
        "operation_id": update_operation,
    });
    let (status, _) = send_json(
        &env.router,
        "POST",
        &format!("/v1/branches/{}/update-from-main", branch.id),
        &unresolved_update,
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    let (status, body) = send_get(
        &env.router,
        &format!("/v1/branches/{}/conflicts", branch.id),
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let conflicts: BranchConflictsResponse = decode(&body);
    let update_conflict = conflicts
        .conflicts
        .iter()
        .find(|conflict| conflict.operation_kind == "update")
        .expect("durable update conflict");
    assert_eq!(update_conflict.operation_id, update_operation);
    assert_eq!(update_conflict.page_id, "page-a");
    assert!(update_conflict.resolution.is_none());

    let resolved_update = serde_json::json!({
        "expected_main_head_seq": 3,
        "expected_branch_head_seq": 3,
        "operation_id": update_operation,
        "resolutions": [{ "page_id": "page-a", "choice": "branch" }],
    });
    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/branches/{}/update-from-main", branch.id),
        &resolved_update,
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let updated: BranchOperationResponse = decode(&body);
    assert_eq!(
        (updated.before_checkpoint_seq, updated.result_checkpoint_seq),
        (4, 5)
    );
    assert_eq!(updated.operation_id, update_operation);
    assert_eq!(updated.branch.last_main_snapshot_seq, 3);

    // Retry with the original now-stale heads returns the committed operation
    // instead of appending a second checkpoint pair.
    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/branches/{}/update-from-main", branch.id),
        &resolved_update,
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let update_retry: BranchOperationResponse = decode(&body);
    assert_eq!(update_retry.result_checkpoint_seq, 5);
    let update_events: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM document_version_events WHERE document_id=$1 AND operation_id=$2",
    )
    .bind(branch.branch_document_id)
    .bind(update_operation)
    .fetch_one(&env.state.pg)
    .await
    .expect("count update events");
    assert_eq!(update_events, 2);

    let (status, body) = send_get(
        &env.router,
        &format!("/v1/branches/{}/conflicts", branch.id),
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let conflicts: BranchConflictsResponse = decode(&body);
    let resolved = conflicts
        .conflicts
        .iter()
        .find(|conflict| conflict.operation_kind == "update")
        .expect("resolved update conflict remains recoverable");
    assert_eq!(resolved.resolution.as_deref(), Some("branch"));

    // Main changes again after the update base, creating a merge conflict.
    seed_document_snapshot(
        &env.state,
        main_document_id,
        "page-a",
        4,
        "snap/main-after-update.zst",
        130,
    )
    .await;
    let mut main_events = nats
        .subscribe(format!("events.documents.{main_document_id}"))
        .await
        .expect("subscribe main merge events");
    let mut branch_events = nats
        .subscribe(format!("events.documents.{}", branch.branch_document_id))
        .await
        .expect("subscribe branch merge events");
    nats.flush().await.expect("flush subscriptions");
    let merge_operation = Uuid::now_v7();
    let unresolved_merge = serde_json::json!({
        "expected_main_head_seq": 4,
        "expected_branch_head_seq": 5,
        "operation_id": merge_operation,
    });
    let (status, _) = send_json(
        &env.router,
        "POST",
        &format!("/v1/branches/{}/merge", branch.id),
        &unresolved_merge,
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    let resolved_merge = serde_json::json!({
        "expected_main_head_seq": 4,
        "expected_branch_head_seq": 5,
        "operation_id": merge_operation,
        "resolutions": [{ "page_id": "page-a", "choice": "branch" }],
        "description": "Keep the branch composition",
    });
    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/branches/{}/merge", branch.id),
        &resolved_merge,
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let merged: BranchOperationResponse = decode(&body);
    assert_eq!(
        (merged.before_checkpoint_seq, merged.result_checkpoint_seq),
        (5, 6)
    );
    assert_eq!(merged.branch.status, "merged");
    assert_eq!(merged.branch.review_status, "merged");
    assert_eq!(merged.branch.merge_snapshot_seq, Some(6));

    let main_event: DocEventPayload = serde_json::from_slice(
        &tokio::time::timeout(std::time::Duration::from_secs(3), main_events.next())
            .await
            .expect("main merge event timeout")
            .expect("main merge event")
            .payload,
    )
    .expect("decode main merge event");
    assert_eq!(main_event.kind, "branch_merged");
    assert_eq!(main_event.document_id, main_document_id);
    assert_eq!(main_event.revision, Some(6));
    assert_eq!(main_event.previous_revision, Some(4));
    assert!(main_event.reload_required);
    let branch_event: DocEventPayload = serde_json::from_slice(
        &tokio::time::timeout(std::time::Duration::from_secs(3), branch_events.next())
            .await
            .expect("branch merge event timeout")
            .expect("branch merge event")
            .payload,
    )
    .expect("decode branch merge event");
    assert_eq!(branch_event.kind, "branch_merged");
    assert_eq!(branch_event.document_id, branch.branch_document_id);
    assert_eq!(branch_event.revision, Some(5));
    assert_eq!(branch_event.source_snapshot_seq, Some(6));
    assert!(branch_event.reload_required);

    // A merge retry is successful even though the branch is now locked.
    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/branches/{}/merge", branch.id),
        &resolved_merge,
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let merge_retry: BranchOperationResponse = decode(&body);
    assert_eq!(merge_retry.result_checkpoint_seq, 6);
    let merge_events: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM document_version_events WHERE document_id=$1 AND operation_id=$2",
    )
    .bind(main_document_id)
    .bind(merge_operation)
    .fetch_one(&env.state.pg)
    .await
    .expect("count merge events");
    assert_eq!(merge_events, 2);

    let merged_key: String = sqlx::query_scalar(
        "SELECT s3_key FROM document_snapshots WHERE document_id=$1 AND page_id='page-a' AND snapshot_seq=6",
    )
    .bind(main_document_id)
    .fetch_one(&env.state.pg)
    .await
    .expect("read merged main checkpoint");
    assert_eq!(merged_key, "snap/branch-change.zst");
    let (status, body) = send_get(
        &env.router,
        &format!("/v1/branches/{}/conflicts", branch.id),
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let conflicts: BranchConflictsResponse = decode(&body);
    assert!(conflicts.conflicts.iter().any(|conflict| {
        conflict.operation_kind == "merge" && conflict.resolution.as_deref() == Some("branch")
    }));

    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/documents/{}/session", branch.branch_document_id),
        &serde_json::json!({}),
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    let session_error: ErrorResponse = decode(&body);
    assert_eq!(session_error.code, "conflict");

    // All mutation paths reject a new operation after merge.
    for (method, uri, body) in [
        (
            "PATCH",
            format!("/v1/branches/{}", branch.id),
            serde_json::json!({ "name": "Too late" }),
        ),
        (
            "POST",
            format!("/v1/branches/{}/archive", branch.id),
            serde_json::json!({}),
        ),
        (
            "POST",
            format!("/v1/branches/{}/update-from-main", branch.id),
            serde_json::json!({ "operation_id": Uuid::now_v7() }),
        ),
    ] {
        let (status, _) = send_json(&env.router, method, &uri, &body, Some(&token)).await;
        assert_eq!(
            status,
            StatusCode::CONFLICT,
            "merged branch mutation: {uri}"
        );
    }
}
