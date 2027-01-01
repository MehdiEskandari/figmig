//! M14 integration tests — retroactive coverage for the M13.13
//! → M14.x endpoints that don't have dedicated test files yet.
//! Each test boots a fresh `TestEnv` (real PG + Redis), seeds
//! a user, and drives the router via `tower::ServiceExt::oneshot`.

mod common;

use axum::http::StatusCode;
use figma_protocol::rest::{
    AddMemberRequest, AddReactionRequest, CommentAttachmentInput, CommentResponse,
    CommentsListResponse, CreateCommentRequest, CreateDocumentRequest, CreateTokenRequest,
    CreateTokenResponse, ErrorResponse, MeResponse, NotificationsListResponse, PatchMeRequest,
    SessionsListResponse, TokensListResponse, TotpSetupResponse, UpdateCommentRequest,
    UpdateWorkspaceRequest,
};

use crate::common::*;

async fn seed_workspace_for(state: &figma_api::AppState, owner_id: uuid::Uuid) -> uuid::Uuid {
    let ws_id = uuid::Uuid::now_v7();
    sqlx::query!(
        r#"INSERT INTO workspaces (id, name) VALUES ($1, $2)"#,
        ws_id,
        "M14 Test WS",
    )
    .execute(&state.pg)
    .await
    .expect("seed workspace");
    sqlx::query!(
        r#"INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'owner')"#,
        ws_id,
        owner_id,
    )
    .execute(&state.pg)
    .await
    .expect("seed member");
    ws_id
}

async fn seed_doc_in(
    state: &figma_api::AppState,
    ws_id: uuid::Uuid,
    owner_id: uuid::Uuid,
) -> uuid::Uuid {
    let id = uuid::Uuid::now_v7();
    sqlx::query!(
        r#"INSERT INTO documents (id, workspace_id, name, owner_user_id)
           VALUES ($1, $2, $3, $4)"#,
        id,
        ws_id,
        "M14 Test Doc",
        owner_id,
    )
    .execute(&state.pg)
    .await
    .expect("seed doc");
    id
}

// ── M13.13 / M13.21 — PATCH /v1/me ────────────────────────────

