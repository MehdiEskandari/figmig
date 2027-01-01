//! Send one controlled SMTP bounce probe and persist its redacted acceptance.
//!
//! The destination and authorized return path are supplied through
//! `EMAIL_BOUNCE_PROBE_RECIPIENT` and `SMTP_RETURN_PATH`. Output deliberately
//! omits both local-parts and all message content.

use anyhow::{bail, Context};
use figma_email::{send, Email};
use figma_storage::{
    email_delivery::{record_acceptance, EmailAcceptance},
    pg, PgConfig,
};
use serde_json::json;
use uuid::Uuid;

fn address_domain(address: &str) -> anyhow::Result<String> {
    let (_, domain) = address
        .trim()
        .rsplit_once('@')
        .context("address must contain one local-part and domain")?;
    let domain = domain.trim().to_ascii_lowercase();
    if domain.is_empty() {
        bail!("address domain must not be empty");
    }
    Ok(domain)
}

fn validate_probe_addresses(
    recipient: &str,
    return_path: &str,
) -> anyhow::Result<(String, String)> {
    let recipient_domain = address_domain(recipient)?;
    let return_path_domain = address_domain(return_path)?;
    if recipient_domain != "example.invalid" {
        bail!("controlled recipient must use the reserved example.invalid domain");
    }
    let recipient_local_part = recipient
        .trim()
        .split_once('@')
        .map_or("", |(local_part, _)| local_part);
    if !recipient_local_part.starts_with("figmig-bounce-probe-") {
        bail!("controlled recipient local-part must start with figmig-bounce-probe-");
    }
    if recipient.trim().eq_ignore_ascii_case(return_path.trim()) {
        bail!("controlled recipient and return path must differ");
    }
    Ok((recipient_domain, return_path_domain))
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    if std::env::var("EMAIL_PROVIDER").as_deref() != Ok("smtp") {
        bail!("bounce qualification requires EMAIL_PROVIDER=smtp");
    }
    let recipient = std::env::var("EMAIL_BOUNCE_PROBE_RECIPIENT")
        .context("EMAIL_BOUNCE_PROBE_RECIPIENT must be set")?;
    let return_path = std::env::var("SMTP_RETURN_PATH").context("SMTP_RETURN_PATH must be set")?;
    let (recipient_domain, return_path_domain) =
        validate_probe_addresses(&recipient, &return_path)?;

    // Establish storage availability before the one-shot SMTP transaction.
    let pool = pg::connect(&PgConfig::from_env()?).await?;
    let receipt = send(Email {
        to: recipient.trim(),
        subject: "Figmig controlled delivery-failure qualification probe",
        body_text: "This one-time operational message intentionally targets a nonexistent controlled test address so the configured provider can return an RFC 3464 delivery-status notification.",
        body_html: None,
    })
    .await?;
    if receipt.provider_message_id.is_none() {
        bail!("SMTP accepted the probe but did not return a correlatable queue id");
    }
    if receipt.recipient_domain != recipient_domain {
        bail!("provider receipt recipient domain did not match the controlled destination");
    }

    let source_id = Uuid::now_v7();
    let receipt_id = record_acceptance(
        &pool,
        &EmailAcceptance {
            flow: "bounce_probe",
            source_kind: "operator_controlled_bounce_probe",
            source_id: Some(source_id),
            recipient_user_id: None,
            recipient_domain: &receipt.recipient_domain,
            provider: &receipt.provider,
            provider_message_id: receipt.provider_message_id.as_deref(),
            provider_response_code: receipt.response_code,
            accepted_at: receipt.accepted_at,
        },
    )
    .await
    .context("persist redacted bounce-probe acceptance")?;

    println!(
        "{}",
        serde_json::to_string_pretty(&json!({
            "status": "accepted",
            "receiptId": receipt_id,
            "flow": "bounce_probe",
            "provider": receipt.provider,
            "providerMessageId": receipt.provider_message_id,
            "providerResponseCode": receipt.response_code,
            "recipientDomain": receipt.recipient_domain,
            "returnPathDomain": return_path_domain,
            "acceptedAt": receipt.accepted_at,
            "nextAction": "Preserve the genuine RFC 3464 DSN from the authorized return-path mailbox and import it with import_email_dsn.",
        }))?
    );
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::validate_probe_addresses;

    #[test]
    fn accepts_only_the_reserved_controlled_destination() {
        let (recipient_domain, return_path_domain) = validate_probe_addresses(
            "figmig-bounce-probe-20260719@example.invalid",
            "bounces@example.com",
        )
        .expect("reserved probe should pass");
        assert_eq!(recipient_domain, "example.invalid");
        assert_eq!(return_path_domain, "example.com");
    }

    #[test]
    fn rejects_real_domains_and_unscoped_local_parts() {
        assert!(validate_probe_addresses(
            "figmig-bounce-probe-20260719@example.org",
            "bounces@example.com"
        )
        .is_err());
        assert!(
            validate_probe_addresses("someone@example.invalid", "bounces@example.com").is_err()
        );
    }
}
