//! Shared transactional-email provider seam.
//!
//! Both API-owned transactional mail and realtime-owned digest jobs route
//! through [`send`]. The provider is selected with `EMAIL_PROVIDER`:
//!
//! - `log` (default): emits one structured log entry and performs no network I/O.
//! - `smtp`: submits over encrypted SMTP using `SMTP_HOST`, `SMTP_PORT`,
//!   `SMTP_SECURITY`, `SMTP_USER`, `SMTP_PASSWORD`, and `SMTP_FROM`.
//!   `SMTP_SECURITY=auto` (default) selects implicit TLS for port 465 and
//!   STARTTLS otherwise. `tls`/`smtps` and `starttls` can force either mode.
//!   `SMTP_CONNECT_HOST` can optionally override only the TCP destination while
//!   certificate validation and SNI continue to use `SMTP_HOST`.
//!   `SMTP_CONNECT_ATTEMPTS` controls bounded connection/NOOP warm-up attempts
//!   (3 by default, at most 5). The message transaction itself is never retried,
//!   avoiding duplicate delivery after an ambiguous network failure.
//!   `SMTP_TIMEOUT_MS` bounds the complete SMTP transaction (15 seconds by
//!   default), not only the initial TCP connection.
//!   `SMTP_RETURN_PATH` optionally sets the SMTP envelope sender without
//!   changing the visible `From` header. Leave it unset unless the address is
//!   an authorized bounce mailbox for the verified sending domain.
//! - `sendgrid`: posts to SendGrid using `SENDGRID_API_KEY` and `SENDGRID_FROM`.

pub mod dsn;
pub mod templates;

pub use templates::{document_invite, password_reset, DocumentInviteTemplate, RenderedEmail};

use anyhow::{anyhow, Context};
use chrono::{DateTime, Utc};

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum SmtpSecurity {
    StartTls,
    ImplicitTls,
}

fn smtp_connection_settings(
    raw_security: Option<&str>,
    raw_port: Option<&str>,
) -> Result<(SmtpSecurity, u16), anyhow::Error> {
    let security = raw_security.unwrap_or("auto").trim().to_ascii_lowercase();
    let explicit_port = raw_port
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(|value| {
            value
                .parse::<u16>()
                .with_context(|| format!("SMTP_PORT is not a valid port: {value}"))
        })
        .transpose()?;

    let mode = match security.as_str() {
        "" | "auto" => {
            if explicit_port == Some(465) {
                SmtpSecurity::ImplicitTls
            } else {
                SmtpSecurity::StartTls
            }
        }
        "starttls" | "start-tls" => SmtpSecurity::StartTls,
        "tls" | "smtps" | "implicit" | "implicit-tls" => SmtpSecurity::ImplicitTls,
        other => {
            return Err(anyhow!(
                "unknown SMTP_SECURITY value: {other}; use auto, starttls, tls, or smtps"
            ));
        }
    };
    let port = explicit_port.unwrap_or(match mode {
        SmtpSecurity::StartTls => 587,
        SmtpSecurity::ImplicitTls => 465,
    });
    Ok((mode, port))
}

fn smtp_connect_host(raw_connect_host: Option<&str>, tls_host: &str) -> String {
    raw_connect_host
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or(tls_host)
        .to_string()
}

fn smtp_delivery_timeout(
    raw_timeout_ms: Option<&str>,
) -> Result<std::time::Duration, anyhow::Error> {
    let timeout_ms = raw_timeout_ms
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or("15000")
        .parse::<u64>()
        .context("SMTP_TIMEOUT_MS is not a valid positive integer")?;
    if timeout_ms == 0 {
        return Err(anyhow!("SMTP_TIMEOUT_MS must be greater than zero"));
    }
    Ok(std::time::Duration::from_millis(timeout_ms))
}

fn smtp_connect_attempts(raw_attempts: Option<&str>) -> Result<u32, anyhow::Error> {
    let attempts = raw_attempts
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or("3")
        .parse::<u32>()
        .context("SMTP_CONNECT_ATTEMPTS is not a valid positive integer")?;
    if !(1..=5).contains(&attempts) {
        return Err(anyhow!("SMTP_CONNECT_ATTEMPTS must be between 1 and 5"));
    }
    Ok(attempts)
}

