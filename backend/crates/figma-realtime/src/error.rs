//! Errors surfaced from the realtime service. These never reach an HTTP
//! response directly — they map to one of the wire ERROR codes per
//! ARCHITECTURE §6.

use thiserror::Error;

#[derive(Debug, Error)]
pub enum RealtimeError {
    #[error("missing or malformed AUTH frame")]
    AuthMissing,
    #[error("invalid auth token")]
    AuthInvalid,
    #[error("doc id mismatch: token authorizes a different document")]
    DocMismatch,
    #[error("document has not been opened on this connection")]
    DocNotOpened,
    #[error("session is not allowed to edit this document")]
    PermissionDenied,
    #[error("frame for a subdoc the client has not opened")]
    SubdocNotOpened,
    #[error("frame decode failed: {0}")]
    FrameDecode(String),
    #[error("room capacity exceeded: {0}")]
    RoomCapacity(&'static str),
    #[error("rate limited: {0}")]
    RateLimited(&'static str),
    /// The routing lease for this doc has been transferred to another
    /// pod; this connection has been MIGRATEd and must close.
    #[error("doc routing lease lost; client must reconnect to the new owner")]
    Migrated,
    /// The document already has 500 distinct live participants. The
    /// client received a SessionStatus(static) frame and should keep
    /// the loaded snapshot without reconnecting to realtime.
    #[error("document live-participant limit reached; static view only")]
    StaticView,
    /// This pod owns the room but has lost the lease — refuse any
    /// further mutations until the connection is torn down.
    #[error("doc lease lost; refusing further writes")]
    Fenced,
    #[error("storage: {0}")]
    Storage(String),
    #[error("yrs: {0}")]
    Yrs(String),
    #[error("internal: {0}")]
    Internal(#[from] anyhow::Error),
}

impl RealtimeError {
    /// Code emitted in the wire ERROR frame. Codes 4xxx are
    /// auth/permission-shaped; 5xxx are server faults.
    pub fn wire_code(&self) -> u16 {
        match self {
            Self::AuthMissing => 4000,
            Self::AuthInvalid => 4001,
            Self::DocMismatch => 4002,
            Self::PermissionDenied => 4003,
            Self::DocNotOpened => 4006,
            Self::SubdocNotOpened => 4007,
            Self::FrameDecode(_) => 4008,
            Self::RoomCapacity(_) => 4009,
            Self::RateLimited(_) => 4029,
            Self::Migrated => 4030,
            Self::Fenced => 4031,
            Self::StaticView => 4032,
            Self::Storage(_) | Self::Yrs(_) | Self::Internal(_) => 5000,
        }
    }
}
