mod common;

use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use anyhow::anyhow;
use chrono::Utc;
use figma_api::realtime_event_outbox::{
    enqueue_document_event, process_once_with_handlers, RealtimeEventOutboxConfig,
};
use figma_protocol::realtime::{DocEventPayload, MemberEventPayload};
use serde_json::Value;
use sqlx::Row;
use uuid::Uuid;

use common::{make_env, seed_doc_in, seed_user, seed_workspace_for, seed_workspace_member};

async fn clear_workspace_outbox(pool: &figma_storage::PgPool, workspace_id: Uuid) {
    sqlx::query("DELETE FROM realtime_event_outbox WHERE workspace_id = $1")
        .bind(workspace_id)
        .execute(pool)
        .await
        .expect("clear workspace outbox fixtures");
}

#[tokio::test]
async fn authorization_triggers_commit_rollback_and_coalesce_with_source_transaction() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let peer = seed_user(&env.state).await;
    let workspace_id = seed_workspace_for(&env.state, owner.id).await;
    seed_workspace_member(&env.state, workspace_id, peer.id, "editor").await;
    let document_id = seed_doc_in(&env.state, workspace_id, owner.id).await;
    clear_workspace_outbox(&env.state.pg, workspace_id).await;

    let mut rolled_back = env.state.pg.begin().await.expect("begin rollback tx");
    sqlx::query(
        "UPDATE workspace_members SET role = 'viewer' WHERE workspace_id = $1 AND user_id = $2",
    )
    .bind(workspace_id)
    .bind(peer.id)
    .execute(&mut *rolled_back)
    .await
    .expect("update role in rollback tx");
    let visible_inside: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM realtime_event_outbox WHERE workspace_id = $1 AND target_user_id = $2",
    )
    .bind(workspace_id)
    .bind(peer.id)
    .fetch_one(&mut *rolled_back)
    .await
    .expect("count transaction-local outbox row");
    assert_eq!(visible_inside, 1);
    rolled_back.rollback().await.expect("rollback source tx");

    let visible_after_rollback: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM realtime_event_outbox WHERE workspace_id = $1 AND target_user_id = $2",
    )
    .bind(workspace_id)
    .bind(peer.id)
    .fetch_one(&env.state.pg)
    .await
    .expect("count rolled-back outbox rows");
    assert_eq!(visible_after_rollback, 0);

    let mut committed = env.state.pg.begin().await.expect("begin commit tx");
    sqlx::query(
        "UPDATE workspace_members SET role = 'viewer' WHERE workspace_id = $1 AND user_id = $2",
    )
    .bind(workspace_id)
    .bind(peer.id)
    .execute(&mut *committed)
    .await
    .expect("update workspace role");
    sqlx::query(
        r#"INSERT INTO document_acl
              (workspace_id, document_id, principal_type, principal_id, role)
           VALUES ($1, $2, 'user', $3, 'viewer')"#,
    )
    .bind(workspace_id)
    .bind(document_id)
    .bind(peer.id)
    .execute(&mut *committed)
    .await
    .expect("insert direct ACL in same tx");
    committed.commit().await.expect("commit source tx");

    let rows = sqlx::query(
        r#"SELECT subject, payload, requires_authz_epoch
           FROM realtime_event_outbox
           WHERE workspace_id = $1 AND target_user_id = $2"#,
    )
    .bind(workspace_id)
    .bind(peer.id)
    .fetch_all(&env.state.pg)
    .await
    .expect("load committed outbox row");
    assert_eq!(
        rows.len(),
        2,
        "one transaction needs a workspace fallback plus a precise document event",
    );
    let member = rows
        .iter()
        .find(|row| row.get::<String, _>("subject") == format!("events.members.{workspace_id}"))
        .expect("generic member fallback row");
    assert!(member.get::<bool, _>("requires_authz_epoch"));
    let member_payload: Value = member.get("payload");
    assert_eq!(member_payload["kind"], "authorization_changed");
    assert_eq!(member_payload["workspace_id"], workspace_id.to_string());
    assert_eq!(member_payload["user_id"], peer.id.to_string());
    let member_event_id = member_payload["event_id"]
        .as_str()
        .expect("authorization event_id")
        .parse::<Uuid>()
        .expect("authorization event_id UUID");
    assert!(!member_event_id.is_nil());

    let document = rows
        .iter()
        .find(|row| row.get::<String, _>("subject") == format!("events.documents.{document_id}"))
        .expect("precise document-access row");
    assert!(document.get::<bool, _>("requires_authz_epoch"));
    let document_payload: Value = document.get("payload");
    assert_eq!(document_payload["kind"], "access_changed");
    assert_eq!(document_payload["document_id"], document_id.to_string());
    assert_eq!(document_payload["workspace_id"], workspace_id.to_string());
    assert_eq!(document_payload["user_id"], peer.id.to_string());
    assert_eq!(document_payload["role"], "viewer");
    let document_event_id = document_payload["event_id"]
        .as_str()
        .expect("document access event_id")
        .parse::<Uuid>()
        .expect("document access event_id UUID");
    assert!(!document_event_id.is_nil());
    assert_ne!(member_event_id, document_event_id);

    clear_workspace_outbox(&env.state.pg, workspace_id).await;
    let mut revoked = env
        .state
        .pg
        .begin()
        .await
        .expect("begin direct revoke rollback");
    sqlx::query(
        "DELETE FROM document_acl WHERE document_id = $1 AND principal_type = 'user' AND principal_id = $2",
    )
    .bind(document_id)
    .bind(peer.id)
    .execute(&mut *revoked)
    .await
    .expect("delete direct ACL inside rollback tx");
    let removed_payload: Value = sqlx::query_scalar(
        r#"SELECT payload
           FROM realtime_event_outbox
           WHERE subject = $1 AND target_user_id = $2"#,
    )
    .bind(format!("events.documents.{document_id}"))
    .bind(peer.id)
    .fetch_one(&mut *revoked)
    .await
    .expect("load transaction-local access removal");
    assert_eq!(removed_payload["kind"], "access_removed");
    assert!(removed_payload["role"].is_null());
    revoked.rollback().await.expect("rollback direct revoke");
    let removal_after_rollback: i64 =
        sqlx::query_scalar("SELECT count(*) FROM realtime_event_outbox WHERE workspace_id = $1")
            .bind(workspace_id)
            .fetch_one(&env.state.pg)
            .await
            .expect("count rolled-back precise access events");
    assert_eq!(removal_after_rollback, 0);
}