fn smtp_connect_retry_delay(attempt: u32) -> std::time::Duration {
    let exponent = attempt.saturating_sub(1).min(3);
    std::time::Duration::from_millis(250_u64.saturating_mul(1_u64 << exponent))
}

fn smtp_provider_message_id(response_line: &str) -> Option<String> {
    let marker = "queued as";
    let lower = response_line.to_ascii_lowercase();
    let marker_index = lower.find(marker)?;
    let candidate = response_line[marker_index + marker.len()..]
        .trim()
        .trim_matches(|character| matches!(character, '<' | '>' | '(' | ')' | '[' | ']'))
        .split_whitespace()
        .next()?
        .trim_matches(|character| matches!(character, '<' | '>' | '(' | ')' | '[' | ']'));
    if candidate.is_empty()
        || candidate.len() > 128
        || !candidate.chars().all(|character| {
            character.is_ascii_alphanumeric() || matches!(character, '-' | '_' | '.')
        })
    {
        return None;
    }
    Some(candidate.to_string())
}

/// One transactional email. Plain text is always present; HTML is optional.
pub struct Email<'a> {
    pub to: &'a str,
    pub subject: &'a str,
    pub body_text: &'a str,
    pub body_html: Option<&'a str>,
}

/// Provider acceptance metadata safe to persist for operational evidence.
///
/// The receipt intentionally contains only the recipient domain. Callers must
/// not persist the full address or message content alongside delivery proof.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DeliveryReceipt {
    pub provider: String,
    pub provider_message_id: Option<String>,
    pub response_code: Option<u16>,
    pub accepted_at: DateTime<Utc>,
    pub recipient_domain: String,
}

fn recipient_domain(to: &str) -> String {
    to.rsplit_once('@')
        .map_or("", |(_, domain)| domain)
        .trim()
        .to_ascii_lowercase()
}

/// Configured provider name after applying the same default and whitespace
/// normalization as [`send`].
pub fn configured_provider() -> String {
    std::env::var("EMAIL_PROVIDER")
        .unwrap_or_else(|_| "log".to_string())
        .trim()
        .to_ascii_lowercase()
}

/// Whether `provider` can deliver a credential to an external mailbox.  The
/// log backend is intentionally excluded: it is a development sink, not proof
/// of mailbox ownership.
pub fn provider_supports_external_delivery(provider: &str) -> bool {
    matches!(
        provider.trim().to_ascii_lowercase().as_str(),
        "smtp" | "sendgrid"
    )
}

pub fn configured_provider_supports_external_delivery() -> bool {
    provider_supports_external_delivery(&configured_provider())
}

/// Dispatch `email` with the configured provider.
pub async fn send(email: Email<'_>) -> Result<DeliveryReceipt, anyhow::Error> {
    let provider = configured_provider();
    send_with_provider(email, &provider).await
}

async fn send_with_provider(
    email: Email<'_>,
    provider: &str,
) -> Result<DeliveryReceipt, anyhow::Error> {
    let to = email.to.trim();
    if to.is_empty() || !to.contains('@') {
        return Err(anyhow!("invalid recipient"));
    }

    match provider {
        "log" => {
            send_log(to, &email);
            Ok(DeliveryReceipt {
                provider: "log".to_string(),
                provider_message_id: None,
                response_code: None,
                accepted_at: Utc::now(),
                recipient_domain: recipient_domain(to),
            })
        }
        "smtp" => send_smtp(to, &email).await,
        "sendgrid" => send_sendgrid(to, &email).await,
        other => Err(anyhow!("unknown EMAIL_PROVIDER value: {other}")),
    }
}

#[derive(Debug, PartialEq, Eq)]
struct LogMetadata {
    recipient_domain: String,
    subject_kind: &'static str,
}

fn safe_log_metadata(to: &str, email: &Email<'_>) -> LogMetadata {
    // Credential-bearing bodies (invite/reset/verification URLs) and full
    // recipients must never enter logs.  Domain + coarse subject category are
    // enough to diagnose local delivery routing without leaking identity or
    // bearer material.
    let subject_kind = if email.subject.to_ascii_lowercase().contains("reset") {
        "password_reset"
    } else if email.subject.to_ascii_lowercase().contains("verif") {
        "email_verification"
    } else if email.subject.to_ascii_lowercase().contains("invit") {
        "invitation"
    } else {
        "transactional"
    };
    LogMetadata {
        recipient_domain: recipient_domain(to),
        subject_kind,
    }
}

