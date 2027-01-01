//! Stripe billing integration — hand-rolled HTTP, no `stripe` crate.
//!
//! Two routes are wired by the router:
//!
//! - `POST /v1/billing/checkout` (admin-only) opens a Stripe-hosted
//!   checkout session for a workspace. The handler maps the
//!   requested plan tier to a hardcoded Stripe Price ID (read from
//!   `STRIPE_PRICE_<TIER>` env), lazily creates a Stripe customer
//!   the first time a workspace upgrades, and returns the session
//!   URL the frontend redirects the browser to.
//!
//! - `POST /v1/billing/webhook` (unauthenticated; Stripe-signature
//!   verified instead) processes the subscription lifecycle events
//!   Stripe emits and mirrors them into the local
//!   `stripe_customers` table + `workspaces.plan`.
//!
//! Both endpoints degrade to HTTP 503 with body `"Stripe not
//! configured"` when `STRIPE_SECRET_KEY` (checkout) or
//! `STRIPE_WEBHOOK_SECRET` (webhook) is unset, so a local dev
//! deployment without Stripe credentials never crashes — it just
//! tells the UI billing is offline. The deps are intentionally light:
//! we use the existing `reqwest` + `hmac`/`sha2` workspace crates
//! and POST `application/x-www-form-urlencoded` bodies directly to
//! `https://api.stripe.com/v1/*` to avoid pulling in the ~600 KB
//! official Rust SDK.

use axum::body::Bytes;
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use figma_domain::tenancy::WorkspaceRole;
use figma_protocol::rest::{
    BillingCheckoutRequest, BillingCheckoutResponse, BillingPortalRequest, BillingPortalResponse,
};
use hmac::{Hmac, Mac};
use sha2::Sha256;
use uuid::Uuid;

use crate::app_settings::load_billing_runtime_config;
use crate::audit;
use crate::error::ApiError;
use crate::middleware::AuthClaims;
use crate::permissions::require_workspace_role;
use crate::state::AppState;

type HmacSha256 = Hmac<Sha256>;

/// Map a plan tier to its Stripe Price id env var. Unknown tiers
/// return `None` so the caller can emit a 400.
fn price_env_for_plan(plan: &str) -> Option<&'static str> {
    match plan {
        "professional" => Some("STRIPE_PRICE_PROFESSIONAL"),
        "team" => Some("STRIPE_PRICE_TEAM"),
        "enterprise" => Some("STRIPE_PRICE_ENTERPRISE"),
        _ => None,
    }
}

