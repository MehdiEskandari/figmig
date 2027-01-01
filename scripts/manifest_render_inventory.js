#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = process.cwd();
const DEFAULT_OUT_DIR = path.join(ROOT, "trash", "render-regression-audit");
const DEFAULT_SUPPORT_VERSION = 1;

function usage() {
  console.error([
    "Usage:",
    "  node scripts/manifest_render_inventory.js --manifest <manifest.json> [options]",
    "",
    "Options:",
    "  --summary <summary.json>   Optional decoder summary to include if different from manifest nodes.",
    "  --out <dir>               Output directory. Default: trash/render-regression-audit",
    "  --top <n>                 Number of sample nodes per feature. Default: 12",
    "  --page-id <id>            Limit inventory to one page/canvas id.",
    "  --frame-ids <ids>         Limit inventory to comma-separated node ids and descendants.",
    "  --json-only               Write JSON only, no markdown.",
    "  --fail-on-unknown         Exit non-zero if any unknown features are found.",
  ].join("\n"));
}

function parseArgs(argv) {
  const options = {
    manifestPath: "",
    summaryPath: "",
    outDir: DEFAULT_OUT_DIR,
    top: 12,
    pageId: "",
    frameIds: [],
    jsonOnly: false,
    failOnUnknown: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--manifest") {
      options.manifestPath = argv[index + 1] || "";
      index += 1;
    } else if (arg === "--summary") {
      options.summaryPath = argv[index + 1] || "";
      index += 1;
    } else if (arg === "--out") {
      options.outDir = argv[index + 1] || DEFAULT_OUT_DIR;
      index += 1;
    } else if (arg === "--top") {
      options.top = Math.max(1, Number(argv[index + 1]) || 12);
      index += 1;
    } else if (arg === "--page-id") {
      options.pageId = argv[index + 1] || "";
      index += 1;
    } else if (arg === "--frame-ids") {
      options.frameIds = String(argv[index + 1] || "").split(",").map((value) => value.trim()).filter(Boolean);
      index += 1;
    } else if (arg === "--json-only") {
      options.jsonOnly = true;
    } else if (arg === "--fail-on-unknown") {
      options.failOnUnknown = true;
    } else if (arg === "--help" || arg === "-h") {
      usage();
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  if (!options.manifestPath) {
    usage();
    throw new Error("Missing --manifest.");
  }
  options.manifestPath = resolvePath(options.manifestPath);
  options.summaryPath = options.summaryPath ? resolvePath(options.summaryPath) : inferSummaryPath(options.manifestPath);
  options.outDir = resolvePath(options.outDir);
  return options;
}

function resolvePath(value) {
  return path.isAbsolute(value) ? value : path.join(ROOT, value);
}

function inferSummaryPath(manifestPath) {
  const candidate = path.join(path.dirname(manifestPath), "summary.json");
  return fs.existsSync(candidate) ? candidate : "";
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function nodeList(payload) {
  const nodes = payload?.nodes;
  if (Array.isArray(nodes)) {
    return nodes.filter(Boolean);
  }
  if (nodes && typeof nodes === "object") {
    return Object.values(nodes).filter(Boolean);
  }
  return [];
}

function filterNodes(nodes, options) {
  let filtered = nodes;
  if (options.pageId) {
    filtered = filtered.filter((node) => node && (String(node.pageId || "") === options.pageId || String(node.id || "") === options.pageId));
  }
  if (options.frameIds?.length) {
    const byParent = new Map();
    for (const node of filtered) {
      const parentId = String(node?.parentId || "");
      if (!parentId) continue;
      if (!byParent.has(parentId)) byParent.set(parentId, []);
      byParent.get(parentId).push(String(node.id || ""));
    }
    const allowed = new Set(options.frameIds.map(String));
    const queue = Array.from(allowed);
    while (queue.length) {
      const id = queue.shift();
      for (const childId of byParent.get(id) || []) {
        if (!allowed.has(childId)) {
          allowed.add(childId);
          queue.push(childId);
        }
      }
    }
    filtered = filtered.filter((node) => allowed.has(String(node?.id || "")));
  }
  return filtered;
}

function numeric(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function round(value, precision = 3) {
  if (!Number.isFinite(value)) {
    return 0;
  }
  const scale = 10 ** precision;
  return Math.round(value * scale) / scale;
}

function paintType(paint) {
  if (!paint || typeof paint !== "object") {
    return "UNKNOWN";
  }
  return String(paint.type || paint.paintType || "UNKNOWN").toUpperCase();
}

function visiblePaints(paints) {
  return Array.isArray(paints) ? paints.filter((paint) => paint && paint.visible !== false) : [];
}

function hasImagePaint(node) {
  return visiblePaints(node.fills).some((paint) => paintType(paint) === "IMAGE");
}

function imageScaleModes(node) {
  return visiblePaints(node.fills)
    .filter((paint) => paintType(paint) === "IMAGE")
    .map((paint) => String(paint.imageScaleMode || paint.scaleMode || "FILL").toUpperCase());
}

function hasGradientPaint(node) {
  return [...visiblePaints(node.fills), ...visiblePaints(node.strokes)].some((paint) => paintType(paint).startsWith("GRADIENT"));
}

function gradientTypes(node) {
  return [...visiblePaints(node.fills), ...visiblePaints(node.strokes)]
    .map(paintType)
    .filter((type) => type.startsWith("GRADIENT"));
}

function hasNonSolidPaint(node) {
  return [...visiblePaints(node.fills), ...visiblePaints(node.strokes)].some((paint) => {
    const type = paintType(paint);
    return type !== "SOLID" && type !== "IMAGE";
  });
}

function hasVisibleStroke(node) {
  return visiblePaints(node.strokes).length > 0;
}

function strokeSides(node) {
  return ["strokeTopWeight", "strokeRightWeight", "strokeBottomWeight", "strokeLeftWeight"]
    .filter((key) => typeof node[key] === "number");
}

function cornerFields(node) {
  const fields = [];
  if (typeof node.cornerRadius === "number") fields.push("cornerRadius");
  if (node.cornerRadii && typeof node.cornerRadii === "object") fields.push("cornerRadii");
  for (const key of ["topLeftRadius", "topRightRadius", "bottomRightRadius", "bottomLeftRadius"]) {
    if (typeof node[key] === "number") fields.push(key);
  }
  return fields;
}

function hasEffects(node) {
  return Array.isArray(node.effects) && node.effects.some((effect) => effect && effect.visible !== false);
}

function effectTypes(node) {
  return (node.effects || [])
    .filter((effect) => effect && effect.visible !== false)
    .map((effect) => String(effect.type || "UNKNOWN").toUpperCase());
}

function hasVectorData(node) {
  return (Array.isArray(node.vectorPaths) && node.vectorPaths.length > 0)
    || (Array.isArray(node.strokeVectorPaths) && node.strokeVectorPaths.length > 0)
    || typeof node.pathData === "string"
    || typeof node.d === "string";
}

function hasText(node) {
  return String(node.type || "").toUpperCase() === "TEXT" || typeof node.text === "string" || typeof node.characters === "string";
}

function hasMixedText(node) {
  return Array.isArray(node.styleOverrideTable) && node.styleOverrideTable.length > 0
    || Array.isArray(node.characterStyleOverrides) && node.characterStyleOverrides.length > 0
    || Array.isArray(node.textSpans) && node.textSpans.length > 1
    || Array.isArray(node.runs) && node.runs.length > 1;
}

function textFeatures(node) {
  const features = [];
  if (hasMixedText(node)) features.push("mixed-style");
  if (node.textAutoResize) features.push(`auto-resize:${node.textAutoResize}`);
  if (node.textAlignHorizontal) features.push(`align-x:${node.textAlignHorizontal}`);
  if (node.textAlignVertical) features.push(`align-y:${node.textAlignVertical}`);
  if (typeof node.textLineWidth === "number") features.push("textLineWidth");
  if (typeof node.textLineTop === "number") features.push("textLineTop");
  if (node.lineHeightUnit) features.push(`lineHeight:${node.lineHeightUnit}`);
  if (node.letterSpacingUnit) features.push(`letterSpacing:${node.letterSpacingUnit}`);
  if (/[\u0590-\u08FF\u0900-\u0E7F\u3040-\u30FF\u3400-\u9FFF]/.test(node.text || node.characters || "")) features.push("complex-script");
  return features;
}

function transformFeatures(node) {
  const features = [];
  if (Math.abs(numeric(node.rotation)) > 0.001) features.push("rotation");
  if (node.relativeTransform || node.transform) features.push("matrix");
  if (node.constraints) features.push("constraints");
  if (node.layoutAlign || node.layoutGrow || node.layoutPositioning) features.push("auto-layout-child");
  return features;
}

function layoutFeatures(node) {
  const features = [];
  if (node.layoutMode || node.stackMode) features.push(`auto-layout:${node.layoutMode || node.stackMode}`);
  if (node.layoutWrap || node.layoutWrapMode) features.push("auto-layout-wrap");
  if (typeof node.itemSpacing === "number") features.push("itemSpacing");
  if (["paddingTop", "paddingRight", "paddingBottom", "paddingLeft"].some((key) => typeof node[key] === "number" && node[key] !== 0)) features.push("padding");
  if (Array.isArray(node.layoutGrids) && node.layoutGrids.length) features.push("layout-grids");
  if (node.clipsContent) features.push("clips-content");
  return features;
}

function componentFeatures(node) {
  const features = [];
  const type = String(node.type || "").toUpperCase();
  if (type === "INSTANCE") features.push("instance");
  if (["COMPONENT", "COMPONENT_SET", "SYMBOL"].includes(type)) features.push(type.toLowerCase());
  if (node.symbolId) features.push("symbol-ref");
  if (Array.isArray(node.componentProperties) || node.componentProperties && typeof node.componentProperties === "object") features.push("component-properties");
  if (Array.isArray(node.componentPropRefs) && node.componentPropRefs.length) features.push("component-prop-refs");
  if (node.overrideKey || node.overrides || node.instanceOverrides) features.push("instance-overrides");
  return features;
}

function booleanFeatures(node) {
  const features = [];
  const type = String(node.type || "").toUpperCase();
  const op = String(node.booleanOperation || node.booleanOp || "").toUpperCase();
  if (type.includes("BOOLEAN") || op) features.push(op ? `boolean:${op}` : "boolean");
  if (node.isBooleanGroup) features.push("boolean-metadata");
  return features;
}

function maskFeatures(node) {
  const features = [];
  if (node.mask || node.isMask) features.push("mask");
  if (node.maskType) features.push(`maskType:${node.maskType}`);
  if (Array.isArray(node.clipRects) && node.clipRects.length) features.push("clipRects");
  if (node.clipsContent) features.push("clipsContent");
  return features;
}

function featureSupport(feature) {
  const exact = SUPPORT_MATRIX[feature];
  if (exact) return exact;
  for (const [pattern, support] of SUPPORT_PATTERNS) {
    if (pattern.test(feature)) return support;
  }
  return {
    status: "unknown",
    confidence: "low",
    owner: "audit",
    notes: "Feature is inventoried but not mapped in the support matrix yet.",
  };
}

const SUPPORT_MATRIX = Object.freeze({
  "type:CANVAS": { status: "supported", confidence: "high", owner: "scene", notes: "Page roots and canvas pages are represented." },
  "type:FRAME": { status: "partial", confidence: "high", owner: "render/layout", notes: "Frames render and select, but full Figma auto-layout/constraints/clipping parity is not fully proven." },
  "type:GROUP": { status: "partial", confidence: "medium", owner: "scene", notes: "Groups expand structurally; complex transforms/clips need coverage." },
  "type:TEXT": { status: "partial", confidence: "high", owner: "text", notes: "Text renders and edits, but line box, shaping, wrapping, and baseline parity require regression coverage." },
  "type:VECTOR": { status: "partial", confidence: "high", owner: "vector", notes: "Vector paths render; vector networks/edit semantics and some icons are contextual." },
  "type:RECTANGLE": { status: "supported", confidence: "medium", owner: "paintedBox", notes: "Basic rects render; strokes/effects/clips may downgrade." },
  "type:ROUNDED_RECTANGLE": { status: "partial", confidence: "high", owner: "paintedBox", notes: "Rounded boxes render; image/raster/rotated cases need coverage." },
  "type:ELLIPSE": { status: "partial", confidence: "medium", owner: "paintedBox/vector", notes: "Ellipses render; arcs/vectorized strokes need coverage." },
  "type:INSTANCE": { status: "partial", confidence: "high", owner: "components", notes: "Instances expand, but variants/overrides/nested icons remain high-risk." },
  "type:SYMBOL": { status: "partial", confidence: "high", owner: "components", notes: "Symbols render as component roots; proxy/glyph ownership needs tests." },
  "paint:SOLID": { status: "supported", confidence: "high", owner: "paint", notes: "Solid fill/stroke paint is foundational." },
  "paint:IMAGE": { status: "partial", confidence: "high", owner: "image", notes: "Image paint exists, but FILL/FIT/CROP/TILE/STRETCH transforms are not unified across all paths." },
  "paint:GRADIENT_LINEAR": { status: "partial", confidence: "medium", owner: "paint", notes: "Linear gradients render in several paths; exact Figma transform parity needs tests." },
  "paint:GRADIENT_RADIAL": { status: "partial", confidence: "medium", owner: "paint", notes: "Radial gradients exist but are high-risk for exact Figma semantics." },
  "gradient:GRADIENT_LINEAR": { status: "partial", confidence: "medium", owner: "paint", notes: "Linear gradient metadata is present; exact transform/color-stop parity needs visual fixtures." },
  "gradient:GRADIENT_RADIAL": { status: "partial", confidence: "medium", owner: "paint", notes: "Radial gradient metadata is present; exact focal/radius semantics need visual fixtures." },
  "paint:non-solid": { status: "partial", confidence: "medium", owner: "paint", notes: "Non-solid paints are supported unevenly by paint type and render path." },
  "effect:DROP_SHADOW": { status: "partial", confidence: "medium", owner: "effects", notes: "Shadow markup exists; spread/blur/composition parity needs fixtures." },
  "effect:INNER_SHADOW": { status: "partial", confidence: "medium", owner: "effects", notes: "Inner shadow support exists; exact clipping/composition needs fixtures." },
  "effect:LAYER_BLUR": { status: "partial", confidence: "low", owner: "effects", notes: "Layer blur support is not fully proven." },
  "effect:BACKGROUND_BLUR": { status: "partial", confidence: "low", owner: "effects", notes: "Backdrop blur support exists but is path-dependent." },
  "imageMode:FILL": { status: "partial", confidence: "high", owner: "image", notes: "Cover-like behavior exists; needs canonical crop/fit regression tests." },
  "imageMode:FIT": { status: "partial", confidence: "medium", owner: "image", notes: "Contain behavior exists in some paths." },
  "imageMode:CROP": { status: "risky", confidence: "medium", owner: "image", notes: "Crop transform semantics are not proven as canonical." },
  "imageMode:TILE": { status: "partial", confidence: "medium", owner: "image", notes: "Tile support exists in SVG/canvas paths; needs fixtures." },
  "imageMode:STRETCH": { status: "risky", confidence: "high", owner: "image", notes: "STRETCH/imageTransform was a recent parity blocker and needs strict tests." },
  "transform:rotation": { status: "risky", confidence: "high", owner: "transform/raster", notes: "Rotated raster/viewBox math is known high-risk." },
  "transform:matrix": { status: "risky", confidence: "medium", owner: "transform", notes: "Full matrix/skew support is not production-proven." },
  "transform:constraints": { status: "risky", confidence: "medium", owner: "layout/transform", notes: "Constraint translation exists but needs geometry coverage across resize/reparent modes." },
  "layout:clips-content": { status: "partial", confidence: "high", owner: "clip", notes: "Clipping exists, but rounded/mask/ancestor clip composition needs coverage." },
  "mask:mask": { status: "partial", confidence: "medium", owner: "mask", notes: "Mask support exists in SVG/canvas branches; needs fixture coverage." },
  "boolean": { status: "partial", confidence: "high", owner: "boolean", notes: "Union, subtract, intersect, and exclude own composited SVG-mask output while retaining editable operands; complex stroke/effect fixtures still need coverage." },
  "text:mixed-style": { status: "risky", confidence: "medium", owner: "text", notes: "Mixed-style spans need exact line layout and font fallback coverage." },
  "text:complex-script": { status: "risky", confidence: "medium", owner: "text", notes: "Browser/native shaping may work, but exact Figma shaping is not proven." },
  "component:instance": { status: "partial", confidence: "high", owner: "components", notes: "Instances expand; nested variants/overrides need tests." },
  "component:instance-overrides": { status: "risky", confidence: "high", owner: "components", notes: "Overrides are contextual and caused recent icon regressions." },
  "stroke": { status: "partial", confidence: "high", owner: "stroke", notes: "Stroke rendering exists, but alignment/dash/side-specific/vectorized cases need coverage." },
  "strokeAlign:INSIDE": { status: "partial", confidence: "high", owner: "stroke", notes: "Inside strokes render; vectorized inside strokes are high-risk." },
  "strokeAlign:CENTER": { status: "partial", confidence: "medium", owner: "stroke", notes: "Center strokes render in common cases; vector/canvas parity needs coverage." },
  "strokeAlign:OUTSIDE": { status: "risky", confidence: "medium", owner: "stroke", notes: "Outside strokes are hard to match with clipping/effects and need strict fixtures." },
  "strokeJoin:MITER": { status: "partial", confidence: "medium", owner: "stroke", notes: "Miter joins render in common cases; exact miter limit is not fully proven." },
  "strokeJoin:ROUND": { status: "partial", confidence: "medium", owner: "stroke", notes: "Round joins render in common cases." },
  "strokeCap:ROUND": { status: "partial", confidence: "medium", owner: "stroke", notes: "Round caps render in common paths; line/vector parity needs fixtures." },
  "strokeCap:SQUARE": { status: "partial", confidence: "medium", owner: "stroke", notes: "Square caps render through the active SVG and Canvas paths; line/vector pixel parity still needs fixtures." },
  "stroke:dashPattern": { status: "partial", confidence: "medium", owner: "stroke", notes: "Dash patterns exist in SVG/canvas paths; needs fixtures." },
  "stroke:side-specific": { status: "partial", confidence: "medium", owner: "stroke", notes: "Side-specific strokes exist for boxes; mixed vector cases need coverage." },
  "corner-radius": { status: "partial", confidence: "high", owner: "paintedBox", notes: "Corner radius renders; independent radii plus clipping/effects need coverage." },
  "vector-paths": { status: "partial", confidence: "high", owner: "vector", notes: "Vector paths render; symbol proxy/glyph ownership and boolean vectors need coverage." },
  "text": { status: "partial", confidence: "high", owner: "text", notes: "Text renders and edits; exact Figma metrics need coverage." },
  "export-settings": { status: "partial", confidence: "medium", owner: "export", notes: "Export settings are decoded and surfaced, but render/export consistency needs coverage." },
  "hidden": { status: "supported", confidence: "medium", owner: "scene", notes: "Hidden node state is respected in common paths." },
  "locked": { status: "partial", confidence: "medium", owner: "interaction", notes: "Locked node behavior exists but needs interaction regression coverage." },
  "opacity": { status: "partial", confidence: "medium", owner: "paint", notes: "Opacity is applied, but nested/effect opacity composition needs coverage." },
  "type:LINE": { status: "partial", confidence: "medium", owner: "vector/stroke", notes: "Line rendering exists; caps/dashes/rotation need coverage." },
  "type:CONNECTOR": { status: "risky", confidence: "low", owner: "connector", notes: "Connector nodes are inventoried, but Figma connector routing/arrow semantics are not production-proven." },
  "type:BOOLEAN_OPERATION": { status: "partial", confidence: "high", owner: "boolean", notes: "Boolean groups own non-destructive composited output and can flatten to one persistent vector result; complex stroke/effect fixtures still need coverage." },
  "type:VARIABLE": { status: "partial", confidence: "medium", owner: "variables", notes: "Variables are decoded/surfaced, but full Figma variable binding behavior is partial." },
  "type:VARIABLE_SET": { status: "partial", confidence: "medium", owner: "variables", notes: "Variable sets are decoded/surfaced, but full Figma variable binding behavior is partial." },
  "type:DOCUMENT": { status: "supported", confidence: "high", owner: "scene", notes: "Document root is represented." },
  "type:REGULAR_POLYGON": { status: "partial", confidence: "medium", owner: "vector/shape", notes: "Regular polygon rendering exists; stroke/radius parity needs fixtures." },
});

const SUPPORT_PATTERNS = [
  [/^type:/, { status: "unknown", confidence: "low", owner: "node", notes: "Node type needs explicit support classification." }],
  [/^paint:GRADIENT_/, { status: "partial", confidence: "medium", owner: "paint", notes: "Gradient support is path-dependent." }],
  [/^imageMode:/, { status: "partial", confidence: "medium", owner: "image", notes: "Image mode needs visual fixture coverage." }],
  [/^effect:/, { status: "partial", confidence: "medium", owner: "effects", notes: "Effect support needs visual fixture coverage." }],
  [/^text:/, { status: "partial", confidence: "medium", owner: "text", notes: "Text feature needs metric and screenshot coverage." }],
  [/^layout:/, { status: "partial", confidence: "medium", owner: "layout", notes: "Layout feature needs geometry coverage." }],
  [/^transform:/, { status: "risky", confidence: "medium", owner: "transform", notes: "Transform feature needs geometry and pixel coverage." }],
  [/^component:/, { status: "partial", confidence: "medium", owner: "components", notes: "Component feature needs variant/override coverage." }],
  [/^boolean:/, { status: "partial", confidence: "high", owner: "boolean", notes: "Boolean output is composed non-destructively and supports flattening; complex stroke/effect fixtures still need coverage." }],
  [/^mask/, { status: "partial", confidence: "medium", owner: "mask", notes: "Mask/clip feature needs fixture coverage." }],
];

function addFeature(features, key, node, detail = {}) {
  if (!key) return;
  if (!features.has(key)) {
    features.set(key, {
      key,
      count: 0,
      visibleCount: 0,
      samples: [],
      pages: new Set(),
      nodeTypes: new Set(),
      details: new Map(),
    });
  }
  const entry = features.get(key);
  entry.count += 1;
  if (node.visible !== false) entry.visibleCount += 1;
  if (node.pageId) entry.pages.add(node.pageId);
  if (node.type) entry.nodeTypes.add(String(node.type));
  for (const [detailKey, value] of Object.entries(detail || {})) {
    const normalized = String(value || "");
    if (!normalized) continue;
    entry.details.set(`${detailKey}:${normalized}`, (entry.details.get(`${detailKey}:${normalized}`) || 0) + 1);
  }
  if (entry.samples.length < addFeature.sampleLimit) {
    entry.samples.push(sampleNode(node));
  }
}
addFeature.sampleLimit = 12;

function sampleNode(node) {
  return {
    id: node.id || "",
    name: node.name || "",
    type: node.type || "",
    pageId: node.pageId || "",
    parentId: node.parentId || "",
    visible: node.visible !== false,
    x: round(numeric(node.x)),
    y: round(numeric(node.y)),
    width: round(numeric(node.width)),
    height: round(numeric(node.height)),
    rotation: round(numeric(node.rotation)),
  };
}

function collectNodeFeatures(node) {
  const features = [];
  const type = String(node.type || "UNKNOWN").toUpperCase();
  features.push(`type:${type}`);

  for (const paint of [...visiblePaints(node.fills), ...visiblePaints(node.strokes)]) {
    features.push(`paint:${paintType(paint)}`);
  }
  for (const mode of imageScaleModes(node)) {
    features.push(`imageMode:${mode}`);
  }
  for (const typeName of gradientTypes(node)) {
    features.push(`gradient:${typeName}`);
  }
  if (hasVisibleStroke(node)) {
    features.push("stroke");
    if (node.strokeAlign) features.push(`strokeAlign:${node.strokeAlign}`);
    if (node.strokeJoin) features.push(`strokeJoin:${node.strokeJoin}`);
    if (node.strokeCap) features.push(`strokeCap:${node.strokeCap}`);
    if (Array.isArray(node.dashPattern) && node.dashPattern.length) features.push("stroke:dashPattern");
    if (strokeSides(node).length) features.push("stroke:side-specific");
  }
  if (cornerFields(node).length) features.push("corner-radius");
  if (hasEffects(node)) {
    for (const effect of effectTypes(node)) features.push(`effect:${effect}`);
  }
  if (hasVectorData(node)) features.push("vector-paths");
  if (hasText(node)) {
    features.push("text");
    for (const feature of textFeatures(node)) features.push(`text:${feature}`);
  }
  for (const feature of transformFeatures(node)) features.push(`transform:${feature}`);
  for (const feature of layoutFeatures(node)) features.push(`layout:${feature}`);
  for (const feature of componentFeatures(node)) features.push(`component:${feature}`);
  for (const feature of booleanFeatures(node)) features.push(feature.startsWith("boolean") ? feature : `boolean:${feature}`);
  for (const feature of maskFeatures(node)) features.push(feature.startsWith("mask") ? feature : `mask:${feature}`);
  if (node.exportSettings || Array.isArray(node.exportSettings)) features.push("export-settings");
  if (node.locked) features.push("locked");
  if (node.visible === false) features.push("hidden");
  if (node.opacity !== undefined && Math.abs(numeric(node.opacity) - 1) > 0.001) features.push("opacity");
  if (hasNonSolidPaint(node)) features.push("paint:non-solid");

  return Array.from(new Set(features));
}

function inventory(manifest, summary, options) {
  addFeature.sampleLimit = options.top;
  const nodes = nodeList(manifest);
  const summaryNodes = summary ? nodeList(summary) : [];
  const allNodes = filterNodes(nodes.length ? nodes : summaryNodes, options);
  const pages = Array.isArray(manifest.pages) ? manifest.pages : [];
  const features = new Map();
  const byStatus = new Map();

  for (const node of allNodes) {
    const nodeFeatures = collectNodeFeatures(node);
    for (const key of nodeFeatures) {
      addFeature(features, key, node, {
        type: node.type || "UNKNOWN",
        imageMode: imageScaleModes(node).join("+") || "",
        strokeAlign: node.strokeAlign || "",
      });
    }
  }

  const featureRows = Array.from(features.values())
    .map((entry) => {
      const support = featureSupport(entry.key);
      const row = {
        key: entry.key,
        count: entry.count,
        visibleCount: entry.visibleCount,
        status: support.status,
        confidence: support.confidence,
        owner: support.owner,
        notes: support.notes,
        pages: Array.from(entry.pages).sort(),
        nodeTypes: Array.from(entry.nodeTypes).sort(),
        details: Array.from(entry.details.entries())
          .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
          .slice(0, 10)
          .map(([key, count]) => ({ key, count })),
        samples: entry.samples,
      };
      byStatus.set(row.status, (byStatus.get(row.status) || 0) + row.count);
      return row;
    })
    .sort((left, right) => statusRank(right.status) - statusRank(left.status) || right.visibleCount - left.visibleCount || left.key.localeCompare(right.key));

  const highRisk = featureRows
    .filter((row) => ["risky", "metadata-only", "unknown"].includes(row.status))
    .sort((left, right) => right.visibleCount - left.visibleCount || left.key.localeCompare(right.key));

  return {
    version: DEFAULT_SUPPORT_VERSION,
    generatedAt: new Date().toISOString(),
    manifest: {
      path: path.relative(ROOT, options.manifestPath),
      sourceFile: manifest.sourceFile || manifest.meta?.name || "",
      manifestVersion: manifest.manifestVersion || "",
      stats: manifest.stats || {},
      pages: pages.map((page) => ({ id: page.id, name: page.name, width: page.width, height: page.height })),
      nodeCount: allNodes.length,
      imageCount: Object.keys(manifest.imageMap || {}).length,
      embeddedFontFamilies: manifest.embeddedFontFamilies || [],
      filters: {
        pageId: options.pageId || "",
        frameIds: options.frameIds || [],
      },
    },
    totals: {
      featureCount: featureRows.length,
      statusCounts: Object.fromEntries(Array.from(byStatus.entries()).sort()),
      riskyFeatureCount: highRisk.length,
      ownerCounts: ownerCounts(featureRows),
    },
    features: featureRows,
    highRisk,
  };
}

function ownerCounts(rows) {
  const counts = new Map();
  for (const row of rows) {
    const key = row.owner || "unknown";
    counts.set(key, (counts.get(key) || 0) + row.visibleCount);
  }
  return Object.fromEntries(Array.from(counts.entries()).sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0])));
}