#[tokio::test]
async fn deleting_group_preserves_cascade_evidence_for_durable_invalidation() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let peer = seed_user(&env.state).await;
    let workspace_id = seed_workspace_for(&env.state, owner.id).await;
    seed_workspace_member(&env.state, workspace_id, peer.id, "viewer").await;
    let document_id = seed_doc_in(&env.state, workspace_id, owner.id).await;
    let group_id = Uuid::now_v7();
    sqlx::query(
        "INSERT INTO workspace_groups (id, workspace_id, name, created_by) VALUES ($1, $2, $3, $4)",
    )
    .bind(group_id)
    .bind(workspace_id)
    .bind(format!("outbox-{group_id}"))
    .bind(owner.id)
    .execute(&env.state.pg)
    .await
    .expect("seed group");
    sqlx::query("INSERT INTO workspace_group_members (group_id, user_id) VALUES ($1, $2)")
        .bind(group_id)
        .bind(peer.id)
        .execute(&env.state.pg)
        .await
        .expect("seed group member");
    sqlx::query(
        "INSERT INTO document_group_acl (document_id, group_id, role) VALUES ($1, $2, 'editor')",
    )
    .bind(document_id)
    .bind(group_id)
    .execute(&env.state.pg)
    .await
    .expect("seed group grant");
    clear_workspace_outbox(&env.state.pg, workspace_id).await;

    sqlx::query("DELETE FROM workspace_groups WHERE id = $1")
        .bind(group_id)
        .execute(&env.state.pg)
        .await
        .expect("delete group with cascades");

    let count: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM realtime_event_outbox WHERE workspace_id = $1 AND target_user_id = $2",
    )
    .bind(workspace_id)
    .bind(peer.id)
    .fetch_one(&env.state.pg)
    .await
    .expect("count group-delete invalidations");
    assert_eq!(count, 1);
}

