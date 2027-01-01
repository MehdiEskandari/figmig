//! Send one controlled message to the authorized Return-Path mailbox itself.
//!
//! This isolates whether an SMTP relay preserves or rewrites the envelope
//! sender. The two addresses must be identical, and output is domain-only.

use anyhow::{bail, Context};
use figma_email::{send, Email};
use serde_json::json;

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

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    if std::env::var("EMAIL_PROVIDER").as_deref() != Ok("smtp") {
        bail!("return-path qualification requires EMAIL_PROVIDER=smtp");
    }
    let recipient = std::env::var("EMAIL_RETURN_PATH_CHECK_RECIPIENT")
        .context("EMAIL_RETURN_PATH_CHECK_RECIPIENT must be set")?;
    let return_path = std::env::var("SMTP_RETURN_PATH").context("SMTP_RETURN_PATH must be set")?;
    if !recipient.trim().eq_ignore_ascii_case(return_path.trim()) {
        bail!("the controlled recipient must equal the authorized SMTP_RETURN_PATH");
    }
    let recipient_domain = address_domain(&recipient)?;

    let receipt = send(Email {
        to: recipient.trim(),
        subject: "Figmig SMTP Return-Path preservation check",
        body_text: "This one-time operational message verifies whether the configured relay preserves the explicitly authorized SMTP envelope sender. No action is required.",
        body_html: None,
    })
    .await?;
    if receipt.provider_message_id.is_none() {
        bail!("SMTP accepted the check but did not return a correlatable queue id");
    }

    println!(
        "{}",
        serde_json::to_string_pretty(&json!({
            "status": "accepted",
            "provider": receipt.provider,
            "providerMessageId": receipt.provider_message_id,
            "providerResponseCode": receipt.response_code,
            "recipientDomain": recipient_domain,
            "returnPathDomain": address_domain(&return_path)?,
            "acceptedAt": receipt.accepted_at,
            "nextAction": "Inspect the delivered message's raw Return-Path header in the authorized mailbox.",
        }))?
    );
    Ok(())
}
