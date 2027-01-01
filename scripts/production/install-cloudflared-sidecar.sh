#!/usr/bin/env bash
set -euo pipefail

repository_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
production_root="${FIGMIG_PRODUCTION_ROOT:-${repository_root}/.figmig-production}"
runtime_directory="${production_root}/cloudflared"
cloudflared_version="${CLOUDFLARED_VERSION:-2026.7.2}"

if [[ ! "${cloudflared_version}" =~ ^[0-9]{4}\.[0-9]+\.[0-9]+$ ]]; then
  echo "CLOUDFLARED_VERSION must look like 2026.7.2" >&2
  exit 2
fi
for command_name in curl docker jq; do
  if ! command -v "${command_name}" >/dev/null 2>&1; then
    echo "${command_name} is required." >&2
    exit 1
  fi
done

docker_architecture="$(docker version --format '{{.Server.Arch}}')"
case "${docker_architecture}" in
  arm64|aarch64) release_asset="cloudflared-linux-arm64" ;;
  amd64|x86_64) release_asset="cloudflared-linux-amd64" ;;
  *)
    echo "Unsupported Docker architecture: ${docker_architecture}" >&2
    exit 1
    ;;
esac

mkdir -p "${runtime_directory}"
chmod 700 "${runtime_directory}"
target_binary="${runtime_directory}/${release_asset}"
release_api="https://api.github.com/repos/cloudflare/cloudflared/releases/tags/${cloudflared_version}"
release_metadata="$(curl -fsSL --retry 3 --connect-timeout 10 --max-time 60 "${release_api}")"
asset_metadata="$(
  printf '%s' "${release_metadata}" \
    | jq -r --arg asset "${release_asset}" \
      '.assets[] | select(.name == $asset) | [.digest, .browser_download_url] | @tsv'
)"
expected_digest="${asset_metadata%%$'\t'*}"
download_url="${asset_metadata#*$'\t'}"
expected_sha256="${expected_digest#sha256:}"
if [[ ! "${expected_sha256}" =~ ^[a-f0-9]{64}$ || ! "${download_url}" =~ ^https://github\.com/cloudflare/cloudflared/ ]]; then
  echo "Cloudflare release metadata did not contain a verifiable ${release_asset} asset." >&2
  exit 1
fi

sha256_of() {
  if command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1" | awk '{print $1}'
  else
    sha256sum "$1" | awk '{print $1}'
  fi
}

if [[ -f "${target_binary}" && "$(sha256_of "${target_binary}")" == "${expected_sha256}" ]]; then
  echo "Verified existing ${release_asset} ${cloudflared_version}."
  exit 0
fi

temporary_binary="$(mktemp "${runtime_directory}/cloudflared.download.XXXXXX")"
cleanup() {
  rm -f "${temporary_binary}"
}
trap cleanup EXIT
curl -fL --retry 3 --connect-timeout 10 --max-time 180 \
  -o "${temporary_binary}" "${download_url}"
actual_sha256="$(sha256_of "${temporary_binary}")"
if [[ "${actual_sha256}" != "${expected_sha256}" ]]; then
  echo "Cloudflared checksum mismatch." >&2
  exit 1
fi
chmod 700 "${temporary_binary}"
mv "${temporary_binary}" "${target_binary}"
trap - EXIT

echo "Installed and verified ${release_asset} ${cloudflared_version}."
