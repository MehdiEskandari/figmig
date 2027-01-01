#!/usr/bin/env bash
set -euo pipefail

repository_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
source "${repository_root}/scripts/production/lib-environment.sh"

runtime_root="${FIGMIG_STAGING_ROOT:-${repository_root}/.figmig-staging}"
legacy_runtime_root="${repository_root}/.figmig-production"
compose_project="${FIGMIG_STAGING_PROJECT:-figmig-production-local}"
public_origin="${FIGMIG_STAGING_ORIGIN:-https://staging.figmig.com}"
https_port="${FIGMIG_STAGING_HTTPS_PORT:-8443}"
tunnel_container="figmig-staging-tunnel"
runtime_environment="${runtime_root}/runtime.env"
gate_state="${runtime_root}/gate-state.env"
release_state="${runtime_root}/current-release.env"

figmig_assert_runtime_root "${repository_root}" "${runtime_root}"

migrate_legacy_state_once() {
  if [[ -f "${runtime_environment}" || ! -f "${legacy_runtime_root}/runtime.env" ]]; then
    return 0
  fi
  echo 'Copying the existing staging credentials into the dedicated .figmig-staging state directory.'
  umask 077
  mkdir -p "${runtime_root}"
  for entry in runtime.env secrets tls cloudflared; do
    if [[ -e "${legacy_runtime_root}/${entry}" ]]; then
      cp -Rp "${legacy_runtime_root}/${entry}" "${runtime_root}/"
    fi
  done
  chmod 700 "${runtime_root}"
  [[ ! -f "${runtime_environment}" ]] || chmod 600 "${runtime_environment}"
}

ensure_state() {
  migrate_legacy_state_once
  FIGMIG_PRODUCTION_ROOT="${runtime_root}" \
  FIGMIG_ENVIRONMENT=staging \
  FIGMIG_COMPOSE_PROJECT="${compose_project}" \
  FIGMIG_HTTPS_PORT="${https_port}" \
  FIGMIG_PUBLIC_BASE_URL="${public_origin}" \
  FIGMIG_JWT_ISSUER=figmig-staging \
  FIGMIG_IMAGE_TAG=staging-bootstrap \
    "${repository_root}/scripts/production/setup-local.sh"

  figmig_environment_set "${runtime_environment}" FIGMIG_ENVIRONMENT staging
  figmig_environment_set "${runtime_environment}" FIGMIG_COMPOSE_PROJECT "${compose_project}"
  figmig_environment_set "${runtime_environment}" FIGMIG_HTTPS_PORT "${https_port}"
  figmig_environment_set "${runtime_environment}" FIGMIG_JWT_ISSUER figmig-staging
  FIGMIG_PRODUCTION_ROOT="${runtime_root}" \
    "${repository_root}/scripts/production/configure-public-origin.sh" "${public_origin}"
}

write_gate_state() {
  local status="$1"
  local reason="$2"
  local temporary_file
  mkdir -p "${runtime_root}"
  temporary_file="$(mktemp "${runtime_root}/gate-state.env.XXXXXX")"
  {
    printf 'FIGMIG_GATE_STATUS=%s\n' "${status}"
    printf 'FIGMIG_GATE_REASON=%s\n' "${reason}"
    printf 'FIGMIG_GATE_UPDATED_AT=%s\n' "$(figmig_utc_now)"
  } > "${temporary_file}"
  chmod 600 "${temporary_file}"
  mv "${temporary_file}" "${gate_state}"
}

gate_is_open() {
  [[ "$(docker inspect --format '{{.State.Running}}' "${tunnel_container}" 2>/dev/null || true)" == "true" ]]
}

close_gate() {
  local reason="${1:-operator-request}"
  if gate_is_open; then
    docker stop "${tunnel_container}" >/dev/null
  fi
  write_gate_state closed "${reason}"
  echo "Staging gate is closed (${reason}); the public tunnel is stopped."
}

read_release_value() {
  figmig_environment_get "${release_state}" "$1"
}