/// `POST /v1/billing/checkout` — open a Stripe checkout session.
///
/// The frontend admin Billing page POSTs the workspace id + the
/// target plan + the success/cancel redirect URLs; the handler
/// returns the Stripe-hosted checkout URL the browser should
/// redirect to. The actual `workspaces.plan` flip happens in the
/// webhook once Stripe confirms the subscription is active — we do
/// NOT trust the client's post-redirect navigation.
///
/// Admin role on the workspace is required. When `STRIPE_SECRET_KEY`
/// is unset the handler short-circuits to 503 so a local dev
/// deployment without Stripe credentials surfaces a clean
/// `Stripe not configured` error in the admin UI rather than
/// trying (and failing) to reach `api.stripe.com`.
pub async fn create_checkout_session(
    State(state): State<AppState>,
    claims: AuthClaims,
    Json(req): Json<BillingCheckoutRequest>,
) -> Result<Response, ApiError> {
    let billing = load_billing_runtime_config(&state.pg).await?;
    if !billing.enabled || billing.secret_key.trim().is_empty() {
        return Ok(stripe_not_configured());
    }
    let secret_key = billing.secret_key.clone();

    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, req.workspace_id, WorkspaceRole::Admin).await?;

    let plan = req.plan.trim().to_lowercase();
    price_env_for_plan(&plan).ok_or_else(|| {
        ApiError::BadRequest(format!(
            "unknown plan: {} (expected one of professional, team, enterprise)",
            req.plan,
        ))
    })?;
    let price_id = billing
        .price_for_plan(&plan)
        .ok_or_else(|| {
            ApiError::ServiceUnavailable(format!("stripe price not configured for {plan}"))
        })?
        .to_owned();

    if req.success_url.trim().is_empty() || req.cancel_url.trim().is_empty() {
        return Err(ApiError::BadRequest(
            "success_url and cancel_url are required".into(),
        ));
    }

    let http = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|e| ApiError::Internal(anyhow::anyhow!("build stripe http client: {e}")))?;

    // Look up or lazily create the Stripe customer for this workspace.
    let customer_id = match find_customer(&state.pg, req.workspace_id).await? {
        Some(c) => c,
        None => {
            let new_id = create_stripe_customer(&http, &secret_key, req.workspace_id, &plan)
                .await
                .map_err(ApiError::Internal)?;
            insert_customer(&state.pg, req.workspace_id, &new_id, &plan).await?;
            new_id
        }
    };

    // Seat count → Stripe quantity. Normalize to 1 when absent /
    // 0 / negative so an old client that didn't send the field
    // keeps minting single-seat checkouts. Capped to 1000 so a
    // typo/abuse can't ask Stripe to bill for a million seats.
    let seats = req.seats.unwrap_or(1).clamp(1, 1000);
    let form: Vec<(&str, String)> = vec![
        ("mode", "subscription".into()),
        ("customer", customer_id.clone()),
        ("line_items[0][price]", price_id),
        ("line_items[0][quantity]", seats.to_string()),
        ("success_url", req.success_url),
        ("cancel_url", req.cancel_url),
        ("metadata[workspace_id]", req.workspace_id.to_string()),
        ("metadata[plan]", plan.clone()),
        ("metadata[seats]", seats.to_string()),
    ];

    let response = http
        .post("https://api.stripe.com/v1/checkout/sessions")
        .basic_auth(&secret_key, Some(""))
        .form(&form)
        .send()
        .await
        .map_err(|e| ApiError::Internal(anyhow::anyhow!("POST stripe checkout/sessions: {e}")))?;

    let status = response.status();
    let body = response.text().await.unwrap_or_default();
    if !status.is_success() {
        let snippet: String = body.chars().take(512).collect();
        return Err(ApiError::Internal(anyhow::anyhow!(
            "stripe checkout/sessions returned {status}: {snippet}"
        )));
    }

    let session: serde_json::Value = serde_json::from_str(&body).map_err(|e| {
        ApiError::Internal(anyhow::anyhow!(
            "parse stripe checkout/sessions response: {e}"
        ))
    })?;

    let checkout_url = session
        .get("url")
        .and_then(|v| v.as_str())
        .ok_or_else(|| ApiError::Internal(anyhow::anyhow!("stripe response missing `url`")))?
        .to_string();
    let session_id = session
        .get("id")
        .and_then(|v| v.as_str())
        .ok_or_else(|| ApiError::Internal(anyhow::anyhow!("stripe response missing `id`")))?
        .to_string();

    if let Err(e) = audit::record(
        &state.pg,
        state.nats.as_ref(),
        req.workspace_id,
        Some(user_id),
        "billing.checkout_created",
        "workspace",
        Some(req.workspace_id),
        Some(&format!("plan={plan} session={session_id}")),
    )
    .await
    {
        tracing::warn!(error = ?e, "audit log write failed");
    }

    Ok(Json(BillingCheckoutResponse {
        checkout_url,
        session_id,
    })
    .into_response())
}

