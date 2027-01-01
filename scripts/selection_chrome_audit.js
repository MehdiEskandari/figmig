#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");
const { setTimeout: delay } = require("timers/promises");

const ROOT = process.cwd();
const HOST = "127.0.0.1";
const PORT = Number(process.env.ATTACH_PORT || 9333);
const ARGS = parseArgs(process.argv.slice(2));
const SUMMARY_PATH = resolvePath(
  ARGS.summaryPath || process.env.SELECTION_AUDIT_SUMMARY_PATH,
  path.join(ROOT, "apps", "converter_app", "jobs", "a6c438f51b7c", "summary.json"),
);
const OUT_DIR = resolvePath(
  ARGS.outDir || process.env.SELECTION_AUDIT_OUT_DIR,
  path.join(ROOT, "trash", "selection-chrome-audit"),
);
const FIGMA_FILE_URL = ARGS.figmaUrl || process.env.SELECTION_AUDIT_FIGMA_URL
  || "";
const FIGMA_URL_PART = ARGS.figmaUrlPart || process.env.SELECTION_AUDIT_FIGMA_URL_PART
  || FIGMA_FILE_URL.split("?")[0];
if (!FIGMA_URL_PART) throw new Error("Provide your reference URL or matching tab URL fragment.");
const CLONE_URL_PART = ARGS.cloneUrlPart || process.env.SELECTION_AUDIT_CLONE_URL_PART
  || "127.0.0.1:8123/design/?doc=019e99c6-1891-74e3-a19f-1f48509e7e87";
const CLONE_URL = ARGS.cloneUrl || process.env.SELECTION_AUDIT_CLONE_URL || "";
const PAGE_NAME = ARGS.pageName || process.env.SELECTION_AUDIT_PAGE_NAME || "🖲  Buttons ";
const PAGE_ID = ARGS.pageId || process.env.SELECTION_AUDIT_PAGE_ID || "";
const MAX_NODES = Math.max(1, Number(ARGS.maxNodes || process.env.SELECTION_AUDIT_MAX_NODES || 8));
const NODE_IDS = String(ARGS.nodeIds || process.env.SELECTION_AUDIT_NODE_IDS || "")
  .split(",")
  .map((value) => value.trim())
  .filter(Boolean);
const AUDITABLE_LAYER_TYPES = new Set([
  "BOOLEAN_OPERATION",
  "COMPONENT",
  "ELLIPSE",
  "FRAME",
  "GROUP",
  "INSTANCE",
  "LINE",
  "RECTANGLE",
  "REGULAR_POLYGON",
  "ROUNDED_RECTANGLE",
  "SYMBOL",
  "TEXT",
  "VECTOR",
]);

fs.mkdirSync(OUT_DIR, { recursive: true });

function resolvePath(value, fallback) {
  if (!value) {
    return fallback;
  }
  return path.isAbsolute(value) ? value : path.join(ROOT, value);
}

function usage() {
  console.error([
    "Usage:",
    "  node scripts/selection_chrome_audit.js [options]",
    "",
    "Options:",
    "  --summary <summary.json>       Decoder summary for node metadata.",
    "  --out <dir>                   Output directory.",
    "  --figma-url <url>             Figma file URL.",
    "  --figma-url-part <part>       CDP target URL substring for Figma.",
    "  --clone-url <url>             Optional local URL to navigate/reload.",
    "  --clone-url-part <part>       CDP target URL substring for local viewer.",
    "  --page <name>                 Page name for automatic node selection.",
    "  --page-id <id>                Page/canvas id for automatic node selection.",
    "  --nodes <ids>                 Comma-separated node ids to audit.",
    "  --max-nodes <n>               Max automatic sample count. Default: 8",
    "  -h, --help                    Show this help.",
  ].join("\n"));
}

function parseArgs(argv) {
  const options = {
    summaryPath: "",
    outDir: "",
    figmaUrl: "",
    figmaUrlPart: "",
    cloneUrl: "",
    cloneUrlPart: "",
    pageName: "",
    pageId: "",
    nodeIds: "",
    maxNodes: "",
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--summary") {
      options.summaryPath = argv[index + 1] || "";
      index += 1;
    } else if (arg === "--out") {
      options.outDir = argv[index + 1] || "";
      index += 1;
    } else if (arg === "--figma-url") {
      options.figmaUrl = argv[index + 1] || "";
      index += 1;
    } else if (arg === "--figma-url-part") {
      options.figmaUrlPart = argv[index + 1] || "";
      index += 1;
    } else if (arg === "--clone-url") {
      options.cloneUrl = argv[index + 1] || "";
      index += 1;
    } else if (arg === "--clone-url-part") {
      options.cloneUrlPart = argv[index + 1] || "";
      index += 1;
    } else if (arg === "--page") {
      options.pageName = argv[index + 1] || "";
      index += 1;
    } else if (arg === "--page-id") {
      options.pageId = argv[index + 1] || "";
      index += 1;
    } else if (arg === "--nodes") {
      options.nodeIds = argv[index + 1] || "";
      index += 1;
    } else if (arg === "--max-nodes") {
      options.maxNodes = argv[index + 1] || "";
      index += 1;
    } else if (arg === "-h" || arg === "--help") {
      usage();
      process.exit(0);
    } else {
      usage();
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return options;
}

function log(message) {
  const stamp = new Date().toISOString().slice(11, 19);
  console.log(`[${stamp}] ${message}`);
}

function round(value, precision = 3) {
  if (!Number.isFinite(value)) {
    return 0;
  }
  const factor = 10 ** precision;
  return Math.round(value * factor) / factor;
}

function clipRect(x, y, width, height) {
  return {
    x: round(Math.max(0, x)),
    y: round(Math.max(0, y)),
    width: round(Math.max(1, width)),
    height: round(Math.max(1, height)),
    scale: 1,
  };
}

function writeBase64Png(filePath, base64) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, Buffer.from(base64, "base64"));
}

async function fetchJson(url) {
  const response = await fetch(url);
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`Request failed for ${url}: ${response.status} ${response.statusText}`);
  }
  return text ? JSON.parse(text) : {};
}

