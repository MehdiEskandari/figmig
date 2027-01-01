//! Live authorization invalidation for direct and group-derived document ACLs.

use std::collections::HashSet;

use chrono::Utc;
use figma_protocol::realtime::DocAccessEventPayload;
use uuid::Uuid;

use crate::state::AppState;

/// One committed document-access transition. Callers may submit duplicate
/// pairs (for example when a user belongs to two affected groups); the helper
/// de-duplicates them before touching Redis or NATS.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub(crate) struct DocumentAccessChange {
    pub document_id: Uuid,
    pub user_id: Uuid,
    pub role: Option<String>,
    /// Direct user ACL rows are paired with the transactional precise outbox
    /// trigger from migration 0065. Group/public-token paths retain the
    /// generic security outbox plus their explicit publish fallback.
    pub transactional_precise: bool,
}

impl DocumentAccessChange {
    pub(crate) fn new(document_id: Uuid, user_id: Uuid, role: Option<&str>) -> Self {
        Self {
            document_id,
            user_id,
            role: role.map(str::to_owned),
            transactional_precise: false,
        }
    }

    pub(crate) fn direct(document_id: Uuid, user_id: Uuid, role: Option<&str>) -> Self {
        Self {
            document_id,
            user_id,
            role: role.map(str::to_owned),
            transactional_precise: true,
        }
    }
}

/// Best-effort live fanout backed by a durable authorization epoch.
///
/// The database mutation is authoritative, so a broker failure does not roll
/// it back. Redis epochs are bumped once per target user (not once per doc) to
/// reject every pre-mutation realtime token in this workspace. NATS then gives
/// already-connected sessions the immediate fail-close signal.
pub(crate) async fn publish_document_access_events(
    state: &AppState,
    kind: &str,
    workspace_id: Uuid,
    actor_user_id: Uuid,
    changes: impl IntoIterator<Item = DocumentAccessChange>,
) {
    let changes: HashSet<DocumentAccessChange> = changes.into_iter().collect();
    if changes.is_empty() {
        return;
    }

    let target_users: HashSet<Uuid> = changes.iter().map(|change| change.user_id).collect();
    for target_user_id in target_users {
        match figma_storage::authz::bump_realtime_authz_epoch(
            &state.redis,
            workspace_id,
            target_user_id,
        )
        .await
        {
            Ok(_) => {
                figma_observability::audit::count_event("figma_realtime_authz_epoch_bumped_total");
                if let Err(error) = crate::realtime_event_outbox::acknowledge_authz_epoch_bump(
                    &state.pg,
                    workspace_id,
                    target_user_id,
                )
                .await
                {
                    tracing::warn!(
                        %error,
                        %workspace_id,
                        %target_user_id,
                        "record document-access fast-path epoch bump failed",
                    );
                }
            }
            Err(error) => {
                tracing::error!(
                    %error,
                    kind,
                    %workspace_id,
                    %target_user_id,
                    "document authz epoch bump failed; relying on live event invalidation",
                );
                figma_observability::audit::count_event(
                    "figma_realtime_authz_epoch_bump_failed_total",
                );
            }
        }
    }

    for change in changes {
        let payload = DocAccessEventPayload {
            event_id: Uuid::now_v7(),
            kind: kind.to_owned(),
            document_id: change.document_id,
            workspace_id,
            user_id: change.user_id,
            role: change.role,
            actor_user_id,
            at: Utc::now(),
        };
        if change.transactional_precise {
            let _ = crate::realtime_event_outbox::publish_document_access_event_fast_path(
                state, &payload,
            )
            .await;
            // Direct ACL rows are now written transactionally by the database
            // trigger. Whether the request fast path claimed it, the dispatcher
            // already owns it, or it just finished publishing, never emit a
            // second event with a different id.
            continue;
        }

        // Group-derived ACL paths still use the generic transactional
        // authorization invalidation plus this low-latency precise companion.
        // Keep that fallback until every group fanout can be represented by a
        // single source-transaction document row.
        let Some(nats) = state.nats.as_ref() else {
            continue;
        };
        let bytes = match serde_json::to_vec(&payload) {
            Ok(bytes) => bytes,
            Err(error) => {
                tracing::warn!(
                    %error,
                    kind,
                    %workspace_id,
                    document_id = %payload.document_id,
                    target_user_id = %payload.user_id,
                    "document access event JSON encode failed",
                );
                figma_observability::audit::count_event_kind(
                    "figma_document_access_event_publish_failed_total",
                    "kind",
                    kind.to_owned(),
                );
                continue;
            }
        };
        let subject = format!("events.documents.{}", payload.document_id);
        match figma_storage::collaboration_events::CollaborationEventBus::new(nats.clone())
            .publish(subject, bytes)
            .await
        {
            Ok(_) => figma_observability::audit::count_event_kind(
                "figma_document_access_event_published_total",
                "kind",
                kind.to_owned(),
            ),
            Err(error) => {
                tracing::warn!(
                    %error,
                    kind,
                    %workspace_id,
                    document_id = %payload.document_id,
                    target_user_id = %payload.user_id,
                    "document access event publish failed",
                );
                figma_observability::audit::count_event_kind(
                    "figma_document_access_event_publish_failed_total",
                    "kind",
                    kind.to_owned(),
                );
            }
        }
    }
}