#[tokio::test]
async fn document_and_workspace_boundaries_invalidate_every_effective_principal() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let peer = seed_user(&env.state).await;
    let workspace_id = seed_workspace_for(&env.state, owner.id).await;
    seed_workspace_member(&env.state, workspace_id, peer.id, "viewer").await;
    let document_id = seed_doc_in(&env.state, workspace_id, owner.id).await;
    clear_workspace_outbox(&env.state.pg, workspace_id).await;

    sqlx::query("UPDATE documents SET deleted_at = now() WHERE id = $1")
        .bind(document_id)
        .execute(&env.state.pg)
        .await
        .expect("soft-delete document boundary");
    let mut document_targets = sqlx::query_scalar::<_, Uuid>(
        "SELECT target_user_id FROM realtime_event_outbox WHERE workspace_id = $1 ORDER BY target_user_id",
    )
    .bind(workspace_id)
    .fetch_all(&env.state.pg)
    .await
    .expect("load document boundary targets");
    document_targets.sort();
    let mut expected = vec![owner.id, peer.id];
    expected.sort();
    assert_eq!(document_targets, expected);

    sqlx::query("UPDATE documents SET deleted_at = NULL WHERE id = $1")
        .bind(document_id)
        .execute(&env.state.pg)
        .await
        .expect("restore document fixture");
    clear_workspace_outbox(&env.state.pg, workspace_id).await;
    sqlx::query("UPDATE documents SET owner_user_id = $2 WHERE id = $1")
        .bind(document_id)
        .bind(peer.id)
        .execute(&env.state.pg)
        .await
        .expect("transfer document owner boundary");
    let owner_change_count: i64 =
        sqlx::query_scalar("SELECT count(*) FROM realtime_event_outbox WHERE workspace_id = $1")
            .bind(workspace_id)
            .fetch_one(&env.state.pg)
            .await
            .expect("count owner-boundary invalidations");
    assert_eq!(owner_change_count, 2);

    clear_workspace_outbox(&env.state.pg, workspace_id).await;
    sqlx::query("UPDATE workspaces SET deleted_at = now() WHERE id = $1")
        .bind(workspace_id)
        .execute(&env.state.pg)
        .await
        .expect("soft-delete workspace boundary");
    let workspace_change_count: i64 =
        sqlx::query_scalar("SELECT count(*) FROM realtime_event_outbox WHERE workspace_id = $1")
            .bind(workspace_id)
            .fetch_one(&env.state.pg)
            .await
            .expect("count workspace-boundary invalidations");
    assert_eq!(workspace_change_count, 2);
}

