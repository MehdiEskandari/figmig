//! Binary WebSocket frame codec per ARCHITECTURE §8.
//!
//! Frame layout (every frame, in order):
//!
//! ```text
//! ┌──────────┬──────────┬─────────────┐
//! │ ver: u8  │ typ: u8  │ payload …   │
//! ├──────────┼──────────┼─────────────┤
//! │ 0x01     │ 0x00…    │ varuint+... │
//! └──────────┴──────────┴─────────────┘
//! ```
//!
//! Encodings:
//! - `varuint`: LEB128 unsigned (up to 10 bytes for u64).
//! - `uuid`: 16 raw bytes (big-endian per RFC 4122).
//! - `str`: varuint length prefix + UTF-8 bytes.
//! - `bytes`: varuint length prefix + raw bytes.
//! - `u16` / `u32` / `u64`: big-endian fixed-width.
//!
//! Wire-compatible with `yjs` for SYNC_UPDATE / AWARENESS payloads
//! because `update`/`awareness_state` are pass-through `Vec<u8>`.

#![allow(clippy::cast_possible_truncation)]

use bytes::{BufMut, Bytes, BytesMut};
use thiserror::Error;
use uuid::Uuid;

pub const PROTOCOL_VERSION: u8 = 0x01;

/// Hard cap on a state vector supplied while opening a subdocument.
pub const MAX_STATE_VECTOR_BYTES: usize = 256 * 1024;
/// Hard cap on one acknowledged Yjs update. A single local transaction or a
/// durable-offline replay can legitimately encode many node records, so it
/// shares the existing bounded batch ceiling instead of the state-vector cap.
pub const MAX_UPDATE_BYTES: usize = 8 * 1024 * 1024;
/// Hard cap on string-ish fields (guids, URLs, reasons).
pub const MAX_STRING_BYTES: usize = 4 * 1024;
/// Hard cap on the AUTH frame's JWT.
pub const MAX_JWT_BYTES: usize = 8 * 1024;
/// Hard cap on awareness state.
pub const MAX_AWARENESS_BYTES: usize = 64 * 1024;
/// Hard cap on a merged broadcast payload (server → client batch).
pub const MAX_BATCH_BYTES: usize = 8 * 1024 * 1024;

#[repr(u8)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FrameType {
    Auth = 0x00,
    OpenDoc = 0x01,
    OpenSubdoc = 0x02,
    CloseSubdoc = 0x03,
    SyncUpdate = 0x04,
    SyncUpdateBatch = 0x05,
    AckSeq = 0x06,
    Awareness = 0x07,
    SubscribeAwareness = 0x08,
    SubscribeComments = 0x09,
    CommentEvent = 0x0A,
    Ping = 0x0B,
    Pong = 0x0C,
    Error = 0x0D,
    Close = 0x0E,
    Migrate = 0x0F,
    /// M16.x — server-pushed doc lifecycle event (trashed/restored/purged).
    /// Auto-fanned to every connection in the doc room after the API
    /// publishes to `events.documents.{doc_id}`.
    DocEvent = 0x10,
    /// M17.x — server-pushed workspace membership event
    /// (added / removed / role_changed). Auto-fanned to every
    /// connection whose open doc lives in this workspace after the
    /// API publishes to `events.members.{workspace_id}`.
    MemberEvent = 0x11,
    /// Server → client admission result for the document session.
    /// Communicates effective edit/view/static mode after applying
    /// role and per-document participant/editor limits.
    SessionStatus = 0x12,
}

impl FrameType {
    fn from_u8(value: u8) -> Result<Self, FrameError> {
        Ok(match value {
            0x00 => Self::Auth,
            0x01 => Self::OpenDoc,
            0x02 => Self::OpenSubdoc,
            0x03 => Self::CloseSubdoc,
            0x04 => Self::SyncUpdate,
            0x05 => Self::SyncUpdateBatch,
            0x06 => Self::AckSeq,
            0x07 => Self::Awareness,
            0x08 => Self::SubscribeAwareness,
            0x09 => Self::SubscribeComments,
            0x0A => Self::CommentEvent,
            0x0B => Self::Ping,
            0x0C => Self::Pong,
            0x0D => Self::Error,
            0x0E => Self::Close,
            0x0F => Self::Migrate,
            0x10 => Self::DocEvent,
            0x11 => Self::MemberEvent,
            0x12 => Self::SessionStatus,
            other => return Err(FrameError::UnknownType(other)),
        })
    }
}

