//! `figma-load` — CLI driver for the load harness.
//!
//! Usage:
//!
//! ```text
//! figma-load steady    --clients 30 --duration 60s
//! figma-load rolling   --clients 30 --duration 15m
//! figma-load reconnect --clients 50 --cycles 3 --warmup 5s
//! figma-load jobs      --clients 20 --job-count 10 --kind export
//! ```
//!
//! Environment (required marked *):
//!
//! - `LOAD_REALTIME_WS_URL` — default `ws://127.0.0.1:8081/ws`.
//! - `LOAD_REALTIME_HTTP_URL` — default `http://127.0.0.1:8081`.
//! - `LOAD_API_URL` — default `http://127.0.0.1:8080`.
//! - `LOAD_REALTIME_NODE_ID` — must match the pod's
//!   `FIGMA_REALTIME_NODE_ID` (default `realtime-local`).
//! - `LOAD_JWT_ISSUER` — default `figma-api.local`.
//! - `LOAD_JWT_AUDIENCE` — default `realtime`.
//! - `LOAD_JWT_PRIVATE_PEM` or `LOAD_JWT_PRIVATE_KEY_PATH` (*) —
//!   RS256 signing key the realtime pod accepts.
//! - `LOAD_DOC_ID` (*) — UUID of a pre-existing doc the harness
//!   drives traffic against.
//! - `LOAD_WORKSPACE_ID` (*) — UUID of the parent workspace.
//! - `LOAD_USER_ID` — UUID of a pre-seeded user with `Editor`
//!   role on the doc. Required for the `jobs` scenario; ignored
//!   elsewhere.
//!
//! Operator output: a single JSON object on stdout, suitable for
//! piping into `jq`. Tracing logs land on stderr.

use std::time::Duration;

use anyhow::{Context, Result};
use clap::{Parser, Subcommand};
use figma_load::scenarios::ScenarioReport;
use figma_load::{scenarios, LoadConfig};
use uuid::Uuid;

#[derive(Parser, Debug)]
#[command(version, about = "Figmig backend load and chaos harness", long_about = None)]
struct Cli {
    #[command(subcommand)]
    scenario: Scenario,
}

#[derive(Subcommand, Debug)]
enum Scenario {
    /// Steady-state realtime workload — N clients editing for D
    /// seconds. Reports SYNC_UPDATE round-trip + handshake
    /// latencies and a /metrics diff over the run window.
    Steady {
        #[arg(long, default_value_t = 30)]
        clients: usize,
        #[arg(long, value_parser = parse_duration, default_value = "60s")]
        duration: Duration,
        #[arg(long, value_parser = parse_duration, default_value = "100ms")]
        edit_interval: Duration,
        #[arg(long, value_parser = parse_duration, default_value = "200ms")]
        awareness_interval: Duration,
    },
    /// Migration-aware steady workload for a rolling deployment. Clients
    /// reconnect after MIGRATE, publish a full-state Yjs replay, and continue
    /// editing against the configured replacement route.
    Rolling {
        #[arg(long, default_value_t = 30)]
        clients: usize,
        #[arg(long, value_parser = parse_duration, default_value = "15m")]
        duration: Duration,
        #[arg(long, value_parser = parse_duration, default_value = "100ms")]
        edit_interval: Duration,
        #[arg(long, value_parser = parse_duration, default_value = "200ms")]
        awareness_interval: Duration,
    },
    /// Reconnect storm — N clients connect, warm up, disconnect,
    /// reconnect simultaneously. Splits handshake latency into
    /// `initial` (cold connect) and `storm` (reconnect rounds).
    Reconnect {
        #[arg(long, default_value_t = 50)]
        clients: usize,
        #[arg(long, default_value_t = 2)]
        cycles: usize,
        #[arg(long, value_parser = parse_duration, default_value = "5s")]
        warmup: Duration,
    },
    /// Background jobs interleaved with steady-state realtime
    /// traffic. Submits `job_count` jobs through `POST
    /// /v1/documents/:id/jobs` and waits for each to flip to
    /// `completed`.
    Jobs {
        #[arg(long, default_value_t = 20)]
        clients: usize,
        #[arg(long, value_parser = parse_duration, default_value = "30s")]
        duration: Duration,
        #[arg(long, default_value_t = 10)]
        job_count: usize,
        #[arg(long, default_value = "export")]
        kind: String,
    },
    /// Passive chaos monitor — polls `/readyz` + `/metrics` on
    /// `target` over `duration`, records readiness transitions
    /// and counter regressions, emits a JSON report. The operator
    /// is expected to inject the fault (Redis pause, NATS
    /// restart, kill -TERM <pid>, etc.) in another terminal
    /// during the window.
    ChaosWatch {
        /// Service to monitor. Default `http://127.0.0.1:8080`
        /// (api). For the realtime pod pass
        /// `http://127.0.0.1:8081`.
        #[arg(long, default_value = "http://127.0.0.1:8080")]
        target: String,
        #[arg(long, value_parser = parse_duration, default_value = "60s")]
        duration: Duration,
    },
    /// Active chaos: spawn N clients, send SIGTERM to a target
    /// PID after `kill_after`, observe per-client MIGRATE
    /// propagation latency. Unix-only — the kill is shelled to
    /// `kill -TERM <pid>`.
    ChaosDrain {
        #[arg(long, default_value_t = 20)]
        clients: usize,
        /// PID of the realtime pod to drain. Read from `pgrep
        /// figma-realtime` or your supervisor.
        #[arg(long)]
        pid: i32,
        #[arg(long, value_parser = parse_duration, default_value = "5s")]
        kill_after: Duration,
        /// Hard upper bound on the run. Should comfortably
        /// exceed `kill_after` plus the realtime
        /// `REALTIME_DRAIN_GRACE_SEC` (default 10s).
        #[arg(long, value_parser = parse_duration, default_value = "30s")]
        duration: Duration,
    },
}

