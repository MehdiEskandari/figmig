#!/usr/bin/env bash
set -euo pipefail

repository_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
artifact_directory="${FIGMIG_PRODUCTION_ARTIFACTS:-${repository_root}/artifacts/production-gate}"
mkdir -p "${artifact_directory}"
docker_repository_root="${repository_root}"
docker_artifact_directory="${artifact_directory}"
scan_mirror_root=''

sync_scan_artifacts() {
  if [[ -z "${scan_mirror_root}" || ! -d "${docker_artifact_directory}" ]]; then
    return
  fi
  mkdir -p "${artifact_directory}"
  rsync -a "${docker_artifact_directory}/" "${artifact_directory}/"
}

finish_security_scan() {
  status=$?
  trap - EXIT
  sync_scan_artifacts
  exit "${status}"
}

# Docker Desktop on macOS can indefinitely block a container start when the
# bind source lives under a user Downloads directory. Keep the authoritative
# checkout untouched, but expose a copy-on-write Git mirror and a generated
# artifact directory from the production runtime root, which Docker can mount
# reliably. Linux and explicitly configured runners keep their direct mounts.
if [[ "$(uname -s)" == 'Darwin' ]]; then
  production_root="${FIGMIG_PRODUCTION_ROOT:-${repository_root}/.figmig-production}"
  scan_mirror_root="${FIGMIG_DOCKER_SCAN_ROOT:-${production_root}/security-scan}"
  production_root="$(node -e 'process.stdout.write(require("path").resolve(process.argv[1]))' "${production_root}")"
  scan_mirror_root="$(node -e 'process.stdout.write(require("path").resolve(process.argv[1]))' "${scan_mirror_root}")"
  case "${production_root}" in
    ''|/|"${repository_root}")
      echo "Refusing unsafe production root for Docker security scan: ${production_root}" >&2
      exit 2
      ;;
  esac
  case "${scan_mirror_root}" in
    "${production_root}/"*) ;;
    *)
      echo "Refusing unsafe Docker security scan mirror: ${scan_mirror_root}" >&2
      exit 2
      ;;
  esac
  docker_repository_root="${scan_mirror_root}/repo"
  docker_artifact_directory="${scan_mirror_root}/artifacts"
  rm -rf "${docker_repository_root}" "${docker_artifact_directory}"
  mkdir -p "${docker_repository_root}" "${docker_artifact_directory}"
  cp -R -c "${repository_root}/.git" "${docker_repository_root}/.git"
  rsync -a --delete \
    --exclude '/.git/' \
    --exclude '/node_modules/' \
    --exclude '/artifacts/' \
    --exclude '/dist/' \
    --exclude '/trash/' \
    --exclude '/.figmig-cache/' \
    --exclude '/.figmig-production/' \
    --exclude '/.figmig-codex/' \
    --exclude '/.figmig-staging/' \
    --exclude '/backend/target/' \
    --exclude '/engine/target/' \
    --exclude '/apps/converter_app/jobs/' \
    "${repository_root}/" "${docker_repository_root}/"
  trap finish_security_scan EXIT
fi

gitleaks_image='ghcr.io/gitleaks/gitleaks:v8.30.1@sha256:c00b6bd0aeb3071cbcb79009cb16a60dd9e0a7c60e2be9ab65d25e6bc8abbb7f'
trivy_image='aquasec/trivy:0.70.0@sha256:be1190afcb28352bfddc4ddeb71470835d16462af68d310f9f4bca710961a41e'
gitleaks_batch_size="${FIGMIG_GITLEAKS_BATCH_SIZE:-5}"
gitleaks_max_target_mb="${FIGMIG_GITLEAKS_MAX_TARGET_MB:-50}"
trivy_retry_attempts="${FIGMIG_TRIVY_RETRY_ATTEMPTS:-3}"
trivy_retry_delay_seconds="${FIGMIG_TRIVY_RETRY_DELAY_SECONDS:-5}"

echo 'Running committed-history secret scan...'
if ! [[ "${gitleaks_batch_size}" =~ ^[1-9][0-9]*$ ]]; then
  echo 'FIGMIG_GITLEAKS_BATCH_SIZE must be a positive integer.' >&2
  exit 2
