use std::time::{Duration, SystemTime};

use anyhow::{anyhow, Context};
use figma_storage::collaboration_events::{CollaborationEventBus, CollaborationEventFamily};
use futures::StreamExt;
use uuid::Uuid;

#[tokio::test]
#[allow(clippy::too_many_lines)] // One linear offline-replay + broker-dedupe lifecycle.
async fn durable_consumer_replays_offline_events_and_broker_dedupes() -> anyhow::Result<()> {
    let nats_url = std::env::var("NATS_URL").unwrap_or_else(|_| "nats://127.0.0.1:4222".to_owned());
    let client = async_nats::connect(&nats_url)
        .await
        .with_context(|| format!("connect test NATS at {nats_url}"))?;
    cleanup_stale_test_streams(&client).await?;
    let suffix = Uuid::now_v7().simple().to_string();
    let stream_name = format!("collaboration_events_test_{suffix}");
    let subject_root = format!("test.collaboration.{suffix}");
    let node_id = format!("replay-test-{suffix}");
    let bus = CollaborationEventBus::with_stream_and_subject_root(
        client.clone(),
        &stream_name,
        &subject_root,
    );

    let result = async {
        let mut stream = bus.ensure_stream().await?;
        let info = stream.info().await?;
        assert_eq!(
            info.config.storage,
            async_nats::jetstream::stream::StorageType::File
        );
        assert_eq!(
            info.config.retention,
            async_nats::jetstream::stream::RetentionPolicy::Limits
        );
        assert!(info
            .config
            .subjects
            .contains(&format!("{subject_root}.comments.>")));

        // Create the durable cursor, then drop every local handle before the
        // event is published. Reopening the same node/family consumer must
        // still receive the retained event.
        let consumer = bus
            .durable_consumer(&node_id, CollaborationEventFamily::Comments)
            .await?;
        drop(consumer);

        let document_id = Uuid::now_v7();
        let offline_event_id = Uuid::now_v7();
        let offline_payload = serde_json::to_vec(&serde_json::json!({
            "event_id": offline_event_id,
            "kind": "created",
            "document_id": document_id,
            "comment_id": Uuid::now_v7(),
            "actor_user_id": Uuid::now_v7(),
        }))?;
        let offline_ack = bus
            .publish(
                format!("{subject_root}.comments.{document_id}"),
                offline_payload.clone(),
            )
            .await?;
        assert!(!offline_ack.duplicate);

        let recovered = bus
            .durable_consumer(&node_id, CollaborationEventFamily::Comments)
            .await?;
        let message = fetch_one(&recovered, Duration::from_secs(2)).await?;
        assert_eq!(message.payload.as_ref(), offline_payload.as_slice());
        message
            .ack()
            .await
            .map_err(|error| anyhow!("ack offline replay event: {error}"))?;

        // A retry carrying the same stable event ID gets a positive publish
        // ACK but does not append a second stream message.
        let dedupe_event_id = Uuid::now_v7();
        let dedupe_payload = serde_json::to_vec(&serde_json::json!({
            "event_id": dedupe_event_id,
            "kind": "reaction.added",
            "document_id": document_id,
            "comment_id": Uuid::now_v7(),
            "user_id": Uuid::now_v7(),
            "emoji": "✅",
        }))?;
        let first = bus
            .publish(
                format!("{subject_root}.comments.{document_id}"),
                dedupe_payload.clone(),
            )
            .await?;
        let duplicate = bus
            .publish(
                format!("{subject_root}.comments.{document_id}"),
                dedupe_payload.clone(),
            )
            .await?;
        assert!(!first.duplicate);
        assert!(duplicate.duplicate);
        assert_eq!(first.sequence, duplicate.sequence);

        let message = fetch_one(&recovered, Duration::from_secs(2)).await?;
        assert_eq!(message.payload.as_ref(), dedupe_payload.as_slice());
        message
            .ack()
            .await
            .map_err(|error| anyhow!("ack broker-deduped event: {error}"))?;
        assert!(fetch_optional(&recovered, Duration::from_millis(300))
            .await?
            .is_none());
        Ok::<(), anyhow::Error>(())
    }
    .await;

    // The test owns this uniquely-named stream; always make a best-effort
    // cleanup so repeated local runs do not accumulate consumers/messages.
    let cleanup = async_nats::jetstream::new(client)
        .delete_stream(&stream_name)
        .await;
    if let Err(error) = cleanup {
        tracing::warn!(%error, %stream_name, "test stream cleanup failed");
    }
    result
}

