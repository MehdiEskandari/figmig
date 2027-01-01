//! Steady-state scenario: hold N clients open for `duration`,
//! ship edits + presence the entire time, collect SYNC_UPDATE ACK
//! round-trip latencies + handshake latencies.

use std::sync::Arc;
use std::time::{Duration, Instant};

use chrono::Utc;
use futures::future::join_all;

use crate::client::{run_client, ClientHandle, ClientRunReport};
use crate::config::LoadConfig;
use crate::metrics;
use crate::scenarios::ScenarioReport;
use crate::stats::LatencyTracker;

pub async fn run(cfg: LoadConfig) -> anyhow::Result<ScenarioReport> {
    let started = Instant::now();
    let started_unix = Utc::now().timestamp();
    let cfg = Arc::new(cfg);

    let sync_latency = Arc::new(LatencyTracker::new());
    let handshake_latency = Arc::new(LatencyTracker::new());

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
    if metrics_start.is_none() {
        tracing::warn!(
            base = %cfg.realtime_http_url,
            "couldn't fetch /metrics at run start; diff will be omitted"
        );
    }

    let deadline = Instant::now() + cfg.duration;
    let mut tasks = Vec::with_capacity(cfg.clients);
    for idx in 0..cfg.clients {
        let cfg = cfg.clone();
        let sync_latency = sync_latency.clone();
        let handshake_latency = handshake_latency.clone();
        // Stagger client connection by a few ms each — without
        // this, 30 simultaneous AUTH frames hit the pod and the
        // first-frame latencies all bunch up at the inbound
        // rate-limiter ceiling.
        let stagger = Duration::from_millis(20 * idx as u64);
        let handle = ClientHandle::new(idx + 1);
        tasks.push(tokio::spawn(async move {
            tokio::time::sleep(stagger).await;
            run_client(cfg, handle, deadline, sync_latency, handshake_latency).await
        }));
    }

    let per_client = join_all(tasks)
        .await
        .into_iter()
        .filter_map(Result::ok)
        .collect::<Vec<_>>();

    let metrics_end = metrics::scrape(
        &http,
        &cfg.realtime_http_url,
        cfg.metrics_bearer_token.as_deref(),
    )
    .await
    .ok();

    let mut latencies = Vec::new();
    if let Some(r) = sync_latency.snapshot("sync_update_rtt") {
        latencies.push(r);
    }
    if let Some(r) = handshake_latency.snapshot("handshake") {
        latencies.push(r);
    }

    let metrics_diff = match (metrics_start, metrics_end) {
        (Some(s), Some(e)) => Some(metrics::diff(&s, &e)),
        _ => None,
    };

    let notes = build_steady_notes(&per_client);

    Ok(ScenarioReport {
        scenario: "steady".to_owned(),
        started_unix,
        elapsed_seconds: started.elapsed().as_secs_f64(),
        clients: cfg.clients,
        latencies,
        per_client,
        metrics_diff,
        notes,
    })
}

fn build_steady_notes(per_client: &[ClientRunReport]) -> Vec<String> {
    let mut notes = Vec::new();
    let edit_sessions = per_client
        .iter()
        .filter(|report| report.session_mode.as_deref() == Some("edit"))
        .count();
    let view_sessions = per_client
        .iter()
        .filter(|report| report.session_mode.as_deref() == Some("view"))
        .count();
    let static_sessions = per_client
        .iter()
        .filter(|report| report.session_mode.as_deref() == Some("static"))
        .count();
    let unknown_sessions = per_client
        .iter()
        .filter(|report| report.session_mode.is_none())
        .count();
    notes.push(format!(
        "session admissions: edit={edit_sessions}, view={view_sessions}, static={static_sessions}, unknown={unknown_sessions}"
    ));
    // Sanity flag: if any client never managed a single ACK, the
    // pod is probably wedged or unreachable — call it out so the
    // operator doesn't read clean p95s and conclude it's fine.
    let zero_ack_clients = per_client
        .iter()
        .filter(|report| report.edits_sent > 0 && report.acks_received == 0)
        .count();
    if zero_ack_clients > 0 {
        notes.push(format!(
            "{zero_ack_clients} clients sent edits but no ACKs arrived"
        ));
    }
    let dropped: u64 = per_client.iter().map(|r| r.frames_dropped).sum();
    if dropped > 0 {
        notes.push(format!("{dropped} frames dropped across all clients"));
    }
    let timeouts: u64 = per_client.iter().map(|r| r.ack_timeouts).sum();
    if timeouts > 0 {
        notes.push(format!(
            "{timeouts} sync_updates left un-acked at the deadline"
        ));
    }
    let accounting_mismatches = per_client
        .iter()
        .filter(|report| {
            report.edits_sent
                != report
                    .acks_received
                    .saturating_add(report.ack_timeouts)
                    .saturating_add(report.acks_interrupted_by_migrate)
        })
        .count();
    if accounting_mismatches > 0 {
        notes.push(format!(
            "{accounting_mismatches} clients have incomplete edit/ACK accounting"
        ));
    }

    notes
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    fn report(idx: usize, edits_sent: u64, acks_received: u64) -> ClientRunReport {
        ClientRunReport {
            idx,
            user_id: Uuid::new_v4(),
            edits_sent,
            awareness_sent: 1,
            frames_dropped: 0,
            ack_timeouts: 0,
            acks_received,
            acks_interrupted_by_migrate: 0,
            replay_updates_sent: 0,
            replay_acks_received: 0,
            replay_ack_timeouts: 0,
            replays_interrupted_by_migrate: 0,
            migrations_observed: 0,
            reconnects_completed: 0,
            session_mode: Some("edit".to_owned()),
            migrate_observed_ms: None,
        }
    }

    #[test]
    fn one_starved_client_is_not_masked_by_global_ack_traffic() {
        let notes = build_steady_notes(&[report(1, 10, 10), report(2, 10, 0)]);
        assert!(notes
            .iter()
            .any(|note| note == "1 clients sent edits but no ACKs arrived"));
        assert!(notes
            .iter()
            .any(|note| note == "1 clients have incomplete edit/ACK accounting"));
    }
}
