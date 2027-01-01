#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = process.cwd();
const HOST = "127.0.0.1";
const PORT = Number(process.env.ATTACH_PORT || 9333);
const CONFIG_PATH = path.join(ROOT, "trash", "frame_visual_audit.config.json");

function loadConfig(configPath) {
  try {
    return JSON.parse(fs.readFileSync(configPath, "utf8"));
  } catch (error) {
    if (error && error.code === "ENOENT") {
      return {};
    }
    throw error;
  }
}

function resolvePath(input, fallbackPath) {
  if (!input) {
    return fallbackPath;
  }
  return path.isAbsolute(input) ? input : path.join(ROOT, input);
}

const CONFIG = loadConfig(CONFIG_PATH);
const CLONE_URL_PART = process.env.RENDERABLE_AUDIT_CLONE_URL_PART
  || CONFIG.cloneUrlPart
  || "127.0.0.1:8123/design/?manifest=/jobs/40dea502d095/manifest.json";
const SUMMARY_PATH = resolvePath(
  process.env.RENDERABLE_AUDIT_SUMMARY_PATH || CONFIG.summaryPath,
  path.join(ROOT, "apps", "converter_app", "jobs", "40dea502d095", "summary.json"),
);
const FRAME_REPORT_PATH = resolvePath(
  process.env.RENDERABLE_AUDIT_FRAME_REPORT_PATH || CONFIG.frameReportPath,
  path.join(ROOT, CONFIG.outDir || "trash/frame-visual-audit", "report.json"),
);
const OUT_BASE = resolvePath(
  process.env.RENDERABLE_AUDIT_OUT_DIR || CONFIG.renderableAuditOutDir,
  path.join(ROOT, "trash", "renderable-layer-audit"),
);

function usage() {
  console.error(
    [
      "Usage:",
      "  node scripts/renderable_layer_audit.js --frame <frame-id> --origin <node-id> [options]",
      "",
      "Options:",
      "  --limit <n>       Max renderable nodes to audit. Default: 24",
      "  --padding <px>    Extra crop padding in node-space pixels. Default: 4",
      "  --min-size <px>   Skip non-text nodes smaller than this. Default: 8",
    ].join("\n"),
  );
}

function parseArgs(argv) {
  const options = {
    frameId: "",
    originId: "",
    limit: 24,
    padding: 4,
    minSize: 8,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--frame") {
      options.frameId = argv[index + 1] || "";
      index += 1;
    } else if (arg === "--origin") {
      options.originId = argv[index + 1] || "";
      index += 1;
    } else if (arg === "--limit") {
      options.limit = Math.max(1, Number(argv[index + 1]) || 1);
      index += 1;
    } else if (arg === "--padding") {
      options.padding = Math.max(0, Number(argv[index + 1]) || 0);
      index += 1;
    } else if (arg === "--min-size") {
      options.minSize = Math.max(1, Number(argv[index + 1]) || 1);
      index += 1;
    } else if (arg === "--help" || arg === "-h") {
      usage();
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  if (!options.frameId || !options.originId) {
    usage();
    throw new Error("Missing required --frame and --origin arguments.");
  }
  return options;
}

function sanitizeSegment(value) {
  return String(value || "")
    .trim()
    .replace(/[^a-z0-9._-]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120) || "item";
}

function roundMetric(value, precision = 6) {
  if (!Number.isFinite(value)) {
    return 0;
  }
  const scale = 10 ** precision;
  return Math.round(value * scale) / scale;
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function readBase64(filePath) {
  return fs.readFileSync(filePath).toString("base64");
}

function writeBase64Png(filePath, base64) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, Buffer.from(base64, "base64"));
}

async function fetchJson(url) {
  const response = await fetch(url);
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`Request failed for ${url}: ${response.status} ${response.statusText}\n${text}`.trim());
  }
  return text ? JSON.parse(text) : {};
}

