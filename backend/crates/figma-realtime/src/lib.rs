//! `figma-realtime` library surface — exposed so integration tests can
//! drive the same router used by the binary, and so an in-process pair
//! of WebSocket clients can exercise the sync loop end-to-end.

pub mod app;
pub mod collaboration_bridge;
pub mod config;
pub mod digest;
pub mod error;
pub mod metrics;
pub mod ops;
pub mod recent_event_ids;
pub mod rooms;
pub mod snapshot_pruner;
pub mod state;
pub mod text_extract_backfill;
pub mod user_events;
pub mod webhook_firer;
pub mod ws;

pub use app::build_router;
pub use config::{AppConfig, RateLimits};
pub use error::RealtimeError;
pub use state::AppState;
