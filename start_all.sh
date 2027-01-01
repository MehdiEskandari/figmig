#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$ROOT_DIR/backend"
BACKEND_ENV_FILE="${FIGMA_BACKEND_ENV_FILE:-$BACKEND_DIR/.env}"
RUN_DIR="${FIGMA_RUN_DIR:-/tmp/figma-viewer-stack}"
LOG_DIR="$RUN_DIR/logs"
PID_DIR="$RUN_DIR/pids"
STATE_DIR="$RUN_DIR/state"
RUNTIME_BIN_DIR="$RUN_DIR/bin"
ADMIN_CONFIG_FILE="${FIGMA_ADMIN_CONFIG_FILE:-$STATE_DIR/admin.env}"
ADMIN_CONFIG_FINGERPRINT_FILE="${FIGMA_ADMIN_CONFIG_FINGERPRINT_FILE:-$STATE_DIR/admin-config.sha256}"
EMAIL_CONFIG_FINGERPRINT_FILE="${FIGMA_EMAIL_CONFIG_FINGERPRINT_FILE:-$STATE_DIR/email-config.sha256}"
BACKEND_BUILD_FINGERPRINT_FILE="${FIGMA_BACKEND_BUILD_FINGERPRINT_FILE:-$STATE_DIR/backend-build.sha256}"
PARITY_OPS_STATE_DIR="${FIGMA_PARITY_OPS_STATE_DIR:-$STATE_DIR/parity-ops}"
PARITY_OPS_REPORT_PATH="${FIGMA_PARITY_OPS_REPORT_PATH:-$ROOT_DIR/docs/operations/parity-ops-progress.md}"

PATH="/opt/homebrew/opt/node@24/bin:/opt/homebrew/opt/python@3.13/libexec/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"

DATABASE_URL="${DATABASE_URL:-postgres://figma:figma@127.0.0.1:5432/figma}"
REDIS_URL="${REDIS_URL:-redis://127.0.0.1:6379}"
NATS_URL="${NATS_URL:-nats://127.0.0.1:4222}"
S3_ENDPOINT="${S3_ENDPOINT:-http://127.0.0.1:9000}"
S3_REGION="${S3_REGION:-us-east-1}"
AWS_ACCESS_KEY_ID="${AWS_ACCESS_KEY_ID:-figma}"
AWS_SECRET_ACCESS_KEY="${AWS_SECRET_ACCESS_KEY:-figmadev123}"
S3_BUCKET_DOCS="${S3_BUCKET_DOCS:-figma-docs}"
S3_BUCKET_EXPORTS="${S3_BUCKET_EXPORTS:-figma-exports}"
S3_BUCKET_IMPORTS="${S3_BUCKET_IMPORTS:-figma-imports}"

mkdir -p "$LOG_DIR" "$PID_DIR" "$STATE_DIR" "$RUNTIME_BIN_DIR"

BACKEND_REBUILT=0
BACKEND_SOURCE_FINGERPRINT=""
ADMIN_CONFIG_SOURCE="environment"
ADMIN_CONFIG_FINGERPRINT=""
EMAIL_CONFIG_SOURCE="environment"
EMAIL_CONFIG_FINGERPRINT=""

log() {
  printf '[figma-stack] %s\n' "$*"
}

die() {
  printf '[figma-stack] ERROR: %s\n' "$*" >&2
  exit 1
}

have_command() {
  command -v "$1" >/dev/null 2>&1
}

compute_backend_source_fingerprint() {
  python3 - "$BACKEND_DIR" <<'PY'
import hashlib
import sys
from pathlib import Path

root = Path(sys.argv[1]).resolve()
digest = hashlib.sha256()
paths = []

for path in root.rglob("*"):
    if not path.is_file():
        continue
    relative = path.relative_to(root)
    if relative.parts[0] in {"target", "secrets"}:
        continue
    if (
        path.name in {"Cargo.toml", "Cargo.lock"}
        or path.suffix in {".rs", ".sql"}
        or relative.parts[0] == ".sqlx"
    ):
        paths.append((relative.as_posix(), path))

for relative, path in sorted(paths):
    digest.update(relative.encode("utf-8"))
    digest.update(b"\0")
    digest.update(path.read_bytes())
    digest.update(b"\0")

print(digest.hexdigest())
PY
}

persist_backend_source_fingerprint() {
  [[ -n "$BACKEND_SOURCE_FINGERPRINT" ]] || return 0
  local temporary_path="$BACKEND_BUILD_FINGERPRINT_FILE.tmp.$$"
  printf '%s\n' "$BACKEND_SOURCE_FINGERPRINT" >"$temporary_path"
  mv -f "$temporary_path" "$BACKEND_BUILD_FINGERPRINT_FILE"
}

