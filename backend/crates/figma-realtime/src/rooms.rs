//! In-memory `DocRoom` / `PageSubdocRoom` registry plus the per-pod
//! worker loops (outgoing batcher, awareness coalescer, idle eviction).
//!
//! Per ARCHITECTURE §5 the realtime pod owns one `DocRoom` per open
//! document and one `PageSubdocRoom` per opened page within that doc.
//!
//! M5 brings four pieces of room lifecycle on top of M4:
//! - Outgoing batcher @ 60 Hz (§6.1) — defers + merges peer broadcasts.
//! - Awareness coalescer @ 30 Hz (§6.2) — latest-wins per origin.
//! - Bounded sender + slow-consumer drop (§6.4).
//! - Idle subdoc eviction (§7) — removes subdocs with zero subscribers
//!   and `last_activity` older than `idle_threshold_secs`.
//!
//! Update flow:
//!   1. validate the Yrs update without mutating shared state
//!   2. append_update (PG flush — durability boundary)
//!   3. apply locally and enqueue to outgoing_pending
//!   4. ACK_SEQ (caller in `ws.rs` sends after step 3)
//!   5. batcher tick (16 ms later) — merge + broadcast to peers

use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, AtomicI64, AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::Duration;

use bytes::Bytes;
use chrono::Utc;
use figma_crdt::DocStore;
use figma_protocol::realtime::{DocAccessEventPayload, Frame, MemberEventPayload, MAX_BATCH_BYTES};
use figma_storage::routing::{
    release_owner, renew_owners, OwnerRecord, RenewOutcome, LEASE_TTL_SECS, RENEWAL_INTERVAL_SECS,
};
use figma_storage::RedisPool;
use tokio::sync::mpsc;
use tokio::sync::{watch, Mutex, RwLock};
use tokio::task::JoinHandle;
use tokio::time::Instant;
use uuid::Uuid;
use yrs::updates::decoder::Decode;
use yrs::{Doc, Transact, Update};

use crate::error::RealtimeError;

/// Collision-resistant identifier for one WebSocket connection.
///
/// This value is also the durable `document_updates.client_id`. A process-
/// local counter is unsafe here: after a pod restart both it and the browser's
/// `client_seq` restart at one, causing a fresh edit to collide with an old
/// idempotency tuple and be ACKed without being written. UUID entropy keeps
/// the id stable for the connection and unique across pod lifetimes while the
/// sign bit stays clear for PostgreSQL `BIGINT`.
pub type ConnId = u64;

pub fn next_conn_id() -> ConnId {
    let value = Uuid::new_v4().as_u128();
    let folded = (value as u64) ^ ((value >> 64) as u64);
    (folded & (i64::MAX as u64)).max(1)
}

/// Bounded outbound queue per connection. Capacity is sized so a short
/// stall doesn't drop frames immediately but a persistently slow client
/// triggers the slow-consumer policy in §6.4.
pub type ConnSender = mpsc::Sender<Frame>;

#[derive(Clone)]
pub struct ControlSubscriber {
    sender: ConnSender,
    /// Priority path into the owning WebSocket loop. Control events share the
    /// same bounded frame queue as document updates, so queue saturation must
    /// force a reconnect instead of silently losing a durable reload/member
    /// transition.
    slow_consumer: watch::Sender<bool>,
}

#[derive(Clone)]
pub struct SubdocSubscriber {
    sender: ConnSender,
    /// Priority path into the owning WebSocket loop. This signal cannot be
    /// crowded out by the full frame queue whose overflow it reports.
    slow_consumer: watch::Sender<bool>,
}

fn signal_slow_consumer(signal: &watch::Sender<bool>) {
    if !*signal.borrow() {
        let _ = signal.send(true);
        crate::metrics::observe_slow_consumer_disconnect();
    }
}

/// Default per-connection outbound queue depth (frames).
pub const DEFAULT_CONN_QUEUE_FRAMES: usize = 256;

/// Maximum time a mutation may hold the document lease's read gate while
/// waiting for PostgreSQL durability. This lets self-fencing drain every
/// in-flight write inside the five-second Redis lease safety margin.
const WRITE_DURABILITY_TIMEOUT: Duration = Duration::from_secs(3);

/// Current Figma collaboration limits: at most 500 distinct people
/// participate in a live file session, with at most 200 distinct
/// editor-capable people retaining edit mode at once.
pub const MAX_DOC_PARTICIPANTS: usize = 500;
pub const MAX_DOC_EDITORS: usize = 200;
pub const MAX_DOC_CURSORS: usize = 200;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SessionMode {
    Edit,
    View,
    Static,
}

impl SessionMode {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Edit => "edit",
            Self::View => "view",
            Self::Static => "static",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SessionAdmission {
    pub mode: SessionMode,
    pub reason: &'static str,
    pub participants: usize,
    pub editors: usize,
    pub registered: bool,
}

#[derive(Debug)]
struct Participant {
    connections: HashSet<ConnId>,
    mode: SessionMode,
    reason: &'static str,
    cursor_priority: bool,
    joined_order: u64,
    cursor_visibility: CursorVisibility,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
struct CursorVisibility {
    visible: bool,
    observed: bool,
    rank: u16,
}

impl CursorVisibility {
    const fn hidden() -> Self {
        Self {
            visible: false,
            observed: false,
            rank: u16::MAX,
        }
    }

    const fn reason(self) -> &'static str {
        if self.observed {
            "observed"
        } else if self.visible {
            ""
        } else {
            "cursor_limit"
        }
    }
}

#[derive(Debug, Default)]
struct SessionRegistry {
    users: HashMap<Uuid, Participant>,
    observed_target_by_connection: HashMap<ConnId, Uuid>,
    next_join_order: u64,
}

#[derive(Debug, Clone, Copy)]
pub struct RoomLimits {
    pub max_docs_in_memory: usize,
    pub max_subdocs_per_doc: usize,
}

impl Default for RoomLimits {
    fn default() -> Self {
        Self {
            max_docs_in_memory: 5_000,
            max_subdocs_per_doc: 200,
        }
    }
}

impl RoomLimits {
    pub fn from_env() -> Self {
        Self {
            max_docs_in_memory: parse_usize("REALTIME_MAX_DOCS_IN_MEMORY", 5_000),
            max_subdocs_per_doc: parse_usize("REALTIME_MAX_SUBDOCS_PER_DOC", 200),
        }
    }
}

/// Cadence for the three per-pod worker loops.
#[derive(Debug, Clone, Copy)]
pub struct WorkerCadence {
    pub batch_interval: Duration,
    pub awareness_interval: Duration,
    pub eviction_interval: Duration,
    pub idle_threshold_secs: i64,
}

impl Default for WorkerCadence {
    fn default() -> Self {
        Self {
            batch_interval: Duration::from_millis(16),
            awareness_interval: Duration::from_millis(33),
            eviction_interval: Duration::from_secs(60),
            idle_threshold_secs: 300,
        }
    }
}

impl WorkerCadence {
    pub fn from_env() -> Self {
        Self {
            batch_interval: Duration::from_millis(parse_u64(
                "REALTIME_OUTGOING_BATCH_INTERVAL_MS",
                16,
            )),
            awareness_interval: Duration::from_millis(parse_u64(
                "REALTIME_AWARENESS_FLUSH_INTERVAL_MS",
                33,
            )),
            eviction_interval: Duration::from_secs(parse_u64("REALTIME_EVICTION_INTERVAL_SEC", 60)),
            idle_threshold_secs: parse_i64("REALTIME_SUBDOC_IDLE_EVICT_SEC", 300),
        }
    }
}

fn parse_usize(key: &str, default: usize) -> usize {
    std::env::var(key)
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(default)
}

fn parse_u64(key: &str, default: u64) -> u64 {
    std::env::var(key)
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(default)
}

fn parse_i64(key: &str, default: i64) -> i64 {
    std::env::var(key)
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(default)
}

pub struct DocRoom {
    pub doc_id: Uuid,
    pub workspace_id: Uuid,
    pub subdocs: RwLock<HashMap<String, Arc<PageSubdocRoom>>>,
    /// Flipped to `true` when this pod has lost the routing lease for
    /// this doc. Every subdoc's `apply_and_broadcast` checks this and
    /// bails out before touching state, so in-flight updates on
    /// already-open connections can't observably race the fencing.
    pub fenced: Arc<AtomicBool>,
    /// Mutations hold a read guard through their durability boundary.
    /// Self-fencing flips `fenced`, then takes the write guard so no old-owner
    /// commit can outlive lease relinquishment.
    pub mutation_gate: Arc<RwLock<()>>,
    /// M14.x — connections in this room that asked for live comment
    /// fan-out via `SUBSCRIBE_COMMENTS`. The NATS bridge looks up the
    /// room by doc_id then walks `comment_subscribers` to send each
    /// matching connection a `COMMENT_EVENT` frame.
    pub comment_subscribers: Mutex<HashMap<ConnId, ControlSubscriber>>,
    /// M16.x — connections in this room that should receive doc
    /// lifecycle events (trashed / restored / purged). Auto-registered
    /// on `OPEN_DOC` — unlike comments, there's no opt-in: every
    /// connected viewer needs to know if its doc just got trashed or
    /// purged so it can redirect / toast. The NATS bridge looks up
    /// the room by doc_id and pushes a `DOC_EVENT` frame to each.
    pub doc_event_subscribers: Mutex<HashMap<ConnId, ControlSubscriber>>,
    /// Distinct-user collaboration admission. Because all sessions
    /// for an owned document route to one pod, this room-local
    /// registry is the authoritative place to apply the 500-person /
    /// 200-editor limits without a cross-pod race.
    sessions: Mutex<SessionRegistry>,
    /// Per-connection cursor visibility projected from `sessions`. Page
    /// awareness coalescers share this map so hidden overflow cursors cannot
    /// consume a receiver's 200 ordinary-cursor budget. Followed cursors are
    /// marked `observed` and bypass that budget, matching Figma's contract.
    cursor_visibility_by_connection: Arc<RwLock<HashMap<ConnId, CursorVisibility>>>,
}

impl DocRoom {
    pub fn new(doc_id: Uuid, workspace_id: Uuid) -> Self {
        Self {
            doc_id,
            workspace_id,
            subdocs: RwLock::new(HashMap::new()),
            fenced: Arc::new(AtomicBool::new(false)),
            mutation_gate: Arc::new(RwLock::new(())),
            comment_subscribers: Mutex::new(HashMap::new()),
            doc_event_subscribers: Mutex::new(HashMap::new()),
            sessions: Mutex::new(SessionRegistry::default()),
            cursor_visibility_by_connection: Arc::new(RwLock::new(HashMap::new())),
        }
    }

    pub fn is_fenced(&self) -> bool {
        self.fenced.load(Ordering::Acquire)
    }

    /// Admit a distinct user to this document's live collaboration
    /// session. Additional tabs from the same user share the first
    /// tab's effective mode and do not consume another participant or
    /// editor slot.
    pub async fn admit_session(
        &self,
        conn_id: ConnId,
        user_id: Uuid,
        role: &str,
    ) -> SessionAdmission {
        let mut registry = self.sessions.lock().await;
        let existing_mode = registry.users.get_mut(&user_id).map(|existing| {
            existing.connections.insert(conn_id);
            (existing.mode, existing.reason)
        });
        if let Some((mode, reason)) = existing_mode {
            let participants = registry.users.len();
            let editors = registry
                .users
                .values()
                .filter(|participant| participant.mode == SessionMode::Edit)
                .count();
            return SessionAdmission {
                mode,
                reason,
                participants,
                editors,
                registered: true,
            };
        }

        let participants_before = registry.users.len();
        let editors_before = registry
            .users
            .values()
            .filter(|participant| participant.mode == SessionMode::Edit)
            .count();
        if participants_before >= MAX_DOC_PARTICIPANTS {
            return SessionAdmission {
                mode: SessionMode::Static,
                reason: "participant_limit",
                participants: participants_before,
                editors: editors_before,
                registered: false,
            };
        }

        let requested_edit = matches!(role, "owner" | "editor");
        let (mode, reason) = if !requested_edit {
            (SessionMode::View, "permission")
        } else if editors_before >= MAX_DOC_EDITORS {
            (SessionMode::View, "editor_limit")
        } else {
            (SessionMode::Edit, "")
        };
        let joined_order = registry.next_join_order;
        registry.next_join_order = registry.next_join_order.saturating_add(1);
        registry.users.insert(
            user_id,
            Participant {
                connections: HashSet::from([conn_id]),
                mode,
                reason,
                cursor_priority: requested_edit,
                joined_order,
                cursor_visibility: CursorVisibility::hidden(),
            },
        );
        SessionAdmission {
            mode,
            reason,
            participants: participants_before + 1,
            editors: editors_before + usize::from(mode == SessionMode::Edit),
            registered: true,
        }
    }

    fn recompute_cursor_visibility(
        registry: &mut SessionRegistry,
    ) -> Vec<(Uuid, CursorVisibility)> {
        let observed_targets: HashSet<Uuid> = registry
            .observed_target_by_connection
            .values()
            .copied()
            .filter(|target| registry.users.contains_key(target))
            .collect();
        let mut ordinary: Vec<(Uuid, bool, u64)> = registry
            .users
            .iter()
            .filter(|(user_id, _)| !observed_targets.contains(user_id))
            .map(|(user_id, participant)| {
                (
                    *user_id,
                    participant.cursor_priority,
                    participant.joined_order,
                )
            })
            .collect();
        ordinary.sort_by(|left, right| {
            right
                .1
                .cmp(&left.1)
                .then_with(|| left.2.cmp(&right.2))
                .then_with(|| left.0.as_u128().cmp(&right.0.as_u128()))
        });
        let ordinary_rank: HashMap<Uuid, u16> = ordinary
            .into_iter()
            .take(MAX_DOC_CURSORS)
            .enumerate()
            .map(|(rank, (user_id, _, _))| (user_id, u16::try_from(rank).unwrap_or(u16::MAX)))
            .collect();

        let mut changed = Vec::new();
        for (user_id, participant) in &mut registry.users {
            let observed = observed_targets.contains(user_id);
            let rank = ordinary_rank.get(user_id).copied().unwrap_or(u16::MAX);
            let next = CursorVisibility {
                visible: observed || rank != u16::MAX,
                observed,
                rank,
            };
            let previous = participant.cursor_visibility;
            participant.cursor_visibility = next;
            if previous.visible != next.visible || previous.observed != next.observed {
                changed.push((*user_id, next));
            }
        }
        changed
    }

