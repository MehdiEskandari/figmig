#!/usr/bin/env bash
set -euo pipefail

repository_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
artifact_directory="${FIGMIG_PRODUCTION_ARTIFACTS:-${repository_root}/artifacts/production-gate}"
compose_project="${COMPOSE_PROJECT_NAME:-figmig-production-local}"
zap_image='ghcr.io/zaproxy/zaproxy:2.17.0@sha256:8d387b1a63e3425beef4846e39719f5af2a787753af2d8b6558c6257d7a577a2'
mkdir -p "${artifact_directory}"
docker_artifact_directory="${artifact_directory}"
zap_mirror_root=''

sync_zap_artifacts() {
  if [[ -z "${zap_mirror_root}" || ! -d "${docker_artifact_directory}" ]]; then
    return
  fi
  mkdir -p "${artifact_directory}"
  rsync -a --include 'zap-baseline.*' --exclude '*' \
    "${docker_artifact_directory}/" "${artifact_directory}/"
}

finish_zap_baseline() {
  local status=$?
  trap - EXIT
  sync_zap_artifacts
  exit "${status}"
}

# Docker Desktop on macOS can leave a container in Created forever when a
# bind source lives below Downloads. Write reports under the already-isolated
# production runtime root and sync only ZAP outputs back to the authoritative
# artifact directory. Other platforms retain the direct bind.
if [[ "$(uname -s)" == 'Darwin' ]]; then
  production_root="${FIGMIG_PRODUCTION_ROOT:-${repository_root}/.figmig-production}"
  zap_mirror_root="${FIGMIG_DOCKER_ZAP_ROOT:-${production_root}/zap-baseline}"
  production_root="$(node -e 'process.stdout.write(require("path").resolve(process.argv[1]))' "${production_root}")"
  zap_mirror_root="$(node -e 'process.stdout.write(require("path").resolve(process.argv[1]))' "${zap_mirror_root}")"
  case "${production_root}" in
    ''|/|"${repository_root}")
      echo "Refusing unsafe production root for Docker ZAP scan: ${production_root}" >&2
      exit 2
      ;;
  esac
  case "${zap_mirror_root}" in
    "${production_root}/"*) ;;
    *)
      echo "Refusing unsafe Docker ZAP mirror: ${zap_mirror_root}" >&2
      exit 2
      ;;
  esac
  docker_artifact_directory="${zap_mirror_root}/artifacts"
  rm -rf "${docker_artifact_directory}"
  mkdir -p "${docker_artifact_directory}"
  trap finish_zap_baseline EXIT
fi

rm -f \
  "${artifact_directory}/zap-baseline.html" \
  "${artifact_directory}/zap-baseline.md" \
  "${artifact_directory}/zap-baseline.json"

docker run --rm \
  --network "${compose_project}_application" \
  -v "${docker_artifact_directory}:/zap/wrk:rw" \
  "${zap_image}" \
  zap-baseline.py \
    -t https://web:8443/files/ \
    -m 1 \
    -T 5 \
    -I \
    -s \
    -r zap-baseline.html \
    -w zap-baseline.md \
    -J zap-baseline.json

echo 'OWASP ZAP passive baseline completed without a failing alert.'