async function fetchTargets() {
  return fetchJson(`http://${HOST}:${PORT}/json/list`);
}

async function findPageTarget(urlPart) {
  const targets = await fetchTargets();
  const target = targets.find((entry) => entry.type === "page" && String(entry.url || "").includes(urlPart));
  if (!target?.webSocketDebuggerUrl) {
    throw new Error(`No page target found for ${urlPart}`);
  }
  return target;
}

async function pageTargetProbe(target) {
  if (!target?.webSocketDebuggerUrl) {
    return null;
  }
  const session = await CdpSession.open(target.webSocketDebuggerUrl);
  try {
    return await session.evaluate(`(() => ({
      href: location.href,
      title: document.title,
      viewerReady: !!window.__viewerDebug?.selectNode && document.body.classList.contains("viewer-ready"),
      figmaCanvasReady: (() => {
        const canvases = Array.from(document.querySelectorAll("canvas"));
        const hasVisibleCanvas = canvases.some((canvas) => {
          const rect = canvas.getBoundingClientRect();
          const style = getComputedStyle(canvas);
          return rect.width > 100 && rect.height > 100 && style.display !== "none" && style.visibility !== "hidden";
        });
        const center = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2);
        const centerClass = String(center?.className || "");
        const centerParentClass = String(center?.parentElement?.className || "");
        const loadingCenter = /progress_bar|loading|spinner/i.test(centerClass + " " + centerParentClass);
        return hasVisibleCanvas && !loadingCenter;
      })(),
      bodyClass: document.body?.className || ""
    }))()`);
  } catch {
    return null;
  } finally {
    await session.close();
  }
}

async function findReadyPageTarget(urlPart, readyKey) {
  const targets = (await fetchTargets())
    .filter((entry) => entry.type === "page" && String(entry.url || "").includes(urlPart));
  if (!targets.length) {
    throw new Error(`No page target found for ${urlPart}`);
  }
  if (targets.length === 1) {
    return targets[0];
  }
  for (const target of targets) {
    const probe = await pageTargetProbe(target);
    if (probe?.[readyKey]) {
      return target;
    }
  }
  return targets[targets.length - 1];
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
    await session.send("Page.enable");
    await session.send("Runtime.enable");
    await session.send("DOM.enable");
    return session;
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    this.ws.addEventListener("message", (event) => {
      const message = JSON.parse(event.data.toString());
      if (!message.id || !this.pending.has(message.id)) {
        return;
      }
      const { resolve, reject } = this.pending.get(message.id);
      this.pending.delete(message.id);
      if (message.error) {
        reject(new Error(message.error.message || "CDP command failed."));
      } else {
        resolve(message.result || {});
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
    await Promise.race([
      new Promise((resolve) => this.ws.addEventListener("close", resolve, { once: true })),
      delay(700),
    ]);
  }

  send(method, params = {}) {
    const id = ++this.nextId;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
    });
  }

  async evaluate(expression) {
    const result = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.text || "Runtime evaluation failed.");
    }
    return result.result ? result.result.value : undefined;
  }

  async evalFunction(fnSource, args) {
    return this.evaluate(`(${fnSource})(${JSON.stringify(args)})`);
  }

  async bringToFront() {
    await this.send("Page.bringToFront");
  }

  async navigate(url) {
    await this.send("Page.navigate", { url });
  }

  async reload(ignoreCache = true) {
    await this.send("Page.reload", { ignoreCache });
  }

  async viewportClip() {
    const viewport = await this.evaluate(`(() => ({
      width: Math.max(window.innerWidth || 0, document.documentElement?.clientWidth || 0),
      height: Math.max(window.innerHeight || 0, document.documentElement?.clientHeight || 0),
      dpr: window.devicePixelRatio || 1,
    }))()`);
    return clipRect(0, 0, viewport.width, viewport.height);
  }

  async figmaCanvasClip() {
    const rect = await this.evaluate(`(() => {
      const canvases = Array.from(document.querySelectorAll("canvas"))
        .map((canvas) => {
          const rect = canvas.getBoundingClientRect();
          const style = getComputedStyle(canvas);
          return {
            x: rect.left,
            y: rect.top,
            width: rect.width,
            height: rect.height,
            visible: rect.width > 100 && rect.height > 100 && style.display !== "none" && style.visibility !== "hidden",
          };
        })
        .filter((entry) => entry.visible)
        .sort((left, right) => (right.width * right.height) - (left.width * left.height));
      return canvases[0] || null;
    })()`);
    if (!rect) {
      return this.viewportClip();
    }
    return clipRect(rect.x, rect.y, rect.width, rect.height);
  }

  async cloneStageClip() {
    const rect = await this.evaluate(`(() => {
      const stage = document.querySelector(".scene-stage") || document.querySelector(".scene-viewport") || document.querySelector(".viewer-viewport");
      if (!stage) {
        return null;
      }
      const rect = stage.getBoundingClientRect();
      return { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
    })()`);
    if (!rect) {
      return this.viewportClip();
    }
    return clipRect(rect.x, rect.y, rect.width, rect.height);
  }

  async captureScreenshotBase64(clip = null) {
    const params = { format: "png", fromSurface: true };
    if (clip) {
      params.clip = clip;
    }
    const payload = await this.send("Page.captureScreenshot", params);
    return payload.data;
  }

  async captureScreenshotToFile(filePath, clip = null) {
    const base64 = await this.captureScreenshotBase64(clip);
    writeBase64Png(filePath, base64);
    return base64;
  }

  async mouseMove(x, y, buttons = 0) {
    await this.send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x,
      y,
      button: "none",
      buttons,
    });
  }

  async click(x, y, settleMs = 250) {
    await this.mouseMove(x, y, 0);
    await delay(80);
    await this.send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      x,
      y,
      button: "left",
      buttons: 1,
      clickCount: 1,
    });
    await delay(50);
    await this.send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      x,
      y,
      button: "left",
      buttons: 0,
      clickCount: 1,
    });
    await delay(settleMs);
  }

  async keyPress(key, code, modifiers = 0, text = "", settleMs = 180) {
    await this.send("Input.dispatchKeyEvent", {
      type: text ? "keyDown" : "rawKeyDown",
      key,
      code,
      text,
      unmodifiedText: text,
      modifiers,
      windowsVirtualKeyCode: virtualKeyCodeFor(key, code),
      nativeVirtualKeyCode: virtualKeyCodeFor(key, code),
    });
    await delay(45);
    await this.send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key,
      code,
      modifiers,
      windowsVirtualKeyCode: virtualKeyCodeFor(key, code),
      nativeVirtualKeyCode: virtualKeyCodeFor(key, code),
    });
    await delay(settleMs);
  }
}

