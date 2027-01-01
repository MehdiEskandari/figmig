#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PORT="${CDP_PORT:-9333}"
PROFILE_DIR="${CDP_PROFILE_DIR:-$ROOT_DIR/.chrome-cdp-profile}"
LOCAL_URL="${1:-http://127.0.0.1:8123/files/}"
FIGMA_URL="${2:-https://www.figma.com/files/}"

mkdir -p "$PROFILE_DIR" "$ROOT_DIR/trash"

if curl -fsS "http://127.0.0.1:$PORT/json/version" >/dev/null 2>&1; then
  echo "CDP Chrome already running at http://127.0.0.1:$PORT/json"
  exit 0
fi

open -na "Google Chrome" --args \
  "--remote-debugging-port=$PORT" \
  "--remote-allow-origins=*" \
  "--user-data-dir=$PROFILE_DIR" \
  --no-first-run \
  --no-default-browser-check \
  "$LOCAL_URL" \
  "$FIGMA_URL" \
  > "$ROOT_DIR/trash/chrome-cdp-launch.log" 2>&1

for _ in {1..20}; do
  if curl -fsS "http://127.0.0.1:$PORT/json/version" >/dev/null 2>&1; then
    echo "CDP Chrome ready at http://127.0.0.1:$PORT/json"
    exit 0
  fi
  sleep 0.5
done

echo "CDP Chrome did not become ready on port $PORT" >&2
exit 1
