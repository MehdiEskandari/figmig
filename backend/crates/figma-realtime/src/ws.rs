//! WebSocket handler — one connection state machine.
//!
//! Lifecycle:
//!   `WS upgrade` →  `AUTH(jwt)`           verify, extract user/doc/ws
//!                →  `OPEN_DOC(doc_id)`    create / join `DocRoom`
//!                →  `OPEN_SUBDOC(...)`*   subscribe to a page
//!                →  `SYNC_UPDATE` ⇄       apply + persist + broadcast + ACK
//!                   `AWARENESS` ⇄          forward to peers
//!                   `PING`        →       reply `PONG`
//!                →  WS close              drop subscriptions
//!
//! Out of M4 MVP scope: 60 Hz outgoing batcher, slow-consumer
//! backpressure, idle eviction, awareness coalescing, MIGRATE.

use std::collections::HashSet;
use std::num::NonZeroU32;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use axum::extract::ws::{CloseFrame, Message, WebSocket, WebSocketUpgrade};
use axum::extract::State;
use axum::response::IntoResponse;
use figma_auth::RealtimeClaims;
use figma_protocol::realtime::{Frame, MAX_STRING_BYTES, MAX_UPDATE_BYTES};
use figma_storage::presence;
use figma_storage::ratelimit::{try_take_token, RateLimitOutcome};
use figma_storage::routing::{claim_owner, ClaimOutcome};
use futures::sink::SinkExt;
use futures::stream::{SplitSink, SplitStream, StreamExt};
use governor::clock::DefaultClock;
use governor::state::{InMemoryState, NotKeyed};
use governor::{Quota, RateLimiter};
use tokio::sync::{mpsc, watch};
use uuid::Uuid;

type WsSender = SplitSink<WebSocket, Message>;
type WsReceiver = SplitStream<WebSocket>;
type DirectLimiter = RateLimiter<NotKeyed, InMemoryState, DefaultClock>;

use crate::error::RealtimeError;
use crate::metrics as rt_metrics;
use crate::rooms::{next_conn_id, ConnId, PageSubdocRoom, SessionMode};
use crate::state::AppState;

/// RAII guard that increments `realtime_active_connections` on
/// construction and decrements it on drop. Wired at the top of
/// `handle_socket_inner` so the gauge stays balanced even when a
/// handler returns early via `?` or panics.
struct ConnGauge;

impl ConnGauge {
    fn new() -> Self {
        rt_metrics::inc_connection();
        Self
    }
}

impl Drop for ConnGauge {
    fn drop(&mut self) {
        rt_metrics::dec_connection();
    }
}

/// Map a `Frame` variant to its `realtime_frames_total` label.
/// Centralized so the dispatcher only calls `observe_frame` once
/// per inbound frame and the labels stay stable for dashboards.
fn frame_kind(frame: &Frame) -> &'static str {
    match frame {
        Frame::Auth { .. } => "auth",
        Frame::OpenDoc { .. } => "open_doc",
        Frame::OpenSubdoc { .. } => "open_subdoc",
        Frame::CloseSubdoc { .. } => "close_subdoc",
        Frame::SyncUpdate { .. } => "sync_update",
        Frame::SyncUpdateBatch { .. } => "sync_update_batch",
        Frame::AckSeq { .. } => "ack_seq",
        Frame::Awareness { .. } => "awareness",
        Frame::SubscribeAwareness { .. } => "subscribe_awareness",
        Frame::SubscribeComments { .. } => "subscribe_comments",
        Frame::CommentEvent { .. } => "comment_event",
        Frame::DocEvent { .. } => "doc_event",
        Frame::MemberEvent { .. } => "member_event",
        Frame::SessionStatus { .. } => "session_status",
        Frame::Ping => "ping",
        Frame::Pong => "pong",
        Frame::Error { .. } => "error",
        Frame::Close { .. } => "close",
        Frame::Migrate { .. } => "migrate",
    }
}

/// Viewer awareness is normally opaque, but the optional
/// `observed_user_id` field is room-control metadata. It lets the room make a
/// followed participant globally cursor-visible without putting that state in
/// Yjs or adding a wire-version-breaking frame. Binary Yjs-awareness payloads
/// and older JSON payloads simply return `None` and retain existing state.
fn cursor_observation_target(bytes: &[u8]) -> Option<Option<Uuid>> {
    let value: serde_json::Value = serde_json::from_slice(bytes).ok()?;
    let object = value.as_object()?;
    let target = object.get("observed_user_id")?;
    if target.is_null() {
        return Some(None);
    }
    let raw = target.as_str()?.trim();
    if raw.is_empty() {
        return Some(None);
    }
    Uuid::parse_str(raw).ok().map(Some)
}

/// Hard cap on inbound frames per connection per second. Sized so a
/// chatty but well-behaved client (drag at 60 fps with awareness + sync)
/// never trips this; a runaway client gets dropped frames + ERROR(4029).
const FRAMES_PER_SEC: u32 = 200;
/// Hard cap on SYNC_UPDATE frames specifically. Tighter than the global
/// frame budget so awareness chatter can't crowd out durability.
const UPDATES_PER_SEC: u32 = 100;
/// Presence heartbeat cadence — ~half the presence TTL so a missed
/// tick doesn't expire the entry.
const PRESENCE_HEARTBEAT: Duration = Duration::from_secs(25);