fn send_log(to: &str, email: &Email<'_>) {
    let metadata = safe_log_metadata(to, email);
    tracing::info!(
        target: "figma_email",
        recipient_domain = %metadata.recipient_domain,
        subject_kind = metadata.subject_kind,
        "email_dispatch"
    );
}

async fn send_smtp(to: &str, email: &Email<'_>) -> Result<DeliveryReceipt, anyhow::Error> {
    use lettre::{
        transport::smtp::{
            authentication::Credentials,
            client::{Tls, TlsParameters},
        },
        AsyncSmtpTransport, AsyncTransport, Tokio1Executor,
    };

    let host = std::env::var("SMTP_HOST")
        .map_err(|_| anyhow!("SMTP not fully configured — set SMTP_HOST/USER/PASSWORD/FROM"))?;
    let user = std::env::var("SMTP_USER")
        .map_err(|_| anyhow!("SMTP not fully configured — set SMTP_HOST/USER/PASSWORD/FROM"))?;
    let password = std::env::var("SMTP_PASSWORD")
        .map_err(|_| anyhow!("SMTP not fully configured — set SMTP_HOST/USER/PASSWORD/FROM"))?;
    let from = std::env::var("SMTP_FROM")
        .map_err(|_| anyhow!("SMTP not fully configured — set SMTP_HOST/USER/PASSWORD/FROM"))?;

    let raw_security = std::env::var("SMTP_SECURITY").ok();
    let raw_port = std::env::var("SMTP_PORT").ok();
    let raw_connect_host = std::env::var("SMTP_CONNECT_HOST").ok();
    let raw_connect_attempts = std::env::var("SMTP_CONNECT_ATTEMPTS").ok();
    let raw_timeout_ms = std::env::var("SMTP_TIMEOUT_MS").ok();
    let raw_return_path = std::env::var("SMTP_RETURN_PATH").ok();
    let (security, port) = smtp_connection_settings(raw_security.as_deref(), raw_port.as_deref())?;
    let connect_host = smtp_connect_host(raw_connect_host.as_deref(), &host);
    let connect_attempts = smtp_connect_attempts(raw_connect_attempts.as_deref())?;
    let delivery_timeout = smtp_delivery_timeout(raw_timeout_ms.as_deref())?;

    let message = build_smtp_message(to, email, &from, raw_return_path.as_deref())?;

    let creds = Credentials::new(user, password);
    let tls_parameters = TlsParameters::new(host.clone())
        .with_context(|| format!("init SMTP TLS parameters for {host}"))?;
    let tls = match security {
        SmtpSecurity::StartTls => Tls::Required(tls_parameters),
        SmtpSecurity::ImplicitTls => Tls::Wrapper(tls_parameters),
    };
    let mailer: AsyncSmtpTransport<Tokio1Executor> =
        AsyncSmtpTransport::<Tokio1Executor>::builder_dangerous(&connect_host)
            .tls(tls)
            .credentials(creds)
            .port(port)
            .timeout(Some(delivery_timeout))
            .build();

    // HostIran/Mailii can intermittently reset an authenticated SMTP session
    // before a message transaction starts. Warm and validate a pooled
    // connection with NOOP, retrying only that side-effect-free phase. Once a
    // connection succeeds, yield so lettre's pool can recycle it before send.
    // Never retry `send`: a reset after DATA can be acceptance-ambiguous and a
    // blind retry could produce duplicate mail.
    let connect_timeout = delivery_timeout.min(std::time::Duration::from_secs(10));
    let mut warmed = false;
    let mut last_connect_error = String::new();
    for attempt in 1..=connect_attempts {
        match tokio::time::timeout(connect_timeout, mailer.test_connection()).await {
            Ok(Ok(true)) => {
                warmed = true;
                if attempt > 1 {
                    tracing::info!(
                        target: "figma_email",
                        provider = "smtp",
                        attempt,
                        "smtp_connection_recovered",
                    );
                }
                tokio::task::yield_now().await;
                break;
            }
            Ok(Ok(false)) => {
                last_connect_error = "SMTP NOOP was not accepted".to_string();
            }
            Ok(Err(error)) => {
                last_connect_error = error.to_string();
            }
            Err(_) => {
                last_connect_error = format!(
                    "connection warm-up timed out after {} ms",
                    connect_timeout.as_millis()
                );
            }
        }

        if attempt < connect_attempts {
            tracing::warn!(
                target: "figma_email",
                provider = "smtp",
                attempt,
                max_attempts = connect_attempts,
                error = %last_connect_error,
                "smtp_connection_retry",
            );
            tokio::time::sleep(smtp_connect_retry_delay(attempt)).await;
        }
    }
    if !warmed {
        return Err(anyhow!(
            "smtp connection warm-up failed after {connect_attempts} attempts via {host}:{port} (connect {connect_host}): {last_connect_error}"
        ));
    }

    let response = tokio::time::timeout(delivery_timeout, mailer.send(message))
        .await
        .map_err(|_| {
            anyhow!(
                "smtp send timed out after {} ms via {host}:{port} (connect {connect_host})",
                delivery_timeout.as_millis()
            )
        })?
        .with_context(|| format!("smtp send to {to} via {host}:{port} (connect {connect_host})"))?;
    let smtp_code: u16 = response.code().into();
    let provider_message_id = response.first_line().and_then(smtp_provider_message_id);
    let recipient_domain = recipient_domain(to);
    tracing::info!(
        target: "figma_email",
        provider = "smtp",
        smtp_code,
        provider_message_id = %provider_message_id.as_deref().unwrap_or(""),
        recipient_domain = %recipient_domain,
        "email_accepted",
    );
    Ok(DeliveryReceipt {
        provider: "smtp".to_string(),
        provider_message_id,
        response_code: Some(smtp_code),
        accepted_at: Utc::now(),
        recipient_domain,
    })
}