#[derive(Debug, Error, PartialEq, Eq)]
pub enum FrameError {
    #[error("truncated: needed {needed} more bytes")]
    Truncated { needed: usize },
    #[error("varuint overflowed u64")]
    VarintOverflow,
    #[error("unknown protocol version {0:#04x}")]
    UnknownVersion(u8),
    #[error("unknown frame type {0:#04x}")]
    UnknownType(u8),
    #[error("payload exceeds {limit} byte limit (got {got})")]
    Oversize { limit: usize, got: usize },
    #[error("invalid utf-8 in string field")]
    InvalidUtf8,
    #[error("trailing bytes after payload")]
    Trailing,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Frame {
    Auth {
        jwt: Bytes,
    },
    OpenDoc {
        doc_id: Uuid,
    },
    OpenSubdoc {
        doc_id: Uuid,
        subdoc_guid: String,
        state_vector: Bytes,
    },
    CloseSubdoc {
        doc_id: Uuid,
        subdoc_guid: String,
    },
    SyncUpdate {
        doc_id: Uuid,
        subdoc_guid: String,
        update: Bytes,
        client_seq: u32,
    },
    SyncUpdateBatch {
        doc_id: Uuid,
        subdoc_guid: String,
        merged_update: Bytes,
    },
    AckSeq {
        doc_id: Uuid,
        subdoc_guid: String,
        client_id: u64,
        client_seq: u32,
        batch_seq: u64,
    },
    Awareness {
        doc_id: Uuid,
        subdoc_guid: String,
        awareness_state: Bytes,
    },
    SubscribeAwareness {
        doc_id: Uuid,
        subdoc_guid: String,
        max_others: u16,
    },
    /// Client → server: "I want live comment events for this doc."
    /// Sent right after `OpenDoc` so the realtime pod can route any
    /// matching `events.comments.{doc_id}` NATS message back over
    /// this WS as a `CommentEvent`. M14.x.
    SubscribeComments {
        doc_id: Uuid,
    },
    /// Server → client: fanout of a comment lifecycle event
    /// (create/update/delete). `payload` is a JSON blob — see
    /// `CommentEventPayload` for the canonical shape; the wire
    /// layer treats it opaquely so future fields (e.g. resolved
    /// state, reactions) don't bump the codec.
    CommentEvent {
        doc_id: Uuid,
        payload: Bytes,
    },
    /// Server → client: fanout of a doc lifecycle event
    /// (`trashed` / `restored` / `purged`). `payload` is a JSON
    /// blob — see `DocEventPayload` for the canonical shape; the
    /// wire layer treats it opaquely so future kinds (e.g.
    /// renamed, moved) don't bump the codec. Auto-fanned to every
    /// connection in the doc room after the API publishes to
    /// `events.documents.{doc_id}`. M16.x.
    DocEvent {
        doc_id: Uuid,
        payload: Bytes,
    },
    /// Server → client: fanout of a workspace membership event
    /// (`added` / `removed` / `role_changed`). `payload` is a JSON
    /// blob — see `MemberEventPayload` for the canonical shape; the
    /// wire layer treats it opaquely so future kinds (e.g. invited,
    /// joined) don't bump the codec. Auto-fanned to every
    /// connection whose open doc lives in this workspace after the
    /// API publishes to `events.members.{workspace_id}`. M17.x.
    MemberEvent {
        workspace_id: Uuid,
        payload: Bytes,
    },
    /// Server → client: effective collaboration admission. `mode`
    /// is one of `edit`, `view`, or `static`; `reason` is empty for
    /// ordinary edit access and otherwise explains the downgrade
    /// (`permission`, `editor_limit`, or `participant_limit`).
    SessionStatus {
        mode: String,
        role: String,
        reason: String,
        participants: u16,
        editors: u16,
        /// Monotonic baseline-replacement cursor sampled only after this
        /// connection is subscribed to document lifecycle events.
        document_revision: u64,
    },
    Ping,
    Pong,
    Error {
        code: u16,
        msg: String,
    },
    Close {
        reason: String,
    },
    Migrate {
        /// WebSocket URL of the realtime pod that currently owns the
        /// doc (i.e. where the client should reconnect).
        new_url: String,
        /// `node_id` of the owning pod. Stamped alongside `new_url` so
        /// a client can correlate which pod it ended up on against
        /// the `RealtimeClaims.node` in its next session token,
        /// without having to re-parse the URL.
        node_id: String,
        /// Reserved for future use — a server-minted realtime token
        /// pre-issued for the new owner. M6.2 leaves this empty; the
        /// client re-mints via the API instead.
        token: String,
    },
}

impl Frame {
    pub fn frame_type(&self) -> FrameType {
        match self {
            Self::Auth { .. } => FrameType::Auth,
            Self::OpenDoc { .. } => FrameType::OpenDoc,
            Self::OpenSubdoc { .. } => FrameType::OpenSubdoc,
            Self::CloseSubdoc { .. } => FrameType::CloseSubdoc,
            Self::SyncUpdate { .. } => FrameType::SyncUpdate,
            Self::SyncUpdateBatch { .. } => FrameType::SyncUpdateBatch,
            Self::AckSeq { .. } => FrameType::AckSeq,
            Self::Awareness { .. } => FrameType::Awareness,
            Self::SubscribeAwareness { .. } => FrameType::SubscribeAwareness,
            Self::SubscribeComments { .. } => FrameType::SubscribeComments,
            Self::CommentEvent { .. } => FrameType::CommentEvent,
            Self::DocEvent { .. } => FrameType::DocEvent,
            Self::MemberEvent { .. } => FrameType::MemberEvent,
            Self::SessionStatus { .. } => FrameType::SessionStatus,
            Self::Ping => FrameType::Ping,
            Self::Pong => FrameType::Pong,
            Self::Error { .. } => FrameType::Error,
            Self::Close { .. } => FrameType::Close,
            Self::Migrate { .. } => FrameType::Migrate,
        }
    }