fi
if ! [[ "${gitleaks_max_target_mb}" =~ ^[1-9][0-9]*$ ]]; then
  echo 'FIGMIG_GITLEAKS_MAX_TARGET_MB must be a positive integer.' >&2
  exit 2
fi
if ! [[ "${trivy_retry_attempts}" =~ ^[1-9][0-9]*$ ]]; then
  echo 'FIGMIG_TRIVY_RETRY_ATTEMPTS must be a positive integer.' >&2
  exit 2
fi
if ! [[ "${trivy_retry_delay_seconds}" =~ ^[0-9]+$ ]]; then
  echo 'FIGMIG_TRIVY_RETRY_DELAY_SECONDS must be a non-negative integer.' >&2
  exit 2
fi

trivy_report_is_complete() {
  local report_path="${docker_artifact_directory}/$1"
  node -e '
    const fs = require("fs");
    try {
      const report = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
      process.exit(report && typeof report === "object" ? 0 : 1);
    } catch (_error) {
      process.exit(1);
    }
  ' "${report_path}"
}

run_trivy_scan() {
  local mount_kind="$1"
  local container_prefix="$2"
  local report_name="$3"
  shift 3

  local attempt=1
  local scan_status=1
  local -a mount_args=(
    -v "${docker_artifact_directory}:/artifacts"
    -v figmig-trivy-cache:/root/.cache/
  )
  if [[ "${mount_kind}" == 'filesystem' ]]; then
    mount_args+=( -v "${docker_repository_root}:/repo:ro" )
  elif [[ "${mount_kind}" == 'image' ]]; then
    mount_args+=( -v /var/run/docker.sock:/var/run/docker.sock )
  else
    echo "Unknown Trivy mount kind: ${mount_kind}" >&2
    return 2
  fi

  while ((attempt <= trivy_retry_attempts)); do
    rm -f "${docker_artifact_directory}/${report_name}"
    if docker run --rm \
      --name "${container_prefix}-${attempt}-$$" \
      "${mount_args[@]}" \
      "${trivy_image}" \
      "$@"; then
      return 0
    else
      scan_status=$?
    fi

    # A complete JSON report means Trivy ran and deliberately returned its
    # configured finding exit code. Retry only transport/init failures that
    # produced no usable report, such as an interrupted OCI DB download.
    if trivy_report_is_complete "${report_name}"; then
      return "${scan_status}"
    fi
    if ((attempt < trivy_retry_attempts)); then
      echo "Trivy transport attempt ${attempt}/${trivy_retry_attempts} failed without a report; retrying with the persistent cache." >&2
      sleep $((trivy_retry_delay_seconds * attempt))
    fi
    attempt=$((attempt + 1))
  done
  return "${scan_status}"
}

commit_count="$(git -C "${repository_root}" rev-list --all --count)"
gitleaks_batch_directory="${docker_artifact_directory}/gitleaks-batches"
rm -rf "${gitleaks_batch_directory}"
mkdir -p "${gitleaks_batch_directory}"
gitleaks_status=0
batch_index=0

for ((skip = 0; skip < commit_count; skip += gitleaks_batch_size)); do
  batch_report="gitleaks-batches/batch-$(printf '%04d' "${batch_index}").json"
  echo "Scanning Git commits $((skip + 1))-$((skip + gitleaks_batch_size > commit_count ? commit_count : skip + gitleaks_batch_size)) of ${commit_count}..."
  set +e
  docker run --rm \
    --name "figmig-gitleaks-$$-$(printf '%04d' "${batch_index}")" \
    -v "${docker_repository_root}:/repo:ro" \
    -v "${docker_artifact_directory}:/artifacts" \
    "${gitleaks_image}" \
    git --redact --no-banner --no-color \
      --max-target-megabytes "${gitleaks_max_target_mb}" \
      --log-opts="--all --max-count=${gitleaks_batch_size} --skip=${skip}" \
      --report-format json \
      --report-path "/artifacts/${batch_report}" \
      /repo
  batch_status=$?
  set -e
  if ((batch_status == 1)); then
    gitleaks_status=1
  elif ((batch_status != 0)); then
    echo "Gitleaks batch ${batch_index} failed with exit code ${batch_status}." >&2
    exit "${batch_status}"
  fi
  batch_index=$((batch_index + 1))