/// Default WS framing-level ping interval. The server emits a
/// `Message::Ping(...)` every `WS_HEARTBEAT_INTERVAL_SECS` (default 25 s)
/// and expects a `Message::Pong(...)` back within `WS_PONG_TIMEOUT_SECS`.
const DEFAULT_HEARTBEAT_SECS: u64 = 25;
/// Default deadline (seconds) since the last `Message::Pong` after
/// which the watchdog assumes the connection is dead and closes it
/// with code 1011.
const DEFAULT_PONG_TIMEOUT_SECS: u64 = 15;
/// Independent authorization-epoch recheck. NATS supplies immediate
/// membership/ACL invalidation; this Redis poll is the bounded fallback if a
/// transient broker delivery is missed by an already-open connection.
const DEFAULT_AUTHZ_RECHECK_SECS: u64 = 5;
/// Consecutive Redis read failures tolerated before the connection is closed.
/// A brief cache hiccup stays available; a sustained inability to verify
/// authorization fails closed rather than permitting unbounded stale writes.
const DEFAULT_AUTHZ_RECHECK_FAILURE_LIMIT: u32 = 3;
/// Upper bound for one encoded frame or raw Close/Ping write. A peer that
/// stops reading must not hold its send task—and therefore its stale live
/// session—forever after the bounded application queue fills.
const WS_WRITE_TIMEOUT: Duration = Duration::from_secs(5);
/// Rate-limit accounting unit for sync payloads. Large offline transactions
/// remain supported, but consume proportionally more of the same per-second
/// budget instead of turning one 8 MiB frame into the cost of one tiny edit.
const SYNC_UPDATE_RATE_UNIT_BYTES: usize = 256 * 1024;
/// Outer WebSocket message/frame cap. Keep enough room for the largest bounded
/// acknowledged update plus its UUID, subdocument string, varint, and sequence
/// envelope. The codec still rejects every field at its tighter own limit.
const MAX_INBOUND_WS_MESSAGE_BYTES: usize = MAX_UPDATE_BYTES + MAX_STRING_BYTES + 64;

fn sync_update_rate_cost(update_bytes: usize) -> u32 {
    let bytes = update_bytes.max(1);
    u32::try_from(bytes.div_ceil(SYNC_UPDATE_RATE_UNIT_BYTES)).unwrap_or(u32::MAX)
}

fn make_limiter(per_sec: u32) -> DirectLimiter {
    let quota = Quota::per_second(NonZeroU32::new(per_sec).expect("quota literal is non-zero"));
    RateLimiter::direct(quota)
}

/// Read `WS_HEARTBEAT_INTERVAL_SECS` / `WS_PONG_TIMEOUT_SECS` from the
/// environment with the documented defaults. We resolve once per
/// connection because env reads are cheap and this keeps tests free to
/// override via `std::env::set_var`.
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

fn authz_recheck_interval() -> Duration {
    let secs = std::env::var("REALTIME_AUTHZ_RECHECK_SECS")
        .ok()
        .and_then(|value| value.parse::<u64>().ok())
        .filter(|value| *value > 0)
        .unwrap_or(DEFAULT_AUTHZ_RECHECK_SECS);
    Duration::from_secs(secs)
}

fn authz_recheck_failure_limit() -> u32 {
    std::env::var("REALTIME_AUTHZ_RECHECK_FAILURE_LIMIT")
        .ok()
        .and_then(|value| value.parse::<u32>().ok())
        .filter(|value| *value > 0)
        .unwrap_or(DEFAULT_AUTHZ_RECHECK_FAILURE_LIMIT)
}

pub async fn ws_upgrade(ws: WebSocketUpgrade, State(state): State<AppState>) -> impl IntoResponse {
    ws.max_message_size(MAX_INBOUND_WS_MESSAGE_BYTES)
        .max_frame_size(MAX_INBOUND_WS_MESSAGE_BYTES)
        .on_upgrade(move |socket| handle_socket(socket, state))
}

async fn handle_socket(socket: WebSocket, state: AppState) {
    let conn_id = next_conn_id();
    if let Err(e) = handle_socket_inner(conn_id, socket, state.clone()).await {
        tracing::warn!(conn_id, error = %e, "connection terminated with error");
    }
}

struct ConnState {
    conn_id: ConnId,
    /// UUIDs pre-parsed from the JWT claims so we don't reparse on
    /// every dispatch.
    user_id: Uuid,
    /// Revocable authorization subject. Equal to `user_id` for account
    /// sessions; public-link guests use a unique visible user id plus one
    /// shared share-token id here so revoking the link fences every guest.
    authorization_id: Uuid,
    doc_id: Uuid,
    workspace_id: Uuid,
    /// Role bound into the short-lived realtime JWT.
    role: String,
    /// Authorization epoch bound into the token at mint time. Periodic Redis
    /// rechecks fence already-open sessions even if their NATS invalidation
    /// event is lost during a broker reconnect.
    authz_epoch: u64,
    /// Absolute expiry of an underlying temporary grant (public links).
    /// Normal account sessions omit it and remain governed by authz epochs.
    grant_expires_at: Option<i64>,
    /// Effective edit capability after role + room admission limits.
    /// Shared with the workspace event subscriber index so a membership
    /// downgrade can fail-close the hot write path before the browser has
    /// processed its MemberEvent/MIGRATE frames.
    can_edit: Arc<AtomicBool>,
    /// Priority signal for a full bounded sync queue. The WebSocket loop turns
    /// it into a raw 1013 Close so reconnect/resync cannot be starved by the
    /// already-full application queue.
    slow_consumer: watch::Sender<bool>,
    /// True only when this connection consumed a live participant
    /// slot and therefore needs symmetric registry cleanup.
    session_admitted: bool,
    /// Subdoc rooms this connection has joined. We remove ourselves
    /// from each on disconnect.
    subscribed: HashSet<String>,
    frame_limiter: DirectLimiter,
    update_limiter: DirectLimiter,
    /// True once the client has opened any subdoc within this doc — at
    /// that point we publish presence + start the heartbeat task.
    presence_started: bool,
}

