//! Durable NATS/JetStream to WebSocket bridges for collaboration events.

use std::sync::Arc;
use std::time::{Duration, SystemTime};

use bytes::Bytes;
use figma_protocol::realtime::{DocAccessEventPayload, DocEventPayload, MemberEventPayload};
use figma_storage::collaboration_events::{CollaborationEventBus, CollaborationEventFamily};
use futures::StreamExt;
use uuid::Uuid;

use crate::metrics as rt_metrics;
use crate::recent_event_ids::RecentEventIds;
use crate::rooms::Rooms;

#[derive(Debug, serde::Deserialize)]
struct RealtimeEventEnvelope {
    #[serde(default)]
    event_id: Option<Uuid>,
    #[serde(default)]
    document_id: Option<Uuid>,
}

/// Start one bridge per event family. A limits-retained stream is shared by
/// the fleet, while each realtime node gets its own durable cursor so events
/// are broadcast to every node instead of load-balanced between them.
pub async fn spawn_collaboration_event_bridges(
    nats: async_nats::Client,
    node_id: String,
    rooms: Arc<Rooms>,
    recent_event_ids: Arc<RecentEventIds>,
) -> Vec<tokio::task::JoinHandle<()>> {
    // Capture this before touching JetStream or opening the HTTP/WS listener.
    // A brand-new durable created after a broker-outage recovery must include
    // events that publishers may have persisted earlier in that same recovery
    // window, while still excluding retained history from older processes.
    let first_eligible_at = SystemTime::now();
    let bus = CollaborationEventBus::new(nats.clone());
    let stream_ready = if matches!(
        nats.connection_state(),
        async_nats::connection::State::Connected
    ) {
        match bus.ensure_stream().await {
            Ok(_) => true,
            Err(error) => {
                tracing::error!(
                    %error,
                    "initial durable collaboration stream setup failed; supervisors will retry",
                );
                false
            }
        }
    } else {
        tracing::warn!(
            "NATS is unavailable during realtime startup; durable collaboration supervisors will retry",
        );
        false
    };

    let mut handles = Vec::new();
    for family in CollaborationEventFamily::all() {
        // Establish every durable cursor before the HTTP/WS listener opens
        // when the broker is already connected. When it is unavailable, the
        // supervisor retains first_eligible_at and closes the equivalent
        // publisher/first-consumer race after recovery.
        let initial_consumer = if stream_ready {
            match bus
                .durable_consumer_since(&node_id, family, first_eligible_at)
                .await
            {
                Ok(consumer) => Some(consumer),
                Err(error) => {
                    tracing::error!(
                        %error,
                        %node_id,
                        family = family.consumer_suffix(),
                        "initial durable collaboration consumer creation failed; supervisor will retry",
                    );
                    None
                }
            }
        } else {
            None
        };
        handles.push(tokio::spawn(run_durable_bridge(
            bus.clone(),
            node_id.clone(),
            family,
            first_eligible_at,
            initial_consumer,
            rooms.clone(),
            recent_event_ids.clone(),
        )));
    }
    handles
}

async fn run_durable_bridge(
    bus: CollaborationEventBus,
    node_id: String,
    family: CollaborationEventFamily,
    first_eligible_at: SystemTime,
    mut initial_consumer: Option<
        async_nats::jetstream::consumer::Consumer<async_nats::jetstream::consumer::pull::Config>,
    >,
    rooms: Arc<Rooms>,
    recent_event_ids: Arc<RecentEventIds>,
) {
    loop {
        let consumer = if let Some(consumer) = initial_consumer.take() {
            consumer
        } else {
            match bus
                .durable_consumer_since(&node_id, family, first_eligible_at)
                .await
            {
                Ok(consumer) => consumer,
                Err(error) => {
                    tracing::warn!(
                        %error,
                        %node_id,
                        family = family.consumer_suffix(),
                        "durable collaboration consumer unavailable; retrying",
                    );
                    tokio::time::sleep(Duration::from_secs(1)).await;
                    continue;
                }
            }
        };
        let mut messages = match consumer.messages().await {
            Ok(messages) => messages,
            Err(error) => {
                tracing::warn!(
                    %error,
                    %node_id,
                    family = family.consumer_suffix(),
                    "open durable collaboration message stream failed; retrying",
                );
                tokio::time::sleep(Duration::from_secs(1)).await;
                continue;
            }
        };
        tracing::info!(
            %node_id,
            family = family.consumer_suffix(),
            filter = family.filter_subject(),
            stream = bus.stream_name(),
            "durable collaboration bridge active",
        );

        while let Some(next) = messages.next().await {
            let message = match next {
                Ok(message) => message,
                Err(error) => {
                    tracing::warn!(
                        %error,
                        %node_id,
                        family = family.consumer_suffix(),
                        "durable collaboration stream interrupted; reacquiring consumer",
                    );
                    break;
                }
            };
            if message.info().is_ok_and(|info| info.delivered > 1) {
                figma_observability::audit::count_event(
                    "figma_realtime_collaboration_event_redelivered_total",
                );
            }
            process_event(
                family,
                &rooms,
                &recent_event_ids,
                message.subject.as_str(),
                message.payload.clone(),
            )
            .await;
            if let Err(error) = message.ack().await {
                // Do not mark local success when the broker did not receive the
                // ACK. JetStream will redeliver and RecentEventIds suppresses
                // the already-applied side effect.
                tracing::warn!(
                    %error,
                    %node_id,
                    family = family.consumer_suffix(),
                    "ack durable collaboration event failed; allowing redelivery",
                );
            }
        }
        tokio::time::sleep(Duration::from_millis(500)).await;
    }
}

