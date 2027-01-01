#!/usr/bin/env bash
set -euo pipefail

repository_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
source "${repository_root}/scripts/production/lib-environment.sh"

runtime_root="${FIGMIG_STAGING_ROOT:-${repository_root}/.figmig-staging}"
compose_project="${FIGMIG_STAGING_PROJECT:-figmig-production-local}"
runtime_environment="${runtime_root}/runtime.env"
account_email="${FIGMIG_STAGING_OWNER_EMAIL:-owner@staging.figmig.com}"
display_name="${FIGMIG_STAGING_OWNER_NAME:-Figmig Staging Owner}"
password_file="${runtime_root}/secrets/staging-owner-password"

figmig_assert_runtime_root "${repository_root}" "${runtime_root}"
[[ -f "${runtime_environment}" ]] || {
  echo 'Staging is not configured. Run npm run staging:configure first.' >&2
  exit 1
}

postgres_container="$(figmig_compose "${repository_root}" "${runtime_root}" "${compose_project}" ps -q postgres)"
[[ -n "${postgres_container}" ]] || {
  echo 'The staging database is not running.' >&2
  exit 1
}

mkdir -p "$(dirname "${password_file}")"
chmod 700 "${runtime_root}" "$(dirname "${password_file}")"
if [[ ! -s "${password_file}" ]]; then
  umask 077
  openssl rand -base64 36 | tr -d '\r\n' > "${password_file}"
fi
chmod 600 "${password_file}"

email_b64="$(printf '%s' "${account_email}" | base64 | tr -d '\n')"
existing="$(docker exec -e FIGMIG_OWNER_EMAIL_B64="${email_b64}" "${postgres_container}" sh -lc \
  'PGPASSWORD="$POSTGRES_PASSWORD" psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "SELECT COUNT(*) FROM users WHERE email = convert_from(decode('\''$FIGMIG_OWNER_EMAIL_B64'\'', '\''base64'\''), '\''UTF8'\'')::citext;"')"

if [[ "${existing}" == "0" ]]; then
  printf '%s\n' "$(<"${password_file}")" \
    | figmig_compose "${repository_root}" "${runtime_root}" "${compose_project}" \
      run --rm --no-deps -T figma-api \
      figma-cli create-user \
        --email "${account_email}" \
        --display-name "${display_name}" \
        --password-stdin >/dev/null
elif [[ "${existing}" != "1" ]]; then
  echo 'Refusing to provision an ambiguous staging owner identity.' >&2
  exit 1
fi

password_user_count="$(docker exec -e FIGMIG_OWNER_EMAIL_B64="${email_b64}" "${postgres_container}" sh -lc \
  'PGPASSWORD="$POSTGRES_PASSWORD" psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "SELECT COUNT(*) FROM users WHERE email = convert_from(decode('\''$FIGMIG_OWNER_EMAIL_B64'\'', '\''base64'\''), '\''UTF8'\'')::citext AND password_hash IS NOT NULL AND disabled_at IS NULL;"')"
[[ "${password_user_count}" == "1" ]] || {
  echo 'The staging owner exists but is not password-login ready.' >&2
  exit 1
}

echo "Staging owner is ready: ${account_email}"
echo "Password is stored locally with mode 0600 at ${password_file}"