    pub fn encode(&self) -> Bytes {
        let mut buf = BytesMut::with_capacity(64);
        buf.put_u8(PROTOCOL_VERSION);
        buf.put_u8(self.frame_type() as u8);
        match self {
            Self::Auth { jwt } => write_bytes(&mut buf, jwt),
            Self::OpenDoc { doc_id } => write_uuid(&mut buf, *doc_id),
            Self::OpenSubdoc {
                doc_id,
                subdoc_guid,
                state_vector,
            } => {
                write_uuid(&mut buf, *doc_id);
                write_string(&mut buf, subdoc_guid);
                write_bytes(&mut buf, state_vector);
            }
            Self::CloseSubdoc {
                doc_id,
                subdoc_guid,
            } => {
                write_uuid(&mut buf, *doc_id);
                write_string(&mut buf, subdoc_guid);
            }
            Self::SyncUpdate {
                doc_id,
                subdoc_guid,
                update,
                client_seq,
            } => {
                write_uuid(&mut buf, *doc_id);
                write_string(&mut buf, subdoc_guid);
                write_bytes(&mut buf, update);
                buf.put_u32(*client_seq);
            }
            Self::SyncUpdateBatch {
                doc_id,
                subdoc_guid,
                merged_update,
            } => {
                write_uuid(&mut buf, *doc_id);
                write_string(&mut buf, subdoc_guid);
                write_bytes(&mut buf, merged_update);
            }
            Self::AckSeq {
                doc_id,
                subdoc_guid,
                client_id,
                client_seq,
                batch_seq,
            } => {
                write_uuid(&mut buf, *doc_id);
                write_string(&mut buf, subdoc_guid);
                buf.put_u64(*client_id);
                buf.put_u32(*client_seq);
                buf.put_u64(*batch_seq);
            }
            Self::Awareness {
                doc_id,
                subdoc_guid,
                awareness_state,
            } => {
                write_uuid(&mut buf, *doc_id);
                write_string(&mut buf, subdoc_guid);
                write_bytes(&mut buf, awareness_state);
            }
            Self::SubscribeAwareness {
                doc_id,
                subdoc_guid,
                max_others,
            } => {
                write_uuid(&mut buf, *doc_id);
                write_string(&mut buf, subdoc_guid);
                buf.put_u16(*max_others);
            }
            Self::SubscribeComments { doc_id } => {
                write_uuid(&mut buf, *doc_id);
            }
            Self::CommentEvent { doc_id, payload } => {
                write_uuid(&mut buf, *doc_id);
                write_bytes(&mut buf, payload);
            }
            Self::DocEvent { doc_id, payload } => {
                write_uuid(&mut buf, *doc_id);
                write_bytes(&mut buf, payload);
            }
            Self::MemberEvent {
                workspace_id,
                payload,
            } => {
                write_uuid(&mut buf, *workspace_id);
                write_bytes(&mut buf, payload);
            }
            Self::SessionStatus {
                mode,
                role,
                reason,
                participants,
                editors,
                document_revision,
            } => {
                write_string(&mut buf, mode);
                write_string(&mut buf, role);
                write_string(&mut buf, reason);
                buf.put_u16(*participants);
                buf.put_u16(*editors);
                buf.put_u64(*document_revision);
            }
            Self::Ping | Self::Pong => {}
            Self::Error { code, msg } => {
                buf.put_u16(*code);
                write_string(&mut buf, msg);
            }
            Self::Close { reason } => write_string(&mut buf, reason),
            Self::Migrate {
                new_url,
                node_id,
                token,
            } => {
                write_string(&mut buf, new_url);
                write_string(&mut buf, node_id);
                write_string(&mut buf, token);
            }
        }
        buf.freeze()
    }

