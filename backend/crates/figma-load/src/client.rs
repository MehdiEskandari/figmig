//! Single-client WebSocket driver.
//!
//! Each spawned task gets its own `ClientHandle`. The struct owns
//! the Y.Doc used to produce realistic update bytes, the local
//! `clientID`/`clientSeq` counters used in SYNC_UPDATE frames,
//! and the pending-ack map keyed by `clientSeq` so we can match
//! ACK_SEQ back to the send timestamp for latency measurement.
//!
//! The client lifecycle is deliberately tight:
//!   1. `connect()` — mints a token, opens the WebSocket, ships
//!      AUTH → OPEN_DOC → OPEN_SUBDOC. Returns once the server
//!      acks OPEN_SUBDOC with the initial `SYNC_UPDATE_BATCH`.
//!   2. `run_edit_loop()` — sends a SYNC_UPDATE every
//!      `edit_interval` and an AWARENESS every
//!      `awareness_interval` until the shared deadline elapses.
//!      Background task consumes inbound frames and times each
//!      ACK_SEQ against the send map.
//!   3. `shutdown()` — closes the socket cleanly (1000) so the
//!      pod sees a graceful disconnect, not a TCP reset.
//!
//! Failure modes are turned into observable counters rather than
//! `?`-bubbled errors: a load harness that aborts on the first
//! bad frame isn't useful for percentile collection. The summary
//! report includes per-client `frames_dropped` / `ack_timeouts`
//! so a regression in the protocol path shows up in the JSON
//! output instead of being lost as a stderr stack trace.

use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use anyhow::{anyhow, Context};
use figma_auth::JwtIssuer;
use figma_protocol::realtime::Frame;
use futures::stream::StreamExt;
use futures::SinkExt;
use serde::Serialize;
use tokio::sync::{Mutex, Notify};
use tokio_tungstenite::tungstenite::Message;
use uuid::Uuid;
use yrs::updates::encoder::Encode;
use yrs::{Doc, ReadTxn, Text, Transact, WriteTxn};

use crate::config::LoadConfig;
use crate::stats::LatencyTracker;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum PendingKind {
    Edit,
    FullStateReplay,
}

#[derive(Debug, Clone, Copy)]
struct PendingAck {
    sent_at: Instant,
    kind: PendingKind,
}

#[derive(Debug, Clone)]
struct MigrationInstruction {
    new_url: String,
    node_id: String,
    token: String,
}

#[derive(Debug)]
struct ConnectionOutcome {
    migration: Option<MigrationInstruction>,
}

/// State carried by one load-test client across `connect` →
/// `run_edit_loop` → `shutdown`.
pub struct ClientHandle {
    /// 1-based for log readability. Not used in any protocol field.
    pub idx: usize,
    /// Pinned for the lifetime of this client; the `sub` claim
    /// of the realtime token is this UUID.
    pub user_id: Uuid,
    /// Local Y.Doc — every edit applies a small text insertion,
    /// the resulting `encode_update_v2` bytes ride the SYNC_UPDATE
    /// frame.
    doc: Doc,
    /// Per-client wallclock anchor. Set when `run_client` starts;
    /// the report serializes "time since start" instead of absolute
    /// `Instant` (which can't cross process boundaries).
    started: Instant,
    /// Maps `clientSeq` (u32 wire field) to the instant the
    /// SYNC_UPDATE was sent. The reader task pops entries when
    /// ACK_SEQ lands and records the elapsed time.
    pending_acks: Arc<Mutex<HashMap<u32, PendingAck>>>,
    /// Monotonic per-client sequence for SYNC_UPDATE.
    seq: AtomicU64,
    /// In-process counters that surface in the per-client report.
    frames_dropped: Arc<AtomicU64>,
    ack_timeouts: Arc<AtomicU64>,
    acks_received: Arc<AtomicU64>,
    acks_interrupted_by_migrate: Arc<AtomicU64>,
    replay_updates_sent: Arc<AtomicU64>,
    replay_acks_received: Arc<AtomicU64>,
    replay_ack_timeouts: Arc<AtomicU64>,
    replays_interrupted_by_migrate: Arc<AtomicU64>,
    edits_sent: Arc<AtomicU64>,
    awareness_sent: Arc<AtomicU64>,
    /// 0 unknown/legacy, 1 edit, 2 view, 3 static. Populated from
    /// the mandatory SESSION_STATUS frame.
    session_mode: Arc<AtomicU64>,
    /// `started.elapsed()` (ms) at the moment the reader task
    /// observed a `Frame::Migrate`. `0` while still unset (used as
    /// a sentinel — the value can't legitimately be 0 because the
    /// MIGRATE can't arrive before the handshake completes).
    migrate_observed_ms: Arc<AtomicU64>,
    connection_migrate_observed_ms: Arc<AtomicU64>,
    migrations_observed: Arc<AtomicU64>,
    reconnects_completed: Arc<AtomicU64>,
}

