#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

# Reuse the stack's strict dotenv parser. It imports only the documented email
# prefixes and never executes backend/.env as shell code.
# shellcheck source=../start_all.sh
source "$ROOT_DIR/start_all.sh"
load_email_config
export DATABASE_URL REDIS_URL

kind="${1:-}"
target_id="${2:-}"
if [[ ! "$target_id" =~ ^[0-9a-fA-F-]{36}$ ]]; then
  printf 'usage: %s <comment|digest> <uuid>\n' "$0" >&2
  exit 2
fi

cd "$ROOT_DIR/backend"
case "$kind" in
  comment)
    exec cargo run -q -p figma-api --example process_comment_email_once -- "$target_id"
    ;;
  digest)
    exec cargo run -q -p figma-realtime --example send_digest_once -- "$target_id"
    ;;
  *)
    printf 'usage: %s <comment|digest> <uuid>\n' "$0" >&2
    exit 2
    ;;
esac
