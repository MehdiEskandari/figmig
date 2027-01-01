//! Outbound webhook registry (M0+).
//!
//! Admin-only CRUD surface over `workspace_webhooks`. Each row carries
//! a target URL + HMAC signing secret + a list of audit-event kinds
//! (or the `"*"` wildcard) the row subscribes to. External receivers
//! POST-back will arrive as JSON bodies signed with
//! `X-Figma-Signature: sha256=<hex>` so the receiver can verify
//! authenticity without a shared TLS cert.
//!
//! The `secret` is generated server-side at create-time (32 random
//! bytes → 64 hex chars) and returned exactly ONCE in the create
//! response — list + patch responses redact it. This mirrors the
//! personal-access-token UX so admins are conditioned to stash the
//! secret right away. To rotate, delete the row and re-create it; the
//! external receiver can stage a switchover by adding the new id
//! before deleting the old.
//!
//! The firing side is active in `figma-realtime::webhook_firer`.
//! `crate::audit::record` publishes successful audit inserts to
//! `events.audit.{workspace_id}`; the realtime task filters enabled
//! subscriptions, signs each raw JSON body with HMAC-SHA256, posts with a
//! five-second timeout, records status/failure counts, and auto-disables a
//! receiver after repeated failures. Delivery never blocks the originating
//! admin request.

use std::fmt::Write as _;

use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::Json;
use chrono::{DateTime, Utc};
use figma_domain::tenancy::WorkspaceRole;
use figma_protocol::rest::{
    WebhookCreateRequest, WebhookCreateResponse, WebhookEntry, WebhookUpdateRequest,
    WebhooksListResponse,
};
use hmac::{Hmac, Mac};
use rand::rngs::OsRng;
use rand::RngCore;
use sha2::Sha256;
use uuid::Uuid;

use crate::error::ApiError;
use crate::middleware::AuthClaims;
use crate::permissions::require_workspace_role;
use crate::state::AppState;

type HmacSha256 = Hmac<Sha256>;

/// 32 random bytes → 64 hex chars. Matches HMAC-SHA256's key-size
/// recommendation and survives a transport-layer copy/paste without
/// case sensitivity surprises.
const SECRET_BYTES: usize = 32;

/// `GET /v1/workspaces/{id}/webhooks` — list registered webhooks for
/// a workspace. Admin-only. Secret is redacted (never serialized).
pub async fn list_webhooks(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(workspace_id): Path<Uuid>,
) -> Result<Json<WebhooksListResponse>, ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Admin).await?;

    let rows = sqlx::query!(
        r#"
        SELECT id, url, events, enabled,
               last_fired_at, last_status, fail_count, created_at
        FROM workspace_webhooks
        WHERE workspace_id = $1
        ORDER BY created_at DESC
        "#,
        workspace_id,
    )
    .fetch_all(&state.pg)
    .await?;

    let webhooks = rows
        .into_iter()
        .map(|r| WebhookEntry {
            id: r.id,
            url: r.url,
            events: r.events,
            enabled: r.enabled,
            last_fired_at: r.last_fired_at,
            last_status: r.last_status,
            fail_count: r.fail_count,
            created_at: r.created_at,
        })
        .collect::<Vec<_>>();

    Ok(Json(WebhooksListResponse { webhooks }))
}

