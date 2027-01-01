//! Tracing, metrics, readiness, and shutdown helpers shared by every
//! binary.
//!
//! - [`init_tracing`] sets up the JSON-formatted `tracing_subscriber`
//!   with the `RUST_LOG` env filter and tags every emitted span
//!   with the service name.
//! - [`metrics`] exposes Prometheus exposition + HTTP middleware.
//! - [`readiness`] implements the hybrid cached/strict readiness
//!   tracker described in M11.
//! - [`shutdown`] centralizes the SIGTERM/SIGINT wait every long-
//!   running service uses to trigger graceful drain.

pub mod audit;
pub mod metrics;
pub mod readiness;
pub mod shutdown;

use once_cell::sync::OnceCell;
use tracing_subscriber::{fmt, prelude::*, EnvFilter};

static INIT: OnceCell<()> = OnceCell::new();

pub fn init_tracing(service_name: &'static str) {
    INIT.get_or_init(|| {
        let env_filter =
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info"));

        // Logs go to stderr so a CLI that emits structured output
        // on stdout (e.g. `figma-load`) doesn't get the JSON report
        // contaminated by tracing JSON. Server binaries don't care
        // which stream the logs land on — both are captured by the
        // process supervisor.
        let fmt_layer = fmt::layer()
            .json()
            .with_writer(std::io::stderr)
            .with_target(true)
            .with_thread_ids(true)
            .with_current_span(true)
            .with_span_list(false);

        tracing_subscriber::registry()
            .with(env_filter)
            .with(fmt_layer)
            .init();

        tracing::info!(service = service_name, "tracing initialized");
    });
}
