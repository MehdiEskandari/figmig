#!/usr/bin/env bash
set -euo pipefail

repository_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
production_root="${FIGMIG_PRODUCTION_ROOT:-${repository_root}/.figmig-production}"
runtime_environment="${production_root}/runtime.env"
runtime_directory="${production_root}/cloudflared"
tunnel_config="${runtime_directory}/config.yml"
container_name="figmig-staging-tunnel"
compose_project="${FIGMIG_COMPOSE_PROJECT:-figmig-production-local}"
if [[ -f "${runtime_environment}" ]]; then
  configured_project="$(awk -F= '$1 == "FIGMIG_COMPOSE_PROJECT" { print $2; exit }' "${runtime_environment}")"
  configured_image_tag="$(awk -F= '$1 == "FIGMIG_IMAGE_TAG" { print $2; exit }' "${runtime_environment}")"
  compose_project="${configured_project:-${compose_project}}"
  image_tag="${configured_image_tag:-${FIGMIG_IMAGE_TAG:-local}}"
else
  image_tag="${FIGMIG_IMAGE_TAG:-local}"
fi
compose_network="${compose_project}_edge"
sidecar_image="figmig-converter-production-local:${image_tag}"
tunnel_protocol="${FIGMIG_TUNNEL_PROTOCOL:-auto}"
tunnel_region="${FIGMIG_TUNNEL_REGION:-}"
detach=false

if [[ "${1:-}" == "--detach" ]]; then
  detach=true
elif [[ -n "${1:-}" ]]; then
  echo "Usage: $0 [--detach]" >&2
  exit 2
fi
if [[ "${tunnel_protocol}" != "auto" && "${tunnel_protocol}" != "quic" && "${tunnel_protocol}" != "http2" ]]; then
  echo "FIGMIG_TUNNEL_PROTOCOL must be auto, quic, or http2." >&2
  exit 2
fi
if [[ -n "${tunnel_region}" && "${tunnel_region}" != "us" ]]; then
  echo "FIGMIG_TUNNEL_REGION must be empty or us." >&2
  exit 2
fi
if [[ ! -f "${tunnel_config}" ]]; then
  echo "Missing ${tunnel_config}. Create it from deploy/production/cloudflared.example.yml." >&2
  exit 1
fi

tunnel_id="$(awk '$1 == "tunnel:" { print $2; exit }' "${tunnel_config}")"
if [[ ! "${tunnel_id}" =~ ^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$ ]]; then
  echo "The tunnel config does not contain a valid tunnel UUID." >&2
  exit 1
fi

cloudflared_home="${FIGMIG_CLOUDFLARED_HOME:-${HOME}/.cloudflared}"
tunnel_credentials="${FIGMIG_TUNNEL_CREDENTIALS:-${cloudflared_home}/${tunnel_id}.json}"
if [[ ! -f "${tunnel_credentials}" ]]; then
  echo "Missing tunnel credentials: ${tunnel_credentials}" >&2
  exit 1
fi
if [[ ! -f "${production_root}/tls/tls.crt" ]]; then
  echo "Missing local TLS certificate. Run npm run production:build first." >&2
  exit 1
fi
if ! docker network inspect "${compose_network}" >/dev/null 2>&1; then
  echo "The production-like stack is not running (${compose_network} is missing)." >&2
  exit 1
fi
if ! docker image inspect "${sidecar_image}" >/dev/null 2>&1; then
  echo "Missing ${sidecar_image}. Run npm run production:gate first." >&2
  exit 1
fi

docker_architecture="$(docker version --format '{{.Server.Arch}}')"
case "${docker_architecture}" in
  arm64|aarch64) release_asset="cloudflared-linux-arm64" ;;
  amd64|x86_64) release_asset="cloudflared-linux-amd64" ;;
  *)
    echo "Unsupported Docker architecture: ${docker_architecture}" >&2
    exit 1
    ;;
esac
cloudflared_binary="${runtime_directory}/${release_asset}"
if [[ ! -x "${cloudflared_binary}" ]]; then
  "${repository_root}/scripts/production/install-cloudflared-sidecar.sh"
fi

if docker container inspect "${container_name}" >/dev/null 2>&1; then
  if [[ "$(docker inspect --format '{{.State.Running}}' "${container_name}")" == "true" ]]; then
    echo "${container_name} is already running."
    exit 0
  fi
  docker rm "${container_name}" >/dev/null
fi

docker_arguments=(
  run
  --name "${container_name}"
  --user 0:0
  --network "${compose_network}"
  --dns 127.0.0.1
  --read-only
  --tmpfs /tmp:rw,noexec,nosuid,size=32m
  --security-opt no-new-privileges
  --cap-drop ALL
  --cap-add NET_BIND_SERVICE
  --health-cmd "python3 -c 'import urllib.request; urllib.request.urlopen(\"http://127.0.0.1:20241/ready\", timeout=3).read()'"
  --health-interval 30s
  --health-timeout 5s
  --health-retries 3
  --health-start-period 15s
  --entrypoint /bin/sh
  -v "${repository_root}/scripts/production/doh-dns-proxy.py:/runtime/doh-dns-proxy.py:ro"
  -v "${cloudflared_binary}:/runtime/cloudflared:ro"
  -v "${tunnel_config}:/etc/cloudflared/config.yml:ro"
  -v "${tunnel_credentials}:/etc/cloudflared/credentials.json:ro"
  -v "${production_root}/tls/tls.crt:/etc/cloudflared/tls.crt:ro"
)
if [[ "${detach}" == "true" ]]; then
  docker_arguments+=(--detach --restart unless-stopped)
else
  docker_arguments+=(--rm)
fi
docker_arguments+=(
  "${sidecar_image}"
  -ec
  "python3 /runtime/doh-dns-proxy.py --port 53 & sleep 0.2; exec /runtime/cloudflared --config /etc/cloudflared/config.yml tunnel --protocol ${tunnel_protocol}${tunnel_region:+ --region ${tunnel_region}} run ${tunnel_id}"
)

exec docker "${docker_arguments[@]}"
