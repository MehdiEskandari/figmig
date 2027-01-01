# Render regression audits

## Feature inventory

Use the render audit tools before changing rendering code. The first pass inventories everything present in a manifest and classifies each feature as `supported`, `partial`, `risky`, `metadata-only`, or `unknown` so known-good paths can be protected while weak paths are improved.

Inventory a manifest:

```bash
npm run audit:render:inventory -- --manifest apps/converter_app/jobs/<job-id>/manifest.json --out trash/render-regression-audit/<run-name>
```

Run the wrapper:

```bash
npm run audit:render -- --manifest apps/converter_app/jobs/<job-id>/manifest.json --out trash/render-regression-audit/<run-name>
```

Outputs:

- `render-feature-inventory.json` — machine-readable support matrix, high-risk features, sample nodes, owners, and counts.
- `render-feature-inventory.md` — human-readable gap list for planning renderer work.
- `README.md` — generated run notes when only the inventory pass runs.

If a feature is not classified yet, make that explicit instead of guessing:

```bash
npm run audit:render -- --manifest apps/converter_app/jobs/<job-id>/manifest.json --fail-on-unknown
```

For live Figma-vs-local visual comparison, keep a logged-in Chrome session open with remote debugging on port `9333`, start the converter, and run:

```bash
npm run audit:render -- \
  --manifest apps/converter_app/jobs/<job-id>/manifest.json \
  --visual \
  --figma-url "https://www.figma.com/design/<file-id>/<name>?node-id=<frame-id>" \
  --clone-url "http://127.0.0.1:8123/design/?manifest=/jobs/<job-id>/manifest.json" \
  --page "🖲  Buttons" \
  --frames "<frame-id>" \
  --out trash/render-regression-audit/<run-name>
```

Use the inventory to list all manifest features first, then use the visual audit to prove pixel/geometry mismatches on the highest-risk frame or layer. Do not treat feature presence as parity; a feature is only Figma-grade after normalized screenshot, bounds, and render-path evidence show it matches.

### Selection / Hover Chrome Audit

Use the selection chrome audit to compare Figma’s blue/purple selection and hover overlays against local overlay behavior. It captures a clean baseline, probes hover before selection at multiple points inside each node/group, then captures selected state; static artwork colors are subtracted before classifying chrome models such as outlines, resize handles, label badges, and dashed/segmented outlines.

```bash
npm run audit:selection -- \
  --summary apps/converter_app/jobs/<job-id>/summary.json \
  --figma-url "https://www.figma.com/design/<file-id>/<name>?node-id=<page-or-node-id>" \
  --clone-url-part "127.0.0.1:8123/design/?doc=<doc-id>" \
  --page "🖲  Buttons" \
  --nodes "<node-id>,<node-id>" \
  --out trash/selection-chrome-audit/<run-name>
```

Outputs:

- `selection-chrome-audit.json` — machine-readable per-node chrome detections and local resize-handle metadata.
- `selection-chrome-audit.md` — summary of missing/extra selection or hover models.
- Per-node screenshots: `figma-baseline.png`, `figma-selection.png`, `figma-hover-*.png`, `clone-baseline.png`, `clone-selection.png`, and `clone-hover-*.png`.

### Page Parity Sweep

Use the page sweep when you want to navigate the same `.fig` document page-by-page and collect repeatable rendering plus selection/hover evidence before patching. It runs manifest feature inventory per page, selection/hover chrome audit by default, and can optionally run CDP visual frame diff.

```bash
npm run audit:pages -- \
  --job <job-id> \
  --doc <doc-id> \
  --pages "🎨 Colors|🖲  Buttons " \
  --visual \
  --out trash/page-parity-sweep/<run-name>
```

Outputs:

- `page-parity-sweep.md` — index of per-page inventory, visual, and selection reports.
- `<page>/inventory/render-feature-inventory.md` — unsupported/suspicious manifest features for that page.
- `<page>/selection/selection-chrome-audit.md` — selection and hover chrome gaps for sampled layers.
- `<page>/render/frame-visual-audit/frame-visual-audit.md` — optional Figma-vs-local frame screenshots and diff metrics.