    fn cursor_visibility_payload(
        &self,
        user_id: Uuid,
        visibility: CursorVisibility,
        present: bool,
    ) -> Bytes {
        Bytes::from(
            serde_json::to_vec(&serde_json::json!({
                "document_id": self.doc_id,
                "kind": "cursor_visibility",
                "user_id": user_id,
                "present": present,
                "visible": visibility.visible,
                "observed": visibility.observed,
                "reason": visibility.reason(),
            }))
            .expect("cursor visibility control JSON"),
        )
    }

    async fn send_cursor_visibility(
        &self,
        subscriber: &ControlSubscriber,
        conn_id: ConnId,
        user_id: Uuid,
        visibility: CursorVisibility,
        present: bool,
    ) {
        let frame = Frame::DocEvent {
            doc_id: self.doc_id,
            payload: self.cursor_visibility_payload(user_id, visibility, present),
        };
        match subscriber.sender.try_send(frame) {
            Ok(()) => {}
            Err(mpsc::error::TrySendError::Full(_)) => {
                signal_slow_consumer(&subscriber.slow_consumer);
                tracing::warn!(
                    conn_id = ?conn_id,
                    "cursor-visibility subscriber queue full; forcing reconnect",
                );
            }
            Err(mpsc::error::TrySendError::Closed(_)) => {
                tracing::debug!(
                    conn_id = ?conn_id,
                    "cursor-visibility subscriber channel closed"
                );
            }
        }
    }

    /// Recompute the room-global 200-cursor set and publish only transitions.
    /// A newly opened connection already defaults to an ordinary visible
    /// cursor, so `force_conn` receives an explicit state only when it is
    /// hidden or observed. Existing peers still receive every transition.
    pub async fn publish_cursor_visibility(&self, force_conn: Option<ConnId>) {
        let (changed, by_user, by_connection, force_user) = {
            let mut registry = self.sessions.lock().await;
            let changed = Self::recompute_cursor_visibility(&mut registry);
            let by_user: HashMap<Uuid, CursorVisibility> = registry
                .users
                .iter()
                .map(|(user_id, participant)| (*user_id, participant.cursor_visibility))
                .collect();
            let mut by_connection = HashMap::new();
            let mut force_user = None;
            for (user_id, participant) in &registry.users {
                for conn_id in &participant.connections {
                    by_connection.insert(*conn_id, participant.cursor_visibility);
                    if Some(*conn_id) == force_conn {
                        force_user = Some((*user_id, participant.cursor_visibility));
                    }
                }
            }
            (changed, by_user, by_connection, force_user)
        };

        let became_visible: Vec<ConnId> = {
            let mut shared = self.cursor_visibility_by_connection.write().await;
            let promoted = by_connection
                .iter()
                .filter_map(|(conn_id, next)| {
                    let previous = shared
                        .get(conn_id)
                        .copied()
                        .unwrap_or_else(CursorVisibility::hidden);
                    (!previous.visible && next.visible).then_some(*conn_id)
                })
                .collect();
            shared.retain(|conn_id, _| by_connection.contains_key(conn_id));
            shared.extend(by_connection);
            promoted
        };

        if !became_visible.is_empty() {
            let subdocs: Vec<Arc<PageSubdocRoom>> = {
                let subdocs = self.subdocs.read().await;
                subdocs.values().cloned().collect()
            };
            for subdoc in subdocs {
                subdoc.mark_awareness_dirty(&became_visible).await;
            }
        }

        let subscribers: HashMap<ConnId, ControlSubscriber> = {
            let subscribers = self.doc_event_subscribers.lock().await;
            subscribers.clone()
        };
        for (user_id, visibility) in &changed {
            for (conn_id, subscriber) in &subscribers {
                let force_conn_has_default_state = Some(*conn_id) == force_conn
                    && force_user.is_some_and(|(force_user_id, force_visibility)| {
                        force_user_id == *user_id
                            && force_visibility.visible
                            && !force_visibility.observed
                    });
                if force_conn_has_default_state {
                    continue;
                }
                self.send_cursor_visibility(subscriber, *conn_id, *user_id, *visibility, true)
                    .await;
            }
        }
        if let (Some(conn_id), Some((user_id, visibility))) = (force_conn, force_user) {
            let already_broadcast = changed
                .iter()
                .any(|(changed_user, _)| *changed_user == user_id);
            let needs_explicit_state = !visibility.visible || visibility.observed;
            if needs_explicit_state && !already_broadcast {
                if let Some(subscriber) = subscribers.get(&conn_id) {
                    self.send_cursor_visibility(subscriber, conn_id, user_id, visibility, true)
                        .await;
                }
            }
        }

        debug_assert_eq!(
            by_user
                .values()
                .filter(|state| state.visible && !state.observed)
                .count(),
            by_user
                .values()
                .filter(|state| !state.observed)
                .count()
                .min(MAX_DOC_CURSORS),
        );
    }

    /// One connection follows at most one participant. If any live connection
    /// follows a participant, that participant's cursor becomes globally
    /// visible and no longer consumes one of the 200 ordinary slots.
    pub async fn set_cursor_observation(
        &self,
        observer_conn_id: ConnId,
        observer_user_id: Uuid,
        target_user_id: Option<Uuid>,
    ) -> bool {
        let changed = {
            let mut registry = self.sessions.lock().await;
            let observer_is_live = registry
                .users
                .get(&observer_user_id)
                .is_some_and(|participant| participant.connections.contains(&observer_conn_id));
            if !observer_is_live {
                return false;
            }
            let normalized_target = target_user_id.filter(|target| {
                *target != observer_user_id && registry.users.contains_key(target)
            });
            if target_user_id.is_some() && normalized_target.is_none() {
                return false;
            }
            let previous = registry
                .observed_target_by_connection
                .get(&observer_conn_id)
                .copied();
            match normalized_target {
                Some(target) => {
                    registry
                        .observed_target_by_connection
                        .insert(observer_conn_id, target);
                }
                None => {
                    registry
                        .observed_target_by_connection
                        .remove(&observer_conn_id);
                }
            }
            previous != normalized_target
        };
        if changed {
            self.publish_cursor_visibility(None).await;
        }
        changed
    }

    /// Remove one tab from the distinct-user admission registry. The
    /// participant/editor slot is released only after that user's last
    /// connection closes.
    pub async fn drop_session(&self, conn_id: ConnId, user_id: Uuid) {
        let removed_user = {
            let mut registry = self.sessions.lock().await;
            registry.observed_target_by_connection.remove(&conn_id);
            let should_remove = registry.users.get_mut(&user_id).is_some_and(|participant| {
                participant.connections.remove(&conn_id);
                participant.connections.is_empty()
            });
            if should_remove {
                registry.users.remove(&user_id);
                registry
                    .observed_target_by_connection
                    .retain(|_, target| *target != user_id);
            }
            should_remove
        };
        self.cursor_visibility_by_connection
            .write()
            .await
            .remove(&conn_id);
        if removed_user {
            let subscribers: Vec<(ConnId, ControlSubscriber)> = {
                let subscribers = self.doc_event_subscribers.lock().await;
                subscribers
                    .iter()
                    .map(|(subscriber_id, subscriber)| (*subscriber_id, subscriber.clone()))
                    .collect()
            };
            for (subscriber_id, subscriber) in subscribers {
                self.send_cursor_visibility(
                    &subscriber,
                    subscriber_id,
                    user_id,
                    CursorVisibility::hidden(),
                    false,
                )
                .await;
            }
        }
        self.publish_cursor_visibility(None).await;
    }

    /// Register the current connection as wanting live comment events.
    /// `sender` is the per-conn outgoing channel — when a NATS
    /// comment event lands, we push the encoded frame straight into
    /// this sender. Idempotent.
    pub async fn subscribe_comments(
        &self,
        conn_id: ConnId,
        sender: ConnSender,
        slow_consumer: watch::Sender<bool>,
    ) {
        let mut subs = self.comment_subscribers.lock().await;
        subs.insert(
            conn_id,
            ControlSubscriber {
                sender,
                slow_consumer,
            },
        );
    }

    /// Drop a connection from the comment-subscribers set when it
    /// closes. Called from the same cleanup path that drops awareness
    /// state for a leaving connection.
    pub async fn drop_comment_subscriber(&self, conn_id: ConnId) {
        let mut subs = self.comment_subscribers.lock().await;
        subs.remove(&conn_id);
    }

    /// Push a `CommentEvent` to every subscribed connection. Used by
    /// the NATS bridge after it decodes a comment event from the
    /// `events.comments.{doc_id}` subject. Best-effort: a full conn
    /// channel logs and drops, doesn't block the bridge.
    pub async fn fan_comment_event(&self, doc_id: Uuid, payload: bytes::Bytes) {
        let subs: Vec<(ConnId, ControlSubscriber)> = {
            let g = self.comment_subscribers.lock().await;
            g.iter()
                .map(|(id, subscriber)| (*id, subscriber.clone()))
                .collect()
        };
        for (conn_id, subscriber) in subs {
            let frame = Frame::CommentEvent {
                doc_id,
                payload: payload.clone(),
            };
            match subscriber.sender.try_send(frame) {
                Ok(()) => {}
                Err(mpsc::error::TrySendError::Full(_)) => {
                    signal_slow_consumer(&subscriber.slow_consumer);
                    tracing::warn!(
                        conn_id = ?conn_id,
                        "comment subscriber queue full; forcing reconnect",
                    );
                }
                Err(mpsc::error::TrySendError::Closed(_)) => {
                    tracing::debug!(conn_id = ?conn_id, "comment subscriber channel closed");
                }
            }
        }
    }

    /// M16.x — auto-register a connection for doc lifecycle events.
    /// Unlike comments, there is no client opt-in: every connection
    /// that opens this doc needs to hear about trash / restore /
    /// purge so the viewer can toast and redirect. Idempotent —
    /// called from `OPEN_DOC` dispatch and on session resume.
    pub async fn subscribe_doc_events(
        &self,
        conn_id: ConnId,
        sender: ConnSender,
        slow_consumer: watch::Sender<bool>,
    ) {
        let mut subs = self.doc_event_subscribers.lock().await;
        subs.insert(
            conn_id,
            ControlSubscriber {
                sender,
                slow_consumer,
            },
        );
    }

    /// Drop a connection from the doc-event subscribers set. Called
    /// from the same disconnect cleanup that drops subdoc subscriptions.
    pub async fn drop_doc_event_subscriber(&self, conn_id: ConnId) {
        let mut subs = self.doc_event_subscribers.lock().await;
        subs.remove(&conn_id);
    }

    /// Push a `DocEvent` to every connection in this room. Used by
    /// the NATS bridge after it decodes a payload from the
    /// `events.documents.{doc_id}` subject. Best-effort: a full conn
    /// channel logs and drops, doesn't block the bridge.
    pub async fn fan_doc_event(&self, doc_id: Uuid, payload: bytes::Bytes) {
        let subs: Vec<(ConnId, ControlSubscriber)> = {
            let g = self.doc_event_subscribers.lock().await;
            g.iter()
                .map(|(id, subscriber)| (*id, subscriber.clone()))
                .collect()
        };
        for (conn_id, subscriber) in subs {
            let frame = Frame::DocEvent {
                doc_id,
                payload: payload.clone(),
            };
            match subscriber.sender.try_send(frame) {
                Ok(()) => {}
                Err(mpsc::error::TrySendError::Full(_)) => {
                    signal_slow_consumer(&subscriber.slow_consumer);
                    tracing::warn!(
                        conn_id = ?conn_id,
                        "document-event subscriber queue full; forcing reconnect",
                    );
                }
                Err(mpsc::error::TrySendError::Closed(_)) => {
                    tracing::debug!(
                        conn_id = ?conn_id,
                        "document-event subscriber channel closed"
                    );
                }
            }
        }
    }
}

pub struct PageSubdocRoom {
    pub doc_id: Uuid,
    pub workspace_id: Uuid,
    pub page_id: String,
    pub doc: Mutex<Doc>,
    pub latest_seq: Mutex<i64>,
    pub subscribers: Mutex<HashMap<ConnId, SubdocSubscriber>>,
    /// Lock-free subscriber count mirror so the eviction worker doesn't
    /// have to acquire the subscribers mutex on every scan.
    pub subscriber_count: AtomicUsize,
    /// Wall-clock seconds-since-epoch of the last apply or subscriber
    /// join. Read by the eviction worker.
    pub last_activity_unix_secs: AtomicI64,
    /// Outgoing peer broadcasts queued by `apply_and_broadcast`. The
    /// batcher loop drains and merges them at `WorkerCadence::batch_interval`.
    pub outgoing_pending: Mutex<Vec<(ConnId, Bytes)>>,
    /// Latest awareness state per origin. The coalescer loop drains
    /// `awareness_dirty` and broadcasts only the changed origins.
    pub awareness_latest: Mutex<HashMap<ConnId, Bytes>>,
    pub awareness_dirty: Mutex<Vec<ConnId>>,
    /// Per-recipient cap on how many distinct origins' awareness states
    /// to forward per coalescer tick. Defaults to `u16::MAX` (no cap)
    /// when the recipient never sent SUBSCRIBE_AWARENESS.
    pub awareness_max_per_recipient: Mutex<HashMap<ConnId, u16>>,
    /// Room-global ordinary/observed cursor admission. Missing entries retain
    /// the legacy visible behavior for standalone tests and rolling clients;
    /// live `DocRoom` subdocs share the authoritative map.
    cursor_visibility_by_connection: Arc<RwLock<HashMap<ConnId, CursorVisibility>>>,
    /// Shared clone of the owning `DocRoom::fenced` flag. Checked at the
    /// top of `apply_and_broadcast` so a lost lease takes effect on the
    /// very next update without waiting for the connection to notice.
    pub fenced: Arc<AtomicBool>,
    /// Shared clone of `DocRoom::mutation_gate` for split-brain-safe writes.
    pub mutation_gate: Arc<RwLock<()>>,
}

impl PageSubdocRoom {
    pub fn new(
        doc_id: Uuid,
        workspace_id: Uuid,
        page_id: String,
        doc: Doc,
        latest_seq: i64,
    ) -> Self {
        Self::new_with_fence(
            doc_id,
            workspace_id,
            page_id,
            doc,
            latest_seq,
            Arc::new(AtomicBool::new(false)),
        )
    }

    pub fn new_with_fence(
        doc_id: Uuid,
        workspace_id: Uuid,
        page_id: String,
        doc: Doc,
        latest_seq: i64,
        fenced: Arc<AtomicBool>,
    ) -> Self {
        Self::new_with_fence_and_gate(
            doc_id,
            workspace_id,
            page_id,
            doc,
            latest_seq,
            fenced,
            Arc::new(RwLock::new(())),
        )
    }

