#!/usr/bin/env bash
set -euo pipefail

repository_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
production_root="${FIGMIG_PRODUCTION_ROOT:-${repository_root}/.figmig-production}"
runtime_environment="${production_root}/runtime.env"
secret_directory="${production_root}/secrets"
tls_directory="${production_root}/tls"
prometheus_config="${production_root}/prometheus.yml"

case "${production_root}" in
  "${repository_root}"|/|"")
    echo "Refusing unsafe production working directory: ${production_root}" >&2
    exit 1
    ;;
esac

if ! command -v openssl >/dev/null 2>&1; then
  echo "OpenSSL is required to generate local release credentials." >&2
  exit 1
fi

mkdir -p "${secret_directory}" "${tls_directory}" "${repository_root}/artifacts/production-gate"
chmod 700 "${production_root}" "${secret_directory}" "${tls_directory}"
cp "${repository_root}/deploy/production/prometheus.yml" "${prometheus_config}"
chmod 644 "${prometheus_config}"

if [[ ! -f "${runtime_environment}" ]]; then
  umask 077
  local_https_port="${FIGMIG_HTTPS_PORT:-8443}"
  public_base_url="${FIGMIG_PUBLIC_BASE_URL:-https://localhost:${local_https_port}}"
  case "${public_base_url}" in
    https://*) realtime_ws_url="wss://${public_base_url#https://}/ws" ;;
    http://*) realtime_ws_url="ws://${public_base_url#http://}/ws" ;;
    *)
      echo "FIGMIG_PUBLIC_BASE_URL must use http:// or https://" >&2
      exit 1
      ;;
  esac
  {
    printf 'FIGMIG_ENVIRONMENT=%s\n' "${FIGMIG_ENVIRONMENT:-production-local}"
    printf 'FIGMIG_COMPOSE_PROJECT=%s\n' "${FIGMIG_COMPOSE_PROJECT:-figmig-production-local}"
    printf 'FIGMIG_HTTPS_PORT=%s\n' "${local_https_port}"
    printf 'FIGMIG_PUBLIC_BASE_URL=%s\n' "${public_base_url}"
    printf 'CORS_ALLOWED_ORIGINS=%s\n' "${public_base_url}"
    printf 'FIGMA_REALTIME_WS_URL=%s\n' "${realtime_ws_url}"
    printf 'FIGMA_REALTIME_PUBLIC_WS_URL=%s\n' "${realtime_ws_url}"
    printf 'PUBLIC_SIGNUP_ENABLED=false\n'
    printf 'EMAIL_VERIFICATION_ENABLED=false\n'
    printf 'POSTGRES_PASSWORD=%s\n' "$(openssl rand -hex 32)"
    printf 'REDIS_PASSWORD=%s\n' "$(openssl rand -hex 32)"
    printf 'NATS_PASSWORD=%s\n' "$(openssl rand -hex 32)"
    printf 'MINIO_ROOT_USER=figmiglocal\n'
    printf 'MINIO_ROOT_PASSWORD=%s\n' "$(openssl rand -hex 32)"
    printf 'FIGMA_SETTINGS_MASTER_KEY=%s\n' "$(openssl rand -hex 48)"
    printf 'PHONE_OTP_PEPPER=%s\n' "$(openssl rand -hex 32)"
    printf 'FIGMIG_OPS_BEARER_TOKEN=%s\n' "$(openssl rand -hex 32)"
    printf 'FIGMIG_JWT_ISSUER=%s\n' "${FIGMIG_JWT_ISSUER:-figmig-production-local}"
    printf 'FIGMIG_IMAGE_TAG=%s\n' "${FIGMIG_IMAGE_TAG:-local}"
  } > "${runtime_environment}"
fi
chmod 600 "${runtime_environment}"

local_https_port="$(awk -F= '$1 == "FIGMIG_HTTPS_PORT" { print $2; exit }' "${runtime_environment}")"
if ! grep -Eq '^FIGMIG_PUBLIC_BASE_URL=.+' "${runtime_environment}"; then
  printf 'FIGMIG_PUBLIC_BASE_URL=%s\n' \
    "${FIGMIG_PUBLIC_BASE_URL:-https://localhost:${local_https_port:-8443}}" \
    >> "${runtime_environment}"
fi

public_base_url="$(awk -F= '$1 == "FIGMIG_PUBLIC_BASE_URL" { sub(/^[^=]*=/, ""); print; exit }' "${runtime_environment}")"
case "${public_base_url}" in
  https://*) realtime_ws_url="wss://${public_base_url#https://}/ws" ;;
  http://*) realtime_ws_url="ws://${public_base_url#http://}/ws" ;;
  *)
    echo "FIGMIG_PUBLIC_BASE_URL must use http:// or https://" >&2
    exit 1
    ;;
esac
if ! grep -Eq '^CORS_ALLOWED_ORIGINS=.+' "${runtime_environment}"; then
  printf 'CORS_ALLOWED_ORIGINS=%s\n' "${public_base_url}" >> "${runtime_environment}"
fi
if ! grep -Eq '^FIGMA_REALTIME_WS_URL=.+' "${runtime_environment}"; then
  printf 'FIGMA_REALTIME_WS_URL=%s\n' "${realtime_ws_url}" >> "${runtime_environment}"
