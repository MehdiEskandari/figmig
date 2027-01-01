//! NATS connection helpers shared by API, realtime, worker, and job queues.

use anyhow::{bail, Context};

fn optional_environment(name: &str) -> anyhow::Result<Option<String>> {
    match std::env::var(name) {
        Ok(value) if value.trim().is_empty() => Ok(None),
        Ok(value) => Ok(Some(value)),
        Err(std::env::VarError::NotPresent) => Ok(None),
        Err(error) => Err(error).with_context(|| format!("read {name}")),
    }
}

/// Build NATS options with optional user/password authentication.
///
/// `async_nats::connect(url)` does not apply URL user-info as connection
/// credentials. Reading credentials separately also keeps passwords out of
/// connection-error messages and process arguments.
pub fn connect_options_from_env() -> anyhow::Result<async_nats::ConnectOptions> {
    let username = optional_environment("NATS_USERNAME")?;
    let password = optional_environment("NATS_PASSWORD")?;
    match (username, password) {
        (Some(username), Some(password)) => Ok(async_nats::ConnectOptions::with_user_and_password(
            username, password,
        )),
        (None, None) => Ok(async_nats::ConnectOptions::new()),
        _ => bail!("NATS_USERNAME and NATS_PASSWORD must be configured together"),
    }
}

/// Connect using the shared authentication contract.
pub async fn connect(url: &str) -> anyhow::Result<async_nats::Client> {
    connect_options_from_env()?
        .connect(url)
        .await
        .context("connect to NATS")
}
