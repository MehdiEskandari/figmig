# Iranian SMS and transactional-email deployment

This deployment profile uses SMS.ir for phone OTP and an Iranian SMTP service
for application email. It keeps provider secrets in environment variables and
uses the existing shared email path for password, invite, comment, and realtime
digest messages.

## Recommended mapping

- Phone OTP: SMS.ir Verify API.
- Transactional email: Liara Email via SMTP/SMTPS is the simplest documented
  integration. HostIran Transactional Email is also supported when HostIran
  supplies the SMTP hostname, port, TLS mode, username, and password.
- Do not use a normal mailbox-hosting plan as a substitute for transactional
  delivery unless the provider explicitly permits application-generated mail
  at the required volume.

Official references:

- [SMS.ir REST API](https://sms.ir/rest-api/)
- [Liara email-server documentation](https://docs.liara.ir/email-server/about/)
- [Liara SMTP integration](https://docs.liara.ir/email-server/how-tos/connect-via-platform/nodejs/)
- [Liara sent-email events](https://docs.liara.ir/email-server/how-tos/manage-sent-emails/)
- [HostIran Transactional Email](https://hostiran.net/transactional-email)

## SMS.ir production configuration

Create an approved Verify template in SMS.ir, then place these values in the
deployment secret manager or the gitignored `backend/.env` for a local test:

```text
SMSIR_ENABLED=true
SMSIR_API_KEY=<secret API key>
SMSIR_TEMPLATE_ID=<approved numeric template id>
SMSIR_CODE_PARAMETER=<exact template parameter, for example Code>
SMSIR_BASE_URL=https://api.sms.ir
SMSIR_TIMEOUT_MS=5000
PHONE_OTP_TTL_SECONDS=120
PHONE_OTP_RESEND_SECONDS=60
PHONE_OTP_MAX_ATTEMPTS=5
PHONE_OTP_PEPPER=<openssl rand -base64 32>
DEV_RETURN_PHONE_OTP=false
```

The owner Settings → SMS page can save the API key encrypted in Postgres and
run credential or real-delivery tests. Environment values take precedence.
Production refuses to hash or verify OTPs without `PHONE_OTP_PEPPER`.

## Liara transactional email

Create a sender address and SMTP user in Liara. Use the cluster-specific SMTP
hostname shown in the console:

```text
EMAIL_PROVIDER=smtp
SMTP_HOST=<for example, the smtp.cN.liara.email host from the console>
SMTP_PORT=465
SMTP_SECURITY=smtps
SMTP_USER=<Liara SMTP user>
SMTP_PASSWORD=<Liara SMTP password>
SMTP_FROM=<verified address on your domain>
```

`SMTP_SECURITY=auto` is equivalent when the port is `465`. The SMTP password is
shown once by Liara, so store it immediately in the deployment secret manager.

## HostIran transactional email

Purchase the Transactional Email product rather than relying on the generic
mailbox-hosting page. Apply the connection values supplied by HostIran:

```text
EMAIL_PROVIDER=smtp
SMTP_HOST=<HostIran-supplied SMTP host>
SMTP_CONNECT_HOST=<optional authoritative IP when the deployment DNS tunnel cannot route SMTP>
SMTP_PORT=<HostIran-supplied port>
SMTP_SECURITY=auto
SMTP_CONNECT_ATTEMPTS=3
SMTP_TIMEOUT_MS=15000
SMTP_USER=<HostIran SMTP user>
SMTP_PASSWORD=<HostIran SMTP password>
SMTP_FROM=<verified address on your domain>
# Optional: an authorized mailbox that receives RFC 3464 bounces.
SMTP_RETURN_PATH=<authorized bounce address>
FIGMA_EXTERNAL_BASE_URL=https://app.example.com
DEV_RETURN_RESET_TOKEN=false
```

Port `465` automatically uses implicit TLS/SMTPS; other ports default to
required STARTTLS. The transport never falls back to plaintext SMTP. When
`SMTP_CONNECT_HOST` is necessary, certificate verification and TLS SNI still
use `SMTP_HOST`; the override changes only the TCP destination. The outer
`SMTP_TIMEOUT_MS` deadline covers the complete SMTP transaction so an accepted
socket that stops responding cannot pin an API or digest job indefinitely.
`SMTP_CONNECT_ATTEMPTS` retries only the authenticated connection/NOOP warm-up
(maximum 5 attempts). The actual message transaction is intentionally sent
once, because retrying after an ambiguous post-DATA reset can duplicate mail.
`SMTP_RETURN_PATH` changes only the SMTP envelope sender; it does not add the
address to the visible message headers. Leave it unset until the provider has
approved the address and the receiving mailbox is under your control.

The currently observed HostIran `SMTP Relay Basic` panel is an outbound relay
surface: it does not expose an inbox, bounce log, webhook, or event API. Do not
assume that purchasing the relay also creates a receiving mailbox. Strict
bounce qualification therefore needs one of two separately confirmed paths:
an authenticated HostIran delivery-event surface, or an inbound mailbox on the
verified sender domain (for example `bounces@figmig.com`) that can receive RFC
3464 DSNs. A mailbox/hosting product is only required for the second path; ask
HostIran support to confirm MX coexistence, the exact mailbox product, and
whether Mailii preserves that verified-domain envelope sender before purchase.

Every shared or production deployment must set `DEV_RETURN_RESET_TOKEN=false`.
`FIGMA_EXTERNAL_BASE_URL` must be the public HTTPS origin so password-reset and
comment links never point recipients at localhost.

## Domain and acceptance checklist

1. Add the provider-issued SPF and DKIM records to DNS.
2. Add a DMARC record, initially with a monitoring policy if necessary.
3. Verify that `SMTP_FROM` is an approved sender on the same domain.
4. Deliver SMS to at least two Iranian mobile operators and confirm the Verify
   template works for recipients who block promotional SMS.
5. Deliver comment mention, comment reply, and digest emails to separate test
   inboxes.
6. Capture the provider message/event ID plus accepted and delivered timestamps
   for each email flow. Liara exposes sent-message status and event history in
   its console.
7. Send a controlled message to an impossible destination and preserve either
   the authenticated provider bounce event or the genuine RFC 3464 DSN received
   by the verified-domain Return-Path mailbox. SMTP 250 and mailbox absence are
   acceptance/diagnostic evidence only.
8. Enter `provider: "smtp"` in the production-qualification configuration and
   evidence; record `liara` or `hostiran` in the accompanying evidence notes.

Do not commit API keys, SMTP passwords, raw delivery exports containing user
data, or OTP codes.
