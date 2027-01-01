#!/usr/bin/env bash
set -euo pipefail

repository_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
source "${repository_root}/scripts/production/lib-environment.sh"

runtime_root="${FIGMIG_STAGING_ROOT:-${repository_root}/.figmig-staging}"
compose_project="${FIGMIG_STAGING_PROJECT:-figmig-production-local}"
public_origin="${FIGMIG_STAGING_ORIGIN:-https://staging.figmig.com}"
https_port="${FIGMIG_STAGING_HTTPS_PORT:-8443}"
runtime_environment="${runtime_root}/runtime.env"
password_file="${runtime_root}/secrets/staging-owner-password"
account_email="${FIGMIG_STAGING_OWNER_EMAIL:-owner@staging.figmig.com}"
tunnel_container="figmig-staging-tunnel"

figmig_assert_runtime_root "${repository_root}" "${runtime_root}"
[[ -f "${runtime_environment}" && -s "${password_file}" ]] || {
  echo 'Staging authentication is not provisioned.' >&2
  exit 1
}

verify_local=false
verify_public=false
verify_providers=false
if (($# == 0)); then
  verify_local=true
  verify_providers=true
  if [[ "$(docker inspect --format '{{.State.Running}}' "${tunnel_container}" 2>/dev/null || true)" == "true" ]]; then
    verify_public=true
  fi
else
  while (($#)); do
    case "$1" in
      --local) verify_local=true ;;
      --public) verify_public=true ;;
      --providers) verify_providers=true ;;
      *) echo "Unknown staging auth verification option: $1" >&2; exit 2 ;;
    esac
    shift
  done
fi

api_container="$(figmig_compose "${repository_root}" "${runtime_root}" "${compose_project}" ps -q figma-api)"
postgres_container="$(figmig_compose "${repository_root}" "${runtime_root}" "${compose_project}" ps -q postgres)"
[[ -n "${api_container}" && -n "${postgres_container}" ]] || {
  echo 'The staging API and database must be running.' >&2
  exit 1
}

verify_password_login() {
  local target="$1"
  local insecure="$2"
  local payload
  local result
  local http_code
  local body
  local curl_args=(-sS --connect-timeout 10 --max-time 30 -w $'\n%{http_code}' -H 'Content-Type: application/json' --data-binary @-)
  if [[ "${insecure}" == "true" ]]; then curl_args+=(-k); fi
  payload="$(jq -cn --arg email "${account_email}" --rawfile password "${password_file}" \
    '{email:$email,password:($password|gsub("[\\r\\n]+$";""))}')"
  result="$(printf '%s' "${payload}" | curl "${curl_args[@]}" "${target}/v1/auth/password")"
  http_code="${result##*$'\n'}"
  body="${result%$'\n'*}"
  if [[ "${http_code}" != "200" ]] \
      || ! jq -e '(.access_token | type == "string") and (.refresh_token | type == "string")' \
        >/dev/null <<< "${body}"; then
    echo "Password login failed for ${target} (HTTP ${http_code})." >&2
    return 1
  fi
  unset payload result body
  echo "Password login passed for ${target} (HTTP ${http_code}; tokens present)."
}

verify_provider_credentials() {
  local sms_envelope
  local sms_base_url
  local settings_key
  sms_envelope="$(docker exec "${postgres_container}" sh -c \
    'exec psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "$1"' sh \
    "SELECT COALESCE(sms_api_key_encrypted, '') FROM app_admin_settings WHERE singleton = true;")"
  sms_base_url="$(docker exec "${postgres_container}" sh -c \
    'exec psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "$1"' sh \
    "SELECT COALESCE(sms->>'base_url', '') FROM app_admin_settings WHERE singleton = true;")"
  settings_key="$(figmig_environment_get "${runtime_environment}" FIGMA_SETTINGS_MASTER_KEY)"
  printf '%s' "${sms_envelope}" \
    | FIGMIG_SETTINGS_MASTER_KEY="${settings_key}" \
      FIGMIG_SMSIR_BASE_URL="${sms_base_url}" \
      node "${repository_root}/scripts/production/verify-smsir-credentials.mjs"
  unset sms_envelope settings_key
  python3 "${repository_root}/scripts/production/verify-smtp-credentials.py" \
    "${runtime_environment}"
}

if [[ "${verify_local}" == "true" ]]; then
  verify_password_login "https://localhost:${https_port}" true
fi
if [[ "${verify_public}" == "true" ]]; then
  verify_password_login "${public_origin}" false
fi
if [[ "${verify_providers}" == "true" ]]; then
  verify_provider_credentials
fi
