#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CHECK_INTERVAL_SECONDS="${FIGMIG_SUPERVISOR_INTERVAL_SECONDS:-5}"

export FIGMA_RUN_DIR="${FIGMA_RUN_DIR:-$HOME/Library/Application Support/figma-viewer-stack}"
export PATH="/opt/homebrew/opt/node@24/bin:/opt/homebrew/opt/python@3.13/libexec/bin:/opt/homebrew/opt/libpq/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"

HEALTH_URLS=(
  "http://127.0.0.1:8123/health"
  "http://127.0.0.1:8080/readyz"
  "http://127.0.0.1:8081/readyz"
  "http://127.0.0.1:8082/readyz"
  "http://127.0.0.1:8083/healthz"
  "http://127.0.0.1:8125/healthz"
  "http://127.0.0.1:9000/minio/health/live"
)

if ! [[ "$CHECK_INTERVAL_SECONDS" =~ ^[1-9][0-9]*$ ]]; then
  printf '[figmig-supervisor] FIGMIG_SUPERVISOR_INTERVAL_SECONDS must be a positive integer\n' >&2
  exit 2
fi

log() {
  printf '[figmig-supervisor] %s %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*"
}

stack_is_healthy() {
  local url
  for url in "${HEALTH_URLS[@]}"; do
    if ! /usr/bin/curl -fsS --max-time 2 "$url" >/dev/null 2>&1; then
      return 1
    fi
  done
}

ensure_docker_infrastructure() {
  command -v docker >/dev/null 2>&1 || return 0

  local spec
  local container_name
  local port_number
  local infrastructure=(
    "figma-postgres:5432"
    "figma-redis:6379"
    "figma-nats:4222"
    "figma-minio:9000"
  )

  for spec in "${infrastructure[@]}"; do
    container_name="${spec%%:*}"
    port_number="${spec##*:}"
    if lsof -nP -iTCP:"$port_number" -sTCP:LISTEN >/dev/null 2>&1; then
      continue
    fi
    if docker container inspect "$container_name" >/dev/null 2>&1; then
      log "starting Docker dependency $container_name"
      docker start "$container_name" >/dev/null 2>&1 || true
    fi
  done
}

stop_requested=0
request_stop() {
  stop_requested=1
}
trap request_stop INT TERM HUP

log "watching the local Figmig stack"

while [[ "$stop_requested" == "0" ]]; do
  if ! stack_is_healthy; then
    log "one or more services are unavailable; reconciling the stack"
    ensure_docker_infrastructure
    if "$ROOT_DIR/start_all.sh"; then
      log "stack reconciliation completed"
    else
      log "stack reconciliation failed; retrying after the health interval"
    fi
  fi

  for ((second = 0; second < CHECK_INTERVAL_SECONDS; second++)); do
    [[ "$stop_requested" == "0" ]] || break
    sleep 1
  done
done

log "supervisor stopped"