write_release_state() {
  local release_tag="$1"
  local source_fingerprint="$2"
  local gate_level="$3"
  local artifact_directory="$4"
  local temporary_file
  local commit_sha
  local dirty_state
  local web_image_id
  local backend_image_id
  local converter_image_id
  commit_sha="$(git -C "${repository_root}" rev-parse HEAD)"
  if [[ -n "$(git -C "${repository_root}" status --porcelain)" ]]; then
    dirty_state=true
  else
    dirty_state=false
  fi
  web_image_id="$(docker image inspect --format '{{.Id}}' "figmig-web-production-local:${release_tag}")"
  backend_image_id="$(docker image inspect --format '{{.Id}}' "figmig-backend-production-local:${release_tag}")"
  converter_image_id="$(docker image inspect --format '{{.Id}}' "figmig-converter-production-local:${release_tag}")"
  temporary_file="$(mktemp "${runtime_root}/current-release.env.XXXXXX")"
  {
    printf 'FIGMIG_RELEASE_TAG=%s\n' "${release_tag}"
    printf 'FIGMIG_SOURCE_FINGERPRINT=%s\n' "${source_fingerprint}"
    printf 'FIGMIG_GIT_COMMIT=%s\n' "${commit_sha}"
    printf 'FIGMIG_GIT_DIRTY=%s\n' "${dirty_state}"
    printf 'FIGMIG_GATE_LEVEL=%s\n' "${gate_level}"
    printf 'FIGMIG_ARTIFACT_DIRECTORY=%s\n' "${artifact_directory}"
    printf 'FIGMIG_WEB_IMAGE_ID=%s\n' "${web_image_id}"
    printf 'FIGMIG_BACKEND_IMAGE_ID=%s\n' "${backend_image_id}"
    printf 'FIGMIG_CONVERTER_IMAGE_ID=%s\n' "${converter_image_id}"
    printf 'FIGMIG_DEPLOYED_AT=%s\n' "$(figmig_utc_now)"
  } > "${temporary_file}"
  chmod 600 "${temporary_file}"
  mv "${temporary_file}" "${release_state}"
}

verify_release_state() {
  local require_full_gate="${1:-0}"
  if [[ ! -f "${release_state}" ]]; then
    echo 'No verified staging release exists. Run npm run staging:push first.' >&2
    return 1
  fi
  local release_tag
  local artifact_directory
  local configured_tag
  release_tag="$(read_release_value FIGMIG_RELEASE_TAG)"
  artifact_directory="$(read_release_value FIGMIG_ARTIFACT_DIRECTORY)"
  configured_tag="$(figmig_environment_get "${runtime_environment}" FIGMIG_IMAGE_TAG)"
  if [[ -z "${release_tag}" || "${configured_tag}" != "${release_tag}" ]]; then
    echo 'The runtime image tag does not match the last verified release.' >&2
    return 1
  fi
  if [[ ! -f "${artifact_directory}/production-gate-result.json" ]] \
      || ! node -e '
        const fs = require("fs");
        const report = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
        const requireFull = process.argv[2] === "1";
        const passed = report.status === "passed"
          && (!requireFull || (report.sourceTests && report.securityScans && report.zapBaseline));
        process.exit(passed ? 0 : 1);
      ' "${artifact_directory}/production-gate-result.json" "${require_full_gate}"; then
    echo 'The release has no passing production-gate receipt.' >&2
    return 1
  fi
  if [[ "${require_full_gate}" == "1" && "$(read_release_value FIGMIG_GATE_LEVEL)" != "full" ]]; then
    echo 'The public gate accepts only releases that passed the full gate.' >&2
    return 1
  fi

  local expected_web_id
  local expected_backend_id
  local expected_converter_id
  expected_web_id="$(read_release_value FIGMIG_WEB_IMAGE_ID)"
  expected_backend_id="$(read_release_value FIGMIG_BACKEND_IMAGE_ID)"
  expected_converter_id="$(read_release_value FIGMIG_CONVERTER_IMAGE_ID)"
  [[ "$(docker image inspect --format '{{.Id}}' "figmig-web-production-local:${release_tag}" 2>/dev/null || true)" == "${expected_web_id}" ]] \
    || { echo 'Verified web image is missing or changed.' >&2; return 1; }
  [[ "$(docker image inspect --format '{{.Id}}' "figmig-backend-production-local:${release_tag}" 2>/dev/null || true)" == "${expected_backend_id}" ]] \
    || { echo 'Verified backend image is missing or changed.' >&2; return 1; }
  [[ "$(docker image inspect --format '{{.Id}}' "figmig-converter-production-local:${release_tag}" 2>/dev/null || true)" == "${expected_converter_id}" ]] \
    || { echo 'Verified converter image is missing or changed.' >&2; return 1; }

  local service_name
  local expected_id
  local container_id
  for service_name in web figma-api figma-realtime figma-worker figma-converter-web; do
    case "${service_name}" in
      web) expected_id="${expected_web_id}" ;;
      figma-converter-web) expected_id="${expected_converter_id}" ;;
      *) expected_id="${expected_backend_id}" ;;
    esac
    container_id="$(figmig_compose "${repository_root}" "${runtime_root}" "${compose_project}" ps -q "${service_name}")"
    if [[ -z "${container_id}" ]] \
        || [[ "$(docker inspect --format '{{.Image}}' "${container_id}" 2>/dev/null || true)" != "${expected_id}" ]]; then
      echo "Running ${service_name} does not use the verified release image." >&2
      return 1
    fi
  done
}

