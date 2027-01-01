//! Privacy-safe persistence for transactional-email provider receipts.

use chrono::{DateTime, Utc};
use sqlx::Row;
use uuid::Uuid;

use crate::PgPool;

/// Provider acceptance data. The recipient local-part and message content are
/// intentionally absent so qualification evidence stays redacted by design.
#[derive(Clone, Debug)]
pub struct EmailAcceptance<'a> {
    pub flow: &'a str,
    pub source_kind: &'a str,
    pub source_id: Option<Uuid>,
    pub recipient_user_id: Option<Uuid>,
    pub recipient_domain: &'a str,
    pub provider: &'a str,
    pub provider_message_id: Option<&'a str>,
    pub provider_response_code: Option<u16>,
    pub accepted_at: DateTime<Utc>,
}

/// Redacted acceptance metadata used to correlate an authenticated provider
/// event or operator-preserved RFC 3464 DSN with its durable receipt.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct EmailOutcomeTarget {
    pub id: Uuid,
    pub flow: String,
    pub recipient_domain: String,
    pub provider: String,
    pub provider_message_id: Option<String>,
    pub accepted_at: DateTime<Utc>,
    pub delivery_status: String,
}

/// Evidence source for a successful downstream-delivery observation.
///
/// SMTP acceptance is intentionally absent: it is recorded by
/// [`EmailAcceptance`] and does not prove delivery to a mailbox.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum DeliverySignal {
    ProviderWebhook,
    ProviderEventApi,
    Rfc3464Dsn,
    GmailMailboxObservation,
    MailboxObservation,
}

impl DeliverySignal {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::ProviderWebhook => "provider_webhook",
            Self::ProviderEventApi => "provider_event_api",
            Self::Rfc3464Dsn => "rfc3464_dsn",
            Self::GmailMailboxObservation => "gmail_mailbox_observation",
            Self::MailboxObservation => "mailbox_observation",
        }
    }
}

/// Evidence source for a downstream bounce. Mailbox absence is deliberately
/// not representable; a bounce requires a provider event or RFC 3464 DSN.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum BounceSignal {
    ProviderWebhook,
    ProviderEventApi,
    Rfc3464Dsn,
}

impl BounceSignal {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::ProviderWebhook => "provider_webhook",
            Self::ProviderEventApi => "provider_event_api",
            Self::Rfc3464Dsn => "rfc3464_dsn",
        }
    }
}

/// Record one provider acceptance and return its durable receipt id.
pub async fn record_acceptance(
    pool: &PgPool,
    acceptance: &EmailAcceptance<'_>,
) -> Result<Uuid, sqlx::Error> {
    let row = sqlx::query(
        r#"
        INSERT INTO email_delivery_receipts
            (flow, source_kind, source_id, recipient_user_id,
             recipient_domain, provider, provider_message_id,
             provider_response_code, accepted_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        RETURNING id
        "#,
    )
    .bind(acceptance.flow)
    .bind(acceptance.source_kind)
    .bind(acceptance.source_id)
    .bind(acceptance.recipient_user_id)
    .bind(acceptance.recipient_domain)
    .bind(acceptance.provider)
    .bind(acceptance.provider_message_id)
    .bind(acceptance.provider_response_code.map(i32::from))
    .bind(acceptance.accepted_at)
    .fetch_one(pool)
    .await?;
    row.try_get("id")
}

/// Load the privacy-safe fields required to correlate a downstream outcome.
pub async fn outcome_target(
    pool: &PgPool,
    receipt_id: Uuid,
) -> Result<Option<EmailOutcomeTarget>, sqlx::Error> {
    let row = sqlx::query(
        r#"
        SELECT id, flow, recipient_domain, provider, provider_message_id,
               accepted_at, delivery_status
        FROM email_delivery_receipts
        WHERE id = $1
        "#,
    )
    .bind(receipt_id)
    .fetch_optional(pool)
    .await?;
    row.map(|row| {
        Ok(EmailOutcomeTarget {
            id: row.try_get("id")?,
            flow: row.try_get("flow")?,
            recipient_domain: row.try_get("recipient_domain")?,
            provider: row.try_get("provider")?,
            provider_message_id: row.try_get("provider_message_id")?,
            accepted_at: row.try_get("accepted_at")?,
            delivery_status: row.try_get("delivery_status")?,
        })
    })
    .transpose()
}

/// Attach an independently observed delivery artifact to an acceptance.
pub async fn mark_delivered(
    pool: &PgPool,
    receipt_id: Uuid,
    delivered_at: DateTime<Utc>,
    signal: DeliverySignal,
    evidence_ref: &str,
) -> Result<bool, sqlx::Error> {
    let result = sqlx::query(
        r#"
        UPDATE email_delivery_receipts
        SET delivery_status = 'delivered',
            delivered_at = $2,
            bounced_at = NULL,
            delivery_signal = $3,
            bounce_signal = NULL,
            evidence_ref = $4
        WHERE id = $1
          AND accepted_at <= $2
          AND (
              delivery_status = 'accepted'
              OR (
                  delivery_status = 'delivered'
                  AND delivered_at = $2
                  AND delivery_signal = $3
                  AND evidence_ref = $4
              )
          )
        "#,
    )
    .bind(receipt_id)
    .bind(delivered_at)
    .bind(signal.as_str())
    .bind(evidence_ref)
    .execute(pool)
    .await?;
    Ok(result.rows_affected() == 1)
}

/// Attach a provider- or DSN-sourced bounce artifact to an acceptance.
/// Delivered messages are terminal and cannot be rewritten as bounced.
pub async fn mark_bounced(
    pool: &PgPool,
    receipt_id: Uuid,
    bounced_at: DateTime<Utc>,
    signal: BounceSignal,
    evidence_ref: &str,
) -> Result<bool, sqlx::Error> {
    let result = sqlx::query(
        r#"
        UPDATE email_delivery_receipts
        SET delivery_status = 'bounced',
            delivered_at = NULL,
            bounced_at = $2,
            delivery_signal = NULL,
            bounce_signal = $3,
            evidence_ref = $4
        WHERE id = $1
          AND accepted_at <= $2
          AND (
              delivery_status = 'accepted'
              OR (
                  delivery_status = 'bounced'
                  AND bounced_at = $2
                  AND bounce_signal = $3
                  AND evidence_ref = $4
              )
          )
        "#,
    )
    .bind(receipt_id)
    .bind(bounced_at)
    .bind(signal.as_str())
    .bind(evidence_ref)
    .execute(pool)
    .await?;
    Ok(result.rows_affected() == 1)
}
