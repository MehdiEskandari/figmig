//! Webhook firing-side task — NATS → outbound HTTP POST fan-out.
//!
//! The API crate publishes a JSON audit payload to
//! `events.audit.{workspace_id}` on every successful
//! `workspace_audit_log` insert (see `figma_api::audit::record`). This
//! task subscribes to `events.audit.>`, decodes the workspace_id from
//! the subject suffix, and for every enabled row in
//! `workspace_webhooks` whose `events` filter matches the audit action
//! (or the `'*'` wildcard) it POSTs the raw payload to the row's URL
//! with an HMAC-SHA256 signature header.
//!
//! Bookkeeping mirrors the inline `test_webhook` handler in
//! `figma-api/src/webhooks.rs`:
//!   * `last_fired_at` set to `now()` on every attempt.
//!   * `last_status` set to the HTTP code (or `0` on network failure).
//!   * `fail_count` resets to 0 on 2xx, increments on non-2xx.
//!   * Once `fail_count` reaches [`FAIL_DISABLE_THRESHOLD`] we flip
//!     `enabled = FALSE` so the partial index
//!     `workspace_webhooks_workspace_idx` stops surfacing the row to
//!     subsequent fan-outs. Admins re-enable via the PATCH endpoint
//!     after they've fixed the receiver.
//!
//! Every delivery runs with a hard [`HTTP_TIMEOUT`] so a slow
//! receiver can't stall the firing loop. The fan-out itself is
//! sequential per-message — the audit volume is admin-action low and
//! ordering across receivers of the same workspace is more useful
//! than parallel speed-up.

use std::time::Duration;

use figma_storage::PgPool;
use hmac::{Hmac, Mac};
use sha2::Sha256;
use std::fmt::Write as _;
use tokio::task::JoinHandle;
use uuid::Uuid;

type HmacSha256 = Hmac<Sha256>;

/// Per-request HTTP timeout. Matches the 5s budget used by the inline
/// `test_webhook` handler in `figma-api/src/webhooks.rs` so a slow
/// receiver behaves the same way for "send test" and real firings.
const HTTP_TIMEOUT: Duration = Duration::from_secs(5);

/// Auto-disable threshold. Once a row accumulates this many
/// consecutive non-2xx attempts (including network failures) we flip
/// `enabled = FALSE`. Picked at the low end of "the receiver is
/// clearly broken, not just bursty" — five attempts at the audit
/// cadence means the receiver has been wedged for several distinct
/// admin actions before we silence the row.
const FAIL_DISABLE_THRESHOLD: i32 = 5;

/// Spawn the NATS → webhook firing loop. Returns immediately; the
/// task lives for the lifetime of the process. NATS subscription
/// failures are logged and the task exits — the realtime pod stays
/// up because webhooks are non-essential to the realtime sync path.
pub fn spawn_webhook_firer(pool: PgPool, nats: async_nats::Client) -> JoinHandle<()> {
    tokio::spawn(async move {
        let mut sub = match nats.subscribe("events.audit.>").await {
            Ok(s) => s,
            Err(err) => {
                tracing::warn!(error = %err, "webhook firer: subscribe failed");
                return;
            }
        };
        tracing::info!("webhook firer: subscribed to events.audit.>");

        // One reqwest client reused across deliveries — connection
        // pooling matters when a single audit event fans out to
        // multiple receivers in the same workspace.
        let http = match reqwest::Client::builder().timeout(HTTP_TIMEOUT).build() {
            Ok(c) => c,
            Err(err) => {
                tracing::warn!(error = %err, "webhook firer: build http client failed");
                return;
            }
        };

        while let Some(msg) = futures::StreamExt::next(&mut sub).await {
            let Some(rest) = msg.subject.strip_prefix("events.audit.") else {
                continue;
            };
            let Ok(workspace_id) = Uuid::parse_str(rest) else {
                tracing::warn!(subject = %msg.subject, "webhook firer: bad workspace_id");
                continue;
            };
            if let Err(err) = dispatch_one(&pool, &http, workspace_id, &msg.payload).await {
                tracing::warn!(error = ?err, workspace_id = %workspace_id, "webhook firer: dispatch failed");
            }
        }
        tracing::info!("webhook firer: NATS stream ended");
    })
}

