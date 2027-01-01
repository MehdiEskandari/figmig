//! Cached + strict readiness probing.
//!
//! ## Why two modes
//!
//! kubelet runs `/readyz` on every pod every 5–10 seconds. If each
//! probe forces a live PG `pool.acquire()` plus a Redis `PING` plus
//! a NATS round-trip, the probing traffic alone outweighs real
//! request traffic at low QPS. Worse: a transient hiccup in any
//! dependency causes every pod's probe to fail simultaneously and
//! the kubelet rolls everyone out of the load balancer at once.
//!
//! Instead, each service runs a single background loop that probes
//! dependencies every 5 s and writes the wallclock into a shared
//! `last_dep_ok_at` slot. `/readyz` then reads the slot and reports
//! healthy iff the timestamp is < 15 s old. Operators can still
//! force a real-time check via `/readyz?strict=1`, which executes
//! the same probe function inline and answers based on the live
//! result.
//!
//! ## Wire format
//!
//! `/readyz` returns either
//! - `200` with body `ready\n` (cached case)
//! - `200` with body `ready (strict)\n` (strict case)
//! - `503` with body describing which dep failed and how stale the
//!   cache is. The probe loop's last error message is included so
//!   operators see the underlying cause without needing logs.

use std::future::Future;
use std::sync::atomic::{AtomicI64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use chrono::Utc;

/// Maximum age of the cached probe result that still counts as
/// "ready". Three probe intervals at the default 5 s cadence — one
/// missed probe is tolerated, two in a row flip the pod out of
/// service.
pub const MAX_STALE_SECS: i64 = 15;

/// Default probe loop cadence.
pub const PROBE_INTERVAL: Duration = Duration::from_secs(5);

/// Snapshot of the most recent probe outcome.
#[derive(Default)]
pub struct ReadinessTracker {
    /// Unix-epoch seconds of the last successful probe, or `0` if
    /// no probe has succeeded yet (boot state).
    last_ok_unix: AtomicI64,
    /// Last probe error text. Populated even on success (cleared)
    /// so `/readyz` 503s carry context. `Mutex<String>` rather
    /// than `ArcSwap<String>` to keep the dep surface small —
    /// contention is bounded by the probe loop cadence (5 s),
    /// not request throughput.
    last_error: Mutex<String>,
}

impl ReadinessTracker {
    #[must_use]
    pub fn new() -> Arc<Self> {
        Arc::new(Self::default())
    }

    /// Mark the most recent probe as successful. Clears the error
    /// memory so a later 503 reads "no recent error" rather than
    /// the stale message from the last transient blip.
    pub fn mark_ok(&self) {
        self.last_ok_unix
            .store(Utc::now().timestamp(), Ordering::Release);
        if let Ok(mut e) = self.last_error.lock() {
            e.clear();
        }
    }

    /// Record a probe failure. Doesn't bump `last_ok_unix`, so the
    /// staleness check naturally flips ready→unready after
    /// `MAX_STALE_SECS` of consecutive failures.
    pub fn mark_failed(&self, err: impl std::fmt::Display) {
        if let Ok(mut e) = self.last_error.lock() {
            *e = err.to_string();
        }
    }

    /// Seconds since the last successful probe. `i64::MAX` if no
    /// probe has ever succeeded — used by `/readyz` to distinguish
    /// "we just booted" from "deps just went down".
    pub fn age_seconds(&self) -> i64 {
        let last = self.last_ok_unix.load(Ordering::Acquire);
        if last == 0 {
            return i64::MAX;
        }
        Utc::now().timestamp() - last
    }

    pub fn is_ready_cached(&self) -> bool {
        let age = self.age_seconds();
        (0..MAX_STALE_SECS).contains(&age)
    }

    pub fn last_error(&self) -> String {
        self.last_error
            .lock()
            .map(|g| g.clone())
            .unwrap_or_default()
    }
}

/// Build a `/readyz` response from a tracker reading.
///
/// Returns 200 when cached-fresh, 503 otherwise. The body contains
/// the age and (on failure) the last probe error so a curl from a
/// terminal gives an operator enough to chase the cause.
pub fn cached_response(tracker: &ReadinessTracker) -> Response {
    if tracker.is_ready_cached() {
        return (StatusCode::OK, "ready\n").into_response();
    }
    let age = tracker.age_seconds();
    let err = tracker.last_error();
    let body = if age == i64::MAX {
        format!("not ready: no successful probe yet; last_error={err}\n")
    } else {
        format!("not ready: last_ok {age}s ago (>{MAX_STALE_SECS}s); last_error={err}\n")
    };
    (StatusCode::SERVICE_UNAVAILABLE, body).into_response()
}

/// Run a probe inline and return a 200/503. Used for the
/// `?strict=1` opt-in path — bypasses the cache entirely so an
/// operator can confirm dependency state at request time.
pub async fn strict_response<F, Fut, E>(probe: F) -> Response
where
    F: FnOnce() -> Fut,
    Fut: Future<Output = Result<(), E>>,
    E: std::fmt::Display,
{
    match probe().await {
        Ok(()) => (StatusCode::OK, "ready (strict)\n").into_response(),
        Err(err) => (
            StatusCode::SERVICE_UNAVAILABLE,
            format!("not ready (strict): {err}\n"),
        )
            .into_response(),
    }
}

/// Spawn a background task that pings dependencies on a fixed
/// cadence. The probe closure is invoked once synchronously before
/// the loop enters its tick cycle so `/readyz` flips to 200 as
/// soon as deps are reachable — without that, the first probe
/// wouldn't run until `PROBE_INTERVAL` after process start.
///
/// `probe` is `FnMut` so callers can capture connection pools
/// without an extra `Arc` wrap. It must be `Send + 'static` for
/// the spawned task. Returns the JoinHandle so callers can abort
/// the loop during shutdown.
pub fn spawn_probe_loop<F, Fut, E>(
    tracker: Arc<ReadinessTracker>,
    interval: Duration,
    mut probe: F,
) -> tokio::task::JoinHandle<()>
where
    F: FnMut() -> Fut + Send + 'static,
    Fut: Future<Output = Result<(), E>> + Send,
    E: std::fmt::Display + Send,
{
    tokio::spawn(async move {
        // Synchronous first probe so the initial /readyz call has
        // something to read.
        match probe().await {
            Ok(()) => tracker.mark_ok(),
            Err(e) => {
                tracing::warn!(error = %e, "initial readiness probe failed");
                tracker.mark_failed(e);
            }
        }
        let mut ticker = tokio::time::interval(interval);
        ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        // Skip the immediate fire that `interval` produces — we
        // already probed synchronously above.
        ticker.tick().await;
        loop {
            ticker.tick().await;
            match probe().await {
                Ok(()) => tracker.mark_ok(),
                Err(e) => {
                    tracing::warn!(error = %e, "readiness probe failed");
                    tracker.mark_failed(e);
                }
            }
        }
    })
}