async fn process_event(
    family: CollaborationEventFamily,
    rooms: &Rooms,
    recent_event_ids: &RecentEventIds,
    subject: &str,
    payload: Bytes,
) {
    match family {
        CollaborationEventFamily::Comments => {
            process_comment_event(rooms, recent_event_ids, subject, payload).await;
        }
        CollaborationEventFamily::Documents => {
            process_document_event(rooms, recent_event_ids, subject, payload).await;
        }
        CollaborationEventFamily::Members => {
            process_member_event(rooms, recent_event_ids, subject, payload).await;
        }
    }
}

async fn process_comment_event(
    rooms: &Rooms,
    recent_event_ids: &RecentEventIds,
    subject: &str,
    payload: Bytes,
) {
    let Some(rest) = subject.strip_prefix("events.comments.") else {
        return;
    };
    let Ok(doc_id) = Uuid::parse_str(rest) else {
        tracing::warn!(%subject, "comment-event bridge: bad doc_id");
        return;
    };
    let envelope = match serde_json::from_slice::<RealtimeEventEnvelope>(&payload) {
        Ok(envelope) => envelope,
        Err(error) => {
            tracing::warn!(%error, %subject, "comment-event bridge: malformed payload");
            return;
        }
    };
    if envelope.document_id != Some(doc_id) {
        tracing::warn!(
            subject_document_id = %doc_id,
            payload_document_id = ?envelope.document_id,
            "comment-event bridge: subject/payload document mismatch",
        );
        return;
    }
    if envelope
        .event_id
        .is_some_and(|event_id| recent_event_ids.contains(event_id))
    {
        figma_observability::audit::count_event("figma_realtime_event_duplicate_dropped_total");
        return;
    }
    let room = {
        let docs = rooms.docs.read().await;
        docs.get(&doc_id).cloned()
    };
    if let Some(room) = room {
        room.fan_comment_event(doc_id, payload).await;
    }
    if let Some(event_id) = envelope.event_id {
        recent_event_ids.remember(event_id);
    }
}

async fn process_document_event(
    rooms: &Rooms,
    recent_event_ids: &RecentEventIds,
    subject: &str,
    payload: Bytes,
) {
    let Some(rest) = subject.strip_prefix("events.documents.") else {
        return;
    };
    let Ok(doc_id) = Uuid::parse_str(rest) else {
        tracing::warn!(%subject, "doc-event bridge: bad doc_id");
        return;
    };
    let kind = serde_json::from_slice::<serde_json::Value>(&payload)
        .ok()
        .and_then(|value| value.get("kind")?.as_str().map(str::to_owned));
    let is_access_event = matches!(kind.as_deref(), Some("access_changed" | "access_removed"));
    let room = {
        let docs = rooms.docs.read().await;
        docs.get(&doc_id).cloned()
    };

    if is_access_event {
        let event = match serde_json::from_slice::<DocAccessEventPayload>(&payload) {
            Ok(event) => event,
            Err(error) => {
                tracing::warn!(%error, %subject, "doc-access bridge: malformed payload");
                rt_metrics::observe_doc_access_event_decode_failure();
                return;
            }
        };
        if event.document_id != doc_id {
            tracing::warn!(
                subject_document_id = %doc_id,
                payload_document_id = %event.document_id,
                "doc-access bridge: subject/payload document mismatch",
            );
            rt_metrics::observe_doc_access_event_decode_failure();
            return;
        }
        if recent_event_ids.contains(event.event_id) {
            figma_observability::audit::count_event("figma_realtime_event_duplicate_dropped_total");
            return;
        }
        if let Some(room) = room {
            room.fan_doc_event(doc_id, payload).await;
        }
        let summary = rooms.invalidate_doc_access(&event).await;
        recent_event_ids.remember(event.event_id);
        rt_metrics::observe_doc_access_event(&event.kind, summary);
        tracing::info!(
            kind = %event.kind,
            workspace_id = %event.workspace_id,
            %doc_id,
            target_user_id = %event.user_id,
            matched = summary.matched,
            invalidated = summary.invalidated,
            migrations_queued = summary.migrations_queued,
            dropped = summary.dropped,
            "document access event fanned",
        );
        return;
    }

    let event = match serde_json::from_slice::<DocEventPayload>(&payload) {
        Ok(event) if event.document_id == doc_id => event,
        Ok(event) => {
            tracing::warn!(
                subject_document_id = %doc_id,
                payload_document_id = %event.document_id,
                "doc-event bridge: subject/payload document mismatch",
            );
            return;
        }
        Err(error) => {
            tracing::warn!(%error, %subject, "doc-event bridge: malformed payload");
            return;
        }
    };
    if recent_event_ids.contains(event.event_id) {
        figma_observability::audit::count_event("figma_realtime_event_duplicate_dropped_total");
        return;
    }
    if let Some(room) = room {
        room.fan_doc_event(doc_id, payload).await;
        if event.reload_required {
            // The event is queued before the fence on each connection's
            // ordered sender, so capable clients receive the exact revision
            // before the MIGRATE fallback forces a fresh baseline load.
            rooms.fence_and_evict(doc_id, "", "").await;
        }
    }
    recent_event_ids.remember(event.event_id);
}