function virtualKeyCodeFor(key, code) {
  if (key === "Escape") return 27;
  if (key === "@") return 50;
  if (key === "Shift") return 16;
  if (key === "Meta") return 91;
  if (code === "Digit0") return 48;
  return 0;
}

async function pressShift2(session, settleMs = 900) {
  await session.send("Input.dispatchKeyEvent", {
    type: "rawKeyDown",
    key: "Shift",
    code: "ShiftLeft",
    modifiers: 8,
    windowsVirtualKeyCode: 16,
    nativeVirtualKeyCode: 16,
  });
  await session.send("Input.dispatchKeyEvent", {
    type: "keyDown",
    key: "@",
    code: "Digit2",
    text: "@",
    unmodifiedText: "@",
    modifiers: 8,
    windowsVirtualKeyCode: 50,
    nativeVirtualKeyCode: 50,
  });
  await delay(50);
  await session.send("Input.dispatchKeyEvent", {
    type: "keyUp",
    key: "@",
    code: "Digit2",
    modifiers: 8,
    windowsVirtualKeyCode: 50,
    nativeVirtualKeyCode: 50,
  });
  await session.send("Input.dispatchKeyEvent", {
    type: "keyUp",
    key: "Shift",
    code: "ShiftLeft",
    windowsVirtualKeyCode: 16,
    nativeVirtualKeyCode: 16,
  });
  await delay(settleMs);
}

async function waitFor(callback, message, timeoutMs = 25000, pollMs = 250) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const value = await callback();
    if (value) {
      return value;
    }
    await delay(pollMs);
  }
  throw new Error(message);
}

async function waitForFigma(session) {
  await waitFor(async () => {
    try {
      return session.evaluate(`(() => {
        const canvases = Array.from(document.querySelectorAll("canvas"));
        const hasVisibleCanvas = canvases.some((canvas) => {
          const rect = canvas.getBoundingClientRect();
          const style = getComputedStyle(canvas);
          return rect.width > 100 && rect.height > 100 && style.display !== "none" && style.visibility !== "hidden";
        });
        const center = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2);
        const centerClass = String(center?.className || "");
        const centerParentClass = String(center?.parentElement?.className || "");
        const loadingCenter = /progress_bar|loading|spinner/i.test(centerClass + " " + centerParentClass);
        return hasVisibleCanvas && !loadingCenter;
      })()`);
    } catch {
      return false;
    }
  }, "Figma canvas did not become ready.", 90000, 700);
}

async function waitForClone(session) {
  await waitFor(async () => {
    try {
      return session.evaluate(`!!window.__viewerDebug?.selectNode && document.body.classList.contains("viewer-ready")`);
    } catch {
      return false;
    }
  }, "Local viewer did not become ready.", 45000, 400);
}

function figmaUrlForNode(nodeId) {
  const url = new URL(FIGMA_FILE_URL);
  url.searchParams.set("node-id", String(nodeId || "").replace(/:/g, "-"));
  return url.toString();
}

function readSummary() {
  const payload = JSON.parse(fs.readFileSync(SUMMARY_PATH, "utf8"));
  const nodes = Array.isArray(payload.nodes) ? payload.nodes.filter(Boolean) : [];
  const byId = new Map(nodes.map((node) => [node.id, node]));
  return { payload, nodes, byId };
}

function pageIdForName(nodes, pageName) {
  const page = nodes.find((node) => node && (node.type === "CANVAS" || node.kind === "PAGE") && node.name === pageName);
  return page?.id || "";
}

function chooseAuditNodes(nodes, byId) {
  if (NODE_IDS.length) {
    return NODE_IDS.map((id) => byId.get(id)).filter(Boolean);
  }
  const pageId = PAGE_ID || pageIdForName(nodes, PAGE_NAME);
  const candidates = nodes
    .filter((node) => node && node.visible !== false && node.pageId === pageId)
    .filter((node) => AUDITABLE_LAYER_TYPES.has(String(node.type || "").toUpperCase()))
    .sort((left, right) => {
      const rank = typeRank(left.type) - typeRank(right.type);
      return rank || ((Number(left.y) || 0) - (Number(right.y) || 0)) || ((Number(left.x) || 0) - (Number(right.x) || 0));
    });
  const selected = [];
  const seenTypes = new Set();
  for (const node of candidates) {
    const type = String(node.type || "");
    if (seenTypes.has(type)) {
      continue;
    }
    selected.push(node);
    seenTypes.add(type);
    if (selected.length >= MAX_NODES) {
      break;
    }
  }
  for (const node of candidates) {
    if (selected.length >= MAX_NODES) {
      break;
    }
    if (!selected.some((entry) => entry.id === node.id)) {
      selected.push(node);
    }
  }
  return selected;
}

function typeRank(type) {
  const normalized = String(type || "").toUpperCase();
  return {
    FRAME: 0,
    INSTANCE: 1,
    SYMBOL: 2,
    COMPONENT: 3,
    GROUP: 4,
    TEXT: 5,
    VECTOR: 6,
    BOOLEAN_OPERATION: 7,
    RECTANGLE: 8,
    ROUNDED_RECTANGLE: 9,
    ELLIPSE: 10,
    LINE: 11,
    REGULAR_POLYGON: 12,
  }[normalized] ?? 9;
}