#[allow(clippy::too_many_lines)]
async fn handle_socket_inner(
    conn_id: ConnId,
    socket: WebSocket,
    state: AppState,
) -> Result<(), RealtimeError> {
    // Tracks `realtime_active_connections` for as long as this fn
    // is on the stack. RAII-style so early `?` returns still
    // decrement.
    let _conn_gauge = ConnGauge::new();
    let (mut ws_tx, mut ws_rx): (WsSender, WsReceiver) = socket.split();

    // Outbound channel — every send-side goes through this mpsc so
    // multiple tasks (the main loop, broadcasts from other connections)
    // can enqueue without contention.
    // Bounded per-connection outbound queue — sized so that a brief
    // stall doesn't drop frames immediately but a persistently slow
    // consumer trips the slow-consumer policy in §6.4.
    let (tx, mut rx) = mpsc::channel::<Frame>(crate::rooms::DEFAULT_CONN_QUEUE_FRAMES);
    // Separate channel for framing-level outbound messages (Ping,
    // Close). Kept distinct from `tx` so the dispatch path can stay
    // typed on `Frame` and a backed-up application queue can't starve
    // out a heartbeat tick.
    let (raw_tx, mut raw_rx) = mpsc::channel::<Message>(8);
    let (slow_consumer, mut slow_consumer_rx) = watch::channel(false);
    let (send_task_done, mut send_task_done_rx) = watch::channel(false);

    // Send task: multiplex encoded `Frame`s and raw framing-level
    // `Message`s onto the WS write half. Raw close/ping control frames
    // have priority so a saturated application queue cannot starve the
    // slow-consumer disconnect or heartbeat lifecycle.
    let send_task = tokio::spawn(async move {
        let mut app_channel_open = true;
        let mut raw_channel_open = true;
        loop {
            if !app_channel_open && !raw_channel_open {
                break;
            }
            tokio::select! {
                biased;

                raw = raw_rx.recv(), if raw_channel_open => {
                    match raw {
                        Some(raw) => {
                            let is_close = matches!(raw, Message::Close(_));
                            if !matches!(
                                tokio::time::timeout(WS_WRITE_TIMEOUT, ws_tx.send(raw)).await,
                                Ok(Ok(()))
                            ) {
                                rt_metrics::observe_ws_write_failure();
                                break;
                            }
                            // After sending a Close frame we are
                            // forbidden by the protocol from sending
                            // more — stop pulling from either queue.
                            if is_close {
                                break;
                            }
                        }
                        None => {
                            // A normal connection teardown drops both
                            // senders. Keep draining the application
                            // channel so a queued MIGRATE/ERROR frame is
                            // never lost merely because this empty
                            // channel won the select race first.
                            raw_channel_open = false;
                        }
                    }
                }
                frame = rx.recv(), if app_channel_open => {
                    match frame {
                        Some(frame) => {
                            let bytes = frame.encode();
                            if !matches!(
                                tokio::time::timeout(
                                    WS_WRITE_TIMEOUT,
                                    ws_tx.send(Message::Binary(bytes)),
                                )
                                .await,
                                Ok(Ok(()))
                            ) {
                                rt_metrics::observe_ws_write_failure();
                                break;
                            }
                        }
                        None => {
                            // Do not exit yet: the framing channel may
                            // still contain a final Ping/Close message.
                            app_channel_open = false;
                        }
                    }
                }
            }
        }
        let _ = send_task_done.send(true);
    });

    // First frame must be AUTH.
    let claims = expect_auth(&mut ws_rx, &state).await?;
    let user_id = Uuid::parse_str(&claims.sub).map_err(|_| RealtimeError::AuthInvalid)?;
    let authorization_id =
        Uuid::parse_str(claims.authorization_subject()).map_err(|_| RealtimeError::AuthInvalid)?;
    let doc_id = Uuid::parse_str(&claims.doc).map_err(|_| RealtimeError::AuthInvalid)?;
    let workspace_id = Uuid::parse_str(&claims.ws).map_err(|_| RealtimeError::AuthInvalid)?;
    let role = claims.role.to_ascii_lowercase();
    let authz_epoch = claims.authz_epoch;
    let grant_expires_at = claims.grant_exp;
    tracing::info!(
        conn_id,
        user = %user_id,
        authorization_subject = %authorization_id,
        doc = %doc_id,
        "ws authenticated"
    );

    let _ = claims; // claims fully consumed by the pre-parsed fields
    let mut cs = ConnState {
        conn_id,
        user_id,
        authorization_id,
        doc_id,
        workspace_id,
        role,
        authz_epoch,
        grant_expires_at,
        can_edit: Arc::new(AtomicBool::new(false)),
        slow_consumer,
        session_admitted: false,
        subscribed: HashSet::new(),
        frame_limiter: make_limiter(FRAMES_PER_SEC),
        update_limiter: make_limiter(UPDATES_PER_SEC),
        presence_started: false,
    };

    let mut current_doc_room: Option<Arc<crate::rooms::DocRoom>> = None;
    let mut heartbeat_handle: Option<tokio::task::JoinHandle<()>> = None;

    // WS-level heartbeat. Tracks the last `Message::Pong` we received
    // from the client; the ticker below sends `Message::Ping` and
    // closes the connection if `pong_max_silence` has elapsed without
    // a Pong after a ping has actually been sent. These are
    // framing-level — they never reach `dispatch`.
    let heartbeat_period = heartbeat_interval();
    let pong_max_silence = pong_timeout();
    let last_pong: Arc<Mutex<Instant>> = Arc::new(Mutex::new(Instant::now()));
    let mut awaiting_pong = false;
    let mut ping_ticker = tokio::time::interval(heartbeat_period);
    ping_ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    // Skip the immediate tick so we don't send a Ping in the first
    // millisecond after AUTH.
    ping_ticker.tick().await;
    let mut authz_ticker = tokio::time::interval(authz_recheck_interval());
    authz_ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    // AUTH already performed the first authoritative epoch read.
    authz_ticker.tick().await;
    let mut authz_recheck_failures = 0_u32;
    let authz_failure_limit = authz_recheck_failure_limit();

    loop {
        tokio::select! {
            biased;

            changed = send_task_done_rx.changed() => {
                if changed.is_err() || *send_task_done_rx.borrow_and_update() {
                    tracing::debug!(
                        conn_id = cs.conn_id,
                        "WebSocket writer ended; terminating connection loop"
                    );
                    break;
                }
            }

            changed = slow_consumer_rx.changed() => {
                if changed.is_err() || *slow_consumer_rx.borrow_and_update() {
                    tracing::warn!(
                        conn_id = cs.conn_id,
                        "closing slow consumer so it reconnects and resynchronizes"
                    );
                    let _ = raw_tx
                        .send(Message::Close(Some(CloseFrame {
                            code: 1013,
                            reason: "slow consumer; reconnect to resync".into(),
                        })))
                        .await;
                    break;
                }
            }

            // WS-level heartbeat. Either send a Ping, or if the
            // watchdog has fired (no Pong in `pong_max_silence`),
            // emit a 1011 Close and break.
            _ = ping_ticker.tick() => {
                let elapsed = last_pong
                    .lock()
                    .map(|guard| guard.elapsed())
                    .unwrap_or_else(|_| Duration::ZERO);
                if awaiting_pong && elapsed > pong_max_silence {
                    tracing::warn!(
                        conn_id = cs.conn_id,
                        elapsed_secs = elapsed.as_secs(),
                        "ws pong watchdog timeout; closing connection"
                    );
                    let _ = raw_tx
                        .send(Message::Close(Some(CloseFrame {
                            code: 1011,
                            reason: "server timeout".into(),
                        })))
                        .await;
                    break;
                }
                // Empty payload — the client just needs to round-trip it.
                if raw_tx
                    .send(Message::Ping(axum::body::Bytes::new()))
                    .await
                    .is_err()
                {
                    // Send task already gone → connection is toast.
                    break;
                }
                awaiting_pong = true;
            }

            _ = authz_ticker.tick() => {
                rt_metrics::observe_authz_epoch_recheck();
                if cs
                    .grant_expires_at
                    .is_some_and(|expires_at| expires_at <= chrono::Utc::now().timestamp())
                {
                    cs.can_edit.store(false, Ordering::Release);
                    tracing::info!(
                        conn_id = cs.conn_id,
                        user_id = %cs.user_id,
                        authorization_subject = %cs.authorization_id,
                        "live session fenced because its temporary grant expired",
                    );
                    let _ = tx
                        .send(Frame::Migrate {
                            new_url: String::new(),
                            node_id: String::new(),
                            token: String::new(),
                        })
                        .await;
                    break;
                }
                match figma_storage::authz::current_realtime_authz_epoch(
                    &state.redis,
                    cs.workspace_id,
                    cs.authorization_id,
                )
                .await
                {
                    Ok(current_epoch) => {
                        authz_recheck_failures = 0;
                        if current_epoch != cs.authz_epoch {
                            // Fail-close the hot write gate before the ordered
                            // reconnect hint enters the outbound queue.
                            cs.can_edit.store(false, Ordering::Release);
                            rt_metrics::observe_live_authz_epoch_mismatch();
                            tracing::info!(
                                conn_id = cs.conn_id,
                                user_id = %cs.user_id,
                                authorization_subject = %cs.authorization_id,
                                workspace_id = %cs.workspace_id,
                                token_authz_epoch = cs.authz_epoch,
                                current_authz_epoch = current_epoch,
                                "live session fenced by authorization epoch recheck",
                            );
                            let _ = tx
                                .send(Frame::Migrate {
                                    new_url: String::new(),
                                    node_id: String::new(),
                                    token: String::new(),
                                })
                                .await;
                            break;
                        }
                    }
                    Err(error) => {
                        authz_recheck_failures = authz_recheck_failures.saturating_add(1);
                        rt_metrics::observe_authz_epoch_recheck_failure();
                        tracing::warn!(
                            conn_id = cs.conn_id,
                            user_id = %cs.user_id,
                            failures = authz_recheck_failures,
                            failure_limit = authz_failure_limit,
                            %error,
                            "live authorization epoch recheck failed",
                        );
                        if authz_recheck_failures >= authz_failure_limit {
                            cs.can_edit.store(false, Ordering::Release);
                            rt_metrics::observe_authz_epoch_recheck_fail_closed();
                            let _ = tx
                                .send(Frame::Migrate {
                                    new_url: String::new(),
                                    node_id: String::new(),
                                    token: String::new(),
                                })
                                .await;
                            break;
                        }
                    }
                }
            }

            next = ws_rx.next() => {
                let msg = match next {
                    Some(Ok(msg)) => msg,
                    Some(Err(e)) => {
                        tracing::debug!(conn_id, error = %e, "ws recv error");
                        break;
                    }
                    None => break,
                };
                let bytes = match msg {
                    Message::Binary(b) => b,
                    Message::Close(_) => break,
                    // Pongs feed the watchdog; Pings are auto-replied
                    // to by axum so we just need to swallow them here.
                    Message::Pong(_) => {
                        if let Ok(mut guard) = last_pong.lock() {
                            *guard = Instant::now();
                        }
                        awaiting_pong = false;
                        continue;
                    }
                    Message::Ping(_) => continue,
                    Message::Text(_) => {
                        // We forbid text frames at the WS layer.
                        let _ = tx
                            .send(Frame::Error {
                                code: 4008,
                                msg: "text frames not allowed".into(),
                            })
                            .await;
                        break;
                    }
                };

                // Per-connection rate limiter — applied before frame decode so
                // an attacker spraying junk also gets capped.
                if cs.frame_limiter.check().is_err() {
                    let _ = tx
                        .send(Frame::Error {
                            code: 4029,
                            msg: "frame rate exceeded".into(),
                        })
                        .await;
                    continue;
                }

                let frame = match Frame::decode(&bytes) {
                    Ok(f) => f,
                    Err(e) => {
                        let _ = tx
                            .send(Frame::Error {
                                code: 4008,
                                msg: format!("frame decode: {e}"),
                            })
                            .await;
                        break;
                    }
                };

                if let Err(e) = dispatch(&mut cs, &state, &tx, &mut current_doc_room, frame).await {
                    // Migrated is not really an error path — the dispatch has
                    // already emitted a MIGRATE frame and just wants the
                    // connection torn down. Avoid following it with a noisy
                    // ERROR frame the client would have to ignore.
                    if !matches!(e, RealtimeError::Migrated | RealtimeError::StaticView) {
                        let _ = tx
                            .send(Frame::Error {
                                code: e.wire_code(),
                                msg: e.to_string(),
                            })
                            .await;
                    }
                    tracing::debug!(conn_id = cs.conn_id, error = %e, "frame dispatch failed");
                    break;
                }
            }
        }

        // After dispatch: if the client just opened their first subdoc,
        // publish presence and spawn the heartbeat task.
        if !cs.presence_started && !cs.subscribed.is_empty() {
            let _ = presence::touch(&state.redis, cs.doc_id, cs.user_id, cs.conn_id).await;
            let redis = state.redis.clone();
            let doc_id = cs.doc_id;
            let user_id = cs.user_id;
            let conn_id = cs.conn_id;
            heartbeat_handle = Some(tokio::spawn(async move {
                let mut ticker = tokio::time::interval(PRESENCE_HEARTBEAT);
                ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
                // Skip the immediate tick — we just touched
                // synchronously above.
                ticker.tick().await;
                loop {
                    ticker.tick().await;
                    if let Err(e) = presence::touch(&redis, doc_id, user_id, conn_id).await {
                        tracing::warn!(error = %e, "presence heartbeat failed");
                    }
                }
            }));
            cs.presence_started = true;
        }
    }

    // Disconnect cleanup: stop the heartbeat, remove presence (only if
    // we still own it — multi-tab from the same user is handled
    // correctly), and detach from every subdoc.
    if let Some(handle) = heartbeat_handle {
        handle.abort();
    }
    if cs.presence_started {
        let _ = presence::remove_if_owner(&state.redis, cs.doc_id, cs.user_id, cs.conn_id).await;
    }
    if let Some(doc_room) = current_doc_room {
        let subdocs = doc_room.subdocs.read().await;
        for page_id in &cs.subscribed {
            if let Some(sub) = subdocs.get(page_id) {
                sub.remove_subscriber(cs.conn_id).await;
            }
        }
        drop(subdocs);
        // M14.x / M16.x — drop comment + doc-event subscriptions so
        // the room's per-conn sender maps don't accumulate stale
        // entries after disconnect. `drop_comment_subscriber` is a
        // no-op if the conn never sent SUBSCRIBE_COMMENTS;
        // `drop_doc_event_subscriber` is symmetric to the auto-
        // subscribe in OPEN_DOC.
        doc_room.drop_comment_subscriber(cs.conn_id).await;
        doc_room.drop_doc_event_subscriber(cs.conn_id).await;
        if cs.session_admitted {
            doc_room.drop_session(cs.conn_id, cs.user_id).await;
        }
        // M17.x — symmetric to `subscribe_workspace_events` in
        // OPEN_DOC. Lives on `Rooms` because workspace fanout is
        // pod-wide, not doc-scoped.
        state
            .rooms
            .drop_workspace_event_subscriber(cs.workspace_id, cs.conn_id)
            .await;
    }

    drop(tx); // closes the application channel.
    drop(raw_tx); // closes the framing-level channel; send_task exits.
    let _ = send_task.await;
    tracing::info!(conn_id = cs.conn_id, "ws closed");
    Ok(())
}