async function fetchTargetInfos() {
  const listedTargets = await fetchJson(`http://${HOST}:${PORT}/json/list`);
  if (Array.isArray(listedTargets) && listedTargets.length) {
    return listedTargets;
  }
  const version = await fetchJson(`http://${HOST}:${PORT}/json/version`);
  if (!version?.webSocketDebuggerUrl) {
    return [];
  }
  const session = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    session.addEventListener("open", resolve, { once: true });
    session.addEventListener("error", reject, { once: true });
  });
  const payload = await new Promise((resolve, reject) => {
    session.addEventListener("message", (event) => {
      const message = JSON.parse(event.data.toString());
      if (message.id !== 1) {
        return;
      }
      if (message.error) {
        reject(new Error(message.error.message || "Target lookup failed."));
        return;
      }
      resolve(message.result || {});
    });
    session.send(JSON.stringify({
      id: 1,
      method: "Target.getTargets",
      params: {},
    }));
  });
  session.close();
  return Array.isArray(payload?.targetInfos) ? payload.targetInfos : [];
}

class CdpSession {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.nextId = 0;
    this.pending = new Map();
  }

  static async open(wsUrl) {
    const session = new CdpSession(wsUrl);
    await session.connect();
    await session.send("Runtime.enable");
    return session;
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    this.ws.addEventListener("message", (event) => {
      const message = JSON.parse(event.data.toString());
      if (message.id && this.pending.has(message.id)) {
        const { resolve, reject } = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) {
          reject(new Error(message.error.message || "CDP command failed."));
        } else {
          resolve(message.result || {});
        }
      }
    });
    await new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve, { once: true });
      this.ws.addEventListener("error", reject, { once: true });
    });
  }

  async close() {
    if (!this.ws) {
      return;
    }
    this.ws.close();
    await new Promise((resolve) => {
      this.ws.addEventListener("close", resolve, { once: true });
    }).catch(() => {});
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++this.nextId;
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression) {
    const payload = await this.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    return payload.result ? payload.result.value : undefined;
  }

  async evalFunction(fnSource, args) {
    return this.evaluate(`(${fnSource})(${JSON.stringify(args)})`);
  }
}

async function findCloneTarget() {
  const targets = await fetchTargetInfos();
  const cloneTarget = targets.find((item) => item.type === "page" && String(item.url || "").includes(CLONE_URL_PART));
  if (!cloneTarget?.webSocketDebuggerUrl) {
    if (cloneTarget?.targetId) {
      return {
        ...cloneTarget,
        webSocketDebuggerUrl: `ws://127.0.0.1:${PORT}/devtools/page/${cloneTarget.targetId}`,
      };
    }
    throw new Error(`No page target found for ${CLONE_URL_PART}`);
  }
  return cloneTarget;
}

async function listRenderableNodesForOrigin(session, originId) {
  const nodes = await session.evaluate(
    `window.__viewerDebug?.getRenderableNodeSummariesForOrigin?.(${JSON.stringify(originId)}) || []`,
  );
  return Array.isArray(nodes) ? nodes : [];
}

const BROWSER_IMAGE_HELPERS = String.raw`
async function decodeImageData(base64) {
  const bytes = Uint8Array.from(atob(base64), (ch) => ch.charCodeAt(0));
  const blob = new Blob([bytes], { type: "image/png" });
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0);
  return {
    width: canvas.width,
    height: canvas.height,
    canvas,
    ctx,
    imageData: ctx.getImageData(0, 0, canvas.width, canvas.height).data,
  };
}
`;