current_artifact_directory() {
  local configured=""
  configured="$(read_release_value FIGMIG_ARTIFACT_DIRECTORY 2>/dev/null || true)"
  printf '%s' "${configured:-${repository_root}/artifacts/staging/current}"
}

verify_boundary() {
  local artifact_directory="$1"
  FIGMIG_PRODUCTION_ROOT="${runtime_root}" \
  FIGMIG_COMPOSE_PROJECT="${compose_project}" \
  FIGMIG_SECURITY_EXPECTED_ORIGIN="${public_origin}" \
  FIGMIG_PRODUCTION_ARTIFACTS="${artifact_directory}" \
    node "${repository_root}/scripts/production/verify-security-boundary.mjs"
}

verify_local_runtime() {
  local artifact_directory="$1"
  FIGMIG_PRODUCTION_ROOT="${runtime_root}" \
  FIGMIG_PRODUCTION_URL="https://localhost:${https_port}" \
  FIGMIG_PRODUCTION_EXPECTED_PUBLIC_ORIGIN="${public_origin}" \
  FIGMIG_PRODUCTION_FIXTURE="Digital Health App-1-viewer/canvas.fig" \
  FIGMIG_PRODUCTION_ARTIFACTS="${artifact_directory}" \
    node "${repository_root}/scripts/production/verify-runtime.mjs"
  FIGMIG_PRODUCTION_URL="https://localhost:${https_port}" \
  FIGMIG_PRODUCTION_ARTIFACTS="${artifact_directory}" \
    node "${repository_root}/scripts/production/verify-browser.mjs"
}

verify_public_runtime() {
  local artifact_directory="$1"
  FIGMIG_PRODUCTION_ROOT="${runtime_root}" \
  FIGMIG_PRODUCTION_URL="${public_origin}" \
  FIGMIG_PRODUCTION_FIXTURE="Digital Health App-1-viewer/canvas.fig" \
  FIGMIG_PRODUCTION_CONVERTER_PROBE_MODE="transport" \
  FIGMIG_PRODUCTION_ARTIFACTS="${artifact_directory}" \
    node "${repository_root}/scripts/production/verify-runtime.mjs" || return 1
  FIGMIG_PRODUCTION_URL="${public_origin}" \
  FIGMIG_PRODUCTION_ARTIFACTS="${artifact_directory}" \
    node "${repository_root}/scripts/production/verify-browser.mjs"
}

retry_public_gate_check() {
  local label="$1"
  shift
  local attempt
  local max_attempts=3
  local retry_delay_seconds=5
  for attempt in $(seq 1 "${max_attempts}"); do
    if "$@"; then
      return 0
    fi
    if [[ "${attempt}" == "${max_attempts}" ]]; then
      echo "${label} failed after ${max_attempts} attempts." >&2
      return 1
    fi
    echo "${label} failed on attempt ${attempt}; retrying in ${retry_delay_seconds}s." >&2
    sleep "${retry_delay_seconds}"
  done
}