async fn expect_auth(
    ws_rx: &mut WsReceiver,
    state: &AppState,
) -> Result<RealtimeClaims, RealtimeError> {
    let next = ws_rx.next().await.ok_or(RealtimeError::AuthMissing)?;
    let msg = next.map_err(|_| RealtimeError::AuthMissing)?;
    let Message::Binary(bytes) = msg else {
        return Err(RealtimeError::AuthMissing);
    };
    let frame = Frame::decode(&bytes).map_err(|e| RealtimeError::FrameDecode(e.to_string()))?;
    let Frame::Auth { jwt } = frame else {
        return Err(RealtimeError::AuthMissing);
    };
    let token = std::str::from_utf8(&jwt).map_err(|_| RealtimeError::AuthInvalid)?;
    let claims = state
        .jwt_verifier
        .verify_realtime(token)
        .map_err(|_| RealtimeError::AuthInvalid)?;
    // Reject tokens minted for a different node. Without this check, a
    // client routed (perhaps by accident) to the wrong pod could quietly
    // pin a doc here when the API intended it to land elsewhere.
    if claims.node.as_str() != state.node_id.as_ref() {
        tracing::debug!(
            token_node = %claims.node,
            our_node = %state.node_id,
            "AUTH rejected: token issued for a different realtime node"
        );
        return Err(RealtimeError::AuthInvalid);
    }
    let user_id = Uuid::parse_str(&claims.sub).map_err(|_| RealtimeError::AuthInvalid)?;
    let authorization_id =
        Uuid::parse_str(claims.authorization_subject()).map_err(|_| RealtimeError::AuthInvalid)?;
    let workspace_id = Uuid::parse_str(&claims.ws).map_err(|_| RealtimeError::AuthInvalid)?;
    if claims
        .grant_exp
        .is_some_and(|expires_at| expires_at <= chrono::Utc::now().timestamp())
    {
        tracing::info!(
            %user_id,
            authorization_subject = %authorization_id,
            %workspace_id,
            "AUTH rejected: temporary grant expired",
        );
        return Err(RealtimeError::AuthInvalid);
    }
    let current_authz_epoch = figma_storage::authz::current_realtime_authz_epoch(
        &state.redis,
        workspace_id,
        authorization_id,
    )
    .await
    .map_err(|error| RealtimeError::Storage(error.to_string()))?;
    if claims.authz_epoch != current_authz_epoch {
        tracing::info!(
            %user_id,
            authorization_subject = %authorization_id,
            %workspace_id,
            token_authz_epoch = claims.authz_epoch,
            current_authz_epoch,
            "AUTH rejected: stale realtime authorization epoch",
        );
        rt_metrics::observe_authz_epoch_mismatch();
        return Err(RealtimeError::AuthInvalid);
    }
    Ok(claims)
}

