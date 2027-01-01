//! Reconnect storm: bring N clients up, hold them for `warmup`,
//! disconnect all simultaneously, immediately reconnect, measure
//! the second handshake latency. Surfaces thundering-herd
//! behaviour on the pod's AUTH / OPEN_DOC / OPEN_SUBDOC paths.

use std::sync::Arc;
use std::time::{Duration, Instant};

use chrono::Utc;
use futures::future::join_all;

use crate::client::{run_client, ClientHandle};
use crate::config::LoadConfig;
use crate::metrics;
use crate::scenarios::ScenarioReport;
use crate::stats::LatencyTracker;

pub async fn run(cfg: LoadConfig) -> anyhow::Result<ScenarioReport> {
    let started = Instant::now();
    let started_unix = Utc::now().timestamp();
    let cfg = Arc::new(cfg);

    // Each cycle: connect all clients in parallel, hold for
    // `reconnect_warmup`, disconnect, repeat. Handshake latencies
    // from the SECOND cycle onwards are the interesting ones —
    // those are the storm.
    let handshake_initial = Arc::new(LatencyTracker::new());
    let handshake_storm = Arc::new(LatencyTracker::new());
    // SYNC_UPDATE round-trip in each warmup window. Same shape as
    // the steady scenario; useful for confirming the post-storm
    // session isn't degraded.
    let sync_latency = Arc::new(LatencyTracker::new());

    let http = reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .build()?;
    let metrics_start = metrics::scrape(
        &http,
        &cfg.realtime_http_url,
        cfg.metrics_bearer_token.as_deref(),
    )
    .await
    .ok();

    let mut per_client = Vec::new();
    for cycle in 0..cfg.reconnect_cycles.max(1) {
        let deadline = Instant::now() + cfg.reconnect_warmup;
        let mut tasks = Vec::with_capacity(cfg.clients);
        // Bucket the handshake latencies: first cycle goes to
        // `handshake_initial` (baseline cold), subsequent cycles
        // to `handshake_storm` (everyone reconnecting at once).
        let handshake_bucket = if cycle == 0 {
            handshake_initial.clone()
        } else {
            handshake_storm.clone()
        };
        for idx in 0..cfg.clients {
            let cfg = cfg.clone();
            let sync_latency = sync_latency.clone();
            let handshake_bucket = handshake_bucket.clone();
            // NO stagger on storm cycles — point of the test is
            // to fire N AUTH frames simultaneously.
            let handle = ClientHandle::new(idx + 1 + cycle * cfg.clients);
            tasks.push(tokio::spawn(async move {
                run_client(cfg, handle, deadline, sync_latency, handshake_bucket).await
            }));
        }
        let cycle_results: Vec<_> = join_all(tasks)
            .await
            .into_iter()
            .filter_map(Result::ok)
            .collect();
        per_client.extend(cycle_results);
    }

    let metrics_end = metrics::scrape(
        &http,
        &cfg.realtime_http_url,
        cfg.metrics_bearer_token.as_deref(),
    )
    .await
    .ok();

    let mut latencies = Vec::new();
    if let Some(r) = handshake_initial.snapshot("handshake_initial") {
        latencies.push(r);
    }
    if let Some(r) = handshake_storm.snapshot("handshake_storm") {
        latencies.push(r);
    }
    if let Some(r) = sync_latency.snapshot("sync_update_rtt") {
        latencies.push(r);
    }

    let metrics_diff = match (metrics_start, metrics_end) {
        (Some(s), Some(e)) => Some(metrics::diff(&s, &e)),
        _ => None,
    };

    let mut notes = Vec::new();
    if cfg.reconnect_cycles < 2 {
        notes.push(
            "reconnect_cycles<2 — only the initial bucket has data; \
             set --cycles >=2 to measure storm behaviour"
                .to_owned(),
        );
    }
    let dropped: u64 = per_client.iter().map(|r| r.frames_dropped).sum();
    if dropped > 0 {
        notes.push(format!("{dropped} frames dropped across the run"));
    }

    Ok(ScenarioReport {
        scenario: "reconnect".to_owned(),
        started_unix,
        elapsed_seconds: started.elapsed().as_secs_f64(),
        clients: cfg.clients,
        latencies,
        per_client,
        metrics_diff,
        notes,
    })
}