const DETECT_CHROME_FN = `
async ({ screenshotBase64, baselineBase64 = "" }) => {
  async function decodeImageData(base64) {
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const blob = new Blob([bytes], { type: "image/png" });
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(bitmap, 0, 0);
    return {
      width: bitmap.width,
      height: bitmap.height,
      data: ctx.getImageData(0, 0, bitmap.width, bitmap.height).data,
    };
  }

  function pixelClass(r, g, b, a) {
    if (a < 100) return "";
    const isSelectionBlue =
      b > 165 &&
      g > 95 &&
      r < 130 &&
      (b - g) > 10 &&
      (b - r) > 45;
    if (isSelectionBlue) return "blue";
    const isComponentPurple =
      r > 105 &&
      r < 205 &&
      g > 35 &&
      g < 165 &&
      b > 145 &&
      (b - r) > 15 &&
      (r - g) > 15;
    if (isComponentPurple) return "purple";
    return "";
  }

  function componentsForClass(mask, width, height) {
    const visited = new Uint8Array(mask.length);
    const queue = new Int32Array(mask.length);
    const components = [];
    for (let start = 0; start < mask.length; start += 1) {
      if (!mask[start] || visited[start]) continue;
      let head = 0;
      let tail = 0;
      queue[tail++] = start;
      visited[start] = 1;
      let minX = width;
      let minY = height;
      let maxX = 0;
      let maxY = 0;
      let pixelCount = 0;
      while (head < tail) {
        const current = queue[head++];
        const x = current % width;
        const y = Math.floor(current / width);
        pixelCount += 1;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
        const neighbors = [current - 1, current + 1, current - width, current + width];
        if (x === 0) neighbors[0] = -1;
        if (x === width - 1) neighbors[1] = -1;
        if (y === 0) neighbors[2] = -1;
        if (y === height - 1) neighbors[3] = -1;
        for (const next of neighbors) {
          if (next < 0 || next >= mask.length || !mask[next] || visited[next]) continue;
          visited[next] = 1;
          queue[tail++] = next;
        }
      }
      const boxWidth = maxX - minX + 1;
      const boxHeight = maxY - minY + 1;
      const boxArea = boxWidth * boxHeight;
      components.push({
        x: minX,
        y: minY,
        width: boxWidth,
        height: boxHeight,
        cx: minX + boxWidth / 2,
        cy: minY + boxHeight / 2,
        pixelCount,
        fillRatio: pixelCount / Math.max(1, boxArea),
        aspect: boxWidth / Math.max(1, boxHeight),
      });
    }
    components.sort((a, b) => b.pixelCount - a.pixelCount);
    return components;
  }

  function summarizeClass(components) {
    let pixelCount = 0;
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (const item of components) {
      pixelCount += item.pixelCount;
      minX = Math.min(minX, item.x);
      minY = Math.min(minY, item.y);
      maxX = Math.max(maxX, item.x + item.width);
      maxY = Math.max(maxY, item.y + item.height);
    }
    const aggregateBox = components.length
      ? { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
      : null;
    const handles = components.filter((item) =>
      item.width >= 3 &&
      item.width <= 24 &&
      item.height >= 3 &&
      item.height <= 24 &&
      item.fillRatio >= 0.35
    );
    const outlines = components.filter((item) =>
      (item.width >= 40 || item.height >= 40) &&
      item.fillRatio < 0.35
    );
    const labels = components.filter((item) =>
      item.width >= 24 &&
      item.height >= 9 &&
      item.height <= 34 &&
      item.aspect >= 1.6 &&
      item.fillRatio >= 0.25
    );
    const thinSegments = components.filter((item) =>
      item.pixelCount >= 3 &&
      item.pixelCount <= 120 &&
      (
        (item.width >= 10 && item.height <= 5) ||
        (item.height >= 10 && item.width <= 5)
      )
    );
    return {
      pixelCount,
      componentCount: components.length,
      aggregateBox,
      largest: components[0] || null,
      handleCount: handles.length,
      outlineCount: outlines.length,
      labelCount: labels.length,
      thinSegmentCount: thinSegments.length,
      topComponents: components.slice(0, 8),
    };
  }

  const decoded = await decodeImageData(screenshotBase64);
  const baseline = baselineBase64 ? await decodeImageData(baselineBase64) : null;
  const masks = {
    blue: new Uint8Array(decoded.width * decoded.height),
    purple: new Uint8Array(decoded.width * decoded.height),
  };
  for (let y = 0; y < decoded.height; y += 1) {
    for (let x = 0; x < decoded.width; x += 1) {
      const offset = (y * decoded.width + x) * 4;
      if (baseline && baseline.width === decoded.width && baseline.height === decoded.height) {
        const delta =
          Math.abs(decoded.data[offset] - baseline.data[offset]) +
          Math.abs(decoded.data[offset + 1] - baseline.data[offset + 1]) +
          Math.abs(decoded.data[offset + 2] - baseline.data[offset + 2]) +
          Math.abs(decoded.data[offset + 3] - baseline.data[offset + 3]);
        if (delta <= 28) {
          continue;
        }
      }
      const cls = pixelClass(
        decoded.data[offset],
        decoded.data[offset + 1],
        decoded.data[offset + 2],
        decoded.data[offset + 3],
      );
      if (cls) {
        masks[cls][y * decoded.width + x] = 1;
      }
    }
  }
  const blueComponents = componentsForClass(masks.blue, decoded.width, decoded.height);
  const purpleComponents = componentsForClass(masks.purple, decoded.width, decoded.height);
  const blue = summarizeClass(blueComponents);
  const purple = summarizeClass(purpleComponents);
  const dominant = blue.pixelCount >= purple.pixelCount ? "blue" : "purple";
  const summary = dominant === "blue" ? blue : purple;
  const model = [];
  if (summary.outlineCount > 0 || summary.aggregateBox) model.push("outline");
  if (summary.handleCount >= 2) model.push("resize-handles");
  if (summary.labelCount > 0) model.push("label-badge");
  if (summary.thinSegmentCount >= 8) model.push("dashed-or-segmented-outline");
  if (!model.length && (blue.pixelCount || purple.pixelCount)) model.push("chrome-pixels");
  return {
    width: decoded.width,
    height: decoded.height,
    dominantColor: dominant,
    model,
    blue,
    purple,
  };
}
`;

