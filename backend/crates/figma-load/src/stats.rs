//! Latency tracking with exact count/min/max/mean and bounded-memory
//! percentile sampling.
//!
//! Short load runs retain every sample. Hours/day-scale soaks use a
//! deterministic reservoir once the cap is reached, keeping memory and
//! end-of-run sorting bounded while exact aggregate values continue to cover
//! every observation.

use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Serialize;

const MAX_RETAINED_SAMPLES: usize = 65_536;
const RESERVOIR_SEED: u64 = 0x9e37_79b9_7f4a_7c15;

struct LatencyState {
    count: usize,
    samples: Vec<f64>,
    sum_ms: f64,
    min_ms: f64,
    max_ms: f64,
    max_source: Option<u64>,
    max_observed_unix_ms: Option<u64>,
    rng_state: u64,
}

impl Default for LatencyState {
    fn default() -> Self {
        Self {
            count: 0,
            samples: Vec::new(),
            sum_ms: 0.0,
            min_ms: f64::INFINITY,
            max_ms: f64::NEG_INFINITY,
            max_source: None,
            max_observed_unix_ms: None,
            rng_state: RESERVOIR_SEED,
        }
    }
}

/// Sample sink for one event class (e.g. "SYNC_UPDATE round-trip").
/// Multiple producer tasks call `record`; snapshots may be taken during or at
/// the end of a run without unbounded memory growth.
#[derive(Default)]
pub struct LatencyTracker {
    state: Mutex<LatencyState>,
}

impl LatencyTracker {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    /// Record a measured duration in milliseconds. Returns silently if the
    /// mutex is poisoned (a recording failure shouldn't break a long-running
    /// load run).
    pub fn record(&self, elapsed: Duration) {
        self.record_inner(elapsed, None);
    }

    /// Record a duration and the numeric source that observed it (normally a
    /// one-based load-client index). Only the exact maximum retains this
    /// metadata, so hours/day-scale diagnostics stay bounded.
    pub fn record_with_source(&self, elapsed: Duration, source: u64) {
        self.record_inner(elapsed, Some(source));
    }

    fn record_inner(&self, elapsed: Duration, source: Option<u64>) {
        #[allow(clippy::cast_precision_loss)]
        let ms = elapsed.as_secs_f64() * 1_000.0;
        let Ok(mut state) = self.state.lock() else {
            return;
        };
        state.count = state.count.saturating_add(1);
        state.sum_ms += ms;
        state.min_ms = state.min_ms.min(ms);
        if ms > state.max_ms {
            state.max_ms = ms;
            state.max_source = source;
            state.max_observed_unix_ms = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .ok()
                .and_then(|elapsed| u64::try_from(elapsed.as_millis()).ok());
        }

        if state.samples.len() < MAX_RETAINED_SAMPLES {
            state.samples.push(ms);
            return;
        }

        // Algorithm R reservoir sampling. The xorshift generator is local to
        // the tracker, deterministic, and adequate for unbiased sample-slot
        // selection without adding a dependency to the load binary.
        let mut random = state.rng_state;
        random ^= random << 13;
        random ^= random >> 7;
        random ^= random << 17;
        state.rng_state = random;
        let count = u64::try_from(state.count).unwrap_or(u64::MAX);
        let slot = usize::try_from(random % count).unwrap_or(usize::MAX);
        if slot < MAX_RETAINED_SAMPLES {
            state.samples[slot] = ms;
        }
    }