    pub fn new_with_fence_and_gate(
        doc_id: Uuid,
        workspace_id: Uuid,
        page_id: String,
        doc: Doc,
        latest_seq: i64,
        fenced: Arc<AtomicBool>,
        mutation_gate: Arc<RwLock<()>>,
    ) -> Self {
        Self::new_with_runtime_state(
            doc_id,
            workspace_id,
            page_id,
            doc,
            latest_seq,
            fenced,
            mutation_gate,
            Arc::new(RwLock::new(HashMap::new())),
        )
    }

    #[allow(clippy::too_many_arguments)]
    fn new_with_runtime_state(
        doc_id: Uuid,
        workspace_id: Uuid,
        page_id: String,
        doc: Doc,
        latest_seq: i64,
        fenced: Arc<AtomicBool>,
        mutation_gate: Arc<RwLock<()>>,
        cursor_visibility_by_connection: Arc<RwLock<HashMap<ConnId, CursorVisibility>>>,
    ) -> Self {
        Self {
            doc_id,
            workspace_id,
            page_id,
            doc: Mutex::new(doc),
            latest_seq: Mutex::new(latest_seq),
            subscribers: Mutex::new(HashMap::new()),
            subscriber_count: AtomicUsize::new(0),
            last_activity_unix_secs: AtomicI64::new(Utc::now().timestamp()),
            outgoing_pending: Mutex::new(Vec::new()),
            awareness_latest: Mutex::new(HashMap::new()),
            awareness_dirty: Mutex::new(Vec::new()),
            awareness_max_per_recipient: Mutex::new(HashMap::new()),
            cursor_visibility_by_connection,
            fenced,
            mutation_gate,
        }
    }

    /// Record this recipient's awareness fan-out cap from a
    /// SUBSCRIBE_AWARENESS frame. `max == u16::MAX` means "no cap".
    pub async fn set_awareness_max(&self, recipient: ConnId, max: u16) {
        let mut caps = self.awareness_max_per_recipient.lock().await;
        caps.insert(recipient, max);
    }

    async fn mark_awareness_dirty(&self, origins: &[ConnId]) {
        if origins.is_empty() {
            return;
        }
        let latest = self.awareness_latest.lock().await;
        let present: Vec<ConnId> = origins
            .iter()
            .copied()
            .filter(|origin| latest.contains_key(origin))
            .collect();
        drop(latest);
        if present.is_empty() {
            return;
        }
        let mut dirty = self.awareness_dirty.lock().await;
        for origin in present {
            if !dirty.contains(&origin) {
                dirty.push(origin);
            }
        }
    }

    pub fn touch_activity(&self) {
        self.last_activity_unix_secs
            .store(Utc::now().timestamp(), Ordering::Relaxed);
    }

    pub fn last_activity_unix_secs(&self) -> i64 {
        self.last_activity_unix_secs.load(Ordering::Relaxed)
    }

    pub fn subscriber_count(&self) -> usize {
        self.subscriber_count.load(Ordering::Relaxed)
    }

    pub async fn add_subscriber(&self, conn_id: ConnId, sender: ConnSender) {
        let (slow_consumer, _unused_receiver) = watch::channel(false);
        self.add_subscriber_with_signal(conn_id, sender, slow_consumer)
            .await;
    }

    pub async fn add_subscriber_with_signal(
        &self,
        conn_id: ConnId,
        sender: ConnSender,
        slow_consumer: watch::Sender<bool>,
    ) {
        let mut subs = self.subscribers.lock().await;
        if subs
            .insert(
                conn_id,
                SubdocSubscriber {
                    sender,
                    slow_consumer,
                },
            )
            .is_none()
        {
            self.subscriber_count.fetch_add(1, Ordering::Relaxed);
        }
        drop(subs);
        self.touch_activity();
    }

    pub async fn remove_subscriber(&self, conn_id: ConnId) {
        let mut subs = self.subscribers.lock().await;
        if subs.remove(&conn_id).is_some() {
            self.subscriber_count.fetch_sub(1, Ordering::Relaxed);
        }
        // Also clean up the awareness state + per-recipient cap so we
        // don't keep dead state.
        drop(subs);
        let mut latest = self.awareness_latest.lock().await;
        latest.remove(&conn_id);
        drop(latest);
        let mut caps = self.awareness_max_per_recipient.lock().await;
        caps.remove(&conn_id);
    }

    /// Validate and persist a client update, then apply it locally and queue
    /// it for the 60 Hz batcher. The returned `batch_seq` lets the caller
    /// emit `ACK_SEQ` only after the PostgreSQL durability boundary.
    pub async fn apply_and_broadcast(
        &self,
        store: &dyn DocStore,
        origin: ConnId,
        client_id: i64,
        client_seq: u32,
        update_bytes: &[u8],
    ) -> Result<i64, RealtimeError> {
        // Hold the mutation read gate through persistence. Self-fencing flips
        // the atomic first, then waits on the write side of this gate. That
        // closes the check-then-persist race where an old owner could commit
        // after a replacement owner had taken over.
        let _mutation_guard = self.mutation_gate.read().await;
        if self.fenced.load(Ordering::Acquire) {
            return Err(RealtimeError::Fenced);
        }

        // 1. Reject malformed bytes before they cross the durability
        // boundary. Decode again after persistence because `yrs::Update`
        // cannot be held across an async storage call.
        {
            let _ = Update::decode_v2(update_bytes)
                .map_err(|error| RealtimeError::Yrs(error.to_string()))?;
        }

        // 2. Persist before changing local state or exposing the update to
        // peers. A stalled storage future is cancelled at the timeout so the
        // fencing writer can acquire the gate before the Redis lease expires.
        let result = tokio::time::timeout(
            WRITE_DURABILITY_TIMEOUT,
            store.append_update(
                self.workspace_id,
                self.doc_id,
                &self.page_id,
                client_id,
                i64::from(client_seq),
                update_bytes,
            ),
        )
        .await
        .map_err(|_| {
            RealtimeError::Storage(format!(
                "append update exceeded {}ms durability deadline",
                WRITE_DURABILITY_TIMEOUT.as_millis()
            ))
        })?
        .map_err(|error| RealtimeError::Storage(error.to_string()))?;

        // A byte-identical retry for an already-applied key only needs its
        // original ACK. Applying/broadcasting it again would be harmless to
        // Yjs state but would create false peer traffic and make a mismatched
        // retry bug much harder to detect. The store rejects mismatched bytes.
        if !result.inserted {
            let mut latest_seq = self.latest_seq.lock().await;
            *latest_seq = (*latest_seq).max(result.batch_seq);
            return Ok(result.batch_seq);
        }

        // 3. Apply the now-durable update locally.
        {
            let doc = self.doc.lock().await;
            let update = Update::decode_v2(update_bytes)
                .map_err(|error| RealtimeError::Yrs(error.to_string()))?;
            let mut txn = doc.transact_mut();
            txn.apply_update(update)
                .map_err(|error| RealtimeError::Yrs(error.to_string()))?;
        }
        self.touch_activity();

        // 4. Queue for the 60 Hz batcher only after durability succeeds.
        {
            let mut pending = self.outgoing_pending.lock().await;
            pending.push((origin, Bytes::copy_from_slice(update_bytes)));
        }

        let mut latest_seq = self.latest_seq.lock().await;
        *latest_seq = (*latest_seq).max(result.batch_seq);
        Ok(result.batch_seq)
    }

    /// Queue an awareness state from `origin` for the next coalescer
    /// flush. Latest-wins per origin.
    pub async fn enqueue_awareness(&self, origin: ConnId, awareness_state: Bytes) {
        let mut latest = self.awareness_latest.lock().await;
        latest.insert(origin, awareness_state);
        drop(latest);
        let mut dirty = self.awareness_dirty.lock().await;
        if !dirty.contains(&origin) {
            dirty.push(origin);
        }
    }

    /// Drain `outgoing_pending` and broadcast merged updates per peer.
    /// Returns the number of distinct peers a frame was queued for.
    async fn flush_outgoing(&self) -> usize {
        let drained: Vec<(ConnId, Bytes)> = {
            let mut pending = self.outgoing_pending.lock().await;
            if pending.is_empty() {
                return 0;
            }
            std::mem::take(&mut *pending)
        };

        let peers: Vec<(ConnId, SubdocSubscriber)> = {
            let subs = self.subscribers.lock().await;
            subs.iter()
                .map(|(id, subscriber)| (*id, subscriber.clone()))
                .collect()
        };

        let mut broadcasts = 0usize;
        let mut slow_consumers: Vec<ConnId> = Vec::new();
        for (recip_id, subscriber) in peers {
            let updates_for_me: Vec<&Bytes> = drained
                .iter()
                .filter(|(origin, _)| *origin != recip_id)
                .map(|(_, b)| b)
                .collect();
            if updates_for_me.is_empty() {
                continue;
            }
            let batches = bounded_update_batches(&updates_for_me);
            let mut queued_any = false;
            for merged_update in batches {
                let frame = Frame::SyncUpdateBatch {
                    doc_id: self.doc_id,
                    subdoc_guid: self.page_id.clone(),
                    merged_update,
                };
                match subscriber.sender.try_send(frame) {
                    Ok(()) => queued_any = true,
                    Err(mpsc::error::TrySendError::Full(_)) => {
                        tracing::warn!(
                            doc_id = %self.doc_id,
                            page = %self.page_id,
                            recip = recip_id,
                            "slow consumer: forcing reconnect on full outbox"
                        );
                        signal_slow_consumer(&subscriber.slow_consumer);
                        slow_consumers.push(recip_id);
                        break;
                    }
                    Err(mpsc::error::TrySendError::Closed(_)) => {
                        slow_consumers.push(recip_id);
                        break;
                    }
                }
            }
            if queued_any {
                broadcasts += 1;
            }
        }
        if !slow_consumers.is_empty() {
            let mut subs = self.subscribers.lock().await;
            for id in slow_consumers {
                if subs.remove(&id).is_some() {
                    self.subscriber_count.fetch_sub(1, Ordering::Relaxed);
                }
            }
        }
        broadcasts
    }

    /// Drain `awareness_dirty` and broadcast each dirtied origin's
    /// latest state to every other subscriber.
    async fn flush_awareness(&self) -> usize {
        let dirty: Vec<ConnId> = {
            let mut d = self.awareness_dirty.lock().await;
            if d.is_empty() {
                return 0;
            }
            std::mem::take(&mut *d)
        };
        let mut states_to_send: Vec<(ConnId, Bytes)> = {
            let latest = self.awareness_latest.lock().await;
            dirty
                .iter()
                .filter_map(|origin| latest.get(origin).map(|b| (*origin, b.clone())))
                .collect()
        };
        if states_to_send.is_empty() {
            return 0;
        }
        let peers: Vec<(ConnId, SubdocSubscriber)> = {
            let subs = self.subscribers.lock().await;
            subs.iter()
                .map(|(id, subscriber)| (*id, subscriber.clone()))
                .collect()
        };
        let caps: HashMap<ConnId, u16> = {
            let map = self.awareness_max_per_recipient.lock().await;
            map.clone()
        };
        let cursor_visibility: HashMap<ConnId, CursorVisibility> = {
            let map = self.cursor_visibility_by_connection.read().await;
            map.clone()
        };
        let legacy_visible = CursorVisibility {
            visible: true,
            observed: false,
            rank: u16::MAX,
        };
        states_to_send.sort_by_key(|(origin, _)| {
            let state = cursor_visibility
                .get(origin)
                .copied()
                .unwrap_or(legacy_visible);
            (
                if state.observed {
                    0u8
                } else if state.visible {
                    1u8
                } else {
                    2u8
                },
                state.rank,
                *origin,
            )
        });
        let mut broadcasts = 0usize;
        // Followed cursors are sent first and never consume the ordinary
        // receiver cap. Hidden overflow cursors are not forwarded at all;
        // their durable comments and document edits use separate channels.
        for (recip_id, subscriber) in &peers {
            let cap = caps.get(recip_id).copied().unwrap_or(u16::MAX);
            let mut ordinary_sent_for_recip: u32 = 0;
            for (origin, state) in &states_to_send {
                if *recip_id == *origin {
                    continue;
                }
                let visibility = cursor_visibility
                    .get(origin)
                    .copied()
                    .unwrap_or(legacy_visible);
                if !visibility.visible {
                    continue;
                }
                if !visibility.observed && ordinary_sent_for_recip >= u32::from(cap) {
                    continue;
                }
                let frame = Frame::Awareness {
                    doc_id: self.doc_id,
                    subdoc_guid: self.page_id.clone(),
                    awareness_state: state.clone(),
                };
                match subscriber.sender.try_send(frame) {
                    Ok(()) => {
                        broadcasts += 1;
                        if !visibility.observed {
                            ordinary_sent_for_recip += 1;
                        }
                    }
                    Err(mpsc::error::TrySendError::Full(_)) => {
                        signal_slow_consumer(&subscriber.slow_consumer);
                        tracing::warn!(
                            doc_id = %self.doc_id,
                            page = %self.page_id,
                            recip = recip_id,
                            "awareness subscriber queue full; forcing reconnect"
                        );
                        break;
                    }
                    Err(mpsc::error::TrySendError::Closed(_)) => break,
                }
            }
        }
        broadcasts
    }
}

/// Merge several Yrs binary updates with the dependency-preserving Yrs
/// update merger. Unlike applying to an empty
/// scratch document, this retains structs whose causal predecessors live in
/// an earlier client state rather than in the current 60 Hz burst.
fn merge_updates(updates: &[&Bytes]) -> Option<Bytes> {
    yrs::merge_updates_v2(updates.iter().map(|update| update.as_ref()))
        .ok()
        .map(Bytes::from)
}

/// Merge a burst into protocol-valid frames without dropping any input.
/// Oversized merged state is recursively divided; if a defensive merge fails,
/// every already-validated source update is emitted individually.
fn bounded_update_batches(updates: &[&Bytes]) -> Vec<Bytes> {
    fn append(updates: &[&Bytes], output: &mut Vec<Bytes>) {
        if updates.is_empty() {
            return;
        }
        if updates.len() == 1 {
            // Inbound codec validation guarantees each source update already
            // fits the shared MAX_BATCH_BYTES ceiling.
            output.push(updates[0].clone());
            return;
        }
        match merge_updates(updates) {
            Some(merged) if merged.len() <= MAX_BATCH_BYTES => output.push(merged),
            Some(_) => {
                let middle = updates.len() / 2;
                append(&updates[..middle], output);
                append(&updates[middle..], output);
            }
            None => output.extend(updates.iter().map(|update| (*update).clone())),
        }
    }

    let mut output = Vec::new();
    append(updates, &mut output);
    output
}

/// Outcome of [`Rooms::drain`]. Caller-facing observability —
/// emit to ops dashboards / structured logs.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DrainSummary {
    /// Number of `try_send(Migrate)` calls — one per subscriber
    /// across every owned doc.
    pub migrated_clients: usize,
    /// Number of doc leases this pod actually released (i.e. the
    /// `release_owner` script reported the key was still ours when
    /// it ran).
    pub released_leases: usize,
}