load_prefixed_env_file() {
  local env_file="$1"
  local prefix="$2"
  local assignments
  assignments="$(
    python3 - "$env_file" "$prefix" <<'PY'
import ast
import os
import re
import shlex
import sys
from pathlib import Path

path = Path(sys.argv[1])
prefix = sys.argv[2]
key_pattern = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")

for raw_line in path.read_text().splitlines():
    line = raw_line.strip()
    if not line or line.startswith("#"):
        continue
    if line.startswith("export "):
        line = line[7:].lstrip()
    if "=" not in line:
        continue
    key, value = line.split("=", 1)
    key = key.strip()
    if not key_pattern.fullmatch(key) or not key.startswith(prefix) or key in os.environ:
        continue
    value = value.strip()
    if len(value) >= 2 and value[0] == value[-1] and value[0] in {"'", '"'}:
        try:
            value = ast.literal_eval(value)
        except (SyntaxError, ValueError):
            raise SystemExit(f"invalid quoted value for {key} in {path}")
    else:
        inline_comment = re.search(r"\s+#", value)
        if inline_comment:
            value = value[:inline_comment.start()].rstrip()
        if value:
            try:
                parts = shlex.split(value, posix=True)
            except ValueError as error:
                raise SystemExit(f"invalid value for {key} in {path}: {error}")
            if len(parts) != 1:
                raise SystemExit(f"value for {key} in {path} must be one shell word")
            value = parts[0]
    print(f"export {key}={shlex.quote(value)}")
PY
  )" || return 1
  eval "$assignments"
}

port_listening() {
  lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1
}

wait_for_port() {
  local service_name="$1"
  local port_number="$2"
  local timeout_seconds="${3:-20}"

  for ((attempt = 1; attempt <= timeout_seconds; attempt++)); do
    if port_listening "$port_number"; then
      return 0
    fi
    sleep 1
  done

  log "$service_name did not open port $port_number in ${timeout_seconds}s"
  return 1
}

wait_for_http() {
  local service_name="$1"
  local url="$2"
  local timeout_seconds="${3:-30}"

  for ((attempt = 1; attempt <= timeout_seconds; attempt++)); do
    if curl -fsS --max-time 2 "$url" >/dev/null 2>&1; then
      return 0
    fi
    sleep 1
  done

  log "$service_name did not become healthy at $url in ${timeout_seconds}s"
  return 1
}

stop_pid() {
  local service_name="$1"
  local pid="$2"

  if [[ -z "$pid" ]] || ! kill -0 "$pid" 2>/dev/null; then
    return 0
  fi

  log "stopping $service_name pid=$pid"
  kill "$pid" 2>/dev/null || true
  for _ in {1..15}; do
    if ! kill -0 "$pid" 2>/dev/null; then
      return 0
    fi
    sleep 1
  done

  if kill -0 "$pid" 2>/dev/null; then
    log "force stopping $service_name pid=$pid"
    kill -9 "$pid" 2>/dev/null || true
  fi
}

stop_service() {
  local service_name="$1"
  local port_number="$2"
  local pid_file="$PID_DIR/$service_name.pid"
  local stopped=0

  if [[ -f "$pid_file" ]]; then
    local pid
    pid="$(cat "$pid_file" 2>/dev/null || true)"
    if [[ -n "$pid" ]]; then
      stop_pid "$service_name" "$pid"
      stopped=1
    fi
  fi

  if port_listening "$port_number"; then
    local pids
    pids="$(lsof -nP -tiTCP:"$port_number" -sTCP:LISTEN 2>/dev/null || true)"
    local pid
    for pid in $pids; do
      local command_line
      command_line="$(ps -p "$pid" -o command= 2>/dev/null || true)"
      if [[ "$command_line" == *"target/debug/$service_name"* || "$command_line" == *"/$service_name"* ]]; then
        stop_pid "$service_name" "$pid"
        stopped=1
      else
        log "$service_name port :$port_number is held by another process; leaving pid=$pid alone"
      fi
    done
  fi

  if [[ "$stopped" == "1" ]]; then
    rm -f "$pid_file"
  fi
}

restart_backend_services_after_rebuild() {
  if [[ "$BACKEND_REBUILT" != "1" ]]; then
    return 0
  fi

  log "restarting backend services after rebuild"
  stop_service figma-api 8080
  stop_service figma-realtime 8081
  stop_service figma-worker 8082
  stop_service figma-converter 8083
}

start_background() {
  local service_name="$1"
  local port_number="$2"
  local working_dir="$3"
  shift 3

  if port_listening "$port_number"; then
    log "$service_name already listening on :$port_number"
    return 0
  fi

  log "starting $service_name on :$port_number"
  (
    cd "$working_dir"
    nohup "$@" >"$LOG_DIR/$service_name.log" 2>&1 &
    printf '%s\n' "$!" >"$PID_DIR/$service_name.pid"
  )

  # A freshly linked macOS Rust binary can spend more than 25 seconds in its
  # first launch/signature scan even though subsequent starts are immediate.
  # Keep the budget configurable, but long enough to avoid a false cold-start
  # failure that exits the launcher while the service is still initializing.
  local startup_timeout_seconds="${FIGMA_STARTUP_TIMEOUT_SECONDS:-60}"
  if ! [[ "$startup_timeout_seconds" =~ ^[1-9][0-9]*$ ]]; then
    die "FIGMA_STARTUP_TIMEOUT_SECONDS must be a positive integer"
  fi
  if ! wait_for_port "$service_name" "$port_number" "$startup_timeout_seconds"; then
    tail -n 80 "$LOG_DIR/$service_name.log" >&2 || true
    return 1
  fi
}

