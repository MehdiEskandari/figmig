//! Integration tests for cursor-based pagination across the three
//! list endpoints that opted into the `(timestamp, id)` cursor shape:
//!   - `GET /v1/documents?cursor=…`  — composite `(updated_at, id)`,
//!     descending.
//!   - `GET /v1/workspaces/{id}/members?cursor=…` — composite
//!     `(added_at, user_id)`, ascending.
//!   - `GET /v1/notifications?cursor=…` — composite
//!     `(created_at, id)`, descending.
//!
//! Each endpoint shares `cursor::{encode_cursor, decode_cursor}`, so
//! the bad-cursor assertion below also implicitly covers the
//! decoding path the others use.

mod common;

use axum::http::StatusCode;
use figma_protocol::rest::{
    AddMemberRequest, CreateDocumentRequest, CreateWorkspaceRequest, DocumentResponse,
    DocumentsListResponse, ErrorResponse, MembersListResponse, NotificationsListResponse,
    WorkspaceResponse,
};

use crate::common::*;

/// Spin up a fresh workspace owned by the seeded user. Helper mirrors
/// the bulk-doc-ops fixture so future seed/cleanup helpers stay
/// consistent across the test suite.
async fn workspace_for_owner(env: &TestEnv) -> (SeededUser, String, uuid::Uuid) {
    let owner = seed_user(&env.state).await;
    let token = login_user(&env.router, &owner).await.access_token;
    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest {
            name: "Cursor Pagination WS".into(),
        },
        Some(&token),
    )
    .await;
    let ws: WorkspaceResponse = decode(&body);
    (owner, token, ws.id)
}

/// Create `n` documents in the given workspace and return their ids
/// in creation order. The handler stamps `updated_at = now()` per
/// row, so insertion order is also `updated_at` order.
async fn create_n_docs(env: &TestEnv, token: &str, ws_id: uuid::Uuid, n: usize) -> Vec<uuid::Uuid> {
    let mut ids = Vec::with_capacity(n);
    for i in 0..n {
        let (_, body) = send_json(
            &env.router,
            "POST",
            "/v1/documents",
            &CreateDocumentRequest {
                workspace_id: ws_id,
                project_id: None,
                name: format!("cursor-doc-{i}"),
                draft: false,
                kind: None,
            },
            Some(token),
        )
        .await;
        let doc: DocumentResponse = decode(&body);
        ids.push(doc.id);
    }
    ids
}