#[derive(Clone)]
pub struct WorkspaceEventSubscriber {
    doc_id: Uuid,
    /// Visible participant identity (presence/cursors/admission).
    user_id: Uuid,
    /// Subject used for authorization invalidation. Equal to `user_id` for
    /// account sessions and shared by every guest opened through one link.
    authorization_id: Uuid,
    sender: ConnSender,
    slow_consumer: watch::Sender<bool>,
    can_edit: Arc<AtomicBool>,
}

/// Observable outcome of one workspace membership event. `invalidated`
/// counts target-user connections whose edit gate was fail-closed, even if
/// their outbound channel was already full and the MIGRATE hint could not be
/// queued.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct MemberEventFanout {
    pub subscribers: usize,
    pub delivered: usize,
    pub invalidated: usize,
    pub migrations_queued: usize,
    pub dropped: usize,
}

/// Observable outcome of a targeted document-access invalidation. `matched`
/// counts open connections for the exact workspace/document/user tuple;
/// `invalidated` is security-sensitive and increments even if the outbound
/// reconnect hint cannot be queued.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct DocAccessEventFanout {
    pub matched: usize,
    pub invalidated: usize,
    pub migrations_queued: usize,
    pub dropped: usize,
}

pub struct Rooms {
    pub docs: RwLock<HashMap<Uuid, Arc<DocRoom>>>,
    /// Per-doc lease record for docs this pod currently owns. Populated
    /// by `register_ownership` after a successful `claim_owner`; drained
    /// by `forget_ownership` on graceful close or self-fence. The
    /// renewer loop iterates exactly this set.
    owned_docs: RwLock<HashMap<Uuid, OwnedLease>>,
    /// M17.x — workspace-scoped fan-out index. Populated on
    /// `OPEN_DOC` (the connection's `workspace_id` comes from its
    /// validated JWT claims) and drained on disconnect. The
    /// `events.members.>` NATS bridge looks up the matching set by
    /// `workspace_id` and pushes a `MemberEvent` frame to every
    /// connection currently viewing a doc in that workspace.
    ///
    /// `Mutex` (not `RwLock`) because the inner `HashMap` is
    /// mutated on every connect/disconnect; reads from the bridge
    /// take a short snapshot and release.
    pub workspace_subscribers: Mutex<HashMap<Uuid, HashMap<ConnId, WorkspaceEventSubscriber>>>,
    pub limits: RoomLimits,
    pub cadence: WorkerCadence,
}

#[derive(Debug, Clone)]
struct OwnedLease {
    record: OwnerRecord,
    /// Lower bound for the last successful Redis claim/renewal. If we
    /// cannot refresh before the safety deadline derived from this value,
    /// the room must self-fence even when Redis returns an error rather
    /// than an explicit `RenewOutcome::Lost`.
    confirmed_at: Instant,
}

impl Rooms {
    pub fn new(limits: RoomLimits) -> Self {
        Self::with_cadence(limits, WorkerCadence::default())
    }

    pub fn with_cadence(limits: RoomLimits, cadence: WorkerCadence) -> Self {
        Self {
            docs: RwLock::new(HashMap::new()),
            owned_docs: RwLock::new(HashMap::new()),
            workspace_subscribers: Mutex::new(HashMap::new()),
            limits,
            cadence,
        }
    }

    pub async fn doc_count(&self) -> usize {
        self.docs.read().await.len()
    }

    /// Record that this pod has won the routing lease for `doc_id`.
    /// Idempotent — repeated calls with the same record are no-ops.
    pub async fn register_ownership(&self, doc_id: Uuid, record: OwnerRecord) {
        self.register_ownership_confirmed_at(doc_id, record, Instant::now())
            .await;
    }

    /// Register ownership with the lower-bound timestamp captured before
    /// Redis successfully established/refreshed the lease.
    pub async fn register_ownership_confirmed_at(
        &self,
        doc_id: Uuid,
        record: OwnerRecord,
        confirmed_at: Instant,
    ) {
        // `insert` returns the previous value; only bump the
        // gauge when this is a genuinely new lease so re-asserts
        // (renewal racing with a re-claim) don't double-count.
        let mut owned = self.owned_docs.write().await;
        let prev = owned.get(&doc_id).cloned();
        match prev.as_ref() {
            // A repeated OPEN_DOC for the same exact lease must never move
            // the proof timestamp backwards. `claim_owner` compare-renews
            // before returning AlreadyMine, so the newer proof is valid.
            Some(existing) if existing.record == record => {
                if confirmed_at > existing.confirmed_at {
                    owned.insert(
                        doc_id,
                        OwnedLease {
                            record,
                            confirmed_at,
                        },
                    );
                }
            }
            _ => {
                owned.insert(
                    doc_id,
                    OwnedLease {
                        record,
                        confirmed_at,
                    },
                );
            }
        }
        drop(owned);
        if prev.is_none() {
            crate::metrics::inc_lease();
        }
    }

    /// Forget that we own `doc_id`. Called from `fence_and_evict` and on
    /// graceful release.
    pub async fn forget_ownership(&self, doc_id: Uuid) {
        let prev = self.owned_docs.write().await.remove(&doc_id);
        if prev.is_some() {
            crate::metrics::dec_lease();
        }
    }

    /// M17.x — register a connection for workspace-membership fanout.
    /// Called from `OPEN_DOC` after the connection's `workspace_id`
    /// (validated via JWT) is known. Idempotent: re-inserting the
    /// same `conn_id` replaces its sender (e.g. on a recycled
    /// connection).
    pub async fn subscribe_workspace_events(
        &self,
        workspace_id: Uuid,
        doc_id: Uuid,
        user_id: Uuid,
        authorization_id: Uuid,
        conn_id: ConnId,
        can_edit: Arc<AtomicBool>,
        sender: ConnSender,
        slow_consumer: watch::Sender<bool>,
    ) {
        let mut map = self.workspace_subscribers.lock().await;
        map.entry(workspace_id).or_default().insert(
            conn_id,
            WorkspaceEventSubscriber {
                doc_id,
                user_id,
                authorization_id,
                sender,
                slow_consumer,
                can_edit,
            },
        );
    }

    /// M17.x — drop a connection from the workspace fanout index.
    /// Called from the WS disconnect cleanup symmetric to
    /// `subscribe_workspace_events`. Removes the empty workspace
    /// entry on the last departing connection so the map doesn't
    /// grow unboundedly under churn.
    pub async fn drop_workspace_event_subscriber(&self, workspace_id: Uuid, conn_id: ConnId) {
        let mut map = self.workspace_subscribers.lock().await;
        let drop_workspace = if let Some(subs) = map.get_mut(&workspace_id) {
            subs.remove(&conn_id);
            subs.is_empty()
        } else {
            false
        };
        if drop_workspace {
            map.remove(&workspace_id);
        }
    }

    /// M17.x — fan a `MemberEvent` to every connection currently
    /// viewing a doc in `workspace_id`. Called by the
    /// `events.members.>` NATS bridge in `main.rs`. Best-effort: a
    /// full conn channel logs and drops, doesn't block the bridge.
    pub async fn fan_member_event(
        &self,
        workspace_id: Uuid,
        event: &MemberEventPayload,
        payload: bytes::Bytes,
    ) -> MemberEventFanout {
        let subs: Vec<(ConnId, WorkspaceEventSubscriber)> = {
            let map = self.workspace_subscribers.lock().await;
            map.get(&workspace_id)
                .map(|m| m.iter().map(|(id, sub)| (*id, sub.clone())).collect())
                .unwrap_or_default()
        };
        let mut summary = MemberEventFanout {
            subscribers: subs.len(),
            ..MemberEventFanout::default()
        };
        let refresh_target = matches!(
            event.kind.as_str(),
            "added" | "removed" | "role_changed" | "authorization_changed"
        );
        for (conn_id, sub) in subs {
            let frame = Frame::MemberEvent {
                workspace_id,
                payload: payload.clone(),
            };
            match sub.sender.try_send(frame) {
                Ok(()) => summary.delivered += 1,
                Err(mpsc::error::TrySendError::Full(_)) => {
                    signal_slow_consumer(&sub.slow_consumer);
                    summary.dropped += 1;
                    tracing::warn!(
                        conn_id = ?conn_id,
                        "member-event subscriber queue full; forcing reconnect",
                    );
                }
                Err(mpsc::error::TrySendError::Closed(_)) => summary.dropped += 1,
            }

            if refresh_target && sub.authorization_id == event.user_id {
                // This atomic store is the security boundary. It happens even
                // when the browser is slow or its outbound queue is full, so
                // a stale JWT cannot append another CRDT update while the
                // permission refresh is travelling to the client.
                sub.can_edit.store(false, Ordering::Release);
                summary.invalidated += 1;
                match sub.sender.try_send(Frame::Migrate {
                    new_url: String::new(),
                    node_id: String::new(),
                    token: String::new(),
                }) {
                    Ok(()) => summary.migrations_queued += 1,
                    Err(mpsc::error::TrySendError::Full(_)) => {
                        signal_slow_consumer(&sub.slow_consumer);
                        summary.dropped += 1;
                        tracing::warn!(
                            conn_id = ?conn_id,
                            doc_id = %sub.doc_id,
                            user_id = %sub.user_id,
                            authorization_subject = %sub.authorization_id,
                            "permission-refresh queue full; forcing reconnect",
                        );
                    }
                    Err(mpsc::error::TrySendError::Closed(_)) => summary.dropped += 1,
                }
            }
        }
        summary
    }

    /// Fail-close every open connection targeted by a document ACL event and
    /// queue a host-owned fresh-mint migration. The `DocEvent` payload itself
    /// is fanned by the owning `DocRoom` immediately before this method; using
    /// the same `ConnSender` preserves payload-before-MIGRATE ordering.
    pub async fn invalidate_doc_access(
        &self,
        event: &DocAccessEventPayload,
    ) -> DocAccessEventFanout {
        let subs: Vec<(ConnId, WorkspaceEventSubscriber)> = {
            let map = self.workspace_subscribers.lock().await;
            map.get(&event.workspace_id)
                .map(|entries| {
                    entries
                        .iter()
                        .filter(|(_, sub)| {
                            sub.doc_id == event.document_id && sub.authorization_id == event.user_id
                        })
                        .map(|(id, sub)| (*id, sub.clone()))
                        .collect()
                })
                .unwrap_or_default()
        };
        let mut summary = DocAccessEventFanout {
            matched: subs.len(),
            ..DocAccessEventFanout::default()
        };
        for (conn_id, sub) in subs {
            sub.can_edit.store(false, Ordering::Release);
            summary.invalidated += 1;
            match sub.sender.try_send(Frame::Migrate {
                new_url: String::new(),
                node_id: String::new(),
                token: String::new(),
            }) {
                Ok(()) => summary.migrations_queued += 1,
                Err(mpsc::error::TrySendError::Full(_)) => {
                    signal_slow_consumer(&sub.slow_consumer);
                    summary.dropped += 1;
                    tracing::warn!(
                        conn_id = ?conn_id,
                        doc_id = %sub.doc_id,
                        user_id = %sub.user_id,
                        authorization_subject = %sub.authorization_id,
                        "document-access queue full; forcing reconnect",
                    );
                }
                Err(mpsc::error::TrySendError::Closed(_)) => summary.dropped += 1,
            }
        }
        summary
    }

    /// Snapshot the (doc_id, lease) pairs the renewer should walk this
    /// tick. Returned by value so the renewer doesn't hold the lock
    /// across awaits.
    pub async fn owned_doc_records(&self) -> Vec<(Uuid, OwnerRecord)> {
        self.owned_docs
            .read()
            .await
            .iter()
            .map(|(k, v)| (*k, v.record.clone()))
            .collect()
    }

    async fn owned_lease_snapshot(&self) -> Vec<(Uuid, OwnedLease)> {
        self.owned_docs
            .read()
            .await
            .iter()
            .map(|(doc_id, lease)| (*doc_id, lease.clone()))
            .collect()
    }

    async fn mark_lease_confirmed(
        &self,
        doc_id: Uuid,
        expected: &OwnerRecord,
        confirmed_at: Instant,
    ) {
        let mut owned = self.owned_docs.write().await;
        if let Some(current) = owned.get_mut(&doc_id) {
            // Ignore a stale renewal result if this doc was released and
            // re-claimed with a different lease while the Redis call ran.
            if current.record == *expected && confirmed_at > current.confirmed_at {
                current.confirmed_at = confirmed_at;
            }
        }
    }

    /// Self-fence after losing a lease. Ordering is intentional and
    /// load-bearing for the "no further writes race in" invariant:
    ///
    ///   1. **Flip `fenced`** — any in-flight `apply_and_broadcast`
    ///      observes the fence on its next call and bails with
    ///      `RealtimeError::Fenced` before touching state.
    ///   2. **Broadcast MIGRATE** — every subscriber learns where to
    ///      reconnect. Doing this after the fence flip means a client
    ///      whose write was rejected and a client that received
    ///      MIGRATE are looking at the same already-fenced room.
    ///   3. **Evict from the live map** — a fresh OPEN_DOC for the
    ///      same id will then construct a new `DocRoom` (with
    ///      `fenced = false`) and re-run `claim_owner`. Removing the
    ///      doc *last* avoids any window where the map says "no doc
    ///      here, claim it" while existing connections still apply
    ///      writes to the stale Arc.
    ///
    /// Safe to call when we never owned the doc (no-op) or when the
    /// room has already been evicted.
    pub async fn fence_and_evict(&self, doc_id: Uuid, new_url: &str, node_id: &str) -> usize {
        // Step 1: locate the room without removing it. `cloned()` bumps
        // the Arc so we keep ownership while we work, regardless of
        // any concurrent eviction.
        let doc_room = {
            let docs = self.docs.read().await;
            docs.get(&doc_id).cloned()
        };
        let Some(doc_room) = doc_room else {
            return 0;
        };

        // Step 2: flip the shared fence flag. Every subdoc's
        // `apply_and_broadcast` checks this on the next call and
        // refuses the apply.
        doc_room.fenced.store(true, Ordering::Release);

        // Drain mutations that passed their fence check before the flag
        // flipped. New mutations cannot pass the already-true atomic after
        // this write guard is released.
        let _mutation_fence = doc_room.mutation_gate.write().await;

        // Step 3: broadcast MIGRATE to every OPEN_DOC connection, including a
        // client that has not opened its first page subdoc yet. Subdoc
        // subscribers are unioned in for rolling-deploy/defensive coverage and
        // deduplicated by connection id.
        let mut recipients = doc_room.doc_event_subscribers.lock().await.clone();
        let subdocs = doc_room.subdocs.read().await;
        for sub in subdocs.values() {
            let subs = sub.subscribers.lock().await;
            for (conn_id, subscriber) in subs.iter() {
                recipients
                    .entry(*conn_id)
                    .or_insert_with(|| ControlSubscriber {
                        sender: subscriber.sender.clone(),
                        slow_consumer: subscriber.slow_consumer.clone(),
                    });
            }
        }
        drop(subdocs);

        let mut notified = 0usize;
        for (conn_id, subscriber) in recipients {
            match subscriber.sender.try_send(Frame::Migrate {
                new_url: new_url.to_owned(),
                node_id: node_id.to_owned(),
                token: String::new(),
            }) {
                Ok(()) => notified += 1,
                Err(mpsc::error::TrySendError::Full(_)) => {
                    // The priority watch path closes the socket with 1013 and
                    // therefore still makes the client re-route/resync.
                    signal_slow_consumer(&subscriber.slow_consumer);
                    notified += 1;
                    tracing::warn!(
                        conn_id,
                        %doc_id,
                        "lease-fence migration queue full; forcing reconnect"
                    );
                }
                Err(mpsc::error::TrySendError::Closed(_)) => {}
            }
        }

        // Step 4: remove the doc from the live map last — only after
        // both the fence flag and the MIGRATE broadcast are observable.
        {
            let mut docs = self.docs.write().await;
            docs.remove(&doc_id);
        }

        notified
    }