fi
if ! grep -Eq '^FIGMA_REALTIME_PUBLIC_WS_URL=.+' "${runtime_environment}"; then
  printf 'FIGMA_REALTIME_PUBLIC_WS_URL=%s\n' "${realtime_ws_url}" >> "${runtime_environment}"
fi
if ! grep -Eq '^PUBLIC_SIGNUP_ENABLED=(true|false)$' "${runtime_environment}"; then
  printf 'PUBLIC_SIGNUP_ENABLED=false\n' >> "${runtime_environment}"
fi
if ! grep -Eq '^EMAIL_VERIFICATION_ENABLED=(true|false)$' "${runtime_environment}"; then
  printf 'EMAIL_VERIFICATION_ENABLED=false\n' >> "${runtime_environment}"
fi
if ! grep -Eq '^FIGMIG_ENVIRONMENT=[A-Za-z0-9._-]+$' "${runtime_environment}"; then
  printf 'FIGMIG_ENVIRONMENT=%s\n' "${FIGMIG_ENVIRONMENT:-production-local}" >> "${runtime_environment}"
fi
if ! grep -Eq '^FIGMIG_COMPOSE_PROJECT=[a-z0-9][a-z0-9_-]*$' "${runtime_environment}"; then
  printf 'FIGMIG_COMPOSE_PROJECT=%s\n' "${FIGMIG_COMPOSE_PROJECT:-figmig-production-local}" >> "${runtime_environment}"
fi
if ! grep -Eq '^FIGMIG_JWT_ISSUER=[A-Za-z0-9._-]+$' "${runtime_environment}"; then
  printf 'FIGMIG_JWT_ISSUER=%s\n' "${FIGMIG_JWT_ISSUER:-figmig-production-local}" >> "${runtime_environment}"
fi
if ! grep -Eq '^FIGMIG_OPS_BEARER_TOKEN=.{32,}$' "${runtime_environment}"; then
  printf 'FIGMIG_OPS_BEARER_TOKEN=%s\n' "$(openssl rand -hex 32)" >> "${runtime_environment}"
fi

required_environment_keys=(
  FIGMIG_ENVIRONMENT
  FIGMIG_COMPOSE_PROJECT
  FIGMIG_HTTPS_PORT
  FIGMIG_PUBLIC_BASE_URL
  CORS_ALLOWED_ORIGINS
  FIGMA_REALTIME_WS_URL
  FIGMA_REALTIME_PUBLIC_WS_URL
  PUBLIC_SIGNUP_ENABLED
  EMAIL_VERIFICATION_ENABLED
  POSTGRES_PASSWORD
  REDIS_PASSWORD
  NATS_PASSWORD
  MINIO_ROOT_USER
  MINIO_ROOT_PASSWORD
  FIGMA_SETTINGS_MASTER_KEY
  PHONE_OTP_PEPPER
  FIGMIG_OPS_BEARER_TOKEN
  FIGMIG_JWT_ISSUER
)
for key in "${required_environment_keys[@]}"; do
  if ! grep -Eq "^${key}=.+" "${runtime_environment}"; then
    echo "Missing ${key} in ${runtime_environment}. Delete the file to regenerate it." >&2
    exit 1
  fi
done

if [[ ! -s "${secret_directory}/jwt_private.pem" || ! -s "${secret_directory}/jwt_public.pem" ]]; then
  openssl genpkey \
    -algorithm RSA \
    -pkeyopt rsa_keygen_bits:3072 \
    -out "${secret_directory}/jwt_private.pem" >/dev/null 2>&1
  openssl pkey \
    -in "${secret_directory}/jwt_private.pem" \
    -pubout \
    -out "${secret_directory}/jwt_public.pem" >/dev/null 2>&1
fi

tls_needs_refresh=false
if [[ ! -s "${tls_directory}/tls.key" || ! -s "${tls_directory}/tls.crt" ]]; then
  tls_needs_refresh=true
elif ! openssl x509 -in "${tls_directory}/tls.crt" -noout -ext subjectAltName 2>/dev/null | grep -q 'DNS:web'; then
  tls_needs_refresh=true
fi
if [[ "${tls_needs_refresh}" == "true" ]]; then
  openssl req \
    -x509 \
    -newkey rsa:3072 \
    -nodes \
    -days 30 \
    -keyout "${tls_directory}/tls.key" \
    -out "${tls_directory}/tls.crt" \
    -config "${repository_root}/deploy/production/localhost-openssl.cnf" >/dev/null 2>&1
fi

# Docker Desktop and rootless Linux map container UIDs differently. These are
# disposable local-only credentials inside an ignored 0700 parent directory.
chmod 644 \
  "${secret_directory}/jwt_private.pem" \
  "${secret_directory}/jwt_public.pem" \
  "${tls_directory}/tls.key" \
  "${tls_directory}/tls.crt"

# LibreSSL's generic `pkey` command does not implement `-check`, while the
# RSA-specific command is available in both LibreSSL and OpenSSL. The key above
# is always generated as RSA, so validate it through the portable owner.
openssl rsa -in "${secret_directory}/jwt_private.pem" -noout -check >/dev/null
openssl x509 -in "${tls_directory}/tls.crt" -noout -checkend 86400 >/dev/null

echo "Local production credentials are ready under ${production_root}"
echo "They are intentionally untrusted and must never be used on a real server."