#[allow(clippy::too_many_lines)]
async fn dispatch(
    cs: &mut ConnState,
    state: &AppState,
    tx: &mpsc::Sender<Frame>,
    current_doc_room: &mut Option<Arc<crate::rooms::DocRoom>>,
    frame: Frame,
) -> Result<(), RealtimeError> {
    rt_metrics::observe_frame(frame_kind(&frame));
    match frame {
        Frame::Auth { .. } => {
            // Re-auth on an established connection is an error in MVP.
            return Err(RealtimeError::AuthMissing);
        }
        Frame::OpenDoc { doc_id } => {
            if doc_id != cs.doc_id {
                return Err(RealtimeError::DocMismatch);
            }
            // Drain short-circuit: if we're shutting down, never
            // claim ownership for a new doc. The client gets a
            // MIGRATE with empty fields and reconnects via the API,
            // which has already removed us from the alive set
            // (deregister_node ran first in the drain sequence).
            if state.draining.load(Ordering::Acquire) {
                tracing::info!(
                    doc = %doc_id,
                    "OPEN_DOC rejected: pod is draining; emitting MIGRATE"
                );
                let _ = tx
                    .send(Frame::Migrate {
                        new_url: String::new(),
                        node_id: String::new(),
                        token: String::new(),
                    })
                    .await;
                return Err(RealtimeError::Migrated);
            }
            // Routing handshake: try to claim ownership of this doc for
            // our node. If a different pod already owns it, emit MIGRATE
            // and break the connection — the client re-mints a session
            // from the API and reconnects to the owning pod.
            let outcome = claim_owner(&state.redis, doc_id, &state.node_id, &state.pool)
                .await
                .map_err(|e| RealtimeError::Storage(e.to_string()))?;
            let (record, confirmed_at) = match outcome {
                ClaimOutcome::Claimed {
                    record,
                    confirmed_at,
                }
                | ClaimOutcome::AlreadyMine {
                    record,
                    confirmed_at,
                } => (record, confirmed_at),
                ClaimOutcome::ForeignOwner(owner) => {
                    let new_url = state
                        .node_urls
                        .get(&owner.node_id)
                        .cloned()
                        .unwrap_or_default();
                    tracing::info!(
                        doc = %doc_id,
                        owner = %owner.node_id,
                        new_url = %new_url,
                        "OPEN_DOC routed to foreign owner; emitting MIGRATE"
                    );
                    let _ = tx
                        .send(Frame::Migrate {
                            new_url,
                            node_id: owner.node_id,
                            token: String::new(),
                        })
                        .await;
                    return Err(RealtimeError::Migrated);
                }
            };
            state
                .rooms
                .register_ownership_confirmed_at(doc_id, record, confirmed_at)
                .await;
            let room = state.rooms.open_doc(doc_id, cs.workspace_id).await?;
            let admission = room.admit_session(cs.conn_id, cs.user_id, &cs.role).await;
            // Publish cleanup ownership before any fallible revision read.
            // Otherwise a PostgreSQL error after admission (or the intentional
            // StaticView return below) can strand this conn in the room's
            // participant/doc-event registries because the outer disconnect
            // path still sees `current_doc_room = None`.
            cs.session_admitted = admission.registered;
            *current_doc_room = Some(room.clone());
            // Subscribe before sampling the durable revision. This ordering
            // closes the session-mint/open-doc race: a baseline replacement
            // committed before the query is reflected in SESSION_STATUS, and
            // one committed afterward reaches this already-subscribed socket.
            room.subscribe_doc_events(cs.conn_id, tx.clone(), cs.slow_consumer.clone())
                .await;
            let document_revision = state
                .store
                .collaboration_revision(doc_id)
                .await
                .map_err(|error| RealtimeError::Storage(error.to_string()))?;
            let _ = tx
                .send(Frame::SessionStatus {
                    mode: admission.mode.as_str().to_owned(),
                    role: cs.role.clone(),
                    reason: admission.reason.to_owned(),
                    participants: u16::try_from(admission.participants).unwrap_or(u16::MAX),
                    editors: u16::try_from(admission.editors).unwrap_or(u16::MAX),
                    document_revision: u64::try_from(document_revision).unwrap_or_default(),
                })
                .await;
            if admission.registered {
                room.publish_cursor_visibility(Some(cs.conn_id)).await;
            }
            if admission.mode == SessionMode::Static {
                return Err(RealtimeError::StaticView);
            }
            cs.can_edit
                .store(admission.mode == SessionMode::Edit, Ordering::Release);
            // M16.x — auto-register this connection for doc lifecycle
            // events (trashed / restored / purged). Every viewer needs
            // to hear about purge so it can redirect; trash so it can
            // toast. No opt-in frame because the volume is negligible
            // (one event per doc-lifecycle transition).
            // M17.x — and for workspace-membership events. The
            // workspace_id was validated in the AUTH JWT claims so no
            // SQL lookup is needed: we already know which workspace
            // this doc belongs to (the API would have rejected a
            // token-doc mismatch when minting the session token).
            state
                .rooms
                .subscribe_workspace_events(
                    cs.workspace_id,
                    cs.doc_id,
                    cs.user_id,
                    cs.authorization_id,
                    cs.conn_id,
                    cs.can_edit.clone(),
                    tx.clone(),
                    cs.slow_consumer.clone(),
                )
                .await;
        }
        Frame::OpenSubdoc {
            doc_id,
            subdoc_guid,
            state_vector,
        } => {
            if doc_id != cs.doc_id {
                return Err(RealtimeError::DocMismatch);
            }
            if current_doc_room.is_none() {
                return Err(RealtimeError::DocNotOpened);
            }
            // Per-user cold-load rate limit. The peek is racy on
            // purpose — a concurrent open could load between the check
            // and our open_subdoc call. In that case we charge a token
            // for what turns out to be a warm reopen; the cap is
            // generous enough (default 20 cap, 10/s refill) that this
            // never affects healthy clients.
            if !state
                .rooms
                .subdoc_already_loaded(doc_id, &subdoc_guid)
                .await
            {
                let key = format!("rl:open:u:{}", cs.authorization_id);
                match try_take_token(
                    &state.redis,
                    &key,
                    state.rate_limits.open_capacity,
                    state.rate_limits.open_refill_per_sec,
                    1,
                    state.rate_limits.open_ttl_secs,
                )
                .await
                {
                    Ok(RateLimitOutcome::Allowed) => {}
                    Ok(RateLimitOutcome::Denied { retry_after_ms }) => {
                        tracing::debug!(
                            user = %cs.user_id,
                            retry_after_ms,
                            "OPEN_SUBDOC cold-load rate-limited"
                        );
                        return Err(RealtimeError::RateLimited("open_subdoc cold-load"));
                    }
                    Err(e) => {
                        // Fail open: a Redis hiccup must not block edits.
                        tracing::warn!(
                            error = %e,
                            user = %cs.user_id,
                            "rate-limit redis error on cold-load; failing open"
                        );
                    }
                }
            }

            let sub = state
                .rooms
                .open_subdoc(state.store.as_ref(), doc_id, cs.workspace_id, &subdoc_guid)
                .await?;
            sub.add_subscriber_with_signal(cs.conn_id, tx.clone(), cs.slow_consumer.clone())
                .await;
            cs.subscribed.insert(subdoc_guid.clone());

            // Catch-up: encode only what the client doesn't already
            // have. The state_vector is decoded defensively — a
            // missing / malformed value degrades to "send the full
            // state" instead of failing the OPEN_SUBDOC.
            //
            // This is the path a MIGRATEd client walks when it
            // reconnects to the new owner with its locally-saved SV
            // — without it, large docs would re-send their entire
            // state on every reconnect.
            let client_sv = decode_state_vector(&state_vector);
            let merged_update = {
                use yrs::{ReadTxn, Transact};
                let doc = sub.doc.lock().await;
                let txn = doc.transact();
                let server_sv = txn.state_vector();
                if client_sv == server_sv {
                    // Fast path: nothing to send. We still emit the
                    // frame so the client gets a deterministic
                    // "your OPEN_SUBDOC completed" signal.
                    Vec::new()
                } else {
                    txn.encode_state_as_update_v2(&client_sv)
                }
            };
            let _ = tx
                .send(Frame::SyncUpdateBatch {
                    doc_id,
                    subdoc_guid: subdoc_guid.clone(),
                    merged_update: merged_update.into(),
                })
                .await;
        }
        Frame::CloseSubdoc {
            doc_id: _,
            subdoc_guid,
        } => {
            if let Some(doc_room) = current_doc_room.as_ref() {
                if let Some(sub) = doc_room.subdocs.read().await.get(&subdoc_guid).cloned() {
                    sub.remove_subscriber(cs.conn_id).await;
                }
            }
            cs.subscribed.remove(&subdoc_guid);
        }
        Frame::SyncUpdate {
            doc_id,
            subdoc_guid,
            update,
            client_seq,
        } => {
            if !cs.can_edit.load(Ordering::Acquire) {
                return Err(RealtimeError::PermissionDenied);
            }
            // 1. Cheap per-connection in-process cap (catches a single
            //    runaway tab without paying for a Redis round-trip).
            let update_rate_cost = sync_update_rate_cost(update.len());
            for _ in 0..update_rate_cost {
                if cs.update_limiter.check().is_err() {
                    return Err(RealtimeError::RateLimited("update bytes per second"));
                }
            }
            // 2. Cross-pod per-user cap. The in-process limiter is
            //    per-connection — a user with multiple tabs could
            //    otherwise multiply their effective rate by tab count.
            //    Fail open on Redis errors so a transient hiccup
            //    never blocks writes.
            let key = format!("rl:sync:u:{}", cs.authorization_id);
            match try_take_token(
                &state.redis,
                &key,
                state.rate_limits.sync_capacity,
                state.rate_limits.sync_refill_per_sec,
                update_rate_cost,
                state.rate_limits.sync_ttl_secs,
            )
            .await
            {
                Ok(RateLimitOutcome::Allowed) => {}
                Ok(RateLimitOutcome::Denied { retry_after_ms }) => {
                    tracing::debug!(
                        user = %cs.user_id,
                        retry_after_ms,
                        "SYNC_UPDATE user-wide rate-limited"
                    );
                    return Err(RealtimeError::RateLimited("user-wide sync rate"));
                }
                Err(e) => {
                    tracing::warn!(
                        error = %e,
                        user = %cs.user_id,
                        "rate-limit redis error on sync; failing open"
                    );
                }
            }
            if !cs.subscribed.contains(&subdoc_guid) {
                return Err(RealtimeError::SubdocNotOpened);
            }
            let sub = resolve_subdoc(current_doc_room.as_ref(), &subdoc_guid)
                .await
                .ok_or(RealtimeError::SubdocNotOpened)?;
            // Use the connection id as a stable, pod-local client_id for
            // idempotency keys. (When tokens carry their own client_id,
            // wire that through instead.)
            let client_id: i64 = i64::try_from(cs.conn_id).unwrap_or(i64::MAX);
            let batch_seq = sub
                .apply_and_broadcast(
                    state.store.as_ref(),
                    cs.conn_id,
                    client_id,
                    client_seq,
                    &update,
                )
                .await?;
            // ACK after PG flush completes.
            let _ = tx
                .send(Frame::AckSeq {
                    doc_id,
                    subdoc_guid,
                    client_id: u64::try_from(client_id).unwrap_or(0),
                    client_seq,
                    batch_seq: u64::try_from(batch_seq).unwrap_or(0),
                })
                .await;
        }
        Frame::Awareness {
            doc_id,
            subdoc_guid,
            awareness_state,
        } => {
            if doc_id != cs.doc_id {
                return Err(RealtimeError::DocMismatch);
            }
            if !cs.subscribed.contains(&subdoc_guid) {
                return Err(RealtimeError::SubdocNotOpened);
            }
            if let Some(room) = current_doc_room.as_ref() {
                if let Some(target) = cursor_observation_target(&awareness_state) {
                    room.set_cursor_observation(cs.conn_id, cs.user_id, target)
                        .await;
                }
            }
            if let Some(sub) = resolve_subdoc(current_doc_room.as_ref(), &subdoc_guid).await {
                sub.enqueue_awareness(cs.conn_id, awareness_state).await;
            }
        }
        Frame::SubscribeAwareness {
            doc_id: _,
            subdoc_guid,
            max_others,
        } => {
            // Honor the per-recipient cap on awareness fan-out so
            // mobile clients can opt into a smaller set of peers.
            if let Some(sub) = resolve_subdoc(current_doc_room.as_ref(), &subdoc_guid).await {
                sub.set_awareness_max(cs.conn_id, max_others).await;
            }
        }
        Frame::Pong => {
            // No-op.
        }
        Frame::Ping => {
            let _ = tx.send(Frame::Pong).await;
        }
        Frame::Close { .. } => return Err(RealtimeError::AuthMissing), // forces shutdown
        Frame::SubscribeComments { doc_id } => {
            // Tag this connection as wanting live comment events for
            // the open doc. The NATS bridge (started at pod boot)
            // forwards `events.comments.{doc_id}` messages back to
            // every subscribed connection in this room.
            if doc_id == cs.doc_id {
                if let Some(room) = current_doc_room.as_ref() {
                    room.subscribe_comments(cs.conn_id, tx.clone(), cs.slow_consumer.clone())
                        .await;
                }
            }
        }
        Frame::SyncUpdateBatch { .. }
        | Frame::AckSeq { .. }
        | Frame::Error { .. }
        | Frame::Migrate { .. }
        | Frame::CommentEvent { .. }
        | Frame::DocEvent { .. }
        | Frame::MemberEvent { .. }
        | Frame::SessionStatus { .. } => {
            // Server-emitted frames clients should not be sending up.
            // CommentEvent / DocEvent / MemberEvent are server-
            // broadcast only — clients receive but never send (writes
            // go through the REST API).
            return Err(RealtimeError::FrameDecode(
                "frame type not accepted from client".into(),
            ));
        }
    }
    Ok(())
}