done

node "${repository_root}/scripts/production/merge-gitleaks-reports.mjs" \
  "${gitleaks_batch_directory}" \
  "${docker_artifact_directory}/gitleaks.json"
if ((gitleaks_status != 0)); then
  echo 'Committed-history secret scan found potential credentials; inspect the redacted Gitleaks report.' >&2
fi
security_status="${gitleaks_status}"

echo 'Running filesystem dependency, secret, and configuration scan...'
if run_trivy_scan \
  filesystem \
  figmig-trivy-filesystem \
  trivy-filesystem.json \
  fs /repo \
    --db-repository ghcr.io/aquasecurity/trivy-db:2 \
    --java-db-repository ghcr.io/aquasecurity/trivy-java-db:1 \
    --scanners vuln,misconfig,secret \
    --severity HIGH,CRITICAL \
    --exit-code 1 \
    --format json \
    --output /artifacts/trivy-filesystem.json \
    --skip-dirs /repo/.git \
    --skip-dirs /repo/.figmig-cache \
    --skip-dirs /repo/.figmig-production \
    --skip-dirs /repo/.figmig-codex \
    --skip-dirs /repo/.figmig-staging \
    --skip-dirs /repo/artifacts \
    --skip-dirs /repo/dist \
    --skip-dirs /repo/node_modules \
    --skip-dirs /repo/backend/target \
    --skip-dirs /repo/backend/secrets \
    --skip-dirs /repo/engine/target \
    --skip-dirs /repo/apps/converter_app/jobs \
    --skip-files /repo/backend/.env \
    --skip-dirs /repo/trash; then
  filesystem_scan_status=0
else
  filesystem_scan_status=$?
fi
if ((filesystem_scan_status != 0)); then
  echo "Trivy filesystem scan failed with exit code ${filesystem_scan_status}; inspect its JSON report." >&2
  security_status=1
fi

images=(
  "${FIGMIG_WEB_IMAGE:-figmig-web-production-local:local}"
  "${FIGMIG_BACKEND_IMAGE:-figmig-backend-production-local:local}"
  "${FIGMIG_CONVERTER_IMAGE:-figmig-converter-production-local:local}"
)
for image_name in "${images[@]}"; do
  report_name="$(printf '%s' "${image_name}" | tr '/:' '__')"
  echo "Scanning container image ${image_name}..."
  if run_trivy_scan \
    image \
    "figmig-trivy-image-${report_name}" \
    "trivy-image-${report_name}.json" \
    image "${image_name}" \
      --db-repository ghcr.io/aquasecurity/trivy-db:2 \
      --java-db-repository ghcr.io/aquasecurity/trivy-java-db:1 \
      --severity HIGH,CRITICAL \
      --exit-code 1 \
      --format json \
      --output "/artifacts/trivy-image-${report_name}.json"; then
    image_scan_status=0
  else
    image_scan_status=$?
  fi
  if ((image_scan_status != 0)); then
    echo "Trivy image scan for ${image_name} failed with exit code ${image_scan_status}; inspect its JSON report." >&2
    security_status=1
  fi

  if run_trivy_scan \
    image \
    "figmig-trivy-sbom-${report_name}" \
    "sbom-${report_name}.cdx.json" \
    image "${image_name}" \
      --db-repository ghcr.io/aquasecurity/trivy-db:2 \
      --java-db-repository ghcr.io/aquasecurity/trivy-java-db:1 \
      --format cyclonedx \
      --output "/artifacts/sbom-${report_name}.cdx.json"; then
    sbom_status=0
  else
    sbom_status=$?
  fi
  if ((sbom_status != 0)); then
    echo "SBOM generation for ${image_name} failed with exit code ${sbom_status}." >&2
    security_status=1
  fi
done

if ((security_status != 0)); then
  echo 'One or more security gates failed.' >&2
  exit 1
fi
echo 'Security scans and SBOM generation passed.'