    pub fn decode(bytes: &[u8]) -> Result<Self, FrameError> {
        let mut cur = Cursor::new(bytes);
        let ver = cur.read_u8()?;
        if ver != PROTOCOL_VERSION {
            return Err(FrameError::UnknownVersion(ver));
        }
        let typ = FrameType::from_u8(cur.read_u8()?)?;
        let frame = match typ {
            FrameType::Auth => Self::Auth {
                jwt: cur.read_bounded_bytes(MAX_JWT_BYTES)?,
            },
            FrameType::OpenDoc => Self::OpenDoc {
                doc_id: cur.read_uuid()?,
            },
            FrameType::OpenSubdoc => Self::OpenSubdoc {
                doc_id: cur.read_uuid()?,
                subdoc_guid: cur.read_bounded_string(MAX_STRING_BYTES)?,
                state_vector: cur.read_bounded_bytes(MAX_STATE_VECTOR_BYTES)?,
            },
            FrameType::CloseSubdoc => Self::CloseSubdoc {
                doc_id: cur.read_uuid()?,
                subdoc_guid: cur.read_bounded_string(MAX_STRING_BYTES)?,
            },
            FrameType::SyncUpdate => Self::SyncUpdate {
                doc_id: cur.read_uuid()?,
                subdoc_guid: cur.read_bounded_string(MAX_STRING_BYTES)?,
                update: cur.read_bounded_bytes(MAX_UPDATE_BYTES)?,
                client_seq: cur.read_u32()?,
            },
            FrameType::SyncUpdateBatch => Self::SyncUpdateBatch {
                doc_id: cur.read_uuid()?,
                subdoc_guid: cur.read_bounded_string(MAX_STRING_BYTES)?,
                merged_update: cur.read_bounded_bytes(MAX_BATCH_BYTES)?,
            },
            FrameType::AckSeq => Self::AckSeq {
                doc_id: cur.read_uuid()?,
                subdoc_guid: cur.read_bounded_string(MAX_STRING_BYTES)?,
                client_id: cur.read_u64()?,
                client_seq: cur.read_u32()?,
                batch_seq: cur.read_u64()?,
            },
            FrameType::Awareness => Self::Awareness {
                doc_id: cur.read_uuid()?,
                subdoc_guid: cur.read_bounded_string(MAX_STRING_BYTES)?,
                awareness_state: cur.read_bounded_bytes(MAX_AWARENESS_BYTES)?,
            },
            FrameType::SubscribeAwareness => Self::SubscribeAwareness {
                doc_id: cur.read_uuid()?,
                subdoc_guid: cur.read_bounded_string(MAX_STRING_BYTES)?,
                max_others: cur.read_u16()?,
            },
            FrameType::Ping => Self::Ping,
            FrameType::Pong => Self::Pong,
            FrameType::Error => Self::Error {
                code: cur.read_u16()?,
                msg: cur.read_bounded_string(MAX_STRING_BYTES)?,
            },
            FrameType::Close => Self::Close {
                reason: cur.read_bounded_string(MAX_STRING_BYTES)?,
            },
            FrameType::Migrate => Self::Migrate {
                new_url: cur.read_bounded_string(MAX_STRING_BYTES)?,
                node_id: cur.read_bounded_string(MAX_STRING_BYTES)?,
                token: cur.read_bounded_string(MAX_STRING_BYTES)?,
            },
            FrameType::SubscribeComments => Self::SubscribeComments {
                doc_id: cur.read_uuid()?,
            },
            FrameType::CommentEvent => Self::CommentEvent {
                doc_id: cur.read_uuid()?,
                // Bound the JSON payload at the awareness limit — comment
                // event payloads stay well under a few KB in practice.
                payload: cur.read_bounded_bytes(MAX_AWARENESS_BYTES)?,
            },
            FrameType::DocEvent => Self::DocEvent {
                doc_id: cur.read_uuid()?,
                // Same envelope ceiling as `CommentEvent` — lifecycle
                // payloads carry a tiny JSON blob (kind, ids, ts).
                payload: cur.read_bounded_bytes(MAX_AWARENESS_BYTES)?,
            },
            FrameType::MemberEvent => Self::MemberEvent {
                workspace_id: cur.read_uuid()?,
                // Same envelope ceiling as the other event frames —
                // member payloads carry a tiny JSON blob
                // (kind, workspace_id, user_id, role, actor_user_id, at).
                payload: cur.read_bounded_bytes(MAX_AWARENESS_BYTES)?,
            },
            FrameType::SessionStatus => Self::SessionStatus {
                mode: cur.read_bounded_string(MAX_STRING_BYTES)?,
                role: cur.read_bounded_string(MAX_STRING_BYTES)?,
                reason: cur.read_bounded_string(MAX_STRING_BYTES)?,
                participants: cur.read_u16()?,
                editors: cur.read_u16()?,
                document_revision: cur.read_u64()?,
            },
        };
        if !cur.is_empty() {
            return Err(FrameError::Trailing);
        }
        Ok(frame)
    }
}

// ── DocEvent payload contract ──────────────────────────────────────────────

/// Canonical JSON shape for a `DocEvent` frame payload (M16.x).
///
/// The realtime crate forwards the bytes opaquely; viewer-side
/// `viewer-loader.js` re-dispatches as a `figma:doc-event` window
/// event for the trash UI / redirect-on-purge handler.
///
/// `figma-api` publishes this shape to NATS subject
/// `events.documents.{document_id}` for lifecycle/history transitions.
///
/// Field stability: keep names and casing untouched — the browser
/// decoder is name-based and `kind` is matched against literal
/// strings on the toast / redirect path.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct DocEventPayload {
    /// Stable idempotency key for the committed lifecycle transition. The
    /// transactional outbox republishes this same value on every retry.
    #[serde(default)]
    pub event_id: Uuid,
    /// One of `"trashed"` | `"restored"` | `"purged"` | `"transferred"` |
    /// `"version_restored"` | `"branch_created"` |
    /// `"branch_updated"` | `"branch_merged"`. New kinds may
    /// be added — the viewer should ignore unknown values rather
    /// than warn, so the wire codec stays forward-compatible.
    pub kind: String,
    pub document_id: Uuid,
    pub actor_user_id: Uuid,
    /// RFC 3339 timestamp (UTC). Matches `Notification.created_at`
    /// formatting so the bell-popover and trash toast can share
    /// formatting helpers.
    pub at: chrono::DateTime<chrono::Utc>,
    /// New authoritative document head for history/branch events.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub revision: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub previous_revision: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_snapshot_seq: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub operation_id: Option<Uuid>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub branch_id: Option<Uuid>,
    /// When true, peers must discard their old in-memory CRDT and bootstrap
    /// from `revision`; merging it into the old state is unsafe.
    #[serde(default)]
    pub reload_required: bool,
}