async fn resolve_subdoc(
    doc_room: Option<&Arc<crate::rooms::DocRoom>>,
    subdoc_guid: &str,
) -> Option<Arc<PageSubdocRoom>> {
    let map = doc_room?.subdocs.read().await;
    map.get(subdoc_guid).cloned()
}

/// Decode the bytes the client supplied in `OPEN_SUBDOC.state_vector`
/// into a `yrs::StateVector`. The value is **only** used to compute
/// the catch-up diff via `encode_state_as_update_v2(&client_sv)` —
/// we never store it, never trust it for anything else.
///
/// Graceful fallbacks:
/// - Empty bytes → default (empty) SV → server sends full state.
/// - v2 decode succeeds → use it.
/// - v2 fails, v1 decode succeeds → use it (yjs JS clients emit v1).
/// - both decoders fail or *panic* → default SV (full state), logged.
///
/// We try v2 first because the rest of our wire format is v2, but
/// accept v1 so a yjs-only client can still resume cheaply.
///
/// **Panic safety:** yrs 0.21 can panic (index-out-of-bounds) on
/// malformed varints rather than returning `Err`, so each decoder
/// call is wrapped in `catch_unwind`. The decoder is pure-data
/// (no shared mutable state) so the assertion of unwind-safety is
/// sound.
fn decode_state_vector(bytes: &[u8]) -> yrs::StateVector {
    use yrs::StateVector;
    if bytes.is_empty() {
        return StateVector::default();
    }
    if let Some(sv) = safe_decode_sv(bytes, true) {
        return sv;
    }
    if let Some(sv) = safe_decode_sv(bytes, false) {
        return sv;
    }
    tracing::debug!(
        bytes = bytes.len(),
        "malformed state_vector in OPEN_SUBDOC; falling back to full state"
    );
    StateVector::default()
}

