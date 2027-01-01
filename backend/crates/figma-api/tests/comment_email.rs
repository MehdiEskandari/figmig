//! Database-backed coverage for durable comment-email grouping, eligibility,
//! trigger capture, and retry state.

mod common;

use std::sync::{Arc, Mutex};

use anyhow::anyhow;
use chrono::{TimeDelta, Utc};
use figma_api::comment_email::{
    process_once_with_sender, CommentEmailConfig, OutboundCommentEmail,
};
use sqlx::Row;
use uuid::Uuid;

use crate::common::*;

fn scoped_config(document_id: Uuid) -> CommentEmailConfig {
    CommentEmailConfig {
        document_filter: Some(document_id),
        base_url: "http://127.0.0.1:8123".to_string(),
        ..CommentEmailConfig::default()
    }
}

async fn rename_user(state: &figma_api::AppState, user_id: Uuid, name: &str) {
    sqlx::query("UPDATE users SET display_name = $2 WHERE id = $1")
        .bind(user_id)
        .bind(name)
        .execute(&state.pg)
        .await
        .expect("rename user");
}

async fn set_master_email(state: &figma_api::AppState, user_id: Uuid, enabled: bool) {
    sqlx::query(
        r#"
        INSERT INTO user_notification_prefs (user_id, key, enabled, updated_at)
        VALUES ($1, 'email.master', $2, now())
        ON CONFLICT (user_id, key) DO UPDATE
          SET enabled = EXCLUDED.enabled, updated_at = now()
        "#,
    )
    .bind(user_id)
    .bind(enabled)
    .execute(&state.pg)
    .await
    .expect("set email master");
}

async fn set_file_mode(state: &figma_api::AppState, user_id: Uuid, document_id: Uuid, mode: &str) {
    let mut tx = state.pg.begin().await.expect("begin pref tx");
    for candidate in ["everything", "mentions", "nothing"] {
        let key = format!("email.comments.file.{document_id}.{candidate}");
        sqlx::query(
            r#"
            INSERT INTO user_notification_prefs (user_id, key, enabled, updated_at)
            VALUES ($1, $2, $3, now())
            ON CONFLICT (user_id, key) DO UPDATE
              SET enabled = EXCLUDED.enabled, updated_at = now()
            "#,
        )
        .bind(user_id)
        .bind(key)
        .bind(candidate == mode)
        .execute(&mut *tx)
        .await
        .expect("set file mode row");
    }
    tx.commit().await.expect("commit pref tx");
}

async fn insert_comment(
    state: &figma_api::AppState,
    document_id: Uuid,
    author_user_id: Uuid,
    parent_id: Option<Uuid>,
    body: &str,
) -> Uuid {
    let id = Uuid::now_v7();
    sqlx::query(
        r#"
        INSERT INTO comments (id, document_id, parent_id, author_user_id, body)
        VALUES ($1, $2, $3, $4, $5)
        "#,
    )
    .bind(id)
    .bind(document_id)
    .bind(parent_id)
    .bind(author_user_id)
    .bind(body)
    .execute(&state.pg)
    .await
    .expect("insert comment");
    id
}

async fn backdate_comment_event(
    state: &figma_api::AppState,
    comment_id: Uuid,
    event_kind: &str,
    at: chrono::DateTime<Utc>,
) {
    let result = sqlx::query(
        r#"
        UPDATE comment_email_events
        SET created_at = $3
        WHERE comment_id = $1 AND event_kind = $2 AND expanded_at IS NULL
        "#,
    )
    .bind(comment_id)
    .bind(event_kind)
    .bind(at)
    .execute(&state.pg)
    .await
    .expect("backdate comment event");
    assert!(result.rows_affected() > 0, "source event was not captured");
}

async fn recording_pass(
    state: &figma_api::AppState,
    config: &CommentEmailConfig,
) -> (
    figma_api::comment_email::CommentEmailRunStats,
    Vec<OutboundCommentEmail>,
) {
    let sent = Arc::new(Mutex::new(Vec::new()));
    let sink = Arc::clone(&sent);
    let stats = process_once_with_sender(&state.pg, config, move |mail| {
        let sink = Arc::clone(&sink);
        async move {
            sink.lock().expect("recording sender lock").push(mail);
            Ok(())
        }
    })
    .await
    .expect("comment email pass");
    let mail = sent.lock().expect("recorded mail lock").clone();
    (stats, mail)
}