/// `POST /v1/billing/customer-portal` — open a Stripe-hosted
/// Customer Portal session for a workspace.
///
/// The admin Billing page POSTs the workspace id + the return URL
/// Stripe should redirect to when the user exits the portal; the
/// handler returns the Stripe-hosted portal URL the browser should
/// redirect to. The portal lets users self-serve subscription
/// management (update card, download invoices, cancel) without
/// re-implementing those flows in our own UI.
///
/// Admin role on the workspace is required. When `STRIPE_SECRET_KEY`
/// is unset the handler short-circuits to 503 so a local dev
/// deployment without Stripe credentials surfaces a clean
/// `Stripe not configured` error in the admin UI. If no
/// `stripe_customers` row exists for the workspace (i.e. they've
/// never completed a checkout), we return 400 rather than silently
/// creating an empty portal session.
pub async fn create_portal_session(
    State(state): State<AppState>,
    claims: AuthClaims,
    Json(req): Json<BillingPortalRequest>,
) -> Result<Response, ApiError> {
    let billing = load_billing_runtime_config(&state.pg).await?;
    if !billing.enabled || billing.secret_key.trim().is_empty() {
        return Ok(stripe_not_configured());
    }
    let secret_key = billing.secret_key;

    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, req.workspace_id, WorkspaceRole::Admin).await?;

    if req.return_url.trim().is_empty() {
        return Err(ApiError::BadRequest("return_url is required".into()));
    }

    let customer_id = find_customer(&state.pg, req.workspace_id)
        .await?
        .ok_or_else(|| ApiError::BadRequest("No active subscription for this workspace".into()))?;

    let http = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|e| ApiError::Internal(anyhow::anyhow!("build stripe http client: {e}")))?;

    let form: Vec<(&str, String)> = vec![("customer", customer_id), ("return_url", req.return_url)];

    let response = http
        .post("https://api.stripe.com/v1/billing_portal/sessions")
        .basic_auth(&secret_key, Some(""))
        .form(&form)
        .send()
        .await
        .map_err(|e| {
            ApiError::Internal(anyhow::anyhow!("POST stripe billing_portal/sessions: {e}"))
        })?;

    let status = response.status();
    let body = response.text().await.unwrap_or_default();
    if !status.is_success() {
        let snippet: String = body.chars().take(512).collect();
        return Err(ApiError::Internal(anyhow::anyhow!(
            "stripe billing_portal/sessions returned {status}: {snippet}"
        )));
    }

    let session: serde_json::Value = serde_json::from_str(&body).map_err(|e| {
        ApiError::Internal(anyhow::anyhow!(
            "parse stripe billing_portal/sessions response: {e}"
        ))
    })?;

    let portal_url = session
        .get("url")
        .and_then(|v| v.as_str())
        .ok_or_else(|| ApiError::Internal(anyhow::anyhow!("stripe response missing `url`")))?
        .to_string();

    metrics::counter!("figma_billing_portal_session_total").increment(1);

    if let Err(e) = audit::record(
        &state.pg,
        state.nats.as_ref(),
        req.workspace_id,
        Some(user_id),
        "billing.portal_session_created",
        "workspace",
        Some(req.workspace_id),
        None,
    )
    .await
    {
        tracing::warn!(error = ?e, "audit log write failed");
    }

    Ok(Json(BillingPortalResponse { portal_url }).into_response())
}

/// `POST /v1/billing/webhook` — process a Stripe webhook event.
///
/// Unlike every other route, this handler is NOT behind the
/// `AuthClaims` extractor — Stripe doesn't speak the same auth
/// dialect, so we verify the request via the `Stripe-Signature`
/// header (HMAC-SHA256 of `<timestamp>.<raw body>` keyed by
/// `STRIPE_WEBHOOK_SECRET`). When that env var is unset the
/// handler returns 503 so a deployment without webhook credentials
/// rejects events loudly rather than silently accepting them.
///
/// The handler always returns 200 for verified events — even
/// unknown event types — because Stripe retries on any non-2xx
/// response and we don't want to back up the delivery queue just
/// because we added a webhook before we wrote the matching handler.
pub async fn webhook(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Response, ApiError> {
    let billing = load_billing_runtime_config(&state.pg).await?;
    if !billing.enabled || billing.webhook_secret.trim().is_empty() {
        return Ok(stripe_not_configured());
    }
    let secret = billing.webhook_secret;

    let signature_header = headers
        .get("Stripe-Signature")
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| ApiError::BadRequest("missing Stripe-Signature header".into()))?;

    verify_stripe_signature(signature_header, &body, secret.as_bytes())
        .map_err(|e| ApiError::BadRequest(format!("invalid stripe signature: {e}")))?;

    let event: serde_json::Value = serde_json::from_slice(&body)
        .map_err(|e| ApiError::BadRequest(format!("invalid webhook body: {e}")))?;

    let event_type = event
        .get("type")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let data_object = event
        .get("data")
        .and_then(|v| v.get("object"))
        .cloned()
        .unwrap_or(serde_json::Value::Null);

    match event_type.as_str() {
        "checkout.session.completed" => {
            handle_checkout_completed(&state, &data_object).await?;
        }
        "customer.subscription.updated" => {
            handle_subscription_updated(&state, &data_object).await?;
        }
        "customer.subscription.deleted" => {
            handle_subscription_deleted(&state, &data_object).await?;
        }
        other => {
            tracing::debug!(event_type = %other, "stripe webhook: ignoring unhandled event");
        }
    }

    Ok((StatusCode::OK, "ok").into_response())
}