#[tokio::test]
async fn first_consumer_captures_broker_recovery_race_without_stale_history() -> anyhow::Result<()>
{
    let nats_url = std::env::var("NATS_URL").unwrap_or_else(|_| "nats://127.0.0.1:4222".to_owned());
    let client = async_nats::connect(&nats_url)
        .await
        .with_context(|| format!("connect test NATS at {nats_url}"))?;
    cleanup_stale_test_streams(&client).await?;
    let suffix = Uuid::now_v7().simple().to_string();
    let stream_name = format!("collaboration_events_test_{suffix}");
    let subject_root = format!("test.collaboration.{suffix}");
    let node_id = format!("startup-race-test-{suffix}");
    let bus = CollaborationEventBus::with_stream_and_subject_root(
        client.clone(),
        &stream_name,
        &subject_root,
    );

    let result = async {
        bus.ensure_stream().await?;
        let document_id = Uuid::now_v7();
        let subject = format!("{subject_root}.comments.{document_id}");
        let stale_payload = serde_json::to_vec(&serde_json::json!({
            "event_id": Uuid::now_v7(),
            "kind": "created",
            "document_id": document_id,
            "comment_id": Uuid::now_v7(),
            "actor_user_id": Uuid::now_v7(),
        }))?;
        bus.publish(subject.clone(), stale_payload).await?;

        // Separate the retained historical event from the simulated process
        // start so the server-side timestamp boundary is unambiguous.
        tokio::time::sleep(Duration::from_millis(25)).await;
        let process_started_at = SystemTime::now();
        tokio::time::sleep(Duration::from_millis(25)).await;

        // Simulate the API reconnecting and publishing before this brand-new
        // realtime node manages to create its first durable cursor.
        let recovery_payload = serde_json::to_vec(&serde_json::json!({
            "event_id": Uuid::now_v7(),
            "kind": "created",
            "document_id": document_id,
            "comment_id": Uuid::now_v7(),
            "actor_user_id": Uuid::now_v7(),
        }))?;
        bus.publish(subject, recovery_payload.clone()).await?;

        let consumer = bus
            .durable_consumer_since(
                &node_id,
                CollaborationEventFamily::Comments,
                process_started_at,
            )
            .await?;
        let message = fetch_one(&consumer, Duration::from_secs(2)).await?;
        assert_eq!(message.payload.as_ref(), recovery_payload.as_slice());
        message
            .ack()
            .await
            .map_err(|error| anyhow!("ack startup-race event: {error}"))?;
        assert!(fetch_optional(&consumer, Duration::from_millis(300))
            .await?
            .is_none());
        Ok::<(), anyhow::Error>(())
    }
    .await;

    let cleanup = async_nats::jetstream::new(client)
        .delete_stream(&stream_name)
        .await;
    if let Err(error) = cleanup {
        tracing::warn!(%error, %stream_name, "test stream cleanup failed");
    }
    result
}

