//! Chaos-watch scenario: passive `/readyz` + `/metrics` monitor.
//!
//! The four fault types from the M12 spec — Redis outage, NATS
//! restart, realtime SIGTERM, API SIGTERM — all share the same
//! observable surface from outside the pod: readiness flips to
//! 503, then back to 200 once the dependency recovers (or the
//! process restarts). Rather than encode platform-specific
//! fault-injection commands (which differ between docker, systemd,
//! k8s, and bare metal), this scenario assumes the **operator**
//! injects the fault in another terminal while the watch runs.
//! The watch reports what it observed.
//!
//! What's captured:
//!
//! - **Readiness transitions**: every change in HTTP status code
//!   for `/readyz` along with the body text. The body carries
//!   the dep name on a 503 (e.g. `"redis PING: …"`), so the
//!   transition log answers "which dep failed first" without
//!   reading service logs.
//! - **Counter regressions**: any Prometheus counter that goes
//!   backwards across two consecutive scrapes. Counters should
//!   be monotonic; a regression means the recorder reset
//!   (process bounced) or the metric was registered as a gauge
//!   by mistake. Folds in the M12.3 monotonicity assertions.
//! - **Recovery latency**: time from the first 503 to the first
//!   200 after it. Useful as a regression metric across runs.
//!
//! Polling cadence is 1 Hz by default. Tight enough to catch a
//! `redis-cli debug sleep 5` window, loose enough that a long run
//! doesn't itself load the service.

use std::collections::HashMap;
use std::time::{Duration, Instant};

use chrono::Utc;
use serde::Serialize;

use crate::metrics::{self, MetricsSnapshot};
use crate::scenarios::ScenarioReport;

const POLL_INTERVAL: Duration = Duration::from_secs(1);

/// `target_url` is the service base URL (e.g.
/// `http://127.0.0.1:8081`); this scenario polls `/readyz` and
/// `/metrics` on it. Doesn't take a `LoadConfig` because it
/// runs no realtime workload and so doesn't need the JWT key or
/// doc/workspace UUIDs other scenarios require.
pub async fn run(target_url: String, duration: Duration) -> anyhow::Result<ScenarioReport> {
    let started = Instant::now();
    let started_unix = Utc::now().timestamp();

    let http = reqwest::Client::builder()
        .timeout(Duration::from_secs(3))
        .build()?;
    let metrics_bearer_token = std::env::var("LOAD_METRICS_BEARER_TOKEN")
        .ok()
        .filter(|value| !value.trim().is_empty());

    let mut readiness_log: Vec<ReadinessSample> = Vec::new();
    let mut last_status: Option<u16> = None;
    let mut last_body: Option<String> = None;
    let mut first_503_at: Option<Instant> = None;
    let mut recovery_at: Option<Instant> = None;

    // Counter monotonicity: keep the highest value we've ever
    // seen per `metric_name{labels}`. A scrape that comes back
    // lower indicates a recorder reset.
    let mut max_counter: HashMap<String, f64> = HashMap::new();
    let mut counter_regressions: Vec<CounterRegression> = Vec::new();

    let metrics_start = metrics::scrape(&http, &target_url, metrics_bearer_token.as_deref())
        .await
        .ok();

    let mut ticker = tokio::time::interval(POLL_INTERVAL);
    ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);

    let deadline = Instant::now() + duration;
    while Instant::now() < deadline {
        ticker.tick().await;
        let elapsed = started.elapsed().as_secs_f64();

        // ── Readiness probe ───────────────────────────────────
        let readyz = format!("{}/readyz", target_url.trim_end_matches('/'));
        let mut probe_request = http.get(&readyz);
        if let Some(token) = metrics_bearer_token.as_deref() {
            probe_request = probe_request.bearer_auth(token);
        }
        let probe = probe_request.send().await;
        let (status, body) = match probe {
            Ok(r) => {
                let status = r.status().as_u16();
                let body = r.text().await.unwrap_or_default();
                (Some(status), body)
            }
            // Network-level failure (refused, timeout) — treat
            // as "process unreachable", record a synthetic 0
            // so the log shows the gap.
            Err(_) => (None, String::from("network unreachable")),
        };
        let status_code = status.unwrap_or(0);

        // Log transition (first sample always logged; subsequent
        // samples logged only on status change).
        let is_new_state =
            last_status.is_none_or(|s| s != status_code) || last_body.as_deref() != Some(&body);
        if is_new_state {
            readiness_log.push(ReadinessSample {
                elapsed_seconds: elapsed,
                status: status_code,
                body: body.trim().to_owned(),
            });
            // First 503-shaped state (or unreachable) starts the
            // recovery clock.
            if (status_code >= 500 || status_code == 0) && first_503_at.is_none() {
                first_503_at = Some(Instant::now());
            }
            // First 200 after a 503 stops it.
            if status_code == 200 && first_503_at.is_some() && recovery_at.is_none() {
                recovery_at = Some(Instant::now());
            }
        }
        last_status = Some(status_code);
        last_body = Some(body);

        // ── Counter monotonicity check ────────────────────────
        if let Ok(snap) = metrics::scrape(&http, &target_url, metrics_bearer_token.as_deref()).await
        {
            check_counter_monotonicity(&snap, &mut max_counter, &mut counter_regressions, elapsed);
        }
    }

    let metrics_end = metrics::scrape(&http, &target_url, metrics_bearer_token.as_deref())
        .await
        .ok();
    let metrics_diff = match (metrics_start, metrics_end) {
        (Some(s), Some(e)) => Some(metrics::diff(&s, &e)),
        _ => None,
    };

    // Recovery seconds: only meaningful if we saw both a 503 and
    // a subsequent 200.
    let recovery_seconds = match (first_503_at, recovery_at) {
        (Some(t503), Some(t200)) => Some(t200.duration_since(t503).as_secs_f64()),
        _ => None,
    };

    let notes = build_notes(&readiness_log, &counter_regressions, recovery_seconds);

    // Tag the scenario in notes with a JSON-encoded payload so
    // the existing `ScenarioReport` schema doesn't have to grow a
    // dedicated chaos variant. Downstream tools can recover the
    // structured form via `jq '.notes[0] | sub("^chaos_payload=";"") | fromjson'`.
    let wrapper = ChaosWrapper {
        readiness_transitions: readiness_log,
        counter_regressions,
        recovery_seconds,
    };
    let payload = serde_json::to_string(&wrapper).unwrap_or_else(|_| "{}".to_string());
    let mut report_notes = vec![format!("chaos_payload={payload}")];
    report_notes.extend(notes);

    Ok(ScenarioReport {
        scenario: "chaos-watch".to_owned(),
        started_unix,
        elapsed_seconds: started.elapsed().as_secs_f64(),
        clients: 0,
        latencies: Vec::new(),
        per_client: Vec::new(),
        metrics_diff,
        notes: report_notes,
    })
}