open_gate() {
  local skip_local_verification="${1:-0}"
  ensure_state
  verify_release_state 1
  local artifact_directory
  artifact_directory="$(current_artifact_directory)"
  verify_boundary "${artifact_directory}"
  if [[ "${skip_local_verification}" != "1" ]]; then
    verify_local_runtime "${artifact_directory}"
  fi
  FIGMIG_PRODUCTION_ROOT="${runtime_root}" \
  FIGMIG_COMPOSE_PROJECT="${compose_project}" \
    "${repository_root}/scripts/production/run-staging-tunnel.sh" --detach
  if ! figmig_wait_container_healthy "${tunnel_container}" 120 \
      || ! retry_public_gate_check \
        'Public runtime/browser verification' \
        verify_public_runtime "${artifact_directory}" \
      || ! retry_public_gate_check \
        'Public password-login verification' \
        "${repository_root}/scripts/production/verify-staging-auth.sh" --public \
      || ! retry_public_gate_check \
        'Provider credential verification' \
        "${repository_root}/scripts/production/verify-staging-auth.sh" --providers; then
    docker stop "${tunnel_container}" >/dev/null 2>&1 || true
    write_gate_state closed public-verification-failed
    echo 'Staging gate stayed closed because public verification failed.' >&2
    return 1
  fi
  write_gate_state open verified-release
  echo "Staging gate is open at ${public_origin}."
}

show_status() {
  local gate_status_value=closed
  local release_tag=none
  local release_level=none
  if gate_is_open; then gate_status_value=open; fi
  if [[ -f "${release_state}" ]]; then
    release_tag="$(read_release_value FIGMIG_RELEASE_TAG)"
    release_level="$(read_release_value FIGMIG_GATE_LEVEL)"
  fi
  echo "environment=staging gate=${gate_status_value} release=${release_tag} gate_level=${release_level}"
  if [[ -f "${runtime_environment}" ]]; then
    figmig_compose "${repository_root}" "${runtime_root}" "${compose_project}" ps --all
  fi
  if docker container inspect "${tunnel_container}" >/dev/null 2>&1; then
    docker inspect "${tunnel_container}" \
      --format 'tunnel={{.State.Status}} health={{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}} restarts={{.RestartCount}}'
  else
    echo 'tunnel=absent'
  fi
}

