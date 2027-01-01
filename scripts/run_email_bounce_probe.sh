#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

# Reuse the stack's strict parser; backend/.env is data and is never sourced.
# shellcheck source=../start_all.sh
source "$ROOT_DIR/start_all.sh"
load_email_config
export DATABASE_URL

: "${SMTP_RETURN_PATH:?set SMTP_RETURN_PATH to an authorized receiving mailbox}"
EMAIL_BOUNCE_PROBE_RECIPIENT="${EMAIL_BOUNCE_PROBE_RECIPIENT:-figmig-bounce-probe-$(date -u +%Y%m%d%H%M%S)-${RANDOM}@example.invalid}"
export EMAIL_BOUNCE_PROBE_RECIPIENT SMTP_RETURN_PATH

cd "$ROOT_DIR/backend"
exec cargo run -q -p figma-api --example send_email_bounce_probe
