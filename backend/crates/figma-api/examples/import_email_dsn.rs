//! Validate or import an operator-preserved RFC 3464 bounce artifact.
//!
//! Dry-run validation (no database access):
//! `cargo run -p figma-api --example import_email_dsn -- --dry-run <evidence.eml>`
//!
//! Durable import:
//! `cargo run -p figma-api --example import_email_dsn -- <receipt-uuid> <evidence.eml>`
//!
//! Run from the repository root. The evidence path must be a relative,
//! already-preserved `.eml` file beneath that root. Output is redacted by
//! design: recipient local-parts, message bodies, and diagnostics are omitted.

use std::{
    env,
    path::{Component, Path, PathBuf},
};

use anyhow::{anyhow, bail, Context};
use chrono::Utc;
use figma_email::dsn::{parse_rfc3464_dsn, DsnRecipientOutcome};
use figma_storage::{
    email_delivery::{mark_bounced, outcome_target, BounceSignal, EmailOutcomeTarget},
    pg, PgConfig,
};
use serde_json::json;
use sha2::{Digest, Sha256};
use uuid::Uuid;

fn usage() -> &'static str {
    "usage: import_email_dsn --dry-run <repo-relative-dsn.eml>\n       import_email_dsn <receipt-uuid> <repo-relative-dsn.eml>"
}

fn evidence_path(raw: &str) -> anyhow::Result<PathBuf> {
    if raw.is_empty()
        || raw.len() > 1024
        || raw.contains('@')
        || raw.chars().any(char::is_whitespace)
    {
        bail!("DSN evidence path is not safe for redacted storage");
    }
    let path = Path::new(raw);
    if path.is_absolute()
        || path.extension().and_then(|value| value.to_str()) != Some("eml")
        || path.components().any(|component| {
            matches!(
                component,
                Component::ParentDir | Component::RootDir | Component::Prefix(_)
            )
        })
    {
        bail!("DSN evidence must be a repo-relative .eml path without parent traversal");
    }
    let root = env::current_dir()
        .context("resolve repository root")?
        .canonicalize()?;
    let resolved = root
        .join(path)
        .canonicalize()
        .with_context(|| format!("DSN evidence artifact does not exist: {}", path.display()))?;
    if !resolved.starts_with(&root) || !resolved.is_file() {
        bail!("DSN evidence artifact must be a regular file beneath the repository root");
    }
    Ok(resolved)
}

fn read_evidence(raw_path: &str) -> anyhow::Result<(Vec<u8>, String)> {
    let resolved = evidence_path(raw_path)?;
    let bytes = std::fs::read(&resolved).context("read DSN evidence artifact")?;
    let sha256 = format!("{:x}", Sha256::digest(&bytes));
    Ok((bytes, sha256))
}