ensure_backend_binaries() {
  local missing_binary=0
  local build_reason=""
  local previous_fingerprint=""
  for binary_name in figma-api figma-realtime figma-worker figma-converter figma-cli; do
    if [[ ! -x "$BACKEND_DIR/target/debug/$binary_name" ]]; then
      missing_binary=1
    fi
  done

  BACKEND_SOURCE_FINGERPRINT="$(compute_backend_source_fingerprint)" \
    || die "could not fingerprint backend build inputs"
  if [[ -s "$BACKEND_BUILD_FINGERPRINT_FILE" ]]; then
    previous_fingerprint="$(tr -d '\n\r\t ' <"$BACKEND_BUILD_FINGERPRINT_FILE")"
  fi

  if [[ -n "${FIGMA_FORCE_BACKEND_BUILD:-}" ]]; then
    build_reason="forced by FIGMA_FORCE_BACKEND_BUILD"
  elif [[ "$missing_binary" != "0" ]]; then
    build_reason="missing backend binaries"
  elif [[ "$previous_fingerprint" != "$BACKEND_SOURCE_FINGERPRINT" ]]; then
    build_reason="backend build inputs changed"
  fi

  if [[ -z "$build_reason" ]]; then
    return 0
  fi

  have_command cargo || die "backend binaries are missing and cargo is not on PATH"
  if [[ "$(uname -s)" == "Darwin" && -d "$BACKEND_DIR/target" && ! -L "$BACKEND_DIR/target" ]]; then
    # A worktree downloaded through Chrome can leave Cargo's cached build
    # scripts quarantined. Gatekeeper evaluates each dependency build script as
    # a distinct executable, so approving one path in Privacy & Security does
    # not prevent the next dependency from showing the same prompt. This
    # directory contains generated local artifacts only; clear the inherited
    # download marker before Cargo executes any of them.
    xattr -dr com.apple.quarantine "$BACKEND_DIR/target" 2>/dev/null || true
  fi
  log "building backend binaries ($build_reason)"
  (
    cd "$BACKEND_DIR"
    env DATABASE_URL="$DATABASE_URL" cargo build -p figma-api -p figma-realtime -p figma-worker -p figma-converter -p figma-cli
  )
  persist_backend_source_fingerprint
  BACKEND_REBUILT=1
}

stage_backend_binaries() {
  local binary_name
  for binary_name in figma-api figma-realtime figma-worker figma-converter figma-cli; do
    local source_path="$BACKEND_DIR/target/debug/$binary_name"
    local runtime_path="$RUNTIME_BIN_DIR/$binary_name"
    if [[ ! -x "$runtime_path" || "$source_path" -nt "$runtime_path" ]]; then
      log "staging $binary_name runtime binary"
      if [[ "$(uname -s)" == "Darwin" ]]; then
        # Downloaded worktrees can mark Cargo outputs with Gatekeeper xattrs.
        # Do not copy those attributes onto the local runtime binary: macOS can
        # otherwise leave an otherwise-valid ad-hoc binary frozen at dyld.
        cp -X -f "$source_path" "$runtime_path"
      else
        cp -f "$source_path" "$runtime_path"
      fi
      chmod +x "$runtime_path"
    fi
    # `cp -X` avoids copying extended attributes onto a new file, but an
    # existing destination can retain its quarantine attribute when `-f`
    # overwrites it in place. A quarantined ad-hoc Rust binary may then hang
    # in Gatekeeper or be killed before `main` runs. The runtime copy is a
    # locally built artifact, so clear only that inherited download marker.
    # Run this on every launch so a prior failed staging attempt self-recovers.
    if [[ "$(uname -s)" == "Darwin" ]]; then
      xattr -d com.apple.quarantine "$runtime_path" 2>/dev/null || true
    fi
  done
}

ensure_jwt_keys() {
  if [[ -f "$BACKEND_DIR/secrets/jwt_private.pem" && -f "$BACKEND_DIR/secrets/jwt_public.pem" ]]; then
    return 0
  fi

  log "generating local JWT keys"
  mkdir -p "$BACKEND_DIR/secrets"
  (
    cd "$BACKEND_DIR"
    "$RUNTIME_BIN_DIR/figma-cli" generate-jwt-keys
  )
}

admin_access_configured() {
  if [[ -n "${FIGMA_ADMIN_USERNAME:-}" \
    && -n "${FIGMA_ADMIN_EMAIL:-}" \
    && -n "${FIGMA_ADMIN_PASSWORD_SHORT_HASH:-}" \
    && -n "${FIGMA_ADMIN_PASSWORD_LONG_HASH:-}" \
    && -n "${FIGMA_ADMIN_PASSWORD_HASH_HASH:-}" \
    && -n "${FIGMA_ADMIN_OTP_PEPPER:-}" \
    && -n "${FIGMA_ADMIN_TELEGRAM_BOT_TOKEN:-}" \
    && -n "${FIGMA_ADMIN_TELEGRAM_CHAT_ID:-}" ]]; then
    return 0
  fi
  return 1
}