#[tokio::test]
async fn explicit_everything_groups_two_file_comments_into_one_email() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let actor = seed_user(&env.state).await;
    let subscriber = seed_user(&env.state).await;
    rename_user(&env.state, actor.id, "Alice Actor").await;
    rename_user(&env.state, subscriber.id, "Sam Subscriber").await;

    let workspace_id = seed_workspace_for(&env.state, owner.id).await;
    seed_workspace_member(&env.state, workspace_id, actor.id, "editor").await;
    seed_workspace_member(&env.state, workspace_id, subscriber.id, "viewer").await;
    let document_id = seed_doc_in(&env.state, workspace_id, owner.id).await;
    set_master_email(&env.state, owner.id, false).await;
    set_file_mode(&env.state, subscriber.id, document_id, "everything").await;

    let first = insert_comment(
        &env.state,
        document_id,
        actor.id,
        None,
        "First grouped note",
    )
    .await;
    let second = insert_comment(
        &env.state,
        document_id,
        actor.id,
        None,
        "Second grouped note",
    )
    .await;
    let closed_window = Utc::now() - TimeDelta::hours(2);
    backdate_comment_event(&env.state, first, "new_comment", closed_window).await;
    backdate_comment_event(&env.state, second, "new_comment", closed_window).await;

    let (stats, sent) = recording_pass(&env.state, &scoped_config(document_id)).await;
    assert_eq!(stats.events_expanded, 2);
    assert_eq!(stats.batches_sent, 1);
    assert_eq!(sent.len(), 1);
    assert_eq!(sent[0].to, subscriber.email);
    assert!(sent[0].subject.contains("2 comment updates"));
    assert!(sent[0].body_text.contains("First grouped note"));
    assert!(sent[0].body_text.contains("Second grouped note"));

    let batch = sqlx::query(
        r#"
        SELECT attempt_count, sent_at, last_error
        FROM comment_email_batches
        WHERE document_id = $1 AND recipient_user_id = $2
        "#,
    )
    .bind(document_id)
    .bind(subscriber.id)
    .fetch_one(&env.state.pg)
    .await
    .expect("sent batch");
    assert_eq!(batch.get::<i32, _>("attempt_count"), 1);
    assert!(batch
        .get::<Option<chrono::DateTime<Utc>>, _>("sent_at")
        .is_some());
    assert_eq!(batch.get::<Option<String>, _>("last_error"), None);
}

#[tokio::test]
async fn nothing_keeps_direct_mentions_while_mentions_mode_adds_thread_activity() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let actor = seed_user(&env.state).await;
    let participant = seed_user(&env.state).await;
    rename_user(&env.state, actor.id, "Alice Actor").await;
    rename_user(&env.state, participant.id, "Pat Participant").await;

    let workspace_id = seed_workspace_for(&env.state, owner.id).await;
    seed_workspace_member(&env.state, workspace_id, actor.id, "editor").await;
    seed_workspace_member(&env.state, workspace_id, participant.id, "viewer").await;
    let document_id = seed_doc_in(&env.state, workspace_id, owner.id).await;
    set_master_email(&env.state, owner.id, false).await;
    set_file_mode(&env.state, participant.id, document_id, "nothing").await;

    let participant_root = insert_comment(
        &env.state,
        document_id,
        participant.id,
        None,
        "Participant thread",
    )
    .await;
    let edited = insert_comment(&env.state, document_id, actor.id, None, "Before mention").await;
    let edited_body = format!("Before mention, now @{}", participant.email);
    sqlx::query("UPDATE comments SET body = $2, updated_at = now() WHERE id = $1")
        .bind(edited)
        .bind(&edited_body)
        .execute(&env.state.pg)
        .await
        .expect("edit comment with mention");
    sqlx::query(
        r#"
        INSERT INTO comment_reactions (comment_id, user_id, emoji)
        VALUES ($1, $2, '👍')
        "#,
    )
    .bind(participant_root)
    .bind(actor.id)
    .execute(&env.state.pg)
    .await
    .expect("insert reaction");

    let first_window = Utc::now() - TimeDelta::hours(3);
    backdate_comment_event(&env.state, edited, "mention_edit", first_window).await;
    backdate_comment_event(&env.state, participant_root, "reaction", first_window).await;
    let (_, first_mail) = recording_pass(&env.state, &scoped_config(document_id)).await;
    assert_eq!(first_mail.len(), 1);
    assert_eq!(first_mail[0].to, participant.email);
    assert!(first_mail[0].body_text.contains("mentioned you"));
    assert!(!first_mail[0].body_text.contains("reacted"));
    assert!(first_mail[0]
        .receipt_flows
        .iter()
        .any(|flow| flow == "comment_mention"));
    assert!(!first_mail[0]
        .receipt_flows
        .iter()
        .any(|flow| flow == "comment_reply"));

    set_file_mode(&env.state, participant.id, document_id, "mentions").await;
    let reply = insert_comment(
        &env.state,
        document_id,
        actor.id,
        Some(participant_root),
        "Thread reply without a direct mention",
    )
    .await;
    sqlx::query(
        r#"
        INSERT INTO comment_reactions (comment_id, user_id, emoji)
        VALUES ($1, $2, '🎉')
        "#,
    )
    .bind(participant_root)
    .bind(actor.id)
    .execute(&env.state.pg)
    .await
    .expect("insert second reaction");
    let second_window = Utc::now() - TimeDelta::hours(2);
    backdate_comment_event(&env.state, reply, "reply", second_window).await;
    // There are two reaction events now; the first is already expanded, so
    // this touches only the new, unexpanded 🎉 event.
    let result = sqlx::query(
        r#"
        UPDATE comment_email_events
        SET created_at = $3
        WHERE comment_id = $1
          AND event_kind = 'reaction'
          AND emoji = $2
          AND expanded_at IS NULL
        "#,
    )
    .bind(participant_root)
    .bind("🎉")
    .bind(second_window)
    .execute(&env.state.pg)
    .await
    .expect("backdate second reaction");
    assert_eq!(result.rows_affected(), 1);

    let (_, second_mail) = recording_pass(&env.state, &scoped_config(document_id)).await;
    assert_eq!(second_mail.len(), 1);
    assert_eq!(second_mail[0].to, participant.email);
    assert!(second_mail[0].body_text.contains("replied in a thread"));
    assert!(second_mail[0].body_text.contains("reacted 🎉"));
    assert!(second_mail[0]
        .receipt_flows
        .iter()
        .any(|flow| flow == "comment_reply"));

    let sent_batches = sqlx::query(
        r#"
        SELECT COUNT(*)::bigint AS count
        FROM comment_email_batches
        WHERE document_id = $1
          AND recipient_user_id = $2
          AND sent_at IS NOT NULL
        "#,
    )
    .bind(document_id)
    .bind(participant.id)
    .fetch_one(&env.state.pg)
    .await
    .expect("count sent batches")
    .get::<i64, _>("count");
    assert_eq!(sent_batches, 2);
}