const CROP_AND_COMPARE_FN = `
async ({ figmaBase64, cloneBase64, figmaClip, cloneClip }) => {
  ${BROWSER_IMAGE_HELPERS}
  const figma = await decodeImageData(figmaBase64);
  const clone = await decodeImageData(cloneBase64);
  function clampRect(rect, width, height) {
    const x = Math.max(0, Math.min(width - 1, Math.round(rect.x || 0)));
    const y = Math.max(0, Math.min(height - 1, Math.round(rect.y || 0)));
    const maxWidth = Math.max(width - x, 1);
    const maxHeight = Math.max(height - y, 1);
    return {
      x,
      y,
      width: Math.max(1, Math.min(maxWidth, Math.round(rect.width || 1))),
      height: Math.max(1, Math.min(maxHeight, Math.round(rect.height || 1))),
    };
  }
  function cropImage(decoded, rect) {
    const safe = clampRect(rect, decoded.width, decoded.height);
    const canvas = document.createElement("canvas");
    canvas.width = safe.width;
    canvas.height = safe.height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(
      decoded.canvas,
      safe.x,
      safe.y,
      safe.width,
      safe.height,
      0,
      0,
      safe.width,
      safe.height,
    );
    return { canvas, ctx, rect: safe };
  }
  const figmaCropResult = cropImage(figma, figmaClip);
  const cloneCropResult = cropImage(clone, cloneClip);
  const compareWidth = Math.max(24, Math.round((figmaCropResult.rect.width + cloneCropResult.rect.width) / 2));
  const compareHeight = Math.max(24, Math.round((figmaCropResult.rect.height + cloneCropResult.rect.height) / 2));
  function resizedImageData(cropResult, width, height) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(cropResult.canvas, 0, 0, width, height);
    return ctx.getImageData(0, 0, width, height).data;
  }
  const figmaData = resizedImageData(figmaCropResult, compareWidth, compareHeight);
  const cloneData = resizedImageData(cloneCropResult, compareWidth, compareHeight);
  const diffCanvas = document.createElement("canvas");
  diffCanvas.width = compareWidth;
  diffCanvas.height = compareHeight;
  const diffCtx = diffCanvas.getContext("2d");
  const diffImage = diffCtx.createImageData(compareWidth, compareHeight);
  let channelDiffTotal = 0;
  let changedPixels = 0;
  let maxDiff = 0;
  for (let i = 0; i < figmaData.length; i += 4) {
    const dr = Math.abs(figmaData[i] - cloneData[i]);
    const dg = Math.abs(figmaData[i + 1] - cloneData[i + 1]);
    const db = Math.abs(figmaData[i + 2] - cloneData[i + 2]);
    const da = Math.abs(figmaData[i + 3] - cloneData[i + 3]);
    const diff = dr + dg + db + da;
    channelDiffTotal += diff;
    if (diff > 48) {
      changedPixels += 1;
    }
    if (diff > maxDiff) {
      maxDiff = diff;
    }
    const heat = Math.min(255, Math.round(diff / 2));
    diffImage.data[i] = heat;
    diffImage.data[i + 1] = 0;
    diffImage.data[i + 2] = Math.max(0, 255 - heat);
    diffImage.data[i + 3] = 255;
  }
  diffCtx.putImageData(diffImage, 0, 0);
  return {
    figmaRect: figmaCropResult.rect,
    cloneRect: cloneCropResult.rect,
    compareSize: { width: compareWidth, height: compareHeight },
    figmaCropBase64: figmaCropResult.canvas.toDataURL("image/png").replace(/^data:image\\/png;base64,/, ""),
    cloneCropBase64: cloneCropResult.canvas.toDataURL("image/png").replace(/^data:image\\/png;base64,/, ""),
    diffBase64: diffCanvas.toDataURL("image/png").replace(/^data:image\\/png;base64,/, ""),
    metrics: {
      avgDiff: channelDiffTotal / Math.max(1, compareWidth * compareHeight * 4 * 255),
      changedRatio: changedPixels / Math.max(1, compareWidth * compareHeight),
      maxDiff: maxDiff / (4 * 255),
    },
  };
}
`;

function buildNodeMaps(summary) {
  const nodes = Array.isArray(summary.nodes) ? summary.nodes : [];
  const byId = new Map();
  const children = new Map();
  for (const node of nodes) {
    if (!node?.id) {
      continue;
    }
    byId.set(node.id, node);
    if (node.parentId) {
      if (!children.has(node.parentId)) {
        children.set(node.parentId, []);
      }
      children.get(node.parentId).push(node.id);
    }
  }
  return { byId, children };
}

function numericNodeRect(node) {
  if (!node) {
    return null;
  }
  const x = Number(node.x);
  const y = Number(node.y);
  const width = Number(node.width);
  const height = Number(node.height);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !(width > 0) || !(height > 0)) {
    return null;
  }
  return { x, y, width, height };
}