#[tokio::test]
async fn epoch_and_publish_failures_retry_without_repeating_completed_steps() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let peer = seed_user(&env.state).await;
    let workspace_id = seed_workspace_for(&env.state, owner.id).await;
    seed_workspace_member(&env.state, workspace_id, peer.id, "editor").await;
    clear_workspace_outbox(&env.state.pg, workspace_id).await;
    sqlx::query(
        "UPDATE workspace_members SET role = 'viewer' WHERE workspace_id = $1 AND user_id = $2",
    )
    .bind(workspace_id)
    .bind(peer.id)
    .execute(&env.state.pg)
    .await
    .expect("enqueue authorization invalidation");
    let expected_event_id: Uuid = sqlx::query_scalar(
        r#"SELECT (payload->>'event_id')::uuid
           FROM realtime_event_outbox
           WHERE workspace_id = $1 AND target_user_id = $2"#,
    )
    .bind(workspace_id)
    .bind(peer.id)
    .fetch_one(&env.state.pg)
    .await
    .expect("load stable authorization event_id");

    let config = RealtimeEventOutboxConfig {
        retry_base: Duration::ZERO,
        retry_max: Duration::ZERO,
        workspace_filter: Some(workspace_id),
        ..RealtimeEventOutboxConfig::default()
    };
    let epoch_calls = Arc::new(AtomicUsize::new(0));
    let publish_calls = Arc::new(AtomicUsize::new(0));
    let failed_epoch_calls = epoch_calls.clone();
    let blocked_publish_calls = publish_calls.clone();
    let epoch_failure = process_once_with_handlers(
        &env.state.pg,
        &config,
        move |seen_workspace, seen_user| {
            let calls = failed_epoch_calls.clone();
            async move {
                assert_eq!(seen_workspace, workspace_id);
                assert_eq!(seen_user, peer.id);
                calls.fetch_add(1, Ordering::SeqCst);
                Err(anyhow!("Redis unavailable"))
            }
        },
        move |_subject, _payload| {
            let calls = blocked_publish_calls.clone();
            async move {
                calls.fetch_add(1, Ordering::SeqCst);
                Ok(())
            }
        },
    )
    .await
    .expect("epoch-failure outbox pass");
    assert_eq!(epoch_failure.events_claimed, 1);
    assert_eq!(epoch_failure.authz_epochs_bumped, 0);
    assert_eq!(epoch_failure.events_published, 0);
    assert_eq!(epoch_failure.events_retried, 1);
    assert_eq!(epoch_calls.load(Ordering::SeqCst), 1);
    assert_eq!(publish_calls.load(Ordering::SeqCst), 0);

    let before_publish_retry = sqlx::query(
        r#"SELECT authz_epoch_bumped_at, attempt_count
           FROM realtime_event_outbox
           WHERE workspace_id = $1 AND target_user_id = $2"#,
    )
    .bind(workspace_id)
    .bind(peer.id)
    .fetch_one(&env.state.pg)
    .await
    .expect("load epoch retry row");
    assert!(before_publish_retry
        .try_get::<Option<chrono::DateTime<Utc>>, _>("authz_epoch_bumped_at")
        .expect("epoch timestamp")
        .is_none());
    assert_eq!(before_publish_retry.get::<i32, _>("attempt_count"), 1);

    let first_epoch_calls = epoch_calls.clone();
    let first = process_once_with_handlers(
        &env.state.pg,
        &config,
        move |seen_workspace, seen_user| {
            let calls = first_epoch_calls.clone();
            async move {
                assert_eq!(seen_workspace, workspace_id);
                assert_eq!(seen_user, peer.id);
                calls.fetch_add(1, Ordering::SeqCst);
                Ok(())
            }
        },
        |_subject, _payload| async { Err(anyhow!("NATS unavailable")) },
    )
    .await
    .expect("first outbox pass");
    assert_eq!(first.events_claimed, 1);
    assert_eq!(first.authz_epochs_bumped, 1);
    assert_eq!(first.events_retried, 1);
    assert_eq!(epoch_calls.load(Ordering::SeqCst), 2);

    let persisted = sqlx::query(
        r#"SELECT authz_epoch_bumped_at, published_at, attempt_count
           FROM realtime_event_outbox
           WHERE workspace_id = $1 AND target_user_id = $2"#,
    )
    .bind(workspace_id)
    .bind(peer.id)
    .fetch_one(&env.state.pg)
    .await
    .expect("load retry row");
    assert!(persisted
        .try_get::<Option<chrono::DateTime<Utc>>, _>("authz_epoch_bumped_at")
        .expect("epoch timestamp")
        .is_some());
    assert!(persisted
        .try_get::<Option<chrono::DateTime<Utc>>, _>("published_at")
        .expect("published timestamp")
        .is_none());
    assert_eq!(persisted.get::<i32, _>("attempt_count"), 2);

    let published = Arc::new(Mutex::new(Vec::<(String, Vec<u8>)>::new()));
    let second_epoch_calls = epoch_calls.clone();
    let captured = published.clone();
    let second = process_once_with_handlers(
        &env.state.pg,
        &config,
        move |_seen_workspace, _seen_user| {
            let calls = second_epoch_calls.clone();
            async move {
                calls.fetch_add(1, Ordering::SeqCst);
                Ok(())
            }
        },
        move |subject, payload| {
            let captured = captured.clone();
            async move {
                captured
                    .lock()
                    .expect("capture lock")
                    .push((subject, payload));
                Ok(())
            }
        },
    )
    .await
    .expect("second outbox pass");
    assert_eq!(second.events_claimed, 1);
    assert_eq!(second.authz_epochs_bumped, 0);
    assert_eq!(second.events_published, 1);
    assert_eq!(epoch_calls.load(Ordering::SeqCst), 2);

    let captured = published.lock().expect("read captured publish");
    assert_eq!(captured.len(), 1);
    assert_eq!(captured[0].0, format!("events.members.{workspace_id}"));
    let payload: MemberEventPayload =
        serde_json::from_slice(&captured[0].1).expect("decode member outbox payload");
    assert_eq!(payload.kind, "authorization_changed");
    assert_eq!(payload.event_id, expected_event_id);
    assert_eq!(payload.workspace_id, workspace_id);
    assert_eq!(payload.user_id, peer.id);
}