/// Snapshot returned by `ClientHandle::report` after the run.
#[derive(Debug, Clone, Serialize)]
pub struct ClientRunReport {
    pub idx: usize,
    pub user_id: Uuid,
    pub edits_sent: u64,
    pub awareness_sent: u64,
    pub frames_dropped: u64,
    pub ack_timeouts: u64,
    /// Successfully matched ACK_SEQ frames. Duplicate or unknown ACKs do not
    /// increment this count, so per-client edit accounting stays exact.
    pub acks_received: u64,
    /// Updates that were in flight when a deliberate MIGRATE
    /// interrupted the connection. These are not ACK timeouts:
    /// a production client carries them through its durable outbox
    /// and replays them after reconnecting to the replacement pod.
    pub acks_interrupted_by_migrate: u64,
    /// Full-state Yjs updates emitted after a rolling handoff to cover every
    /// pre-migration local edit, including writes whose ACK was interrupted.
    pub replay_updates_sent: u64,
    pub replay_acks_received: u64,
    pub replay_ack_timeouts: u64,
    pub replays_interrupted_by_migrate: u64,
    pub migrations_observed: u64,
    pub reconnects_completed: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub session_mode: Option<String>,
    /// Milliseconds from `run_client` start to the first
    /// `Frame::Migrate` this client observed. `None` if the
    /// client never saw a MIGRATE (the happy path on a healthy
    /// pod). Surfaces in chaos scenarios where the test
    /// deliberately drains the pod.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub migrate_observed_ms: Option<u64>,
}

impl ClientHandle {
    #[must_use]
    pub fn new(idx: usize) -> Self {
        Self {
            idx,
            user_id: Uuid::new_v4(),
            doc: Doc::new(),
            started: Instant::now(),
            pending_acks: Arc::new(Mutex::new(HashMap::new())),
            seq: AtomicU64::new(1),
            frames_dropped: Arc::new(AtomicU64::new(0)),
            ack_timeouts: Arc::new(AtomicU64::new(0)),
            acks_received: Arc::new(AtomicU64::new(0)),
            acks_interrupted_by_migrate: Arc::new(AtomicU64::new(0)),
            replay_updates_sent: Arc::new(AtomicU64::new(0)),
            replay_acks_received: Arc::new(AtomicU64::new(0)),
            replay_ack_timeouts: Arc::new(AtomicU64::new(0)),
            replays_interrupted_by_migrate: Arc::new(AtomicU64::new(0)),
            edits_sent: Arc::new(AtomicU64::new(0)),
            awareness_sent: Arc::new(AtomicU64::new(0)),
            session_mode: Arc::new(AtomicU64::new(0)),
            migrate_observed_ms: Arc::new(AtomicU64::new(0)),
            connection_migrate_observed_ms: Arc::new(AtomicU64::new(0)),
            migrations_observed: Arc::new(AtomicU64::new(0)),
            reconnects_completed: Arc::new(AtomicU64::new(0)),
        }
    }