/// `30s`, `200ms`, `2m` → `Duration`. Doesn't accept fractional
/// units — load runs don't need that resolution.
fn parse_duration(s: &str) -> std::result::Result<Duration, String> {
    let s = s.trim();
    let (num, suffix) = s
        .find(|c: char| c.is_alphabetic())
        .map_or((s, ""), |idx| s.split_at(idx));
    let n: u64 = num
        .parse()
        .map_err(|e| format!("bad number '{num}': {e}"))?;
    match suffix {
        "ms" => Ok(Duration::from_millis(n)),
        "" | "s" => Ok(Duration::from_secs(n)),
        "m" => Ok(Duration::from_secs(n * 60)),
        other => Err(format!("unknown duration suffix '{other}'")),
    }
}

#[tokio::main]
async fn main() -> Result<()> {
    figma_observability::init_tracing("figma-load");
    let cli = Cli::parse();

    // `chaos-watch` doesn't drive realtime traffic, so it
    // doesn't need any of the LOAD_* env vars beyond the
    // implicit target URL. Short-circuit so an operator can
    // run it without setting up JWT_PRIVATE_PEM + doc UUIDs.
    if let Scenario::ChaosWatch { target, duration } = cli.scenario {
        let report = scenarios::chaos_watch::run(target, duration).await?;
        let json = serde_json::to_string_pretty(&report).context("encode report")?;
        println!("{json}");
        return Ok(());
    }

    let mut cfg = base_config_from_env()?;

    let report: ScenarioReport = match cli.scenario {
        Scenario::Steady {
            clients,
            duration,
            edit_interval,
            awareness_interval,
        } => {
            cfg.clients = clients;
            cfg.duration = duration;
            cfg.edit_interval = edit_interval;
            cfg.awareness_interval = awareness_interval;
            scenarios::steady::run(cfg).await?
        }
        Scenario::Rolling {
            clients,
            duration,
            edit_interval,
            awareness_interval,
        } => {
            cfg.clients = clients;
            cfg.duration = duration;
            cfg.edit_interval = edit_interval;
            cfg.awareness_interval = awareness_interval;
            scenarios::rolling::run(cfg).await?
        }
        Scenario::Reconnect {
            clients,
            cycles,
            warmup,
        } => {
            cfg.clients = clients;
            cfg.reconnect_cycles = cycles;
            cfg.reconnect_warmup = warmup;
            scenarios::reconnect::run(cfg).await?
        }
        Scenario::Jobs {
            clients,
            duration,
            job_count,
            kind,
        } => {
            cfg.clients = clients;
            cfg.duration = duration;
            cfg.job_count = job_count;
            cfg.job_kind = kind;
            scenarios::jobs::run(cfg).await?
        }
        Scenario::ChaosWatch { .. } => unreachable!("handled above"),
        Scenario::ChaosDrain {
            clients,
            pid,
            kill_after,
            duration,
        } => {
            cfg.clients = clients;
            cfg.duration = duration;
            scenarios::chaos_drain::run(cfg, pid, kill_after).await?
        }
    };

    let json = serde_json::to_string_pretty(&report).context("encode report")?;
    println!("{json}");
    Ok(())
}