#[tokio::test]
async fn automatic_two_comment_subscription_retries_without_losing_the_batch() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let active_user = seed_user(&env.state).await;
    let actor = seed_user(&env.state).await;
    rename_user(&env.state, active_user.id, "Active Commenter").await;
    rename_user(&env.state, actor.id, "Alice Actor").await;

    let workspace_id = seed_workspace_for(&env.state, owner.id).await;
    seed_workspace_member(&env.state, workspace_id, active_user.id, "viewer").await;
    seed_workspace_member(&env.state, workspace_id, actor.id, "editor").await;
    let document_id = seed_doc_in(&env.state, workspace_id, owner.id).await;
    set_master_email(&env.state, owner.id, false).await;

    let first = insert_comment(&env.state, document_id, active_user.id, None, "My first").await;
    let second = insert_comment(&env.state, document_id, active_user.id, None, "My second").await;
    let third = insert_comment(
        &env.state,
        document_id,
        actor.id,
        None,
        "Arrived after the automatic subscription",
    )
    .await;
    let base = Utc::now() - TimeDelta::hours(2);
    for (comment_id, at) in [
        (first, base),
        (second, base + TimeDelta::minutes(1)),
        (third, base + TimeDelta::minutes(2)),
    ] {
        sqlx::query("UPDATE comments SET created_at = $2 WHERE id = $1")
            .bind(comment_id)
            .bind(at)
            .execute(&env.state.pg)
            .await
            .expect("backdate comment");
        sqlx::query(
            "UPDATE comment_email_events SET created_at = $2 WHERE comment_id = $1 AND expanded_at IS NULL",
        )
        .bind(comment_id)
        .bind(at)
        .execute(&env.state.pg)
        .await
        .expect("backdate source event");
    }

    let config = scoped_config(document_id);
    let failed = process_once_with_sender(&env.state.pg, &config, |_mail| async move {
        Err(anyhow!("simulated provider outage"))
    })
    .await
    .expect("failed-provider pass remains operational");
    assert_eq!(failed.batches_retried, 1);

    let retry_row = sqlx::query(
        r#"
        SELECT attempt_count, sent_at, available_at, last_error
        FROM comment_email_batches
        WHERE document_id = $1 AND recipient_user_id = $2
        "#,
    )
    .bind(document_id)
    .bind(active_user.id)
    .fetch_one(&env.state.pg)
    .await
    .expect("retry batch");
    assert_eq!(retry_row.get::<i32, _>("attempt_count"), 1);
    assert!(retry_row
        .get::<Option<chrono::DateTime<Utc>>, _>("sent_at")
        .is_none());
    assert!(retry_row
        .get::<Option<String>, _>("last_error")
        .as_deref()
        .is_some_and(|value| value.contains("simulated provider outage")));
    assert!(retry_row.get::<chrono::DateTime<Utc>, _>("available_at") > Utc::now());

    sqlx::query(
        r#"
        UPDATE comment_email_batches
        SET available_at = now() - interval '1 second'
        WHERE document_id = $1 AND recipient_user_id = $2
        "#,
    )
    .bind(document_id)
    .bind(active_user.id)
    .execute(&env.state.pg)
    .await
    .expect("make retry due");

    let (recovered, sent) = recording_pass(&env.state, &config).await;
    assert_eq!(recovered.batches_sent, 1);
    assert_eq!(sent.len(), 1);
    assert_eq!(sent[0].to, active_user.email);
    assert!(sent[0]
        .body_text
        .contains("Arrived after the automatic subscription"));
    assert!(!sent[0].body_text.contains("My first"));
    assert!(!sent[0].body_text.contains("My second"));

    let final_row = sqlx::query(
        r#"
        SELECT attempt_count, sent_at, last_error
        FROM comment_email_batches
        WHERE document_id = $1 AND recipient_user_id = $2
        "#,
    )
    .bind(document_id)
    .bind(active_user.id)
    .fetch_one(&env.state.pg)
    .await
    .expect("final batch");
    assert_eq!(final_row.get::<i32, _>("attempt_count"), 2);
    assert!(final_row
        .get::<Option<chrono::DateTime<Utc>>, _>("sent_at")
        .is_some());
    assert_eq!(final_row.get::<Option<String>, _>("last_error"), None);
}

