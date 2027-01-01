#!/usr/bin/env bash
set -euo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

usage() {
  cat <<'EOF'
Usage: ./view_fig.sh <file.fig> [--out OUTPUT_DIR]

Validates dependencies and runs the full viewer-preparation flow
for zipped Figma exports and raw `fig-kiwi` `.fig` files.
EOF
}

require_command() {
  local name="$1"
  if ! command -v "$name" >/dev/null 2>&1; then
    echo "Missing required command: $name" >&2
    exit 1
  fi
}

fig_file=""
out_flag=()

while (($#)); do
  case "$1" in
    -h|--help)
      usage
      exit 0
      ;;
    -o|--out)
      if (($# < 2)); then
        echo "Missing value for $1" >&2
        exit 1
      fi
      out_flag=("$1" "$2")
      shift 2
      ;;
    *)
      if [[ -n "$fig_file" ]]; then
        echo "Only one .fig file is supported per run." >&2
        exit 1
      fi
      fig_file="$1"
      shift
      ;;
  esac
done

if [[ -z "$fig_file" ]]; then
  usage >&2
  exit 1
fi

if [[ ! -f "$fig_file" ]]; then
  echo "File not found: $fig_file" >&2
  exit 1
fi

require_command python3
require_command node

if [[ ! -f "$script_dir/figma9.py" ]]; then
  echo "Missing viewer entrypoint: $script_dir/figma9.py" >&2
  exit 1
fi

if [[ ! -f "$script_dir/parse_canvas.cjs" ]]; then
  echo "Missing decoder helper: $script_dir/parse_canvas.cjs" >&2
  exit 1
fi

cmd=(python3 "$script_dir/figma9.py" "$fig_file")

if ((${#out_flag[@]})); then
  cmd+=("${out_flag[@]}")
fi

"${cmd[@]}"