push_release() {
  local fast=false
  local open_after=true
  local ci_mode=false
  shift
  while (($#)); do
    case "$1" in
      --fast) fast=true ;;
      --closed) open_after=false ;;
      --ci) ci_mode=true ;;
      *) echo "Unknown staging push option: $1" >&2; return 2 ;;
    esac
    shift
  done
  if [[ "${ci_mode}" == "true" && "${fast}" == "true" ]]; then
    echo 'CI deployments may not use the fast gate.' >&2
    return 2
  fi
  if [[ "${ci_mode}" == "true" && -n "$(git -C "${repository_root}" status --porcelain)" ]]; then
    echo 'CI staging deployments require a clean checkout.' >&2
    return 1
  fi

  ensure_state
  local lock_directory="${runtime_root}/deploy.lock"
  if ! mkdir "${lock_directory}" 2>/dev/null; then
    echo "Another staging deployment owns ${lock_directory}." >&2
    return 1
  fi
  local deployment_finished=false
  deployment_cleanup() {
    local status=$?
    trap - EXIT INT TERM
    rmdir "${lock_directory}" >/dev/null 2>&1 || true
    if [[ "${status}" -ne 0 && "${deployment_finished}" != "true" ]]; then
      docker stop "${tunnel_container}" >/dev/null 2>&1 || true
      write_gate_state closed deployment-failed
      echo 'Deployment failed closed; staging public ingress remains stopped.' >&2
    fi
    exit "${status}"
  }
  trap deployment_cleanup EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM

  close_gate deployment
  local source_fingerprint
  local release_tag
  local artifact_directory
  local gate_level
  source_fingerprint="$(node "${repository_root}/scripts/production/source-fingerprint.mjs" "${repository_root}")"
  release_tag="staging-${source_fingerprint:0:16}"
  artifact_directory="${repository_root}/artifacts/staging/${release_tag}"
  mkdir -p "${artifact_directory}"
  figmig_environment_set "${runtime_environment}" FIGMIG_IMAGE_TAG "${release_tag}"

  if [[ "${fast}" == "true" ]]; then
    gate_level=fast
    source_tests=0
    security_scans=0
    zap_scan=0
    open_after=false
  else
    gate_level=full
    source_tests=1
    security_scans=1
    zap_scan=1
  fi
  echo "Building verified staging release ${release_tag} with the ${gate_level} gate."
  FIGMIG_PRODUCTION_ROOT="${runtime_root}" \
  FIGMIG_COMPOSE_PROJECT="${compose_project}" \
  FIGMIG_ENVIRONMENT=staging \
  FIGMIG_JWT_ISSUER=figmig-staging \
  FIGMIG_PRODUCTION_ARTIFACTS="${artifact_directory}" \
  FIGMIG_RUN_SOURCE_TESTS="${source_tests}" \
  FIGMIG_RUN_SECURITY_SCANS="${security_scans}" \
  FIGMIG_RUN_ZAP="${zap_scan}" \
  FIGMIG_KEEP_STACK=1 \
  FIGMIG_SECURITY_EXPECTED_ORIGIN="${public_origin}" \
    "${repository_root}/scripts/production/production-gate.sh"

  write_release_state "${release_tag}" "${source_fingerprint}" "${gate_level}" "${artifact_directory}"
  "${repository_root}/scripts/production/provision-staging-owner.sh"
  "${repository_root}/scripts/production/verify-staging-auth.sh" --local
  if [[ "${open_after}" == "true" ]]; then
    open_gate 1
  else
    "${repository_root}/scripts/production/verify-staging-auth.sh" --providers
    write_gate_state closed deployed-closed
    echo 'Release passed and is running locally; the staging gate remains closed.'
  fi
  deployment_finished=true
  rmdir "${lock_directory}" >/dev/null 2>&1 || true
  trap - EXIT INT TERM
}

command="${1:-status}"
case "${command}" in
  configure)
    ensure_state
    echo "Staging state is isolated under ${runtime_root}."
    ;;
  tunnel-install)
    ensure_state
    FIGMIG_PRODUCTION_ROOT="${runtime_root}" \
      "${repository_root}/scripts/production/install-cloudflared-sidecar.sh"
    ;;
  push)
    push_release "$@"
    ;;
  up)
    ensure_state
    if [[ ! -f "${release_state}" ]]; then
      echo 'No verified staging release exists. Run npm run staging:push first.' >&2
      exit 1
    fi
    figmig_compose "${repository_root}" "${runtime_root}" "${compose_project}" \
      up -d --wait --wait-timeout 420
    open_gate 0
    ;;
  kill|down)
    close_gate kill-switch
    docker rm -f "${tunnel_container}" >/dev/null 2>&1 || true
    if [[ -f "${runtime_environment}" ]]; then
      figmig_compose "${repository_root}" "${runtime_root}" "${compose_project}" down --remove-orphans
    fi
    write_gate_state closed services-down
    echo 'Staging kill switch completed; persistent volumes were preserved.'
    ;;
  gate-open)
    open_gate 0
    ;;
  gate-close)
    close_gate operator-request
    ;;
  gate-status|status)
    show_status
    ;;
  verify)
    ensure_state
    verify_release_state 0
    artifact_directory="$(current_artifact_directory)"
    verify_boundary "${artifact_directory}"
    verify_local_runtime "${artifact_directory}"
    "${repository_root}/scripts/production/verify-staging-auth.sh" --local --providers
    if gate_is_open; then
      verify_public_runtime "${artifact_directory}"
      "${repository_root}/scripts/production/verify-staging-auth.sh" --public
    fi
    ;;
  *)
    echo "Usage: $0 {configure|tunnel-install|push [--fast] [--closed] [--ci]|up|kill|down|gate-open|gate-close|gate-status|status|verify}" >&2
    exit 2
    ;;
esac