/// Look up matching webhooks for a single audit event and POST the
/// payload to each one. Per-row failures are logged and don't poison
/// neighbouring deliveries.
async fn dispatch_one(
    pool: &PgPool,
    http: &reqwest::Client,
    workspace_id: Uuid,
    body: &[u8],
) -> Result<(), sqlx::Error> {
    // Parse the audit action up-front so we can filter rows in SQL.
    // Decode errors are tolerated — a malformed payload still gets
    // fanned out via the wildcard subscription so the receiver sees
    // the raw bytes and can decide.
    let action = serde_json::from_slice::<serde_json::Value>(body)
        .ok()
        .and_then(|v| v.get("action").and_then(|a| a.as_str()).map(str::to_owned))
        .unwrap_or_default();

    let rows = sqlx::query!(
        r#"
        SELECT id, url, secret, events
        FROM workspace_webhooks
        WHERE workspace_id = $1
          AND enabled = TRUE
          AND events && ARRAY['*', $2]::text[]
        "#,
        workspace_id,
        action,
    )
    .fetch_all(pool)
    .await?;

    if rows.is_empty() {
        return Ok(());
    }

    for row in rows {
        let (status_code, _excerpt) =
            deliver(http, &row.url, &row.secret, &action, workspace_id, body).await;
        if let Err(e) = record_outcome(pool, row.id, workspace_id, status_code).await {
            tracing::warn!(error = ?e, webhook_id = %row.id, "webhook firer: bookkeeping update failed");
        }
    }
    Ok(())
}

/// POST the signed payload. Returns `(status_code, excerpt)` —
/// `status_code = 0` indicates a transport-layer failure (DNS, TLS,
/// connect refused, timeout) where no HTTP response was received.
async fn deliver(
    http: &reqwest::Client,
    url: &str,
    secret: &str,
    action: &str,
    workspace_id: Uuid,
    body: &[u8],
) -> (i32, String) {
    // HMAC-SHA256 over the raw body. Receivers re-run the same
    // computation with their stashed secret and compare against the
    // `X-Figma-Signature` header.
    let signature_header = match HmacSha256::new_from_slice(secret.as_bytes()) {
        Ok(mut mac) => {
            mac.update(body);
            let sig_bytes = mac.finalize().into_bytes();
            let mut sig_hex = String::with_capacity(sig_bytes.len() * 2);
            for byte in sig_bytes {
                let _ = write!(sig_hex, "{byte:02x}");
            }
            format!("sha256={sig_hex}")
        }
        Err(err) => {
            tracing::warn!(error = %err, "webhook firer: hmac key build failed");
            return (0, String::from("hmac key build failed"));
        }
    };

    match http
        .post(url)
        .header("Content-Type", "application/json")
        .header("X-Figma-Signature", &signature_header)
        .header("X-Figma-Event", action)
        .header("X-Figma-Workspace-Id", workspace_id.to_string())
        .body(body.to_vec())
        .send()
        .await
    {
        Ok(resp) => {
            let code = resp.status().as_u16() as i32;
            let text = resp.text().await.unwrap_or_default();
            let excerpt: String = text.chars().take(512).collect();
            (code, excerpt)
        }
        Err(e) => (0, e.to_string().chars().take(512).collect::<String>()),
    }
}

/// Update the row's bookkeeping and auto-disable on sustained
/// failure. A 2xx response resets `fail_count` to 0; everything else
/// (including the `status_code == 0` network-failure sentinel)
/// increments it. Once the counter hits [`FAIL_DISABLE_THRESHOLD`]
/// the row flips `enabled = FALSE` so the next sweep's row-set
/// shrinks and the partial index stays cheap.
async fn record_outcome(
    pool: &PgPool,
    webhook_id: Uuid,
    workspace_id: Uuid,
    status_code: i32,
) -> sqlx::Result<()> {
    let is_failure = status_code == 0 || !(200..300).contains(&status_code);
    if is_failure {
        // Increment + auto-disable in a single statement so the
        // counter can't race with a concurrent admin PATCH.
        sqlx::query!(
            r#"
            UPDATE workspace_webhooks
            SET last_fired_at = now(),
                last_status   = $1,
                fail_count    = fail_count + 1,
                enabled       = CASE WHEN fail_count + 1 >= $2 THEN FALSE ELSE enabled END
            WHERE id = $3 AND workspace_id = $4
            "#,
            status_code,
            FAIL_DISABLE_THRESHOLD,
            webhook_id,
            workspace_id,
        )
        .execute(pool)
        .await?;
        metrics::counter!("figma_webhook_fired_total", "status" => "fail").increment(1);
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
        .execute(pool)
        .await?;
        metrics::counter!("figma_webhook_fired_total", "status" => "success").increment(1);
    }
    Ok(())
}