#[tokio::test]
async fn documents_returns_next_cursor_when_more() {
    let env = make_env().await;
    let (_owner, token, ws_id) = workspace_for_owner(&env).await;
    let _ids = create_n_docs(&env, &token, ws_id, 5).await;

    // Page 1: limit=2. Five docs total → page 1 has 2 + next_cursor.
    let (status, body) = send_get(
        &env.router,
        &format!("/v1/documents?workspace={ws_id}&limit=2"),
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let page1: DocumentsListResponse = decode(&body);
    assert_eq!(page1.documents.len(), 2, "page1 should hold 2 docs");
    let c1 = page1
        .next_cursor
        .as_deref()
        .expect("next_cursor must be present when more pages exist")
        .to_owned();

    // Page 2: follow the cursor.
    let (status, body) = send_get(
        &env.router,
        &format!("/v1/documents?workspace={ws_id}&limit=2&cursor={c1}"),
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let page2: DocumentsListResponse = decode(&body);
    assert_eq!(page2.documents.len(), 2, "page2 should hold 2 docs");
    let c2 = page2
        .next_cursor
        .as_deref()
        .expect("next_cursor must be present after page2 (1 doc remains)")
        .to_owned();

    // Page 3: last doc, no next_cursor.
    let (status, body) = send_get(
        &env.router,
        &format!("/v1/documents?workspace={ws_id}&limit=2&cursor={c2}"),
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let page3: DocumentsListResponse = decode(&body);
    assert_eq!(page3.documents.len(), 1, "page3 should hold the last doc");
    assert!(
        page3.next_cursor.is_none(),
        "next_cursor must be None on the final page; got {:?}",
        page3.next_cursor,
    );
}

#[tokio::test]
async fn documents_cursor_preserves_order() {
    let env = make_env().await;
    let (_owner, token, ws_id) = workspace_for_owner(&env).await;
    let _ids = create_n_docs(&env, &token, ws_id, 5).await;

    // Unpaginated read — 5 docs in `updated_at DESC` order.
    let (status, body) = send_get(
        &env.router,
        &format!("/v1/documents?workspace={ws_id}"),
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let full: DocumentsListResponse = decode(&body);
    assert_eq!(full.documents.len(), 5);
    let full_ids: Vec<_> = full.documents.iter().map(|d| d.id).collect();

    // Paginated read — chain pages with limit=2 and concatenate.
    let mut paginated_ids: Vec<uuid::Uuid> = Vec::new();
    let mut cursor: Option<String> = None;
    for _ in 0..5 {
        // Loop bound is the worst case (limit=1 would also terminate
        // here); the for-loop guarantees no infinite-loop risk if
        // the server somehow misbehaves.
        let uri = match cursor.as_deref() {
            Some(c) => format!("/v1/documents?workspace={ws_id}&limit=2&cursor={c}"),
            None => format!("/v1/documents?workspace={ws_id}&limit=2"),
        };
        let (status, body) = send_get(&env.router, &uri, Some(&token)).await;
        assert_eq!(status, StatusCode::OK);
        let page: DocumentsListResponse = decode(&body);
        paginated_ids.extend(page.documents.iter().map(|d| d.id));
        match page.next_cursor {
            Some(c) => cursor = Some(c),
            None => break,
        }
    }
    assert_eq!(
        paginated_ids, full_ids,
        "paginated walk must match unpaginated order exactly",
    );
}

#[tokio::test]
async fn bad_cursor_returns_400() {
    let env = make_env().await;
    let (_owner, token, ws_id) = workspace_for_owner(&env).await;
    // No need to seed docs — the cursor decode happens before the DB
    // round-trip, so a bad cursor 400s on an empty workspace too.

    let (status, body) = send_get(
        &env.router,
        &format!("/v1/documents?workspace={ws_id}&cursor=garbage"),
        Some(&token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::BAD_REQUEST,
        "garbage cursor must 400; got {status}: {}",
        String::from_utf8_lossy(&body),
    );
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "bad_request");
}

#[tokio::test]
async fn members_list_uses_ascending_cursor() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let owner_token = login_user(&env.router, &owner).await.access_token;
    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest {
            name: "Members Cursor WS".into(),
        },
        Some(&owner_token),
    )
    .await;
    let ws: WorkspaceResponse = decode(&body);

    // Pagination needs four rows, while a newly-created free workspace is
    // intentionally capped at three total members. Lift only this fixture to
    // the starter tier so the test measures cursor ordering, not plan limits.
    sqlx::query("UPDATE workspaces SET plan = 'starter' WHERE id = $1")
        .bind(ws.id)
        .execute(&env.state.pg)
        .await
        .expect("raise pagination fixture member limit");

    // Seed 3 extra members — the workspace already has 1 (the owner),
    // so the total goes to 4. We page with limit=1 and expect to walk
    // through all four in ascending `added_at` order.
    for i in 0..3 {
        let user = seed_user(&env.state).await;
        let (status, _) = send_json(
            &env.router,
            "POST",
            &format!("/v1/workspaces/{}/members", ws.id),
            &AddMemberRequest {
                user_id: user.id,
                role: "viewer".into(),
            },
            Some(&owner_token),
        )
        .await;
        assert_eq!(
            status,
            StatusCode::CREATED,
            "seed member #{} should succeed",
            i + 1
        );
    }

    // Walk with limit=1.
    let mut seen: Vec<uuid::Uuid> = Vec::new();
    let mut added_at_seq: Vec<chrono::DateTime<chrono::Utc>> = Vec::new();
    let mut cursor: Option<String> = None;
    for _ in 0..6 {
        // Hard cap > member count so a server bug can't loop forever.
        let uri = match cursor.as_deref() {
            Some(c) => format!("/v1/workspaces/{}/members?limit=1&cursor={}", ws.id, c),
            None => format!("/v1/workspaces/{}/members?limit=1", ws.id),
        };
        let (status, body) = send_get(&env.router, &uri, Some(&owner_token)).await;
        assert_eq!(status, StatusCode::OK);
        let page: MembersListResponse = decode(&body);
        // Exactly 1 row per page until the tail.
        assert!(
            page.members.len() <= 1,
            "limit=1 should yield ≤ 1 row per page",
        );
        for m in &page.members {
            seen.push(m.user_id);
            added_at_seq.push(m.added_at);
        }
        match page.next_cursor {
            Some(c) => cursor = Some(c),
            None => break,
        }
    }
    assert_eq!(
        seen.len(),
        4,
        "expected to walk all 4 members (owner + 3); got {}",
        seen.len(),
    );
    // Ascending order: each timestamp ≥ the previous.
    for win in added_at_seq.windows(2) {
        assert!(
            win[0] <= win[1],
            "members cursor must traverse ascending added_at; got {:?} then {:?}",
            win[0],
            win[1],
        );
    }
}

#[tokio::test]
async fn notifications_list_paginates() {
    let env = make_env().await;
    let recipient = seed_user(&env.state).await;
    let recipient_token = login_user(&env.router, &recipient).await.access_token;

    // Notifications normally come from `share::upsert_share` and
    // friends. To exercise the cursor without dragging the full
    // share-token + ACL chain in, we INSERT three rows directly via
    // the `notifications` table — same shape the producer would
    // emit. Each row gets a hand-rolled `created_at` so the ORDER BY
    // resolves deterministically.
    let now = chrono::Utc::now();
    for i in 0..3 {
        let id = uuid::Uuid::now_v7();
        let ts = now - chrono::Duration::seconds(60 * (3 - i) as i64);
        // Schema: id + user_id + kind + title required; created_at
        // overridden so the cursor walk has deterministic spacing.
        sqlx::query!(
            r#"
            INSERT INTO notifications (id, user_id, kind, title, created_at)
            VALUES ($1, $2, $3, $4, $5)
            "#,
            id,
            recipient.id,
            "test.cursor",
            format!("cursor seed {i}"),
            ts,
        )
        .execute(&env.state.pg)
        .await
        .expect("seed notification row");
    }

    // Walk with limit=1.
    let mut seen: Vec<uuid::Uuid> = Vec::new();
    let mut created_seq: Vec<chrono::DateTime<chrono::Utc>> = Vec::new();
    let mut cursor: Option<String> = None;
    for _ in 0..5 {
        let uri = match cursor.as_deref() {
            Some(c) => format!("/v1/notifications?limit=1&cursor={c}"),
            None => "/v1/notifications?limit=1".to_owned(),
        };
        let (status, body) = send_get(&env.router, &uri, Some(&recipient_token)).await;
        assert_eq!(status, StatusCode::OK);
        let page: NotificationsListResponse = decode(&body);
        assert!(
            page.notifications.len() <= 1,
            "limit=1 should yield ≤ 1 notification per page",
        );
        for n in &page.notifications {
            seen.push(n.id);
            created_seq.push(n.created_at);
        }
        match page.next_cursor {
            Some(c) => cursor = Some(c),
            None => break,
        }
    }
    assert_eq!(
        seen.len(),
        3,
        "expected to walk all 3 notifications; got {}",
        seen.len(),
    );
    // Descending order: each timestamp ≤ the previous.
    for win in created_seq.windows(2) {
        assert!(
            win[0] >= win[1],
            "notifications cursor must traverse descending created_at; got {:?} then {:?}",
            win[0],
            win[1],
        );
    }
}
