//! Migration-aware workload for an operator-driven rolling deployment.
//!
//! Clients begin on the configured baseline realtime route. The operator
//! starts the rollout while this scenario runs. Every MIGRATE causes the load
//! client to reconnect to the frame-provided route or the configured candidate
//! fallback, publish its complete local Y.Doc, wait for that replay ACK, and
//! continue editing. The report keeps normal edit accounting separate from
//! replay accounting so an interrupted ACK cannot be mistaken for data loss.

use std::sync::Arc;
use std::time::{Duration, Instant};

use chrono::Utc;
use futures::future::join_all;
use serde::Serialize;

use crate::client::{run_rolling_client, ClientHandle, ClientRunReport};
use crate::config::LoadConfig;
use crate::metrics;
use crate::scenarios::ScenarioReport;
use crate::stats::LatencyTracker;

pub async fn run(cfg: LoadConfig) -> anyhow::Result<ScenarioReport> {
    anyhow::ensure!(
        cfg.migration_realtime_ws_url.is_some(),
        "LOAD_MIGRATION_REALTIME_WS_URL is required for rolling"
    );
    anyhow::ensure!(
        cfg.migration_realtime_node_id.is_some(),
        "LOAD_MIGRATION_REALTIME_NODE_ID is required for rolling"
    );

    let started = Instant::now();
    let started_unix = Utc::now().timestamp();
    let cfg = Arc::new(cfg);
    let sync_latency = Arc::new(LatencyTracker::new());
    let replay_latency = Arc::new(LatencyTracker::new());
    let handshake_initial = Arc::new(LatencyTracker::new());
    let handshake_reconnect = Arc::new(LatencyTracker::new());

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
    let deadline = Instant::now() + cfg.duration;
    let mut tasks = Vec::with_capacity(cfg.clients);
    for idx in 0..cfg.clients {
        let cfg = cfg.clone();
        let sync_latency = sync_latency.clone();
        let replay_latency = replay_latency.clone();
        let handshake_initial = handshake_initial.clone();
        let handshake_reconnect = handshake_reconnect.clone();
        let stagger = Duration::from_millis(20 * idx as u64);
        tasks.push(tokio::spawn(async move {
            tokio::time::sleep(stagger).await;
            run_rolling_client(
                cfg,
                ClientHandle::new(idx + 1),
                deadline,
                sync_latency,
                replay_latency,
                handshake_initial,
                handshake_reconnect,
            )
            .await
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
    if let Some(report) = sync_latency.snapshot("sync_update_rtt") {
        latencies.push(report);
    }
    if let Some(report) = replay_latency.snapshot("full_state_replay_rtt") {
        latencies.push(report);
    }
    if let Some(report) = handshake_initial.snapshot("handshake_initial") {
        latencies.push(report);
    }
    if let Some(report) = handshake_reconnect.snapshot("handshake_reconnect") {
        latencies.push(report);
    }
    let metrics_diff = match (metrics_start, metrics_end) {
        (Some(start), Some(end)) => Some(metrics::diff(&start, &end)),
        _ => None,
    };

    let summary = summarize_clients(&per_client, cfg.clients);
    let mut notes = vec![format!(
        "rolling_summary={}",
        serde_json::to_string(&summary).unwrap_or_else(|_| "{}".to_owned())
    )];
    if summary.clients_missing_migrate > 0 {
        notes.push(format!(
            "{}/{} clients never observed MIGRATE",
            summary.clients_missing_migrate, summary.clients_total
        ));
    }
    if summary.clients_missing_reconnect > 0 {
        notes.push(format!(
            "{}/{} clients did not complete every migration reconnect",
            summary.clients_missing_reconnect, summary.clients_total
        ));
    }

    Ok(ScenarioReport {
        scenario: "rolling".to_owned(),
        started_unix,
        elapsed_seconds: started.elapsed().as_secs_f64(),
        clients: cfg.clients,
        latencies,
        per_client,
        metrics_diff,
        notes,
    })
}

fn summarize_clients(clients: &[ClientRunReport], configured_clients: usize) -> RollingSummary {
    RollingSummary {
        clients_total: configured_clients,
        clients_reported: clients.len(),
        clients_observed_migrate: clients
            .iter()
            .filter(|client| client.migrations_observed > 0)
            .count(),
        clients_missing_migrate: clients
            .iter()
            .filter(|client| client.migrations_observed == 0)
            .count(),
        clients_missing_reconnect: clients
            .iter()
            .filter(|client| client.reconnects_completed < client.migrations_observed)
            .count(),
        migrations_observed: clients
            .iter()
            .map(|client| client.migrations_observed)
            .sum(),
        reconnects_completed: clients
            .iter()
            .map(|client| client.reconnects_completed)
            .sum(),
        interrupted_edit_acks: clients
            .iter()
            .map(|client| client.acks_interrupted_by_migrate)
            .sum(),
        replay_updates_sent: clients
            .iter()
            .map(|client| client.replay_updates_sent)
            .sum(),
        replay_acks_received: clients
            .iter()
            .map(|client| client.replay_acks_received)
            .sum(),
        replay_ack_timeouts: clients
            .iter()
            .map(|client| client.replay_ack_timeouts)
            .sum(),
        replays_interrupted_by_migrate: clients
            .iter()
            .map(|client| client.replays_interrupted_by_migrate)
            .sum(),
    }
}

#[derive(Debug, Serialize)]
struct RollingSummary {
    clients_total: usize,
    clients_reported: usize,
    clients_observed_migrate: usize,
    clients_missing_migrate: usize,
    clients_missing_reconnect: usize,
    migrations_observed: u64,
    reconnects_completed: u64,
    interrupted_edit_acks: u64,
    replay_updates_sent: u64,
    replay_acks_received: u64,
    replay_ack_timeouts: u64,
    replays_interrupted_by_migrate: u64,
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    fn report(
        migrations: u64,
        reconnects: u64,
        replay_sent: u64,
        replay_acked: u64,
    ) -> ClientRunReport {
        ClientRunReport {
            idx: 1,
            user_id: Uuid::new_v4(),
            edits_sent: 10,
            awareness_sent: 2,
            frames_dropped: 0,
            ack_timeouts: 0,
            acks_received: 9,
            acks_interrupted_by_migrate: 1,
            replay_updates_sent: replay_sent,
            replay_acks_received: replay_acked,
            replay_ack_timeouts: 0,
            replays_interrupted_by_migrate: 0,
            migrations_observed: migrations,
            reconnects_completed: reconnects,
            session_mode: Some("edit".to_owned()),
            migrate_observed_ms: (migrations > 0).then_some(500),
        }
    }

    #[test]
    fn summary_distinguishes_complete_replay_from_missing_handoff() {
        let complete = summarize_clients(&[report(1, 1, 1, 1)], 1);
        assert_eq!(complete.clients_observed_migrate, 1);
        assert_eq!(complete.clients_missing_migrate, 0);
        assert_eq!(complete.clients_missing_reconnect, 0);
        assert_eq!(complete.replay_updates_sent, 1);
        assert_eq!(complete.replay_acks_received, 1);

        let missing = summarize_clients(&[report(1, 0, 0, 0)], 1);
        assert_eq!(missing.clients_missing_reconnect, 1);
        assert_eq!(missing.replay_updates_sent, 0);
    }

    #[test]
    fn summary_marks_clients_that_never_receive_migrate() {
        let summary = summarize_clients(&[report(0, 0, 0, 0)], 1);
        assert_eq!(summary.clients_missing_migrate, 1);
        assert_eq!(summary.migrations_observed, 0);
    }
}
