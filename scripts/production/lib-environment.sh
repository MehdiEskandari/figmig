#!/usr/bin/env bash

figmig_environment_get() {
  local environment_file="$1"
  local key="$2"
  local fallback="${3:-}"
  local value=""
  if [[ -f "${environment_file}" ]]; then
    value="$(awk -F= -v key="${key}" '$1 == key { sub(/^[^=]*=/, ""); print; exit }' "${environment_file}")"
  fi
  printf '%s' "${value:-${fallback}}"
}

figmig_environment_set() {
  local environment_file="$1"
  local key="$2"
  local value="$3"
  local environment_directory
  local temporary_file
  if [[ ! "${key}" =~ ^[A-Z][A-Z0-9_]*$ ]] || [[ "${value}" == *$'\n'* ]]; then
    echo "Refusing invalid environment assignment for ${key}." >&2
    return 2
  fi
  environment_directory="$(dirname "${environment_file}")"
  mkdir -p "${environment_directory}"
  temporary_file="$(mktemp "${environment_directory}/runtime.env.XXXXXX")"
  if [[ -f "${environment_file}" ]]; then
    awk -v key="${key}" -v value="${value}" '
      BEGIN { replaced = 0 }
      index($0, key "=") == 1 {
        if (!replaced) {
          print key "=" value
          replaced = 1
        }
        next
      }
      { print }
      END { if (!replaced) print key "=" value }
    ' "${environment_file}" > "${temporary_file}"
  else
    printf '%s=%s\n' "${key}" "${value}" > "${temporary_file}"
  fi
  chmod 600 "${temporary_file}"
  mv "${temporary_file}" "${environment_file}"
}

figmig_assert_runtime_root() {
  local repository_root="$1"
  local runtime_root="$2"
  case "${runtime_root}" in
    "${repository_root}"|/|"")
      echo "Refusing unsafe runtime root: ${runtime_root}" >&2
      return 1
      ;;
  esac
  if [[ "${runtime_root}" != /* ]]; then
    echo "Runtime root must be an absolute path: ${runtime_root}" >&2
    return 1
  fi
  if [[ "${runtime_root}" != "${repository_root}/"* ]]; then
    case "$(basename "${runtime_root}")" in
      .figmig-codex|.figmig-staging|.figmig-production) ;;
      *)
        echo "External runtime roots must use a dedicated .figmig-* directory: ${runtime_root}" >&2
        return 1
        ;;
    esac
  fi
}

figmig_compose() {
  local repository_root="$1"
  local runtime_root="$2"
  local compose_project="$3"
  shift 3
  FIGMIG_PRODUCTION_ROOT="${runtime_root}" docker compose \
    --project-name "${compose_project}" \
    --env-file "${runtime_root}/runtime.env" \
    -f "${repository_root}/deploy/production/compose.yml" \
    "$@"
}

figmig_wait_container_healthy() {
  local container_name="$1"
  local timeout_seconds="${2:-90}"
  local deadline=$((SECONDS + timeout_seconds))
  local state=""
  local health=""
  while ((SECONDS < deadline)); do
    state="$(docker inspect --format '{{.State.Status}}' "${container_name}" 2>/dev/null || true)"
    health="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "${container_name}" 2>/dev/null || true)"
    if [[ "${state}" == "running" && ("${health}" == "healthy" || "${health}" == "none") ]]; then
      return 0
    fi
    if [[ "${state}" == "exited" || "${state}" == "dead" ]]; then
      docker logs "${container_name}" >&2 2>/dev/null || true
      return 1
    fi
    sleep 2
  done
  docker logs "${container_name}" >&2 2>/dev/null || true
  echo "Timed out waiting for ${container_name} to become healthy." >&2
  return 1
}

figmig_utc_now() {
  date -u +%Y-%m-%dT%H:%M:%SZ
}
