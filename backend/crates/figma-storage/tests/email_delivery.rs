use std::time::Duration;

use chrono::{TimeDelta, Utc};
use figma_storage::{
    email_delivery::{
        mark_bounced, mark_delivered, outcome_target, record_acceptance, BounceSignal,
        DeliverySignal, EmailAcceptance,
    },
    pg, PgConfig,
};
use sqlx::Row;
use uuid::Uuid;

#[tokio::test]
async fn acceptance_and_mailbox_observation_form_a_redacted_delivery_record() {
    let Some(url) = std::env::var("DATABASE_URL").ok() else {
        eprintln!("email-delivery integration: DATABASE_URL unavailable, skipping");
        return;
    };
    let pool = pg::connect(&PgConfig {
        url,
        max_connections: 2,
        min_connections: 1,
        connect_timeout: Duration::from_secs(5),
    })
    .await
    .expect("connect delivery receipt test database");

    let source_id = Uuid::now_v7();
    let provider_message_id = format!("test-{source_id}");
    let accepted_at = Utc::now() - TimeDelta::seconds(2);
    let receipt_id = record_acceptance(
        &pool,
        &EmailAcceptance {
            flow: "comment_mention",
            source_kind: "storage_integration_test",
            source_id: Some(source_id),
            recipient_user_id: None,
            recipient_domain: "example.test",
            provider: "smtp",
            provider_message_id: Some(&provider_message_id),
            provider_response_code: Some(250),
            accepted_at,
        },
    )
    .await
    .expect("record provider acceptance");

    let delivered_at = Utc::now();
    assert!(mark_delivered(
        &pool,
        receipt_id,
        delivered_at,
        DeliverySignal::GmailMailboxObservation,
        "trash/test/mailbox-row.png",
    )
    .await
    .expect("mark mailbox delivery observation"));

    let row = sqlx::query(
        r#"
        SELECT flow, recipient_domain, provider, provider_message_id,
               provider_response_code, delivery_status, accepted_at,
               delivered_at, delivery_signal, bounce_signal, evidence_ref
        FROM email_delivery_receipts
        WHERE id = $1
        "#,
    )
    .bind(receipt_id)
    .fetch_one(&pool)
    .await
    .expect("read delivery receipt");
    assert_eq!(row.get::<String, _>("flow"), "comment_mention");
    assert_eq!(row.get::<String, _>("recipient_domain"), "example.test");
    assert_eq!(row.get::<String, _>("provider"), "smtp");
    assert_eq!(
        row.get::<Option<String>, _>("provider_message_id")
            .as_deref(),
        Some(provider_message_id.as_str())
    );
    assert_eq!(
        row.get::<Option<i32>, _>("provider_response_code"),
        Some(250)
    );
    assert_eq!(row.get::<String, _>("delivery_status"), "delivered");
    assert!(row.get::<chrono::DateTime<Utc>, _>("accepted_at") <= delivered_at);
    assert_eq!(
        row.get::<Option<chrono::DateTime<Utc>>, _>("delivered_at"),
        Some(delivered_at)
    );
    assert_eq!(
        row.get::<Option<String>, _>("delivery_signal").as_deref(),
        Some("gmail_mailbox_observation")
    );
    assert_eq!(row.get::<Option<String>, _>("bounce_signal"), None);
    assert_eq!(
        row.get::<Option<String>, _>("evidence_ref").as_deref(),
        Some("trash/test/mailbox-row.png")
    );

    assert!(mark_delivered(
        &pool,
        receipt_id,
        delivered_at,
        DeliverySignal::GmailMailboxObservation,
        "trash/test/mailbox-row.png",
    )
    .await
    .expect("repeat the identical delivery observation idempotently"));
    assert!(!mark_bounced(
        &pool,
        receipt_id,
        Utc::now(),
        BounceSignal::Rfc3464Dsn,
        "trash/test/bounce.eml",
    )
    .await
    .expect("delivered receipt must reject a later bounce rewrite"));

    sqlx::query("DELETE FROM email_delivery_receipts WHERE id = $1")
        .bind(receipt_id)
        .execute(&pool)
        .await
        .expect("clean delivery receipt test row");
}

