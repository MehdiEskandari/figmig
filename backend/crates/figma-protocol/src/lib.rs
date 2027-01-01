//! Wire protocols shared by clients and services.
//!
//! - `rest` — JSON DTOs for the HTTP API (populated in M1).
//! - `realtime` — binary WebSocket framing per ARCHITECTURE §8 (populated in M4).

pub mod realtime;
pub mod rest;