// ── DocAccessEvent payload contract ───────────────────────────────────────

/// Canonical JSON shape for a document authorization transition delivered in
/// a `DocEvent` frame. It deliberately has a separate Rust type from
/// [`DocEventPayload`]: lifecycle/history events can address the whole room,
/// while access changes target one user and must fail-close only that user's
/// connection before a fresh session token is minted.
///
/// `figma-api` publishes this shape to `events.documents.{document_id}` after
/// direct ACL and group-derived ACL mutations. `figma-realtime` forwards the
/// payload to the room, atomically disables the target connection's edit gate,
/// and queues `MIGRATE` on the same ordered sender. The authorization epoch
/// prevents a token minted before the mutation from reconnecting afterward.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct DocAccessEventPayload {
    /// Stable idempotency key for this authorization transition.
    #[serde(default)]
    pub event_id: Uuid,
    /// One of `"access_changed"` | `"access_removed"`. New kinds may be
    /// added; clients must ignore unknown values.
    pub kind: String,
    pub document_id: Uuid,
    pub workspace_id: Uuid,
    pub user_id: Uuid,
    /// The role written by a direct grant when known. Group-derived changes
    /// use `None` because the fresh session endpoint is the authority that
    /// combines owner, workspace, direct, and every group grant.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub role: Option<String>,
    pub actor_user_id: Uuid,
    pub at: chrono::DateTime<chrono::Utc>,
}

// ── MemberEvent payload contract ───────────────────────────────────────────

/// Canonical JSON shape for a `MemberEvent` frame payload (M17.x).
///
/// The realtime crate forwards the bytes opaquely; viewer-side
/// `viewer-loader.js` re-dispatches as a `figma:member-event`
/// window event so member-management surfaces (admin sidebar,
/// share dialog, role pill) can re-render without a polling fetch.
///
/// `figma-api` publishes this shape to
/// `events.members.{workspace_id}` after every committed add, removal, or
/// role transition. The realtime bridge fans the event to the workspace and
/// fail-closes target-user edit gates before it queues a MIGRATE, forcing a
/// fresh effective-document-role token instead of trusting stale claims.
///
/// Field stability: keep names and casing untouched — the browser
/// decoder is name-based and `kind` is matched against literal
/// strings on the member-list refresh path.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct MemberEventPayload {
    /// Stable idempotency key for this membership/authorization transition.
    #[serde(default)]
    pub event_id: Uuid,
    /// One of `"added"` | `"removed"` | `"role_changed"` |
    /// `"authorization_changed"`. The last kind is a durable generic
    /// invalidation emitted by the transactional database outbox when the
    /// precise low-latency API event may have been lost. New kinds may be
    /// added — the viewer should ignore unknown values rather than warn, so
    /// the wire codec stays forward-compatible.
    pub kind: String,
    pub workspace_id: Uuid,
    pub user_id: Uuid,
    /// Present for `"added"` + `"role_changed"`; `None` for
    /// `"removed"` (the role no longer applies). Free-form so the
    /// API can evolve the role enum (`admin` / `member` / `guest`
    /// / future custom roles) without bumping the wire codec.
    pub role: Option<String>,
    pub actor_user_id: Uuid,
    /// RFC 3339 timestamp (UTC). Matches `DocEventPayload.at` and
    /// `Notification.created_at` formatting so member toasts can
    /// share formatting helpers.
    pub at: chrono::DateTime<chrono::Utc>,
}