fn build_smtp_message(
    to: &str,
    email: &Email<'_>,
    from: &str,
    raw_return_path: Option<&str>,
) -> Result<lettre::Message, anyhow::Error> {
    use lettre::{
        address::Envelope,
        message::{header::ContentType, MultiPart, SinglePart},
        Address, Message,
    };

    let from_mbox = from
        .parse()
        .with_context(|| format!("SMTP_FROM is not a valid mailbox: {from}"))?;
    let to_mbox: lettre::message::Mailbox = to
        .parse()
        .with_context(|| format!("recipient is not a valid mailbox: {to}"))?;
    let forward_path = to_mbox.email.clone();

    let mut builder = Message::builder()
        .from(from_mbox)
        .to(to_mbox)
        .subject(email.subject);
    if let Some(return_path) = raw_return_path
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        let reverse_path = return_path
            .parse::<Address>()
            .context("SMTP_RETURN_PATH must be one bare email address")?;
        builder = builder.envelope(
            Envelope::new(Some(reverse_path), vec![forward_path])
                .context("build SMTP envelope with explicit return path")?,
        );
    }

    if let Some(html) = email.body_html {
        builder
            .multipart(
                MultiPart::alternative()
                    .singlepart(
                        SinglePart::builder()
                            .header(ContentType::TEXT_PLAIN)
                            .body(email.body_text.to_string()),
                    )
                    .singlepart(
                        SinglePart::builder()
                            .header(ContentType::TEXT_HTML)
                            .body(html.to_string()),
                    ),
            )
            .context("build multipart smtp message")
    } else {
        builder
            .header(ContentType::TEXT_PLAIN)
            .body(email.body_text.to_string())
            .context("build plain-text smtp message")
    }
}