fn safe_decode_sv(bytes: &[u8], v2: bool) -> Option<yrs::StateVector> {
    use yrs::updates::decoder::Decode;
    use yrs::StateVector;
    let bytes_owned = bytes.to_vec();
    std::panic::catch_unwind(std::panic::AssertUnwindSafe(move || {
        if v2 {
            StateVector::decode_v2(&bytes_owned).ok()
        } else {
            StateVector::decode_v1(&bytes_owned).ok()
        }
    }))
    .ok()
    .flatten()
}

#[cfg(test)]
mod tests {
    use super::{
        cursor_observation_target, decode_state_vector, sync_update_rate_cost,
        MAX_INBOUND_WS_MESSAGE_BYTES,
    };
    use bytes::Bytes;
    use figma_protocol::realtime::{Frame, MAX_UPDATE_BYTES};
    use uuid::Uuid;
    use yrs::updates::encoder::Encode;
    use yrs::{ReadTxn, StateVector, Text, Transact, WriteTxn};

    #[test]
    fn empty_bytes_yield_default_sv() {
        let sv = decode_state_vector(b"");
        assert_eq!(sv, StateVector::default());
    }

    #[test]
    fn malformed_bytes_fall_back_to_default_sv() {
        // Random junk that's not a valid SV in either format.
        let sv = decode_state_vector(&[0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF]);
        assert_eq!(sv, StateVector::default());
    }