load_admin_access_config() {
  if admin_access_configured; then
    ADMIN_CONFIG_SOURCE="environment"
    return 0
  fi

  if [[ -s "$BACKEND_ENV_FILE" ]]; then
    log "loading product-admin variables from $BACKEND_ENV_FILE"
    load_prefixed_env_file "$BACKEND_ENV_FILE" "FIGMA_ADMIN_" \
      || die "could not parse product-admin variables from $BACKEND_ENV_FILE"
  fi

  if admin_access_configured; then
    ADMIN_CONFIG_SOURCE="$BACKEND_ENV_FILE"
    return 0
  fi

  if [[ -s "$ADMIN_CONFIG_FILE" ]]; then
    log "loading product-admin access from $ADMIN_CONFIG_FILE"
    chmod 600 "$ADMIN_CONFIG_FILE" \
      || die "could not protect product-admin access file at $ADMIN_CONFIG_FILE"
    load_prefixed_env_file "$ADMIN_CONFIG_FILE" "FIGMA_ADMIN_" \
      || die "could not parse product-admin access file at $ADMIN_CONFIG_FILE"
    admin_access_configured \
      || die "product-admin access file is incomplete; rerun ./scripts/setup_admin_access.sh"
    ADMIN_CONFIG_SOURCE="$ADMIN_CONFIG_FILE"
    return 0
  fi

  ADMIN_CONFIG_SOURCE="not configured"
  log "product-admin login is not configured; run ./scripts/setup_admin_access.sh"
}

load_phone_login_config() {
  if [[ ! -s "$BACKEND_ENV_FILE" ]]; then
    return 0
  fi

  log "loading phone-login variables from $BACKEND_ENV_FILE"
  load_prefixed_env_file "$BACKEND_ENV_FILE" "SMSIR_" \
    || die "could not parse SMS.ir variables from $BACKEND_ENV_FILE"
  load_prefixed_env_file "$BACKEND_ENV_FILE" "PHONE_OTP_" \
    || die "could not parse phone OTP variables from $BACKEND_ENV_FILE"
  load_prefixed_env_file "$BACKEND_ENV_FILE" "DEV_RETURN_PHONE_OTP" \
    || die "could not parse phone OTP development mode from $BACKEND_ENV_FILE"
}

load_email_config() {
  if [[ ! -s "$BACKEND_ENV_FILE" ]]; then
    return 0
  fi

  log "loading transactional-email variables from $BACKEND_ENV_FILE"
  load_prefixed_env_file "$BACKEND_ENV_FILE" "EMAIL_PROVIDER" \
    || die "could not parse email provider from $BACKEND_ENV_FILE"
  load_prefixed_env_file "$BACKEND_ENV_FILE" "SMTP_" \
    || die "could not parse SMTP variables from $BACKEND_ENV_FILE"
  load_prefixed_env_file "$BACKEND_ENV_FILE" "SENDGRID_" \
    || die "could not parse SendGrid variables from $BACKEND_ENV_FILE"
  load_prefixed_env_file "$BACKEND_ENV_FILE" "FIGMA_EXTERNAL_BASE_URL" \
    || die "could not parse external application URL from $BACKEND_ENV_FILE"
  load_prefixed_env_file "$BACKEND_ENV_FILE" "COMMENT_EMAIL_" \
    || die "could not parse comment-email variables from $BACKEND_ENV_FILE"
  load_prefixed_env_file "$BACKEND_ENV_FILE" "EMAIL_DIGEST_" \
    || die "could not parse email-digest variables from $BACKEND_ENV_FILE"
  load_prefixed_env_file "$BACKEND_ENV_FILE" "DEV_RETURN_RESET_TOKEN" \
    || die "could not parse password-reset development mode from $BACKEND_ENV_FILE"
  EMAIL_CONFIG_SOURCE="$BACKEND_ENV_FILE"
}

compute_admin_config_fingerprint() {
  python3 - <<'PY'
import hashlib
import os

defaults = {
    "FIGMA_ADMIN_TELEGRAM_API_BASE": "https://api.telegram.org",
    "FIGMA_ADMIN_OTP_TTL_SEC": "300",
    "FIGMA_ADMIN_OTP_RESEND_SEC": "45",
    "FIGMA_ADMIN_SESSION_TTL_SEC": "28800",
}
keys = (
    "FIGMA_ADMIN_USERNAME",
    "FIGMA_ADMIN_EMAIL",
    "FIGMA_ADMIN_PASSWORD_SHORT_HASH",
    "FIGMA_ADMIN_PASSWORD_LONG_HASH",
    "FIGMA_ADMIN_PASSWORD_HASH_HASH",
    "FIGMA_ADMIN_OTP_PEPPER",
    "FIGMA_ADMIN_TELEGRAM_BOT_TOKEN",
    "FIGMA_ADMIN_TELEGRAM_CHAT_ID",
    "FIGMA_ADMIN_TELEGRAM_API_BASE",
    "FIGMA_ADMIN_OTP_TTL_SEC",
    "FIGMA_ADMIN_OTP_RESEND_SEC",
    "FIGMA_ADMIN_SESSION_TTL_SEC",
    "SMSIR_ENABLED",
    "SMSIR_API_KEY",
    "SMSIR_TEMPLATE_ID",
    "SMSIR_CODE_PARAMETER",
    "SMSIR_BASE_URL",
    "SMSIR_TIMEOUT_MS",
    "PHONE_OTP_TTL_SECONDS",
    "PHONE_OTP_RESEND_SECONDS",
    "PHONE_OTP_MAX_ATTEMPTS",
    "PHONE_OTP_PEPPER",
    "DEV_RETURN_PHONE_OTP",
)

digest = hashlib.sha256()
for key in keys:
    value = os.environ.get(key, defaults.get(key, ""))
    digest.update(key.encode())
    digest.update(b"\0")
    digest.update(value.encode())
    digest.update(b"\0")
print(digest.hexdigest())
PY
}

