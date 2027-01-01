#!/usr/bin/env bash
set -euo pipefail

repository_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
production_root="${FIGMIG_PRODUCTION_ROOT:-${repository_root}/.figmig-production}"
runtime_environment="${production_root}/runtime.env"
public_origin="${1:-}"

if [[ ! -f "${runtime_environment}" ]]; then
  echo "Missing ${runtime_environment}. Run ./scripts/production/setup-local.sh first." >&2
  exit 1
fi

public_origin="${public_origin%/}"
if [[ ! "${public_origin}" =~ ^https://[A-Za-z0-9.-]+(:[0-9]+)?$ ]]; then
  echo "Usage: $0 https://hostname[:port]" >&2
  exit 1
fi

realtime_ws_url="wss://${public_origin#https://}/ws"

set_environment_value() {
  local key="$1"
  local value="$2"
  local temporary_file
  temporary_file="$(mktemp "${production_root}/runtime.env.XXXXXX")"
  awk -v key="${key}" -v value="${value}" '
    BEGIN { replaced = 0 }
    index($0, key "=") == 1 {
      if (!replaced) {
        print key "=" value
        replaced = 1
      }
      next
    }
    { print }
    END {
      if (!replaced) print key "=" value
    }
  ' "${runtime_environment}" > "${temporary_file}"
  chmod 600 "${temporary_file}"
  mv "${temporary_file}" "${runtime_environment}"
}

set_environment_value FIGMIG_PUBLIC_BASE_URL "${public_origin}"
set_environment_value CORS_ALLOWED_ORIGINS "${public_origin}"
set_environment_value FIGMA_REALTIME_WS_URL "${realtime_ws_url}"
set_environment_value FIGMA_REALTIME_PUBLIC_WS_URL "${realtime_ws_url}"
set_environment_value PUBLIC_SIGNUP_ENABLED false
set_environment_value EMAIL_VERIFICATION_ENABLED false

echo "Configured the production-like stack for ${public_origin}"
echo "Public signup is disabled for this staging origin."
echo "No credentials were changed or displayed."
