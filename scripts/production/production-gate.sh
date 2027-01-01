#!/usr/bin/env bash
set -euo pipefail

repository_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
production_root="${FIGMIG_PRODUCTION_ROOT:-${repository_root}/.figmig-production}"
artifact_directory="${FIGMIG_PRODUCTION_ARTIFACTS:-${repository_root}/artifacts/production-gate}"
runtime_environment="${production_root}/runtime.env"
compose_file="${repository_root}/deploy/production/compose.yml"
compose_project="${FIGMIG_COMPOSE_PROJECT:-figmig-production-local}"
run_source_tests="${FIGMIG_RUN_SOURCE_TESTS:-1}"
run_container_build="${FIGMIG_RUN_CONTAINER_BUILD:-1}"
run_security_scans="${FIGMIG_RUN_SECURITY_SCANS:-1}"
run_zap="${FIGMIG_RUN_ZAP:-1}"
keep_stack="${FIGMIG_KEEP_STACK:-0}"
serial_stack_start="${FIGMIG_SERIAL_STACK_START:-}"
if [[ -z "${serial_stack_start}" ]]; then
  if [[ "$(uname -s)" == "Darwin" ]]; then
    serial_stack_start=1
  else
    serial_stack_start=0
  fi
fi
test_prefix="figmig-production-tests-$$"
test_postgres_container="${test_prefix}-postgres"
test_redis_container="${test_prefix}-redis"
test_nats_container="${test_prefix}-nats"
test_minio_container="${test_prefix}-minio"
test_postgres_volume="${test_prefix}-postgres-data"
test_redis_volume="${test_prefix}-redis-data"
test_nats_volume="${test_prefix}-nats-data"
test_minio_volume="${test_prefix}-minio-data"

mkdir -p "${artifact_directory}"
started_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
stack_started=0
test_stack_started=0

compose() {
  FIGMIG_PRODUCTION_ROOT="${production_root}" docker compose \
    --project-name "${compose_project}" \
    --env-file "${runtime_environment}" \
    -f "${compose_file}" \
    "$@"
}

cleanup_test_dependencies() {
  docker rm -f \
    "${test_postgres_container}" \
    "${test_redis_container}" \
    "${test_nats_container}" \
    "${test_minio_container}" >/dev/null 2>&1 || true
  docker volume rm \
    "${test_postgres_volume}" \
    "${test_redis_volume}" \
    "${test_nats_volume}" \
    "${test_minio_volume}" >/dev/null 2>&1 || true
}