fn matching_failed_outcome<'a>(
    target: &EmailOutcomeTarget,
    outcomes: impl Iterator<Item = &'a DsnRecipientOutcome>,
) -> anyhow::Result<&'a DsnRecipientOutcome> {
    let expected_domain = target.recipient_domain.trim().to_ascii_lowercase();
    let matches = outcomes
        .filter(|outcome| {
            outcome.final_recipient_domain == expected_domain
                || outcome.original_recipient_domain.as_deref() == Some(expected_domain.as_str())
        })
        .collect::<Vec<_>>();
    match matches.as_slice() {
        [outcome] => Ok(*outcome),
        [] => bail!("DSN has no failed recipient matching the acceptance domain"),
        _ => bail!("DSN has multiple failed recipients matching the acceptance domain"),
    }
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let args = env::args().skip(1).collect::<Vec<_>>();
    let (dry_run, receipt_id, evidence_ref) = match args.as_slice() {
        [flag, evidence_ref] if flag == "--dry-run" => (true, None, evidence_ref.as_str()),
        [receipt_id, evidence_ref] => (
            false,
            Some(
                receipt_id
                    .parse::<Uuid>()
                    .context("receipt id must be a UUID")?,
            ),
            evidence_ref.as_str(),
        ),
        _ => return Err(anyhow!(usage())),
    };
    let (raw, evidence_sha256) = read_evidence(evidence_ref)?;
    let dsn = parse_rfc3464_dsn(&raw)?;
    let failed = dsn.failed_recipients().collect::<Vec<_>>();
    if failed.is_empty() {
        bail!("RFC 3464 report contains no failed recipient outcome");
    }

    if dry_run {
        println!(
            "{}",
            serde_json::to_string_pretty(&json!({
                "status": "valid-rfc3464-dsn-dry-run",
                "qualificationBoundary": "Parsing a fixture or provider sample does not qualify a bounce. Import requires a correlated acceptance receipt and an operator-preserved raw mailbox artifact.",
                "evidenceRef": evidence_ref,
                "evidenceSha256": evidence_sha256,
                "reportingMtaKind": dsn.reporting_mta_kind,
                "recipientOutcomes": dsn.recipients.iter().map(|outcome| json!({
                    "originalRecipientDomain": outcome.original_recipient_domain,
                    "finalRecipientDomain": outcome.final_recipient_domain,
                    "action": outcome.action.as_str(),
                    "status": outcome.status,
                    "eventAt": dsn.event_at(outcome),
                })).collect::<Vec<_>>(),
            }))?
        );
        return Ok(());
    }

    let receipt_id = receipt_id.expect("non-dry-run receipt id");
    let pool = pg::connect(&PgConfig::from_env()?).await?;
    let target = outcome_target(&pool, receipt_id)
        .await?
        .ok_or_else(|| anyhow!("email acceptance receipt was not found"))?;
    if !matches!(target.delivery_status.as_str(), "accepted" | "bounced") {
        bail!("email acceptance receipt already has a conflicting terminal outcome");
    }
    let outcome = matching_failed_outcome(&target, failed.into_iter())?;
    let now = Utc::now();
    let (bounced_at, timestamp_source) = if let Some(event_at) = dsn.event_at(outcome) {
        (event_at, "dsn")
    } else {
        (now, "ingested_at")
    };
    if bounced_at > now + chrono::TimeDelta::minutes(5) {
        bail!("DSN outcome timestamp is implausibly far in the future");
    }
    if bounced_at < target.accepted_at {
        bail!("DSN outcome predates the correlated provider acceptance");
    }
    if !mark_bounced(
        &pool,
        receipt_id,
        bounced_at,
        BounceSignal::Rfc3464Dsn,
        evidence_ref,
    )
    .await?
    {
        bail!("email receipt rejected the DSN outcome transition");
    }

    println!(
        "{}",
        serde_json::to_string_pretty(&json!({
            "status": "bounced",
            "receiptId": target.id,
            "flow": target.flow,
            "provider": target.provider,
            "providerMessageId": target.provider_message_id,
            "recipientDomain": target.recipient_domain,
            "acceptedAt": target.accepted_at,
            "bouncedAt": bounced_at,
            "timestampSource": timestamp_source,
            "bounceSignal": "rfc3464_dsn",
            "action": outcome.action.as_str(),
            "enhancedStatus": outcome.status,
            "evidenceRef": evidence_ref,
            "evidenceSha256": evidence_sha256,
        }))?
    );
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    fn target(domain: &str) -> EmailOutcomeTarget {
        EmailOutcomeTarget {
            id: Uuid::nil(),
            flow: "password_reset".to_string(),
            recipient_domain: domain.to_string(),
            provider: "smtp".to_string(),
            provider_message_id: Some("queue-id".to_string()),
            accepted_at: Utc.timestamp_opt(1_700_000_000, 0).unwrap(),
            delivery_status: "accepted".to_string(),
        }
    }

    fn outcome(original: Option<&str>, final_domain: &str) -> DsnRecipientOutcome {
        DsnRecipientOutcome {
            original_recipient_domain: original.map(str::to_string),
            final_recipient_domain: final_domain.to_string(),
            action: figma_email::dsn::DsnAction::Failed,
            status: "5.1.1".to_string(),
            last_attempt_at: None,
        }
    }

    #[test]
    fn correlates_one_failed_outcome_by_final_or_original_domain() {
        let direct = outcome(None, "example.org");
        assert_eq!(
            matching_failed_outcome(&target("example.org"), [&direct].into_iter())
                .expect("direct domain"),
            &direct
        );
        let transformed = outcome(Some("example.org"), "forwarder.example");
        assert_eq!(
            matching_failed_outcome(&target("example.org"), [&transformed].into_iter())
                .expect("original domain"),
            &transformed
        );
    }

    #[test]
    fn rejects_missing_or_ambiguous_domain_correlation() {
        let first = outcome(None, "other.example");
        assert!(matching_failed_outcome(&target("example.org"), [&first].into_iter()).is_err());
        let second = outcome(None, "example.org");
        let third = outcome(Some("example.org"), "forwarder.example");
        assert!(
            matching_failed_outcome(&target("example.org"), [&second, &third].into_iter()).is_err()
        );
    }
}
