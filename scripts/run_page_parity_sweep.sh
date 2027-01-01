#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

JOB_ID="${PAGE_SWEEP_JOB_ID:-a6c438f51b7c}"
DOC_ID="${PAGE_SWEEP_DOC_ID:-019e99c6-1891-74e3-a19f-1f48509e7e87}"
MANIFEST_PATH="apps/converter_app/jobs/${JOB_ID}/manifest.json"
SUMMARY_PATH="apps/converter_app/jobs/${JOB_ID}/summary.json"
OUT_DIR="trash/page-parity-sweep"
FIGMA_URL="${PAGE_SWEEP_FIGMA_URL:-}"
CLONE_URL="http://127.0.0.1:8123/design/?doc=${DOC_ID}"
PAGES=""
RUN_VISUAL="0"
RUN_SELECTION="1"
MAX_FRAMES="3"
MAX_SELECTION_NODES="6"
SELECTION_NODES=""

usage() {
  cat >&2 <<USAGE
Usage:
  scripts/run_page_parity_sweep.sh [options]

Options:
  --job <id>                 Converter job id. Default: ${JOB_ID}
  --doc <id>                 Local doc id. Default: ${DOC_ID}
  --manifest <path>          Manifest path. Default: apps/converter_app/jobs/<job>/manifest.json
  --summary <path>           Summary path. Default: apps/converter_app/jobs/<job>/summary.json
  --out <dir>                Output directory. Default: trash/page-parity-sweep
  --figma-url <url>          Figma reference URL.
  --clone-url <url>          Local viewer URL.
  --pages <names>            Pipe-separated page names. Empty = all pages in summary.
  --visual                   Also run frame visual CDP audit per page.
  --no-selection             Skip selection/hover chrome audit.
  --selection-nodes <ids>    Comma-separated nodes for selection audit.
  --max-frames <n>           Max visual frames per page. Default: ${MAX_FRAMES}
  --max-selection-nodes <n>  Max auto selection nodes per page. Default: ${MAX_SELECTION_NODES}
USAGE
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --job) JOB_ID="${2:-}"; MANIFEST_PATH="apps/converter_app/jobs/${JOB_ID}/manifest.json"; SUMMARY_PATH="apps/converter_app/jobs/${JOB_ID}/summary.json"; shift 2 ;;
    --doc) DOC_ID="${2:-}"; CLONE_URL="http://127.0.0.1:8123/design/?doc=${DOC_ID}"; shift 2 ;;
    --manifest) MANIFEST_PATH="${2:-}"; shift 2 ;;
    --summary) SUMMARY_PATH="${2:-}"; shift 2 ;;
    --out) OUT_DIR="${2:-}"; shift 2 ;;
    --figma-url) FIGMA_URL="${2:-}"; shift 2 ;;
    --clone-url) CLONE_URL="${2:-}"; shift 2 ;;
    --pages) PAGES="${2:-}"; shift 2 ;;
    --visual) RUN_VISUAL="1"; shift ;;
    --no-selection) RUN_SELECTION="0"; shift ;;
    --selection-nodes) SELECTION_NODES="${2:-}"; shift 2 ;;
    --max-frames) MAX_FRAMES="${2:-}"; shift 2 ;;
    --max-selection-nodes) MAX_SELECTION_NODES="${2:-}"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown argument: $1" >&2; usage; exit 1 ;;
  esac
done

if [[ -z "$FIGMA_URL" ]]; then echo "Supply --figma-url for the reference file." >&2; exit 2; fi

if [[ ! -f "$MANIFEST_PATH" ]]; then
  echo "Missing manifest: $MANIFEST_PATH" >&2
  exit 1
fi
if [[ ! -f "$SUMMARY_PATH" ]]; then
  echo "Missing summary: $SUMMARY_PATH" >&2
  exit 1
fi

mkdir -p "$OUT_DIR"

PAGE_JSON="$(mktemp)"
if [[ -n "$PAGES" ]]; then
  PAGE_FILTER="$PAGES" node - "$SUMMARY_PATH" > "$PAGE_JSON" <<'NODE'
const fs = require("fs");
const summary = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const normalize = (value) => String(value || "").trim().replace(/\s+/g, " ").toLowerCase();
const wanted = String(process.env.PAGE_FILTER || "")
  .split("|")
  .map((value) => value.trim())
  .filter(Boolean);
const wantedExact = new Set(wanted);
const wantedNormalized = new Set(wanted.map(normalize));
const pages = (summary.nodes || [])
  .filter((node) => node && (node.type === "CANVAS" || node.kind === "PAGE"))
  .filter((node) => wantedExact.has(node.name) || wantedExact.has(node.id) || wantedNormalized.has(normalize(node.name)))
  .map((node) => ({ id: node.id, name: node.name || node.id }));