#[tokio::test]
async fn patch_me_updates_display_name_and_settings() {
    let env = make_env().await;
    let user = seed_user(&env.state).await;
    let tokens = login_user(&env.router, &user).await;
    let body = PatchMeRequest {
        display_name: Some("Renamed Person".into()),
        avatar_url: None,
        role: Some("Design".into()),
        language: Some("fa".into()),
        settings: Some(serde_json::json!({"enhanceContrast": true, "twoFactor": false})),
        theme: None,
    };
    let (status, raw) = send_json(
        &env.router,
        "PATCH",
        "/v1/me",
        &body,
        Some(&tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let me: MeResponse = decode(&raw);
    assert_eq!(me.display_name, "Renamed Person");
    assert_eq!(me.role, "Design");
    assert_eq!(me.language, "fa");
    assert_eq!(
        me.settings.get("enhanceContrast").and_then(|v| v.as_bool()),
        Some(true),
    );
}

#[tokio::test]
async fn patch_me_rejects_empty_display_name() {
    let env = make_env().await;
    let user = seed_user(&env.state).await;
    let tokens = login_user(&env.router, &user).await;
    let body = PatchMeRequest {
        display_name: Some("   ".into()),
        ..Default::default()
    };
    let (status, raw) = send_json(
        &env.router,
        "PATCH",
        "/v1/me",
        &body,
        Some(&tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let err: ErrorResponse = decode(&raw);
    assert_eq!(err.code, "bad_request");
}

#[tokio::test]
async fn patch_me_rejects_non_object_settings() {
    let env = make_env().await;
    let user = seed_user(&env.state).await;
    let tokens = login_user(&env.router, &user).await;
    let body = PatchMeRequest {
        settings: Some(serde_json::json!([1, 2, 3])),
        ..Default::default()
    };
    let (status, _) = send_json(
        &env.router,
        "PATCH",
        "/v1/me",
        &body,
        Some(&tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

// ── M13.22 — /v1/auth/sessions ────────────────────────────────

#[tokio::test]
async fn list_sessions_includes_caller() {
    let env = make_env().await;
    let user = seed_user(&env.state).await;
    let tokens = login_user(&env.router, &user).await;
    let (status, raw) =
        send_get(&env.router, "/v1/auth/sessions", Some(&tokens.access_token)).await;
    assert_eq!(status, StatusCode::OK);
    let list: SessionsListResponse = decode(&raw);
    // At least one session (the one we just logged in with) and
    // it must be flagged is_current.
    assert!(!list.sessions.is_empty());
    let current = list.sessions.iter().find(|s| s.is_current);
    assert!(current.is_some(), "no is_current session in list");
}

// ── M13.23 — /v1/auth/tokens ──────────────────────────────────

#[tokio::test]
async fn create_token_returns_secret_once() {
    let env = make_env().await;
    let user = seed_user(&env.state).await;
    let tokens = login_user(&env.router, &user).await;
    let (status, raw) = send_json(
        &env.router,
        "POST",
        "/v1/auth/tokens",
        &CreateTokenRequest {
            name: "ci-script".into(),
            expires_at: None,
            scopes: None,
        },
        Some(&tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let created: CreateTokenResponse = decode(&raw);
    assert!(created.secret.starts_with("fmpat_"));
    assert!(created.token_prefix.starts_with("fmpat_"));
    assert_eq!(created.name, "ci-script");

    // Subsequent list does NOT include the secret.
    let (status, raw) = send_get(&env.router, "/v1/auth/tokens", Some(&tokens.access_token)).await;
    assert_eq!(status, StatusCode::OK);
    let list: TokensListResponse = decode(&raw);
    assert_eq!(list.tokens.len(), 1);
    // Belt + suspenders: response shape has no `secret` field.
    let serialized = serde_json::to_string(&list.tokens[0]).unwrap();
    assert!(!serialized.contains("secret"));
}

#[tokio::test]
async fn duplicate_token_name_returns_409() {
    let env = make_env().await;
    let user = seed_user(&env.state).await;
    let tokens = login_user(&env.router, &user).await;
    let body = CreateTokenRequest {
        name: "dup".into(),
        expires_at: None,
        scopes: None,
    };
    let (s1, _) = send_json(
        &env.router,
        "POST",
        "/v1/auth/tokens",
        &body,
        Some(&tokens.access_token),
    )
    .await;
    assert_eq!(s1, StatusCode::CREATED);
    let (s2, _) = send_json(
        &env.router,
        "POST",
        "/v1/auth/tokens",
        &body,
        Some(&tokens.access_token),
    )
    .await;
    assert_eq!(s2, StatusCode::CONFLICT);
}

// ── M14.1 — PAT bearer auth ──────────────────────────────────

#[tokio::test]
async fn pat_bearer_can_hit_me() {
    let env = make_env().await;
    let user = seed_user(&env.state).await;
    let tokens = login_user(&env.router, &user).await;
    let (_, raw) = send_json(
        &env.router,
        "POST",
        "/v1/auth/tokens",
        &CreateTokenRequest {
            name: "auth-test".into(),
            expires_at: None,
            scopes: None,
        },
        Some(&tokens.access_token),
    )
    .await;
    let created: CreateTokenResponse = decode(&raw);
    let (status, raw) = send_get(&env.router, "/v1/me", Some(&created.secret)).await;
    assert_eq!(status, StatusCode::OK);
    let me: MeResponse = decode(&raw);
    assert_eq!(me.id, user.id);
}

#[tokio::test]
async fn pat_bearer_rejects_garbage() {
    let env = make_env().await;
    let (status, _) = send_get(
        &env.router,
        "/v1/me",
        Some("fmpat_definitely_not_a_real_token"),
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
}

// ── M13.18 — share modal helpers ─────────────────────────────

#[tokio::test]
async fn resolve_user_by_email_round_trips() {
    let env = make_env().await;
    let user = seed_user(&env.state).await;
    let tokens = login_user(&env.router, &user).await;
    let (status, raw) = send_json(
        &env.router,
        "POST",
        "/v1/users/resolve",
        &serde_json::json!({ "email": user.email }),
        Some(&tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let resp: serde_json::Value = serde_json::from_slice(&raw).unwrap();
    assert_eq!(resp["id"], serde_json::json!(user.id));
}

#[tokio::test]
async fn resolve_user_unknown_email_404() {
    let env = make_env().await;
    let user = seed_user(&env.state).await;
    let tokens = login_user(&env.router, &user).await;
    let (status, _) = send_json(
        &env.router,
        "POST",
        "/v1/users/resolve",
        &serde_json::json!({ "email": "ghost@nowhere.local" }),
        Some(&tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

// ── M13.20 — workspace plan PATCH ────────────────────────────

#[tokio::test]
async fn workspace_patch_cannot_change_billing_plan() {
    let env = make_env().await;
    let user = seed_user(&env.state).await;
    let tokens = login_user(&env.router, &user).await;
    let ws_id = seed_workspace_for(&env.state, user.id).await;

    let body = UpdateWorkspaceRequest {
        name: None,
        plan: Some("pro".into()),
    };
    let (status, _) = send_json(
        &env.router,
        "PATCH",
        &format!("/v1/workspaces/{ws_id}"),
        &body,
        Some(&tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);

    let bad = UpdateWorkspaceRequest {
        name: None,
        plan: Some("unicorn".into()),
    };
    let (status, _) = send_json(
        &env.router,
        "PATCH",
        &format!("/v1/workspaces/{ws_id}"),
        &bad,
        Some(&tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
}

// ── M14.7 — TOTP setup ────────────────────────────────────────

#[tokio::test]
async fn totp_setup_returns_secret_and_uri() {
    let env = make_env().await;
    let user = seed_user(&env.state).await;
    let tokens = login_user(&env.router, &user).await;
    let (status, raw) = send_json(
        &env.router,
        "POST",
        "/v1/auth/2fa/setup",
        &serde_json::json!({"current_password": user.password}),
        Some(&tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let setup: TotpSetupResponse = decode(&raw);
    assert!(!setup.secret.is_empty());
    assert!(setup.uri.starts_with("otpauth://totp/"));
}

// ── M14.5 — comments + mentions ──────────────────────────────

#[tokio::test]
async fn comment_create_and_list() {
    let env = make_env().await;
    let user = seed_user(&env.state).await;
    let tokens = login_user(&env.router, &user).await;
    let ws_id = seed_workspace_for(&env.state, user.id).await;
    let doc_id = seed_doc_in(&env.state, ws_id, user.id).await;

    let (status, raw) = send_json(
        &env.router,
        "POST",
        &format!("/v1/documents/{doc_id}/comments"),
        &CreateCommentRequest {
            body: "First!".into(),
            parent_id: None,
            node_id: None,
            page_id: None,
            position_x: None,
            position_y: None,
            anchor_offset_x: None,
            anchor_offset_y: None,
            region_width: None,
            region_height: None,
            attachments: vec![],
        },
        Some(&tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let created: CommentResponse = decode(&raw);
    assert_eq!(created.body, "First!");

    let (status, raw) = send_get(
        &env.router,
        &format!("/v1/documents/{doc_id}/comments"),
        Some(&tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let list: CommentsListResponse = decode(&raw);
    assert_eq!(list.comments.len(), 1);
    assert_eq!(list.comments[0].id, created.id);
}

#[tokio::test]
async fn comment_read_state_is_user_scoped_and_mark_all_is_document_scoped() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let viewer = seed_user(&env.state).await;
    let owner_tokens = login_user(&env.router, &owner).await;
    let viewer_tokens = login_user(&env.router, &viewer).await;
    let ws_id = seed_workspace_for(&env.state, owner.id).await;
    sqlx::query!(
        r#"
        INSERT INTO workspace_members (workspace_id, user_id, role)
        VALUES ($1, $2, 'viewer')
        "#,
        ws_id,
        viewer.id,
    )
    .execute(&env.state.pg)
    .await
    .expect("seed viewer membership");
    let doc_id = seed_doc_in(&env.state, ws_id, owner.id).await;
    let comments_path = format!("/v1/documents/{doc_id}/comments");

    let (status, raw) = send_json(
        &env.router,
        "POST",
        &comments_path,
        &CreateCommentRequest {
            body: "Unread for the viewer".into(),
            parent_id: None,
            node_id: None,
            page_id: None,
            position_x: None,
            position_y: None,
            anchor_offset_x: None,
            anchor_offset_y: None,
            region_width: None,
            region_height: None,
            attachments: vec![],
        },
        Some(&owner_tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let root: CommentResponse = decode(&raw);

    let (status, raw) = send_get(
        &env.router,
        &comments_path,
        Some(&viewer_tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let viewer_list: CommentsListResponse = decode(&raw);
    assert_eq!(viewer_list.comments[0].read_at, None);

    let (status, _) = send_json(
        &env.router,
        "POST",
        &format!("/v1/comments/{}/read", root.id),
        &serde_json::json!({}),
        Some(&viewer_tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);

    let (status, raw) = send_get(
        &env.router,
        &comments_path,
        Some(&viewer_tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let read_list: CommentsListResponse = decode(&raw);
    assert!(read_list.comments[0].read_at.is_some());

    let (status, raw) = send_json(
        &env.router,
        "POST",
        &comments_path,
        &CreateCommentRequest {
            body: "A new reply".into(),
            parent_id: Some(root.id),
            node_id: None,
            page_id: None,
            position_x: None,
            position_y: None,
            anchor_offset_x: None,
            anchor_offset_y: None,
            region_width: None,
            region_height: None,
            attachments: vec![],
        },
        Some(&owner_tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let reply: CommentResponse = decode(&raw);

    let (status, raw) = send_get(
        &env.router,
        &comments_path,
        Some(&viewer_tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let with_reply: CommentsListResponse = decode(&raw);
    assert!(with_reply.comments[0].read_at.is_some());
    assert_eq!(with_reply.comments[1].read_at, None);

    let (status, _) = send_json(
        &env.router,
        "POST",
        &format!("/v1/documents/{doc_id}/comments/read"),
        &serde_json::json!({}),
        Some(&viewer_tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);

    let (status, raw) = send_get(
        &env.router,
        &comments_path,
        Some(&viewer_tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let all_read: CommentsListResponse = decode(&raw);
    assert!(all_read
        .comments
        .iter()
        .all(|comment| comment.read_at.is_some()));

    // Seed explicit owner receipts too, then mark the thread unread through
    // its reply. The inverse operation must resolve the root recursively and
    // delete only the caller's receipts.
    let (status, _) = send_json(
        &env.router,
        "POST",
        &format!("/v1/comments/{}/read", root.id),
        &serde_json::json!({}),
        Some(&owner_tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);

    let (status, _) = send_delete(
        &env.router,
        &format!("/v1/comments/{}/read", reply.id),
        Some(&viewer_tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);

    for _ in 0..2 {
        let (status, raw) = send_get(
            &env.router,
            &comments_path,
            Some(&viewer_tokens.access_token),
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        let unread_thread: CommentsListResponse = decode(&raw);
        assert!(unread_thread
            .comments
            .iter()
            .all(|comment| comment.read_at.is_none()));
    }

    let viewer_receipt_count = sqlx::query_scalar::<_, i64>(
        "SELECT COUNT(*)::bigint FROM comment_reads WHERE user_id = $1 AND comment_id = ANY($2)",
    )
    .bind(viewer.id)
    .bind(vec![root.id, reply.id])
    .fetch_one(&env.state.pg)
    .await
    .expect("viewer thread receipt count");
    assert_eq!(viewer_receipt_count, 0);

    let owner_receipt_count = sqlx::query_scalar::<_, i64>(
        "SELECT COUNT(*)::bigint FROM comment_reads WHERE user_id = $1 AND comment_id = ANY($2)",
    )
    .bind(owner.id)
    .bind(vec![root.id, reply.id])
    .fetch_one(&env.state.pg)
    .await
    .expect("owner thread receipt count");
    assert_eq!(owner_receipt_count, 2);

    let (status, raw) = send_get(
        &env.router,
        &comments_path,
        Some(&owner_tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let owner_list: CommentsListResponse = decode(&raw);
    assert!(owner_list
        .comments
        .iter()
        .all(|comment| comment.read_at.is_some()));

    // Authored comments use real receipts too: the owner can explicitly mark
    // the entire self-authored thread unread and the list must not synthesize
    // those rows back to read from authorship alone.
    let (status, _) = send_delete(
        &env.router,
        &format!("/v1/comments/{}/read", root.id),
        Some(&owner_tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);

    let (status, raw) = send_get(
        &env.router,
        &comments_path,
        Some(&owner_tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let owner_unread: CommentsListResponse = decode(&raw);
    assert!(owner_unread
        .comments
        .iter()
        .all(|comment| comment.read_at.is_none()));
}

#[tokio::test]
async fn canvas_comment_anchor_round_trips_and_rejects_partial_coordinates() {
    let env = make_env().await;
    let user = seed_user(&env.state).await;
    let tokens = login_user(&env.router, &user).await;
    let ws_id = seed_workspace_for(&env.state, user.id).await;
    let doc_id = seed_doc_in(&env.state, ws_id, user.id).await;
    let comments_path = format!("/v1/documents/{doc_id}/comments");
    let attachment_sha = "a".repeat(64);
    let attachment_url = format!("/figma-docs/assets/{doc_id}/{attachment_sha}.png");

    let (status, raw) = send_json(
        &env.router,
        "POST",
        &comments_path,
        &CreateCommentRequest {
            body: "Pinned feedback".into(),
            parent_id: None,
            node_id: Some("node-42".into()),
            page_id: Some("page-2".into()),
            position_x: Some(123.5),
            position_y: Some(-47.25),
            anchor_offset_x: Some(23.5),
            anchor_offset_y: Some(12.75),
            region_width: Some(80.0),
            region_height: Some(44.0),
            attachments: vec![CommentAttachmentInput {
                asset_url: attachment_url.clone(),
                content_type: "image/png".into(),
                byte_size: 128,
                sha256: attachment_sha.clone(),
            }],
        },
        Some(&tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let created: CommentResponse = decode(&raw);
    assert_eq!(created.node_id.as_deref(), Some("node-42"));
    assert_eq!(created.page_id.as_deref(), Some("page-2"));
    assert_eq!(created.position_x, Some(123.5));
    assert_eq!(created.position_y, Some(-47.25));
    assert_eq!(created.anchor_offset_x, Some(23.5));
    assert_eq!(created.anchor_offset_y, Some(12.75));
    assert_eq!(created.region_width, Some(80.0));
    assert_eq!(created.region_height, Some(44.0));
    assert_eq!(created.attachments.len(), 1);
    assert_eq!(created.attachments[0].asset_url, attachment_url);

    let (status, raw) = send_get(&env.router, &comments_path, Some(&tokens.access_token)).await;
    assert_eq!(status, StatusCode::OK);
    let list: CommentsListResponse = decode(&raw);
    assert_eq!(list.comments[0].page_id.as_deref(), Some("page-2"));
    assert_eq!(list.comments[0].position_x, Some(123.5));
    assert_eq!(list.comments[0].position_y, Some(-47.25));
    assert_eq!(list.comments[0].anchor_offset_x, Some(23.5));
    assert_eq!(list.comments[0].anchor_offset_y, Some(12.75));
    assert_eq!(list.comments[0].region_width, Some(80.0));
    assert_eq!(list.comments[0].region_height, Some(44.0));
    assert_eq!(list.comments[0].attachments.len(), 1);
    assert_eq!(list.comments[0].attachments[0].sha256, attachment_sha);

    let comment_path = format!("/v1/comments/{}", created.id);
    let (status, raw) = send_json(
        &env.router,
        "PATCH",
        &comment_path,
        &UpdateCommentRequest {
            node_id: Some("frame-99".into()),
            page_id: Some("page-3".into()),
            position_x: Some(260.0),
            position_y: Some(180.0),
            anchor_offset_x: Some(60.0),
            anchor_offset_y: Some(30.0),
            ..Default::default()
        },
        Some(&tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let moved: CommentResponse = decode(&raw);
    assert_eq!(moved.node_id.as_deref(), Some("frame-99"));
    assert_eq!(moved.page_id.as_deref(), Some("page-3"));
    assert_eq!(moved.position_x, Some(260.0));
    assert_eq!(moved.position_y, Some(180.0));
    assert_eq!(moved.anchor_offset_x, Some(60.0));
    assert_eq!(moved.anchor_offset_y, Some(30.0));
    assert_eq!(moved.region_width, Some(80.0));
    assert_eq!(moved.region_height, Some(44.0));

    let (status, raw) = send_json(
        &env.router,
        "PATCH",
        &comment_path,
        &UpdateCommentRequest {
            detach_node: true,
            page_id: Some("page-3".into()),
            position_x: Some(310.0),
            position_y: Some(205.0),
            clear_anchor_offset: true,
            ..Default::default()
        },
        Some(&tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let detached: CommentResponse = decode(&raw);
    assert_eq!(detached.node_id, None);
    assert_eq!(detached.position_x, Some(310.0));
    assert_eq!(detached.position_y, Some(205.0));
    assert_eq!(detached.anchor_offset_x, None);
    assert_eq!(detached.anchor_offset_y, None);
    assert_eq!(detached.region_width, Some(80.0));
    assert_eq!(detached.region_height, Some(44.0));

    let (status, raw) = send_json(
        &env.router,
        "PATCH",
        &comment_path,
        &UpdateCommentRequest {
            clear_region: true,
            ..Default::default()
        },
        Some(&tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let point_comment: CommentResponse = decode(&raw);
    assert_eq!(point_comment.region_width, None);
    assert_eq!(point_comment.region_height, None);

    let (status, _) = send_json(
        &env.router,
        "POST",
        &comments_path,
        &CreateCommentRequest {
            body: "Broken pin".into(),
            parent_id: None,
            node_id: None,
            page_id: Some("page-2".into()),
            position_x: Some(1.0),
            position_y: None,
            anchor_offset_x: None,
            anchor_offset_y: None,
            region_width: None,
            region_height: None,
            attachments: vec![],
        },
        Some(&tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn comment_reply_links_to_parent() {
    let env = make_env().await;
    let user = seed_user(&env.state).await;
    let tokens = login_user(&env.router, &user).await;
    let ws_id = seed_workspace_for(&env.state, user.id).await;
    let doc_id = seed_doc_in(&env.state, ws_id, user.id).await;

    let (_, raw) = send_json(
        &env.router,
        "POST",
        &format!("/v1/documents/{doc_id}/comments"),
        &CreateCommentRequest {
            body: "Parent".into(),
            parent_id: None,
            node_id: None,
            page_id: None,
            position_x: None,
            position_y: None,
            anchor_offset_x: None,
            anchor_offset_y: None,
            region_width: None,
            region_height: None,
            attachments: vec![],
        },
        Some(&tokens.access_token),
    )
    .await;
    let parent: CommentResponse = decode(&raw);

    let (status, raw) = send_json(
        &env.router,
        "POST",
        &format!("/v1/documents/{doc_id}/comments"),
        &CreateCommentRequest {
            body: "Reply".into(),
            parent_id: Some(parent.id),
            node_id: None,
            page_id: None,
            position_x: None,
            position_y: None,
            anchor_offset_x: None,
            anchor_offset_y: None,
            region_width: None,
            region_height: None,
            attachments: vec![],
        },
        Some(&tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let reply: CommentResponse = decode(&raw);
    assert_eq!(reply.parent_id, Some(parent.id));
}

#[tokio::test]
async fn comment_edit_refreshes_mentions_and_keeps_inapp_notification_enabled() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let collaborator = seed_user(&env.state).await;
    let owner_tokens = login_user(&env.router, &owner).await;
    let collaborator_tokens = login_user(&env.router, &collaborator).await;
    let ws_id = seed_workspace_for(&env.state, owner.id).await;
    seed_workspace_member(&env.state, ws_id, collaborator.id, "viewer").await;
    let doc_id = seed_doc_in(&env.state, ws_id, owner.id).await;

    // Legacy rows may say "disable in-app mentions", but Figma's comment
    // contract keeps bell notifications enabled independently of email.
    sqlx::query(
        r#"
        INSERT INTO user_notification_prefs (user_id, key, enabled)
        VALUES ($1, 'inapp.mentions', false)
        ON CONFLICT (user_id, key) DO UPDATE SET enabled = false
        "#,
    )
    .bind(collaborator.id)
    .execute(&env.state.pg)
    .await
    .expect("seed legacy inapp pref");

    let (_, raw) = send_json(
        &env.router,
        "POST",
        &format!("/v1/documents/{doc_id}/comments"),
        &CreateCommentRequest {
            body: "Before edit".into(),
            parent_id: None,
            node_id: None,
            page_id: None,
            position_x: None,
            position_y: None,
            anchor_offset_x: None,
            anchor_offset_y: None,
            region_width: None,
            region_height: None,
            attachments: vec![],
        },
        Some(&owner_tokens.access_token),
    )
    .await;
    let comment: CommentResponse = decode(&raw);
    let edited_body = format!("Please review @{}", collaborator.email);
    let (status, raw) = send_json(
        &env.router,
        "PATCH",
        &format!("/v1/comments/{}", comment.id),
        &UpdateCommentRequest {
            body: Some(edited_body),
            ..Default::default()
        },
        Some(&owner_tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let edited: CommentResponse = decode(&raw);
    assert_eq!(edited.mentions, vec![collaborator.id]);

    let mention_count = sqlx::query_scalar::<_, i64>(
        r#"
        SELECT COUNT(*)::bigint
        FROM comment_mentions
        WHERE comment_id = $1 AND mentioned_user_id = $2
        "#,
    )
    .bind(comment.id)
    .bind(collaborator.id)
    .fetch_one(&env.state.pg)
    .await
    .expect("mention mirror count");
    assert_eq!(mention_count, 1);

    let email_event_count = sqlx::query_scalar::<_, i64>(
        r#"
        SELECT COUNT(*)::bigint
        FROM comment_email_events
        WHERE comment_id = $1 AND event_kind = 'mention_edit'
        "#,
    )
    .bind(comment.id)
    .fetch_one(&env.state.pg)
    .await
    .expect("mention edit source event");
    assert_eq!(email_event_count, 1);

    let (status, raw) = send_get(
        &env.router,
        "/v1/notifications",
        Some(&collaborator_tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let notifications: NotificationsListResponse = decode(&raw);
    assert!(notifications
        .notifications
        .iter()
        .any(|notification| notification.kind == "comment_mention"));
}

#[tokio::test]
async fn comment_reject_empty_body() {
    let env = make_env().await;
    let user = seed_user(&env.state).await;
    let tokens = login_user(&env.router, &user).await;
    let ws_id = seed_workspace_for(&env.state, user.id).await;
    let doc_id = seed_doc_in(&env.state, ws_id, user.id).await;

    let (status, _) = send_json(
        &env.router,
        "POST",
        &format!("/v1/documents/{doc_id}/comments"),
        &CreateCommentRequest {
            body: "   ".into(),
            parent_id: None,
            node_id: None,
            page_id: None,
            position_x: None,
            position_y: None,
            anchor_offset_x: None,
            anchor_offset_y: None,
            region_width: None,
            region_height: None,
            attachments: vec![],
        },
        Some(&tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn comment_reactions_are_idempotent_and_user_scoped() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let collaborator = seed_user(&env.state).await;
    let owner_tokens = login_user(&env.router, &owner).await;
    let collaborator_tokens = login_user(&env.router, &collaborator).await;
    let ws_id = seed_workspace_for(&env.state, owner.id).await;
    common::seed_workspace_member(&env.state, ws_id, collaborator.id, "editor").await;
    let doc_id = seed_doc_in(&env.state, ws_id, owner.id).await;

    let (status, raw) = send_json(
        &env.router,
        "POST",
        &format!("/v1/documents/{doc_id}/comments"),
        &CreateCommentRequest {
            body: "React to this".into(),
            parent_id: None,
            node_id: None,
            page_id: None,
            position_x: None,
            position_y: None,
            anchor_offset_x: None,
            anchor_offset_y: None,
            region_width: None,
            region_height: None,
            attachments: vec![],
        },
        Some(&owner_tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let comment: CommentResponse = decode(&raw);

    let reaction_path = format!("/v1/comments/{}/reactions", comment.id);
    for _ in 0..2 {
        let (status, _) = send_json(
            &env.router,
            "POST",
            &reaction_path,
            &AddReactionRequest {
                emoji: "👍".into()
            },
            Some(&owner_tokens.access_token),
        )
        .await;
        assert_eq!(status, StatusCode::NO_CONTENT);
    }
    let (status, _) = send_json(
        &env.router,
        "POST",
        &reaction_path,
        &AddReactionRequest {
            emoji: "👍".into()
        },
        Some(&collaborator_tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);

    let email_source_count = sqlx::query_scalar::<_, i64>(
        r#"
        SELECT COUNT(*)::bigint
        FROM comment_email_events
        WHERE comment_id = $1 AND event_kind = 'reaction'
        "#,
    )
    .bind(comment.id)
    .fetch_one(&env.state.pg)
    .await
    .expect("reaction email source count");
    assert_eq!(
        email_source_count, 2,
        "two distinct reactors create two source events; duplicate POST creates none"
    );

    let comments_path = format!("/v1/documents/{doc_id}/comments");
    let (status, raw) = send_get(
        &env.router,
        &comments_path,
        Some(&owner_tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let owner_view: CommentsListResponse = decode(&raw);
    let owner_tally = owner_view.comments[0]
        .reactions
        .get("👍")
        .expect("owner reaction tally");
    assert_eq!(
        owner_tally.count, 2,
        "duplicate owner POST stays idempotent"
    );
    assert!(owner_tally.me_reacted);

    let (status, _) = send_delete(
        &env.router,
        &format!("/v1/comments/{}/reactions/%F0%9F%91%8D", comment.id),
        Some(&collaborator_tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);

    let (status, raw) = send_get(
        &env.router,
        &comments_path,
        Some(&collaborator_tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let collaborator_view: CommentsListResponse = decode(&raw);
    let collaborator_tally = collaborator_view.comments[0]
        .reactions
        .get("👍")
        .expect("collaborator reaction tally");
    assert_eq!(collaborator_tally.count, 1);
    assert!(!collaborator_tally.me_reacted);

    // The canvas thread exposes Figma's broad emoji catalog, including
    // multi-codepoint ZWJ sequences. This choice used to be visible but fail
    // with a 400 because the API accepted only twelve quick reactions.
    let complex_emoji = "😶‍🌫️";
    let (status, _) = send_json(
        &env.router,
        "POST",
        &reaction_path,
        &AddReactionRequest {
            emoji: complex_emoji.into(),
        },
        Some(&collaborator_tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);

    let (status, raw) = send_get(
        &env.router,
        &comments_path,
        Some(&collaborator_tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let collaborator_view: CommentsListResponse = decode(&raw);
    let complex_tally = collaborator_view.comments[0]
        .reactions
        .get(complex_emoji)
        .expect("complex emoji reaction tally");
    assert_eq!(complex_tally.count, 1);
    assert!(complex_tally.me_reacted);

    // DELETE remains idempotent. The second retry must not require a row and
    // the handler must not emit another removal bridge event.
    let complex_reaction_path = format!(
        "/v1/comments/{}/reactions/%F0%9F%98%B6%E2%80%8D%F0%9F%8C%AB%EF%B8%8F",
        comment.id
    );
    for _ in 0..2 {
        let (status, _) = send_delete(
            &env.router,
            &complex_reaction_path,
            Some(&collaborator_tokens.access_token),
        )
        .await;
        assert_eq!(status, StatusCode::NO_CONTENT);
    }

    let (status, raw) = send_get(
        &env.router,
        &comments_path,
        Some(&collaborator_tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let collaborator_view: CommentsListResponse = decode(&raw);
    assert!(!collaborator_view.comments[0]
        .reactions
        .contains_key(complex_emoji));

    let (status, _) = send_json(
        &env.router,
        "POST",
        &reaction_path,
        &AddReactionRequest {
            emoji: "👍👍".into(),
        },
        Some(&collaborator_tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

// ── M13.17 — notifications list ──────────────────────────────

#[tokio::test]
async fn notifications_list_empty_for_new_user() {
    let env = make_env().await;
    let user = seed_user(&env.state).await;
    let tokens = login_user(&env.router, &user).await;
    let (status, raw) =
        send_get(&env.router, "/v1/notifications", Some(&tokens.access_token)).await;
    assert_eq!(status, StatusCode::OK);
    let list: NotificationsListResponse = decode(&raw);
    assert_eq!(list.notifications.len(), 0);
    assert_eq!(list.unread_count, 0);
}

// ── M14.10 — Plan enforcement (402 paywall) ──────────────────

#[tokio::test]
async fn document_create_402_when_free_workspace_at_cap() {
    let env = make_env().await;
    let user = seed_user(&env.state).await;
    let tokens = login_user(&env.router, &user).await;
    let ws_id = seed_workspace_for(&env.state, user.id).await;

    // Free plan caps active docs at 10. Pre-seed 10 docs so the
    // next create is the first cap miss.
    for _ in 0..10 {
        seed_doc_in(&env.state, ws_id, user.id).await;
    }

    let (status, raw) = send_json(
        &env.router,
        "POST",
        "/v1/documents",
        &CreateDocumentRequest {
            workspace_id: ws_id,
            project_id: None,
            name: "over cap".into(),
            draft: false,
            kind: None,
        },
        Some(&tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::PAYMENT_REQUIRED);
    let err: ErrorResponse = decode(&raw);
    assert_eq!(err.code, "plan_limit_exceeded");
    assert!(err.message.contains("documents"));
}

#[tokio::test]
async fn workspace_member_add_402_when_free_at_cap() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let tokens = login_user(&env.router, &owner).await;
    let ws_id = seed_workspace_for(&env.state, owner.id).await;

    // Free plan caps members at 3. Owner is already a member; add
    // two more to hit the 3-member ceiling, then the 4th add 402s.
    for _ in 0..2 {
        let extra = seed_user(&env.state).await;
        let (status, _) = send_json(
            &env.router,
            "POST",
            &format!("/v1/workspaces/{ws_id}/members"),
            &AddMemberRequest {
                user_id: extra.id,
                role: "viewer".into(),
            },
            Some(&tokens.access_token),
        )
        .await;
        assert_eq!(status, StatusCode::CREATED);
    }

    let blocked = seed_user(&env.state).await;
    let (status, raw) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{ws_id}/members"),
        &AddMemberRequest {
            user_id: blocked.id,
            role: "viewer".into(),
        },
        Some(&tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::PAYMENT_REQUIRED);
    let err: ErrorResponse = decode(&raw);
    assert_eq!(err.code, "plan_limit_exceeded");
    assert!(err.message.contains("members"));
}

#[tokio::test]
async fn pro_plan_lifts_document_cap() {
    let env = make_env().await;
    let user = seed_user(&env.state).await;
    let tokens = login_user(&env.router, &user).await;
    let ws_id = seed_workspace_for(&env.state, user.id).await;

    // Bump the workspace to "pro" — cap goes from 10 to 200, so
    // the 11th create succeeds where Free would 402.
    sqlx::query!(r#"UPDATE workspaces SET plan = 'pro' WHERE id = $1"#, ws_id)
        .execute(&env.state.pg)
        .await
        .expect("upgrade workspace plan");
    for _ in 0..10 {
        seed_doc_in(&env.state, ws_id, user.id).await;
    }

    let (status, _) = send_json(
        &env.router,
        "POST",
        "/v1/documents",
        &CreateDocumentRequest {
            workspace_id: ws_id,
            project_id: None,
            name: "no cap on pro".into(),
            draft: false,
            kind: None,
        },
        Some(&tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
}

// ── M14.x — workspace email invites (unregistered-email flow) ──

#[tokio::test]
async fn invite_known_email_adds_member_immediately() {
    use figma_protocol::rest::{InviteMemberRequest, InviteMemberResponse};

    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let invitee = seed_user(&env.state).await;
    let tokens = login_user(&env.router, &owner).await;
    let ws_id = seed_workspace_for(&env.state, owner.id).await;

    let (status, raw) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{ws_id}/invite"),
        &InviteMemberRequest {
            email: invitee.email.clone(),
            role: "editor".into(),
        },
        Some(&tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let resp: InviteMemberResponse = decode(&raw);
    match resp {
        InviteMemberResponse::Member(m) => {
            assert_eq!(m.user_id, invitee.id);
            assert_eq!(m.role, "editor");
        }
        InviteMemberResponse::Pending(_) => panic!("expected Member, got Pending"),
    }
}

#[tokio::test]
async fn invite_unknown_email_returns_pending_with_token() {
    use figma_protocol::rest::{InviteMemberRequest, InviteMemberResponse};

    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let tokens = login_user(&env.router, &owner).await;
    let ws_id = seed_workspace_for(&env.state, owner.id).await;

    let (status, raw) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{ws_id}/invite"),
        &InviteMemberRequest {
            email: "stranger@example.invalid".into(),
            role: "editor".into(),
        },
        Some(&tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let resp: InviteMemberResponse = decode(&raw);
    let pending = match resp {
        InviteMemberResponse::Pending(p) => p,
        InviteMemberResponse::Member(_) => panic!("expected Pending, got Member"),
    };
    assert_eq!(pending.email, "stranger@example.invalid");
    assert_eq!(pending.role, "editor");
    let accept_url = pending.accept_url.as_deref().expect("fragment accept URL");
    assert!(accept_url.contains("/files/#invite=fmwi_"));
    assert!(!accept_url.contains("?invite="));
    let token = pending.accept_token.expect("token returned on create");
    assert!(token.starts_with("fmwi_"));
    assert!(pending.token_prefix.starts_with("fmwi_"));

    // List + cancel both work for the same admin.
    let (status, raw) = send_get(
        &env.router,
        &format!("/v1/workspaces/{ws_id}/invites"),
        Some(&tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let list: figma_protocol::rest::PendingInvitesListResponse = decode(&raw);
    assert_eq!(list.invites.len(), 1);
    // List MUST NOT echo the raw token.
    assert!(list.invites[0].accept_token.is_none());

    // Anonymous preview by token.
    let (status, raw) = send_json(
        &env.router,
        "POST",
        "/v1/invites/inspect",
        &serde_json::json!({ "token": token }),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let preview: figma_protocol::rest::InvitePreviewResponse = decode(&raw);
    assert_eq!(
        preview.recipient_hint.as_deref(),
        Some("***@example.invalid")
    );
    let preview_json: serde_json::Value = serde_json::from_slice(&raw).expect("preview JSON");
    assert_eq!(preview_json["email"], "***@example.invalid");
    assert_ne!(preview_json["email"], "stranger@example.invalid");
    assert_eq!(preview.role, "editor");
    assert_eq!(preview.workspace_id, ws_id);

    // Second invite to the same email returns 409 (dedup).
    let (status, _) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{ws_id}/invite"),
        &InviteMemberRequest {
            email: "stranger@example.invalid".into(),
            role: "viewer".into(),
        },
        Some(&tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
}

#[tokio::test]
async fn invite_accept_is_bound_to_canonical_recipient_email_and_one_shot() {
    use figma_protocol::rest::{InviteMemberRequest, InviteMemberResponse};

    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let tokens_owner = login_user(&env.router, &owner).await;
    let ws_id = seed_workspace_for(&env.state, owner.id).await;

    // Mint a pending invite before an account owns the address. Preserve a
    // mixed-case spelling (plus harmless outer whitespace) so acceptance also
    // proves that invite and account lookup share canonical CITEXT equality.
    let canonical_email = format!("recipient-{}@figma-test.local", uuid::Uuid::new_v4());
    let invited_email = format!("  {}  ", canonical_email.to_ascii_uppercase());
    let (status, raw) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{ws_id}/invite"),
        &InviteMemberRequest {
            email: invited_email,
            role: "editor".into(),
        },
        Some(&tokens_owner.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let resp: InviteMemberResponse = decode(&raw);
    let token = match resp {
        InviteMemberResponse::Pending(p) => p.accept_token.expect("token"),
        InviteMemberResponse::Member(_) => panic!("expected Pending"),
    };

    // Token-bearing legacy paths are intentionally unregistered so reverse
    // proxies and request tracing can never log invite bearer material.
    let non_secret_legacy_shape = "legacy-token-path";
    let (status, _) = send_get(
        &env.router,
        &format!("/v1/invites/{non_secret_legacy_shape}"),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (status, _) = send_json(
        &env.router,
        "POST",
        &format!("/v1/invites/{non_secret_legacy_shape}/accept"),
        &serde_json::json!({}),
        Some(&tokens_owner.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (status, _) = send_json(
        &env.router,
        "POST",
        "/v1/invites/inspect?token=legacy-query-is-rejected",
        &serde_json::json!({}),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);

    // A different authenticated account cannot redeem or consume the token.
    let other_recipient = seed_user(&env.state).await;
    let other_tokens = login_user(&env.router, &other_recipient).await;
    let (status, _) = send_json(
        &env.router,
        "POST",
        "/v1/invites/accept",
        &serde_json::json!({ "token": token }),
        Some(&other_tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let other_membership = sqlx::query_scalar::<_, String>(
        "SELECT role FROM workspace_members WHERE workspace_id = $1 AND user_id = $2",
    )
    .bind(ws_id)
    .bind(other_recipient.id)
    .fetch_optional(&env.state.pg)
    .await
    .expect("check mismatched recipient membership");
    assert!(other_membership.is_none());

    // Create the intended account after the invitation was issued. The stored
    // account email is lower-case while the invite row is upper-case.
    let mut recipient = seed_user(&env.state).await;
    sqlx::query("UPDATE users SET email = $1::citext, email_verified_at = NULL WHERE id = $2")
        .bind(&canonical_email)
        .bind(recipient.id)
        .execute(&env.state.pg)
        .await
        .expect("assign invited email to recipient");
    recipient.email = canonical_email;
    let tokens_recipient = login_user(&env.router, &recipient).await;

    // Matching the CITEXT address is insufficient until the account has
    // independently verified the mailbox. The failed attempt must consume
    // neither membership state nor the one-shot invite.
    let (status, _) = send_json(
        &env.router,
        "POST",
        "/v1/invites/accept",
        &serde_json::json!({ "token": token }),
        Some(&tokens_recipient.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let mutation_count = sqlx::query_scalar::<_, i64>(
        r#"
        SELECT
            (SELECT COUNT(*) FROM workspace_members
             WHERE workspace_id = $1 AND user_id = $2)
          + (SELECT COUNT(*) FROM workspace_invites
             WHERE workspace_id = $1 AND accepted_by = $2)
        "#,
    )
    .bind(ws_id)
    .bind(recipient.id)
    .fetch_one(&env.state.pg)
    .await
    .expect("check failed redemption mutations");
    assert_eq!(mutation_count, 0);

    sqlx::query("UPDATE users SET email_verified_at = now() WHERE id = $1")
        .bind(recipient.id)
        .execute(&env.state.pg)
        .await
        .expect("verify intended recipient");

    // The verified canonical recipient can still accept after both failed
    // attempts.
    let (status, raw) = send_json(
        &env.router,
        "POST",
        "/v1/invites/accept",
        &serde_json::json!({ "token": token }),
        Some(&tokens_recipient.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let res: figma_protocol::rest::InviteAcceptResponse = decode(&raw);
    assert_eq!(res.member.user_id, recipient.id);
    assert_eq!(res.member.workspace_id, ws_id);
    assert_eq!(res.member.role, "editor");

    // Token can't be replayed.
    let (status, _) = send_json(
        &env.router,
        "POST",
        "/v1/invites/accept",
        &serde_json::json!({ "token": token }),
        Some(&tokens_recipient.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn invite_existing_unverified_email_stays_pending() {
    use figma_protocol::rest::{InviteMemberRequest, InviteMemberResponse};

    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let unverified = seed_user(&env.state).await;
    sqlx::query("UPDATE users SET email_verified_at = NULL WHERE id = $1")
        .bind(unverified.id)
        .execute(&env.state.pg)
        .await
        .expect("make target unverified");
    let tokens = login_user(&env.router, &owner).await;
    let ws_id = seed_workspace_for(&env.state, owner.id).await;

    let (status, raw) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{ws_id}/invite"),
        &InviteMemberRequest {
            email: unverified.email.clone(),
            role: "editor".into(),
        },
        Some(&tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    assert!(matches!(
        decode::<InviteMemberResponse>(&raw),
        InviteMemberResponse::Pending(_)
    ));

    let membership = sqlx::query_scalar::<_, String>(
        "SELECT role FROM workspace_members WHERE workspace_id = $1 AND user_id = $2",
    )
    .bind(ws_id)
    .bind(unverified.id)
    .fetch_optional(&env.state.pg)
    .await
    .expect("check unverified membership");
    assert!(membership.is_none());
}

#[tokio::test]
async fn concurrent_targeted_invite_accept_has_one_atomic_winner() {
    use figma_protocol::rest::{InviteMemberRequest, InviteMemberResponse};

    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let owner_tokens = login_user(&env.router, &owner).await;
    let ws_id = seed_workspace_for(&env.state, owner.id).await;
    let recipient_email = format!("race-{}@figma-test.local", uuid::Uuid::new_v4());

    let (status, raw) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{ws_id}/invite"),
        &InviteMemberRequest {
            email: recipient_email.clone(),
            role: "editor".into(),
        },
        Some(&owner_tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let token = match decode::<InviteMemberResponse>(&raw) {
        InviteMemberResponse::Pending(pending) => pending.accept_token.expect("token"),
        InviteMemberResponse::Member(_) => panic!("expected pending invite"),
    };

    let mut recipient = seed_user(&env.state).await;
    sqlx::query("UPDATE users SET email = $1::citext, email_verified_at = now() WHERE id = $2")
        .bind(&recipient_email)
        .bind(recipient.id)
        .execute(&env.state.pg)
        .await
        .expect("assign verified recipient email");
    recipient.email = recipient_email;
    let recipient_tokens = login_user(&env.router, &recipient).await;
    let body_a = serde_json::json!({ "token": token });
    let body_b = body_a.clone();
    let access_a = recipient_tokens.access_token.clone();
    let access_b = recipient_tokens.access_token;

    let (first, second) = tokio::join!(
        send_json(
            &env.router,
            "POST",
            "/v1/invites/accept",
            &body_a,
            Some(&access_a),
        ),
        send_json(
            &env.router,
            "POST",
            "/v1/invites/accept",
            &body_b,
            Some(&access_b),
        ),
    );
    let mut statuses = [first.0.as_u16(), second.0.as_u16()];
    statuses.sort_unstable();
    assert_eq!(
        statuses,
        [StatusCode::OK.as_u16(), StatusCode::NOT_FOUND.as_u16()]
    );

    let membership_count = sqlx::query_scalar::<_, i64>(
        "SELECT COUNT(*) FROM workspace_members WHERE workspace_id = $1 AND user_id = $2",
    )
    .bind(ws_id)
    .bind(recipient.id)
    .fetch_one(&env.state.pg)
    .await
    .expect("count raced membership");
    assert_eq!(membership_count, 1);
}

// ── M14 production hardening — security audit + KPI counters ──

#[tokio::test]
async fn pat_create_emits_audit_counter() {
    // Force-init the global Prometheus recorder so the per-handler
    // `count_event` calls land in a queryable backend. Subsequent
    // tests share the same recorder via OnceCell.
    let _handle = figma_observability::metrics::init();

    let env = make_env().await;
    let user = seed_user(&env.state).await;
    let tokens = login_user(&env.router, &user).await;
    let (status, _) = send_json(
        &env.router,
        "POST",
        "/v1/auth/tokens",
        &CreateTokenRequest {
            name: "audit-counter-probe".into(),
            expires_at: None,
            scopes: None,
        },
        Some(&tokens.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);

    let (status, body) = send_get(&env.router, "/metrics", None).await;
    assert_eq!(status, StatusCode::OK);
    let body_str = String::from_utf8_lossy(&body);
    assert!(
        body_str.contains("figma_pat_created_total"),
        "expected figma_pat_created_total in /metrics, got:\n{body_str}",
    );
    assert!(
        body_str.contains("figma_auth_login_total"),
        "expected figma_auth_login_total in /metrics (login_user fires one), got:\n{body_str}",
    );
}
