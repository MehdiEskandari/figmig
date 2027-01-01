//! Fail-closed RFC 3464 delivery-status notification parsing.
//!
//! Parsed outcomes retain recipient domains but deliberately discard mailbox
//! local-parts, human-readable explanations, returned message bodies, and raw
//! diagnostic text. The caller must preserve the original `.eml` separately
//! when it needs an auditable evidence artifact.

use anyhow::{anyhow, bail, Context};
use chrono::{DateTime, Utc};
use mailparse::{dateparse, parse_headers, parse_mail, MailHeader};

const MAX_DSN_BYTES: usize = 2 * 1024 * 1024;

/// RFC 3464 per-recipient action values.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum DsnAction {
    Failed,
    Delayed,
    Delivered,
    Relayed,
    Expanded,
}

impl DsnAction {
    fn parse(value: &str) -> anyhow::Result<Self> {
        match value.trim().to_ascii_lowercase().as_str() {
            "failed" => Ok(Self::Failed),
            "delayed" => Ok(Self::Delayed),
            "delivered" => Ok(Self::Delivered),
            "relayed" => Ok(Self::Relayed),
            "expanded" => Ok(Self::Expanded),
            _ => bail!("DSN recipient has an invalid Action field"),
        }
    }

    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Failed => "failed",
            Self::Delayed => "delayed",
            Self::Delivered => "delivered",
            Self::Relayed => "relayed",
            Self::Expanded => "expanded",
        }
    }
}

/// Privacy-safe per-recipient DSN outcome.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DsnRecipientOutcome {
    pub original_recipient_domain: Option<String>,
    pub final_recipient_domain: String,
    pub action: DsnAction,
    pub status: String,
    pub last_attempt_at: Option<DateTime<Utc>>,
}

/// Privacy-safe fields from one RFC 3464 report.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Rfc3464Dsn {
    pub reporting_mta_kind: String,
    pub message_date: Option<DateTime<Utc>>,
    pub arrival_date: Option<DateTime<Utc>>,
    pub recipients: Vec<DsnRecipientOutcome>,
}

impl Rfc3464Dsn {
    /// Choose the strongest timestamp carried by the report for an outcome.
    pub fn event_at(&self, outcome: &DsnRecipientOutcome) -> Option<DateTime<Utc>> {
        outcome
            .last_attempt_at
            .or(self.arrival_date)
            .or(self.message_date)
    }

    pub fn failed_recipients(&self) -> impl Iterator<Item = &DsnRecipientOutcome> {
        self.recipients
            .iter()
            .filter(|outcome| outcome.action == DsnAction::Failed)
    }
}

/// Parse a complete raw RFC 3464 DSN message.
pub fn parse_rfc3464_dsn(raw: &[u8]) -> anyhow::Result<Rfc3464Dsn> {
    if raw.is_empty() {
        bail!("DSN message is empty");
    }
    if raw.len() > MAX_DSN_BYTES {
        bail!("DSN message exceeds the 2 MiB safety limit");
    }

    let parsed = parse_mail(raw).context("parse DSN MIME message")?;
    if parsed.ctype.mimetype != "multipart/report" {
        bail!("DSN must use multipart/report");
    }
    if parsed
        .ctype
        .params
        .get("report-type")
        .is_none_or(|value| !value.eq_ignore_ascii_case("delivery-status"))
    {
        bail!("multipart/report must declare report-type=delivery-status");
    }

    let delivery_parts = parsed
        .parts()
        .filter(|part| part.ctype.mimetype == "message/delivery-status")
        .collect::<Vec<_>>();
    if delivery_parts.len() != 1 {
        bail!("DSN must contain exactly one message/delivery-status part");
    }
    let delivery_part = delivery_parts[0];
    let transfer_encoding = unique_header(&delivery_part.headers, "Content-Transfer-Encoding")?;
    if transfer_encoding
        .as_deref()
        .is_some_and(|value| !value.eq_ignore_ascii_case("7bit"))
    {
        bail!("message/delivery-status must use 7bit transfer encoding");
    }

    let body = delivery_part
        .get_body_raw()
        .context("decode message/delivery-status body")?;
    let blocks = split_field_blocks(&body);
    if blocks.len() < 2 {
        bail!("DSN must contain per-message and per-recipient field groups");
    }

    let message_headers = parse_field_block(blocks[0])?;
    let reporting_mta = required_unique_header(&message_headers, "Reporting-MTA")?;
    let (reporting_mta_kind, _) = parse_typed_value(&reporting_mta, "Reporting-MTA")?;
    let arrival_date = optional_date_header(&message_headers, "Arrival-Date")?;
    let message_date = optional_date_header(&parsed.headers, "Date")?;

    let mut recipients = Vec::with_capacity(blocks.len() - 1);
    for block in blocks.iter().skip(1) {
        let headers = parse_field_block(block)?;
        let final_recipient = required_unique_header(&headers, "Final-Recipient")?;
        let final_recipient_domain = parse_recipient_domain(&final_recipient, "Final-Recipient")?;
        let original_recipient_domain = unique_header(&headers, "Original-Recipient")?
            .map(|value| parse_recipient_domain(&value, "Original-Recipient"))
            .transpose()?;
        let action = DsnAction::parse(&required_unique_header(&headers, "Action")?)?;
        let status = parse_status(&required_unique_header(&headers, "Status")?)?;
        validate_action_status(action, &status)?;
        let last_attempt_at = optional_date_header(&headers, "Last-Attempt-Date")?;
        recipients.push(DsnRecipientOutcome {
            original_recipient_domain,
            final_recipient_domain,
            action,
            status,
            last_attempt_at,
        });
    }
    if recipients.is_empty() {
        bail!("DSN contains no recipient outcomes");
    }

    Ok(Rfc3464Dsn {
        reporting_mta_kind,
        message_date,
        arrival_date,
        recipients,
    })
}