console.log(JSON.stringify(pages));
NODE
else
  node - "$SUMMARY_PATH" > "$PAGE_JSON" <<'NODE'
const fs = require("fs");
const summary = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const pages = (summary.nodes || [])
  .filter((node) => node && (node.type === "CANVAS" || node.kind === "PAGE"))
  .map((node) => ({ id: node.id, name: node.name || node.id }));
console.log(JSON.stringify(pages));
NODE
fi

node - "$PAGE_JSON" "$OUT_DIR/pages.json" <<'NODE'
const fs = require("fs");
const pages = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
fs.writeFileSync(process.argv[3], `${JSON.stringify(pages, null, 2)}\n`);
NODE

echo "# Page Parity Sweep" > "$OUT_DIR/page-parity-sweep.md"
echo "" >> "$OUT_DIR/page-parity-sweep.md"
echo "- Manifest: \`$MANIFEST_PATH\`" >> "$OUT_DIR/page-parity-sweep.md"
echo "- Summary: \`$SUMMARY_PATH\`" >> "$OUT_DIR/page-parity-sweep.md"
echo "- Figma URL: $FIGMA_URL" >> "$OUT_DIR/page-parity-sweep.md"
echo "- Local URL: $CLONE_URL" >> "$OUT_DIR/page-parity-sweep.md"
echo "" >> "$OUT_DIR/page-parity-sweep.md"
echo "| Page | Inventory | Visual | Selection |" >> "$OUT_DIR/page-parity-sweep.md"
echo "| --- | --- | --- | --- |" >> "$OUT_DIR/page-parity-sweep.md"

node - "$PAGE_JSON" <<'NODE' | while IFS=$'\t' read -r PAGE_ID PAGE_NAME; do
const fs = require("fs");
const pages = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
for (const page of pages) {
  console.log(`${page.id}\t${page.name}`);
}
NODE
  SAFE_PAGE="$(printf '%s-%s' "$PAGE_ID" "$PAGE_NAME" | tr -cs '[:alnum:]._-' '-' | sed 's/^-//;s/-$//' | cut -c1-120)"
  PAGE_OUT="$OUT_DIR/$SAFE_PAGE"
  mkdir -p "$PAGE_OUT"
  echo "[page-sweep] inventory: $PAGE_NAME ($PAGE_ID)"
  node scripts/manifest_render_inventory.js \
    --manifest "$MANIFEST_PATH" \
    --summary "$SUMMARY_PATH" \
    --page-id "$PAGE_ID" \
    --out "$PAGE_OUT/inventory"

  VISUAL_CELL="-"
  if [[ "$RUN_VISUAL" == "1" ]]; then
    echo "[page-sweep] visual: $PAGE_NAME"
    scripts/run_render_regression_audit.sh \
      --manifest "$MANIFEST_PATH" \
      --summary "$SUMMARY_PATH" \
      --out "$PAGE_OUT/render" \
      --visual \
      --figma-url "$FIGMA_URL" \
      --clone-url "$CLONE_URL" \
      --page "$PAGE_NAME" \
      --page-id "$PAGE_ID" \
      --max-frames "$MAX_FRAMES"
    VISUAL_CELL="\`$PAGE_OUT/render/frame-visual-audit/report.md\`"
  fi

  SELECTION_CELL="-"
  if [[ "$RUN_SELECTION" == "1" ]]; then
    echo "[page-sweep] selection/hover: $PAGE_NAME"
    SELECTION_ARGS=(
      --summary "$SUMMARY_PATH"
      --figma-url "$FIGMA_URL"
      --figma-url-part "${FIGMA_URL%%\?*}"
      --clone-url-part "127.0.0.1:8123/design"
      --page "$PAGE_NAME"
      --page-id "$PAGE_ID"
      --max-nodes "$MAX_SELECTION_NODES"
      --out "$PAGE_OUT/selection"
    )
    if [[ -n "$SELECTION_NODES" ]]; then
      SELECTION_ARGS+=(--nodes "$SELECTION_NODES")
    fi
    npm run audit:selection -- "${SELECTION_ARGS[@]}"
    SELECTION_CELL="\`$PAGE_OUT/selection/selection-chrome-audit.md\`"
  fi

  echo "| \`$PAGE_ID\` $PAGE_NAME | \`$PAGE_OUT/inventory/render-feature-inventory.md\` | $VISUAL_CELL | $SELECTION_CELL |" >> "$OUT_DIR/page-parity-sweep.md"
done

rm -f "$PAGE_JSON"

echo "[page-sweep] done: $OUT_DIR/page-parity-sweep.md"
