//! Signal-driven graceful shutdown helper.
//!
//! All long-running services use the same termination model: block
//! on SIGTERM (Kubernetes default when a Pod is being terminated)
//! and SIGINT (Ctrl-C in a developer shell), then run any
//! service-specific drain logic before letting axum stop accepting
//! new TCP connections.
//!
//! Centralizing the signal wait here keeps the four `main.rs`
//! entry points consistent and means any future signal handling
//! changes (e.g., adding SIGHUP for live config reload) land in
//! one place.

use tokio::signal::unix::{signal, SignalKind};

/// Block until the process receives SIGTERM or SIGINT. Logs which
/// signal arrived so post-mortem traces show whether termination
/// was kubelet-initiated (TERM) or operator-initiated (INT).
///
/// # Panics
///
/// Panics if either signal handler can't be installed. This only
/// fails on extremely constrained sandboxes where signal handling
/// is forbidden — there's nothing meaningful for the binary to do
/// in that case beyond crashing loudly.
pub async fn wait_for_terminate() {
    let mut term = signal(SignalKind::terminate()).expect("install SIGTERM handler");
    let mut int = signal(SignalKind::interrupt()).expect("install SIGINT handler");
    tokio::select! {
        _ = term.recv() => tracing::info!("received SIGTERM"),
        _ = int.recv() => tracing::info!("received SIGINT"),
    }
}
