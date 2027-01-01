#!/usr/bin/env bash
# Local-dev helper: bring up / tear down the backend service stack.
#
# Usage:
#   ./scripts/dev.sh up       # start Postgres + Redis + NATS + MinIO, wait healthy
#   ./scripts/dev.sh down     # stop and remove containers (keeps volumes)
#   ./scripts/dev.sh nuke     # stop, remove containers AND volumes (fresh state)
#   ./scripts/dev.sh logs     # tail compose logs
#   ./scripts/dev.sh ps       # show service health
#
# Requires `docker compose` (Compose V2). On macOS, install Docker Desktop or
# Colima (`brew install colima && colima start`).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

require_compose() {
    if ! docker compose version >/dev/null 2>&1; then
        echo "error: 'docker compose' not found. Install Docker Desktop or Colima." >&2
        exit 1
    fi
}

cmd="${1:-up}"

case "$cmd" in
    up)
        require_compose
        echo "==> bringing up backend dev stack"
        docker compose up -d
        echo "==> waiting for services to report healthy (timeout 120s)…"
        deadline=$(( $(date +%s) + 120 ))
        while true; do
            unhealthy=$(docker compose ps --format json \
                | awk -F'"Health":' 'NR>0 && /Health/ { print $2 }' \
                | grep -v '"healthy"' || true)
            if [[ -z "$unhealthy" ]]; then
                echo "==> all services healthy."
                docker compose ps
                exit 0
            fi
            if (( $(date +%s) > deadline )); then
                echo "error: timed out waiting for services to become healthy." >&2
                docker compose ps
                exit 1
            fi
            sleep 2
        done
        ;;
    down)
        require_compose
        docker compose down
        ;;
    nuke)
        require_compose
        docker compose down -v
        ;;
    logs)
        require_compose
        docker compose logs -f --tail=200
        ;;
    ps)
        require_compose
        docker compose ps
        ;;
    *)
        sed -n '2,12p' "$0"
        exit 2
        ;;
esac