fn split_field_blocks(body: &[u8]) -> Vec<&[u8]> {
    let mut blocks = Vec::new();
    let mut start = 0;
    let mut index = 0;
    while index < body.len() {
        let separator = if body[index..].starts_with(b"\r\n\r\n") {
            Some(4)
        } else if body[index..].starts_with(b"\n\n") {
            Some(2)
        } else {
            None
        };
        if let Some(width) = separator {
            if body[start..index]
                .iter()
                .any(|byte| !byte.is_ascii_whitespace())
            {
                blocks.push(&body[start..index]);
            }
            index += width;
            start = index;
            continue;
        }
        index += 1;
    }
    if body[start..].iter().any(|byte| !byte.is_ascii_whitespace()) {
        blocks.push(&body[start..]);
    }
    blocks
}

fn parse_field_block(block: &[u8]) -> anyhow::Result<Vec<MailHeader<'_>>> {
    let (headers, consumed) = parse_headers(block).context("parse DSN field group")?;
    if consumed < block.len()
        && block[consumed..]
            .iter()
            .any(|byte| !byte.is_ascii_whitespace())
    {
        bail!("DSN field group contains unparsed data");
    }
    Ok(headers)
}

fn unique_header(headers: &[MailHeader<'_>], name: &str) -> anyhow::Result<Option<String>> {
    let mut matches = headers
        .iter()
        .filter(|header| header.get_key_ref().eq_ignore_ascii_case(name));
    let value = matches.next().map(MailHeader::get_value);
    if matches.next().is_some() {
        bail!("DSN contains a duplicate {name} field");
    }
    Ok(value)
}

fn required_unique_header(headers: &[MailHeader<'_>], name: &str) -> anyhow::Result<String> {
    unique_header(headers, name)?.ok_or_else(|| anyhow!("DSN is missing required {name} field"))
}

fn parse_typed_value<'a>(value: &'a str, field: &str) -> anyhow::Result<(String, &'a str)> {
    let (kind, content) = value
        .split_once(';')
        .ok_or_else(|| anyhow!("DSN {field} field is missing its type separator"))?;
    let kind = kind.trim().to_ascii_lowercase();
    let content = content.trim();
    if kind.is_empty() || content.is_empty() || !kind.chars().all(is_atom_character) {
        bail!("DSN {field} field has an invalid typed value");
    }
    Ok((kind, content))
}

fn is_atom_character(character: char) -> bool {
    character.is_ascii_alphanumeric()
        || matches!(
            character,
            '!' | '#'
                | '$'
                | '%'
                | '&'
                | '\''
                | '*'
                | '+'
                | '-'
                | '/'
                | '='
                | '?'
                | '^'
                | '_'
                | '`'
                | '{'
                | '|'
                | '}'
                | '~'
        )
}

fn parse_recipient_domain(value: &str, field: &str) -> anyhow::Result<String> {
    let (address_kind, address) = parse_typed_value(value, field)?;
    if address_kind != "rfc822" {
        bail!("DSN {field} must use the rfc822 address type");
    }
    let address = address.trim_matches(|character| matches!(character, '<' | '>'));
    let (_, domain) = address
        .rsplit_once('@')
        .ok_or_else(|| anyhow!("DSN {field} does not contain an email domain"))?;
    let domain = domain.trim().trim_end_matches('.').to_ascii_lowercase();
    if domain.is_empty()
        || domain.len() > 253
        || domain.starts_with('.')
        || domain.contains("..")
        || !domain
            .chars()
            .all(|character| character.is_ascii_alphanumeric() || matches!(character, '-' | '.'))
    {
        bail!("DSN {field} contains an invalid email domain");
    }
    Ok(domain)
}

fn parse_status(value: &str) -> anyhow::Result<String> {
    let code = value
        .split_ascii_whitespace()
        .next()
        .ok_or_else(|| anyhow!("DSN Status field is empty"))?;
    let parts = code.split('.').collect::<Vec<_>>();
    if parts.len() != 3
        || parts[0].len() != 1
        || parts.iter().any(|part| {
            part.is_empty()
                || part.len() > 3
                || !part.bytes().all(|byte| byte.is_ascii_digit())
                || (part.len() > 1 && part.starts_with('0'))
        })
    {
        bail!("DSN Status field is not a valid enhanced status code");
    }
    Ok(code.to_string())
}

fn validate_action_status(action: DsnAction, status: &str) -> anyhow::Result<()> {
    let expected_class = match action {
        DsnAction::Failed => b'5',
        DsnAction::Delayed => b'4',
        DsnAction::Delivered | DsnAction::Relayed | DsnAction::Expanded => b'2',
    };
    if status.as_bytes().first() != Some(&expected_class) {
        bail!("DSN Action and Status fields have inconsistent outcome classes");
    }
    Ok(())
}

fn optional_date_header(
    headers: &[MailHeader<'_>],
    name: &str,
) -> anyhow::Result<Option<DateTime<Utc>>> {
    unique_header(headers, name)?
        .map(|value| {
            let timestamp = dateparse(&value).with_context(|| format!("parse DSN {name}"))?;
            DateTime::<Utc>::from_timestamp(timestamp, 0)
                .ok_or_else(|| anyhow!("DSN {name} is outside the supported timestamp range"))
        })
        .transpose()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn report(recipient_groups: &str) -> Vec<u8> {
        format!(
            concat!(
                "From: Mail Delivery Subsystem <mailer-daemon@example.net>\r\n",
                "Date: Sun, 19 Jul 2026 00:10:00 +0000\r\n",
                "Content-Type: multipart/report; report-type=delivery-status; boundary=dsn-boundary\r\n",
                "\r\n",
                "--dsn-boundary\r\n",
                "Content-Type: text/plain; charset=utf-8\r\n",
                "\r\n",
                "Delivery failed.\r\n",
                "--dsn-boundary\r\n",
                "Content-Type: message/delivery-status\r\n",
                "Content-Transfer-Encoding: 7bit\r\n",
                "\r\n",
                "Reporting-MTA: dns; smtp.example.net\r\n",
                "Arrival-Date: Sun, 19 Jul 2026 00:09:55 +0000\r\n",
                "\r\n",
                "{}",
                "--dsn-boundary\r\n",
                "Content-Type: message/rfc822\r\n",
                "\r\n",
                "Message-ID: <private-message@example.org>\r\n",
                "\r\n",
                "private body\r\n",
                "--dsn-boundary--\r\n"
            ),
            recipient_groups
        )
        .into_bytes()
    }

    fn failed_recipient() -> &'static str {
        concat!(
            "Original-Recipient: rfc822; private-local@example.org\r\n",
            "Final-Recipient: rfc822; transformed-local@example.org\r\n",
            "Action: failed\r\n",
            "Status: 5.1.1\r\n",
            "Diagnostic-Code: smtp; 550 private-local@example.org unknown\r\n",
            "Last-Attempt-Date: Sun, 19 Jul 2026 00:09:58 +0000\r\n",
            "\r\n"
        )
    }

    #[test]
    fn parses_failed_rfc3464_outcome_without_local_parts() {
        let parsed = parse_rfc3464_dsn(&report(failed_recipient())).expect("parse DSN");
        assert_eq!(parsed.reporting_mta_kind, "dns");
        assert_eq!(parsed.recipients.len(), 1);
        let outcome = &parsed.recipients[0];
        assert_eq!(
            outcome.original_recipient_domain.as_deref(),
            Some("example.org")
        );
        assert_eq!(outcome.final_recipient_domain, "example.org");
        assert_eq!(outcome.action, DsnAction::Failed);
        assert_eq!(outcome.status, "5.1.1");
        assert_eq!(parsed.failed_recipients().count(), 1);
        assert_eq!(parsed.event_at(outcome), outcome.last_attempt_at);
        let debug = format!("{parsed:?}");
        assert!(!debug.contains("private-local"));
        assert!(!debug.contains("transformed-local"));
        assert!(!debug.contains("private body"));
    }

    #[test]
    fn parses_multiple_recipient_groups_and_action_case() {
        let groups = format!(
            "{}{}",
            failed_recipient(),
            concat!(
                "Final-Recipient: rfc822; delayed@EXAMPLE.NET\r\n",
                "Action: DeLaYeD\r\n",
                "Status: 4.2.0 (mailbox busy)\r\n",
                "\r\n"
            )
        );
        let parsed = parse_rfc3464_dsn(&report(&groups)).expect("parse multi-recipient DSN");
        assert_eq!(parsed.recipients.len(), 2);
        assert_eq!(parsed.recipients[1].final_recipient_domain, "example.net");
        assert_eq!(parsed.recipients[1].action, DsnAction::Delayed);
        assert_eq!(parsed.recipients[1].status, "4.2.0");
        assert_eq!(parsed.failed_recipients().count(), 1);
    }

    #[test]
    fn rejects_non_delivery_report_mime() {
        let raw = b"Content-Type: multipart/report; report-type=disposition-notification; boundary=x\r\n\r\n--x--\r\n";
        let error = parse_rfc3464_dsn(raw).expect_err("reject MDN");
        assert!(error.to_string().contains("report-type=delivery-status"));
    }

    #[test]
    fn rejects_missing_required_recipient_fields() {
        let error = parse_rfc3464_dsn(&report(
            "Final-Recipient: rfc822; user@example.org\r\nStatus: 5.1.1\r\n\r\n",
        ))
        .expect_err("reject missing Action");
        assert!(error.to_string().contains("Action"));
    }

    #[test]
    fn rejects_duplicate_security_sensitive_fields() {
        let error = parse_rfc3464_dsn(&report(concat!(
            "Final-Recipient: rfc822; one@example.org\r\n",
            "Final-Recipient: rfc822; two@example.net\r\n",
            "Action: failed\r\n",
            "Status: 5.1.1\r\n",
            "\r\n"
        )))
        .expect_err("reject duplicate recipient");
        assert!(error.to_string().contains("duplicate Final-Recipient"));
    }

    #[test]
    fn rejects_non_rfc822_recipient_addresses() {
        let error = parse_rfc3464_dsn(&report(concat!(
            "Final-Recipient: x400; private-address\r\n",
            "Action: failed\r\n",
            "Status: 5.1.1\r\n",
            "\r\n"
        )))
        .expect_err("reject non-rfc822 address");
        assert!(error.to_string().contains("rfc822"));
    }

    #[test]
    fn rejects_action_and_status_class_mismatches() {
        let error = parse_rfc3464_dsn(&report(concat!(
            "Final-Recipient: rfc822; user@example.org\r\n",
            "Action: failed\r\n",
            "Status: 2.0.0\r\n",
            "\r\n"
        )))
        .expect_err("reject successful status for a failed action");
        assert!(error.to_string().contains("inconsistent outcome classes"));
    }

    #[test]
    fn rejects_non_seven_bit_delivery_status_part() {
        let mut raw = report(failed_recipient());
        let needle = b"Content-Transfer-Encoding: 7bit";
        let start = raw
            .windows(needle.len())
            .position(|window| window == needle)
            .expect("encoding header");
        raw.splice(
            start..start + needle.len(),
            b"Content-Transfer-Encoding: base64".iter().copied(),
        );
        let error = parse_rfc3464_dsn(&raw).expect_err("reject base64 DSN part");
        assert!(error.to_string().contains("7bit"));
    }

    #[test]
    fn rejects_oversized_messages_before_mime_parsing() {
        let raw = vec![b'x'; MAX_DSN_BYTES + 1];
        let error = parse_rfc3464_dsn(&raw).expect_err("reject oversized DSN");
        assert!(error.to_string().contains("2 MiB"));
    }
}