// ── helpers ────────────────────────────────────────────────────────

fn stripe_not_configured() -> Response {
    (StatusCode::SERVICE_UNAVAILABLE, "Stripe not configured").into_response()
}

/// Look up the existing Stripe customer id for a workspace, if any.
async fn find_customer(
    pool: &figma_storage::PgPool,
    workspace_id: Uuid,
) -> Result<Option<String>, ApiError> {
    let row = sqlx::query!(
        r#"
        SELECT stripe_customer_id
        FROM stripe_customers
        WHERE workspace_id = $1
        "#,
        workspace_id,
    )
    .fetch_optional(pool)
    .await?;
    Ok(row.map(|r| r.stripe_customer_id))
}

/// Create a new Stripe customer via the hand-rolled HTTP client.
/// Returns the `cus_*` id.
async fn create_stripe_customer(
    http: &reqwest::Client,
    secret_key: &str,
    workspace_id: Uuid,
    plan: &str,
) -> Result<String, anyhow::Error> {
    let form: Vec<(&str, String)> = vec![
        ("metadata[workspace_id]", workspace_id.to_string()),
        ("metadata[plan]", plan.to_string()),
        (
            "description",
            format!("figma-viewer workspace {workspace_id}"),
        ),
    ];

    let response = http
        .post("https://api.stripe.com/v1/customers")
        .basic_auth(secret_key, Some(""))
        .form(&form)
        .send()
        .await
        .map_err(|e| anyhow::anyhow!("POST stripe customers: {e}"))?;

    let status = response.status();
    let body = response.text().await.unwrap_or_default();
    if !status.is_success() {
        let snippet: String = body.chars().take(512).collect();
        return Err(anyhow::anyhow!(
            "stripe customers returned {status}: {snippet}"
        ));
    }
    let parsed: serde_json::Value = serde_json::from_str(&body)
        .map_err(|e| anyhow::anyhow!("parse stripe customer response: {e}"))?;
    let id = parsed
        .get("id")
        .and_then(|v| v.as_str())
        .ok_or_else(|| anyhow::anyhow!("stripe customer response missing `id`"))?
        .to_string();
    Ok(id)
}

async fn insert_customer(
    pool: &figma_storage::PgPool,
    workspace_id: Uuid,
    stripe_customer_id: &str,
    plan: &str,
) -> Result<(), ApiError> {
    sqlx::query!(
        r#"
        INSERT INTO stripe_customers
            (workspace_id, stripe_customer_id, current_plan)
        VALUES
            ($1, $2, $3)
        ON CONFLICT (workspace_id) DO UPDATE
        SET stripe_customer_id = EXCLUDED.stripe_customer_id,
            updated_at = now()
        "#,
        workspace_id,
        stripe_customer_id,
        plan,
    )
    .execute(pool)
    .await?;
    Ok(())
}

/// Verify a Stripe-Signature header against the raw body using
/// HMAC-SHA256 keyed by the webhook secret. Stripe's header has the
/// shape `t=<unix>,v1=<hex>,v0=<hex>` (multiple `v1` entries when
/// the secret is rotating); we accept any signature scheme that
/// matches.
fn verify_stripe_signature(header: &str, body: &[u8], secret: &[u8]) -> Result<(), &'static str> {
    let mut timestamp: Option<&str> = None;
    let mut sigs: Vec<&str> = Vec::new();
    for part in header.split(',') {
        let mut kv = part.splitn(2, '=');
        let (k, v) = match (kv.next(), kv.next()) {
            (Some(k), Some(v)) => (k.trim(), v.trim()),
            _ => continue,
        };
        match k {
            "t" => timestamp = Some(v),
            "v1" => sigs.push(v),
            _ => {}
        }
    }
    let ts = timestamp.ok_or("missing `t`")?;
    if sigs.is_empty() {
        return Err("missing `v1`");
    }

    let mut mac = HmacSha256::new_from_slice(secret).map_err(|_| "invalid hmac key length")?;
    mac.update(ts.as_bytes());
    mac.update(b".");
    mac.update(body);
    let expected = mac.finalize().into_bytes();

    for sig in sigs {
        let Ok(decoded) = hex_decode(sig) else {
            continue;
        };
        if decoded.len() == expected.len() && constant_time_eq(&decoded, expected.as_slice()) {
            return Ok(());
        }
    }
    Err("no matching v1 signature")
}