function compactDetection(detection) {
  if (!detection) {
    return null;
  }
  const dominant = detection[detection.dominantColor] || detection.blue || detection.purple;
  return {
    dominantColor: detection.dominantColor,
    model: detection.model || [],
    pixelCount: dominant?.pixelCount || 0,
    componentCount: dominant?.componentCount || 0,
    handleCount: dominant?.handleCount || 0,
    outlineCount: dominant?.outlineCount || 0,
    labelCount: dominant?.labelCount || 0,
    thinSegmentCount: dominant?.thinSegmentCount || 0,
    aggregateBox: dominant?.aggregateBox || null,
  };
}

function mergeCompactDetections(entries) {
  const detections = entries
    .map((entry) => entry?.detection ? compactDetection(entry.detection) : null)
    .filter(Boolean);
  if (!detections.length) {
    return null;
  }
  const best = detections
    .slice()
    .sort((left, right) => (
      ((right.model || []).length - (left.model || []).length) ||
      ((right.pixelCount || 0) - (left.pixelCount || 0))
    ))[0];
  const model = Array.from(new Set(detections.flatMap((entry) => entry.model || [])));
  return {
    ...best,
    model,
    probeCount: detections.length,
    totalPixelCount: detections.reduce((sum, entry) => sum + (entry.pixelCount || 0), 0),
  };
}

function gapForState(figmaDetection, cloneDetection) {
  const figma = Array.isArray(figmaDetection)
    ? mergeCompactDetections(figmaDetection)
    : compactDetection(figmaDetection);
  const clone = Array.isArray(cloneDetection)
    ? mergeCompactDetections(cloneDetection)
    : compactDetection(cloneDetection);
  if (!figma || !clone) {
    return "not-compared";
  }
  const figmaHasChrome = figma.pixelCount > 20;
  const cloneHasChrome = clone.pixelCount > 20;
  if (figmaHasChrome && !cloneHasChrome) {
    return "missing-local-chrome";
  }
  if (!figmaHasChrome && cloneHasChrome) {
    return "extra-local-chrome";
  }
  if (!figmaHasChrome && !cloneHasChrome) {
    return "no-reference-chrome-detected";
  }
  const missing = figma.model.filter((item) => !clone.model.includes(item));
  if (missing.length) {
    return `missing-local-model:${missing.join("+")}`;
  }
  return "ok";
}

function hoverGapForState(figmaDetection, cloneDetection, figmaBaseline) {
  const figma = Array.isArray(figmaDetection)
    ? mergeCompactDetections(figmaDetection)
    : compactDetection(figmaDetection);
  const clone = Array.isArray(cloneDetection)
    ? mergeCompactDetections(cloneDetection)
    : compactDetection(cloneDetection);
  if (!figma || !clone) {
    return "not-compared";
  }
  const baseline = compactDetection(figmaBaseline?.initialDetection);
  const baselineAlreadyFocused = !!(baseline?.pixelCount > 20 && (baseline.model || []).length);
  const figmaHasChrome = figma.pixelCount > 20;
  const cloneHasChrome = clone.pixelCount > 20;
  if (baselineAlreadyFocused && !figmaHasChrome && cloneHasChrome) {
    return "unstable-reference-hover";
  }
  if (baselineAlreadyFocused && figmaHasChrome && cloneHasChrome && figma.model.length === 0) {
    return "unstable-reference-hover";
  }
  return gapForState(figmaDetection, cloneDetection);
}

function detectionWithLocalResizeMetadata(detection, metadata) {
  const compact = compactDetection(detection);
  if (!compact) {
    return compact;
  }
  const handles = metadata?.resize?.handles;
  const handleCount = handles && typeof handles === "object"
    ? Object.keys(handles).filter((key) => {
        const handle = handles[key];
        return Number.isFinite(Number(handle?.clientX)) && Number.isFinite(Number(handle?.clientY));
      }).length
    : 0;
  if (handleCount < 2 || compact.model.includes("resize-handles")) {
    return compact;
  }
  return {
    ...compact,
    model: [...compact.model, "resize-handles"],
    localMetadataHandleCount: handleCount,
  };
}

function gapForLocalState(figmaDetection, cloneDetection, cloneMetadata) {
  const figma = Array.isArray(figmaDetection)
    ? mergeCompactDetections(figmaDetection)
    : compactDetection(figmaDetection);
  const clone = detectionWithLocalResizeMetadata(cloneDetection, cloneMetadata);
  if (!figma || !clone) {
    return "not-compared";
  }
  const figmaHasChrome = figma.pixelCount > 20;
  const cloneHasChrome = clone.pixelCount > 20;
  if (figmaHasChrome && !cloneHasChrome) {
    return "missing-local-chrome";
  }
  if (!figmaHasChrome && cloneHasChrome) {
    return "extra-local-chrome";
  }
  if (!figmaHasChrome && !cloneHasChrome) {
    return "no-reference-chrome-detected";
  }
  const missing = figma.model.filter((item) => !clone.model.includes(item));
  if (missing.length) {
    return `missing-local-model:${missing.join("+")}`;
  }
  return "ok";
}

function hoverProbePointsFromBox(box, viewportClip = null) {
  if (!box) {
    const fallbackWidth = Math.max(Number(viewportClip?.width) || 0, 1);
    const fallbackHeight = Math.max(Number(viewportClip?.height) || 0, 1);
    const centerX = fallbackWidth / 2;
    const centerY = fallbackHeight / 2;
    const radiusX = Math.min(Math.max(fallbackWidth * 0.18, 80), 260);
    const radiusY = Math.min(Math.max(fallbackHeight * 0.18, 60), 190);
    return [
      { id: "viewport-center", x: centerX, y: centerY },
      { id: "viewport-left", x: centerX - radiusX, y: centerY },
      { id: "viewport-right", x: centerX + radiusX, y: centerY },
      { id: "viewport-top", x: centerX, y: centerY - radiusY },
      { id: "viewport-bottom", x: centerX, y: centerY + radiusY },
    ];
  }
  const x = Number(box.x) || 0;
  const y = Number(box.y) || 0;
  const width = Math.max(Number(box.width) || 0, 1);
  const height = Math.max(Number(box.height) || 0, 1);
  const insetX = Math.min(Math.max(width * 0.22, 6), Math.max(width * 0.5 - 1, 1));
  const insetY = Math.min(Math.max(height * 0.22, 6), Math.max(height * 0.5 - 1, 1));
  return [
    { id: "center", x: x + width * 0.5, y: y + height * 0.5 },
    { id: "top-left", x: x + insetX, y: y + insetY },
    { id: "top-right", x: x + width - insetX, y: y + insetY },
    { id: "bottom-left", x: x + insetX, y: y + height - insetY },
    { id: "bottom-right", x: x + width - insetX, y: y + height - insetY },
  ];
}

