#!/usr/bin/env bash
set -Eeuo pipefail

SQLITE_PROBE='import { DatabaseSync } from "node:sqlite"; const database = new DatabaseSync(":memory:"); database.close();'

resolve_command() {
  local candidate="$1"
  if [[ "$candidate" == */* ]]; then
    printf '%s\n' "$candidate"
    return 0
  fi
  command -v "$candidate" 2>/dev/null || return 1
}

supports_node_sqlite() {
  local candidate="$1"
  [[ -x "$candidate" ]] || return 1
  "$candidate" --input-type=module --eval "$SQLITE_PROBE" >/dev/null 2>&1
}

node_version_key() {
  local candidate="$1"
  local version major minor patch
  version="$("$candidate" --print 'process.versions.node' 2>/dev/null || true)"
  version="${version%%-*}"
  IFS='.' read -r major minor patch <<<"$version"
  [[ "$major" =~ ^[0-9]+$ ]] || major=0
  [[ "$minor" =~ ^[0-9]+$ ]] || minor=0
  [[ "$patch" =~ ^[0-9]+$ ]] || patch=0
  printf '%06d%06d%06d\n' "$major" "$minor" "$patch"
}

select_node_bin() {
  local candidate resolved_candidate

  if [[ -n "${FIGMA_PARITY_OPS_NODE_BIN:-}" ]]; then
    resolved_candidate="$(resolve_command "$FIGMA_PARITY_OPS_NODE_BIN" || true)"
    if [[ -z "$resolved_candidate" || ! -x "$resolved_candidate" ]]; then
      printf '[parity-ops-node] FIGMA_PARITY_OPS_NODE_BIN is not executable: %s\n' \
        "$FIGMA_PARITY_OPS_NODE_BIN" >&2
      return 1
    fi
    if ! supports_node_sqlite "$resolved_candidate"; then
      printf '[parity-ops-node] FIGMA_PARITY_OPS_NODE_BIN lacks a working node:sqlite runtime: %s\n' \
        "$resolved_candidate" >&2
      return 1
    fi
    printf '%s\n' "$resolved_candidate"
    return 0
  fi

  resolved_candidate="$(command -v node 2>/dev/null || true)"
  if [[ -n "$resolved_candidate" ]] && supports_node_sqlite "$resolved_candidate"; then
    printf '%s\n' "$resolved_candidate"
    return 0
  fi

  local best_candidate=""
  local best_key=""
  local candidate_key
  local -a nvm_candidates=()
  if [[ -n "${HOME:-}" ]]; then
    shopt -s nullglob
    nvm_candidates=("$HOME"/.nvm/versions/node/*/bin/node)
    shopt -u nullglob
  fi

  for candidate in "${nvm_candidates[@]}"; do
    supports_node_sqlite "$candidate" || continue
    candidate_key="$(node_version_key "$candidate")"
    if [[ -z "$best_candidate" || "$candidate_key" > "$best_key" ]]; then
      best_candidate="$candidate"
      best_key="$candidate_key"
    fi
  done

  if [[ -n "$best_candidate" ]]; then
    printf '%s\n' "$best_candidate"
    return 0
  fi

  printf '%s\n' \
    '[parity-ops-node] No Node.js runtime with a working node:sqlite module was found.' \
    '[parity-ops-node] Install a current Node release with nvm or set FIGMA_PARITY_OPS_NODE_BIN.' >&2
  return 1
}

NODE_BIN="$(select_node_bin)"
exec "$NODE_BIN" "$@"