/// `POST /v1/workspaces/{id}/webhooks` — register a new webhook.
/// Admin-only. Server generates the HMAC signing secret (32 random
/// bytes hex-encoded) and returns it exactly once in the response —
/// subsequent list/patch responses redact it. `events` defaults to
/// `["*"]` (wildcard) when absent; an explicitly-empty list is
/// rejected because a webhook with no subscriptions is almost
/// certainly a misconfiguration.
pub async fn create_webhook(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(workspace_id): Path<Uuid>,
    Json(req): Json<WebhookCreateRequest>,
) -> Result<(StatusCode, Json<WebhookCreateResponse>), ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Admin).await?;

    let url = req.url.trim();
    if url.is_empty() {
        return Err(ApiError::BadRequest("url is required".into()));
    }
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return Err(ApiError::BadRequest("url must be an http(s) URL".into()));
    }

    // `events` defaults to wildcard when omitted; we collapse
    // whitespace-only entries out so a sloppy paste like
    // `["member.added", " "]` doesn't subscribe to an empty kind.
    let events: Vec<String> = match req.events {
        None => vec!["*".to_string()],
        Some(list) => {
            let cleaned: Vec<String> = list
                .into_iter()
                .map(|e| e.trim().to_string())
                .filter(|e| !e.is_empty())
                .collect();
            if cleaned.is_empty() {
                return Err(ApiError::BadRequest(
                    "events must contain at least one entry (use [\"*\"] for all events)".into(),
                ));
            }
            cleaned
        }
    };

    let secret = mint_secret();
    let id = Uuid::new_v4();
    let row = sqlx::query!(
        r#"
        INSERT INTO workspace_webhooks
            (id, workspace_id, url, secret, events, created_by)
        VALUES ($1, $2, $3, $4, $5, $6)
        RETURNING id, url, events, enabled,
                  last_fired_at AS "last_fired_at: DateTime<Utc>",
                  last_status, fail_count,
                  created_at AS "created_at: DateTime<Utc>"
        "#,
        id,
        workspace_id,
        url,
        secret,
        &events,
        user_id,
    )
    .fetch_one(&state.pg)
    .await?;

    if let Err(e) = crate::audit::record(
        &state.pg,
        state.nats.as_ref(),
        workspace_id,
        Some(user_id),
        "webhook.created",
        "webhook",
        Some(row.id),
        Some(&format!("url={} events={}", row.url, row.events.join(","))),
    )
    .await
    {
        tracing::warn!(error = ?e, "audit log write failed");
    }

    let webhook = WebhookEntry {
        id: row.id,
        url: row.url,
        events: row.events,
        enabled: row.enabled,
        last_fired_at: row.last_fired_at,
        last_status: row.last_status,
        fail_count: row.fail_count,
        created_at: row.created_at,
    };
    Ok((
        StatusCode::CREATED,
        Json(WebhookCreateResponse { webhook, secret }),
    ))
}

/// `PATCH /v1/workspaces/{id}/webhooks/{webhook_id}` — update url,
/// events, or enabled flag. Admin-only. Returns the updated row so
/// the admin UI doesn't need a re-fetch.  Secret is NOT patchable —
/// rotate by delete + re-create.
pub async fn update_webhook(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path((workspace_id, webhook_id)): Path<(Uuid, Uuid)>,
    Json(req): Json<WebhookUpdateRequest>,
) -> Result<Json<WebhookEntry>, ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Admin).await?;

    if req.url.is_none() && req.events.is_none() && req.enabled.is_none() {
        return Err(ApiError::BadRequest("no patchable fields supplied".into()));
    }

    // Validate url shape (when supplied) before touching the DB so we
    // don't half-update.
    let url_opt = match req.url {
        None => None,
        Some(u) => {
            let trimmed = u.trim().to_string();
            if trimmed.is_empty() {
                return Err(ApiError::BadRequest("url must not be empty".into()));
            }
            if !(trimmed.starts_with("http://") || trimmed.starts_with("https://")) {
                return Err(ApiError::BadRequest("url must be an http(s) URL".into()));
            }
            Some(trimmed)
        }
    };
    let events_opt = match req.events {
        None => None,
        Some(list) => {
            let cleaned: Vec<String> = list
                .into_iter()
                .map(|e| e.trim().to_string())
                .filter(|e| !e.is_empty())
                .collect();
            if cleaned.is_empty() {
                return Err(ApiError::BadRequest(
                    "events must contain at least one entry".into(),
                ));
            }
            Some(cleaned)
        }
    };

    // COALESCE lets us send a single SQL statement regardless of
    // which subset of fields the client supplied — `NULL` in any of
    // the `$1..$3` slots keeps the existing column value.
    let row = sqlx::query!(
        r#"
        UPDATE workspace_webhooks
        SET url     = COALESCE($1, url),
            events  = COALESCE($2, events),
            enabled = COALESCE($3, enabled)
        WHERE id = $4 AND workspace_id = $5
        RETURNING id, url, events, enabled,
                  last_fired_at AS "last_fired_at: DateTime<Utc>",
                  last_status, fail_count,
                  created_at AS "created_at: DateTime<Utc>"
        "#,
        url_opt.as_deref(),
        events_opt.as_deref(),
        req.enabled,
        webhook_id,
        workspace_id,
    )
    .fetch_optional(&state.pg)
    .await?;
    let row = row.ok_or(ApiError::NotFound)?;

    if let Err(e) = crate::audit::record(
        &state.pg,
        state.nats.as_ref(),
        workspace_id,
        Some(user_id),
        "webhook.updated",
        "webhook",
        Some(row.id),
        Some(&format!("url={} enabled={}", row.url, row.enabled)),
    )
    .await
    {
        tracing::warn!(error = ?e, "audit log write failed");
    }

    Ok(Json(WebhookEntry {
        id: row.id,
        url: row.url,
        events: row.events,
        enabled: row.enabled,
        last_fired_at: row.last_fired_at,
        last_status: row.last_status,
        fail_count: row.fail_count,
        created_at: row.created_at,
    }))
}

