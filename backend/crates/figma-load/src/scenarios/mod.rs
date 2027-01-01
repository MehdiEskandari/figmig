//! Load scenarios. Each module is a self-contained workflow; the
//! CLI in `main.rs` picks one and hands it the resolved
//! [`LoadConfig`].

pub mod chaos_drain;
pub mod chaos_watch;
pub mod jobs;
pub mod reconnect;
pub mod rolling;
pub mod steady;

use serde::Serialize;

use crate::client::ClientRunReport;
use crate::metrics::MetricsDiff;
use crate::stats::LatencyReport;

/// Common report shape every scenario builds and main.rs prints
/// as JSON to stdout.
#[derive(Debug, Clone, Serialize)]
pub struct ScenarioReport {
    pub scenario: String,
    pub started_unix: i64,
    pub elapsed_seconds: f64,
    pub clients: usize,
    pub latencies: Vec<LatencyReport>,
    pub per_client: Vec<ClientRunReport>,
    pub metrics_diff: Option<MetricsDiff>,
    pub notes: Vec<String>,
}