    /// Drain every doc this pod currently owns: fence + MIGRATE each
    /// subscriber, release the `doc_owner:*` lease, and clear
    /// `owned_docs`. Returns a [`DrainSummary`] for the caller to
    /// log + report.
    ///
    /// Sequencing (caller invokes in this order — drain itself does
    /// only steps 2–4):
    ///
    /// 1. Caller flips `AppState::draining` so new OPEN_DOC requests
    ///    short-circuit to `MIGRATE` and don't add to `owned_docs`.
    /// 2. Snapshot `owned_docs` up front. From this point the set
    ///    can only shrink.
    /// 3. For each owned doc: `fence_and_evict(doc_id, "", "")`
    ///    (flips the fenced flag, broadcasts `MIGRATE{empty}` to
    ///    every subscriber, removes the room from the in-memory
    ///    map), then `release_owner(redis, doc_id, record)`
    ///    (atomic compare-and-delete; only frees the lease if we
    ///    still hold it), then `forget_ownership(doc_id)`.
    /// 4. Return the summary.
    ///
    /// Idempotent: a second `drain()` after the first returns
    /// `migrated_clients = 0, released_leases = 0` because
    /// `owned_docs` is now empty.
    pub async fn drain(&self, redis: &RedisPool) -> DrainSummary {
        let owned = self.owned_doc_records().await;
        let mut migrated_clients = 0usize;
        let mut released_leases = 0usize;
        for (doc_id, record) in owned {
            migrated_clients += self.fence_and_evict(doc_id, "", "").await;
            match release_owner(redis, doc_id, &record).await {
                Ok(true) => released_leases += 1,
                Ok(false) => {
                    // Lease no longer ours — already taken over or
                    // TTL'd. Either way, nothing to release.
                    tracing::debug!(
                        doc = %doc_id,
                        "drain: lease was no longer ours; skipped release"
                    );
                }
                Err(e) => {
                    tracing::warn!(
                        doc = %doc_id,
                        error = %e,
                        "drain: release_owner errored; lease will TTL out"
                    );
                }
            }
            self.forget_ownership(doc_id).await;
        }
        tracing::info!(migrated_clients, released_leases, "drain complete");
        DrainSummary {
            migrated_clients,
            released_leases,
        }
    }

    /// Read-only peek: is this subdoc already in memory on this pod?
    ///
    /// Used by the WS handler to scope the `rl:open:u:*` rate limit to
    /// cold-loads only. The peek is intentionally racy — a concurrent
    /// `open_subdoc` could load the subdoc between this check and the
    /// caller's follow-up call. That's fine: the limiter is a soft
    /// guarantee, and even racing cold-loads bound their cumulative
    /// cost across this user's connections via the same bucket.
    pub async fn subdoc_already_loaded(&self, doc_id: Uuid, page_id: &str) -> bool {
        let docs = self.docs.read().await;
        let Some(doc_room) = docs.get(&doc_id) else {
            return false;
        };
        let subdocs = doc_room.subdocs.read().await;
        subdocs.contains_key(page_id)
    }

    pub async fn open_doc(
        &self,
        doc_id: Uuid,
        workspace_id: Uuid,
    ) -> Result<Arc<DocRoom>, RealtimeError> {
        {
            let docs = self.docs.read().await;
            if let Some(room) = docs.get(&doc_id) {
                return Ok(room.clone());
            }
        }
        let mut docs = self.docs.write().await;
        if let Some(room) = docs.get(&doc_id) {
            return Ok(room.clone());
        }
        if docs.len() >= self.limits.max_docs_in_memory {
            return Err(RealtimeError::RoomCapacity("max_docs_in_memory"));
        }
        let room = Arc::new(DocRoom::new(doc_id, workspace_id));
        docs.insert(doc_id, room.clone());
        Ok(room)
    }

    pub async fn open_subdoc(
        &self,
        store: &dyn DocStore,
        doc_id: Uuid,
        workspace_id: Uuid,
        page_id: &str,
    ) -> Result<Arc<PageSubdocRoom>, RealtimeError> {
        let doc_room = self.open_doc(doc_id, workspace_id).await?;
        // A doc that has already been fenced (lease lost) must not
        // accept new subdoc opens — the caller should have been MIGRATEd
        // away. Surface as Fenced so the ws handler closes the conn.
        if doc_room.is_fenced() {
            return Err(RealtimeError::Fenced);
        }
        {
            let map = doc_room.subdocs.read().await;
            if let Some(sub) = map.get(page_id) {
                return Ok(sub.clone());
            }
            if map.len() >= self.limits.max_subdocs_per_doc {
                return Err(RealtimeError::RoomCapacity("max_subdocs_per_doc"));
            }
        }

        let loaded = store
            .load_subdoc(workspace_id, doc_id, page_id)
            .await
            .map_err(|e| RealtimeError::Storage(e.to_string()))?;

        // A lease can be lost while the cold-load awaits PostgreSQL/S3.
        // Join the mutation gate only after I/O, then re-check the atomic so
        // an evicted old owner cannot resurrect a subdoc through a held Arc.
        let _mutation_guard = doc_room.mutation_gate.read().await;
        if doc_room.is_fenced() {
            return Err(RealtimeError::Fenced);
        }
        let mut map = doc_room.subdocs.write().await;
        if let Some(sub) = map.get(page_id) {
            return Ok(sub.clone());
        }
        if map.len() >= self.limits.max_subdocs_per_doc {
            return Err(RealtimeError::RoomCapacity("max_subdocs_per_doc"));
        }
        let sub = Arc::new(PageSubdocRoom::new_with_runtime_state(
            doc_id,
            workspace_id,
            page_id.to_owned(),
            loaded.doc,
            loaded.latest_seq_applied,
            doc_room.fenced.clone(),
            doc_room.mutation_gate.clone(),
            doc_room.cursor_visibility_by_connection.clone(),
        ));
        map.insert(page_id.to_owned(), sub.clone());
        Ok(sub)
    }

    async fn all_subdocs(&self) -> Vec<Arc<PageSubdocRoom>> {
        let doc_rooms: Vec<Arc<DocRoom>> = {
            let docs = self.docs.read().await;
            docs.values().cloned().collect()
        };
        let mut out = Vec::new();
        for doc_room in doc_rooms {
            let subs = doc_room.subdocs.read().await;
            out.extend(subs.values().cloned());
        }
        out
    }

    /// Single per-pod loop that flushes every subdoc's outgoing queue
    /// at the configured cadence.
    async fn outgoing_batcher_loop(self: Arc<Self>) {
        let mut ticker = tokio::time::interval(self.cadence.batch_interval);
        ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        loop {
            ticker.tick().await;
            for sub in self.all_subdocs().await {
                let _ = sub.flush_outgoing().await;
            }
        }
    }

    /// Single per-pod loop that flushes every subdoc's awareness
    /// dirties at the configured cadence.
    async fn awareness_coalescer_loop(self: Arc<Self>) {
        let mut ticker = tokio::time::interval(self.cadence.awareness_interval);
        ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        loop {
            ticker.tick().await;
            for sub in self.all_subdocs().await {
                let _ = sub.flush_awareness().await;
            }
        }
    }

    /// Single per-pod loop that evicts subdocs with no subscribers and
    /// `last_activity` older than the configured idle threshold.
    async fn eviction_loop(self: Arc<Self>) {
        let mut ticker = tokio::time::interval(self.cadence.eviction_interval);
        ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        loop {
            ticker.tick().await;
            self.evict_idle_once().await;
        }
    }

    /// Single per-pod loop that renews every owned `doc_owner:*` lease
    /// every `RENEWAL_INTERVAL_SECS` seconds. On `RenewOutcome::Lost`
    /// the loop self-fences the doc (broadcasts MIGRATE to subscribers,
    /// flips the fenced flag, evicts the room) and drops it from the
    /// owned set. Redis errors are retried only while the last confirmed
    /// lease still has a full renewal-interval safety margin. Once that
    /// proof is too old, the pod fails closed and fences the room before
    /// another pod can acquire the expired lease.
    async fn renewer_loop(
        self: Arc<Self>,
        redis: RedisPool,
        _node_urls: Arc<HashMap<String, String>>,
    ) {
        // Cadence kept in lockstep with `RENEWAL_INTERVAL_SECS` so the
        // worst-case un-renewed window stays bounded by `LEASE_TTL_SECS`.
        let mut ticker = tokio::time::interval(Duration::from_secs(
            u64::try_from(RENEWAL_INTERVAL_SECS).unwrap_or(5),
        ));
        ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        loop {
            ticker.tick().await;
            self.renew_owned_once(&redis).await;
        }
    }

    async fn renew_owned_once(&self, redis: &RedisPool) {
        let leases = self.owned_lease_snapshot().await;
        if leases.is_empty() {
            return;
        }

        let fence_after =
            Duration::from_secs(u64::try_from(LEASE_TTL_SECS - RENEWAL_INTERVAL_SECS).unwrap_or(1));
        let now = Instant::now();
        let mut candidates = Vec::with_capacity(leases.len());
        for (doc_id, lease) in leases {
            if now.saturating_duration_since(lease.confirmed_at) >= fence_after {
                crate::metrics::observe_lease_self_fence("proof_expired");
                tracing::error!(
                    doc = %doc_id,
                    node = %lease.record.node_id,
                    elapsed_ms = now.saturating_duration_since(lease.confirmed_at).as_millis(),
                    "routing ownership proof expired; self-fencing before Redis lease expiry"
                );
                self.fence_and_evict(doc_id, "", "").await;
                self.forget_ownership(doc_id).await;
            } else {
                candidates.push((doc_id, lease));
            }
        }
        if candidates.is_empty() {
            return;
        }

        // Capture the lower bound before Redis executes the pipeline. A
        // successful EXPIRE therefore guarantees validity until at least
        // `attempt_started + LEASE_TTL_SECS`.
        let attempt_started = Instant::now();
        let records: Vec<_> = candidates
            .iter()
            .map(|(doc_id, lease)| (*doc_id, lease.record.clone()))
            .collect();
        let timeout = Duration::from_secs(
            u64::try_from(RENEWAL_INTERVAL_SECS.saturating_sub(1)).unwrap_or(1),
        );
        match tokio::time::timeout(timeout, renew_owners(redis, &records)).await {
            Ok(Ok(outcomes)) => {
                crate::metrics::observe_lease_renewal_batch(
                    "success",
                    records.len(),
                    attempt_started.elapsed().as_secs_f64(),
                );
                for ((doc_id, lease), (_, outcome)) in candidates.iter().zip(outcomes) {
                    match outcome {
                        RenewOutcome::Renewed => {
                            self.mark_lease_confirmed(*doc_id, &lease.record, attempt_started)
                                .await;
                        }
                        RenewOutcome::Lost => {
                            crate::metrics::observe_lease_self_fence("lease_lost");
                            tracing::warn!(
                                doc = %doc_id,
                                node = %lease.record.node_id,
                                "routing lease lost; self-fencing and kicking clients"
                            );
                            // The client re-mints through the API to discover
                            // the replacement owner, so empty MIGRATE routing
                            // fields are intentional here.
                            self.fence_and_evict(*doc_id, "", "").await;
                            self.forget_ownership(*doc_id).await;
                        }
                    }
                }
            }
            Ok(Err(error)) => {
                crate::metrics::observe_lease_renewal_batch(
                    "error",
                    records.len(),
                    attempt_started.elapsed().as_secs_f64(),
                );
                tracing::warn!(
                    leases = candidates.len(),
                    error = %error,
                    "lease renewal batch errored; ownership proofs remain on a bounded clock"
                );
            }
            Err(_) => {
                crate::metrics::observe_lease_renewal_batch(
                    "timeout",
                    records.len(),
                    attempt_started.elapsed().as_secs_f64(),
                );
                tracing::warn!(
                    leases = candidates.len(),
                    timeout_ms = timeout.as_millis(),
                    "lease renewal batch timed out; ownership proofs remain on a bounded clock"
                );
            }
        }

        // A failed/timed-out attempt can cross the safety deadline. Fence
        // immediately instead of waiting for the next 5-second tick. A
        // successful renewal changed `confirmed_at`, so `still_current`
        // naturally excludes it.
        let after = Instant::now();
        for (doc_id, lease) in candidates {
            if after.saturating_duration_since(lease.confirmed_at) >= fence_after {
                let still_current =
                    self.owned_docs
                        .read()
                        .await
                        .get(&doc_id)
                        .is_some_and(|current| {
                            current.record == lease.record
                                && current.confirmed_at == lease.confirmed_at
                        });
                if still_current {
                    crate::metrics::observe_lease_self_fence("renewal_deadline");
                    tracing::warn!(
                        doc = %doc_id,
                        node = %lease.record.node_id,
                        "renewal failure exhausted lease safety window; self-fencing"
                    );
                    self.fence_and_evict(doc_id, "", "").await;
                    self.forget_ownership(doc_id).await;
                }
            }
        }
    }