function dominantAggregateBox(detection) {
  if (!detection) {
    return null;
  }
  const dominant = detection[detection.dominantColor] || detection.blue || detection.purple || null;
  const box = dominant?.aggregateBox || null;
  if (!box || !Number.isFinite(Number(box.width)) || !Number.isFinite(Number(box.height))) {
    return null;
  }
  if (Number(box.width) <= 1 || Number(box.height) <= 1) {
    return null;
  }
  return box;
}

async function captureDetectedScreenshot(session, filePath, baselineBase64 = "", clip = null) {
  const activeClip = clip || await session.viewportClip();
  const base64 = await session.captureScreenshotToFile(filePath, activeClip);
  const detection = await session.evalFunction(DETECT_CHROME_FN, { screenshotBase64: base64, baselineBase64 });
  return { filePath, base64, detection, clip: activeClip };
}

async function captureFigmaBaseline(figma, node, nodeDir) {
  const filePath = path.join(nodeDir, "figma-baseline.png");
  await figma.bringToFront();
  await figma.navigate(figmaUrlForNode(node.id));
  await waitForFigma(figma);
  await delay(1700);
  const initialClip = await figma.figmaCanvasClip();
  const initialBase64 = await figma.captureScreenshotToFile(path.join(nodeDir, "figma-initial-node-focus.png"), initialClip);
  const initialDetection = await figma.evalFunction(DETECT_CHROME_FN, { screenshotBase64: initialBase64 });
  let focusFilePath = "";
  let focusDetection = null;
  let focusBase64 = "";
  let focusBox = dominantAggregateBox(initialDetection);
  if (!focusBox) {
    await pressShift2(figma, 900);
    focusFilePath = path.join(nodeDir, "figma-focus-shift2.png");
    focusBase64 = await figma.captureScreenshotToFile(focusFilePath, initialClip);
    focusDetection = await figma.evalFunction(DETECT_CHROME_FN, { screenshotBase64: focusBase64 });
    focusBox = dominantAggregateBox(focusDetection);
  }
  await figma.keyPress("Escape", "Escape", 0, "", 260);
  await figma.keyPress("Escape", "Escape", 0, "", 260);
  await figma.mouseMove(8, 8, 0);
  await delay(220);
  const clip = await figma.figmaCanvasClip();
  const base64 = await figma.captureScreenshotToFile(filePath, clip);
  return {
    filePath,
    base64,
    initialFilePath: path.join(nodeDir, "figma-initial-node-focus.png"),
    focusFilePath,
    initialDetection,
    focusDetection,
    focusBase64,
    hoverBox: focusBox,
    hoverBoxSource: focusBox
      ? (focusDetection ? "shift2-focus-detection" : "initial-node-focus-detection")
      : "viewport-fallback",
    viewportClip: clip,
  };
}

async function captureFigmaSelection(figma, node, nodeDir, baselineBase64) {
  const filePath = path.join(nodeDir, "figma-selection.png");
  await figma.bringToFront();
  await pressShift2(figma, 1100);
  const clip = await figma.figmaCanvasClip();
  return captureDetectedScreenshot(figma, filePath, baselineBase64, clip);
}

async function captureFigmaHoverProbes(figma, node, nodeDir, baseline) {
  const points = hoverProbePointsFromBox(baseline.hoverBox, baseline.viewportClip);
  const captures = [];
  await figma.keyPress("Escape", "Escape", 0, "", 250);
  for (const point of points) {
    const filePath = path.join(nodeDir, `figma-hover-${point.id}.png`);
    await figma.mouseMove(Math.round(point.x), Math.round(point.y), 0);
    await delay(520);
    const capture = await captureDetectedScreenshot(figma, filePath, baseline.base64, baseline.viewportClip);
    captures.push({
      probe: { id: point.id, x: round(point.x), y: round(point.y) },
      ...capture,
    });
  }
  return captures;
}

async function prepareClone(clone) {
  await clone.bringToFront();
  if (CLONE_URL) {
    await clone.navigate(CLONE_URL);
  } else {
    await clone.reload(true);
  }
  await waitForClone(clone);
  await delay(900);
}

async function captureCloneSelection(clone, node, nodeDir) {
  const baselinePath = path.join(nodeDir, "clone-baseline.png");
  await clone.evaluate(`window.__viewerDebug?.setSelectionChromeVisible?.(true) || null`);
  await clone.evaluate(`window.__viewerDebug?.setOverlayMode?.('frame') || null`);
  await clone.evaluate(`window.__viewerDebug?.fitNode?.(${JSON.stringify(node.id)}) || false`);
  await delay(800);
  const baselineMetadata = await clone.evaluate(`(() => ({
    state: window.__viewerDebug?.getStateSnapshot?.() || null,
    rect: window.__viewerDebug?.projectNodeClientRect?.(${JSON.stringify(node.id)}, false) || null
  }))()`);
  await clone.evaluate(`window.__viewerDebug?.setSelectionChromeVisible?.(false) || null; window.__viewerDebug?.clearSelection?.() || null`);
  await delay(360);
  const baselineClip = await clone.cloneStageClip();
  const baselineBase64 = await clone.captureScreenshotToFile(baselinePath, baselineClip);

  const filePath = path.join(nodeDir, "clone-selection.png");
  await clone.bringToFront();
  await clone.evaluate(`window.__viewerDebug?.setSelectionChromeVisible?.(true) || null`);
  await clone.evaluate(`window.__viewerDebug?.setOverlayMode?.('frame') || null`);
  await clone.evaluate(`window.__viewerDebug?.selectNode?.(${JSON.stringify(node.id)}) || false`);
  await clone.evaluate(`window.__viewerDebug?.fitNode?.(${JSON.stringify(node.id)}) || false`);
  await delay(800);
  const metadata = await clone.evaluate(`(() => ({
    state: window.__viewerDebug?.getStateSnapshot?.() || null,
    rect: window.__viewerDebug?.projectNodeClientRect?.(${JSON.stringify(node.id)}, false) || null,
    resize: window.__viewerDebug?.getSelectionResizeDebug?.() || null
  }))()`);
  const clip = await clone.cloneStageClip();
  const base64 = await clone.captureScreenshotToFile(filePath, clip);
  const detection = await clone.evalFunction(DETECT_CHROME_FN, { screenshotBase64: base64, baselineBase64 });
  return { filePath, detection, metadata, baselinePath, baselineBase64, baselineMetadata };
}

