//! Integration tests for `PATCH /v1/workspaces/{id}/plan` — the
//! dev-only escape hatch for flipping a workspace's plan tier
//! without going through Stripe. Gated by the `DEV_ALLOW_PLAN_OVERRIDE`
//! env var so production deployments can't accidentally bypass
//! billing.
//!
//! The handler reads the env var on every call, so each test sets
//! / unsets it locally rather than relying on the test binary's
//! global env. NOTE: `cargo test` runs tests in parallel by default;
//! `std::env::set_var` mutates process-global state, so these tests
//! are serialised on a shared mutex declared below.

mod common;

use std::sync::Mutex;

use axum::http::StatusCode;
use figma_protocol::rest::{
    CreateWorkspaceRequest, ErrorResponse, PlanOverrideRequest, WorkspaceResponse,
};

use crate::common::*;

/// Process-global mutex around the `DEV_ALLOW_PLAN_OVERRIDE` env
/// var. `set_var` / `remove_var` are not thread-safe, and tests in
/// the same binary run concurrently; serialising the env tweaks
/// keeps the read in `override_plan` deterministic per case.
static ENV_LOCK: Mutex<()> = Mutex::new(());

/// RAII guard that restores `DEV_ALLOW_PLAN_OVERRIDE` to whatever
/// it was when the test started. Acquires `ENV_LOCK` for the
/// duration of the test.
struct PlanOverrideEnvGuard {
    _guard: std::sync::MutexGuard<'static, ()>,
    previous: Option<String>,
}

impl PlanOverrideEnvGuard {
    fn enable() -> Self {
        let guard = ENV_LOCK
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let previous = std::env::var("DEV_ALLOW_PLAN_OVERRIDE").ok();
        // SAFETY: tests are serialised on ENV_LOCK; no other thread
        // can be reading/writing this var concurrently while we hold it.
        std::env::set_var("DEV_ALLOW_PLAN_OVERRIDE", "true");
        Self {
            _guard: guard,
            previous,
        }
    }

    fn disable() -> Self {
        let guard = ENV_LOCK
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let previous = std::env::var("DEV_ALLOW_PLAN_OVERRIDE").ok();
        std::env::remove_var("DEV_ALLOW_PLAN_OVERRIDE");
        Self {
            _guard: guard,
            previous,
        }
    }
}

impl Drop for PlanOverrideEnvGuard {
    fn drop(&mut self) {
        match &self.previous {
            Some(v) => std::env::set_var("DEV_ALLOW_PLAN_OVERRIDE", v),
            None => std::env::remove_var("DEV_ALLOW_PLAN_OVERRIDE"),
        }
    }
}

/// Create a workspace owned by a fresh user. Returns the user, an
/// access token, and the workspace id — every plan-override test
/// starts from this fixture.
async fn fixture_owner_with_ws(env: &TestEnv) -> (SeededUser, String, uuid::Uuid) {
    let owner = seed_user(&env.state).await;
    let token = login_user(&env.router, &owner).await.access_token;
    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest {
            name: "Plan Override WS".into(),
        },
        Some(&token),
    )
    .await;
    let ws: WorkspaceResponse = decode(&body);
    (owner, token, ws.id)
}

#[tokio::test]
async fn plan_override_blocked_without_env() {
    let _env_guard = PlanOverrideEnvGuard::disable();
    let env = make_env().await;
    let (_owner, token, ws_id) = fixture_owner_with_ws(&env).await;

    let (status, body) = send_json(
        &env.router,
        "PATCH",
        &format!("/v1/workspaces/{ws_id}/plan"),
        &PlanOverrideRequest {
            plan: "professional".into(),
        },
        Some(&token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::FORBIDDEN,
        "missing env var must hard-gate to 403; body: {}",
        String::from_utf8_lossy(&body),
    );
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "forbidden");
    // The handler builds the body manually here — the explanatory
    // message must mention the env knob so an operator knows what
    // to flip.
    assert!(
        err.message.contains("DEV_ALLOW_PLAN_OVERRIDE"),
        "403 message should mention the env var; got {:?}",
        err.message,
    );
}

#[tokio::test]
async fn plan_override_changes_plan_with_env() {
    let _env_guard = PlanOverrideEnvGuard::enable();
    let env = make_env().await;
    let (_owner, token, ws_id) = fixture_owner_with_ws(&env).await;

    let (status, body) = send_json(
        &env.router,
        "PATCH",
        &format!("/v1/workspaces/{ws_id}/plan"),
        &PlanOverrideRequest {
            plan: "professional".into(),
        },
        Some(&token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::OK,
        "plan override failed: {}",
        String::from_utf8_lossy(&body),
    );
    let ws: WorkspaceResponse = decode(&body);
    assert_eq!(ws.plan, "professional");

    // GET /v1/workspaces/{id} reads through repo::find and must
    // surface the persisted change.
    let (status, body) = send_get(
        &env.router,
        &format!("/v1/workspaces/{ws_id}"),
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let ws: WorkspaceResponse = decode(&body);
    assert_eq!(ws.plan, "professional");
}

#[tokio::test]
async fn plan_override_rejects_invalid_plan() {
    let _env_guard = PlanOverrideEnvGuard::enable();
    let env = make_env().await;
    let (_owner, token, ws_id) = fixture_owner_with_ws(&env).await;

    // The handler keeps a stricter allowlist than `update_workspace`
    // ("free", "starter", "professional", "team", "enterprise");
    // anything outside it is 400 bad_request before the DB write.
    let (status, body) = send_json(
        &env.router,
        "PATCH",
        &format!("/v1/workspaces/{ws_id}/plan"),
        &PlanOverrideRequest {
            plan: "bogus".into(),
        },
        Some(&token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::BAD_REQUEST,
        "invalid plan should 400; body: {}",
        String::from_utf8_lossy(&body),
    );
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "bad_request");
}

#[tokio::test]
async fn plan_override_requires_admin() {
    let _env_guard = PlanOverrideEnvGuard::enable();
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
            name: "Admin Required WS".into(),
        },
        Some(&owner_token),
    )
    .await;
    let ws: WorkspaceResponse = decode(&body);

    // Add viewer as workspace member at viewer role — below the
    // Admin floor `override_plan` enforces via `require_workspace_role`.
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

    let (status, body) = send_json(
        &env.router,
        "PATCH",
        &format!("/v1/workspaces/{}/plan", ws.id),
        &PlanOverrideRequest {
            plan: "professional".into(),
        },
        Some(&viewer_token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::FORBIDDEN,
        "viewer should be forbidden; body: {}",
        String::from_utf8_lossy(&body),
    );
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "forbidden");
}