restart_api_after_admin_config_change() {
  ADMIN_CONFIG_FINGERPRINT="$(compute_admin_config_fingerprint)"
  local previous_fingerprint=""
  if [[ -s "$ADMIN_CONFIG_FINGERPRINT_FILE" ]]; then
    previous_fingerprint="$(tr -d '\n\r\t ' <"$ADMIN_CONFIG_FINGERPRINT_FILE")"
  fi
  if [[ "$previous_fingerprint" == "$ADMIN_CONFIG_FINGERPRINT" ]]; then
    return 0
  fi
  if port_listening 8080; then
    log "restarting figma-api because product-admin configuration changed"
    stop_service figma-api 8080
  fi
  if port_listening 8080; then
    die "figma-api on :8080 could not be restarted with the current product-admin configuration"
  fi
}

persist_admin_config_fingerprint() {
  [[ -n "$ADMIN_CONFIG_FINGERPRINT" ]] || return 0
  local temporary_path="$ADMIN_CONFIG_FINGERPRINT_FILE.tmp.$$"
  printf '%s\n' "$ADMIN_CONFIG_FINGERPRINT" >"$temporary_path"
  chmod 600 "$temporary_path" || true
  mv -f "$temporary_path" "$ADMIN_CONFIG_FINGERPRINT_FILE"
}

compute_email_config_fingerprint() {
  python3 - <<'PY'
import hashlib
import os

defaults = {
    "EMAIL_PROVIDER": "log",
    "SMTP_PORT": "587",
    "SMTP_SECURITY": "auto",
    "SMTP_CONNECT_ATTEMPTS": "3",
    "COMMENT_EMAIL_ENABLED": "true",
    "COMMENT_EMAIL_GROUP_WINDOW_SECS": "1800",
    "COMMENT_EMAIL_POLL_INTERVAL_SECS": "30",
    "EMAIL_DIGEST_INTERVAL_SECS": "86400",
}
keys = (
    "EMAIL_PROVIDER",
    "SMTP_HOST",
    "SMTP_CONNECT_HOST",
    "SMTP_PORT",
    "SMTP_SECURITY",
    "SMTP_CONNECT_ATTEMPTS",
    "SMTP_TIMEOUT_MS",
    "SMTP_USER",
    "SMTP_PASSWORD",
    "SMTP_FROM",
    "SMTP_RETURN_PATH",
    "SENDGRID_API_KEY",
    "SENDGRID_FROM",
    "FIGMA_EXTERNAL_BASE_URL",
    "COMMENT_EMAIL_ENABLED",
    "COMMENT_EMAIL_GROUP_WINDOW_SECS",
    "COMMENT_EMAIL_POLL_INTERVAL_SECS",
    "COMMENT_EMAIL_CLAIM_LEASE_SECS",
    "COMMENT_EMAIL_RETRY_BASE_SECS",
    "COMMENT_EMAIL_RETRY_MAX_SECS",
    "COMMENT_EMAIL_RETENTION_DAYS",
    "COMMENT_EMAIL_EXPAND_LIMIT",
    "COMMENT_EMAIL_DISPATCH_LIMIT",
    "COMMENT_EMAIL_DOCUMENT_FILTER",
    "EMAIL_DIGEST_INTERVAL_SECS",
    "EMAIL_DIGEST_BASE_URL",
    "DEV_RETURN_RESET_TOKEN",
)

digest = hashlib.sha256()
for key in keys:
    value = os.environ.get(key, defaults.get(key, ""))
    digest.update(key.encode())
    digest.update(b"\0")
    digest.update(value.encode())
    digest.update(b"\0")
print(digest.hexdigest())
PY
}