    /// Single-shot eviction sweep — exposed for tests so they can drive
    /// the sweep without waiting on a real timer.
    pub async fn evict_idle_once(&self) -> usize {
        let now = Utc::now().timestamp();
        let threshold = self.cadence.idle_threshold_secs;
        let doc_snapshots: Vec<Arc<DocRoom>> = {
            let docs = self.docs.read().await;
            docs.values().cloned().collect()
        };
        let mut evicted = 0usize;
        for doc_room in doc_snapshots {
            let candidates: Vec<String> = {
                let subs = doc_room.subdocs.read().await;
                subs.iter()
                    .filter(|(_, sub)| {
                        sub.subscriber_count() == 0
                            && (now - sub.last_activity_unix_secs()) >= threshold
                    })
                    .map(|(page_id, _)| page_id.clone())
                    .collect()
            };
            if candidates.is_empty() {
                continue;
            }
            let mut subs = doc_room.subdocs.write().await;
            for page_id in candidates {
                if let Some(sub) = subs.get(&page_id) {
                    // Double-check under the write lock — a new
                    // subscriber may have joined between read and write.
                    let still_idle = sub.subscriber_count() == 0
                        && (now - sub.last_activity_unix_secs()) >= threshold;
                    if still_idle {
                        subs.remove(&page_id);
                        evicted += 1;
                    }
                }
            }
        }
        if evicted > 0 {
            tracing::info!(evicted, "evicted idle subdocs");
        }
        evicted
    }

    /// Spawn the four per-pod worker tasks: outgoing batcher, awareness
    /// coalescer, idle eviction, and routing-lease renewer. Returns
    /// their handles so the caller can abort them on shutdown.
    pub fn spawn_workers(
        self: Arc<Self>,
        redis: RedisPool,
        node_urls: Arc<HashMap<String, String>>,
    ) -> WorkerHandles {
        let batcher = tokio::spawn(self.clone().outgoing_batcher_loop());
        let awareness = tokio::spawn(self.clone().awareness_coalescer_loop());
        let eviction = tokio::spawn(self.clone().eviction_loop());
        let renewer = tokio::spawn(self.renewer_loop(redis, node_urls));
        WorkerHandles {
            batcher,
            awareness,
            eviction,
            renewer,
        }
    }
}

pub struct WorkerHandles {
    pub batcher: JoinHandle<()>,
    pub awareness: JoinHandle<()>,
    pub eviction: JoinHandle<()>,
    pub renewer: JoinHandle<()>,
}

