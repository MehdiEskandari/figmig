#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="$(mktemp)"

cleanup() {
  rm -f "$ENV_FILE"
}

trap cleanup EXIT

# shellcheck source=../start_all.sh
source "$ROOT_DIR/start_all.sh"

email_keys=(
  EMAIL_PROVIDER
  SMTP_HOST
  SMTP_CONNECT_HOST
  SMTP_PORT
  SMTP_SECURITY
  SMTP_CONNECT_ATTEMPTS
  SMTP_TIMEOUT_MS
  SMTP_USER
  SMTP_PASSWORD
  SMTP_FROM
  SMTP_RETURN_PATH
  SENDGRID_API_KEY
  SENDGRID_FROM
  FIGMA_EXTERNAL_BASE_URL
  COMMENT_EMAIL_ENABLED
  COMMENT_EMAIL_GROUP_WINDOW_SECS
  COMMENT_EMAIL_POLL_INTERVAL_SECS
  COMMENT_EMAIL_CLAIM_LEASE_SECS
  COMMENT_EMAIL_RETRY_BASE_SECS
  COMMENT_EMAIL_RETRY_MAX_SECS
  COMMENT_EMAIL_RETENTION_DAYS
  COMMENT_EMAIL_EXPAND_LIMIT
  COMMENT_EMAIL_DISPATCH_LIMIT
  COMMENT_EMAIL_DOCUMENT_FILTER
  EMAIL_DIGEST_INTERVAL_SECS
  EMAIL_DIGEST_BASE_URL
  DEV_RETURN_RESET_TOKEN
)

for key in "${email_keys[@]}"; do
  unset "$key"
done
unset UNRELATED_EMAIL_VALUE || true

{
  printf 'EMAIL_PROVIDER=%q\n' "smtp"
  printf 'SMTP_HOST=%q\n' "smtp.example.test"
  printf 'SMTP_CONNECT_HOST=%q\n' "192.0.2.25"
  printf 'SMTP_PORT=%q\n' "587"
  printf 'SMTP_SECURITY=%q\n' "starttls"
  printf 'SMTP_CONNECT_ATTEMPTS=%q\n' "4"
  printf 'SMTP_TIMEOUT_MS=%q\n' "9000"
  printf 'SMTP_USER=%q\n' "relay-user"
  printf 'SMTP_PASSWORD=%q\n' 'secret with spaces and $characters'
  printf 'SMTP_FROM=%q\n' "Figmig <no-reply@example.test>"
  printf 'SMTP_RETURN_PATH=%q\n' "bounces@example.test"
  printf 'FIGMA_EXTERNAL_BASE_URL=%q\n' "https://app.example.test"
  printf 'COMMENT_EMAIL_ENABLED=%q\n' "true"
  printf 'COMMENT_EMAIL_GROUP_WINDOW_SECS=%q\n' "60"
  printf 'COMMENT_EMAIL_POLL_INTERVAL_SECS=%q\n' "5"
  printf 'COMMENT_EMAIL_CLAIM_LEASE_SECS=%q\n' "120"
  printf 'COMMENT_EMAIL_RETRY_BASE_SECS=%q\n' "10"
  printf 'COMMENT_EMAIL_RETRY_MAX_SECS=%q\n' "600"
  printf 'COMMENT_EMAIL_RETENTION_DAYS=%q\n' "14"
  printf 'COMMENT_EMAIL_EXPAND_LIMIT=%q\n' "100"
  printf 'COMMENT_EMAIL_DISPATCH_LIMIT=%q\n' "10"
  printf 'COMMENT_EMAIL_DOCUMENT_FILTER=%q\n' "01900000-0000-7000-8000-000000000001"
  printf 'EMAIL_DIGEST_INTERVAL_SECS=%q\n' "3600"
  printf 'EMAIL_DIGEST_BASE_URL=%q\n' "https://digest.example.test"
  printf 'DEV_RETURN_RESET_TOKEN=%q\n' "false"
  printf 'UNRELATED_EMAIL_VALUE=%q\n' "must-not-load"
} >"$ENV_FILE"

BACKEND_ENV_FILE="$ENV_FILE"
load_email_config

[[ "$EMAIL_PROVIDER" == "smtp" ]]
[[ "$SMTP_HOST" == "smtp.example.test" ]]
[[ "$SMTP_CONNECT_HOST" == "192.0.2.25" ]]
[[ "$SMTP_PORT" == "587" ]]
[[ "$SMTP_SECURITY" == "starttls" ]]
[[ "$SMTP_CONNECT_ATTEMPTS" == "4" ]]
[[ "$SMTP_TIMEOUT_MS" == "9000" ]]
[[ "$SMTP_USER" == "relay-user" ]]
[[ "$SMTP_PASSWORD" == 'secret with spaces and $characters' ]]
[[ "$SMTP_FROM" == "Figmig <no-reply@example.test>" ]]
[[ "$SMTP_RETURN_PATH" == "bounces@example.test" ]]
[[ "$FIGMA_EXTERNAL_BASE_URL" == "https://app.example.test" ]]
[[ "$COMMENT_EMAIL_ENABLED" == "true" ]]
[[ "$COMMENT_EMAIL_GROUP_WINDOW_SECS" == "60" ]]
[[ "$COMMENT_EMAIL_POLL_INTERVAL_SECS" == "5" ]]
[[ "$COMMENT_EMAIL_CLAIM_LEASE_SECS" == "120" ]]
[[ "$COMMENT_EMAIL_RETRY_BASE_SECS" == "10" ]]
[[ "$COMMENT_EMAIL_RETRY_MAX_SECS" == "600" ]]
[[ "$COMMENT_EMAIL_RETENTION_DAYS" == "14" ]]
[[ "$COMMENT_EMAIL_EXPAND_LIMIT" == "100" ]]
[[ "$COMMENT_EMAIL_DISPATCH_LIMIT" == "10" ]]
[[ "$COMMENT_EMAIL_DOCUMENT_FILTER" == "01900000-0000-7000-8000-000000000001" ]]
[[ "$EMAIL_DIGEST_INTERVAL_SECS" == "3600" ]]
[[ "$EMAIL_DIGEST_BASE_URL" == "https://digest.example.test" ]]
[[ "$DEV_RETURN_RESET_TOKEN" == "false" ]]
[[ -z "${UNRELATED_EMAIL_VALUE+x}" ]]
[[ "$EMAIL_CONFIG_SOURCE" == "$ENV_FILE" ]]

first_fingerprint="$(compute_email_config_fingerprint)"
[[ "$first_fingerprint" =~ ^[0-9a-f]{64}$ ]]
[[ "$first_fingerprint" == "$(compute_email_config_fingerprint)" ]]

export SMTP_HOST="explicit.example.test"
load_email_config
[[ "$SMTP_HOST" == "explicit.example.test" ]]
[[ "$first_fingerprint" != "$(compute_email_config_fingerprint)" ]]

printf 'Email environment loading checks passed.\n'
