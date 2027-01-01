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

admin_keys=(
  FIGMA_ADMIN_USERNAME
  FIGMA_ADMIN_EMAIL
  FIGMA_ADMIN_PASSWORD_SHORT_HASH
  FIGMA_ADMIN_PASSWORD_LONG_HASH
  FIGMA_ADMIN_PASSWORD_HASH_HASH
  FIGMA_ADMIN_OTP_PEPPER
  FIGMA_ADMIN_TELEGRAM_BOT_TOKEN
  FIGMA_ADMIN_TELEGRAM_CHAT_ID
)

phone_login_keys=(
  SMSIR_ENABLED
  SMSIR_API_KEY
  SMSIR_TEMPLATE_ID
  SMSIR_CODE_PARAMETER
  PHONE_OTP_PEPPER
  DEV_RETURN_PHONE_OTP
)

for key in "${admin_keys[@]}" "${phone_login_keys[@]}"; do
  unset "$key"
done
unset UNRELATED_VALUE || true

short_hash='$argon2id$v=19$m=19456,t=2,p=1$short-salt$short-digest'
long_hash='$argon2id$v=19$m=19456,t=2,p=1$long-salt$long-digest'
hash_hash='$argon2id$v=19$m=19456,t=2,p=1$hash-salt$hash-digest'
pepper='pepper with spaces and $characters'

{
  printf 'FIGMA_ADMIN_USERNAME=%q\n' "owner"
  printf 'FIGMA_ADMIN_EMAIL=%q\n' "owner@example.com"
  printf 'FIGMA_ADMIN_PASSWORD_SHORT_HASH=%q\n' "$short_hash"
  printf 'FIGMA_ADMIN_PASSWORD_LONG_HASH=%q\n' "$long_hash"
  printf 'FIGMA_ADMIN_PASSWORD_HASH_HASH=%q\n' "$hash_hash"
  printf 'FIGMA_ADMIN_OTP_PEPPER=%q\n' "$pepper"
  printf 'FIGMA_ADMIN_TELEGRAM_BOT_TOKEN=%q\n' "123456:telegram_token"
  printf 'FIGMA_ADMIN_TELEGRAM_CHAT_ID=%q\n' "424242"
  printf 'SMSIR_ENABLED=%q\n' "true"
  printf 'SMSIR_API_KEY=%q\n' "test-smsir-key"
  printf 'SMSIR_TEMPLATE_ID=%q\n' "158816"
  printf 'SMSIR_CODE_PARAMETER=%q\n' "CODE"
  printf 'PHONE_OTP_PEPPER=%q\n' "phone pepper with spaces and \$characters"
  printf 'DEV_RETURN_PHONE_OTP=%q\n' "false"
  printf 'UNRELATED_VALUE=%q\n' "must-not-load"
} >"$ENV_FILE"

load_prefixed_env_file "$ENV_FILE" "FIGMA_ADMIN_"

[[ "$FIGMA_ADMIN_USERNAME" == "owner" ]]
[[ "$FIGMA_ADMIN_EMAIL" == "owner@example.com" ]]
[[ "$FIGMA_ADMIN_PASSWORD_SHORT_HASH" == "$short_hash" ]]
[[ "$FIGMA_ADMIN_PASSWORD_LONG_HASH" == "$long_hash" ]]
[[ "$FIGMA_ADMIN_PASSWORD_HASH_HASH" == "$hash_hash" ]]
[[ "$FIGMA_ADMIN_OTP_PEPPER" == "$pepper" ]]
[[ "$FIGMA_ADMIN_TELEGRAM_BOT_TOKEN" == "123456:telegram_token" ]]
[[ "$FIGMA_ADMIN_TELEGRAM_CHAT_ID" == "424242" ]]
[[ -z "${UNRELATED_VALUE+x}" ]]
admin_access_configured
first_fingerprint="$(compute_admin_config_fingerprint)"
[[ "$first_fingerprint" =~ ^[0-9a-f]{64}$ ]]
[[ "$first_fingerprint" == "$(compute_admin_config_fingerprint)" ]]

BACKEND_ENV_FILE="$ENV_FILE"
load_phone_login_config
[[ "$SMSIR_ENABLED" == "true" ]]
[[ "$SMSIR_API_KEY" == "test-smsir-key" ]]
[[ "$SMSIR_TEMPLATE_ID" == "158816" ]]
[[ "$SMSIR_CODE_PARAMETER" == "CODE" ]]
[[ "$PHONE_OTP_PEPPER" == 'phone pepper with spaces and $characters' ]]
[[ "$DEV_RETURN_PHONE_OTP" == "false" ]]
[[ -z "${UNRELATED_VALUE+x}" ]]
phone_fingerprint="$(compute_admin_config_fingerprint)"
[[ "$phone_fingerprint" =~ ^[0-9a-f]{64}$ ]]
[[ "$first_fingerprint" != "$phone_fingerprint" ]]

export FIGMA_ADMIN_USERNAME="explicit-owner"
load_prefixed_env_file "$ENV_FILE" "FIGMA_ADMIN_"
[[ "$FIGMA_ADMIN_USERNAME" == "explicit-owner" ]]
[[ "$phone_fingerprint" != "$(compute_admin_config_fingerprint)" ]]

printf 'Admin environment loading checks passed.\n'