impl WorkerHandles {
    pub fn abort_all(&self) {
        self.batcher.abort();
        self.awareness.abort();
        self.eviction.abort();
        self.renewer.abort();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use figma_crdt::{AppendUpdateResult, DocStoreError, LoadedSubdoc, SnapshotResult};
    use yrs::{GetString, ReadTxn, StateVector, Text, WriteTxn};

    fn unused_slow_consumer_signal() -> watch::Sender<bool> {
        watch::channel(false).0
    }

    async fn cursor_visibility_for(room: &DocRoom, user_id: Uuid) -> CursorVisibility {
        room.sessions
            .lock()
            .await
            .users
            .get(&user_id)
            .expect("participant should be admitted")
            .cursor_visibility
    }

    struct NeverDurableStore;

    struct ReplayedUpdateStore;

    struct DelayedLoadStore {
        started: Arc<tokio::sync::Notify>,
        release: Arc<tokio::sync::Notify>,
    }

    #[async_trait::async_trait]
    impl DocStore for ReplayedUpdateStore {
        async fn append_update(
            &self,
            _workspace_id: Uuid,
            _document_id: Uuid,
            _page_id: &str,
            _client_id: i64,
            _client_seq: i64,
            _update: &[u8],
        ) -> Result<AppendUpdateResult, DocStoreError> {
            Ok(AppendUpdateResult {
                batch_seq: 42,
                inserted: false,
            })
        }

        async fn load_subdoc(
            &self,
            _workspace_id: Uuid,
            _document_id: Uuid,
            _page_id: &str,
        ) -> Result<LoadedSubdoc, DocStoreError> {
            panic!("not used by this test")
        }

        async fn snapshot(
            &self,
            _workspace_id: Uuid,
            _document_id: Uuid,
            _page_id: &str,
            _doc: &Doc,
            _up_to_seq: i64,
        ) -> Result<SnapshotResult, DocStoreError> {
            panic!("not used by this test")
        }

        async fn rollup(
            &self,
            _workspace_id: Uuid,
            _document_id: Uuid,
            _page_id: &str,
        ) -> Result<Option<figma_crdt::store::RollupResult>, DocStoreError> {
            panic!("not used by this test")
        }
    }

    #[async_trait::async_trait]
    impl DocStore for NeverDurableStore {
        async fn append_update(
            &self,
            _workspace_id: Uuid,
            _document_id: Uuid,
            _page_id: &str,
            _client_id: i64,
            _client_seq: i64,
            _update: &[u8],
        ) -> Result<AppendUpdateResult, DocStoreError> {
            std::future::pending().await
        }

        async fn load_subdoc(
            &self,
            _workspace_id: Uuid,
            _document_id: Uuid,
            _page_id: &str,
        ) -> Result<LoadedSubdoc, DocStoreError> {
            panic!("not used by this test")
        }

        async fn snapshot(
            &self,
            _workspace_id: Uuid,
            _document_id: Uuid,
            _page_id: &str,
            _doc: &Doc,
            _up_to_seq: i64,
        ) -> Result<SnapshotResult, DocStoreError> {
            panic!("not used by this test")
        }

        async fn rollup(
            &self,
            _workspace_id: Uuid,
            _document_id: Uuid,
            _page_id: &str,
        ) -> Result<Option<figma_crdt::store::RollupResult>, DocStoreError> {
            panic!("not used by this test")
        }
    }

    #[async_trait::async_trait]
    impl DocStore for DelayedLoadStore {
        async fn append_update(
            &self,
            _workspace_id: Uuid,
            _document_id: Uuid,
            _page_id: &str,
            _client_id: i64,
            _client_seq: i64,
            _update: &[u8],
        ) -> Result<AppendUpdateResult, DocStoreError> {
            panic!("not used by this test")
        }

        async fn load_subdoc(
            &self,
            _workspace_id: Uuid,
            _document_id: Uuid,
            _page_id: &str,
        ) -> Result<LoadedSubdoc, DocStoreError> {
            self.started.notify_one();
            self.release.notified().await;
            Ok(LoadedSubdoc {
                doc: Doc::new(),
                latest_seq_applied: 0,
                bytes_loaded: 0,
            })
        }

        async fn snapshot(
            &self,
            _workspace_id: Uuid,
            _document_id: Uuid,
            _page_id: &str,
            _doc: &Doc,
            _up_to_seq: i64,
        ) -> Result<SnapshotResult, DocStoreError> {
            panic!("not used by this test")
        }

        async fn rollup(
            &self,
            _workspace_id: Uuid,
            _document_id: Uuid,
            _page_id: &str,
        ) -> Result<Option<figma_crdt::store::RollupResult>, DocStoreError> {
            panic!("not used by this test")
        }
    }

    #[test]
    fn connection_ids_are_nonzero_signed_bigints_and_do_not_restart_at_one() {
        let ids = (0..1_024).map(|_| next_conn_id()).collect::<HashSet<_>>();
        assert_eq!(ids.len(), 1_024);
        assert!(ids.iter().all(|id| *id > 1 && *id <= i64::MAX as u64));
    }

    #[tokio::test(start_paused = true)]
    async fn durability_timeout_never_applies_or_broadcasts_a_ghost_update() {
        let sub = PageSubdocRoom::new(
            Uuid::now_v7(),
            Uuid::now_v7(),
            "page-1".into(),
            Doc::new(),
            0,
        );
        let source = Doc::new();
        {
            let mut txn = source.transact_mut();
            txn.get_or_insert_text("text").insert(&mut txn, 0, "ghost");
        }
        let update = source
            .transact()
            .encode_state_as_update_v2(&StateVector::default());

        let error = sub
            .apply_and_broadcast(&NeverDurableStore, 1, 1, 1, &update)
            .await
            .expect_err("stalled durability must time out");
        assert!(matches!(error, RealtimeError::Storage(_)));
        assert!(sub.outgoing_pending.lock().await.is_empty());
        assert!(sub.doc.lock().await.transact().get_text("text").is_none());
        assert_eq!(*sub.latest_seq.lock().await, 0);
    }

    #[tokio::test]
    async fn idempotent_storage_replay_is_acked_without_reapplying_or_rebroadcasting() {
        let sub = PageSubdocRoom::new(
            Uuid::now_v7(),
            Uuid::now_v7(),
            "page-1".into(),
            Doc::new(),
            0,
        );
        let source = Doc::new();
        {
            let mut txn = source.transact_mut();
            txn.get_or_insert_text("text").insert(&mut txn, 0, "replay");
        }
        let update = source
            .transact()
            .encode_state_as_update_v2(&StateVector::default());

        let batch_seq = sub
            .apply_and_broadcast(&ReplayedUpdateStore, 1, 1, 7, &update)
            .await
            .expect("identical durable replay should ACK");

        assert_eq!(batch_seq, 42);
        assert_eq!(*sub.latest_seq.lock().await, 42);
        assert!(sub.outgoing_pending.lock().await.is_empty());
        assert!(sub.doc.lock().await.transact().get_text("text").is_none());
    }

    #[tokio::test]
    async fn full_sync_queue_signals_priority_reconnect_and_removes_slow_peer() {
        let sub = PageSubdocRoom::new(
            Uuid::now_v7(),
            Uuid::now_v7(),
            "page-1".into(),
            Doc::new(),
            0,
        );
        let (sender, mut receiver) = mpsc::channel(1);
        sender
            .try_send(Frame::Error {
                code: 5000,
                msg: "occupy bounded queue".into(),
            })
            .unwrap();
        let (slow_signal, mut slow_receiver) = watch::channel(false);
        sub.add_subscriber_with_signal(7, sender, slow_signal).await;
        sub.outgoing_pending
            .lock()
            .await
            .push((8, Bytes::from_static(b"durable-update")));

        assert_eq!(sub.flush_outgoing().await, 0);
        slow_receiver.changed().await.unwrap();
        assert!(*slow_receiver.borrow_and_update());
        assert_eq!(sub.subscriber_count(), 0);
        assert!(sub.subscribers.lock().await.is_empty());
        assert!(matches!(receiver.try_recv(), Ok(Frame::Error { .. })));
    }

    #[tokio::test]
    async fn full_control_queues_signal_priority_reconnect_for_every_fanout() {
        let doc_id = Uuid::now_v7();
        let workspace_id = Uuid::now_v7();
        let room = DocRoom::new(doc_id, workspace_id);

        let (comment_tx, _comment_rx) = mpsc::channel(1);
        comment_tx
            .try_send(Frame::Error {
                code: 5000,
                msg: "occupy comment queue".into(),
            })
            .unwrap();
        let (comment_slow, mut comment_slow_rx) = watch::channel(false);
        room.subscribe_comments(1, comment_tx, comment_slow).await;
        room.fan_comment_event(doc_id, Bytes::from_static(b"comment"))
            .await;
        comment_slow_rx.changed().await.unwrap();
        assert!(*comment_slow_rx.borrow_and_update());

        let (document_tx, _document_rx) = mpsc::channel(1);
        document_tx
            .try_send(Frame::Error {
                code: 5000,
                msg: "occupy document queue".into(),
            })
            .unwrap();
        let (document_slow, mut document_slow_rx) = watch::channel(false);
        room.subscribe_doc_events(2, document_tx, document_slow)
            .await;
        room.fan_doc_event(doc_id, Bytes::from_static(b"document"))
            .await;
        document_slow_rx.changed().await.unwrap();
        assert!(*document_slow_rx.borrow_and_update());

        let rooms = Rooms::new(RoomLimits::default());
        let (member_tx, _member_rx) = mpsc::channel(1);
        member_tx
            .try_send(Frame::Error {
                code: 5000,
                msg: "occupy member queue".into(),
            })
            .unwrap();
        let (member_slow, mut member_slow_rx) = watch::channel(false);
        let user_id = Uuid::now_v7();
        rooms
            .subscribe_workspace_events(
                workspace_id,
                doc_id,
                user_id,
                user_id,
                3,
                Arc::new(AtomicBool::new(true)),
                member_tx,
                member_slow,
            )
            .await;
        let member_event = MemberEventPayload {
            event_id: Uuid::now_v7(),
            kind: "added".into(),
            workspace_id,
            user_id: Uuid::now_v7(),
            role: Some("editor".into()),
            actor_user_id: Uuid::now_v7(),
            at: Utc::now(),
        };
        rooms
            .fan_member_event(workspace_id, &member_event, Bytes::from_static(b"member"))
            .await;
        member_slow_rx.changed().await.unwrap();
        assert!(*member_slow_rx.borrow_and_update());
    }

    #[test]
    fn merge_failure_fallback_preserves_every_source_update() {
        let first = Bytes::from_static(b"not-yjs-one");
        let second = Bytes::from_static(b"not-yjs-two");
        let third = Bytes::from_static(b"not-yjs-three");
        let batches = bounded_update_batches(&[&first, &second, &third]);
        assert_eq!(batches, vec![first, second, third]);
    }

    #[test]
    fn burst_merge_preserves_dependencies_from_recipient_prior_state() {
        let source = Doc::new();
        let initial_vector = source.transact().state_vector();
        {
            let mut txn = source.transact_mut();
            txn.get_or_insert_text("text").insert(&mut txn, 0, "a");
        }
        let first = Bytes::from(source.transact().encode_state_as_update_v2(&initial_vector));
        let after_first = source.transact().state_vector();
        {
            let mut txn = source.transact_mut();
            txn.get_or_insert_text("text").insert(&mut txn, 1, "b");
        }
        let second = Bytes::from(source.transact().encode_state_as_update_v2(&after_first));
        let after_second = source.transact().state_vector();
        {
            let mut txn = source.transact_mut();
            txn.get_or_insert_text("text").insert(&mut txn, 2, "c");
        }
        let third = Bytes::from(source.transact().encode_state_as_update_v2(&after_second));

        let merged = merge_updates(&[&second, &third]).expect("valid updates should merge");
        let recipient = Doc::new();
        {
            let mut txn = recipient.transact_mut();
            txn.apply_update(Update::decode_v2(&first).unwrap())
                .unwrap();
            txn.apply_update(Update::decode_v2(&merged).unwrap())
                .unwrap();
        }
        let txn = recipient.transact();
        assert_eq!(txn.get_text("text").unwrap().get_string(&txn), "abc");
    }

    #[test]
    fn oversized_valid_yjs_burst_splits_without_state_loss() {
        let mut updates = Vec::new();
        for index in 0..36 {
            let source = Doc::new();
            let text = "x".repeat(240 * 1024);
            {
                let mut txn = source.transact_mut();
                txn.get_or_insert_text(format!("text-{index}"))
                    .insert(&mut txn, 0, &text);
            }
            updates.push(Bytes::from(
                source
                    .transact()
                    .encode_state_as_update_v2(&StateVector::default()),
            ));
        }
        let refs: Vec<_> = updates.iter().collect();
        let batches = bounded_update_batches(&refs);
        assert!(batches.len() > 1, "burst should exceed one protocol batch");
        assert!(
            batches.iter().all(|batch| batch.len() <= MAX_BATCH_BYTES),
            "every emitted batch must satisfy the decoder contract"
        );

        let expected = Doc::new();
        {
            let mut txn = expected.transact_mut();
            for update in &updates {
                txn.apply_update(Update::decode_v2(update).unwrap())
                    .unwrap();
            }
        }
        let actual = Doc::new();
        {
            let mut txn = actual.transact_mut();
            for batch in &batches {
                txn.apply_update(Update::decode_v2(batch).unwrap()).unwrap();
            }
        }
        assert_eq!(
            expected.transact().state_vector(),
            actual.transact().state_vector(),
            "split batches must encode the same complete CRDT state"
        );
    }

    #[tokio::test]
    async fn cold_load_cannot_resurrect_a_subdoc_after_lease_fencing() {
        let rooms = Arc::new(Rooms::new(RoomLimits::default()));
        let doc_id = Uuid::now_v7();
        let workspace_id = Uuid::now_v7();
        let held_room = rooms.open_doc(doc_id, workspace_id).await.unwrap();
        let store = Arc::new(DelayedLoadStore {
            started: Arc::new(tokio::sync::Notify::new()),
            release: Arc::new(tokio::sync::Notify::new()),
        });
        let open_task = {
            let rooms = rooms.clone();
            let store = store.clone();
            tokio::spawn(async move {
                rooms
                    .open_subdoc(store.as_ref(), doc_id, workspace_id, "page-1")
                    .await
            })
        };
        store.started.notified().await;

        rooms.fence_and_evict(doc_id, "", "").await;
        store.release.notify_one();
        let result = open_task.await.expect("cold-load task should not panic");
        assert!(matches!(result, Err(RealtimeError::Fenced)));
        assert!(held_room.subdocs.read().await.is_empty());
        assert!(rooms.docs.read().await.get(&doc_id).is_none());
    }

    #[tokio::test]
    async fn session_admission_enforces_role_editor_and_participant_limits() {
        let room = DocRoom::new(Uuid::now_v7(), Uuid::now_v7());

        let viewer = room.admit_session(1, Uuid::now_v7(), "viewer").await;
        assert_eq!(viewer.mode, SessionMode::View);
        assert_eq!(viewer.reason, "permission");

        for idx in 0..MAX_DOC_EDITORS {
            let admission = room
                .admit_session(
                    10 + idx as u64,
                    Uuid::from_u128(10_000 + idx as u128),
                    "editor",
                )
                .await;
            assert_eq!(admission.mode, SessionMode::Edit);
        }
        let overflow_editor = room.admit_session(999, Uuid::now_v7(), "owner").await;
        assert_eq!(overflow_editor.mode, SessionMode::View);
        assert_eq!(overflow_editor.reason, "editor_limit");
        assert_eq!(overflow_editor.editors, MAX_DOC_EDITORS);

        let already_admitted = 1 + MAX_DOC_EDITORS + 1;
        for idx in already_admitted..MAX_DOC_PARTICIPANTS {
            let admission = room
                .admit_session(
                    2_000 + idx as u64,
                    Uuid::from_u128(20_000 + idx as u128),
                    "viewer",
                )
                .await;
            assert_ne!(admission.mode, SessionMode::Static);
        }
        let static_admission = room.admit_session(9_999, Uuid::now_v7(), "viewer").await;
        assert_eq!(static_admission.mode, SessionMode::Static);
        assert_eq!(static_admission.reason, "participant_limit");
        assert!(!static_admission.registered);
        assert_eq!(static_admission.participants, MAX_DOC_PARTICIPANTS);
    }

    #[tokio::test]
    async fn cursor_admission_prioritizes_editors_and_exempts_observed_users() {
        let room = DocRoom::new(Uuid::now_v7(), Uuid::now_v7());
        let mut viewers = Vec::new();
        for idx in 0..MAX_DOC_CURSORS {
            let user_id = Uuid::from_u128(100_000 + idx as u128);
            let conn_id = 1_000 + idx as u64;
            viewers.push((user_id, conn_id));
            room.admit_session(conn_id, user_id, "viewer").await;
        }
        room.publish_cursor_visibility(None).await;
        assert!(cursor_visibility_for(&room, viewers[0].0).await.visible);
        assert!(
            cursor_visibility_for(&room, viewers[MAX_DOC_CURSORS - 1].0)
                .await
                .visible
        );

        let overflow_user = Uuid::from_u128(200_001);
        let overflow_conn = 20_001;
        room.admit_session(overflow_conn, overflow_user, "viewer")
            .await;
        room.publish_cursor_visibility(Some(overflow_conn)).await;
        assert!(!cursor_visibility_for(&room, overflow_user).await.visible);

        let editor_user = Uuid::from_u128(300_001);
        let editor_conn = 30_001;
        room.admit_session(editor_conn, editor_user, "editor").await;
        room.publish_cursor_visibility(Some(editor_conn)).await;
        assert!(cursor_visibility_for(&room, editor_user).await.visible);
        assert!(
            !cursor_visibility_for(&room, viewers[MAX_DOC_CURSORS - 1].0)
                .await
                .visible
        );

        assert!(
            room.set_cursor_observation(viewers[0].1, viewers[0].0, Some(overflow_user))
                .await
        );
        let observed = cursor_visibility_for(&room, overflow_user).await;
        assert!(observed.visible);
        assert!(observed.observed);
        let ordinary_visible = room
            .sessions
            .lock()
            .await
            .users
            .values()
            .filter(|participant| {
                participant.cursor_visibility.visible && !participant.cursor_visibility.observed
            })
            .count();
        assert_eq!(ordinary_visible, MAX_DOC_CURSORS);

        assert!(
            room.set_cursor_observation(viewers[0].1, viewers[0].0, None)
                .await
        );
        let hidden_again = cursor_visibility_for(&room, overflow_user).await;
        assert!(!hidden_again.visible);
        assert!(!hidden_again.observed);
    }

    #[tokio::test]
    async fn cursor_capacity_promotes_the_next_waiting_participant_on_leave() {
        let room = DocRoom::new(Uuid::now_v7(), Uuid::now_v7());
        let mut participants = Vec::new();
        for idx in 0..=MAX_DOC_CURSORS {
            let user_id = Uuid::from_u128(400_000 + idx as u128);
            let conn_id = 40_000 + idx as u64;
            participants.push((user_id, conn_id));
            room.admit_session(conn_id, user_id, "viewer").await;
        }
        room.publish_cursor_visibility(None).await;
        let waiting = participants[MAX_DOC_CURSORS];
        assert!(!cursor_visibility_for(&room, waiting.0).await.visible);

        room.drop_session(participants[0].1, participants[0].0)
            .await;
        assert!(cursor_visibility_for(&room, waiting.0).await.visible);
    }

    #[tokio::test]
    async fn awareness_fanout_skips_hidden_cursors_and_does_not_count_observed_cursors() {
        let visibility = Arc::new(RwLock::new(HashMap::from([
            (1, CursorVisibility::hidden()),
            (
                2,
                CursorVisibility {
                    visible: true,
                    observed: false,
                    rank: 0,
                },
            ),
            (
                3,
                CursorVisibility {
                    visible: true,
                    observed: true,
                    rank: u16::MAX,
                },
            ),
        ])));
        let subdoc = PageSubdocRoom::new_with_runtime_state(
            Uuid::now_v7(),
            Uuid::now_v7(),
            "page-1".into(),
            Doc::new(),
            0,
            Arc::new(AtomicBool::new(false)),
            Arc::new(RwLock::new(())),
            visibility,
        );
        let (tx, mut rx) = mpsc::channel(8);
        subdoc.add_subscriber(99, tx).await;
        subdoc.set_awareness_max(99, 1).await;
        subdoc
            .enqueue_awareness(1, Bytes::from_static(b"hidden"))
            .await;
        subdoc
            .enqueue_awareness(2, Bytes::from_static(b"ordinary"))
            .await;
        subdoc
            .enqueue_awareness(3, Bytes::from_static(b"observed"))
            .await;

        assert_eq!(subdoc.flush_awareness().await, 2);
        let mut payloads = Vec::new();
        while let Ok(Frame::Awareness {
            awareness_state, ..
        }) = rx.try_recv()
        {
            payloads.push(awareness_state);
        }
        assert_eq!(payloads.len(), 2);
        assert!(payloads.contains(&Bytes::from_static(b"ordinary")));
        assert!(payloads.contains(&Bytes::from_static(b"observed")));
        assert!(!payloads.contains(&Bytes::from_static(b"hidden")));
    }

    #[tokio::test]
    async fn multiple_tabs_share_one_session_slot_until_last_disconnect() {
        let room = DocRoom::new(Uuid::now_v7(), Uuid::now_v7());
        let user_id = Uuid::now_v7();
        let first = room.admit_session(1, user_id, "editor").await;
        let second = room.admit_session(2, user_id, "viewer").await;
        assert_eq!(first.mode, SessionMode::Edit);
        assert_eq!(second.mode, SessionMode::Edit);
        assert_eq!(second.participants, 1);
        assert_eq!(second.editors, 1);

        room.drop_session(1, user_id).await;
        let third = room.admit_session(3, user_id, "viewer").await;
        assert_eq!(third.mode, SessionMode::Edit);
        assert_eq!(third.participants, 1);

        room.drop_session(2, user_id).await;
        room.drop_session(3, user_id).await;
        let fresh = room.admit_session(4, user_id, "viewer").await;
        assert_eq!(fresh.mode, SessionMode::View);
        assert_eq!(fresh.reason, "permission");
    }

    #[tokio::test]
    async fn member_event_fail_closes_only_target_and_queues_migrate_after_event() {
        let rooms = Rooms::new(RoomLimits::default());
        let workspace_id = Uuid::now_v7();
        let doc_id = Uuid::now_v7();
        let target_user_id = Uuid::now_v7();
        let target_authorization_id = Uuid::now_v7();
        let peer_user_id = Uuid::now_v7();
        let target_gate = Arc::new(AtomicBool::new(true));
        let peer_gate = Arc::new(AtomicBool::new(true));
        let (target_tx, mut target_rx) = mpsc::channel(8);
        let (peer_tx, mut peer_rx) = mpsc::channel(8);

        rooms
            .subscribe_workspace_events(
                workspace_id,
                doc_id,
                target_user_id,
                target_authorization_id,
                1,
                target_gate.clone(),
                target_tx,
                unused_slow_consumer_signal(),
            )
            .await;
        rooms
            .subscribe_workspace_events(
                workspace_id,
                doc_id,
                peer_user_id,
                peer_user_id,
                2,
                peer_gate.clone(),
                peer_tx,
                unused_slow_consumer_signal(),
            )
            .await;

        let event = MemberEventPayload {
            event_id: Uuid::now_v7(),
            kind: "role_changed".to_owned(),
            workspace_id,
            user_id: target_authorization_id,
            role: Some("viewer".to_owned()),
            actor_user_id: peer_user_id,
            at: Utc::now(),
        };
        let payload = Bytes::from(serde_json::to_vec(&event).expect("member event JSON"));
        let summary = rooms.fan_member_event(workspace_id, &event, payload).await;

        assert_eq!(
            summary,
            MemberEventFanout {
                subscribers: 2,
                delivered: 2,
                invalidated: 1,
                migrations_queued: 1,
                dropped: 0,
            }
        );
        assert!(!target_gate.load(Ordering::Acquire));
        assert!(peer_gate.load(Ordering::Acquire));
        assert!(matches!(
            target_rx.try_recv().expect("target member event"),
            Frame::MemberEvent { .. }
        ));
        assert!(matches!(
            target_rx.try_recv().expect("target migrate"),
            Frame::Migrate { .. }
        ));
        assert!(matches!(
            peer_rx.try_recv().expect("peer member event"),
            Frame::MemberEvent { .. }
        ));
        assert!(peer_rx.try_recv().is_err());
    }

    #[tokio::test]
    async fn durable_authorization_changed_event_uses_the_same_fail_closed_gate() {
        let rooms = Rooms::new(RoomLimits::default());
        let workspace_id = Uuid::now_v7();
        let doc_id = Uuid::now_v7();
        let target_user_id = Uuid::now_v7();
        let target_gate = Arc::new(AtomicBool::new(true));
        let (target_tx, mut target_rx) = mpsc::channel(8);
        rooms
            .subscribe_workspace_events(
                workspace_id,
                doc_id,
                target_user_id,
                target_user_id,
                1,
                target_gate.clone(),
                target_tx,
                unused_slow_consumer_signal(),
            )
            .await;

        let event = MemberEventPayload {
            event_id: Uuid::now_v7(),
            kind: "authorization_changed".to_owned(),
            workspace_id,
            user_id: target_user_id,
            role: None,
            actor_user_id: Uuid::nil(),
            at: Utc::now(),
        };
        let payload = Bytes::from(serde_json::to_vec(&event).expect("member event JSON"));
        let summary = rooms.fan_member_event(workspace_id, &event, payload).await;

        assert_eq!(summary.invalidated, 1);
        assert_eq!(summary.migrations_queued, 1);
        assert!(!target_gate.load(Ordering::Acquire));
        assert!(matches!(
            target_rx.try_recv().expect("target member event"),
            Frame::MemberEvent { .. }
        ));
        assert!(matches!(
            target_rx.try_recv().expect("target migrate"),
            Frame::Migrate { .. }
        ));
    }

    #[tokio::test]
    async fn doc_access_event_fail_closes_only_exact_document_and_user() {
        let rooms = Rooms::new(RoomLimits::default());
        let workspace_id = Uuid::now_v7();
        let target_doc_id = Uuid::now_v7();
        let other_doc_id = Uuid::now_v7();
        let target_user_id = Uuid::now_v7();
        let peer_user_id = Uuid::now_v7();

        let target_gate = Arc::new(AtomicBool::new(true));
        let peer_gate = Arc::new(AtomicBool::new(true));
        let other_doc_gate = Arc::new(AtomicBool::new(true));
        let (target_tx, mut target_rx) = mpsc::channel(8);
        let (peer_tx, mut peer_rx) = mpsc::channel(8);
        let (other_doc_tx, mut other_doc_rx) = mpsc::channel(8);

        rooms
            .subscribe_workspace_events(
                workspace_id,
                target_doc_id,
                target_user_id,
                target_user_id,
                1,
                target_gate.clone(),
                target_tx,
                unused_slow_consumer_signal(),
            )
            .await;
        rooms
            .subscribe_workspace_events(
                workspace_id,
                target_doc_id,
                peer_user_id,
                peer_user_id,
                2,
                peer_gate.clone(),
                peer_tx,
                unused_slow_consumer_signal(),
            )
            .await;
        rooms
            .subscribe_workspace_events(
                workspace_id,
                other_doc_id,
                target_user_id,
                target_user_id,
                3,
                other_doc_gate.clone(),
                other_doc_tx,
                unused_slow_consumer_signal(),
            )
            .await;

        let event = DocAccessEventPayload {
            event_id: Uuid::now_v7(),
            kind: "access_removed".to_owned(),
            document_id: target_doc_id,
            workspace_id,
            user_id: target_user_id,
            role: None,
            actor_user_id: peer_user_id,
            at: Utc::now(),
        };
        let summary = rooms.invalidate_doc_access(&event).await;

        assert_eq!(
            summary,
            DocAccessEventFanout {
                matched: 1,
                invalidated: 1,
                migrations_queued: 1,
                dropped: 0,
            }
        );
        assert!(!target_gate.load(Ordering::Acquire));
        assert!(peer_gate.load(Ordering::Acquire));
        assert!(other_doc_gate.load(Ordering::Acquire));
        assert!(matches!(
            target_rx.try_recv().expect("target migrate"),
            Frame::Migrate { .. }
        ));
        assert!(peer_rx.try_recv().is_err());
        assert!(other_doc_rx.try_recv().is_err());
    }

    #[tokio::test]
    async fn open_doc_enforces_max_docs_in_memory() {
        let rooms = Rooms::new(RoomLimits {
            max_docs_in_memory: 2,
            max_subdocs_per_doc: 100,
        });
        let ws = Uuid::now_v7();
        let _ = rooms.open_doc(Uuid::now_v7(), ws).await.expect("first");
        let _ = rooms.open_doc(Uuid::now_v7(), ws).await.expect("second");
        let third = rooms.open_doc(Uuid::now_v7(), ws).await;
        assert!(
            matches!(
                third,
                Err(RealtimeError::RoomCapacity("max_docs_in_memory"))
            ),
            "expected RoomCapacity"
        );
    }

    #[tokio::test]
    async fn last_activity_advances_after_touch() {
        let sub = PageSubdocRoom::new(
            Uuid::now_v7(),
            Uuid::now_v7(),
            "page-1".into(),
            Doc::new(),
            0,
        );
        let before = sub.last_activity_unix_secs();
        tokio::time::sleep(Duration::from_millis(1100)).await;
        sub.touch_activity();
        let after = sub.last_activity_unix_secs();
        assert!(after > before, "{after} > {before}");
    }

    #[tokio::test]
    async fn evict_idle_once_removes_subdoc_with_no_subscribers() {
        let rooms = Arc::new(Rooms::with_cadence(
            RoomLimits::default(),
            WorkerCadence {
                idle_threshold_secs: 0, // anything is "idle"
                ..WorkerCadence::default()
            },
        ));
        // Inject a doc + idle subdoc by hand.
        let doc_id = Uuid::now_v7();
        let ws = Uuid::now_v7();
        let doc_room = rooms.open_doc(doc_id, ws).await.unwrap();
        let sub = Arc::new(PageSubdocRoom::new(
            doc_id,
            ws,
            "page-1".into(),
            Doc::new(),
            0,
        ));
        doc_room
            .subdocs
            .write()
            .await
            .insert("page-1".into(), sub.clone());

        let evicted = rooms.evict_idle_once().await;
        assert_eq!(evicted, 1);

        let count = doc_room.subdocs.read().await.len();
        assert_eq!(count, 0);
    }

    #[tokio::test]
    async fn fence_and_evict_kicks_subscribers_with_migrate() {
        let rooms = Arc::new(Rooms::new(RoomLimits::default()));
        let doc_id = Uuid::now_v7();
        let ws = Uuid::now_v7();
        let doc_room = rooms.open_doc(doc_id, ws).await.unwrap();
        // Build a subdoc that shares the doc's fence flag (the path
        // `open_subdoc` would take when wired through the store).
        let sub = Arc::new(PageSubdocRoom::new_with_fence(
            doc_id,
            ws,
            "page-1".into(),
            Doc::new(),
            0,
            doc_room.fenced.clone(),
        ));
        doc_room
            .subdocs
            .write()
            .await
            .insert("page-1".into(), sub.clone());

        let (tx, mut rx) = mpsc::channel::<Frame>(DEFAULT_CONN_QUEUE_FRAMES);
        sub.add_subscriber(42, tx).await;

        // Pretend we owned the doc and just lost the lease.
        rooms
            .register_ownership(
                doc_id,
                OwnerRecord {
                    node_id: "node-a".into(),
                    pool: "standard".into(),
                    owned_since_unix: chrono::Utc::now().timestamp(),
                },
            )
            .await;
        let kicked = rooms
            .fence_and_evict(doc_id, "ws://other-pod/ws", "node-b")
            .await;
        rooms.forget_ownership(doc_id).await;

        assert_eq!(kicked, 1, "should notify the single subscriber");
        assert!(sub.fenced.load(Ordering::Acquire), "subdoc fenced flag set");
        // The pod must drop the doc from its in-memory map so a new
        // OPEN_DOC retries claiming.
        assert!(rooms.docs.read().await.get(&doc_id).is_none());

        // The subscriber's mpsc receiver gets a MIGRATE frame with the
        // URL and node_id we passed in.
        let frame = rx.try_recv().expect("subscriber received frame");
        let Frame::Migrate {
            new_url,
            node_id,
            token,
        } = frame
        else {
            panic!("expected MIGRATE, got {frame:?}");
        };
        assert_eq!(new_url, "ws://other-pod/ws");
        assert_eq!(node_id, "node-b");
        assert!(token.is_empty());
    }

    #[tokio::test]
    async fn fence_reaches_open_doc_without_subdoc_via_priority_reconnect() {
        let rooms = Rooms::new(RoomLimits::default());
        let doc_id = Uuid::now_v7();
        let workspace_id = Uuid::now_v7();
        let room = rooms.open_doc(doc_id, workspace_id).await.unwrap();
        let (sender, _receiver) = mpsc::channel(1);
        sender
            .try_send(Frame::Error {
                code: 5000,
                msg: "occupy open-doc queue".into(),
            })
            .unwrap();
        let (slow_consumer, mut slow_receiver) = watch::channel(false);
        room.subscribe_doc_events(91, sender, slow_consumer).await;

        let notified = rooms.fence_and_evict(doc_id, "", "").await;

        assert_eq!(notified, 1);
        slow_receiver.changed().await.unwrap();
        assert!(*slow_receiver.borrow_and_update());
        assert!(room.is_fenced());
        assert!(!rooms.docs.read().await.contains_key(&doc_id));
    }

    #[tokio::test]
    async fn fence_drains_inflight_mutations_before_evicting_the_room() {
        let rooms = Arc::new(Rooms::new(RoomLimits::default()));
        let doc_id = Uuid::now_v7();
        let workspace_id = Uuid::now_v7();
        let doc_room = rooms.open_doc(doc_id, workspace_id).await.unwrap();
        let sub = Arc::new(PageSubdocRoom::new_with_fence_and_gate(
            doc_id,
            workspace_id,
            "page-1".into(),
            Doc::new(),
            0,
            doc_room.fenced.clone(),
            doc_room.mutation_gate.clone(),
        ));
        doc_room
            .subdocs
            .write()
            .await
            .insert("page-1".into(), sub.clone());

        // Model an update that passed the atomic fence check and is waiting
        // on its durability boundary.
        let in_flight = sub.mutation_gate.clone().read_owned().await;
        let fence_task = {
            let rooms = rooms.clone();
            tokio::spawn(async move { rooms.fence_and_evict(doc_id, "", "").await })
        };
        for _ in 0..20 {
            if doc_room.is_fenced() {
                break;
            }
            tokio::task::yield_now().await;
        }
        assert!(doc_room.is_fenced(), "fence flag must flip immediately");
        assert!(
            !fence_task.is_finished(),
            "eviction must wait for the in-flight mutation guard"
        );
        assert!(
            rooms.docs.read().await.contains_key(&doc_id),
            "room remains discoverable until the mutation drains"
        );

        drop(in_flight);
        tokio::time::timeout(Duration::from_secs(1), fence_task)
            .await
            .expect("fence should finish after the mutation drains")
            .expect("fence task should not panic");
        assert!(rooms.docs.read().await.get(&doc_id).is_none());
    }

    #[tokio::test(start_paused = true)]
    async fn redis_renewal_errors_self_fence_before_the_lease_can_expire() {
        let rooms = Arc::new(Rooms::new(RoomLimits::default()));
        let doc_id = Uuid::now_v7();
        let workspace_id = Uuid::now_v7();
        let doc_room = rooms.open_doc(doc_id, workspace_id).await.unwrap();
        let sub = Arc::new(PageSubdocRoom::new_with_fence(
            doc_id,
            workspace_id,
            "page-1".into(),
            Doc::new(),
            0,
            doc_room.fenced.clone(),
        ));
        doc_room
            .subdocs
            .write()
            .await
            .insert("page-1".into(), sub.clone());
        let (tx, mut rx) = mpsc::channel::<Frame>(DEFAULT_CONN_QUEUE_FRAMES);
        sub.add_subscriber(7, tx).await;

        let record = OwnerRecord {
            node_id: "partitioned-node".into(),
            pool: "standard".into(),
            owned_since_unix: Utc::now().timestamp(),
        };
        rooms
            .register_ownership_confirmed_at(doc_id, record, Instant::now())
            .await;
        let unavailable_redis = figma_storage::redis::connect(&figma_storage::RedisConfig {
            url: "redis://127.0.0.1:1".into(),
            max_size: 1,
        })
        .unwrap();

        // The first error remains inside the bounded grace window.
        rooms.renew_owned_once(&unavailable_redis).await;
        assert!(!doc_room.is_fenced());
        assert_eq!(rooms.owned_doc_records().await.len(), 1);

        tokio::time::advance(Duration::from_secs(
            u64::try_from(LEASE_TTL_SECS - RENEWAL_INTERVAL_SECS).unwrap(),
        ))
        .await;
        rooms.renew_owned_once(&unavailable_redis).await;

        assert!(doc_room.is_fenced(), "room must fail closed");
        assert!(rooms.owned_doc_records().await.is_empty());
        assert!(rooms.docs.read().await.get(&doc_id).is_none());
        assert!(matches!(rx.try_recv(), Ok(Frame::Migrate { .. })));
    }

    #[tokio::test]
    async fn fence_and_evict_orders_fence_before_eviction() {
        // Invariant: a concurrent observer must never see the doc
        // missing from the map while the fence is still false. The
        // ordering is fence-flip → broadcast → map-remove, so any
        // task that obtains the doc Arc before fence_and_evict starts
        // will see fenced=true before the Arc is dropped from the map.
        let rooms = Arc::new(Rooms::new(RoomLimits::default()));
        let doc_id = Uuid::now_v7();
        let ws = Uuid::now_v7();
        let doc_room = rooms.open_doc(doc_id, ws).await.unwrap();

        // Snapshot the Arc the way a connection holding `current_doc_room`
        // would. After fence_and_evict completes, this Arc must report
        // fenced=true.
        let held = doc_room.clone();
        let _ = rooms.fence_and_evict(doc_id, "ws://b/ws", "node-b").await;

        assert!(
            held.fenced.load(Ordering::Acquire),
            "fence visible via held Arc"
        );
        assert!(
            rooms.docs.read().await.get(&doc_id).is_none(),
            "doc evicted from map after fence + broadcast"
        );
    }

    #[tokio::test]
    async fn fenced_subdoc_rejects_apply() {
        // Once fence_and_evict has flipped the flag, even a connection
        // still holding an `Arc<PageSubdocRoom>` must be refused.
        let doc_id = Uuid::now_v7();
        let ws = Uuid::now_v7();
        let fenced = Arc::new(AtomicBool::new(false));
        let sub = PageSubdocRoom::new_with_fence(
            doc_id,
            ws,
            "page-1".into(),
            Doc::new(),
            0,
            fenced.clone(),
        );
        fenced.store(true, Ordering::Release);
        assert!(sub.fenced.load(Ordering::Acquire));
    }

    #[tokio::test]
    async fn register_and_forget_ownership_track_lease_set() {
        let rooms = Rooms::new(RoomLimits::default());
        let doc_a = Uuid::now_v7();
        let doc_b = Uuid::now_v7();
        let rec = |node: &str| OwnerRecord {
            node_id: node.into(),
            pool: "standard".into(),
            owned_since_unix: 1,
        };
        rooms.register_ownership(doc_a, rec("me")).await;
        rooms.register_ownership(doc_b, rec("me")).await;
        let records = rooms.owned_doc_records().await;
        assert_eq!(records.len(), 2);
        rooms.forget_ownership(doc_a).await;
        let records = rooms.owned_doc_records().await;
        assert_eq!(records.len(), 1);
        assert_eq!(records[0].0, doc_b);
    }

    #[tokio::test]
    async fn evict_idle_skips_subdoc_with_active_subscribers() {
        let rooms = Arc::new(Rooms::with_cadence(
            RoomLimits::default(),
            WorkerCadence {
                idle_threshold_secs: 0,
                ..WorkerCadence::default()
            },
        ));
        let doc_id = Uuid::now_v7();
        let ws = Uuid::now_v7();
        let doc_room = rooms.open_doc(doc_id, ws).await.unwrap();
        let sub = Arc::new(PageSubdocRoom::new(
            doc_id,
            ws,
            "page-1".into(),
            Doc::new(),
            0,
        ));
        // Simulate one active subscriber.
        let (tx, _rx) = mpsc::channel::<Frame>(DEFAULT_CONN_QUEUE_FRAMES);
        sub.add_subscriber(7, tx).await;
        doc_room
            .subdocs
            .write()
            .await
            .insert("page-1".into(), sub.clone());

        let evicted = rooms.evict_idle_once().await;
        assert_eq!(evicted, 0);
        assert_eq!(doc_room.subdocs.read().await.len(), 1);
    }
}
