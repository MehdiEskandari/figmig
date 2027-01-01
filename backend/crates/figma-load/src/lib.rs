//! Load-testing harness for the Figmig backend.
//!
//! Drives the **same wire protocol** the production realtime pod
//! speaks — it depends on `figma-protocol`'s `Frame` codec and
//! `figma-auth`'s `JwtIssuer`, so a SYNC_UPDATE the harness emits
//! is indistinguishable from one a real browser client would send.
//!
//! Three scenarios live in `scenarios/`:
//!
//! - `steady`: N concurrent clients holding open WS sessions and
//!   issuing edit + presence traffic at a configurable cadence.
//!   Used as the baseline measurement for SYNC_UPDATE round-trip
//!   latency.
//! - `reconnect`: N clients connect, do a warmup, then disconnect
//!   and immediately reconnect together. Surfaces the
//!   reconnection storm behaviour (token re-mint + AUTH + OPEN_*
//!   thundering herd).
//! - `jobs`: submits export/convert/thumbnail jobs through the
//!   API while realtime traffic flows. Measures job submission
//!   → completion latency under concurrent load.
//!
//! All scenarios authenticate by minting realtime tokens directly
//! from a shared RS256 private key — the production realtime pod
//! verifies them with the matching public key, exactly like a
//! token issued by figma-api at `/v1/documents/:id/session`.
//! Reading the key from env keeps secrets out of the binary and
//! out of any persisted artifact.

pub mod scenarios;
pub mod stats;

mod client;
mod config;
mod metrics;

pub use client::{ClientHandle, ClientRunReport};
pub use config::{LoadConfig, ScenarioKind};
pub use stats::{LatencyReport, LatencyTracker};