/// `DELETE /v1/workspaces/{id}/webhooks/{webhook_id}` — drop a
/// webhook. Admin-only. 204 on success; 404 when the row is already
/// gone so the call is naturally idempotent.
pub async fn delete_webhook(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path((workspace_id, webhook_id)): Path<(Uuid, Uuid)>,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Admin).await?;

    // Pull `url` out before the delete so the audit row carries a
    // human-readable label without a second query.
    let row = sqlx::query!(
        r#"
        DELETE FROM workspace_webhooks
        WHERE id = $1 AND workspace_id = $2
        RETURNING url
        "#,
        webhook_id,
        workspace_id,
    )
    .fetch_optional(&state.pg)
    .await?;

    let Some(row) = row else {
        return Err(ApiError::NotFound);
    };

    if let Err(e) = crate::audit::record(
        &state.pg,
        state.nats.as_ref(),
        workspace_id,
        Some(user_id),
        "webhook.deleted",
        "webhook",
        Some(webhook_id),
        Some(&format!("url={}", row.url)),
    )
    .await
    {
        tracing::warn!(error = ?e, "audit log write failed");
    }

    Ok(StatusCode::NO_CONTENT)
}

/// `POST /v1/workspaces/{id}/webhooks/{webhook_id}/test` — fire a
/// one-shot signed POST so admins can verify their receiver wiring
/// without waiting for a real audit event. Admin-only. Pairs with the
/// CRUD surface above so the admin UI can render a "Send test" button
/// next to each row.
///
/// Behavioral contract:
///   * Reads the webhook row (404 if it doesn't belong to the
///     workspace — same shape as `update_webhook` / `delete_webhook`
///     so a stale UI sees the same error code regardless of which
///     mutation it tried).
///   * Builds a `webhook.test` payload (see body shape inline below),
///     serializes it to a stable JSON byte string, and HMAC-SHA256s
///     that byte string with the row's `secret` so the receiver can
///     verify with the same code path as a production firing.
///   * POSTs with the same 5s timeout as the production realtime firer — slow
///     receivers must not stall the admin UI.
///   * Updates `last_fired_at = now()`, `last_status = <code>`, and
///     `fail_count` (incremented on 4xx/5xx, reset on 2xx) so the
///     test counts as a real delivery in the row's bookkeeping. A
///     network-layer error (DNS failure, TLS handshake, connect
///     refused, etc.) records `status_code = 0` and the error message
///     in `body_excerpt` so the admin UI can distinguish "we never
///     reached your endpoint" from "your endpoint said no".
///
/// Response is intentionally narrow — `status_code` + a truncated
/// `body_excerpt` — so the admin UI can render the result inline
/// without paging through a giant 5xx HTML body.
pub async fn test_webhook(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path((workspace_id, webhook_id)): Path<(Uuid, Uuid)>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Admin).await?;

    // Fetch the target row scoped to (id, workspace_id) so a cross-
    // workspace probe with a guessed webhook id falls through to 404
    // instead of leaking signal about whether the id exists elsewhere.
    let row = sqlx::query!(
        r#"
        SELECT url, secret
        FROM workspace_webhooks
        WHERE id = $1 AND workspace_id = $2
        "#,
        webhook_id,
        workspace_id,
    )
    .fetch_optional(&state.pg)
    .await?;
    let row = row.ok_or(ApiError::NotFound)?;

    // Build the test payload. `fired_at` is RFC3339 so receivers can
    // parse it with the same code they'd use for a real event; `test:
    // true` is the load-bearing discriminator that lets receivers
    // short-circuit any persistence side-effects.
    let fired_at = Utc::now();
    let payload = serde_json::json!({
        "event": "webhook.test",
        "workspace_id": workspace_id,
        "webhook_id": webhook_id,
        "fired_at": fired_at.to_rfc3339(),
        "test": true,
    });
    // Serialize ONCE so the HMAC and the request body sign + send the
    // exact same byte string — re-serializing risks key-order drift
    // that would make the signature unverifiable on the receiver side.
    let body_bytes = serde_json::to_vec(&payload)
        .map_err(|e| ApiError::Internal(anyhow::anyhow!("serialize webhook test payload: {e}")))?;

    // HMAC-SHA256 over the raw body. The receiver re-runs the same
    // computation with the secret it stashed at create-time and
    // compares against the `X-Figma-Signature` header.
    let mut mac = HmacSha256::new_from_slice(row.secret.as_bytes())
        .map_err(|e| ApiError::Internal(anyhow::anyhow!("hmac key: {e}")))?;
    mac.update(&body_bytes);
    let sig_bytes = mac.finalize().into_bytes();
    let mut sig_hex = String::with_capacity(sig_bytes.len() * 2);
    for byte in sig_bytes {
        let _ = write!(sig_hex, "{byte:02x}");
    }
    let signature_header = format!("sha256={sig_hex}");

    // Keep the same 5s timeout as the production firer — admin UI hangs are
    // worse than a clean "your endpoint is too slow" signal.
    let http = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(5))
        .build()
        .map_err(|e| ApiError::Internal(anyhow::anyhow!("build webhook http client: {e}")))?;

    // Result of the POST: either we got an HTTP response (any status)
    // or we got a network-layer error before any status existed. The
    // latter case is mapped to status_code = 0 by spec so the UI can
    // render "unreachable" distinctly from "endpoint said 500".
    let (status_code, body_excerpt) = match http
        .post(&row.url)
        .header("Content-Type", "application/json")
        .header("X-Figma-Signature", &signature_header)
        .header("X-Figma-Event", "webhook.test")
        .body(body_bytes)
        .send()
        .await
    {
        Ok(resp) => {
            let code = resp.status().as_u16() as i32;
            // Read up to 512 chars of response body. We grab the full
            // body first (reqwest doesn't expose a "first N bytes"
            // streaming primitive without pulling in `futures`) then
            // char-truncate; this preserves UTF-8 boundaries that a
            // naive byte-slice would split.
            let text = resp.text().await.unwrap_or_default();
            let excerpt: String = text.chars().take(512).collect();
            (code, excerpt)
        }
        Err(e) => (0, e.to_string().chars().take(512).collect::<String>()),
    };

    // Bookkeeping update — keep this branchless on the SQL side so a
    // 2xx response always resets `fail_count` to 0 (matches the
    // firing-side worker's contract documented at the top of this
    // file). `last_status` is nullable in schema so a network failure
    // can record `0` without violating any constraint.
    let is_failure = status_code == 0 || !(200..300).contains(&status_code);
    if is_failure {
        sqlx::query!(
            r#"
            UPDATE workspace_webhooks
            SET last_fired_at = now(),
                last_status   = $1,
                fail_count    = fail_count + 1
            WHERE id = $2 AND workspace_id = $3
            "#,
            status_code,
            webhook_id,
            workspace_id,
        )
        .execute(&state.pg)
        .await?;
        metrics::counter!("figma_webhook_test_fired_total", "status" => "fail").increment(1);
    } else {
        sqlx::query!(
            r#"
            UPDATE workspace_webhooks
            SET last_fired_at = now(),
                last_status   = $1,
                fail_count    = 0
            WHERE id = $2 AND workspace_id = $3
            "#,
            status_code,
            webhook_id,
            workspace_id,
        )
        .execute(&state.pg)
        .await?;
        metrics::counter!("figma_webhook_test_fired_total", "status" => "success").increment(1);
    }

    Ok(Json(serde_json::json!({
        "status_code": status_code,
        "body_excerpt": body_excerpt,
    })))
}

/// 32 random bytes → 64 hex chars. Spec calls for "32 random bytes
/// hex"; encoded inline so we don't pull in the `hex` crate just for
/// one call site (mirrors the pattern in `tokens::sha256_hex`).
fn mint_secret() -> String {
    let mut bytes = [0u8; SECRET_BYTES];
    OsRng.fill_bytes(&mut bytes);
    let mut out = String::with_capacity(SECRET_BYTES * 2);
    for byte in bytes {
        let _ = write!(out, "{byte:02x}");
    }
    out
}