fn check_counter_monotonicity(
    snap: &MetricsSnapshot,
    max_counter: &mut HashMap<String, f64>,
    regressions: &mut Vec<CounterRegression>,
    elapsed_seconds: f64,
) {
    for (key, value) in &snap.samples {
        let base = key.split_once('{').map_or(key.as_str(), |(n, _)| n);
        let is_counter = matches!(snap.types.get(base).map(String::as_str), Some("counter"))
            || key.ends_with("_count")
            || base.ends_with("_count");
        if !is_counter {
            continue;
        }
        if let Some(prev_max) = max_counter.get(key) {
            // Floats compared with a small tolerance — Prometheus
            // counters are integers in practice but the parse
            // path goes through f64, so a ULP-level wobble
            // shouldn't fire as a regression.
            if *value + 1e-9 < *prev_max {
                regressions.push(CounterRegression {
                    elapsed_seconds,
                    key: key.clone(),
                    previous_max: *prev_max,
                    current: *value,
                });
            }
        }
        let entry = max_counter.entry(key.clone()).or_insert(*value);
        if *value > *entry {
            *entry = *value;
        }
    }
}

fn build_notes(
    log: &[ReadinessSample],
    regressions: &[CounterRegression],
    recovery: Option<f64>,
) -> Vec<String> {
    let mut notes = Vec::new();
    let outage_count = log
        .iter()
        .filter(|s| s.status >= 500 || s.status == 0)
        .count();
    if outage_count > 0 {
        notes.push(format!("{outage_count} readiness outage event(s) observed"));
    } else {
        notes.push("no readiness outages observed during the run".to_owned());
    }
    if let Some(secs) = recovery {
        notes.push(format!("recovered after {secs:.2}s"));
    }
    if !regressions.is_empty() {
        notes.push(format!(
            "{} counter regression(s) detected (recorder reset?)",
            regressions.len()
        ));
    }
    notes
}

#[derive(Debug, Clone, Serialize)]
struct ReadinessSample {
    elapsed_seconds: f64,
    /// HTTP status code, or `0` if the probe couldn't reach the
    /// service (connection refused, timeout).
    status: u16,
    body: String,
}

#[derive(Debug, Clone, Serialize)]
struct CounterRegression {
    elapsed_seconds: f64,
    key: String,
    previous_max: f64,
    current: f64,
}

#[derive(Debug, Clone, Serialize)]
struct ChaosWrapper {
    readiness_transitions: Vec<ReadinessSample>,
    counter_regressions: Vec<CounterRegression>,
    recovery_seconds: Option<f64>,
}
