//! Jobs scenario: submit `job_count` background jobs through the
//! API while a steady-state realtime workload runs in parallel.
//!
//! Each submission is timed from "POST sent" to "GET returns
//! `completed`" (or "failed"). Polls the job status endpoint
//! every 250 ms — the worker handlers in this codebase are
//! fast enough that 250 ms granularity is fine; finer polling
//! would mostly load the API with redundant reads.

use std::sync::Arc;
use std::time::{Duration, Instant};

use anyhow::Context;
use chrono::Utc;
use figma_auth::JwtIssuer;
use futures::future::join_all;
use serde_json::Value;

use crate::client::{run_client, ClientHandle};
use crate::config::LoadConfig;
use crate::metrics;
use crate::scenarios::ScenarioReport;
use crate::stats::LatencyTracker;

pub async fn run(cfg: LoadConfig) -> anyhow::Result<ScenarioReport> {
    let started = Instant::now();
    let started_unix = Utc::now().timestamp();
    let cfg = Arc::new(cfg);

    let job_latency = Arc::new(LatencyTracker::new());
    let sync_latency = Arc::new(LatencyTracker::new());
    let handshake_latency = Arc::new(LatencyTracker::new());

    let http = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .build()?;

    let metrics_start = metrics::scrape(
        &http,
        &cfg.api_base_url,
        cfg.metrics_bearer_token.as_deref(),
    )
    .await
    .ok();

    // Mint an API-audience token for the jobs caller. Same
    // private key as the realtime tokens, different audience.
    // `sid` is just an opaque session marker — the API's
    // verifier doesn't reach into the sessions table for it,
    // it just validates signature + audience + expiry.
    let api_audience = std::env::var("JWT_AUDIENCE_API").unwrap_or_else(|_| "figma-api".into());
    let job_user_id = cfg.user_id_seed.unwrap_or_else(uuid::Uuid::new_v4);
    let api_token = JwtIssuer::from_pem(
        &cfg.jwt_private_pem,
        cfg.jwt_issuer.clone(),
        api_audience.clone(),
        chrono::Duration::from_std(cfg.token_ttl)?,
    )
    .context("build api JwtIssuer")?
    .issue(job_user_id, uuid::Uuid::new_v4())
    .context("issue api token")?;

    // ── Realtime warmup runs in the background ──────────────
    // Without it the worker scenario is just an API smoke test;
    // the whole point is to confirm realtime + jobs coexist.
    let deadline = Instant::now() + cfg.duration;
    let realtime_tasks: Vec<_> = (0..cfg.clients)
        .map(|idx| {
            let cfg = cfg.clone();
            let sync_latency = sync_latency.clone();
            let handshake_latency = handshake_latency.clone();
            let handle = ClientHandle::new(idx + 1);
            let stagger = Duration::from_millis(20 * idx as u64);
            tokio::spawn(async move {
                tokio::time::sleep(stagger).await;
                run_client(cfg, handle, deadline, sync_latency, handshake_latency).await
            })
        })
        .collect();

    // ── Submit + await N jobs in parallel ────────────────────
    let job_tasks: Vec<_> = (0..cfg.job_count)
        .map(|_| {
            let cfg = cfg.clone();
            let http = http.clone();
            let token = api_token.clone();
            let latency = job_latency.clone();
            tokio::spawn(async move { submit_and_await(&http, &cfg, &token, latency).await })
        })
        .collect();

    let job_results: Vec<Result<_, _>> = join_all(job_tasks)
        .await
        .into_iter()
        .filter_map(Result::ok)
        .collect();
    let per_client = join_all(realtime_tasks)
        .await
        .into_iter()
        .filter_map(Result::ok)
        .collect::<Vec<_>>();

    let metrics_end = metrics::scrape(
        &http,
        &cfg.api_base_url,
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
    if let Some(r) = job_latency.snapshot("job_submit_to_complete") {
        latencies.push(r);
    }

    let mut notes = Vec::new();
    let failed_jobs = job_results.iter().filter(|r| r.is_err()).count();
    if failed_jobs > 0 {
        notes.push(format!("{failed_jobs}/{} jobs failed", cfg.job_count));
        // Include the first error verbatim so the operator can
        // chase it without re-running.
        if let Some(Err(e)) = job_results.iter().find(|r| r.is_err()) {
            notes.push(format!("first job error: {e}"));
        }
    }

    let metrics_diff = match (metrics_start, metrics_end) {
        (Some(s), Some(e)) => Some(metrics::diff(&s, &e)),
        _ => None,
    };

    Ok(ScenarioReport {
        scenario: "jobs".to_owned(),
        started_unix,
        elapsed_seconds: started.elapsed().as_secs_f64(),
        clients: cfg.clients,
        latencies,
        per_client,
        metrics_diff,
        notes,
    })
}

async fn submit_and_await(
    http: &reqwest::Client,
    cfg: &LoadConfig,
    api_token: &str,
    latency: Arc<LatencyTracker>,
) -> anyhow::Result<()> {
    let submit_url = format!(
        "{}/v1/documents/{}/jobs",
        cfg.api_base_url.trim_end_matches('/'),
        cfg.doc_id
    );
    let body = serde_json::json!({
        "kind": cfg.job_kind,
        "input": { "format": "png" },
    });
    let started = Instant::now();
    let resp = http
        .post(&submit_url)
        .bearer_auth(api_token)
        .json(&body)
        .send()
        .await
        .context("submit job")?;
    if !resp.status().is_success() {
        anyhow::bail!(
            "POST {submit_url} returned {}: {}",
            resp.status(),
            resp.text().await.unwrap_or_default()
        );
    }
    let payload: Value = resp.json().await.context("decode submit response")?;
    let job_id = payload
        .get("id")
        .and_then(Value::as_str)
        .context("submit response missing `id`")?
        .to_owned();

    // Poll for completion. 60 s ceiling so a wedged worker
    // doesn't hang the whole load run.
    let poll_url = format!(
        "{}/v1/jobs/{}",
        cfg.api_base_url.trim_end_matches('/'),
        job_id
    );
    let timeout_at = Instant::now() + Duration::from_secs(60);
    loop {
        if Instant::now() >= timeout_at {
            anyhow::bail!("job {job_id} did not complete within 60s");
        }
        tokio::time::sleep(Duration::from_millis(250)).await;
        let status_resp = http
            .get(&poll_url)
            .bearer_auth(api_token)
            .send()
            .await
            .context("poll job")?;
        if !status_resp.status().is_success() {
            continue;
        }
        let status_payload: Value = status_resp.json().await.context("decode poll body")?;
        match status_payload.get("status").and_then(Value::as_str) {
            Some("completed") => {
                latency.record(started.elapsed());
                return Ok(());
            }
            Some("failed") => {
                anyhow::bail!(
                    "job {job_id} failed: {}",
                    status_payload
                        .get("error")
                        .and_then(Value::as_str)
                        .unwrap_or("(no error in body)")
                );
            }
            _ => {}
        }
    }
}
