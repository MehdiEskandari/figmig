//! Integration tests for the M0+ Stripe billing surface:
//!   - `POST /v1/billing/checkout`
//!   - `POST /v1/billing/customer-portal`
//!
//! Stripe lives behind two env vars (`STRIPE_SECRET_KEY` and
//! `STRIPE_PRICE_*` for the price-id lookup). All tests except the
//! ignored end-to-end case stub these via a process-global lock so
//! `cargo test`'s default parallel execution doesn't race a
//! `set_var` / `remove_var` pair across binaries within this file.
//!
//! Reference harness pattern: `plan_override.rs` — same RAII guard
//! around env vars + same `ENV_LOCK` mutex shape.

mod common;

use std::sync::Mutex;

use axum::http::StatusCode;
use figma_protocol::rest::{
    AddMemberRequest, BillingCheckoutRequest, BillingPortalRequest, CreateWorkspaceRequest,
    ErrorResponse, WorkspaceResponse,
};

use crate::common::*;

/// Process-global mutex around the Stripe env vars. `set_var` /
/// `remove_var` are not thread-safe, and tests inside the same
/// binary run concurrently — every test that mutates `STRIPE_*`
/// must hold this lock. Same pattern as `plan_override.rs`.
static ENV_LOCK: Mutex<()> = Mutex::new(());

/// RAII guard that ensures a clean Stripe env-var setup for the
/// duration of a test, restoring the previous values on drop.
struct StripeEnvGuard {
    _guard: std::sync::MutexGuard<'static, ()>,
    prev_secret: Option<String>,
}

impl StripeEnvGuard {
    /// Plant a fake `STRIPE_SECRET_KEY` so the handler walks past
    /// the 503-not-configured short-circuit. The value is never
    /// sent to the network in these tests — Stripe's API is only
    /// reached for the `#[ignore]` happy-path case.
    fn with_fake_secret() -> Self {
        let guard = ENV_LOCK
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let prev_secret = std::env::var("STRIPE_SECRET_KEY").ok();
        std::env::set_var("STRIPE_SECRET_KEY", "sk_test_fake_for_tests");
        Self {
            _guard: guard,
            prev_secret,
        }
    }

    /// Explicitly clear `STRIPE_SECRET_KEY` so the handler hits its
    /// 503 short-circuit. The previous value is restored on drop.
    fn without_secret() -> Self {
        let guard = ENV_LOCK
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let prev_secret = std::env::var("STRIPE_SECRET_KEY").ok();
        std::env::remove_var("STRIPE_SECRET_KEY");
        Self {
            _guard: guard,
            prev_secret,
        }
    }
}

impl Drop for StripeEnvGuard {
    fn drop(&mut self) {
        match &self.prev_secret {
            Some(v) => std::env::set_var("STRIPE_SECRET_KEY", v),
            None => std::env::remove_var("STRIPE_SECRET_KEY"),
        }
    }
}

/// Spin up a workspace owned by a freshly-seeded user. Every test
/// here starts from the same fixture: owner + workspace, default
/// `free` plan, no Stripe customer row.
async fn fixture_owner_with_ws(env: &TestEnv) -> (SeededUser, String, uuid::Uuid) {
    let owner = seed_user(&env.state).await;
    let token = login_user(&env.router, &owner).await.access_token;
    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest {
            name: "Billing Test WS".into(),
        },
        Some(&token),
    )
    .await;
    let ws: WorkspaceResponse = decode(&body);
    (owner, token, ws.id)
}