    #[must_use]
    pub fn report(&self) -> ClientRunReport {
        // `0` is the sentinel for "never observed" — see the
        // field doc on `ClientHandle`. The MIGRATE frame can't
        // legitimately fire at exactly 0 ms because the handshake
        // takes at least one round-trip.
        let migrate_ms = self.migrate_observed_ms.load(Ordering::Acquire);
        let migrate_observed_ms = if migrate_ms == 0 {
            None
        } else {
            Some(migrate_ms)
        };
        let session_mode = match self.session_mode.load(Ordering::Acquire) {
            1 => Some("edit".to_owned()),
            2 => Some("view".to_owned()),
            3 => Some("static".to_owned()),
            _ => None,
        };
        ClientRunReport {
            idx: self.idx,
            user_id: self.user_id,
            edits_sent: self.edits_sent.load(Ordering::Acquire),
            awareness_sent: self.awareness_sent.load(Ordering::Acquire),
            frames_dropped: self.frames_dropped.load(Ordering::Acquire),
            ack_timeouts: self.ack_timeouts.load(Ordering::Acquire),
            acks_received: self.acks_received.load(Ordering::Acquire),
            acks_interrupted_by_migrate: self.acks_interrupted_by_migrate.load(Ordering::Acquire),
            replay_updates_sent: self.replay_updates_sent.load(Ordering::Acquire),
            replay_acks_received: self.replay_acks_received.load(Ordering::Acquire),
            replay_ack_timeouts: self.replay_ack_timeouts.load(Ordering::Acquire),
            replays_interrupted_by_migrate: self
                .replays_interrupted_by_migrate
                .load(Ordering::Acquire),
            migrations_observed: self.migrations_observed.load(Ordering::Acquire),
            reconnects_completed: self.reconnects_completed.load(Ordering::Acquire),
            session_mode,
            migrate_observed_ms,
        }
    }
}

/// Mint a realtime token for this client. Same signature as
/// `figma_api::documents::create_realtime_session` produces in
/// production — the realtime pod's `JwtVerifier` doesn't care
/// which signer constructed the JWT, only that it was signed
/// with the matching private key.
pub fn mint_token(cfg: &LoadConfig, client: &ClientHandle) -> anyhow::Result<String> {
    mint_token_for_node(cfg, client, &cfg.realtime_node_id)
}

fn mint_token_for_node(
    cfg: &LoadConfig,
    client: &ClientHandle,
    node_id: &str,
) -> anyhow::Result<String> {
    let issuer = JwtIssuer::from_pem(
        &cfg.jwt_private_pem,
        cfg.jwt_issuer.clone(),
        cfg.realtime_audience.clone(),
        chrono::Duration::from_std(cfg.token_ttl).context("token ttl")?,
    )
    .context("build JwtIssuer")?;
    issuer.issue_realtime(
        client.user_id,
        cfg.doc_id,
        cfg.workspace_id,
        "editor",
        node_id,
        &cfg.realtime_audience,
        chrono::Duration::from_std(cfg.token_ttl).context("token ttl")?,
    )
}

/// Drive the full client lifecycle in one async fn. Returns the
/// per-client report so the scenario can roll it up.
///
/// On any I/O error the function returns the report it has so
/// far — a half-completed client is data, not a wash.
pub async fn run_client(
    cfg: Arc<LoadConfig>,
    client: ClientHandle,
    deadline: Instant,
    sync_latency: Arc<LatencyTracker>,
    handshake_latency: Arc<LatencyTracker>,
) -> ClientRunReport {
    let started = Instant::now();
    match drive_client(
        cfg.clone(),
        &client,
        deadline,
        sync_latency.clone(),
        sync_latency,
        handshake_latency,
        false,
        None,
    )
    .await
    {
        Ok(_) => {}
        Err(err) => {
            tracing::warn!(
                client = client.idx,
                error = %err,
                error_chain = ?err,
                elapsed_ms = started.elapsed().as_millis(),
                "client terminated with error"
            );
            client.frames_dropped.fetch_add(1, Ordering::Release);
        }
    }
    client.report()
}