restart_email_services_after_config_change() {
  EMAIL_CONFIG_FINGERPRINT="$(compute_email_config_fingerprint)"
  local previous_fingerprint=""
  if [[ -s "$EMAIL_CONFIG_FINGERPRINT_FILE" ]]; then
    previous_fingerprint="$(tr -d '\n\r\t ' <"$EMAIL_CONFIG_FINGERPRINT_FILE")"
  fi
  if [[ "$previous_fingerprint" == "$EMAIL_CONFIG_FINGERPRINT" ]]; then
    return 0
  fi

  if port_listening 8080; then
    log "restarting figma-api because transactional-email configuration changed"
    stop_service figma-api 8080
  fi
  if port_listening 8081; then
    log "restarting figma-realtime because transactional-email configuration changed"
    stop_service figma-realtime 8081
  fi
  if port_listening 8080 || port_listening 8081; then
    die "email-capable backend services could not be restarted with the current transactional-email configuration"
  fi
}

persist_email_config_fingerprint() {
  [[ -n "$EMAIL_CONFIG_FINGERPRINT" ]] || return 0
  local temporary_path="$EMAIL_CONFIG_FINGERPRINT_FILE.tmp.$$"
  printf '%s\n' "$EMAIL_CONFIG_FINGERPRINT" >"$temporary_path"
  chmod 600 "$temporary_path" || true
  mv -f "$temporary_path" "$EMAIL_CONFIG_FINGERPRINT_FILE"
}

start_postgres() {
  if port_listening 5432; then
    log "postgres already listening on :5432"
    return 0
  fi

  have_command pg_ctl || die "postgres is not listening and pg_ctl is not on PATH"
  have_command initdb || die "postgres is not initialized and initdb is not on PATH"

  local pg_data_dir="$STATE_DIR/postgres"
  mkdir -p "$pg_data_dir"
  if [[ ! -f "$pg_data_dir/PG_VERSION" ]]; then
    log "initializing local postgres data at $pg_data_dir"
    initdb -D "$pg_data_dir" -U figma --auth=trust --encoding=UTF8 >>"$LOG_DIR/postgres.log" 2>&1
  fi

  log "starting postgres on :5432"
  pg_ctl -D "$pg_data_dir" -l "$LOG_DIR/postgres.log" -o "-h 127.0.0.1 -p 5432" -w start
  wait_for_port postgres 5432 20
  if have_command createdb; then
    createdb -h 127.0.0.1 -p 5432 -U figma figma >/dev/null 2>&1 || true
  fi
}

start_redis() {
  mkdir -p "$STATE_DIR/redis"
  start_background redis 6379 "$ROOT_DIR" \
    redis-server --port 6379 --dir "$STATE_DIR/redis" --appendonly yes --save ""
}

start_nats() {
  mkdir -p "$STATE_DIR/nats"
  start_background nats 4222 "$ROOT_DIR" \
    nats-server -js -m 8222 -sd "$STATE_DIR/nats"
}

start_minio() {
  have_command minio || die "minio is not on PATH"
  mkdir -p "$STATE_DIR/minio"
  start_background minio 9000 "$ROOT_DIR" \
    env MINIO_ROOT_USER=figma MINIO_ROOT_PASSWORD=figmadev123 \
    minio server "$STATE_DIR/minio" --address 127.0.0.1:9000 --console-address 127.0.0.1:9001
  wait_for_http minio "$S3_ENDPOINT/minio/health/live" 30
}

run_migrations() {
  if [[ "${FIGMA_SKIP_MIGRATIONS:-0}" == "1" ]]; then
    log "skipping migrations because FIGMA_SKIP_MIGRATIONS=1"
    return 0
  fi

  log "applying backend migrations"
  (
    cd "$BACKEND_DIR"
    env DATABASE_URL="$DATABASE_URL" "$RUNTIME_BIN_DIR/figma-cli" migrate
  ) >"$LOG_DIR/migrate.log" 2>&1 || {
    tail -n 80 "$LOG_DIR/migrate.log" >&2 || true
    die "migrations failed"
  }
}

