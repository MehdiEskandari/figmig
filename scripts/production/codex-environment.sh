#!/usr/bin/env bash
set -euo pipefail

repository_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
source "${repository_root}/scripts/production/lib-environment.sh"

runtime_root="${FIGMIG_CODEX_ROOT:-${repository_root}/.figmig-codex}"
compose_project="${FIGMIG_CODEX_PROJECT:-figmig-codex}"
https_port="${FIGMIG_CODEX_HTTPS_PORT:-9443}"
public_origin="https://localhost:${https_port}"
artifact_directory="${repository_root}/artifacts/codex-runtime"
runtime_environment="${runtime_root}/runtime.env"

figmig_assert_runtime_root "${repository_root}" "${runtime_root}"

ensure_state() {
  FIGMIG_PRODUCTION_ROOT="${runtime_root}" \
  FIGMIG_ENVIRONMENT=codex \
  FIGMIG_COMPOSE_PROJECT="${compose_project}" \
  FIGMIG_HTTPS_PORT="${https_port}" \
  FIGMIG_PUBLIC_BASE_URL="${public_origin}" \
  FIGMIG_JWT_ISSUER=figmig-codex \
  FIGMIG_IMAGE_TAG=codex \
    "${repository_root}/scripts/production/setup-local.sh"

  figmig_environment_set "${runtime_environment}" FIGMIG_ENVIRONMENT codex
  figmig_environment_set "${runtime_environment}" FIGMIG_COMPOSE_PROJECT "${compose_project}"
  figmig_environment_set "${runtime_environment}" FIGMIG_HTTPS_PORT "${https_port}"
  figmig_environment_set "${runtime_environment}" FIGMIG_JWT_ISSUER figmig-codex
  figmig_environment_set "${runtime_environment}" FIGMIG_IMAGE_TAG codex
  FIGMIG_PRODUCTION_ROOT="${runtime_root}" \
    "${repository_root}/scripts/production/configure-public-origin.sh" "${public_origin}"
}

verify_boundary() {
  FIGMIG_PRODUCTION_ROOT="${runtime_root}" \
  FIGMIG_COMPOSE_PROJECT="${compose_project}" \
  FIGMIG_SECURITY_EXPECTED_ORIGIN="${public_origin}" \
  FIGMIG_PRODUCTION_ARTIFACTS="${artifact_directory}" \
    node "${repository_root}/scripts/production/verify-security-boundary.mjs"
}

verify_runtime() {
  FIGMIG_PRODUCTION_ROOT="${runtime_root}" \
  FIGMIG_PRODUCTION_URL="${public_origin}" \
  FIGMIG_PRODUCTION_FIXTURE="Digital Health App-1-viewer/canvas.fig" \
  FIGMIG_PRODUCTION_ARTIFACTS="${artifact_directory}" \
    node "${repository_root}/scripts/production/verify-runtime.mjs"
  FIGMIG_PRODUCTION_URL="${public_origin}" \
  FIGMIG_PRODUCTION_ARTIFACTS="${artifact_directory}" \
    node "${repository_root}/scripts/production/verify-browser.mjs"
}

command="${1:-status}"
case "${command}" in
  up)
    ensure_state
    mkdir -p "${artifact_directory}"
    FIGMIG_PRODUCTION_ROOT="${runtime_root}" \
    FIGMIG_ENGINE_PKG="${runtime_root}/engine-pkg" \
      "${repository_root}/scripts/production/build-engine.sh"
    FIGMIG_ENGINE_PKG="${runtime_root}/engine-pkg" \
    FIGMIG_PRODUCTION_ARTIFACTS="${artifact_directory}" \
      node "${repository_root}/scripts/production/build-web.mjs"
    FIGMIG_PRODUCTION_ARTIFACTS="${artifact_directory}" \
      node "${repository_root}/scripts/production/verify-web-dist.mjs"
    figmig_compose "${repository_root}" "${runtime_root}" "${compose_project}" build
    FIGMIG_WEB_IMAGE=figmig-web-production-local:codex \
    FIGMIG_PRODUCTION_ARTIFACTS="${artifact_directory}" \
      "${repository_root}/scripts/production/verify-web-image.sh"
    figmig_compose "${repository_root}" "${runtime_root}" "${compose_project}" \
      up -d --wait --wait-timeout 420
    verify_boundary
    verify_runtime
    echo "Codex environment is ready at ${public_origin}/files/."
    ;;
  down)
    if [[ -f "${runtime_environment}" ]]; then
      figmig_compose "${repository_root}" "${runtime_root}" "${compose_project}" down --remove-orphans
    fi
    echo 'Codex services are down; their isolated volumes were preserved.'
    ;;
  verify)
    ensure_state
    verify_boundary
    verify_runtime
    ;;
  status)
    if [[ ! -f "${runtime_environment}" ]]; then
      echo 'Codex environment has not been initialized.'
      exit 0
    fi
    figmig_compose "${repository_root}" "${runtime_root}" "${compose_project}" ps --all
    ;;
  *)
    echo "Usage: $0 {up|down|verify|status}" >&2
    exit 2
    ;;
esac