async fn send_sendgrid(to: &str, email: &Email<'_>) -> Result<DeliveryReceipt, anyhow::Error> {
    let api_key = std::env::var("SENDGRID_API_KEY")
        .map_err(|_| anyhow!("SendGrid not configured — set SENDGRID_API_KEY and SENDGRID_FROM"))?;
    let from = std::env::var("SENDGRID_FROM")
        .map_err(|_| anyhow!("SendGrid not configured — set SENDGRID_API_KEY and SENDGRID_FROM"))?;

    let mut content = vec![serde_json::json!({
        "type": "text/plain",
        "value": email.body_text,
    })];
    if let Some(html) = email.body_html {
        content.push(serde_json::json!({
            "type": "text/html",
            "value": html,
        }));
    }

    let body = serde_json::json!({
        "personalizations": [{ "to": [{ "email": to }] }],
        "from": { "email": from },
        "subject": email.subject,
        "content": content,
    });

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(5))
        .build()
        .context("build sendgrid http client")?;

    let response = client
        .post("https://api.sendgrid.com/v3/mail/send")
        .bearer_auth(api_key)
        .json(&body)
        .send()
        .await
        .context("POST sendgrid mail/send")?;

    let status = response.status();
    let provider_message_id = response
        .headers()
        .get("x-message-id")
        .and_then(|value| value.to_str().ok())
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(ToString::to_string);
    if status.is_success() {
        return Ok(DeliveryReceipt {
            provider: "sendgrid".to_string(),
            provider_message_id,
            response_code: Some(status.as_u16()),
            accepted_at: Utc::now(),
            recipient_domain: recipient_domain(to),
        });
    }

    let text = response.text().await.unwrap_or_default();
    let snippet: String = text.chars().take(512).collect();
    Err(anyhow!("sendgrid returned {status}: {snippet}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn log_provider_accepts_valid_email() {
        let receipt = send_with_provider(
            Email {
                to: "test@example.com",
                subject: "hi",
                body_text: "body",
                body_html: None,
            },
            "log",
        )
        .await
        .expect("log provider should accept a valid address");
        assert_eq!(receipt.provider, "log");
        assert_eq!(receipt.provider_message_id, None);
        assert_eq!(receipt.response_code, None);
        assert_eq!(receipt.recipient_domain, "example.com");
    }

    #[test]
    fn only_external_providers_can_back_email_verification() {
        assert!(!provider_supports_external_delivery("log"));
        assert!(provider_supports_external_delivery("smtp"));
        assert!(provider_supports_external_delivery(" SendGrid "));
        assert!(!provider_supports_external_delivery("unknown"));
    }

    #[test]
    fn log_metadata_excludes_recipient_subject_and_body_credentials() {
        let metadata = safe_log_metadata(
            "recipient-secret@example.com",
            &Email {
                to: "recipient-secret@example.com",
                subject: "Verify fmve_subject_secret",
                body_text: "https://example.com/#verify-email=fmve_body_secret",
                body_html: None,
            },
        );
        let rendered = format!("{metadata:?}");
        assert!(rendered.contains("example.com"));
        assert!(!rendered.contains("recipient-secret"));
        assert!(!rendered.contains("fmve_subject_secret"));
        assert!(!rendered.contains("fmve_body_secret"));
    }

    #[tokio::test]
    async fn rejects_empty_recipient() {
        let result = send(Email {
            to: "",
            subject: "hi",
            body_text: "body",
            body_html: None,
        })
        .await;
        let error = result.expect_err("empty recipient must be rejected");
        assert!(error.to_string().contains("invalid recipient"));
    }

    #[tokio::test]
    async fn rejects_recipient_without_at() {
        let result = send(Email {
            to: "not-an-email",
            subject: "hi",
            body_text: "body",
            body_html: None,
        })
        .await;
        assert!(result.is_err());
    }

    #[test]
    fn explicit_return_path_changes_only_the_smtp_envelope() {
        let email = Email {
            to: "controlled-bounce@example.net",
            subject: "qualification probe",
            body_text: "body",
            body_html: None,
        };
        let message = build_smtp_message(
            email.to,
            &email,
            "Figmig <no-reply@figmig.example>",
            Some("bounce-owner@example.org"),
        )
        .expect("message with explicit return path");

        assert_eq!(
            message.envelope().from().expect("reverse path").to_string(),
            "bounce-owner@example.org"
        );
        let formatted = String::from_utf8(message.formatted()).expect("UTF-8 message");
        assert!(formatted.contains("From: Figmig <no-reply@figmig.example>"));
        assert!(!formatted.contains("bounce-owner@example.org"));
    }

    #[test]
    fn invalid_return_path_is_rejected_before_transport() {
        let email = Email {
            to: "controlled-bounce@example.net",
            subject: "qualification probe",
            body_text: "body",
            body_html: None,
        };
        let error = build_smtp_message(
            email.to,
            &email,
            "Figmig <no-reply@figmig.example>",
            Some("not a mailbox"),
        )
        .expect_err("invalid return path must fail closed");
        assert!(error.to_string().contains("SMTP_RETURN_PATH"));
    }

    #[test]
    fn smtp_defaults_to_starttls_on_submission_port() {
        assert_eq!(
            smtp_connection_settings(None, None).unwrap(),
            (SmtpSecurity::StartTls, 587)
        );
    }

    #[test]
    fn smtp_auto_detects_implicit_tls_on_port_465() {
        assert_eq!(
            smtp_connection_settings(Some("auto"), Some("465")).unwrap(),
            (SmtpSecurity::ImplicitTls, 465)
        );
    }

    #[test]
    fn smtp_security_can_be_forced_for_iranian_providers() {
        assert_eq!(
            smtp_connection_settings(Some("smtps"), None).unwrap(),
            (SmtpSecurity::ImplicitTls, 465)
        );
        assert_eq!(
            smtp_connection_settings(Some("starttls"), Some("2525")).unwrap(),
            (SmtpSecurity::StartTls, 2525)
        );
    }

    #[test]
    fn smtp_rejects_ambiguous_security_and_invalid_ports() {
        assert!(smtp_connection_settings(Some("none"), Some("25")).is_err());
        assert!(smtp_connection_settings(Some("auto"), Some("not-a-port")).is_err());
    }

    #[test]
    fn smtp_connect_host_defaults_to_tls_host_and_accepts_override() {
        assert_eq!(smtp_connect_host(None, "gw.mailii.org"), "gw.mailii.org");
        assert_eq!(
            smtp_connect_host(Some(" 45.92.92.21 "), "gw.mailii.org"),
            "45.92.92.21"
        );
        assert_eq!(
            smtp_connect_host(Some("  "), "gw.mailii.org"),
            "gw.mailii.org"
        );
    }

    #[test]
    fn smtp_delivery_timeout_is_bounded_and_configurable() {
        assert_eq!(
            smtp_delivery_timeout(None).unwrap(),
            std::time::Duration::from_secs(15)
        );
        assert_eq!(
            smtp_delivery_timeout(Some(" 2500 ")).unwrap(),
            std::time::Duration::from_millis(2500)
        );
        assert!(smtp_delivery_timeout(Some("0")).is_err());
        assert!(smtp_delivery_timeout(Some("not-a-number")).is_err());
    }

    #[test]
    fn smtp_connection_warmup_attempts_are_bounded() {
        assert_eq!(smtp_connect_attempts(None).unwrap(), 3);
        assert_eq!(smtp_connect_attempts(Some(" 1 ")).unwrap(), 1);
        assert_eq!(smtp_connect_attempts(Some("5")).unwrap(), 5);
        assert!(smtp_connect_attempts(Some("0")).is_err());
        assert!(smtp_connect_attempts(Some("6")).is_err());
        assert!(smtp_connect_attempts(Some("not-a-number")).is_err());
    }

    #[test]
    fn smtp_connection_warmup_backoff_is_short_and_bounded() {
        assert_eq!(
            smtp_connect_retry_delay(1),
            std::time::Duration::from_millis(250)
        );
        assert_eq!(
            smtp_connect_retry_delay(2),
            std::time::Duration::from_millis(500)
        );
        assert_eq!(
            smtp_connect_retry_delay(5),
            std::time::Duration::from_secs(2)
        );
    }

    #[test]
    fn smtp_queue_receipt_extracts_only_safe_provider_ids() {
        assert_eq!(
            smtp_provider_message_id("2.0.0 Ok: queued as 8F2A4C018D"),
            Some("8F2A4C018D".to_string())
        );
        assert_eq!(
            smtp_provider_message_id("2.0.0 Ok: queued as <mailii-42_ab>"),
            Some("mailii-42_ab".to_string())
        );
        assert_eq!(smtp_provider_message_id("2.0.0 message accepted"), None);
        assert_eq!(
            smtp_provider_message_id("2.0.0 queued as unsafe/value"),
            None
        );
    }
}
