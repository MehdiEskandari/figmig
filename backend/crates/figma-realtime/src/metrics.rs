//! Domain metric helpers for figma-realtime.
//!
//! Grouped here so a Prometheus dashboard configuration can refer
//! to a single source of truth for metric names + labels. The
//! generic `http_*` and process metrics come from
//! `figma_observability::metrics`; everything in this module is
//! realtime-specific.
//!
//! Metric inventory:
//! - `realtime_active_connections` (gauge) — connections currently
//!   in `handle_socket_inner`. Incremented on WS upgrade,
//!   decremented on disconnect (success or error).
//! - `realtime_frames_total` (counter, label `kind`) — every
//!   inbound frame decoded by the dispatcher, partitioned by the
//!   discriminant of `Frame::*`. Surfaces traffic mix at a glance.
//! - `realtime_doc_owner_leases` (gauge) — size of `Rooms.owned_docs`
//!   after every register/forget. Equivalent to the count of
//!   `doc_owner:*` keys this pod is currently asserting in Redis.
//! - `realtime_drain_duration_seconds` (histogram) — wall time of
//!   the M7+ drain sequence, for SLO on graceful shutdowns.
//! - `realtime_lease_renewal_batches_total` / `_duration_seconds` — bounded
//!   Redis renewal sweeps partitioned by success, error, or timeout.
//! - `realtime_lease_self_fences_total` — fail-closed ownership loss reasons.

use crate::rooms::{DocAccessEventFanout, MemberEventFanout};

/// Bump the active-connection gauge by 1. Wired at the top of
/// `handle_socket_inner` (M11.2).
pub fn inc_connection() {
    metrics::gauge!("realtime_active_connections").increment(1.0);
}

/// Decrement the active-connection gauge by 1. Wired in the
/// scope guard at the end of `handle_socket_inner` so it fires
/// on both clean disconnect and early returns / panics.
pub fn dec_connection() {
    metrics::gauge!("realtime_active_connections").decrement(1.0);
}

/// Increment the frame counter for `kind` ("auth", "open_doc",
/// "sync_update", ...). Each match arm in the dispatcher calls
/// this once; an unmapped frame variant falls through to "other".
pub fn observe_frame(kind: &'static str) {
    metrics::counter!("realtime_frames_total", "kind" => kind).increment(1);
}

/// Bump the doc-owner-lease gauge. Called from
/// `Rooms::register_ownership` after a successful claim.
pub fn inc_lease() {
    metrics::gauge!("realtime_doc_owner_leases").increment(1.0);
}

/// Decrement the doc-owner-lease gauge. Called from
/// `Rooms::forget_ownership` after release.
pub fn dec_lease() {
    metrics::gauge!("realtime_doc_owner_leases").decrement(1.0);
}

/// Record drain duration (seconds). Wired in `main.rs` around the
/// `rooms.drain` + grace sleep so operators can SLO graceful
/// shutdown latency.
pub fn observe_drain(elapsed_seconds: f64) {
    metrics::histogram!("realtime_drain_duration_seconds").record(elapsed_seconds);
}

/// Observe one batched lease-renewal sweep. `outcome` is a bounded static
/// label (`success`, `error`, or `timeout`).
pub fn observe_lease_renewal_batch(outcome: &'static str, leases: usize, elapsed_seconds: f64) {
    metrics::counter!("realtime_lease_renewal_batches_total", "outcome" => outcome).increment(1);
    metrics::counter!("realtime_lease_renewal_records_total", "outcome" => outcome)
        .increment(u64::try_from(leases).unwrap_or(u64::MAX));
    metrics::histogram!("realtime_lease_renewal_batch_duration_seconds", "outcome" => outcome)
        .record(elapsed_seconds);
}

/// Record a room self-fence. `reason` is a bounded static label:
/// `proof_expired`, `lease_lost`, or `renewal_deadline`.
pub fn observe_lease_self_fence(reason: &'static str) {
    metrics::counter!("realtime_lease_self_fences_total", "reason" => reason).increment(1);
}

/// A peer's bounded sync queue filled, so the priority framing path forces a
/// reconnect instead of letting that peer continue on silently stale state.
pub fn observe_slow_consumer_disconnect() {
    metrics::counter!("realtime_slow_consumer_disconnects_total").increment(1);
}

/// The WebSocket sink errored or exceeded its bounded write deadline. Both
/// outcomes terminate the owning connection and trigger client reconnect.
pub fn observe_ws_write_failure() {
    metrics::counter!("realtime_ws_write_failures_total").increment(1);
}

/// Record one decoded membership event and its security-sensitive fanout.
/// Separate counters make it possible to alert when events arrive but target
/// sessions are not being invalidated, or when slow-client queues drop the
/// reconnect hint.
pub fn observe_member_event(kind: &str, summary: MemberEventFanout) {
    let kind = kind.to_owned();
    metrics::counter!("realtime_member_events_total", "kind" => kind.clone()).increment(1);
    metrics::counter!("realtime_member_event_deliveries_total", "kind" => kind.clone())
        .increment(summary.delivered as u64);
    metrics::counter!("realtime_member_event_invalidations_total", "kind" => kind.clone())
        .increment(summary.invalidated as u64);
    metrics::counter!("realtime_member_event_migrations_total", "kind" => kind.clone())
        .increment(summary.migrations_queued as u64);
    metrics::counter!("realtime_member_event_drops_total", "kind" => kind)
        .increment(summary.dropped as u64);
}

pub fn observe_member_event_decode_failure() {
    metrics::counter!("realtime_member_event_decode_failures_total").increment(1);
}

/// Record a targeted direct/group document ACL transition. Unlike ordinary
/// document lifecycle events, these metrics expose whether the intended live
/// connection was atomically fail-closed and received a fresh-mint hint.
pub fn observe_doc_access_event(kind: &str, summary: DocAccessEventFanout) {
    let kind = kind.to_owned();
    metrics::counter!("realtime_doc_access_events_total", "kind" => kind.clone()).increment(1);
    metrics::counter!("realtime_doc_access_event_matches_total", "kind" => kind.clone())
        .increment(summary.matched as u64);
    metrics::counter!("realtime_doc_access_event_invalidations_total", "kind" => kind.clone())
        .increment(summary.invalidated as u64);
    metrics::counter!("realtime_doc_access_event_migrations_total", "kind" => kind.clone())
        .increment(summary.migrations_queued as u64);
    metrics::counter!("realtime_doc_access_event_drops_total", "kind" => kind)
        .increment(summary.dropped as u64);
}

pub fn observe_doc_access_event_decode_failure() {
    metrics::counter!("realtime_doc_access_event_decode_failures_total").increment(1);
}

pub fn observe_authz_epoch_mismatch() {
    metrics::counter!("realtime_authz_epoch_mismatches_total").increment(1);
}

pub fn observe_authz_epoch_recheck() {
    metrics::counter!("realtime_authz_epoch_rechecks_total").increment(1);
}

pub fn observe_live_authz_epoch_mismatch() {
    metrics::counter!("realtime_live_authz_epoch_mismatches_total").increment(1);
}

pub fn observe_authz_epoch_recheck_failure() {
    metrics::counter!("realtime_authz_epoch_recheck_failures_total").increment(1);
}

pub fn observe_authz_epoch_recheck_fail_closed() {
    metrics::counter!("realtime_authz_epoch_recheck_fail_closed_total").increment(1);
}