wait_for_test_dependency() {
  local container_name="$1"
  shift
  for _ in $(seq 1 60); do
    if (( $# == 0 )); then
      # Let Docker enforce the probe timeout for commands that retry internally.
      if [[ "$(docker inspect --format '{{.State.Health.Status}}' "${container_name}")" == "healthy" ]]; then
        return 0
      fi
    elif docker exec "${container_name}" "$@" >/dev/null 2>&1; then
      return 0
    fi
    if [[ "$(docker inspect --format '{{.State.Running}}' "${container_name}" 2>/dev/null || true)" != "true" ]]; then
      docker logs "${container_name}" >&2 || true
      return 1
    fi
    sleep 1
  done
  docker logs "${container_name}" >&2 || true
  echo "Timed out waiting for ${container_name}" >&2
  return 1
}

run_npm_security_audit() {
  local max_attempts="${FIGMIG_NPM_AUDIT_RETRY_ATTEMPTS:-3}"
  local attempt=1
  local audit_status=1
  local audit_output=''

  if ! [[ "${max_attempts}" =~ ^[1-9][0-9]*$ ]]; then
    echo 'FIGMIG_NPM_AUDIT_RETRY_ATTEMPTS must be a positive integer.' >&2
    return 2
  fi

  while ((attempt <= max_attempts)); do
    if audit_output="$(npm audit --package-lock-only --omit=dev --audit-level=high 2>&1)"; then
      printf '%s\n' "${audit_output}"
      return 0
    else
      audit_status=$?
    fi
    printf '%s\n' "${audit_output}" >&2
    if ((attempt < max_attempts)); then
      echo "npm audit attempt ${attempt}/${max_attempts} failed; retrying after a short backoff." >&2
      sleep $((attempt * 2))
    fi
    attempt=$((attempt + 1))
  done
  return "${audit_status}"
}

service_container_id() {
  compose ps --all --quiet "$1" | head -n 1
}

wait_for_service_health() {
  service_name="$1"
  container_id="$(service_container_id "${service_name}")"
  if [[ -z "${container_id}" ]]; then
    echo "Missing container for ${service_name}" >&2
    return 1
  fi
  for _ in $(seq 1 420); do
    read -r container_status health_status exit_code < <(
      docker inspect --format \
        '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}} {{.State.ExitCode}}' \
        "${container_id}"
    )
    if [[ "${container_status}" == "running" \
      && ("${health_status}" == "healthy" || "${health_status}" == "none") ]]; then
      return 0
    fi
    if [[ "${container_status}" == "exited" \
      || "${container_status}" == "dead" \
      || "${health_status}" == "unhealthy" ]]; then
      compose logs --no-color "${service_name}" >&2 || true
      echo "${service_name} failed: status=${container_status} health=${health_status} exit=${exit_code}" >&2
      return 1
    fi
    sleep 1
  done
  compose logs --no-color "${service_name}" >&2 || true
  echo "Timed out waiting for ${service_name}" >&2
  return 1
}

wait_for_service_completion() {
  service_name="$1"
  container_id="$(service_container_id "${service_name}")"
  if [[ -z "${container_id}" ]]; then
    echo "Missing container for ${service_name}" >&2
    return 1
  fi
  for _ in $(seq 1 420); do
    read -r container_status exit_code < <(
      docker inspect --format '{{.State.Status}} {{.State.ExitCode}}' "${container_id}"
    )
    if [[ "${container_status}" == "exited" && "${exit_code}" == "0" ]]; then
      return 0
    fi
    if [[ "${container_status}" == "dead" \
      || ("${container_status}" == "exited" && "${exit_code}" != "0") ]]; then
      compose logs --no-color "${service_name}" >&2 || true
      echo "${service_name} failed: status=${container_status} exit=${exit_code}" >&2
      return 1
    fi
    sleep 1
  done
  compose logs --no-color "${service_name}" >&2 || true
  echo "Timed out waiting for ${service_name}" >&2
  return 1
}

start_stack_serially() {
  compose create
  for service_name in postgres redis nats minio figma-converter-web prometheus; do
    compose start "${service_name}"
    wait_for_service_health "${service_name}"
  done
  for service_name in minio-bootstrap migrate; do
    compose start "${service_name}"
    wait_for_service_completion "${service_name}"
  done
  for service_name in figma-api figma-realtime figma-worker web; do
    compose start "${service_name}"
    wait_for_service_health "${service_name}"
  done
}

collect_failure_evidence() {
  if [[ "${stack_started}" == "1" ]]; then
    compose ps --all > "${artifact_directory}/compose-ps-failure.txt" 2>&1 || true
    compose logs --no-color > "${artifact_directory}/compose-logs-failure.txt" 2>&1 || true
  fi
}

cleanup() {
  gate_status=$?
  trap - EXIT INT TERM
  if [[ "${test_stack_started}" == "1" ]]; then
    cleanup_test_dependencies
  fi
  if [[ "${gate_status}" -ne 0 ]]; then
    collect_failure_evidence
  fi
  if [[ "${stack_started}" == "1" && "${keep_stack}" != "1" ]]; then
    compose down --remove-orphans >/dev/null 2>&1 || true
  fi
  exit "${gate_status}"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

for command_name in docker node npm cargo rustc rustup wasm-pack openssl; do
  if ! command -v "${command_name}" >/dev/null 2>&1; then
    echo "Missing required command: ${command_name}" >&2
    exit 1
  fi
done
docker info >/dev/null
docker compose version >/dev/null

cd "${repository_root}"
./scripts/production/setup-local.sh
FIGMIG_PRODUCTION_ROOT="${production_root}" docker compose \
  --project-name "${compose_project}" \
  --env-file "${runtime_environment}" \
  -f "${compose_file}" \
  config --quiet
FIGMIG_COMPOSE_PROJECT="${compose_project}" \
FIGMIG_PRODUCTION_ROOT="${production_root}" \
FIGMIG_PRODUCTION_ARTIFACTS="${artifact_directory}" \
  node scripts/production/verify-security-boundary.mjs
node --test scripts/production/csp-regression.test.mjs scripts/production/static-assets.test.mjs apps/viewer_app/offline-static-release.test.mjs

if [[ "${run_source_tests}" == "1" ]]; then
  echo '== Source and dependency tests =='
  npm test
  run_npm_security_audit
  cargo +1.91.1 test --manifest-path engine/Cargo.toml --locked

  echo '== Disposable backend integration dependencies =='
  test_stack_started=1
  postgres_password="$(awk -F= '$1 == "POSTGRES_PASSWORD" { print $2; exit }' "${runtime_environment}")"
  redis_password="$(awk -F= '$1 == "REDIS_PASSWORD" { print $2; exit }' "${runtime_environment}")"
  minio_root_user="$(awk -F= '$1 == "MINIO_ROOT_USER" { print $2; exit }' "${runtime_environment}")"
  minio_root_password="$(awk -F= '$1 == "MINIO_ROOT_PASSWORD" { print $2; exit }' "${runtime_environment}")"
  test_postgres_port="${FIGMIG_TEST_POSTGRES_PORT:-55432}"
  test_redis_port="${FIGMIG_TEST_REDIS_PORT:-56379}"
  test_nats_port="${FIGMIG_TEST_NATS_PORT:-54222}"
  test_minio_port="${FIGMIG_TEST_MINIO_PORT:-59000}"

  docker volume create "${test_postgres_volume}" >/dev/null
  docker volume create "${test_redis_volume}" >/dev/null
  docker volume create "${test_nats_volume}" >/dev/null
  docker volume create "${test_minio_volume}" >/dev/null
  docker run -d \
    --name "${test_postgres_container}" \
    -e POSTGRES_DB=figmig \
    -e POSTGRES_USER=figmig \
    -e POSTGRES_PASSWORD="${postgres_password}" \
    -p "127.0.0.1:${test_postgres_port}:5432" \
    -v "${test_postgres_volume}:/var/lib/postgresql/data" \
    'postgres@sha256:57c72fd2a128e416c7fcc499958864df5301e940bca0a56f58fddf30ffc07777' >/dev/null
  docker run -d \
    --name "${test_redis_container}" \
    -p "127.0.0.1:${test_redis_port}:6379" \
    -v "${test_redis_volume}:/data" \
    'redis@sha256:6ab0b6e7381779332f97b8ca76193e45b0756f38d4c0dcda72dbb3c32061ab99' \
    redis-server --appendonly yes --requirepass "${redis_password}" >/dev/null
  docker run -d \
    --name "${test_nats_container}" \
    -p "127.0.0.1:${test_nats_port}:4222" \
    -v "${test_nats_volume}:/data" \
    'nats@sha256:b83efabe3e7def1e0a4a31ec6e078999bb17c80363f881df35edc70fcb6bb927' \
    --jetstream --store_dir=/data --http_port=8222 >/dev/null
  docker run -d \
    --name "${test_minio_container}" \
    -e MINIO_ROOT_USER="${minio_root_user}" \
    -e MINIO_ROOT_PASSWORD="${minio_root_password}" \
    -p "127.0.0.1:${test_minio_port}:9000" \
    -v "${test_minio_volume}:/data" \
    --health-cmd 'mc ready local' --health-interval 2s --health-timeout 3s --health-retries 30 \
    'ghcr.io/coollabsio/minio@sha256:69b55a1c1c5dc285ce04db96689f5b2102317fc77a50680a1874ca6efd1c87f9' \
    server /data >/dev/null

  wait_for_test_dependency "${test_postgres_container}" pg_isready -U figmig -d figmig
  wait_for_test_dependency "${test_redis_container}" redis-cli -a "${redis_password}" --no-auth-warning ping
  wait_for_test_dependency "${test_nats_container}" wget -qO- http://127.0.0.1:8222/healthz
  wait_for_test_dependency "${test_minio_container}"
  docker exec "${test_postgres_container}" \
    psql -U figmig -d figmig -v ON_ERROR_STOP=1 \
      -c 'CREATE EXTENSION IF NOT EXISTS citext;' >/dev/null

  test_database_url="postgres://figmig:${postgres_password}@127.0.0.1:${test_postgres_port}/figmig"
  test_redis_url="redis://:${redis_password}@127.0.0.1:${test_redis_port}"
  test_nats_url="nats://127.0.0.1:${test_nats_port}"
  test_s3_endpoint="http://127.0.0.1:${test_minio_port}"

  DATABASE_URL="${test_database_url}" \
  SQLX_OFFLINE=true \
    cargo +1.91.1 run \
      --manifest-path backend/Cargo.toml \
      -p figma-cli \
      --bin figma-cli \
      -- migrate
  DATABASE_URL="${test_database_url}" \
  REDIS_URL="${test_redis_url}" \
  NATS_URL="${test_nats_url}" \
  S3_ENDPOINT="${test_s3_endpoint}" \
  S3_REGION=us-east-1 \
  S3_FORCE_PATH_STYLE=true \
  AWS_ACCESS_KEY_ID="${minio_root_user}" \
  AWS_SECRET_ACCESS_KEY="${minio_root_password}" \
    SQLX_OFFLINE=true \
    cargo +1.91.1 test \
      --manifest-path backend/Cargo.toml \
      --workspace \
      --locked

  cleanup_test_dependencies
  test_stack_started=0
fi

echo '== Reproducible production WASM =='
FIGMIG_PRODUCTION_ROOT="${production_root}" \
FIGMIG_ENGINE_PKG="${production_root}/engine-pkg" \
  ./scripts/production/build-engine.sh

echo '== Browser production artifact =='
FIGMIG_ENGINE_PKG="${production_root}/engine-pkg" \
FIGMIG_PRODUCTION_ARTIFACTS="${artifact_directory}" \
  node scripts/production/build-web.mjs
FIGMIG_PRODUCTION_ARTIFACTS="${artifact_directory}" \
  node scripts/production/verify-web-dist.mjs

echo '== Production container images =='
if [[ "${run_container_build}" == "1" ]]; then
  compose build --pull
fi
image_tag="$(awk -F= '$1 == "FIGMIG_IMAGE_TAG" { print $2; exit }' "${runtime_environment}")"
image_tag="${image_tag:-local}"
FIGMIG_WEB_IMAGE="figmig-web-production-local:${image_tag}" \
FIGMIG_PRODUCTION_ARTIFACTS="${artifact_directory}" \
  ./scripts/production/verify-web-image.sh

echo '== Isolated production-like stack =='
stack_started=1
if [[ "${serial_stack_start}" == "1" ]]; then
  start_stack_serially
else
  compose up -d --wait --wait-timeout 420
fi
compose ps --all > "${artifact_directory}/compose-ps.txt"

https_port="$(awk -F= '$1 == "FIGMIG_HTTPS_PORT" { print $2; exit }' "${runtime_environment}")"
https_port="${https_port:-8443}"
expected_public_origin="$(awk -F= '$1 == "FIGMIG_PUBLIC_BASE_URL" { sub(/^[^=]*=/, ""); print; exit }' "${runtime_environment}")"
FIGMIG_PRODUCTION_ROOT="${production_root}" \
FIGMIG_PRODUCTION_URL="https://localhost:${https_port}" \
FIGMIG_PRODUCTION_EXPECTED_PUBLIC_ORIGIN="${expected_public_origin}" \
FIGMIG_PRODUCTION_ARTIFACTS="${artifact_directory}" \
  node scripts/production/verify-runtime.mjs
FIGMIG_PRODUCTION_URL="https://localhost:${https_port}" \
FIGMIG_PRODUCTION_ARTIFACTS="${artifact_directory}" \
  node scripts/production/verify-browser.mjs

published_ports="$(compose ps --format json | node -e '
  let source = "";
  process.stdin.on("data", chunk => { source += chunk; });
  process.stdin.on("end", () => {
    const trimmed = source.trim();
    let records = [];
    if (trimmed) {
      try {
        const parsed = JSON.parse(trimmed);
        records = Array.isArray(parsed) ? parsed : [parsed];
      } catch {
        records = trimmed.split(/\n+/).filter(Boolean).map(line => JSON.parse(line));
      }
    }
    const publishers = records.flatMap(record => record.Publishers || []);
    process.stdout.write(JSON.stringify(publishers));
  });
')"
node -e '
  const publishers = JSON.parse(process.argv[1]);
  const expectedPort = Number(process.argv[2]);
  const published = publishers.filter(entry => Number(entry.PublishedPort) > 0);
  const unexpected = published.filter(entry => (
    Number(entry.PublishedPort) !== expectedPort
    || !["127.0.0.1", "::1"].includes(String(entry.URL || ""))
  ));
  if (unexpected.length) {
    console.error("Unexpected production host ports:", unexpected);
    process.exit(1);
  }
  if (!published.some(entry => Number(entry.PublishedPort) === expectedPort)) {
    console.error(`Expected loopback HTTPS port ${expectedPort} was not published.`);
    process.exit(1);
  }
' "${published_ports}" "${https_port}"

if [[ "${run_security_scans}" == "1" ]]; then
  echo '== Secret, dependency, configuration, and image scans =='
  FIGMIG_WEB_IMAGE="figmig-web-production-local:${image_tag}" \
  FIGMIG_BACKEND_IMAGE="figmig-backend-production-local:${image_tag}" \
  FIGMIG_CONVERTER_IMAGE="figmig-converter-production-local:${image_tag}" \
  FIGMIG_PRODUCTION_ARTIFACTS="${artifact_directory}" \
    ./scripts/production/security-scan.sh
fi

if [[ "${run_zap}" == "1" ]]; then
  echo '== OWASP ZAP passive baseline =='
  FIGMIG_PRODUCTION_ARTIFACTS="${artifact_directory}" \
    ./scripts/production/zap-baseline.sh
fi

finished_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
node -e '
  const fs = require("fs");
  const output = process.argv[1];
  fs.writeFileSync(output, `${JSON.stringify({
    schema: 1,
    status: "passed",
    startedAt: process.argv[2],
    finishedAt: process.argv[3],
    sourceTests: process.argv[4] === "1",
    securityScans: process.argv[5] === "1",
    zapBaseline: process.argv[6] === "1",
    containerBuild: process.argv[7] === "1",
  }, null, 2)}\n`);
' "${artifact_directory}/production-gate-result.json" "${started_at}" "${finished_at}" "${run_source_tests}" "${run_security_scans}" "${run_zap}" "${run_container_build}"

echo "Production gate passed. Evidence: ${artifact_directory}"