/// Rolling-deployment client: retain the local Y.Doc, reconnect after MIGRATE,
/// publish a full-state replay, then continue editing until the shared
/// deadline. The configured migration endpoint is the safe fallback for drain
/// frames that intentionally leave `new_url`/`node_id` empty so production
/// clients re-route through their session service.
pub async fn run_rolling_client(
    cfg: Arc<LoadConfig>,
    client: ClientHandle,
    deadline: Instant,
    sync_latency: Arc<LatencyTracker>,
    replay_latency: Arc<LatencyTracker>,
    initial_handshake_latency: Arc<LatencyTracker>,
    reconnect_handshake_latency: Arc<LatencyTracker>,
) -> ClientRunReport {
    let started = Instant::now();
    let mut active_cfg = (*cfg).clone();
    let mut replay_after_handshake = false;
    let mut token_override: Option<String> = None;
    let mut reconnect_attempts = 0usize;

    loop {
        let was_reconnect = replay_after_handshake;
        let handshake_bucket = if was_reconnect {
            reconnect_handshake_latency.clone()
        } else {
            initial_handshake_latency.clone()
        };
        let outcome = match drive_client(
            Arc::new(active_cfg.clone()),
            &client,
            deadline,
            sync_latency.clone(),
            replay_latency.clone(),
            handshake_bucket,
            replay_after_handshake,
            token_override.take(),
        )
        .await
        {
            Ok(outcome) => outcome,
            Err(err) => {
                tracing::warn!(
                    client = client.idx,
                    error = %err,
                    error_chain = ?err,
                    elapsed_ms = started.elapsed().as_millis(),
                    "rolling client terminated with error"
                );
                client.frames_dropped.fetch_add(1, Ordering::Release);
                break;
            }
        };
        if was_reconnect {
            client.reconnects_completed.fetch_add(1, Ordering::Release);
        }
        let Some(migration) = outcome.migration else {
            break;
        };
        if reconnect_attempts >= cfg.max_migrations_per_client {
            tracing::warn!(
                client = client.idx,
                limit = cfg.max_migrations_per_client,
                "rolling client reached migration limit"
            );
            break;
        }

        let next_url = if migration.new_url.is_empty() {
            cfg.migration_realtime_ws_url.clone()
        } else {
            Some(migration.new_url)
        };
        let next_node = if migration.node_id.is_empty() {
            cfg.migration_realtime_node_id.clone()
        } else {
            Some(migration.node_id)
        };
        let (Some(next_url), Some(next_node)) = (next_url, next_node) else {
            tracing::warn!(
                client = client.idx,
                "MIGRATE omitted a route and no configured migration fallback exists"
            );
            client.frames_dropped.fetch_add(1, Ordering::Release);
            break;
        };
        active_cfg.realtime_ws_url = next_url;
        active_cfg.realtime_node_id = next_node;
        token_override = (!migration.token.is_empty()).then_some(migration.token);
        replay_after_handshake = true;
        reconnect_attempts += 1;
    }

    client.report()
}