async function captureCloneHoverProbes(clone, node, nodeDir) {
  const captures = [];
  const baselinePath = path.join(nodeDir, "clone-hover-baseline.png");
  await clone.evaluate(`
    window.__viewerDebug?.setSelectionChromeVisible?.(false) || null;
    window.__viewerDebug?.clearSelection?.() || null;
    window.__viewerDebug?.setOverlayMode?.('frame') || null;
    window.__viewerDebug?.fitNode?.(${JSON.stringify(node.id)}) || false;
  `);
  await delay(700);
  const baselineMetadata = await clone.evaluate(`(() => ({
    state: window.__viewerDebug?.getStateSnapshot?.() || null,
    rect: window.__viewerDebug?.projectNodeClientRect?.(${JSON.stringify(node.id)}, false) || null
  }))()`);
  const baselineClip = await clone.cloneStageClip();
  const baselineBase64 = await clone.captureScreenshotToFile(baselinePath, baselineClip);
  const points = hoverProbePointsFromBox(baselineMetadata?.rect || null, baselineClip);
  await clone.evaluate(`window.__viewerDebug?.setSelectionChromeVisible?.(true) || null`);
  await delay(120);
  for (const point of points) {
    const filePath = path.join(nodeDir, `clone-hover-${point.id}.png`);
    await clone.mouseMove(Math.round(point.x), Math.round(point.y), 0);
    await delay(520);
    const metadata = await clone.evaluate(`(() => ({
      state: window.__viewerDebug?.getStateSnapshot?.() || null,
      rect: window.__viewerDebug?.projectNodeClientRect?.(${JSON.stringify(node.id)}, false) || null,
      hit: window.__viewerDebug?.hoverNodeAtClientPoint?.(${Math.round(point.x)}, ${Math.round(point.y)})?.id || null,
      hovered: window.__viewerDebug?.getStateSnapshot?.()?.hoveredId || null
    }))()`);
    const capture = await captureDetectedScreenshot(clone, filePath, baselineBase64, baselineClip);
    captures.push({
      probe: { id: point.id, x: round(point.x), y: round(point.y) },
      metadata,
      ...capture,
    });
  }
  return {
    baselinePath,
    baselineBase64,
    baselineMetadata,
    captures,
  };
}

function nodeSlug(node, index) {
  const safeName = String(node.name || node.id)
    .replace(/[^a-z0-9._-]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80) || "node";
  return `${String(index + 1).padStart(2, "0")}-${safeName}-${String(node.id).replace(/[:/]/g, "-")}`;
}

async function auditNode(figma, clone, node, index) {
  const nodeDir = path.join(OUT_DIR, nodeSlug(node, index));
  fs.mkdirSync(nodeDir, { recursive: true });
  log(`Auditing selection chrome: ${node.name || node.id} (${node.id}, ${node.type})`);

  const figmaBaseline = await captureFigmaBaseline(figma, node, nodeDir);
  const figmaHoverProbes = await captureFigmaHoverProbes(figma, node, nodeDir, figmaBaseline);
  const figmaSelection = await captureFigmaSelection(figma, node, nodeDir, figmaBaseline.base64);
  const cloneSelection = await captureCloneSelection(clone, node, nodeDir);
  const cloneHoverCapture = await captureCloneHoverProbes(clone, node, nodeDir);
  const cloneHoverProbes = cloneHoverCapture.captures;
  const figmaHover = mergeCompactDetections(figmaHoverProbes);
  const cloneHover = mergeCompactDetections(cloneHoverProbes);

  const result = {
    node: {
      id: node.id,
      name: node.name || "",
      type: node.type || "",
      parentId: node.parentId || null,
      x: round(Number(node.x) || 0),
      y: round(Number(node.y) || 0),
      width: round(Number(node.width) || 0),
      height: round(Number(node.height) || 0),
    },
    selection: {
      figma: compactDetection(figmaSelection.detection),
      clone: detectionWithLocalResizeMetadata(cloneSelection.detection, cloneSelection.metadata),
      gap: gapForLocalState(figmaSelection.detection, cloneSelection.detection, cloneSelection.metadata),
      files: {
        figmaBaseline: path.relative(ROOT, figmaBaseline.filePath),
        figma: path.relative(ROOT, figmaSelection.filePath),
        cloneBaseline: path.relative(ROOT, cloneSelection.baselinePath),
        clone: path.relative(ROOT, cloneSelection.filePath),
      },
      cloneMetadata: cloneSelection.metadata,
      cloneBaselineMetadata: cloneSelection.baselineMetadata,
    },
    hover: {
      captureOrder: "before-selection",
      figmaHoverBoxSource: figmaBaseline.hoverBoxSource,
      figma: figmaHover,
      clone: cloneHover,
      gap: hoverGapForState(figmaHoverProbes, cloneHoverProbes, figmaBaseline),
      files: {
        figmaBaseline: path.relative(ROOT, figmaBaseline.filePath),
        figma: figmaHoverProbes.map((entry) => path.relative(ROOT, entry.filePath)),
        cloneBaseline: path.relative(ROOT, cloneHoverCapture.baselinePath || cloneSelection.baselinePath),
        clone: cloneHoverProbes.map((entry) => path.relative(ROOT, entry.filePath)),
      },
      probes: {
        figma: figmaHoverProbes.map((entry) => ({
          probe: entry.probe,
          detection: compactDetection(entry.detection),
          file: path.relative(ROOT, entry.filePath),
        })),
        clone: cloneHoverProbes.map((entry) => ({
          probe: entry.probe,
          detection: compactDetection(entry.detection),
          metadata: entry.metadata || null,
          file: path.relative(ROOT, entry.filePath),
        })),
      },
      cloneMetadata: cloneHoverProbes[0]?.metadata || null,
      cloneBaselineMetadata: cloneHoverCapture.baselineMetadata || null,
    },
    rawDetection: {
      figmaInitialFocus: figmaBaseline.initialDetection,
      figmaShift2Focus: figmaBaseline.focusDetection,
      figmaSelection: figmaSelection.detection,
      figmaHoverProbes: figmaHoverProbes.map((entry) => ({
        probe: entry.probe,
        detection: entry.detection,
      })),
      cloneSelection: cloneSelection.detection,
      cloneHoverProbes: cloneHoverProbes.map((entry) => ({
        probe: entry.probe,
        detection: entry.detection,
      })),
    },
  };
  fs.writeFileSync(path.join(nodeDir, "result.json"), JSON.stringify(result, null, 2));
  return result;
}