#[tokio::test]
async fn provider_or_dsn_bounce_is_terminal_and_redacted() {
    let Some(url) = std::env::var("DATABASE_URL").ok() else {
        eprintln!("email-delivery integration: DATABASE_URL unavailable, skipping");
        return;
    };
    let pool = pg::connect(&PgConfig {
        url,
        max_connections: 2,
        min_connections: 1,
        connect_timeout: Duration::from_secs(5),
    })
    .await
    .expect("connect bounce receipt test database");

    let source_id = Uuid::now_v7();
    let accepted_at = Utc::now() - TimeDelta::seconds(2);
    let receipt_id = record_acceptance(
        &pool,
        &EmailAcceptance {
            flow: "document_invite",
            source_kind: "storage_bounce_integration_test",
            source_id: Some(source_id),
            recipient_user_id: None,
            recipient_domain: "example.test",
            provider: "smtp",
            provider_message_id: Some("provider-queue-redacted-test"),
            provider_response_code: Some(250),
            accepted_at,
        },
    )
    .await
    .expect("record provider acceptance before bounce");

    let target = outcome_target(&pool, receipt_id)
        .await
        .expect("load bounce outcome target")
        .expect("bounce outcome target exists");
    assert_eq!(target.id, receipt_id);
    assert_eq!(target.flow, "document_invite");
    assert_eq!(target.recipient_domain, "example.test");
    assert_eq!(target.provider, "smtp");
    assert_eq!(
        target.provider_message_id.as_deref(),
        Some("provider-queue-redacted-test")
    );
    assert_eq!(target.accepted_at, accepted_at);
    assert_eq!(target.delivery_status, "accepted");

    let bounced_at = Utc::now();
    assert!(mark_bounced(
        &pool,
        receipt_id,
        bounced_at,
        BounceSignal::Rfc3464Dsn,
        "trash/test/provider-bounce.eml",
    )
    .await
    .expect("mark RFC 3464 bounce"));
    assert!(mark_bounced(
        &pool,
        receipt_id,
        bounced_at,
        BounceSignal::Rfc3464Dsn,
        "trash/test/provider-bounce.eml",
    )
    .await
    .expect("repeat the identical bounce idempotently"));
    assert!(!mark_delivered(
        &pool,
        receipt_id,
        Utc::now(),
        DeliverySignal::MailboxObservation,
        "trash/test/late-mailbox-row.png",
    )
    .await
    .expect("bounced receipt must reject a later delivery rewrite"));

    let row = sqlx::query(
        r#"
        SELECT delivery_status, delivered_at, bounced_at,
               delivery_signal, bounce_signal, evidence_ref
        FROM email_delivery_receipts
        WHERE id = $1
        "#,
    )
    .bind(receipt_id)
    .fetch_one(&pool)
    .await
    .expect("read bounced receipt");
    assert_eq!(row.get::<String, _>("delivery_status"), "bounced");
    assert_eq!(
        row.get::<Option<chrono::DateTime<Utc>>, _>("delivered_at"),
        None
    );
    assert_eq!(
        row.get::<Option<chrono::DateTime<Utc>>, _>("bounced_at"),
        Some(bounced_at)
    );
    assert_eq!(row.get::<Option<String>, _>("delivery_signal"), None);
    assert_eq!(
        row.get::<Option<String>, _>("bounce_signal").as_deref(),
        Some("rfc3464_dsn")
    );
    assert_eq!(
        row.get::<Option<String>, _>("evidence_ref").as_deref(),
        Some("trash/test/provider-bounce.eml")
    );

    sqlx::query("DELETE FROM email_delivery_receipts WHERE id = $1")
        .bind(receipt_id)
        .execute(&pool)
        .await
        .expect("clean bounce receipt test row");
}