/// The unhappy-path-bubbling guts of `run_client`. Pulled out so
/// the wrapper can swallow errors after they've been logged.
#[allow(clippy::too_many_lines)]
async fn drive_client(
    cfg: Arc<LoadConfig>,
    client: &ClientHandle,
    deadline: Instant,
    sync_latency: Arc<LatencyTracker>,
    replay_latency: Arc<LatencyTracker>,
    handshake_latency: Arc<LatencyTracker>,
    replay_after_handshake: bool,
    token_override: Option<String>,
) -> anyhow::Result<ConnectionOutcome> {
    client
        .connection_migrate_observed_ms
        .store(0, Ordering::Release);
    let token = match token_override {
        Some(token) => token,
        None => mint_token(&cfg, client).context("mint token")?,
    };
    let handshake_started = Instant::now();
    let (ws, _) = tokio_tungstenite::connect_async(&cfg.realtime_ws_url)
        .await
        .with_context(|| format!("connect {}", cfg.realtime_ws_url))?;
    let (mut ws_tx, mut ws_rx) = ws.split();

    // ── Send AUTH ────────────────────────────────────────────────
    let auth = Frame::Auth {
        jwt: token.into_bytes().into(),
    }
    .encode();
    ws_tx
        .send(Message::Binary(auth))
        .await
        .context("send AUTH")?;

    // ── Send OPEN_DOC ────────────────────────────────────────────
    let open_doc = Frame::OpenDoc { doc_id: cfg.doc_id }.encode();
    ws_tx
        .send(Message::Binary(open_doc))
        .await
        .context("send OPEN_DOC")?;

    // ── Send OPEN_SUBDOC with the local doc's state vector ──────
    let state_vector: bytes::Bytes = {
        let txn = client.doc.transact();
        txn.state_vector().encode_v1().into()
    };
    let open_subdoc = Frame::OpenSubdoc {
        doc_id: cfg.doc_id,
        subdoc_guid: cfg.subdoc_guid.clone(),
        state_vector,
    }
    .encode();
    ws_tx
        .send(Message::Binary(open_subdoc))
        .await
        .context("send OPEN_SUBDOC")?;

    // ── Wait for initial SYNC_UPDATE_BATCH that flips us to READY ─
    // The realtime pod replies to OPEN_SUBDOC with an initial
    // `SYNC_UPDATE_BATCH` carrying the existing state (may be
    // empty for a fresh doc). Treat this as the handshake-done
    // signal and record handshake latency.
    let handshake_timeout = Duration::from_secs(10);
    let handshake_deadline = Instant::now() + handshake_timeout;
    let mut handshake_done = false;
    while !handshake_done {
        if Instant::now() >= handshake_deadline {
            anyhow::bail!("handshake timed out after {handshake_timeout:?}");
        }
        let msg = match tokio::time::timeout(handshake_timeout, ws_rx.next()).await {
            Ok(Some(Ok(m))) => m,
            Ok(Some(Err(e))) => return Err(anyhow!("ws recv during handshake: {e}")),
            Ok(None) => anyhow::bail!("ws closed during handshake"),
            Err(_) => anyhow::bail!("ws recv timed out during handshake"),
        };
        if let Message::Binary(bytes) = msg {
            let frame = Frame::decode(&bytes).context("decode handshake frame")?;
            match frame {
                Frame::SessionStatus { mode, .. } => {
                    let normalized = match mode.as_str() {
                        "edit" => 1,
                        "view" => 2,
                        "static" => 3,
                        _ => 0,
                    };
                    client.session_mode.store(normalized, Ordering::Release);
                    if normalized == 3 {
                        // Static admission intentionally ends before
                        // OPEN_SUBDOC catch-up. The document snapshot is
                        // already loaded through HTTP in a real browser.
                        handshake_latency.record_with_source(
                            handshake_started.elapsed(),
                            u64::try_from(client.idx).unwrap_or(u64::MAX),
                        );
                        return Ok(ConnectionOutcome { migration: None });
                    }
                }
                Frame::SyncUpdateBatch { .. } => {
                    handshake_done = true;
                    handshake_latency.record_with_source(
                        handshake_started.elapsed(),
                        u64::try_from(client.idx).unwrap_or(u64::MAX),
                    );
                }
                Frame::Migrate { .. } => {
                    anyhow::bail!("server issued MIGRATE during handshake (pod draining?)");
                }
                Frame::Error { code, msg } => {
                    anyhow::bail!("server ERROR {code}: {msg}");
                }
                _other => {
                    // Anything else (Ping/Pong) we just skip.
                }
            }
        }
    }

    // ── Spawn reader task that watches for ACK_SEQ + MIGRATE ────
    let pending = client.pending_acks.clone();
    let frames_dropped = client.frames_dropped.clone();
    let acks_received = client.acks_received.clone();
    let replay_acks_received = client.replay_acks_received.clone();
    let reader_sync_latency = sync_latency.clone();
    let reader_replay_latency = replay_latency.clone();
    let first_migrate_slot = client.migrate_observed_ms.clone();
    let connection_migrate_slot = client.connection_migrate_observed_ms.clone();
    let migrations_observed = client.migrations_observed.clone();
    let migration_instruction = Arc::new(Mutex::new(None));
    let reader_migration_instruction = migration_instruction.clone();
    let migrate_notify = Arc::new(Notify::new());
    let reader_migrate_notify = migrate_notify.clone();
    let client_started = client.started;
    let client_index = u64::try_from(client.idx).unwrap_or(u64::MAX);
    let reader = tokio::spawn(async move {
        while let Some(msg) = ws_rx.next().await {
            match msg {
                Ok(Message::Binary(bytes)) => {
                    match Frame::decode(&bytes) {
                        Ok(Frame::AckSeq { client_seq, .. }) => {
                            // Pop the send timestamp and record
                            // the round-trip.
                            let popped = pending.lock().await.remove(&client_seq);
                            if let Some(pending_ack) = popped {
                                match pending_ack.kind {
                                    PendingKind::Edit => {
                                        reader_sync_latency.record_with_source(
                                            pending_ack.sent_at.elapsed(),
                                            client_index,
                                        );
                                        acks_received.fetch_add(1, Ordering::Release);
                                    }
                                    PendingKind::FullStateReplay => {
                                        reader_replay_latency.record_with_source(
                                            pending_ack.sent_at.elapsed(),
                                            client_index,
                                        );
                                        replay_acks_received.fetch_add(1, Ordering::Release);
                                    }
                                }
                            }
                        }
                        Ok(Frame::Migrate {
                            new_url,
                            node_id,
                            token,
                        }) => {
                            // First MIGRATE wins — chaos-drain
                            // measures pod-→-client propagation by
                            // the first one this client observes.
                            let elapsed_ms = u64::try_from(client_started.elapsed().as_millis())
                                .unwrap_or(u64::MAX);
                            let elapsed_ms = elapsed_ms.max(1); // 0 is sentinel
                            let _ = first_migrate_slot.compare_exchange(
                                0,
                                elapsed_ms,
                                Ordering::AcqRel,
                                Ordering::Acquire,
                            );
                            if connection_migrate_slot
                                .compare_exchange(
                                    0,
                                    elapsed_ms,
                                    Ordering::AcqRel,
                                    Ordering::Acquire,
                                )
                                .is_ok()
                            {
                                migrations_observed.fetch_add(1, Ordering::Release);
                                *reader_migration_instruction.lock().await =
                                    Some(MigrationInstruction {
                                        new_url,
                                        node_id,
                                        token,
                                    });
                                reader_migrate_notify.notify_one();
                            }
                            // Server is about to close the socket;
                            // bail out of the reader so we don't
                            // sit waiting on a half-dead pipe.
                            break;
                        }
                        Ok(Frame::SyncUpdateBatch { .. } | Frame::Awareness { .. }) => {
                            // Peer traffic — silently consume.
                        }
                        Ok(_other) => { /* close, ping, etc. */ }
                        Err(decode_err) => {
                            tracing::debug!(
                                client = client_index,
                                error = %decode_err,
                                frame_len = bytes.len(),
                                protocol_version = bytes.first().copied(),
                                frame_type = bytes.get(1).copied(),
                                "discarding undecodable realtime frame"
                            );
                            frames_dropped.fetch_add(1, Ordering::Release);
                        }
                    }
                }
                Ok(Message::Close(_)) | Err(_) => break,
                _ => {}
            }
        }
    });

    if replay_after_handshake
        && client.session_mode.load(Ordering::Acquire) != 2
        && client.session_mode.load(Ordering::Acquire) != 3
    {
        send_full_state_replay_and_wait(client, &mut ws_tx, &cfg).await;
    }

    // ── Edit + awareness loops ───────────────────────────────────
    let edit_interval = cfg.edit_interval;
    let awareness_interval = cfg.awareness_interval;
    let mut edit_ticker = tokio::time::interval(edit_interval);
    let mut awareness_ticker = tokio::time::interval(awareness_interval);
    edit_ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    awareness_ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);

    loop {
        if Instant::now() >= deadline
            || client
                .connection_migrate_observed_ms
                .load(Ordering::Acquire)
                != 0
        {
            break;
        }
        tokio::select! {
            () = migrate_notify.notified() => {
                break;
            }
            _ = edit_ticker.tick() => {
                // Viewer sessions stay live for presence/comments but
                // must never submit CRDT mutations. Unknown mode keeps
                // the pre-SESSION_STATUS compatibility behavior.
                if client.session_mode.load(Ordering::Acquire) != 2 {
                    send_edit(client, &mut ws_tx, &cfg).await;
                }
            }
            _ = awareness_ticker.tick() => {
                send_awareness(client, &mut ws_tx, &cfg).await;
            }
        }
    }

    let migrated = client
        .connection_migrate_observed_ms
        .load(Ordering::Acquire)
        != 0;
    if migrated {
        // MIGRATE is an intentional hand-off, not a failed ACK. A
        // real client preserves these records in its durable outbox
        // and replays them after reconnecting. The load harness does
        // not reconnect in this scenario, so account for them
        // separately and clear the timeout map.
        let (interrupted_edits, interrupted_replays) = {
            let mut pending = client.pending_acks.lock().await;
            let edits = pending
                .values()
                .filter(|entry| entry.kind == PendingKind::Edit)
                .count() as u64;
            let replays = pending
                .values()
                .filter(|entry| entry.kind == PendingKind::FullStateReplay)
                .count() as u64;
            pending.clear();
            (edits, replays)
        };
        client
            .acks_interrupted_by_migrate
            .fetch_add(interrupted_edits, Ordering::Release);
        client
            .replays_interrupted_by_migrate
            .fetch_add(interrupted_replays, Ordering::Release);
    } else {
        // Stop producing at the scenario deadline, then give the
        // server a short bounded window to ACK the tail already in
        // flight. Without this drain, nearly every healthy client
        // reports one "timeout" simply because its last edit was
        // emitted on the final ticker edge and we closed the socket
        // immediately afterward.
        let ack_drain_deadline = Instant::now() + Duration::from_secs(2);
        loop {
            if client.pending_acks.lock().await.is_empty() || Instant::now() >= ack_drain_deadline {
                break;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    }

    // ── Graceful close ───────────────────────────────────────────
    let _ = ws_tx.send(Message::Close(None)).await;
    reader.abort();

    // Anything still in `pending_acks` never got an ACK — split normal edits
    // from rolling full-state replays so qualification can fail precisely.
    let (leftover_edits, leftover_replays) = {
        let mut pending = client.pending_acks.lock().await;
        let edits = pending
            .values()
            .filter(|entry| entry.kind == PendingKind::Edit)
            .count() as u64;
        let replays = pending
            .values()
            .filter(|entry| entry.kind == PendingKind::FullStateReplay)
            .count() as u64;
        pending.clear();
        (edits, replays)
    };
    client
        .ack_timeouts
        .fetch_add(leftover_edits, Ordering::Release);
    client
        .replay_ack_timeouts
        .fetch_add(leftover_replays, Ordering::Release);
    let migration = migration_instruction.lock().await.clone();
    Ok(ConnectionOutcome { migration })
}

/// One edit cycle: capture the pre-edit state vector, apply a
/// single-character append, encode the resulting update as a v2
/// diff against the pre-edit SV, ship it as a SYNC_UPDATE.
///
/// Encoding the diff (rather than `txn.encode_update_v2()` which
/// captures the in-transaction changeset) matches the wire shape
/// the realtime pod's M6.5 path expects — the server applies the
/// bytes to its mirror with `apply_update_v2`.
async fn send_edit<S, E>(client: &ClientHandle, ws_tx: &mut S, cfg: &LoadConfig)
where
    S: SinkExt<Message, Error = E> + Unpin,
{
    let pre_sv = client.doc.transact().state_vector();
    {
        let mut txn = client.doc.transact_mut();
        let text = txn.get_or_insert_text("text");
        let len = text.len(&txn);
        text.insert(&mut txn, len, "x");
    }
    let update = client.doc.transact().encode_state_as_update_v2(&pre_sv);

    let seq = client.seq.fetch_add(1, Ordering::Release) as u32;
    let frame = Frame::SyncUpdate {
        doc_id: cfg.doc_id,
        subdoc_guid: cfg.subdoc_guid.clone(),
        update: update.into(),
        client_seq: seq,
    };
    let bytes = frame.encode();
    let sent_at = Instant::now();
    client.pending_acks.lock().await.insert(
        seq,
        PendingAck {
            sent_at,
            kind: PendingKind::Edit,
        },
    );
    if ws_tx.send(Message::Binary(bytes)).await.is_err() {
        client.frames_dropped.fetch_add(1, Ordering::Release);
        // Take the slot back so we don't count this as a timeout
        // at the end of the run — it never made it out.
        client.pending_acks.lock().await.remove(&seq);
        return;
    }
    client.edits_sent.fetch_add(1, Ordering::Release);
}

/// Publish the complete local Y.Doc after a rolling handoff. Yjs updates are
/// idempotent, so replaying the full client state safely covers both previously
/// ACKed edits and the exact edits whose ACK was interrupted by MIGRATE.
async fn send_full_state_replay_and_wait<S, E>(
    client: &ClientHandle,
    ws_tx: &mut S,
    cfg: &LoadConfig,
) where
    S: SinkExt<Message, Error = E> + Unpin,
{
    let update = client
        .doc
        .transact()
        .encode_state_as_update_v2(&yrs::StateVector::default());
    let seq = client.seq.fetch_add(1, Ordering::Release) as u32;
    let frame = Frame::SyncUpdate {
        doc_id: cfg.doc_id,
        subdoc_guid: cfg.subdoc_guid.clone(),
        update: update.into(),
        client_seq: seq,
    };
    let bytes = frame.encode();
    client.pending_acks.lock().await.insert(
        seq,
        PendingAck {
            sent_at: Instant::now(),
            kind: PendingKind::FullStateReplay,
        },
    );
    if ws_tx.send(Message::Binary(bytes)).await.is_err() {
        client.frames_dropped.fetch_add(1, Ordering::Release);
        client.pending_acks.lock().await.remove(&seq);
        client.replay_ack_timeouts.fetch_add(1, Ordering::Release);
        return;
    }
    client.replay_updates_sent.fetch_add(1, Ordering::Release);

    let ack_deadline = Instant::now() + Duration::from_secs(10);
    loop {
        if !client.pending_acks.lock().await.contains_key(&seq)
            || client
                .connection_migrate_observed_ms
                .load(Ordering::Acquire)
                != 0
            || Instant::now() >= ack_deadline
        {
            break;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    if Instant::now() >= ack_deadline {
        let timed_out = client.pending_acks.lock().await.remove(&seq).is_some();
        if timed_out {
            client.replay_ack_timeouts.fetch_add(1, Ordering::Release);
        }
    }
}

async fn send_awareness<S, E>(client: &ClientHandle, ws_tx: &mut S, cfg: &LoadConfig)
where
    S: SinkExt<Message, Error = E> + Unpin,
{
    // Awareness payloads are opaque to the realtime pod — it
    // forwards bytes verbatim through the 30 Hz coalescer. A
    // tiny non-empty payload is enough to exercise the fan-out
    // path; a real client would carry the y-protocols awareness
    // update with cursor coordinates.
    let payload: bytes::Bytes = b"{\"cursor\":{\"x\":1,\"y\":1}}"[..].into();
    let frame = Frame::Awareness {
        doc_id: cfg.doc_id,
        subdoc_guid: cfg.subdoc_guid.clone(),
        awareness_state: payload,
    };
    let bytes = frame.encode();
    if ws_tx.send(Message::Binary(bytes)).await.is_err() {
        client.frames_dropped.fetch_add(1, Ordering::Release);
        return;
    }
    client.awareness_sent.fetch_add(1, Ordering::Release);
}