function writeReport(results) {
  const jsonPath = path.join(OUT_DIR, "selection-chrome-audit.json");
  fs.writeFileSync(jsonPath, JSON.stringify({
    generatedAt: new Date().toISOString(),
    figmaUrl: FIGMA_FILE_URL,
    cloneUrlPart: CLONE_URL_PART,
    pageName: PAGE_NAME,
    results,
  }, null, 2));

  const lines = [];
  lines.push("# Selection / Hover Chrome Audit");
  lines.push("");
  lines.push(`- Figma URL: ${FIGMA_FILE_URL}`);
  lines.push(`- Local URL part: ${CLONE_URL_PART}`);
  lines.push(`- Page: ${PAGE_NAME}`);
  lines.push("");
  lines.push("## Summary");
  lines.push("");
  lines.push("| Node | Type | Selection gap | Figma selection | Local selection | Hover gap | Figma hover | Local hover |");
  lines.push("| --- | --- | --- | --- | --- | --- | --- | --- |");
  for (const result of results) {
    lines.push([
      `\`${result.node.id}\` ${result.node.name}`,
      result.node.type,
      result.selection.gap,
      (result.selection.figma?.model || []).join("+") || "none",
      (result.selection.clone?.model || []).join("+") || "none",
      result.hover.gap,
      (result.hover.figma?.model || []).join("+") || "none",
      (result.hover.clone?.model || []).join("+") || "none",
    ].map((value) => String(value).replace(/\|/g, "\\|")).join(" | ").replace(/^/, "| ").replace(/$/, " |"));
  }
  lines.push("");
  lines.push("## Evidence");
  lines.push("");
  for (const result of results) {
    lines.push(`### ${result.node.name || result.node.id} (\`${result.node.id}\`)`);
    lines.push("");
    lines.push(`- Type: \`${result.node.type}\``);
    lines.push(`- Selection gap: \`${result.selection.gap}\``);
    lines.push(`- Hover gap: \`${result.hover.gap}\` (${result.hover.captureOrder})`);
    lines.push(`- Figma hover box source: \`${result.hover.figmaHoverBoxSource || "unknown"}\``);
    lines.push(`- Figma selection: \`${result.selection.files.figma}\``);
    lines.push(`- Local selection: \`${result.selection.files.clone}\``);
    lines.push(`- Figma hover probes: ${(result.hover.files.figma || []).map((file) => `\`${file}\``).join(', ')}`);
    lines.push(`- Local hover probes: ${(result.hover.files.clone || []).map((file) => `\`${file}\``).join(', ')}`);
    lines.push(`- Local resize handles: \`${JSON.stringify(result.selection.cloneMetadata?.resize?.handles || null)}\``);
    lines.push("");
  }
  lines.push("## Selection Model Notes");
  lines.push("");
  lines.push("- `outline` means blue/purple selection or hover pixels were detected around a node.");
  lines.push("- `resize-handles` means multiple small filled blue/purple handle components were detected.");
  lines.push("- `label-badge` means a compact blue/purple label-like component was detected.");
  lines.push("- `dashed-or-segmented-outline` means many thin disconnected chrome segments were detected.");
  lines.push("- `unstable-reference-hover` means the Figma reference was already focused/selected or did not produce clean hover pixels, so the hover result is diagnostic only, not a local product gap.");
  lines.push("- Handle counts are preserved in JSON as diagnostic metadata, but are not treated as pass/fail because anti-aliasing and disconnected text/icon pixels can over-split Figma screenshots.");
  lines.push("- Treat this as a discovery audit: screenshots and raw component boxes are saved per node for implementation follow-up.");
  const mdPath = path.join(OUT_DIR, "selection-chrome-audit.md");
  fs.writeFileSync(mdPath, `${lines.join("\n")}\n`);
  return { jsonPath, mdPath };
}

async function main() {
  const { nodes, byId } = readSummary();
  const auditNodes = chooseAuditNodes(nodes, byId);
  if (!auditNodes.length) {
    throw new Error("No audit nodes found. Set SELECTION_AUDIT_NODE_IDS or check page filters.");
  }

  log(`Attaching to Chrome on port ${PORT}`);
  const figmaTarget = await findReadyPageTarget(FIGMA_URL_PART, "figmaCanvasReady");
  const cloneTarget = await findReadyPageTarget(CLONE_URL_PART, "viewerReady");
  const figma = await CdpSession.open(figmaTarget.webSocketDebuggerUrl);
  const clone = await CdpSession.open(cloneTarget.webSocketDebuggerUrl);

  try {
    await prepareClone(clone);
    const results = [];
    for (let index = 0; index < auditNodes.length; index += 1) {
      const result = await auditNode(figma, clone, auditNodes[index], index);
      results.push(result);
    }
    const report = writeReport(results);
    log(`Wrote ${path.relative(ROOT, report.mdPath)}`);
    log(`Wrote ${path.relative(ROOT, report.jsonPath)}`);
  } finally {
    await figma.close();
    await clone.close();
  }
}

main().catch((error) => {
  console.error(error.stack || error.message || String(error));
  process.exit(1);
});
