//! Per-user notification WebSocket — `GET /ws/user-events`.
//!
//! Pipes the API's `events.user.{user_id}` NATS subject straight to a single
//! connected client. Authentication uses a 30-second, one-time ticket minted
//! by the authenticated API. A reusable API JWT is never accepted in the URL.
//!
//! Lifecycle:
//!   `GET /ws/user-events?ticket=…`        HTTP 101 upgrade
//!     atomically consume ticket → user_id (Redis `GETDEL`)
//!     subscribe `events.user.{user_id}`   (async-nats)
//!     loop:
//!       NATS msg     → WS text frame      (raw JSON forwarded)
//!       WS ping      → axum auto-pongs
//!       WS close/err → drop subscription, exit
//!
//! Why text frames: the publisher emits JSON (`NotificationResponse`
//! shape) and browsers handle text MessageEvents more naturally than
//! ArrayBuffer when the payload is already JSON. No protocol
//! framing — every NATS message is one WS frame.
//!
//! Browsers' WebSocket constructor cannot set request headers. The query value
//! is therefore an opaque, audience-bound ticket that is unusable by the time
//! the proxy writes its access log. Replays fail closed.

use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use axum::extract::ws::{CloseFrame, Message, WebSocket, WebSocketUpgrade};
use axum::extract::{Query, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use futures::sink::SinkExt;
use futures::stream::StreamExt;
use serde::Deserialize;
use uuid::Uuid;

use crate::state::AppState;

/// Default WS framing-level ping interval (seconds). Shared with the
/// doc WS — same `WS_HEARTBEAT_INTERVAL_SECS` / `WS_PONG_TIMEOUT_SECS`
/// env knobs so the bell-popover socket and the editor socket behave
/// the same way under network silence.
const DEFAULT_HEARTBEAT_SECS: u64 = 25;
const DEFAULT_PONG_TIMEOUT_SECS: u64 = 15;
const USER_EVENT_WS_WRITE_TIMEOUT: Duration = Duration::from_secs(5);
const MAX_INBOUND_USER_EVENT_WS_MESSAGE_BYTES: usize = 64 * 1024;

fn heartbeat_interval() -> Duration {
    let secs = std::env::var("WS_HEARTBEAT_INTERVAL_SECS")
        .ok()
        .and_then(|v| v.parse::<u64>().ok())
        .filter(|v| *v > 0)
        .unwrap_or(DEFAULT_HEARTBEAT_SECS);
    Duration::from_secs(secs)
}

fn pong_timeout() -> Duration {
    let secs = std::env::var("WS_PONG_TIMEOUT_SECS")
        .ok()
        .and_then(|v| v.parse::<u64>().ok())
        .filter(|v| *v > 0)
        .unwrap_or(DEFAULT_PONG_TIMEOUT_SECS);
    Duration::from_secs(secs)
}

#[derive(Debug, Deserialize)]
pub struct UserEventsQuery {
    /// Opaque one-time ticket minted by `/v1/realtime/user-events-ticket`.
    pub ticket: String,
}

fn valid_ticket_shape(ticket: &str) -> bool {
    let Some(secret) = ticket.strip_prefix("fmue_") else {
        return false;
    };
    secret.len() == 43
        && secret
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '_' | '-'))
}

