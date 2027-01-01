#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKEND_DIR="$ROOT_DIR/backend"
RUN_DIR="${FIGMA_RUN_DIR:-/tmp/figma-viewer-stack}"
STATE_DIR="$RUN_DIR/state"
CONFIG_FILE="${FIGMA_ADMIN_CONFIG_FILE:-$STATE_DIR/admin.env}"
FIGMA_CLI="$BACKEND_DIR/target/debug/figma-cli"

log() {
  printf '[admin-setup] %s\n' "$*"
}

die() {
  printf '[admin-setup] ERROR: %s\n' "$*" >&2
  exit 1
}

require_interactive_terminal() {
  [[ -t 0 && -t 1 ]] || die "interactive terminal required"
}

prompt_required() {
  local label="$1"
  local value=""
  while [[ -z "$value" ]]; do
    read -r -p "$label: " value
    value="${value//$'\r'/}"
    value="${value//$'\n'/}"
  done
  printf '%s' "$value"
}

prompt_hidden() {
  local label="$1"
  local value=""
  while [[ -z "$value" ]]; do
    read -r -s -p "$label: " value
    printf '\n' >&2
    value="${value//$'\r'/}"
    value="${value//$'\n'/}"
  done
  printf '%s' "$value"
}

shell_assignment() {
  local key="$1"
  local value="$2"
  printf '%s=%q\n' "$key" "$value"
}

temporary_file=""

cleanup() {
  if [[ -n "$temporary_file" && -e "$temporary_file" ]]; then
    rm -f "$temporary_file"
  fi
}

trap cleanup EXIT

ensure_cli() {
  if [[ -x "$FIGMA_CLI" && "$FIGMA_CLI" -nt "$BACKEND_DIR/crates/figma-cli/src/main.rs" ]]; then
    return
  fi
  command -v cargo >/dev/null 2>&1 || die "cargo is required to build figma-cli"
  log "building figma-cli"
  (
    cd "$BACKEND_DIR"
    cargo build -p figma-cli
  )
}

generate_pepper() {
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex 32
  else
    python3 - <<'PY'
import secrets
print(secrets.token_hex(32))
PY
  fi
}

validate_telegram() {
  local api_base="$1"
  local bot_token="$2"
  local chat_id="$3"
  TELEGRAM_API_BASE="$api_base" \
  TELEGRAM_BOT_TOKEN="$bot_token" \
  TELEGRAM_CHAT_ID="$chat_id" \
  python3 - <<'PY'
import json
import os
import sys
import urllib.error
import urllib.request

base = os.environ["TELEGRAM_API_BASE"].rstrip("/")
token = os.environ["TELEGRAM_BOT_TOKEN"]
chat_id = os.environ["TELEGRAM_CHAT_ID"]
url = f"{base}/bot{token}/sendMessage"
payload = json.dumps({
    "chat_id": chat_id,
    "text": "Figmig admin two-factor authentication is configured.",
    "disable_web_page_preview": True,
}).encode()
request = urllib.request.Request(
    url,
    data=payload,
    headers={"Content-Type": "application/json"},
    method="POST",
)
try:
    with urllib.request.urlopen(request, timeout=10) as response:
        body = json.load(response)
except (urllib.error.URLError, urllib.error.HTTPError, TimeoutError, ValueError) as error:
    print(f"Telegram validation failed: {error}", file=sys.stderr)
    raise SystemExit(1)
if not body.get("ok"):
    print(f"Telegram rejected the message: {body.get('description', 'unknown error')}", file=sys.stderr)
    raise SystemExit(1)
PY
}

main() {
  require_interactive_terminal
  ensure_cli

  printf '\nProduct-admin credential setup\n'
  printf 'The three plaintext secrets are prompted securely and never written to disk.\n\n'

  local username
  local email
  local password_short_hash
  local password_long_hash
  local password_hash_hash
  local bot_token
  local chat_id
  local telegram_api_base
  local otp_pepper

  username="$(prompt_required "Admin username")"
  email="$(prompt_required "Admin email")"
  [[ "$email" == *@* ]] || die "admin email must look like an email address"

  password_short_hash="$(
    cd "$BACKEND_DIR"
    "$FIGMA_CLI" hash-secret --label "password short" --min-length 8
  )"
  password_long_hash="$(
    cd "$BACKEND_DIR"
    "$FIGMA_CLI" hash-secret --label "password long" --min-length 16
  )"
  password_hash_hash="$(
    cd "$BACKEND_DIR"
    "$FIGMA_CLI" hash-secret --label "password hash secret" --min-length 16
  )"

  printf '\nCreate a bot with @BotFather, open the bot chat, and send /start first.\n'
  bot_token="$(prompt_hidden "Telegram bot token")"
  chat_id="$(prompt_required "Telegram private chat ID")"
  [[ "$chat_id" =~ ^[1-9][0-9]*$ ]] \
    || die "Telegram private chat ID must be a positive numeric user chat ID"
  read -r -p "Telegram API base [https://api.telegram.org]: " telegram_api_base
  telegram_api_base="${telegram_api_base:-https://api.telegram.org}"

  log "sending a Telegram verification message"
  validate_telegram "$telegram_api_base" "$bot_token" "$chat_id" \
    || die "Telegram setup is not usable; confirm /start, bot token, chat ID, and network access"

  otp_pepper="$(generate_pepper)"
  mkdir -p "$(dirname "$CONFIG_FILE")"
  temporary_file="$(mktemp "${CONFIG_FILE}.tmp.XXXXXX")"
  {
    shell_assignment FIGMA_ADMIN_USERNAME "$username"
    shell_assignment FIGMA_ADMIN_EMAIL "$email"
    shell_assignment FIGMA_ADMIN_PASSWORD_SHORT_HASH "$password_short_hash"
    shell_assignment FIGMA_ADMIN_PASSWORD_LONG_HASH "$password_long_hash"
    shell_assignment FIGMA_ADMIN_PASSWORD_HASH_HASH "$password_hash_hash"
    shell_assignment FIGMA_ADMIN_OTP_PEPPER "$otp_pepper"
    shell_assignment FIGMA_ADMIN_TELEGRAM_BOT_TOKEN "$bot_token"
    shell_assignment FIGMA_ADMIN_TELEGRAM_CHAT_ID "$chat_id"
    shell_assignment FIGMA_ADMIN_TELEGRAM_API_BASE "$telegram_api_base"
    shell_assignment FIGMA_ADMIN_OTP_TTL_SEC "300"
    shell_assignment FIGMA_ADMIN_OTP_RESEND_SEC "45"
    shell_assignment FIGMA_ADMIN_SESSION_TTL_SEC "28800"
  } >"$temporary_file"
  chmod 600 "$temporary_file"
  mv "$temporary_file" "$CONFIG_FILE"
  temporary_file=""
  chmod 600 "$CONFIG_FILE"

  printf '\n'
  log "admin access configured at $CONFIG_FILE"
  log "restart figma-api or run ./start_all.sh"
}

main "$@"
