---
id: reference-configuration
type: reference
surface: Configuration
owners:
  - backend/.env.example
  - backend/crates/figma-api/src/config.rs
  - backend/crates/figma-realtime/src/config.rs
  - backend/crates/figma-storage
tags:
  - configuration
  - environment
  - secrets
status: active
last_verified: 2026-07-14
---

# Configuration

`backend/.env.example` is the broad environment inventory. Service config code is the authority for defaults and required values.

## Core Service Variables

```text
FIGMA_API_BIND
FIGMA_REALTIME_BIND
FIGMA_WORKER_BIND
FIGMA_CONVERTER_BIND
RUST_LOG
RUST_BACKTRACE
```

## Data Services

```text
DATABASE_URL
DATABASE_POOL_MAX
DATABASE_POOL_MIN
DATABASE_CONNECT_TIMEOUT_MS
DATABASE_STATEMENT_TIMEOUT_MS

REDIS_URL
REDIS_POOL_MAX

NATS_URL

S3_ENDPOINT
S3_REGION
S3_FORCE_PATH_STYLE
AWS_ACCESS_KEY_ID
AWS_SECRET_ACCESS_KEY
S3_BUCKET_DOCS
S3_BUCKET_EXPORTS
S3_BUCKET_IMPORTS
```

## JWT and Routing

```text
JWT_PRIVATE_KEY_PATH
JWT_PUBLIC_KEY_PATH
JWT_PRIVATE_KEY_PEM
JWT_PUBLIC_KEY_PEM
JWT_ISSUER
JWT_AUDIENCE_API
JWT_AUDIENCE_REALTIME
JWT_ACCESS_TTL_SEC
JWT_REFRESH_TTL_SEC
JWT_REALTIME_TTL_SEC

FIGMA_REALTIME_WS_URL
FIGMA_REALTIME_PUBLIC_WS_URL
FIGMA_REALTIME_NODE_ID
FIGMA_REALTIME_DEFAULT_NODE_ID
FIGMA_REALTIME_NODE_URLS
FIGMA_REALTIME_POOL
```

## Security and Integrations

Search current source before deploying because these sets evolve:

```bash
rg -n 'std::env::var|env::var' backend/crates/figma-api/src backend/crates/figma-realtime/src
```

Examples include:

- product-admin credential hashes and Telegram bot delivery variables
- CORS origins
- plan override flags
- phone OTP/SMS provider variables
- OAuth provider credentials
- email/SMTP variables
- billing provider variables
- webhook signing/delivery configuration
- pruning/retention intervals

## Product-Owner Admin

Generate local configuration with:

```bash
./scripts/setup_admin_access.sh
```

Required runtime values:

```text
FIGMA_ADMIN_USERNAME
FIGMA_ADMIN_EMAIL
FIGMA_ADMIN_PASSWORD_SHORT_HASH
FIGMA_ADMIN_PASSWORD_LONG_HASH
FIGMA_ADMIN_PASSWORD_HASH_HASH
FIGMA_ADMIN_OTP_PEPPER
FIGMA_ADMIN_TELEGRAM_BOT_TOKEN
FIGMA_ADMIN_TELEGRAM_CHAT_ID
```

Optional tuning:

```text
FIGMA_ADMIN_TELEGRAM_API_BASE
FIGMA_ADMIN_OTP_TTL_SEC
FIGMA_ADMIN_OTP_RESEND_SEC
FIGMA_ADMIN_SESSION_TTL_SEC
```

The three password variables contain Argon2id PHC hashes, not plaintext. The
Telegram bot token and OTP pepper remain deployment secrets. Local startup
accepts `FIGMA_ADMIN_*` values from the gitignored `backend/.env` or the
protected file at `/tmp/figma-viewer-stack/state/admin.env`.

### Owner Settings

The viewer editor exposes **General**, **SMS**, and **Billing** from **Main
menu → Help and account → Product settings…**. The same owner settings remain
available under `/admin/#settings`. Values saved from either surface are stored
in Postgres and every change is written to the product-owner audit log.
Provider credentials are encrypted with AES-256-GCM and are never returned to
the browser.

Set a stable encryption key before saving credentials:

```text
FIGMA_SETTINGS_MASTER_KEY=<24-or-more-random-characters>
```

Generate one locally with `openssl rand -base64 32`. Keep it in the deployment
secret manager; changing or losing it makes previously saved provider secrets
unreadable. `FIGMA_ADMIN_OTP_PEPPER` is accepted as a compatibility fallback.

Environment variables always override saved values. The Settings UI marks
these inputs as deployment-managed and disables editing while the override is
present.

SMS.ir phone login uses the official v1 API:

```text
SMSIR_ENABLED
SMSIR_API_KEY
SMSIR_TEMPLATE_ID
SMSIR_CODE_PARAMETER
SMSIR_BASE_URL
SMSIR_TIMEOUT_MS
PHONE_OTP_TTL_SECONDS
PHONE_OTP_RESEND_SECONDS
PHONE_OTP_MAX_ATTEMPTS
PHONE_OTP_PEPPER
```