/// `GET /ws/user-events?ticket=<opaque>` — upgrade handler.
///
/// Atomically consumes the ticket and resolves `user_id` before handing off to
/// the long-running per-connection loop.
/// Returns:
///   - `401 Unauthorized` — missing, malformed, expired, or replayed ticket.
///   - `503 Service Unavailable` — Redis or NATS is unavailable.
///   - `101 Switching Protocols` — handshake succeeded; bytes start
///     flowing as soon as the upstream publishes the first event.
pub async fn ws_user_events(
    State(state): State<AppState>,
    Query(q): Query<UserEventsQuery>,
    ws: WebSocketUpgrade,
) -> Response {
    if !valid_ticket_shape(&q.ticket) {
        return (StatusCode::UNAUTHORIZED, "invalid ticket").into_response();
    }
    let user_id =
        match figma_storage::security_tickets::consume_user_events_ticket(&state.redis, &q.ticket)
            .await
        {
            Ok(Some(user_id)) => user_id,
            Ok(None) => return (StatusCode::UNAUTHORIZED, "invalid ticket").into_response(),
            Err(err) => {
                tracing::warn!(error = %err, "user-events WS: ticket store unavailable");
                return (StatusCode::SERVICE_UNAVAILABLE, "user-events unavailable")
                    .into_response();
            }
        };
    let Some(nats) = state.nats.clone() else {
        tracing::warn!("user-events WS: NATS client not configured");
        return (StatusCode::SERVICE_UNAVAILABLE, "user-events disabled").into_response();
    };
    ws.max_message_size(MAX_INBOUND_USER_EVENT_WS_MESSAGE_BYTES)
        .max_frame_size(MAX_INBOUND_USER_EVENT_WS_MESSAGE_BYTES)
        .on_upgrade(move |socket| handle_user_events(socket, nats, user_id))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_only_audience_specific_ticket_shape() {
        assert!(valid_ticket_shape(&format!("fmue_{}", "a".repeat(43))));
        assert!(!valid_ticket_shape(&format!("fmpat_{}", "a".repeat(43))));
        assert!(!valid_ticket_shape(&format!("fmue_{}", "a".repeat(42))));
        assert!(!valid_ticket_shape(&format!("fmue_{}!", "a".repeat(42))));
    }

    #[test]
    fn legacy_reusable_token_query_is_not_a_valid_request() {
        let uri: axum::http::Uri = "/ws/user-events?token=reusable.jwt.value"
            .parse()
            .expect("URI");
        assert!(Query::<UserEventsQuery>::try_from_uri(&uri).is_err());

        let uri: axum::http::Uri = format!("/ws/user-events?ticket=fmue_{}", "a".repeat(43))
            .parse()
            .expect("URI");
        let query = Query::<UserEventsQuery>::try_from_uri(&uri).expect("ticket query");
        assert!(valid_ticket_shape(&query.ticket));
    }
}