function collectAuditNodeIds(rootId, byId, children, options) {
  const explicit = options.nodeIds.filter((nodeId) => byId.has(nodeId));
  if (explicit.length) {
    return explicit;
  }
  const selected = [];
  const queue = [{ id: rootId, depth: 0 }];
  while (queue.length && selected.length < options.limit) {
    const current = queue.shift();
    const node = byId.get(current.id);
    if (!node) {
      continue;
    }
    const rect = numericNodeRect(node);
    const isText = node.type === "TEXT";
    if (rect) {
      const largeEnough = isText || rect.width >= options.minSize || rect.height >= options.minSize;
      if (largeEnough) {
        selected.push(current.id);
      }
    }
    if (current.depth >= options.depth) {
      continue;
    }
    for (const childId of children.get(current.id) || []) {
      queue.push({ id: childId, depth: current.depth + 1 });
    }
  }
  return selected.slice(0, options.limit);
}

function relativeCrop(nodeRect, frameRect, imageWidth, imageHeight, padding = 0) {
  const scaleX = imageWidth / frameRect.width;
  const scaleY = imageHeight / frameRect.height;
  const rawX = (nodeRect.x - frameRect.x - padding) * scaleX;
  const rawY = (nodeRect.y - frameRect.y - padding) * scaleY;
  const rawWidth = (nodeRect.width + padding * 2) * scaleX;
  const rawHeight = (nodeRect.height + padding * 2) * scaleY;
  return {
    x: Math.max(0, rawX),
    y: Math.max(0, rawY),
    width: Math.max(1, rawWidth),
    height: Math.max(1, rawHeight),
  };
}

function selectRenderableNodes(nodes, options) {
  return (nodes || [])
    .filter((node) => node && node.worldBounds)
    .filter((node) => {
      if (node.type === "TEXT") {
        return true;
      }
      return node.worldBounds.width >= options.minSize || node.worldBounds.height >= options.minSize;
    })
    .sort((left, right) => {
      const leftArea = (left.worldBounds.width || 0) * (left.worldBounds.height || 0);
      const rightArea = (right.worldBounds.width || 0) * (right.worldBounds.height || 0);
      return rightArea - leftArea;
    })
    .slice(0, options.limit);
}

function buildMarkdown(report) {
  const lines = [];
  lines.push("# Renderable Layer Audit");
  lines.push("");
  lines.push(`- Generated: ${report.generatedAt}`);
  lines.push(`- Frame: ${report.frameName} (\`${report.frameId}\`)`);
  lines.push(`- Origin: ${report.originName} (\`${report.originId}\`)`);
  lines.push(`- Nodes audited: ${report.nodes.length}`);
  lines.push("");
  lines.push("| Node | Type | Class | avgDiff | changedRatio | maxDiff | Clone | Figma | Diff |");
  lines.push("| --- | --- | --- | ---: | ---: | ---: | --- | --- | --- |");
  for (const node of report.nodes) {
    lines.push(`| ${node.name} (\`${node.id}\`) | ${node.type} | ${node.renderClass} | ${node.metrics.avgDiff} | ${node.metrics.changedRatio} | ${node.metrics.maxDiff} | \`${node.files.clone}\` | \`${node.files.figma}\` | \`${node.files.diff}\` |`);
  }
  lines.push("");
  return `${lines.join("\n")}\n`;
}