    /// Build a sorted snapshot + percentiles. Returns `None` when
    /// no samples were recorded so the report drops empty
    /// sections cleanly.
    #[must_use]
    pub fn snapshot(&self, label: &str) -> Option<LatencyReport> {
        let state = self.state.lock().ok()?;
        if state.count == 0 {
            return None;
        }
        let mut samples = state.samples.clone();
        samples.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
        Some(LatencyReport {
            label: label.to_owned(),
            count: state.count,
            samples_retained: samples.len(),
            percentiles_approximate: state.count > samples.len(),
            min_ms: state.min_ms,
            p50_ms: percentile(&samples, 0.50),
            p95_ms: percentile(&samples, 0.95),
            p99_ms: percentile(&samples, 0.99),
            max_ms: state.max_ms,
            max_source: state.max_source,
            max_observed_unix_ms: state.max_observed_unix_ms,
            #[allow(clippy::cast_precision_loss)]
            mean_ms: state.sum_ms / state.count as f64,
        })
    }
}

/// Single sorted percentile pick. `q` is in `[0.0, 1.0]`. Uses the
/// "nearest-rank" method — for the small N we deal with, the
/// distinction between interpolation methods (linear vs.
/// nearest-rank vs. R-7) is in the noise.
fn percentile(sorted: &[f64], q: f64) -> f64 {
    if sorted.is_empty() {
        return f64::NAN;
    }
    #[allow(
        clippy::cast_precision_loss,
        clippy::cast_possible_truncation,
        clippy::cast_sign_loss
    )]
    let idx = ((q * sorted.len() as f64).ceil() as usize)
        .saturating_sub(1)
        .min(sorted.len() - 1);
    sorted[idx]
}

#[derive(Debug, Clone, Serialize)]
pub struct LatencyReport {
    pub label: String,
    /// Exact number of observations recorded.
    pub count: usize,
    /// Number used for percentile calculation. Equals `count` for short runs
    /// and remains bounded for long soaks.
    pub samples_retained: usize,
    pub percentiles_approximate: bool,
    pub min_ms: f64,
    pub p50_ms: f64,
    pub p95_ms: f64,
    pub p99_ms: f64,
    pub max_ms: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_source: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_observed_unix_ms: Option<u64>,
    pub mean_ms: f64,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn empty_tracker_returns_no_snapshot() {
        let t = LatencyTracker::new();
        assert!(t.snapshot("empty").is_none());
    }

    #[test]
    fn percentiles_are_monotonic() {
        let t = LatencyTracker::new();
        for i in 1..=100 {
            t.record(Duration::from_millis(i));
        }
        let r = t.snapshot("test").expect("snapshot");
        assert!(r.min_ms < r.p50_ms);
        assert!(r.p50_ms <= r.p95_ms);
        assert!(r.p95_ms <= r.p99_ms);
        assert!(r.p99_ms <= r.max_ms);
        assert_eq!(r.count, 100);
    }

    #[test]
    fn single_sample_yields_consistent_percentiles() {
        let t = LatencyTracker::new();
        t.record_with_source(Duration::from_millis(42), 7);
        let r = t.snapshot("single").expect("snapshot");
        // With one sample, every percentile collapses to that sample.
        assert!((r.min_ms - 42.0).abs() < 0.001);
        assert!((r.max_ms - 42.0).abs() < 0.001);
        assert!((r.p95_ms - 42.0).abs() < 0.001);
        assert_eq!(r.samples_retained, 1);
        assert!(!r.percentiles_approximate);
        assert_eq!(r.max_source, Some(7));
        assert!(r.max_observed_unix_ms.is_some());
    }

    #[test]
    fn long_run_reservoir_is_bounded_while_aggregates_stay_exact() {
        let tracker = LatencyTracker::new();
        let observations = MAX_RETAINED_SAMPLES + 10_000;
        for millis in 1..=observations {
            tracker.record(Duration::from_millis(
                u64::try_from(millis).expect("test duration fits u64"),
            ));
        }
        let report = tracker.snapshot("long-soak").expect("snapshot");
        assert_eq!(report.count, observations);
        assert_eq!(report.samples_retained, MAX_RETAINED_SAMPLES);
        assert!(report.percentiles_approximate);
        assert!((report.min_ms - 1.0).abs() < 0.001);
        assert!((report.max_ms - observations as f64).abs() < 0.001);
    }
}