start_backend_services() {
  local common_env=(
    RUST_LOG="${RUST_LOG:-info}"
    RUST_BACKTRACE="${RUST_BACKTRACE:-1}"
    DATABASE_URL="$DATABASE_URL"
    REDIS_URL="$REDIS_URL"
    NATS_URL="$NATS_URL"
  )
  local admin_env=(
    FIGMA_ADMIN_USERNAME="${FIGMA_ADMIN_USERNAME:-}"
    FIGMA_ADMIN_EMAIL="${FIGMA_ADMIN_EMAIL:-}"
    FIGMA_ADMIN_PASSWORD_SHORT_HASH="${FIGMA_ADMIN_PASSWORD_SHORT_HASH:-}"
    FIGMA_ADMIN_PASSWORD_LONG_HASH="${FIGMA_ADMIN_PASSWORD_LONG_HASH:-}"
    FIGMA_ADMIN_PASSWORD_HASH_HASH="${FIGMA_ADMIN_PASSWORD_HASH_HASH:-}"
    FIGMA_ADMIN_OTP_PEPPER="${FIGMA_ADMIN_OTP_PEPPER:-}"
    FIGMA_ADMIN_TELEGRAM_BOT_TOKEN="${FIGMA_ADMIN_TELEGRAM_BOT_TOKEN:-}"
    FIGMA_ADMIN_TELEGRAM_CHAT_ID="${FIGMA_ADMIN_TELEGRAM_CHAT_ID:-}"
    FIGMA_ADMIN_TELEGRAM_API_BASE="${FIGMA_ADMIN_TELEGRAM_API_BASE:-https://api.telegram.org}"
    FIGMA_ADMIN_OTP_TTL_SEC="${FIGMA_ADMIN_OTP_TTL_SEC:-300}"
    FIGMA_ADMIN_OTP_RESEND_SEC="${FIGMA_ADMIN_OTP_RESEND_SEC:-45}"
    FIGMA_ADMIN_SESSION_TTL_SEC="${FIGMA_ADMIN_SESSION_TTL_SEC:-28800}"
  )
  local jwt_env=(
    JWT_PRIVATE_KEY_PATH="./secrets/jwt_private.pem"
    JWT_PUBLIC_KEY_PATH="./secrets/jwt_public.pem"
    JWT_ISSUER="${JWT_ISSUER:-figma-api.local}"
    JWT_AUDIENCE_API="${JWT_AUDIENCE_API:-figma-api}"
    JWT_AUDIENCE_REALTIME="${JWT_AUDIENCE_REALTIME:-realtime}"
  )
  local s3_env=(
    S3_ENDPOINT="$S3_ENDPOINT"
    S3_REGION="$S3_REGION"
    S3_FORCE_PATH_STYLE="${S3_FORCE_PATH_STYLE:-true}"
    AWS_ACCESS_KEY_ID="$AWS_ACCESS_KEY_ID"
    AWS_SECRET_ACCESS_KEY="$AWS_SECRET_ACCESS_KEY"
    S3_BUCKET_DOCS="$S3_BUCKET_DOCS"
    S3_BUCKET_EXPORTS="$S3_BUCKET_EXPORTS"
    S3_BUCKET_IMPORTS="$S3_BUCKET_IMPORTS"
  )
  local email_env=(
    EMAIL_PROVIDER="${EMAIL_PROVIDER:-log}"
    SMTP_HOST="${SMTP_HOST:-}"
    SMTP_CONNECT_HOST="${SMTP_CONNECT_HOST:-}"
    SMTP_PORT="${SMTP_PORT:-587}"
    SMTP_SECURITY="${SMTP_SECURITY:-auto}"
    SMTP_CONNECT_ATTEMPTS="${SMTP_CONNECT_ATTEMPTS:-3}"
    SMTP_TIMEOUT_MS="${SMTP_TIMEOUT_MS:-15000}"
    SMTP_USER="${SMTP_USER:-}"
    SMTP_PASSWORD="${SMTP_PASSWORD:-}"
    SMTP_FROM="${SMTP_FROM:-}"
    SMTP_RETURN_PATH="${SMTP_RETURN_PATH:-}"
    SENDGRID_API_KEY="${SENDGRID_API_KEY:-}"
    SENDGRID_FROM="${SENDGRID_FROM:-}"
    FIGMA_EXTERNAL_BASE_URL="${FIGMA_EXTERNAL_BASE_URL:-http://127.0.0.1:8123}"
    COMMENT_EMAIL_ENABLED="${COMMENT_EMAIL_ENABLED:-true}"
    COMMENT_EMAIL_GROUP_WINDOW_SECS="${COMMENT_EMAIL_GROUP_WINDOW_SECS:-1800}"
    COMMENT_EMAIL_POLL_INTERVAL_SECS="${COMMENT_EMAIL_POLL_INTERVAL_SECS:-30}"
    COMMENT_EMAIL_CLAIM_LEASE_SECS="${COMMENT_EMAIL_CLAIM_LEASE_SECS:-600}"
    COMMENT_EMAIL_RETRY_BASE_SECS="${COMMENT_EMAIL_RETRY_BASE_SECS:-30}"
    COMMENT_EMAIL_RETRY_MAX_SECS="${COMMENT_EMAIL_RETRY_MAX_SECS:-3600}"
    COMMENT_EMAIL_RETENTION_DAYS="${COMMENT_EMAIL_RETENTION_DAYS:-30}"
    COMMENT_EMAIL_EXPAND_LIMIT="${COMMENT_EMAIL_EXPAND_LIMIT:-250}"
    COMMENT_EMAIL_DISPATCH_LIMIT="${COMMENT_EMAIL_DISPATCH_LIMIT:-20}"
    COMMENT_EMAIL_DOCUMENT_FILTER="${COMMENT_EMAIL_DOCUMENT_FILTER:-}"
    EMAIL_DIGEST_INTERVAL_SECS="${EMAIL_DIGEST_INTERVAL_SECS:-86400}"
    EMAIL_DIGEST_BASE_URL="${EMAIL_DIGEST_BASE_URL:-${FIGMA_EXTERNAL_BASE_URL:-http://127.0.0.1:8123}}"
    DEV_RETURN_RESET_TOKEN="${DEV_RETURN_RESET_TOKEN:-false}"
  )

  start_background figma-api 8080 "$BACKEND_DIR" \
    env "${common_env[@]}" "${admin_env[@]}" "${jwt_env[@]}" "${s3_env[@]}" "${email_env[@]}" \
    FIGMA_API_BIND=127.0.0.1:8080 \
    CORS_ALLOWED_ORIGINS="${CORS_ALLOWED_ORIGINS:-http://127.0.0.1:8123,http://localhost:8123,http://127.0.0.1:5173,http://localhost:5173}" \
    "$RUNTIME_BIN_DIR/figma-api"

  start_background figma-realtime 8081 "$BACKEND_DIR" \
    env "${common_env[@]}" "${jwt_env[@]}" "${s3_env[@]}" "${email_env[@]}" \
    FIGMA_REALTIME_BIND=127.0.0.1:8081 \
    FIGMA_REALTIME_NODE_ID="${FIGMA_REALTIME_NODE_ID:-realtime-local}" \
    FIGMA_REALTIME_DEFAULT_NODE_ID="${FIGMA_REALTIME_DEFAULT_NODE_ID:-realtime-local}" \
    FIGMA_REALTIME_POOL="${FIGMA_REALTIME_POOL:-standard}" \
    FIGMA_REALTIME_PUBLIC_WS_URL="${FIGMA_REALTIME_PUBLIC_WS_URL:-ws://127.0.0.1:8081/ws}" \
    "$RUNTIME_BIN_DIR/figma-realtime"

  start_background figma-worker 8082 "$BACKEND_DIR" \
    env "${common_env[@]}" "${s3_env[@]}" FIGMA_WORKER_BIND=127.0.0.1:8082 \
    "$RUNTIME_BIN_DIR/figma-worker"

  start_background figma-converter 8083 "$BACKEND_DIR" \
    env RUST_LOG="${RUST_LOG:-info}" RUST_BACKTRACE="${RUST_BACKTRACE:-1}" \
    REDIS_URL="$REDIS_URL" NATS_URL="$NATS_URL" FIGMA_CONVERTER_BIND=127.0.0.1:8083 \
    "$RUNTIME_BIN_DIR/figma-converter"
}