#[tokio::test]
async fn exact_document_event_is_part_of_callers_transaction() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let workspace_id = seed_workspace_for(&env.state, owner.id).await;
    let document_id = seed_doc_in(&env.state, workspace_id, owner.id).await;
    let operation_id = Uuid::now_v7();
    let event = DocEventPayload {
        event_id: Uuid::now_v7(),
        kind: "version_restored".to_owned(),
        document_id,
        actor_user_id: owner.id,
        at: Utc::now(),
        revision: Some(9),
        previous_revision: Some(8),
        source_snapshot_seq: Some(2),
        operation_id: Some(operation_id),
        branch_id: None,
        reload_required: true,
    };

    let mut rolled_back = env.state.pg.begin().await.expect("begin document tx");
    enqueue_document_event(&mut rolled_back, &event)
        .await
        .expect("enqueue exact document event");
    let revision_inside: i64 =
        sqlx::query_scalar("SELECT collaboration_revision FROM documents WHERE id = $1")
            .bind(document_id)
            .fetch_one(&mut *rolled_back)
            .await
            .expect("load transaction-local collaboration revision");
    assert_eq!(revision_inside, 1);
    let visible_inside: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM realtime_event_outbox WHERE subject = $1 AND payload->>'operation_id' = $2",
    )
    .bind(format!("events.documents.{document_id}"))
    .bind(operation_id.to_string())
    .fetch_one(&mut *rolled_back)
    .await
    .expect("count exact event inside tx");
    assert_eq!(visible_inside, 1);
    rolled_back.rollback().await.expect("rollback exact event");

    let after_rollback: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM realtime_event_outbox WHERE subject = $1 AND payload->>'operation_id' = $2",
    )
    .bind(format!("events.documents.{document_id}"))
    .bind(operation_id.to_string())
    .fetch_one(&env.state.pg)
    .await
    .expect("count exact event after rollback");
    assert_eq!(after_rollback, 0);
    let revision_after_rollback: i64 =
        sqlx::query_scalar("SELECT collaboration_revision FROM documents WHERE id = $1")
            .bind(document_id)
            .fetch_one(&env.state.pg)
            .await
            .expect("load rolled-back collaboration revision");
    assert_eq!(revision_after_rollback, 0);

    let mut committed = env
        .state
        .pg
        .begin()
        .await
        .expect("begin committed document tx");
    enqueue_document_event(&mut committed, &event)
        .await
        .expect("enqueue committed exact event");
    committed.commit().await.expect("commit exact event");
    let after_commit: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM realtime_event_outbox WHERE subject = $1 AND payload->>'operation_id' = $2",
    )
    .bind(format!("events.documents.{document_id}"))
    .bind(operation_id.to_string())
    .fetch_one(&env.state.pg)
    .await
    .expect("count exact event after commit");
    assert_eq!(after_commit, 1);
    let stored_event_id: Uuid = sqlx::query_scalar(
        "SELECT (payload->>'event_id')::uuid FROM realtime_event_outbox WHERE subject = $1 AND payload->>'operation_id' = $2",
    )
    .bind(format!("events.documents.{document_id}"))
    .bind(operation_id.to_string())
    .fetch_one(&env.state.pg)
    .await
    .expect("load exact document event_id");
    assert_eq!(stored_event_id, event.event_id);
    let revision_after_commit: i64 =
        sqlx::query_scalar("SELECT collaboration_revision FROM documents WHERE id = $1")
            .bind(document_id)
            .fetch_one(&env.state.pg)
            .await
            .expect("load committed collaboration revision");
    assert_eq!(revision_after_commit, 1);

    let mut duplicate = env
        .state
        .pg
        .begin()
        .await
        .expect("begin duplicate event tx");
    enqueue_document_event(&mut duplicate, &event)
        .await
        .expect("dedupe exact document event");
    duplicate.commit().await.expect("commit duplicate event tx");
    let revision_after_duplicate: i64 =
        sqlx::query_scalar("SELECT collaboration_revision FROM documents WHERE id = $1")
            .bind(document_id)
            .fetch_one(&env.state.pg)
            .await
            .expect("load deduplicated collaboration revision");
    assert_eq!(revision_after_duplicate, 1);

    let informational_event = DocEventPayload {
        event_id: Uuid::now_v7(),
        kind: "branch_created".to_owned(),
        operation_id: Some(Uuid::now_v7()),
        reload_required: false,
        ..event
    };
    let mut informational = env
        .state
        .pg
        .begin()
        .await
        .expect("begin informational event tx");
    enqueue_document_event(&mut informational, &informational_event)
        .await
        .expect("enqueue informational document event");
    informational
        .commit()
        .await
        .expect("commit informational event tx");
    let revision_after_informational: i64 =
        sqlx::query_scalar("SELECT collaboration_revision FROM documents WHERE id = $1")
            .bind(document_id)
            .fetch_one(&env.state.pg)
            .await
            .expect("load informational collaboration revision");
    assert_eq!(revision_after_informational, 1);
}