// ── Encoding helpers ───────────────────────────────────────────────────────

fn write_varuint(buf: &mut BytesMut, mut value: u64) {
    loop {
        let byte = (value & 0x7f) as u8;
        value >>= 7;
        if value == 0 {
            buf.put_u8(byte);
            return;
        }
        buf.put_u8(byte | 0x80);
    }
}

fn write_uuid(buf: &mut BytesMut, id: Uuid) {
    buf.put_slice(id.as_bytes());
}

fn write_string(buf: &mut BytesMut, s: &str) {
    write_varuint(buf, s.len() as u64);
    buf.put_slice(s.as_bytes());
}

fn write_bytes(buf: &mut BytesMut, b: &[u8]) {
    write_varuint(buf, b.len() as u64);
    buf.put_slice(b);
}

// ── Decoding cursor ────────────────────────────────────────────────────────

struct Cursor<'a> {
    bytes: &'a [u8],
}

impl<'a> Cursor<'a> {
    fn new(bytes: &'a [u8]) -> Self {
        Self { bytes }
    }

    fn is_empty(&self) -> bool {
        self.bytes.is_empty()
    }

    fn take(&mut self, n: usize) -> Result<&'a [u8], FrameError> {
        if self.bytes.len() < n {
            return Err(FrameError::Truncated {
                needed: n - self.bytes.len(),
            });
        }
        let (head, tail) = self.bytes.split_at(n);
        self.bytes = tail;
        Ok(head)
    }

    fn read_u8(&mut self) -> Result<u8, FrameError> {
        Ok(self.take(1)?[0])
    }

    fn read_u16(&mut self) -> Result<u16, FrameError> {
        let head = self.take(2)?;
        Ok(u16::from_be_bytes([head[0], head[1]]))
    }

    fn read_u32(&mut self) -> Result<u32, FrameError> {
        let head = self.take(4)?;
        Ok(u32::from_be_bytes([head[0], head[1], head[2], head[3]]))
    }

    fn read_u64(&mut self) -> Result<u64, FrameError> {
        let head = self.take(8)?;
        let mut arr = [0u8; 8];
        arr.copy_from_slice(head);
        Ok(u64::from_be_bytes(arr))
    }

    fn read_uuid(&mut self) -> Result<Uuid, FrameError> {
        let head = self.take(16)?;
        let mut arr = [0u8; 16];
        arr.copy_from_slice(head);
        Ok(Uuid::from_bytes(arr))
    }

    fn read_varuint(&mut self) -> Result<u64, FrameError> {
        let mut result: u64 = 0;
        let mut shift = 0u32;
        loop {
            let byte = self.read_u8()?;
            let low = u64::from(byte & 0x7f);
            result = result
                .checked_add(low.checked_shl(shift).ok_or(FrameError::VarintOverflow)?)
                .ok_or(FrameError::VarintOverflow)?;
            if byte & 0x80 == 0 {
                return Ok(result);
            }
            shift += 7;
            if shift >= 64 {
                return Err(FrameError::VarintOverflow);
            }
        }
    }

    fn read_bounded_bytes(&mut self, limit: usize) -> Result<Bytes, FrameError> {
        let len = usize::try_from(self.read_varuint()?).map_err(|_| FrameError::VarintOverflow)?;
        if len > limit {
            return Err(FrameError::Oversize { limit, got: len });
        }
        let head = self.take(len)?;
        Ok(Bytes::copy_from_slice(head))
    }

    fn read_bounded_string(&mut self, limit: usize) -> Result<String, FrameError> {
        let raw = self.read_bounded_bytes(limit)?;
        std::str::from_utf8(&raw)
            .map(str::to_owned)
            .map_err(|_| FrameError::InvalidUtf8)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn doc() -> Uuid {
        Uuid::parse_str("01234567-89ab-cdef-0123-456789abcdef").unwrap()
    }

    fn roundtrip(frame: &Frame) {
        let bytes = frame.encode();
        let decoded = Frame::decode(&bytes).expect("decode");
        assert_eq!(&decoded, frame);
    }

    #[test]
    fn auth_roundtrips() {
        roundtrip(&Frame::Auth {
            jwt: Bytes::from_static(b"eyJhbGciOiJSUzI1NiJ9.payload.sig"),
        });
    }

    #[test]
    fn open_doc_roundtrips() {
        roundtrip(&Frame::OpenDoc { doc_id: doc() });
    }

    #[test]
    fn open_subdoc_roundtrips() {
        roundtrip(&Frame::OpenSubdoc {
            doc_id: doc(),
            subdoc_guid: "page-1".into(),
            state_vector: Bytes::from_static(&[0xAA, 0xBB, 0xCC]),
        });
    }

    #[test]
    fn sync_update_roundtrips() {
        roundtrip(&Frame::SyncUpdate {
            doc_id: doc(),
            subdoc_guid: "page-1".into(),
            update: Bytes::from(vec![0u8; 1024]),
            client_seq: 42,
        });
    }

    #[test]
    fn sync_update_above_legacy_transport_cap_roundtrips() {
        let update = Bytes::from(vec![0x5a; 640 * 1024]);
        let frame = Frame::SyncUpdate {
            doc_id: doc(),
            subdoc_guid: "page-1".into(),
            update: update.clone(),
            client_seq: 43,
        };
        let encoded = frame.encode();
        assert!(encoded.len() > 512 * 1024);
        assert_eq!(Frame::decode(&encoded).unwrap(), frame);
    }

    #[test]
    fn sync_update_batch_roundtrips() {
        roundtrip(&Frame::SyncUpdateBatch {
            doc_id: doc(),
            subdoc_guid: "page-1".into(),
            merged_update: Bytes::from(vec![0xff; 512]),
        });
    }

    #[test]
    fn ack_seq_roundtrips() {
        roundtrip(&Frame::AckSeq {
            doc_id: doc(),
            subdoc_guid: "page-1".into(),
            client_id: 12345,
            client_seq: 7,
            batch_seq: 4242,
        });
    }

    #[test]
    fn awareness_roundtrips() {
        roundtrip(&Frame::Awareness {
            doc_id: doc(),
            subdoc_guid: "page-1".into(),
            awareness_state: Bytes::from_static(&[0x01, 0x02]),
        });
    }

    #[test]
    fn ping_pong_roundtrip() {
        roundtrip(&Frame::Ping);
        roundtrip(&Frame::Pong);
    }

    #[test]
    fn close_roundtrips() {
        roundtrip(&Frame::Close {
            reason: "slow_consumer".into(),
        });
    }

    #[test]
    fn error_roundtrips() {
        roundtrip(&Frame::Error {
            code: 4001,
            msg: "auth_failed".into(),
        });
    }

    #[test]
    fn migrate_roundtrips() {
        roundtrip(&Frame::Migrate {
            new_url: "wss://realtime-007.example.com/ws".into(),
            node_id: "realtime-007".into(),
            token: "eyJ...".into(),
        });
    }

    #[test]
    fn migrate_with_empty_node_id_roundtrips() {
        // Self-fence path: we don't know who took the lease, so node_id
        // is empty. The wire codec must still round-trip cleanly.
        roundtrip(&Frame::Migrate {
            new_url: String::new(),
            node_id: String::new(),
            token: String::new(),
        });
    }

    #[test]
    fn session_status_roundtrips() {
        roundtrip(&Frame::SessionStatus {
            mode: "view".into(),
            role: "editor".into(),
            reason: "editor_limit".into(),
            participants: 237,
            editors: 200,
            document_revision: 41,
        });
    }

    #[test]
    fn unknown_version_rejected() {
        let bytes = [0x99, 0x0B];
        assert_eq!(
            Frame::decode(&bytes).unwrap_err(),
            FrameError::UnknownVersion(0x99)
        );
    }

    #[test]
    fn unknown_type_rejected() {
        let bytes = [PROTOCOL_VERSION, 0xEE];
        assert_eq!(
            Frame::decode(&bytes).unwrap_err(),
            FrameError::UnknownType(0xEE)
        );
    }

    #[test]
    fn truncated_payload_rejected() {
        let bytes = [PROTOCOL_VERSION, 0x00, 0xFF]; // AUTH says jwt is 0x7F bytes but no body
        let mut buf = BytesMut::new();
        buf.put_u8(PROTOCOL_VERSION);
        buf.put_u8(FrameType::Auth as u8);
        write_varuint(&mut buf, 16);
        buf.put_slice(b"only 7"); // 6 bytes provided, 16 promised
        let _ = bytes; // placeholder for clarity; we use buf
        match Frame::decode(&buf).unwrap_err() {
            FrameError::Truncated { .. } => {}
            other => panic!("expected truncated, got {other:?}"),
        }
    }

    #[test]
    fn trailing_bytes_rejected() {
        let mut bytes = Frame::Ping.encode().to_vec();
        bytes.push(0xAB);
        assert!(matches!(Frame::decode(&bytes), Err(FrameError::Trailing)));
    }

    #[test]
    fn invalid_utf8_in_string_rejected() {
        let mut buf = BytesMut::new();
        buf.put_u8(PROTOCOL_VERSION);
        buf.put_u8(FrameType::Close as u8);
        write_varuint(&mut buf, 2);
        buf.put_slice(&[0xc3, 0x28]); // invalid utf-8
        assert_eq!(Frame::decode(&buf).unwrap_err(), FrameError::InvalidUtf8);
    }

    #[test]
    fn oversize_jwt_rejected() {
        let huge = Bytes::from(vec![0u8; MAX_JWT_BYTES + 1]);
        let bytes = Frame::Auth { jwt: huge }.encode();
        match Frame::decode(&bytes).unwrap_err() {
            FrameError::Oversize { limit, got } => {
                assert_eq!(limit, MAX_JWT_BYTES);
                assert_eq!(got, MAX_JWT_BYTES + 1);
            }
            other => panic!("expected oversize, got {other:?}"),
        }
    }

    #[test]
    fn oversize_sync_update_rejected() {
        let bytes = Frame::SyncUpdate {
            doc_id: doc(),
            subdoc_guid: "page-1".into(),
            update: Bytes::from(vec![0u8; MAX_UPDATE_BYTES + 1]),
            client_seq: 44,
        }
        .encode();
        match Frame::decode(&bytes).unwrap_err() {
            FrameError::Oversize { limit, got } => {
                assert_eq!(limit, MAX_UPDATE_BYTES);
                assert_eq!(got, MAX_UPDATE_BYTES + 1);
            }
            other => panic!("expected oversize, got {other:?}"),
        }
    }

    // M14.x — comment-event wire frames.
    #[test]
    fn subscribe_comments_roundtrip() {
        let frame = Frame::SubscribeComments {
            doc_id: Uuid::nil(),
        };
        let bytes = frame.encode();
        let decoded = Frame::decode(&bytes).unwrap();
        match decoded {
            Frame::SubscribeComments { doc_id } => assert_eq!(doc_id, Uuid::nil()),
            other => panic!("expected SubscribeComments, got {other:?}"),
        }
    }

    #[test]
    fn comment_event_roundtrip_preserves_payload() {
        let payload = Bytes::from_static(b"{\"kind\":\"created\"}");
        let frame = Frame::CommentEvent {
            doc_id: Uuid::nil(),
            payload: payload.clone(),
        };
        let bytes = frame.encode();
        let decoded = Frame::decode(&bytes).unwrap();
        match decoded {
            Frame::CommentEvent {
                doc_id,
                payload: got,
            } => {
                assert_eq!(doc_id, Uuid::nil());
                assert_eq!(got, payload);
            }
            other => panic!("expected CommentEvent, got {other:?}"),
        }
    }

    // M16.x — doc-lifecycle event wire frame.
    #[test]
    fn doc_event_roundtrip_preserves_payload() {
        let payload = Bytes::from_static(b"{\"kind\":\"trashed\"}");
        let frame = Frame::DocEvent {
            doc_id: doc(),
            payload: payload.clone(),
        };
        let bytes = frame.encode();
        let decoded = Frame::decode(&bytes).unwrap();
        match decoded {
            Frame::DocEvent {
                doc_id,
                payload: got,
            } => {
                assert_eq!(doc_id, doc());
                assert_eq!(got, payload);
            }
            other => panic!("expected DocEvent, got {other:?}"),
        }
    }

    // M17.x — workspace-membership event wire frame.
    #[test]
    fn member_event_roundtrip_preserves_payload() {
        let payload = Bytes::from_static(b"{\"kind\":\"added\"}");
        let frame = Frame::MemberEvent {
            workspace_id: doc(),
            payload: payload.clone(),
        };
        let bytes = frame.encode();
        let decoded = Frame::decode(&bytes).unwrap();
        match decoded {
            Frame::MemberEvent {
                workspace_id,
                payload: got,
            } => {
                assert_eq!(workspace_id, doc());
                assert_eq!(got, payload);
            }
            other => panic!("expected MemberEvent, got {other:?}"),
        }
    }

    #[test]
    fn varuint_overflow_rejected() {
        // 11 bytes of 0xFF — more than the largest possible LEB128 for u64.
        let bytes = vec![
            PROTOCOL_VERSION,
            FrameType::Auth as u8,
            0xff,
            0xff,
            0xff,
            0xff,
            0xff,
            0xff,
            0xff,
            0xff,
            0xff,
            0xff,
            0xff,
        ];
        let err = Frame::decode(&bytes).unwrap_err();
        assert!(matches!(err, FrameError::VarintOverflow));
    }
}