async fn process_member_event(
    rooms: &Rooms,
    recent_event_ids: &RecentEventIds,
    subject: &str,
    payload: Bytes,
) {
    let Some(rest) = subject.strip_prefix("events.members.") else {
        return;
    };
    let Ok(workspace_id) = Uuid::parse_str(rest) else {
        tracing::warn!(%subject, "member-event bridge: bad workspace_id");
        return;
    };
    let event = match serde_json::from_slice::<MemberEventPayload>(&payload) {
        Ok(event) => event,
        Err(error) => {
            tracing::warn!(%error, %subject, "member-event bridge: malformed payload");
            rt_metrics::observe_member_event_decode_failure();
            return;
        }
    };
    if event.workspace_id != workspace_id {
        tracing::warn!(
            subject_workspace_id = %workspace_id,
            payload_workspace_id = %event.workspace_id,
            "member-event bridge: subject/payload workspace mismatch",
        );
        rt_metrics::observe_member_event_decode_failure();
        return;
    }
    if recent_event_ids.contains(event.event_id) {
        figma_observability::audit::count_event("figma_realtime_event_duplicate_dropped_total");
        return;
    }
    let summary = rooms.fan_member_event(workspace_id, &event, payload).await;
    recent_event_ids.remember(event.event_id);
    rt_metrics::observe_member_event(&event.kind, summary);
    tracing::info!(
        kind = %event.kind,
        %workspace_id,
        target_user_id = %event.user_id,
        subscribers = summary.subscribers,
        delivered = summary.delivered,
        invalidated = summary.invalidated,
        migrations_queued = summary.migrations_queued,
        dropped = summary.dropped,
        "member event fanned",
    );
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::rooms::{RoomLimits, DEFAULT_CONN_QUEUE_FRAMES};
    use figma_protocol::realtime::Frame;

    #[tokio::test]
    async fn event_id_is_remembered_only_after_comment_fanout_finishes() {
        let rooms = Arc::new(Rooms::new(RoomLimits::default()));
        let recent = Arc::new(RecentEventIds::default());
        let doc_id = Uuid::now_v7();
        let event_id = Uuid::now_v7();
        let room = rooms.open_doc(doc_id, Uuid::now_v7()).await.unwrap();
        let (sender, mut receiver) = tokio::sync::mpsc::channel(DEFAULT_CONN_QUEUE_FRAMES);
        let (slow_consumer, _slow_receiver) = tokio::sync::watch::channel(false);
        room.subscribe_comments(1, sender, slow_consumer).await;
        let held_fanout_lock = room.comment_subscribers.lock().await;
        let payload = Bytes::from(
            serde_json::to_vec(&serde_json::json!({
                "event_id": event_id,
                "document_id": doc_id,
                "kind": "created",
            }))
            .unwrap(),
        );
        let subject = format!("events.comments.{doc_id}");
        let task = {
            let rooms = rooms.clone();
            let recent = recent.clone();
            let payload = payload.clone();
            let subject = subject.clone();
            tokio::spawn(async move {
                process_comment_event(&rooms, &recent, &subject, payload).await;
            })
        };

        tokio::task::yield_now().await;
        assert!(
            !recent.contains(event_id),
            "cancellation before fanout completion must leave redelivery eligible"
        );
        drop(held_fanout_lock);
        task.await.expect("fanout task should not panic");
        assert!(recent.contains(event_id));
        assert!(matches!(
            receiver.try_recv(),
            Ok(Frame::CommentEvent { .. })
        ));

        process_comment_event(&rooms, &recent, &subject, payload).await;
        assert!(
            receiver.try_recv().is_err(),
            "completed redelivery should be suppressed"
        );
    }
}
