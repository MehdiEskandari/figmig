#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

MANIFEST_PATH=""
SUMMARY_PATH=""
OUT_DIR="trash/render-regression-audit"
RUN_VISUAL="0"
FRAME_IDS=""
FIGMA_URL=""
CLONE_URL=""
PAGE_NAME=""
MAX_FRAMES="6"
FAIL_ON_UNKNOWN="0"
PAGE_ID=""

usage() {
  cat >&2 <<USAGE
Usage:
  scripts/run_render_regression_audit.sh --manifest <manifest.json> [options]

Options:
  --summary <summary.json>  Optional summary path.
  --out <dir>              Output directory. Default: trash/render-regression-audit
  --visual                 Also run frame_visual_audit.js through CDP.
  --figma-url <url>        Figma file URL for visual audit.
  --clone-url <url>        Local viewer URL for visual audit.
  --page <name>            Page name for visual audit.
  --page-id <id>           Page/canvas id for inventory filtering.
  --frames <ids>           Comma-separated frame ids for visual audit.
  --max-frames <n>         Max frames for visual audit. Default: 6
  --fail-on-unknown        Fail inventory if a manifest feature is not classified.
USAGE
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --manifest) MANIFEST_PATH="${2:-}"; shift 2 ;;
    --summary) SUMMARY_PATH="${2:-}"; shift 2 ;;
    --out) OUT_DIR="${2:-}"; shift 2 ;;
    --visual) RUN_VISUAL="1"; shift ;;
    --figma-url) FIGMA_URL="${2:-}"; shift 2 ;;
    --clone-url) CLONE_URL="${2:-}"; shift 2 ;;
    --page) PAGE_NAME="${2:-}"; shift 2 ;;
    --page-id) PAGE_ID="${2:-}"; shift 2 ;;
    --frames) FRAME_IDS="${2:-}"; shift 2 ;;
    --max-frames) MAX_FRAMES="${2:-}"; shift 2 ;;
    --fail-on-unknown) FAIL_ON_UNKNOWN="1"; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown argument: $1" >&2; usage; exit 1 ;;
  esac
done

if [[ -z "$MANIFEST_PATH" ]]; then
  usage
  exit 1
fi

mkdir -p "$OUT_DIR"

INVENTORY_ARGS=(--manifest "$MANIFEST_PATH" --out "$OUT_DIR")
if [[ -n "$SUMMARY_PATH" ]]; then
  INVENTORY_ARGS+=(--summary "$SUMMARY_PATH")
fi
if [[ -n "$PAGE_ID" ]]; then
  INVENTORY_ARGS+=(--page-id "$PAGE_ID")
fi
if [[ -n "$FRAME_IDS" ]]; then
  INVENTORY_ARGS+=(--frame-ids "$FRAME_IDS")
fi
if [[ "$FAIL_ON_UNKNOWN" == "1" ]]; then
  INVENTORY_ARGS+=(--fail-on-unknown)
fi

echo "[render-audit] inventory"
node scripts/manifest_render_inventory.js "${INVENTORY_ARGS[@]}"

if [[ "$RUN_VISUAL" == "1" ]]; then
  echo "[render-audit] visual frame audit"
  if [[ -n "$FIGMA_URL" ]]; then export FRAME_AUDIT_FIGMA_URL="$FIGMA_URL"; fi
  if [[ -n "$FIGMA_URL" ]]; then export FRAME_AUDIT_FIGMA_URL_PART="figma.com"; fi
  if [[ -n "$CLONE_URL" ]]; then export FRAME_AUDIT_CLONE_URL="$CLONE_URL"; fi
  if [[ -n "$CLONE_URL" ]]; then export FRAME_AUDIT_CLONE_URL_PART="127.0.0.1"; fi
  if [[ -n "$PAGE_NAME" ]]; then export FRAME_AUDIT_PAGE_NAME="$PAGE_NAME"; fi
  if [[ -n "$PAGE_ID" ]]; then export FRAME_AUDIT_PAGE_ID="$PAGE_ID"; fi
  if [[ -n "$PAGE_ID" ]]; then export FRAME_AUDIT_FIGMA_DIRECT="1"; fi
  export FRAME_AUDIT_FRAME_IDS="$FRAME_IDS"
  export FRAME_AUDIT_SUMMARY_PATH="${SUMMARY_PATH:-$(dirname "$MANIFEST_PATH")/summary.json}"
  export FRAME_AUDIT_OUT_DIR="$OUT_DIR/frame-visual-audit"
  export FRAME_AUDIT_MAX_FRAMES="$MAX_FRAMES"
  node scripts/frame_visual_audit.js
else
  cat > "$OUT_DIR/README.md" <<README
# Render Regression Audit

Generated inventory only. To run visual CDP comparison, rerun:

\`scripts/run_render_regression_audit.sh --manifest "$MANIFEST_PATH" --visual --figma-url <figma-url> --clone-url <local-url>\`

Outputs:

- \`render-feature-inventory.json\`
- \`render-feature-inventory.md\`
README
fi

echo "[render-audit] done: $OUT_DIR"