    #[test]
    fn v1_encoded_sv_decodes_successfully() {
        let doc = yrs::Doc::new();
        {
            let mut txn = doc.transact_mut();
            let text = txn.get_or_insert_text("text");
            text.insert(&mut txn, 0, "hello");
        }
        let server_sv = doc.transact().state_vector();
        let bytes = server_sv.encode_v1();
        let decoded = decode_state_vector(&bytes);
        assert_eq!(decoded, server_sv);
    }

    #[test]
    fn v2_encoded_sv_decodes_successfully() {
        let doc = yrs::Doc::new();
        {
            let mut txn = doc.transact_mut();
            let text = txn.get_or_insert_text("text");
            text.insert(&mut txn, 0, "hello");
        }
        let server_sv = doc.transact().state_vector();
        let bytes = server_sv.encode_v2();
        let decoded = decode_state_vector(&bytes);
        assert_eq!(decoded, server_sv);
    }

    #[test]
    fn cursor_observation_metadata_is_optional_and_uuid_bound() {
        let target = Uuid::now_v7();
        let followed = format!(r#"{{"from":"peer","observed_user_id":"{target}"}}"#);
        assert_eq!(
            cursor_observation_target(followed.as_bytes()),
            Some(Some(target))
        );
        assert_eq!(
            cursor_observation_target(br#"{"from":"peer","observed_user_id":null}"#),
            Some(None)
        );
        assert_eq!(cursor_observation_target(br#"{"from":"peer"}"#), None);
        assert_eq!(
            cursor_observation_target(br#"{"observed_user_id":"not-a-uuid"}"#),
            None
        );
        assert_eq!(cursor_observation_target(&[0xff, 0x00]), None);
    }

    #[test]
    fn websocket_envelope_accepts_the_largest_protocol_update() {
        let frame = Frame::SyncUpdate {
            doc_id: Uuid::nil(),
            subdoc_guid: "page-1".into(),
            update: Bytes::from(vec![0u8; MAX_UPDATE_BYTES]),
            client_seq: 1,
        };
        assert!(frame.encode().len() <= MAX_INBOUND_WS_MESSAGE_BYTES);
    }

    #[test]
    fn large_updates_consume_rate_budget_by_legacy_chunk_equivalents() {
        assert_eq!(sync_update_rate_cost(0), 1);
        assert_eq!(sync_update_rate_cost(256 * 1024), 1);
        assert_eq!(sync_update_rate_cost(256 * 1024 + 1), 2);
        assert_eq!(sync_update_rate_cost(MAX_UPDATE_BYTES), 32);
    }
}