#[tokio::test]
async fn checkout_blocked_without_stripe_key() {
    let _env_guard = StripeEnvGuard::without_secret();
    let env = make_env().await;
    let (_owner, token, ws_id) = fixture_owner_with_ws(&env).await;

    // STRIPE_SECRET_KEY unset → the handler short-circuits before
    // the role check even runs, returning 503 with a plain-text body
    // ("Stripe not configured") rather than the structured JSON the
    // other branches emit.
    let (status, _) = send_json(
        &env.router,
        "POST",
        "/v1/billing/checkout",
        &BillingCheckoutRequest {
            workspace_id: ws_id,
            plan: "professional".into(),
            success_url: "https://figma-test.local/billing/success".into(),
            cancel_url: "https://figma-test.local/billing/cancel".into(),
            seats: None,
        },
        Some(&token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::SERVICE_UNAVAILABLE,
        "missing STRIPE_SECRET_KEY must short-circuit to 503",
    );
}

#[tokio::test]
async fn checkout_rejects_non_admin() {
    let _env_guard = StripeEnvGuard::with_fake_secret();
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let viewer = seed_user(&env.state).await;
    let owner_token = login_user(&env.router, &owner).await.access_token;
    let viewer_token = login_user(&env.router, &viewer).await.access_token;

    // Owner creates the workspace; viewer is added at the lowest
    // role so they can read the workspace but fall under the
    // Admin floor `create_checkout_session` enforces.
    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest {
            name: "Non-Admin Checkout WS".into(),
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
    assert_eq!(status, StatusCode::CREATED, "seed viewer member");

    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/billing/checkout",
        &BillingCheckoutRequest {
            workspace_id: ws.id,
            plan: "professional".into(),
            success_url: "https://figma-test.local/billing/success".into(),
            cancel_url: "https://figma-test.local/billing/cancel".into(),
            seats: None,
        },
        Some(&viewer_token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::FORBIDDEN,
        "viewer-role caller must be rejected; body: {}",
        String::from_utf8_lossy(&body),
    );
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "forbidden");
}

#[tokio::test]
async fn checkout_rejects_invalid_plan() {
    let _env_guard = StripeEnvGuard::with_fake_secret();
    let env = make_env().await;
    let (_owner, token, ws_id) = fixture_owner_with_ws(&env).await;

    // Unknown plan tier — the handler runs the role check (passes,
    // caller is owner) and then maps the plan via
    // `price_env_for_plan`. "bogus" hits the catch-all None arm and
    // 400s before any Stripe-side configuration is consulted.
    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/billing/checkout",
        &BillingCheckoutRequest {
            workspace_id: ws_id,
            plan: "bogus".into(),
            success_url: "https://figma-test.local/billing/success".into(),
            cancel_url: "https://figma-test.local/billing/cancel".into(),
            seats: None,
        },
        Some(&token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::BAD_REQUEST,
        "unknown plan must 400; body: {}",
        String::from_utf8_lossy(&body),
    );
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "bad_request");
    // Defensive: the handler message names the rejected plan + lists
    // valid options. Don't pin the exact format, just confirm the
    // word "plan" shows up.
    assert!(
        err.message.to_lowercase().contains("plan"),
        "400 message should mention 'plan'; got {:?}",
        err.message,
    );
}

#[tokio::test]
async fn portal_blocked_without_stripe_customer() {
    let _env_guard = StripeEnvGuard::with_fake_secret();
    let env = make_env().await;
    let (_owner, token, ws_id) = fixture_owner_with_ws(&env).await;

    // Owner of a fresh workspace passes the role check (Admin+) and
    // sends a valid return_url, but no row in `stripe_customers`
    // exists for this workspace → the handler 400s with the literal
    // "No active subscription for this workspace" message.
    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/billing/customer-portal",
        &BillingPortalRequest {
            workspace_id: ws_id,
            return_url: "https://figma-test.local/billing".into(),
        },
        Some(&token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::BAD_REQUEST,
        "no stripe_customers row must 400; body: {}",
        String::from_utf8_lossy(&body),
    );
    let err: ErrorResponse = decode(&body);
    assert_eq!(err.code, "bad_request");
    assert!(
        err.message
            .to_lowercase()
            .contains("no active subscription"),
        "expected 'No active subscription' phrase; got {:?}",
        err.message,
    );
}

/// End-to-end test that actually hits Stripe's sandbox. Requires a
/// real test-mode `STRIPE_SECRET_KEY` + at least one `STRIPE_PRICE_*`
/// env var pre-configured. Disabled by default because:
///   1. Stripe enforces a per-account rate limit on
///      `/v1/checkout/sessions` creates.
///   2. CI containers don't have outbound network to api.stripe.com.
///   3. The test would leak `customer` rows into the Stripe sandbox
///      with no cleanup hook.
#[tokio::test]
#[ignore = "requires a real Stripe test key and outbound network access"]
async fn checkout_creates_session_with_test_key() {
    // Intentionally skip the StripeEnvGuard — this test consumes the
    // operator's pre-configured environment as-is.
    let env = make_env().await;
    let (_owner, token, ws_id) = fixture_owner_with_ws(&env).await;

    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/billing/checkout",
        &BillingCheckoutRequest {
            workspace_id: ws_id,
            plan: "professional".into(),
            success_url: "https://figma-test.local/billing/success".into(),
            cancel_url: "https://figma-test.local/billing/cancel".into(),
            seats: None,
        },
        Some(&token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::OK,
        "stripe checkout failed: {}",
        String::from_utf8_lossy(&body),
    );
    let resp: figma_protocol::rest::BillingCheckoutResponse = decode(&body);
    assert!(resp.checkout_url.starts_with("https://"));
    assert!(resp.session_id.starts_with("cs_"));
}