fn hex_decode(s: &str) -> Result<Vec<u8>, ()> {
    if s.len() % 2 != 0 {
        return Err(());
    }
    let mut out = Vec::with_capacity(s.len() / 2);
    let bytes = s.as_bytes();
    for chunk in bytes.chunks(2) {
        let hi = hex_nibble(chunk[0])?;
        let lo = hex_nibble(chunk[1])?;
        out.push((hi << 4) | lo);
    }
    Ok(out)
}

fn hex_nibble(b: u8) -> Result<u8, ()> {
    match b {
        b'0'..=b'9' => Ok(b - b'0'),
        b'a'..=b'f' => Ok(10 + b - b'a'),
        b'A'..=b'F' => Ok(10 + b - b'A'),
        _ => Err(()),
    }
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff: u8 = 0;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

/// Look up the workspace id behind a Stripe customer id.
async fn workspace_for_customer(
    pool: &figma_storage::PgPool,
    stripe_customer_id: &str,
) -> Result<Option<Uuid>, ApiError> {
    let row = sqlx::query!(
        r#"
        SELECT workspace_id
        FROM stripe_customers
        WHERE stripe_customer_id = $1
        "#,
        stripe_customer_id,
    )
    .fetch_optional(pool)
    .await?;
    Ok(row.map(|r| r.workspace_id))
}

/// Map a Stripe price/product id back to the local plan tier by
/// inspecting the `STRIPE_PRICE_*` env vars. Returns `None` when the
/// price id doesn't match any configured tier so the webhook can
/// silently ignore foreign prices instead of erroring out.
fn extract_string(value: &serde_json::Value, key: &str) -> Option<String> {
    value
        .get(key)
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
}

async fn apply_plan_to_workspace(
    pool: &figma_storage::PgPool,
    workspace_id: Uuid,
    plan: &str,
) -> Result<(), ApiError> {
    sqlx::query!(
        r#"
        UPDATE workspaces
        SET plan = $2, updated_at = now()
        WHERE id = $1 AND deleted_at IS NULL
        "#,
        workspace_id,
        plan,
    )
    .execute(pool)
    .await?;
    Ok(())
}

async fn update_stripe_row(
    pool: &figma_storage::PgPool,
    stripe_customer_id: &str,
    subscription_id: Option<&str>,
    plan: Option<&str>,
    period_end: Option<chrono::DateTime<chrono::Utc>>,
) -> Result<(), ApiError> {
    sqlx::query!(
        r#"
        UPDATE stripe_customers
        SET
            stripe_subscription_id = COALESCE($2, stripe_subscription_id),
            current_plan = COALESCE($3, current_plan),
            current_period_end = COALESCE($4, current_period_end),
            updated_at = now()
        WHERE stripe_customer_id = $1
        "#,
        stripe_customer_id,
        subscription_id,
        plan,
        period_end,
    )
    .execute(pool)
    .await?;
    Ok(())
}

async fn handle_checkout_completed(
    state: &AppState,
    session: &serde_json::Value,
) -> Result<(), ApiError> {
    let Some(customer) = extract_string(session, "customer") else {
        return Ok(());
    };
    let subscription = extract_string(session, "subscription");
    // Prefer `metadata.plan` set by us at checkout-create time; fall
    // back to "" so we leave the existing plan alone until the
    // matching subscription.updated event lands.
    let plan = session
        .get("metadata")
        .and_then(|m| m.get("plan"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    update_stripe_row(
        &state.pg,
        &customer,
        subscription.as_deref(),
        plan.as_deref(),
        None,
    )
    .await?;

    if let Some(plan) = plan {
        if let Some(workspace_id) = workspace_for_customer(&state.pg, &customer).await? {
            apply_plan_to_workspace(&state.pg, workspace_id, &plan).await?;
            if let Err(e) = audit::record(
                &state.pg,
                state.nats.as_ref(),
                workspace_id,
                None,
                "billing.subscription_activated",
                "workspace",
                Some(workspace_id),
                Some(&format!("plan={plan}")),
            )
            .await
            {
                tracing::warn!(error = ?e, "audit log write failed");
            }
        }
    }
    Ok(())
}

async fn handle_subscription_updated(
    state: &AppState,
    subscription: &serde_json::Value,
) -> Result<(), ApiError> {
    // Customer can be either a string id or a nested object; handle both.
    let customer = match subscription.get("customer") {
        Some(serde_json::Value::String(s)) => s.clone(),
        Some(serde_json::Value::Object(o)) => o
            .get("id")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string())
            .unwrap_or_default(),
        _ => return Ok(()),
    };
    if customer.is_empty() {
        return Ok(());
    }
    let subscription_id = extract_string(subscription, "id");
    let period_end = subscription
        .get("current_period_end")
        .and_then(|v| v.as_i64())
        .and_then(|secs| chrono::DateTime::<chrono::Utc>::from_timestamp(secs, 0));

    // Try to read price id from items[0].price.id
    let price_id = subscription
        .pointer("/items/data/0/price/id")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let billing = load_billing_runtime_config(&state.pg).await?;
    let plan = price_id
        .as_deref()
        .and_then(|price_id| billing.plan_for_price(price_id));

    update_stripe_row(
        &state.pg,
        &customer,
        subscription_id.as_deref(),
        plan,
        period_end,
    )
    .await?;

    if let (Some(plan), Some(workspace_id)) =
        (plan, workspace_for_customer(&state.pg, &customer).await?)
    {
        apply_plan_to_workspace(&state.pg, workspace_id, plan).await?;
    }
    Ok(())
}

async fn handle_subscription_deleted(
    state: &AppState,
    subscription: &serde_json::Value,
) -> Result<(), ApiError> {
    let customer = match subscription.get("customer") {
        Some(serde_json::Value::String(s)) => s.clone(),
        Some(serde_json::Value::Object(o)) => o
            .get("id")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string())
            .unwrap_or_default(),
        _ => return Ok(()),
    };
    if customer.is_empty() {
        return Ok(());
    }

    update_stripe_row(&state.pg, &customer, None, Some("free"), None).await?;
    if let Some(workspace_id) = workspace_for_customer(&state.pg, &customer).await? {
        apply_plan_to_workspace(&state.pg, workspace_id, "free").await?;
        if let Err(e) = audit::record(
            &state.pg,
            state.nats.as_ref(),
            workspace_id,
            None,
            "billing.subscription_cancelled",
            "workspace",
            Some(workspace_id),
            Some("plan=free"),
        )
        .await
        {
            tracing::warn!(error = ?e, "audit log write failed");
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn verify_stripe_signature_accepts_known_good() {
        // Reference vector computed manually with sha256:
        //   secret = b"whsec_test"
        //   ts     = "1700000000"
        //   body   = b"{\"hello\":\"world\"}"
        //   v1     = hex(HMAC_SHA256(secret, ts + "." + body))
        let secret = b"whsec_test";
        let ts = "1700000000";
        let body = b"{\"hello\":\"world\"}";
        let mut mac = HmacSha256::new_from_slice(secret).unwrap();
        mac.update(ts.as_bytes());
        mac.update(b".");
        mac.update(body);
        let sig = mac.finalize().into_bytes();
        let hex = sig.iter().map(|b| format!("{b:02x}")).collect::<String>();
        let header = format!("t={ts},v1={hex}");

        verify_stripe_signature(&header, body, secret).unwrap();
    }

    #[test]
    fn verify_stripe_signature_rejects_tampered_body() {
        let secret = b"whsec_test";
        let ts = "1700000000";
        let body = b"{\"hello\":\"world\"}";
        let mut mac = HmacSha256::new_from_slice(secret).unwrap();
        mac.update(ts.as_bytes());
        mac.update(b".");
        mac.update(body);
        let sig = mac.finalize().into_bytes();
        let hex = sig.iter().map(|b| format!("{b:02x}")).collect::<String>();
        let header = format!("t={ts},v1={hex}");

        // Same signature, different body — must be rejected.
        assert!(verify_stripe_signature(&header, b"{\"hello\":\"mars\"}", secret).is_err());
    }

    #[test]
    fn price_env_for_plan_maps_known_tiers() {
        assert_eq!(
            price_env_for_plan("professional"),
            Some("STRIPE_PRICE_PROFESSIONAL")
        );
        assert_eq!(price_env_for_plan("team"), Some("STRIPE_PRICE_TEAM"));
        assert_eq!(
            price_env_for_plan("enterprise"),
            Some("STRIPE_PRICE_ENTERPRISE")
        );
        assert_eq!(price_env_for_plan("free"), None);
        assert_eq!(price_env_for_plan(""), None);
    }
}