start_viewer_server() {
  start_background viewer 8123 "$ROOT_DIR" ./start_converter.sh
}

start_parity_ops() {
  if [[ "${FIGMA_DISABLE_PARITY_OPS:-0}" == "1" ]]; then
    log "Parity Ops disabled by FIGMA_DISABLE_PARITY_OPS=1"
    return 0
  fi

  stop_service parity-ops 8125
  start_background parity-ops 8125 "$ROOT_DIR" \
    env FIGMA_PARITY_OPS_STATE_DIR="$PARITY_OPS_STATE_DIR" \
    FIGMA_PARITY_OPS_REPORT_PATH="$PARITY_OPS_REPORT_PATH" \
    "$ROOT_DIR/scripts/run-with-node-sqlite.sh" \
    scripts/parity-ops/server.mjs --host 127.0.0.1 --port 8125
}

verify_stack() {
  wait_for_http minio "$S3_ENDPOINT/minio/health/live" 20
  wait_for_http figma-api "http://127.0.0.1:8080/readyz" 30
  wait_for_http figma-realtime "http://127.0.0.1:8081/readyz" 30
  wait_for_http figma-worker "http://127.0.0.1:8082/readyz" 30
  wait_for_http figma-converter "http://127.0.0.1:8083/healthz" 20
  wait_for_http viewer "http://127.0.0.1:8123/health" 20
  if [[ "${FIGMA_DISABLE_PARITY_OPS:-0}" != "1" ]]; then
    wait_for_http parity-ops "http://127.0.0.1:8125/healthz" 20
    (
      cd "$ROOT_DIR"
      ./scripts/run-with-node-sqlite.sh scripts/parity-ops/preflight.mjs >/dev/null
    ) || {
      log "Parity Ops project MCP preflight failed"
      return 1
    }
  fi
}

main() {
  ensure_backend_binaries
  stage_backend_binaries
  ensure_jwt_keys
  load_admin_access_config
  load_phone_login_config
  load_email_config

  start_postgres
  start_redis
  start_nats
  start_minio
  run_migrations
  restart_backend_services_after_rebuild
  restart_api_after_admin_config_change
  restart_email_services_after_config_change
  start_backend_services
  start_viewer_server
  start_parity_ops
  verify_stack
  persist_admin_config_fingerprint
  persist_email_config_fingerprint

  cat <<EOF

Figma viewer stack is running.

Design app:       http://127.0.0.1:8123/design/
Files app:        http://127.0.0.1:8123/files/
Admin login:      http://127.0.0.1:8123/admin/login/
Parity Ops:       http://127.0.0.1:8123/admin/#parity
Admin config:      $ADMIN_CONFIG_SOURCE
Email config:      $EMAIL_CONFIG_SOURCE
figma-api:        http://127.0.0.1:8080/readyz
figma-realtime:   http://127.0.0.1:8081/readyz
figma-worker:     http://127.0.0.1:8082/readyz
Rust converter:   http://127.0.0.1:8083/healthz
Parity sidecar:   http://127.0.0.1:8125/healthz
MinIO console:    http://127.0.0.1:9001/

Logs:             $LOG_DIR
PID files:        $PID_DIR

EOF
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  main "$@"
fi
