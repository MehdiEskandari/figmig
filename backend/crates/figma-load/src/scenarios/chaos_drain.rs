//! Chaos-drain scenario: spawn N clients on a target pod, then
//! send SIGTERM to that pod's PID and verify the M7+ drain
//! protocol propagates a MIGRATE frame to every connected
//! client within the expected window.
//!
//! What this validates that the live manual test didn't:
//!
//! - **Per-client MIGRATE propagation latency.** The drain log
//!   from the pod side tells you the drain settled in 5 ms;
//!   it doesn't tell you how long after that each client
//!   actually saw their MIGRATE frame on the wire. The reader
//!   task in `client.rs` records this; the report below
//!   aggregates it.
//! - **No client misses MIGRATE.** A regression where the drain
//!   sequence silently closes the TCP socket without sending
//!   MIGRATE first would show here as a non-zero
//!   `clients_missing_migrate` — and a real client implementation
//!   would treat that as an unclean disconnect rather than a
//!   routing instruction to reconnect.
//!
//! Operator contract: the target PID must be reachable by the
//! same UID running the harness (or this is run as root). The
//! signal is delivered via `kill -TERM` so this is Unix-only.
//! On other platforms, the operator can deliver the signal
//! externally and use `chaos-watch` instead.

use std::sync::Arc;
use std::time::{Duration, Instant};

use chrono::Utc;
use futures::future::join_all;
use serde::Serialize;
use tokio::process::Command;

use crate::client::{run_client, ClientHandle, ClientRunReport};
use crate::config::LoadConfig;
use crate::metrics;
use crate::scenarios::ScenarioReport;
use crate::stats::LatencyTracker;

#[allow(clippy::too_many_lines)]
pub async fn run(
    cfg: LoadConfig,
    target_pid: i32,
    kill_after: Duration,
) -> anyhow::Result<ScenarioReport> {
    let started = Instant::now();
    let started_unix = Utc::now().timestamp();
    let cfg = Arc::new(cfg);

    let sync_latency = Arc::new(LatencyTracker::new());
    let handshake_latency = Arc::new(LatencyTracker::new());

    let http = reqwest::Client::builder()
        .timeout(Duration::from_secs(5))
        .build()?;
    let metrics_start = metrics::scrape(
        &http,
        &cfg.realtime_http_url,
        cfg.metrics_bearer_token.as_deref(),
    )
    .await
    .ok();

    // Spawn clients. The deadline gives the run a hard upper
    // bound — the kill task fires earlier, but if the drain
    // misbehaves and clients never see MIGRATE, this deadline
    // unblocks the report so the operator sees the failure
    // rather than a hung test.
    let deadline = Instant::now() + cfg.duration;
    let mut tasks = Vec::with_capacity(cfg.clients);
    for idx in 0..cfg.clients {
        let cfg = cfg.clone();
        let sync_latency = sync_latency.clone();
        let handshake_latency = handshake_latency.clone();
        let stagger = Duration::from_millis(20 * idx as u64);
        let handle = ClientHandle::new(idx + 1);
        tasks.push(tokio::spawn(async move {
            tokio::time::sleep(stagger).await;
            run_client(cfg, handle, deadline, sync_latency, handshake_latency).await
        }));
    }

    // Schedule the SIGTERM. Recorded as ms-since-start so the
    // report can correlate per-client `migrate_observed_ms`
    // (also start-relative) against it.
    let kill_scheduled_at_ms = u64::try_from(kill_after.as_millis()).unwrap_or(u64::MAX);
    let kill_sent_at_ms = tokio::spawn(async move {
        tokio::time::sleep(kill_after).await;
        let sent_at = Instant::now();
        let status = Command::new("kill")
            .args(["-TERM", &target_pid.to_string()])
            .status()
            .await;
        match status {
            Ok(s) if s.success() => Some(sent_at),
            Ok(s) => {
                tracing::error!(exit = ?s, pid = target_pid, "kill -TERM exited non-zero");
                None
            }
            Err(e) => {
                tracing::error!(error = %e, pid = target_pid, "failed to spawn kill");
                None
            }
        }
    });

    // Collect everything in parallel.
    let (kill_result, per_client_join): (_, Vec<_>) =
        tokio::join!(kill_sent_at_ms, join_all(tasks));
    let kill_sent_at = kill_result.ok().flatten();
    let per_client: Vec<ClientRunReport> =
        per_client_join.into_iter().filter_map(Result::ok).collect();

    let metrics_end = metrics::scrape(
        &http,
        &cfg.realtime_http_url,
        cfg.metrics_bearer_token.as_deref(),
    )
    .await
    .ok();
    let metrics_diff = match (metrics_start, metrics_end) {
        (Some(s), Some(e)) => Some(metrics::diff(&s, &e)),
        _ => None,
    };

    // Build the per-client propagation latency histogram.
    let propagation_tracker = LatencyTracker::new();
    let mut clients_missing_migrate = 0u64;
    let mut max_observed_ms = 0u64;
    for c in &per_client {
        match c.migrate_observed_ms {
            Some(ms) => {
                // Propagation = client-observed-at-ms − kill-scheduled-at-ms.
                // Both are wall-clock ms from scenario start (the
                // client's `started` and the scenario's `started`
                // are within microseconds — clients are constructed
                // synchronously by the spawn loop above).
                let propagation = ms.saturating_sub(kill_scheduled_at_ms);
                propagation_tracker.record(Duration::from_millis(propagation));
                max_observed_ms = max_observed_ms.max(ms);
            }
            None => clients_missing_migrate += 1,
        }
    }

    let mut latencies = Vec::new();
    if let Some(r) = sync_latency.snapshot("sync_update_rtt") {
        latencies.push(r);
    }
    if let Some(r) = handshake_latency.snapshot("handshake") {
        latencies.push(r);
    }
    if let Some(r) = propagation_tracker.snapshot("migrate_propagation") {
        latencies.push(r);
    }

    let summary = DrainSummary {
        clients_total: cfg.clients,
        clients_observed_migrate: cfg.clients
            - usize::try_from(clients_missing_migrate).unwrap_or(0),
        clients_missing_migrate,
        kill_signal_sent: kill_sent_at.is_some(),
        kill_scheduled_at_ms,
        max_observed_at_ms: max_observed_ms,
    };

    let mut notes = vec![format!(
        "chaos_drain_summary={}",
        serde_json::to_string(&summary).unwrap_or_else(|_| "{}".into())
    )];
    if clients_missing_migrate > 0 {
        notes.push(format!(
            "{clients_missing_migrate}/{} clients never saw a MIGRATE — drain may have closed the socket prematurely",
            cfg.clients
        ));
    }
    if !summary.kill_signal_sent {
        notes.push("kill -TERM failed to send; drain was never triggered".to_owned());
    }

    Ok(ScenarioReport {
        scenario: "chaos-drain".to_owned(),
        started_unix,
        elapsed_seconds: started.elapsed().as_secs_f64(),
        clients: cfg.clients,
        latencies,
        per_client,
        metrics_diff,
        notes,
    })
}

#[derive(Debug, Clone, Serialize)]
struct DrainSummary {
    clients_total: usize,
    clients_observed_migrate: usize,
    clients_missing_migrate: u64,
    kill_signal_sent: bool,
    /// Scenario-relative ms when the kill was scheduled to fire.
    kill_scheduled_at_ms: u64,
    /// Last client's MIGRATE observation in scenario-relative ms.
    /// Useful for "how long until everyone reconnected" SLOs.
    max_observed_at_ms: u64,
}
