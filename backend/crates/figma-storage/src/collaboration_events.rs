//! Durable transport for collaboration control-plane events.
//!
//! Document edits themselves are persisted by the CRDT/snapshot path. This
//! stream covers the smaller events that tell already-open sessions to refresh
//! comments, invalidate permissions, or reload a replaced document baseline.
//! Core NATS alone only reaches subscribers that are online at publish time;
//! the limits-retained JetStream stream plus one durable consumer per realtime
//! node closes that restart window without turning the stream into a work
//! queue (every realtime node must observe every event).

use std::fmt::Write as _;
use std::future::Future;
use std::time::{Duration, SystemTime};

use anyhow::{anyhow, Context};
use async_nats::jetstream::consumer::pull::Config as PullConfig;
use async_nats::jetstream::consumer::{AckPolicy, Consumer, DeliverPolicy};
use async_nats::jetstream::stream::{
    Config as StreamConfig, DiscardPolicy, RetentionPolicy, StorageType,
};
use bytes::Bytes;
use sha2::{Digest, Sha256};

pub const COLLABORATION_EVENT_STREAM: &str = "collaboration_events";
pub const COMMENT_EVENT_FILTER: &str = "events.comments.>";
pub const DOCUMENT_EVENT_FILTER: &str = "events.documents.>";
pub const MEMBER_EVENT_FILTER: &str = "events.members.>";

const RETENTION: Duration = Duration::from_secs(7 * 24 * 60 * 60);
const DUPLICATE_WINDOW: Duration = RETENTION;
const CONSUMER_INACTIVE_THRESHOLD: Duration = Duration::from_secs(8 * 24 * 60 * 60);
const ACK_WAIT: Duration = Duration::from_secs(30);
const PUBLISH_ACK_TIMEOUT: Duration = Duration::from_secs(10);
const MAX_BYTES: i64 = 512 * 1024 * 1024;
const MAX_MESSAGES: i64 = 1_000_000;
const MAX_MESSAGE_SIZE: i32 = 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CollaborationEventFamily {
    Comments,
    Documents,
    Members,
}

impl CollaborationEventFamily {
    #[must_use]
    pub const fn all() -> [Self; 3] {
        [Self::Comments, Self::Documents, Self::Members]
    }

