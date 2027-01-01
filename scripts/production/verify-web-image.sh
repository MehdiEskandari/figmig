#!/usr/bin/env bash
set -euo pipefail

repository_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
image_name="${FIGMIG_WEB_IMAGE:-figmig-web-production-local:local}"
artifact_directory="${FIGMIG_PRODUCTION_ARTIFACTS:-${repository_root}/artifacts/production-gate}"
mkdir -p "${artifact_directory}"

configured_user="$(docker image inspect --format '{{.Config.User}}' "${image_name}")"
if [[ "${configured_user}" != "nginx" ]]; then
  echo "Web image must run as nginx, found: ${configured_user:-root}" >&2
  exit 1
fi

docker run --rm --entrypoint /bin/sh "${image_name}" -ec '
  test -f /usr/share/nginx/html/design/index.html
  test -f /usr/share/nginx/html/design/viewer-app.js
  test -f /usr/share/nginx/html/design/engine/pkg/figma_viewer_engine_bg.wasm
  test -f /usr/share/nginx/html/proto/index.html
  test -f /usr/share/nginx/html/proto/viewer-app.js
  test -f /usr/share/nginx/html/proto/engine/pkg/figma_viewer_engine_bg.wasm
  if find /usr/share/nginx/html -type f \( \
      -name "*.map" -o -name "*.d.ts" -o -name "*.md" -o \
      -name "*.rs" -o -name "*.toml" -o -name "*.test.*" -o -name "*.spec.*" \
    \) | grep -q .; then
    echo "Forbidden development file exists in the web image" >&2
    exit 1
  fi
  if grep -r -a -E -q \
    "sourceMappingURL|sourcesContent|window\\.__viewerDebug|window\\.__figmaViewerDebug|__viewerYDoc|figmaViewerEngine|auditExactTextPatch|auditPlane|/Users/|/home/|BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY" \
    /usr/share/nginx/html; then
    echo "Forbidden production marker exists in the web image" >&2
    exit 1
  fi
  find /usr/share/nginx/html -type f | wc -l
' > "${artifact_directory}/web-image-file-count.txt"

if docker history --no-trunc --format '{{.CreatedBy}}' "${image_name}" \
  | grep -E -q 'BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY|POSTGRES_PASSWORD=|AWS_SECRET_ACCESS_KEY='; then
  echo "A credential marker exists in web image history." >&2
  exit 1
fi

docker image inspect "${image_name}" > "${artifact_directory}/web-image-inspect.json"
echo "Production web image verification passed for ${image_name}."
