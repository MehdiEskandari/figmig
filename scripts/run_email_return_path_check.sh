#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

# Reuse the stack's strict parser; backend/.env is data and is never sourced.
# shellcheck source=../start_all.sh
source "$ROOT_DIR/start_all.sh"
load_email_config

: "${SMTP_RETURN_PATH:?set SMTP_RETURN_PATH to the authorized receiving mailbox}"
: "${EMAIL_RETURN_PATH_CHECK_RECIPIENT:?set EMAIL_RETURN_PATH_CHECK_RECIPIENT to the same mailbox}"
export SMTP_RETURN_PATH EMAIL_RETURN_PATH_CHECK_RECIPIENT

cd "$ROOT_DIR/backend"
exec cargo run -q -p figma-email --example send_return_path_check