function statusRank(status) {
  return {
    unknown: 5,
    risky: 4,
    "metadata-only": 3,
    partial: 2,
    supported: 1,
  }[status] || 0;
}

function markdownReport(report) {
  const lines = [];
  lines.push("# Render Feature Inventory");
  lines.push("");
  lines.push(`Generated: ${report.generatedAt}`);
  lines.push("");
  lines.push("## Manifest");
  lines.push("");
  lines.push(`- Path: \`${report.manifest.path}\``);
  lines.push(`- Source: ${report.manifest.sourceFile || "unknown"}`);
  lines.push(`- Nodes: ${report.manifest.nodeCount}`);
  lines.push(`- Pages: ${report.manifest.pages.length}`);
  lines.push(`- Images: ${report.manifest.imageCount}`);
  lines.push(`- Embedded fonts: ${(report.manifest.embeddedFontFamilies || []).join(", ") || "none"}`);
  if (report.manifest.filters?.pageId || report.manifest.filters?.frameIds?.length) {
    lines.push(`- Filters: pageId=${report.manifest.filters.pageId || "all"}, frameIds=${(report.manifest.filters.frameIds || []).join(", ") || "all"}`);
  }
  lines.push("");
  lines.push("## Status Summary");
  lines.push("");
  lines.push("| Status | Node-feature hits |");
  lines.push("| --- | ---: |");
  for (const [status, count] of Object.entries(report.totals.statusCounts)) {
    lines.push(`| ${status} | ${count} |`);
  }
  lines.push("");
  lines.push("## Visible Feature Hits By Owner");
  lines.push("");
  lines.push("| Owner | Visible node-feature hits |");
  lines.push("| --- | ---: |");
  for (const [owner, count] of Object.entries(report.totals.ownerCounts || {})) {
    lines.push(`| ${owner} | ${count} |`);
  }
  lines.push("");
  lines.push("## Highest-Risk Features");
  lines.push("");
  lines.push("| Feature | Status | Visible hits | Owner | Why it matters | Samples |");
  lines.push("| --- | --- | ---: | --- | --- | --- |");
  for (const row of report.highRisk.slice(0, 30)) {
    lines.push(`| \`${row.key}\` | ${row.status} | ${row.visibleCount} | ${row.owner} | ${escapeMd(row.notes)} | ${sampleLinks(row.samples)} |`);
  }
  lines.push("");
  lines.push("## Full Feature Matrix");
  lines.push("");
  lines.push("| Feature | Status | Confidence | Hits | Visible | Owner | Node types | Samples |");
  lines.push("| --- | --- | --- | ---: | ---: | --- | --- | --- |");
  for (const row of report.features) {
    lines.push(`| \`${row.key}\` | ${row.status} | ${row.confidence} | ${row.count} | ${row.visibleCount} | ${row.owner} | ${row.nodeTypes.join(", ")} | ${sampleLinks(row.samples)} |`);
  }
  return `${lines.join("\n")}\n`;
}

function escapeMd(value) {
  return String(value || "").replace(/\|/g, "\\|").replace(/\n/g, " ");
}

function sampleLinks(samples) {
  return (samples || []).slice(0, 4).map((sample) => `\`${sample.id}\` ${escapeMd(sample.name)}`).join("<br>");
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const manifest = readJson(options.manifestPath);
  const summary = options.summaryPath && fs.existsSync(options.summaryPath) ? readJson(options.summaryPath) : null;
  const report = inventory(manifest, summary, options);
  fs.mkdirSync(options.outDir, { recursive: true });
  const jsonPath = path.join(options.outDir, "render-feature-inventory.json");
  fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2));
  let mdPath = "";
  if (!options.jsonOnly) {
    mdPath = path.join(options.outDir, "render-feature-inventory.md");
    fs.writeFileSync(mdPath, markdownReport(report));
  }
  console.log(JSON.stringify({ jsonPath: path.relative(ROOT, jsonPath), mdPath: mdPath ? path.relative(ROOT, mdPath) : "" }, null, 2));
  if (options.failOnUnknown && Number(report.totals.statusCounts?.unknown || 0) > 0) {
    process.exitCode = 2;
  }
}

main();