The SMS tab can validate the API key with the credit endpoint without sending
a message, or send one real verification-pattern test. See the
[SMS.ir REST API documentation](https://sms.ir/rest-api/). For a no-charge
smoke test, create a Sandbox API key and use its built-in Verify template
`123456` with parameter `CODE` before switching to a production key/template.
Production requests fail closed unless `PHONE_OTP_PEPPER` is a non-empty
deployment secret. Generate it with `openssl rand -base64 32`; rotating it
invalidates only OTP challenges that are currently in flight. Never enable
`DEV_RETURN_PHONE_OTP` in production.

### Iranian Transactional Email

The shared API/comment/realtime email path supports any authenticated SMTP
provider, including Liara and HostIran:

```text
EMAIL_PROVIDER=smtp
SMTP_HOST=<provider SMTP host>
SMTP_PORT=<465 or 587>
SMTP_SECURITY=auto
SMTP_CONNECT_ATTEMPTS=3
SMTP_USER=<provider SMTP user>
SMTP_PASSWORD=<provider SMTP password>
SMTP_FROM=<verified sender address>
SMTP_RETURN_PATH=<optional authorized bounce mailbox>
FIGMA_EXTERNAL_BASE_URL=https://app.example.com
COMMENT_EMAIL_GROUP_WINDOW_SECS=1800
COMMENT_EMAIL_POLL_INTERVAL_SECS=30
EMAIL_DIGEST_INTERVAL_SECS=86400
EMAIL_DIGEST_BASE_URL=https://app.example.com
```

`SMTP_SECURITY=auto` uses implicit TLS/SMTPS on port `465` and STARTTLS on
other ports. It can be forced to `tls`/`smtps` or `starttls`. Liara documents
SMTPS on port `465`; use the cluster-specific hostname shown in its console.
`SMTP_CONNECT_ATTEMPTS` (1–5, default 3) retries only a side-effect-free
connection/NOOP warm-up; the message transaction itself is never blindly
retried after an acceptance-ambiguous network reset.
HostIran supplies SMTP credentials after purchasing its transactional-email
service, so use the host, port, and TLS mode from that account rather than
guessing them. In either case, configure SPF, DKIM, and DMARC for the sender
domain and use a provider-approved `SMTP_FROM` address.
When the provider supports RFC 3464 DSNs, `SMTP_RETURN_PATH` may name an
authorized receiving mailbox. It changes only the SMTP envelope sender, not the
visible `From` header; leave it unset until provider approval and mailbox access
are both established. An outbound SMTP-relay subscription does not necessarily
include an inbound mailbox. If the provider has no authenticated bounce/event
surface, provision and verify a mailbox on the sender domain before enabling
this setting; do not use an unrelated external mailbox unless the provider has
explicitly approved and proven that envelope sender.

Comment mentions/replies use the API's durable grouping queue; daily digests
use the realtime service's Redis claim/dedupe path. `start_all.sh` safely loads
and passes both `COMMENT_EMAIL_*` and `EMAIL_DIGEST_*` settings to the owning
service. Provider acceptances are persisted without the recipient local-part,
subject, or body, so delivery qualification can cite queue IDs without adding
message content to the evidence database.

Provider references:

- [Liara email-server documentation](https://docs.liara.ir/email-server/about/)
- [Liara SMTP integration example](https://docs.liara.ir/email-server/how-tos/connect-via-platform/nodejs/)
- [HostIran transactional email](https://hostiran.net/transactional-email)

The existing Stripe checkout, customer portal, and webhook handlers use:

```text
STRIPE_ENABLED
STRIPE_SECRET_KEY
STRIPE_WEBHOOK_SECRET
STRIPE_PRICE_PROFESSIONAL
STRIPE_PRICE_TEAM
STRIPE_PRICE_ENTERPRISE
```

The Billing tab shows the exact webhook URL and required lifecycle events. See
[Stripe API keys](https://docs.stripe.com/keys) and
[Stripe webhook signatures](https://docs.stripe.com/webhooks/signature).

## Browser Overrides

Set before app scripts execute:

```javascript
window.FIGMA_API_BASE = 'http://127.0.0.1:8080';
window.FIGMA_CONVERTER_BASE = 'http://127.0.0.1:8123';
window.FIGMA_LOGIN_PATH = '/login/';
window.FIGMA_FILES_PATH = '/files/';
window.FIGMA_VIEWER_PATH = '/design/';
window.FIGMA_PARITY_OPS_BASE = 'http://127.0.0.1:8125';
```

`FIGMA_PARITY_OPS_BASE` is consulted only on loopback admin pages and only when
the target health response identifies itself as local staging.

## Local Parity Ops

```text
FIGMA_DISABLE_PARITY_OPS
FIGMA_PARITY_OPS_HOST
FIGMA_PARITY_OPS_PORT
FIGMA_PARITY_OPS_STATE_DIR
FIGMA_PARITY_OPS_REPORT_PATH
FIGMA_PARITY_OPS_SEED
```

The host accepts loopback values only. These variables configure local
engineering state; they are not production service configuration.

## Secret Handling

Never commit:

- JWT private keys
- `/tmp/figma-viewer-stack/state/admin.env`
- product-admin plaintext credentials
- `FIGMA_ADMIN_TELEGRAM_BOT_TOKEN`
- provider API secrets
- database credentials beyond local examples
- access/refresh tokens
- OTP codes or phone numbers from real users

Local secrets belong under `backend/secrets/` or environment-managed files excluded from version control.

## Drift Check

When configuration changes:

1. update the owning config parser
2. update `backend/.env.example`
3. update `start_all.sh` and Compose if they provide defaults
4. update this reference if the operator-facing contract changed
5. add startup/config tests for parsing constraints