async function main() {
  if (typeof fetch !== "function" || typeof WebSocket !== "function") {
    throw new Error("This script requires a recent Node runtime with fetch and WebSocket support.");
  }

  const options = parseArgs(process.argv.slice(2));
  const summary = readJson(SUMMARY_PATH);
  const { byId, children } = buildNodeMaps(summary);
  const frameNode = byId.get(options.frameId);
  const frameRect = numericNodeRect(frameNode);
  if (!frameNode || !frameRect) {
    throw new Error(`Could not resolve frame ${options.frameId}`);
  }

  const frameReport = readJson(FRAME_REPORT_PATH).frames.find((entry) => entry.id === options.frameId);
  if (!frameReport) {
    throw new Error(`Could not find frame ${options.frameId} in ${FRAME_REPORT_PATH}`);
  }

  const figmaFramePath = path.join(ROOT, frameReport.files.figmaFrame);
  const cloneFramePath = path.join(ROOT, frameReport.files.cloneFrame);
  const figmaFrameBase64 = readBase64(figmaFramePath);
  const cloneFrameBase64 = readBase64(cloneFramePath);
  const target = await findCloneTarget();
  const session = await CdpSession.open(target.webSocketDebuggerUrl);

  try {
    const dimensions = await session.evalFunction(`
      async ({ figmaBase64, cloneBase64 }) => {
        ${BROWSER_IMAGE_HELPERS}
        const figma = await decodeImageData(figmaBase64);
        const clone = await decodeImageData(cloneBase64);
        return {
          figma: { width: figma.width, height: figma.height },
          clone: { width: clone.width, height: clone.height },
        };
      }
    `, { figmaBase64: figmaFrameBase64, cloneBase64: cloneFrameBase64 });

    const liveNodes = await listRenderableNodesForOrigin(session, options.originId);
    if (!liveNodes.length) {
      throw new Error(`No live renderable nodes were found for origin ${options.originId}.`);
    }
    const nodes = selectRenderableNodes(liveNodes, options);
    const originNode = byId.get(options.originId) || null;
    const originName = originNode?.name || liveNodes[0]?.originInstanceId || options.originId;
    const frameSlug = sanitizeSegment(`${frameNode.name}-${frameNode.id}`);
    const originSlug = sanitizeSegment(`${originName}-${options.originId}`);
    const outDir = path.join(OUT_BASE, `${frameSlug}-${originSlug}`);
    fs.mkdirSync(outDir, { recursive: true });

    const report = {
      generatedAt: new Date().toISOString(),
      frameId: frameNode.id,
      frameName: frameNode.name || frameNode.id,
      originId: options.originId,
      originName,
      frameFiles: {
        figma: path.relative(ROOT, figmaFramePath),
        clone: path.relative(ROOT, cloneFramePath),
      },
      nodes: [],
    };

    for (const node of nodes) {
      const nodeRect = node.worldBounds || null;
      if (!nodeRect) {
        continue;
      }
      const figmaClip = relativeCrop(nodeRect, frameRect, dimensions.figma.width, dimensions.figma.height, options.padding);
      const cloneClip = relativeCrop(nodeRect, frameRect, dimensions.clone.width, dimensions.clone.height, options.padding);
      const result = await session.evalFunction(CROP_AND_COMPARE_FN, {
        figmaBase64: figmaFrameBase64,
        cloneBase64: cloneFrameBase64,
        figmaClip,
        cloneClip,
      });
      const nodeSlug = sanitizeSegment(`${node.name || node.id}-${node.id}`);
      const figmaOut = path.join(outDir, `${nodeSlug}-figma.png`);
      const cloneOut = path.join(outDir, `${nodeSlug}-clone.png`);
      const diffOut = path.join(outDir, `${nodeSlug}-diff.png`);
      writeBase64Png(figmaOut, result.figmaCropBase64);
      writeBase64Png(cloneOut, result.cloneCropBase64);
      writeBase64Png(diffOut, result.diffBase64);
      report.nodes.push({
        id: node.id,
        name: node.name || node.id,
        type: node.type || "",
        renderClass: node.renderClass || "",
        worldRect: nodeRect,
        figmaRect: result.figmaRect,
        cloneRect: result.cloneRect,
        compareSize: result.compareSize,
        metrics: {
          avgDiff: roundMetric(result.metrics.avgDiff),
          changedRatio: roundMetric(result.metrics.changedRatio),
          maxDiff: roundMetric(result.metrics.maxDiff),
        },
        files: {
          figma: path.relative(ROOT, figmaOut),
          clone: path.relative(ROOT, cloneOut),
          diff: path.relative(ROOT, diffOut),
        },
      });
    }

    report.nodes.sort((left, right) => (
      (right.metrics.changedRatio + right.metrics.avgDiff) - (left.metrics.changedRatio + left.metrics.avgDiff)
    ));

    const jsonPath = path.join(outDir, "report.json");
    const mdPath = path.join(outDir, "report.md");
    fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2));
    fs.writeFileSync(mdPath, buildMarkdown(report));
    console.log(JSON.stringify({
      reportJson: path.relative(ROOT, jsonPath),
      reportMd: path.relative(ROOT, mdPath),
      nodeCount: report.nodes.length,
      topNode: report.nodes[0] || null,
    }, null, 2));
  } finally {
    await session.close();
  }
}

main().catch((error) => {
  console.error(error.stack || String(error));
  process.exit(1);
});