fn base_config_from_env() -> Result<LoadConfig> {
    let mut cfg = LoadConfig::defaults();
    if let Ok(v) = std::env::var("LOAD_REALTIME_WS_URL") {
        cfg.realtime_ws_url = v;
    }
    if let Ok(v) = std::env::var("LOAD_REALTIME_HTTP_URL") {
        cfg.realtime_http_url = v;
    }
    if let Ok(v) = std::env::var("LOAD_METRICS_BEARER_TOKEN") {
        if !v.trim().is_empty() {
            cfg.metrics_bearer_token = Some(v);
        }
    }
    if let Ok(v) = std::env::var("LOAD_API_URL") {
        cfg.api_base_url = v;
    }
    if let Ok(v) = std::env::var("LOAD_REALTIME_NODE_ID") {
        cfg.realtime_node_id = v;
    }
    if let Ok(v) = std::env::var("LOAD_JWT_ISSUER") {
        cfg.jwt_issuer = v;
    }
    if let Ok(v) = std::env::var("LOAD_JWT_AUDIENCE") {
        cfg.realtime_audience = v;
    }
    cfg.jwt_private_pem = if let Ok(pem) = std::env::var("LOAD_JWT_PRIVATE_PEM") {
        pem.into_bytes()
    } else {
        let path = std::env::var("LOAD_JWT_PRIVATE_KEY_PATH")
            .context("LOAD_JWT_PRIVATE_PEM or LOAD_JWT_PRIVATE_KEY_PATH is required")?;
        std::fs::read(&path).with_context(|| format!("read LOAD_JWT_PRIVATE_KEY_PATH {path}"))?
    };
    let doc = std::env::var("LOAD_DOC_ID")
        .context("LOAD_DOC_ID is required (UUID of a pre-existing doc)")?;
    cfg.doc_id = Uuid::parse_str(doc.trim()).context("LOAD_DOC_ID must be a UUID")?;
    let ws = std::env::var("LOAD_WORKSPACE_ID")
        .context("LOAD_WORKSPACE_ID is required (UUID of the parent workspace)")?;
    cfg.workspace_id = Uuid::parse_str(ws.trim()).context("LOAD_WORKSPACE_ID must be a UUID")?;
    if let Ok(v) = std::env::var("LOAD_USER_ID") {
        cfg.user_id_seed = Some(Uuid::parse_str(v.trim()).context("LOAD_USER_ID must be a UUID")?);
    }
    if let Ok(v) = std::env::var("LOAD_MIGRATION_REALTIME_WS_URL") {
        cfg.migration_realtime_ws_url = Some(v);
    }
    if let Ok(v) = std::env::var("LOAD_MIGRATION_REALTIME_NODE_ID") {
        cfg.migration_realtime_node_id = Some(v);
    }
    if let Ok(v) = std::env::var("LOAD_MAX_MIGRATIONS_PER_CLIENT") {
        cfg.max_migrations_per_client = v
            .parse::<usize>()
            .context("LOAD_MAX_MIGRATIONS_PER_CLIENT must be a positive integer")?;
        anyhow::ensure!(
            cfg.max_migrations_per_client > 0,
            "LOAD_MAX_MIGRATIONS_PER_CLIENT must be positive"
        );
    }
    Ok(cfg)
}