    #[must_use]
    pub const fn filter_subject(self) -> &'static str {
        match self {
            Self::Comments => COMMENT_EVENT_FILTER,
            Self::Documents => DOCUMENT_EVENT_FILTER,
            Self::Members => MEMBER_EVENT_FILTER,
        }
    }

    #[must_use]
    pub const fn consumer_suffix(self) -> &'static str {
        match self {
            Self::Comments => "comments",
            Self::Documents => "documents",
            Self::Members => "members",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CollaborationPublishAck {
    pub sequence: u64,
    pub duplicate: bool,
}

/// A cheap cloneable wrapper around an async-nats JetStream context.
#[derive(Clone)]
pub struct CollaborationEventBus {
    js: async_nats::jetstream::Context,
    stream_name: String,
    subject_root: String,
}

impl CollaborationEventBus {
    #[must_use]
    pub fn new(client: async_nats::Client) -> Self {
        Self::with_stream_and_subject_root(client, COLLABORATION_EVENT_STREAM, "events")
    }

    /// Alternate stream name with production subjects. Prefer
    /// [`Self::with_stream_and_subject_root`] for isolated probes because NATS
    /// rejects overlapping subjects across limits-retained streams.
    #[must_use]
    pub fn with_stream_name(client: async_nats::Client, stream_name: impl Into<String>) -> Self {
        Self::with_stream_and_subject_root(client, stream_name, "events")
    }

    /// Use an isolated subject namespace as well as an alternate stream name.
    /// This keeps integration probes from overlapping production subjects.
    #[must_use]
    pub fn with_stream_and_subject_root(
        client: async_nats::Client,
        stream_name: impl Into<String>,
        subject_root: impl Into<String>,
    ) -> Self {
        Self {
            js: async_nats::jetstream::new(client),
            stream_name: stream_name.into(),
            subject_root: subject_root.into(),
        }
    }

    #[must_use]
    pub fn stream_name(&self) -> &str {
        &self.stream_name
    }

    #[must_use]
    pub fn filter_subject(&self, family: CollaborationEventFamily) -> String {
        format!("{}.{}.>", self.subject_root, family.consumer_suffix())
    }

    /// Create or reconcile the limits-retained collaboration stream. Updating
    /// the existing config preserves server/cluster-owned settings while
    /// repairing the durability settings this application owns.
    pub async fn ensure_stream(&self) -> anyhow::Result<async_nats::jetstream::stream::Stream> {
        let desired = self.desired_stream_config();
        let mut stream = self
            .js
            .get_or_create_stream(desired.clone())
            .await
            .with_context(|| format!("create collaboration stream {}", self.stream_name))?;

        let mut current = stream
            .info()
            .await
            .context("read collaboration stream config")?
            .config
            .clone();
        let mut subjects = current.subjects.clone();
        subjects.sort();
        let mut desired_subjects = desired.subjects.clone();
        desired_subjects.sort();
        let needs_update = subjects != desired_subjects
            || current.retention != desired.retention
            || current.storage != desired.storage
            || current.discard != desired.discard
            || current.max_age != desired.max_age
            || current.max_bytes != desired.max_bytes
            || current.max_messages != desired.max_messages
            || current.max_message_size != desired.max_message_size
            || current.duplicate_window != desired.duplicate_window
            || current.description != desired.description;

        if needs_update {
            current.subjects = desired.subjects;
            current.retention = desired.retention;
            current.storage = desired.storage;
            current.discard = desired.discard;
            current.max_age = desired.max_age;
            current.max_bytes = desired.max_bytes;
            current.max_messages = desired.max_messages;
            current.max_message_size = desired.max_message_size;
            current.duplicate_window = desired.duplicate_window;
            current.description = desired.description;
            self.js
                .update_stream(&current)
                .await
                .context("update collaboration stream config")?;
            stream = self
                .js
                .get_stream(&self.stream_name)
                .await
                .context("reload collaboration stream after config update")?;
        }

        Ok(stream)
    }

    /// Publish and wait for the JetStream server's persistence ACK. If the
    /// JSON payload carries `event_id`, it also becomes `Nats-Msg-Id`, so an
    /// outbox retry after an ACK/SQL race is suppressed inside the broker.
    pub async fn publish(
        &self,
        subject: impl Into<String>,
        payload: impl Into<Bytes>,
    ) -> anyhow::Result<CollaborationPublishAck> {
        let subject = subject.into();
        let payload = payload.into();
        let event_id = serde_json::from_slice::<serde_json::Value>(&payload)
            .ok()
            .and_then(|value| value.get("event_id")?.as_str().map(str::to_owned));
        await_publish_ack(PUBLISH_ACK_TIMEOUT, async {
            let ack = if let Some(event_id) = event_id {
                let mut headers = async_nats::HeaderMap::new();
                headers.insert(async_nats::header::NATS_MESSAGE_ID, event_id);
                self.js
                    .publish_with_headers(subject, headers, payload)
                    .await
                    .context("queue collaboration event to JetStream")?
            } else {
                self.js
                    .publish(subject, payload)
                    .await
                    .context("queue collaboration event to JetStream")?
            };
            let ack = ack
                .await
                .context("await collaboration JetStream publish ACK")?;
            Ok(CollaborationPublishAck {
                sequence: ack.sequence,
                duplicate: ack.duplicate,
            })
        })
        .await
    }

    /// Get the per-node durable pull consumer for one event family. A new node
    /// starts at the call time to avoid replaying stale historical
    /// invalidations; once created, JetStream remembers its cursor and replays
    /// events missed during that node's process or broker restart.
    pub async fn durable_consumer(
        &self,
        node_id: &str,
        family: CollaborationEventFamily,
    ) -> anyhow::Result<Consumer<PullConfig>> {
        self.durable_consumer_since(node_id, family, SystemTime::now())
            .await
    }

    /// Get the durable cursor, using `first_eligible_at` only if this node and
    /// family do not already have one. Realtime captures this timestamp before
    /// opening its listener. If NATS is absent at startup and a publisher wins
    /// the broker-recovery race, the first consumer still receives every event
    /// from this process lifetime without replaying older retained history.
    pub async fn durable_consumer_since(
        &self,
        node_id: &str,
        family: CollaborationEventFamily,
        first_eligible_at: SystemTime,
    ) -> anyhow::Result<Consumer<PullConfig>> {
        let stream = self.ensure_stream().await?;
        let durable_name = durable_consumer_name(node_id, family);
        stream
            .get_or_create_consumer(
                &durable_name,
                PullConfig {
                    durable_name: Some(durable_name.clone()),
                    name: Some(durable_name.clone()),
                    description: Some(format!(
                        "Realtime node {node_id} durable {} collaboration bridge",
                        family.consumer_suffix()
                    )),
                    deliver_policy: DeliverPolicy::ByStartTime {
                        start_time: first_eligible_at.into(),
                    },
                    ack_policy: AckPolicy::Explicit,
                    ack_wait: ACK_WAIT,
                    filter_subject: self.filter_subject(family),
                    max_ack_pending: 4096,
                    inactive_threshold: CONSUMER_INACTIVE_THRESHOLD,
                    ..Default::default()
                },
            )
            .await
            .with_context(|| {
                format!(
                    "create durable collaboration consumer {durable_name} on {}",
                    self.stream_name
                )
            })
    }

    fn desired_stream_config(&self) -> StreamConfig {
        StreamConfig {
            name: self.stream_name.clone(),
            description: Some(
                "Durable comment, document, and membership events for realtime fanout".to_owned(),
            ),
            subjects: CollaborationEventFamily::all()
                .into_iter()
                .map(|family| self.filter_subject(family))
                .collect(),
            retention: RetentionPolicy::Limits,
            storage: StorageType::File,
            discard: DiscardPolicy::Old,
            max_age: RETENTION,
            max_bytes: MAX_BYTES,
            max_messages: MAX_MESSAGES,
            max_message_size: MAX_MESSAGE_SIZE,
            duplicate_window: DUPLICATE_WINDOW,
            ..Default::default()
        }
    }
}

async fn await_publish_ack<F>(
    timeout: Duration,
    publish: F,
) -> anyhow::Result<CollaborationPublishAck>
where
    F: Future<Output = anyhow::Result<CollaborationPublishAck>>,
{
    tokio::time::timeout(timeout, publish).await.map_err(|_| {
        anyhow!(
            "collaboration JetStream publish ACK timed out after {} ms",
            timeout.as_millis()
        )
    })?
}

#[must_use]
pub fn durable_consumer_name(node_id: &str, family: CollaborationEventFamily) -> String {
    let mut node_prefix = node_id
        .chars()
        .map(|character| {
            if character.is_ascii_alphanumeric() || matches!(character, '-' | '_') {
                character
            } else {
                '_'
            }
        })
        .take(40)
        .collect::<String>();
    if node_prefix.is_empty() {
        node_prefix.push_str("node");
    }
    // Kubernetes/node IDs often put their distinguishing token at the end.
    // Hash the full, unsanitized ID so prefix truncation cannot collapse two
    // nodes onto one durable cursor and accidentally load-balance their events.
    let digest = Sha256::digest(node_id.as_bytes());
    let mut node_hash = String::with_capacity(16);
    for byte in &digest[..8] {
        write!(&mut node_hash, "{byte:02x}").expect("writing to String cannot fail");
    }
    format!(
        "rt_v1_{node_prefix}_{node_hash}_{}",
        family.consumer_suffix()
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn durable_names_are_stable_safe_and_bounded() {
        let first =
            durable_consumer_name("realtime.local/one", CollaborationEventFamily::Documents);
        assert_eq!(
            first,
            durable_consumer_name("realtime.local/one", CollaborationEventFamily::Documents)
        );
        assert!(first.starts_with("rt_v1_realtime_local_one_"));
        let name = durable_consumer_name(&"x".repeat(100), CollaborationEventFamily::Comments);
        assert!(name.len() <= 40 + 16 + "rt_v1___comments".len());
        assert!(!name.contains('.'));
        assert!(!name.contains('/'));
        assert_ne!(
            durable_consumer_name(
                &format!("{}-a", "same-prefix".repeat(10)),
                CollaborationEventFamily::Comments
            ),
            durable_consumer_name(
                &format!("{}-b", "same-prefix".repeat(10)),
                CollaborationEventFamily::Comments
            )
        );
    }

    #[test]
    fn every_family_has_a_disjoint_filter() {
        let filters = [
            CollaborationEventFamily::Comments.filter_subject(),
            CollaborationEventFamily::Documents.filter_subject(),
            CollaborationEventFamily::Members.filter_subject(),
        ];
        assert_eq!(filters.len(), 3);
        assert_ne!(filters[0], filters[1]);
        assert_ne!(filters[1], filters[2]);
        assert_ne!(filters[0], filters[2]);
    }

    #[tokio::test(start_paused = true)]
    async fn publish_ack_wait_has_a_hard_deadline() {
        let error = await_publish_ack(Duration::from_secs(10), async {
            std::future::pending::<anyhow::Result<CollaborationPublishAck>>().await
        })
        .await
        .expect_err("a missing broker ACK must time out");
        assert!(error
            .to_string()
            .contains("publish ACK timed out after 10000 ms"));
    }
}