/// Destructive local resilience probe: this intentionally recreates the NATS
/// container, so it is opt-in and excluded from ordinary test runs. Recreation
/// is stronger than a process restart and proves both halves of broker restart
/// safety: the stream uses file storage on the mounted volume and the durable
/// consumer cursor/pending message survives.
#[tokio::test]
#[ignore = "recreates the local NATS container"]
async fn pending_event_survives_nats_container_recreation() -> anyhow::Result<()> {
    let nats_url = std::env::var("NATS_URL").unwrap_or_else(|_| "nats://127.0.0.1:4222".to_owned());
    let compose_file = std::env::var("FIGMA_COMPOSE_FILE").unwrap_or_else(|_| {
        std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../docker-compose.yml")
            .display()
            .to_string()
    });
    let suffix = Uuid::now_v7().simple().to_string();
    let stream_name = format!("collaboration_restart_test_{suffix}");
    let node_id = format!("restart-test-{suffix}");
    let document_id = Uuid::now_v7();
    let event_id = Uuid::now_v7();
    let payload = serde_json::to_vec(&serde_json::json!({
        "event_id": event_id,
        "kind": "created",
        "document_id": document_id,
        "comment_id": Uuid::now_v7(),
        "actor_user_id": Uuid::now_v7(),
    }))?;

    let client = async_nats::connect(&nats_url).await?;
    cleanup_stale_test_streams(&client).await?;
    let subject_root = format!("test.collaboration.restart.{suffix}");
    let bus = CollaborationEventBus::with_stream_and_subject_root(
        client.clone(),
        &stream_name,
        &subject_root,
    );
    let consumer = bus
        .durable_consumer(&node_id, CollaborationEventFamily::Comments)
        .await?;
    drop(consumer);
    bus.publish(
        format!("{subject_root}.comments.{document_id}"),
        payload.clone(),
    )
    .await?;
    drop(bus);
    drop(client);

    let compose_for_recreate = compose_file.clone();
    let recreation = tokio::task::spawn_blocking(move || {
        std::process::Command::new("docker")
            .args([
                "compose",
                "-f",
                &compose_for_recreate,
                "up",
                "-d",
                "--force-recreate",
                "nats",
            ])
            .output()
    })
    .await
    .context("join docker compose recreation task")?
    .context("execute docker compose recreation")?;
    if !recreation.status.success() {
        return Err(anyhow!(
            "docker compose recreation using {compose_file} failed: {}",
            String::from_utf8_lossy(&recreation.stderr)
        ));
    }

    let client = connect_with_retry(&nats_url, Duration::from_secs(30)).await?;
    let bus = CollaborationEventBus::with_stream_and_subject_root(
        client.clone(),
        &stream_name,
        &subject_root,
    );
    let result = async {
        let recovered = bus
            .durable_consumer(&node_id, CollaborationEventFamily::Comments)
            .await?;
        let message = fetch_one(&recovered, Duration::from_secs(5)).await?;
        assert_eq!(message.payload.as_ref(), payload.as_slice());
        message
            .ack()
            .await
            .map_err(|error| anyhow!("ack post-restart replay event: {error}"))?;
        Ok::<(), anyhow::Error>(())
    }
    .await;

    let cleanup = async_nats::jetstream::new(client)
        .delete_stream(&stream_name)
        .await;
    if let Err(error) = cleanup {
        tracing::warn!(%error, %stream_name, "restart test stream cleanup failed");
    }
    result
}

async fn connect_with_retry(url: &str, timeout: Duration) -> anyhow::Result<async_nats::Client> {
    let deadline = tokio::time::Instant::now() + timeout;
    loop {
        match async_nats::connect(url).await {
            Ok(client) => return Ok(client),
            Err(error) if tokio::time::Instant::now() < deadline => {
                tracing::debug!(%error, %url, "waiting for NATS restart");
                tokio::time::sleep(Duration::from_millis(250)).await;
            }
            Err(error) => return Err(anyhow!("NATS did not recover at {url}: {error}")),
        }
    }
}

async fn cleanup_stale_test_streams(client: &async_nats::Client) -> anyhow::Result<()> {
    let jetstream = async_nats::jetstream::new(client.clone());
    let mut names = jetstream.stream_names();
    let mut stale = Vec::new();
    while let Some(next) = names.next().await {
        let name = next.map_err(|error| anyhow!("list JetStream names: {error}"))?;
        if name.starts_with("collaboration_events_test_")
            || name.starts_with("collaboration_restart_test_")
        {
            stale.push(name);
        }
    }
    for name in stale {
        jetstream
            .delete_stream(&name)
            .await
            .with_context(|| format!("delete stale collaboration test stream {name}"))?;
    }
    Ok(())
}

async fn fetch_one(
    consumer: &async_nats::jetstream::consumer::Consumer<
        async_nats::jetstream::consumer::pull::Config,
    >,
    wait: Duration,
) -> anyhow::Result<async_nats::jetstream::Message> {
    fetch_optional(consumer, wait)
        .await?
        .ok_or_else(|| anyhow!("timed out waiting for retained collaboration event"))
}

async fn fetch_optional(
    consumer: &async_nats::jetstream::consumer::Consumer<
        async_nats::jetstream::consumer::pull::Config,
    >,
    wait: Duration,
) -> anyhow::Result<Option<async_nats::jetstream::Message>> {
    let mut batch = consumer
        .fetch()
        .max_messages(1)
        .expires(wait)
        .messages()
        .await
        .context("open collaboration event test fetch")?;
    match batch.next().await {
        Some(Ok(message)) => Ok(Some(message)),
        Some(Err(error)) => Err(anyhow!("collaboration test fetch failed: {error}")),
        None => Ok(None),
    }
}
