"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const ROOT = path.resolve(__dirname, "..");
const SCRIPT_PATH = path.join(ROOT, "scripts", "manifest_render_inventory.js");
const VIEWER_SOURCE = fs.readFileSync(path.join(ROOT, "apps", "viewer_app", "viewer-app.js"), "utf8");

function runInventory(t, strokeCap) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "figmig-render-inventory-"));
  t.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));
  const manifestPath = path.join(tempDir, "manifest.json");
  const outDir = path.join(tempDir, "report");
  fs.writeFileSync(manifestPath, JSON.stringify({
    sourceFile: "stroke-cap-fixture.fig",
    pages: [{ id: "page", name: "Page" }],
    nodes: [
      { id: "page", pageId: "page", type: "CANVAS", visible: true },
      {
        id: "vector",
        pageId: "page",
        parentId: "page",
        type: "VECTOR",
        visible: true,
        width: 20,
        height: 2,
        vectorPaths: [{ svgPath: "M 0 1 L 20 1" }],
        strokes: [{ type: "SOLID", color: { r: 0, g: 0, b: 0, a: 1 } }],
        strokeWeight: 2,
        strokeCap,
      },
    ],
  }));
  const result = spawnSync(process.execPath, [
    SCRIPT_PATH,
    "--manifest", manifestPath,
    "--out", outDir,
    "--json-only",
    "--fail-on-unknown",
  ], {
    cwd: ROOT,
    encoding: "utf8",
  });
  const report = JSON.parse(fs.readFileSync(path.join(outDir, "render-feature-inventory.json"), "utf8"));
  return { result, report };
}

test("SQUARE stroke caps are classified from the active SVG and Canvas render owners", (t) => {
  const lineCapOwner = VIEWER_SOURCE.match(/function svgStrokeLineCap\(strokeCap\) \{[\s\S]*?\n    \}/)?.[0] || "";
  assert.match(lineCapOwner, /cap === 'SQUARE'[\s\S]*return 'square'/);
  assert.match(VIEWER_SOURCE, /ctx\.lineCap = svgStrokeLineCap\(entry\.node\?\.strokeCap\)/);

  const { result, report } = runInventory(t, "SQUARE");
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const feature = report.features.find((entry) => entry.key === "strokeCap:SQUARE");
  assert.deepEqual(
    { status: feature?.status, confidence: feature?.confidence, owner: feature?.owner, count: feature?.count },
    { status: "partial", confidence: "medium", owner: "stroke", count: 1 },
  );
  assert.equal(report.totals.statusCounts.unknown || 0, 0);
});

test("fail-on-unknown still rejects an unclassified stroke cap", (t) => {
  const { result, report } = runInventory(t, "DIAMOND");
  assert.equal(result.status, 2, result.stderr || result.stdout);
  assert.equal(report.features.find((entry) => entry.key === "strokeCap:DIAMOND")?.status, "unknown");
  assert.equal(report.totals.statusCounts.unknown, 1);
});