/// Operational proof for a separately-running `figma-api` binary. It is
/// ignored in the normal suite because it intentionally depends on that
/// external process; run with `--ignored` after rebuilding the local stack.
#[tokio::test]
#[ignore = "requires a separately-running figma-api dispatcher"]
async fn live_background_dispatcher_claims_trigger_captured_batch() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let actor = seed_user(&env.state).await;
    let subscriber = seed_user(&env.state).await;
    let workspace_id = seed_workspace_for(&env.state, owner.id).await;
    seed_workspace_member(&env.state, workspace_id, actor.id, "editor").await;
    seed_workspace_member(&env.state, workspace_id, subscriber.id, "viewer").await;
    let document_id = seed_doc_in(&env.state, workspace_id, owner.id).await;
    set_master_email(&env.state, owner.id, false).await;
    set_file_mode(&env.state, subscriber.id, document_id, "everything").await;

    let comment_id = insert_comment(
        &env.state,
        document_id,
        actor.id,
        None,
        "Live background dispatcher proof",
    )
    .await;
    backdate_comment_event(
        &env.state,
        comment_id,
        "new_comment",
        Utc::now() - TimeDelta::hours(1),
    )
    .await;

    let deadline = tokio::time::Instant::now() + std::time::Duration::from_secs(45);
    let sent_at = loop {
        let sent_at = sqlx::query_scalar::<_, Option<chrono::DateTime<Utc>>>(
            r#"
            SELECT b.sent_at
            FROM comment_email_batches b
            JOIN comment_email_batch_events item ON item.batch_id = b.id
            JOIN comment_email_events event ON event.id = item.event_id
            WHERE event.comment_id = $1
              AND b.recipient_user_id = $2
            "#,
        )
        .bind(comment_id)
        .bind(subscriber.id)
        .fetch_optional(&env.state.pg)
        .await
        .expect("poll live batch")
        .flatten();
        if sent_at.is_some() {
            break sent_at;
        }
        assert!(
            tokio::time::Instant::now() < deadline,
            "live API dispatcher did not send the due batch within 45 seconds"
        );
        tokio::time::sleep(std::time::Duration::from_millis(250)).await;
    };
    assert!(sent_at.is_some());

    sqlx::query("DELETE FROM documents WHERE id = $1")
        .bind(document_id)
        .execute(&env.state.pg)
        .await
        .expect("cleanup live proof document");
    sqlx::query("DELETE FROM workspaces WHERE id = $1")
        .bind(workspace_id)
        .execute(&env.state.pg)
        .await
        .expect("cleanup live proof workspace");
}