/// Per-connection loop. One NATS subscription, one WS socket. Closes
/// when either side errors out — we don't try to reconnect because
/// the browser side already handles socket reconnect.
async fn handle_user_events(socket: WebSocket, nats: async_nats::Client, user_id: Uuid) {
    let subject = format!("events.user.{user_id}");
    let mut subscription = match nats.subscribe(subject.clone()).await {
        Ok(s) => s,
        Err(err) => {
            tracing::warn!(%user_id, error = %err, "user-events WS: NATS subscribe failed");
            // Best-effort close — the upgrade is already done so we
            // can't return an HTTP error here.
            let mut socket = socket;
            let _ = tokio::time::timeout(USER_EVENT_WS_WRITE_TIMEOUT, socket.close()).await;
            return;
        }
    };
    tracing::info!(%user_id, subject = %subject, "user-events WS: subscribed");

    let (mut ws_tx, mut ws_rx) = socket.split();

    // WS-level heartbeat. The server emits a `Message::Ping` on each
    // `ping_ticker` tick and breaks the loop if no `Message::Pong` has
    // arrived within `pong_max_silence` after a ping has actually been
    // sent. Same env knobs as the doc WS so a single tunable controls
    // every realtime socket.
    let heartbeat_period = heartbeat_interval();
    let pong_max_silence = pong_timeout();
    let last_pong: Arc<Mutex<Instant>> = Arc::new(Mutex::new(Instant::now()));
    let mut awaiting_pong = false;
    let mut ping_ticker = tokio::time::interval(heartbeat_period);
    ping_ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    // Drop the immediate first tick — we just opened the socket.
    ping_ticker.tick().await;

    loop {
        tokio::select! {
            // NATS → WS forwarding. We push the raw payload as a
            // text frame; the publisher already emits JSON-encoded
            // `NotificationResponse` bytes.
            msg = subscription.next() => {
                let Some(msg) = msg else {
                    // Subscription stream ended — server disconnected
                    // or async-nats reconnect failed. Tear down the WS
                    // so the browser opens a fresh one.
                    tracing::debug!(%user_id, "user-events WS: NATS subscription ended");
                    break;
                };
                let text = match std::str::from_utf8(&msg.payload) {
                    Ok(s) => s.to_owned(),
                    Err(err) => {
                        tracing::warn!(%user_id, error = %err, "user-events WS: payload not utf-8");
                        continue;
                    }
                };
                if !matches!(
                    tokio::time::timeout(
                        USER_EVENT_WS_WRITE_TIMEOUT,
                        ws_tx.send(Message::Text(text.into())),
                    )
                    .await,
                    Ok(Ok(()))
                ) {
                    crate::metrics::observe_ws_write_failure();
                    tracing::debug!(%user_id, "user-events WS: client send failed; closing");
                    break;
                }
            }
            // WS heartbeat. Either ping the client, or close with
            // 1011 if the pong watchdog has fired.
            _ = ping_ticker.tick() => {
                let elapsed = last_pong
                    .lock()
                    .map(|guard| guard.elapsed())
                    .unwrap_or_else(|_| Duration::ZERO);
                if awaiting_pong && elapsed > pong_max_silence {
                    tracing::warn!(
                        %user_id,
                        elapsed_secs = elapsed.as_secs(),
                        "user-events WS: pong watchdog timeout; closing"
                    );
                    let _ = tokio::time::timeout(
                        USER_EVENT_WS_WRITE_TIMEOUT,
                        ws_tx.send(Message::Close(Some(CloseFrame {
                            code: 1011,
                            reason: "server timeout".into(),
                        }))),
                    )
                    .await;
                    break;
                }
                if !matches!(
                    tokio::time::timeout(
                        USER_EVENT_WS_WRITE_TIMEOUT,
                        ws_tx.send(Message::Ping(axum::body::Bytes::new())),
                    )
                    .await,
                    Ok(Ok(()))
                ) {
                    crate::metrics::observe_ws_write_failure();
                    tracing::debug!(%user_id, "user-events WS: ping send failed; closing");
                    break;
                }
                awaiting_pong = true;
            }
            // WS → server. We accept Close / Ping / Pong silently —
            // axum auto-replies to Pings before they reach us, so by
            // the time a Ping shows up here it's only informational.
            // Any inbound Text / Binary frame is ignored: the bell
            // popover is read-only, writes go through REST.
            frame = ws_rx.next() => {
                let Some(frame) = frame else {
                    tracing::debug!(%user_id, "user-events WS: client closed stream");
                    break;
                };
                match frame {
                    Ok(Message::Close(_)) => {
                        tracing::debug!(%user_id, "user-events WS: client sent close");
                        break;
                    }
                    Ok(Message::Pong(_)) => {
                        if let Ok(mut guard) = last_pong.lock() {
                            *guard = Instant::now();
                        }
                        awaiting_pong = false;
                    }
                    Ok(Message::Ping(_)) => {
                        // axum handles Ping → Pong automatically.
                    }
                    Ok(Message::Text(_) | Message::Binary(_)) => {
                        // Read-only socket; ignore inbound data.
                    }
                    Err(err) => {
                        tracing::debug!(%user_id, error = %err, "user-events WS: recv error");
                        break;
                    }
                }
            }
        }
    }

    // Drop the subscription explicitly so the NATS broker can release
    // its consumer state without waiting on Tokio scheduler timing.
    drop(subscription);
    tracing::info!(%user_id, "user-events WS: closed");
}
