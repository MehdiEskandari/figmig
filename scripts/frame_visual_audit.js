#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");
const { setTimeout: delay } = require("timers/promises");

const ROOT = process.cwd();
const HOST = "127.0.0.1";
const PORT = Number(process.env.ATTACH_PORT || 9333);
const CONFIG_PATH = path.join(ROOT, "trash", "frame_visual_audit.config.json");
const TILE_COLS = 4;
const TILE_ROWS = 3;
const MISMATCH_THRESHOLDS = Object.freeze({
  avgDiff: Number(process.env.FRAME_AUDIT_AVG_DIFF || 0.03),
  changedRatio: Number(process.env.FRAME_AUDIT_CHANGED_RATIO || 0.09),
  maxDiff: Number(process.env.FRAME_AUDIT_MAX_DIFF || 0.35),
});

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
const FIGMA_FILE_URL = process.env.FRAME_AUDIT_FIGMA_URL
  || CONFIG.figmaFileUrl
  || "";
const FIGMA_URL_PART = process.env.FRAME_AUDIT_FIGMA_URL_PART
  || CONFIG.figmaUrlPart
  || FIGMA_FILE_URL.split("?")[0];
if (!FIGMA_URL_PART) throw new Error("Provide your reference URL or matching tab URL fragment.");
const CLONE_URL_PART = process.env.FRAME_AUDIT_CLONE_URL_PART
  || CONFIG.cloneUrlPart
  || "127.0.0.1:8123/design/?manifest=/jobs/40dea502d095/manifest.json";
const CLONE_FULL_URL = process.env.FRAME_AUDIT_CLONE_URL
  || CONFIG.cloneUrl
  || "";
const SUMMARY_PATH = resolvePath(
  process.env.FRAME_AUDIT_SUMMARY_PATH || CONFIG.summaryPath,
  path.join(ROOT, "apps", "converter_app", "jobs", "40dea502d095", "summary.json"),
);
const OUT_DIR = resolvePath(
  process.env.FRAME_AUDIT_OUT_DIR || CONFIG.outDir,
  path.join(ROOT, "trash", "frame-visual-audit"),
);
const DEFAULT_PAGE_NAME = process.env.FRAME_AUDIT_PAGE_NAME
  || CONFIG.pageName
  || "Page 1";
const PAGE_ID_FILTER = String(process.env.FRAME_AUDIT_PAGE_ID || CONFIG.pageId || "").trim();
const MAX_FRAMES = Number(
  process.env.FRAME_AUDIT_MAX_FRAMES
  || CONFIG.maxFrames
  || 6,
);
const FRAME_ID_FILTER_VALUES = typeof process.env.FRAME_AUDIT_FRAME_IDS === "string"
  ? String(process.env.FRAME_AUDIT_FRAME_IDS || "").split(",").map((value) => value.trim()).filter(Boolean)
  : (Array.isArray(CONFIG.frameIds) ? CONFIG.frameIds.map((value) => String(value || "").trim()).filter(Boolean) : []);
const FRAME_ID_FILTER = new Set(FRAME_ID_FILTER_VALUES);

fs.mkdirSync(OUT_DIR, { recursive: true });

function log(message) {
  const stamp = new Date().toISOString().slice(11, 19);
  console.log(`[${stamp}] ${message}`);
}

function sanitizeSegment(value) {
  return String(value || "")
    .trim()
    .replace(/[^a-z0-9._-]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120) || "item";
}

function frameSlug(frame, index) {
  return `${String(index + 1).padStart(2, "0")}-${sanitizeSegment(frame.name)}-${frame.id.replace(/[:/]/g, "-")}`;
}

function roundMetric(value, precision = 3) {
  if (!Number.isFinite(value)) {
    return 0;
  }
  const scale = 10 ** precision;
  return Math.round(value * scale) / scale;
}

function clipRect(x, y, width, height) {
  return {
    x: roundMetric(Math.max(0, x)),
    y: roundMetric(Math.max(0, y)),
    width: roundMetric(Math.max(1, width)),
    height: roundMetric(Math.max(1, height)),
    scale: 1,
  };
}

function insetBox(box, inset) {
  const nextX = box.x + inset;
  const nextY = box.y + inset;
  const nextWidth = Math.max(1, box.width - inset * 2);
  const nextHeight = Math.max(1, box.height - inset * 2);
  return {
    x: roundMetric(nextX),
    y: roundMetric(nextY),
    width: roundMetric(nextWidth),
    height: roundMetric(nextHeight),
  };
}

function contentBoxForFrameAspect(frame, detectedBox) {
  const frameWidth = Math.max(Number(frame?.width) || 0, 1);
  const frameHeight = Math.max(Number(frame?.height) || 0, 1);
  const detectedWidth = Math.max(Number(detectedBox?.width) || 0, 1);
  const detectedHeight = Math.max(Number(detectedBox?.height) || 0, 1);
  const frameAspect = frameWidth / frameHeight;
  const detectedAspect = detectedWidth / detectedHeight;
  let width = detectedWidth;
  let height = detectedHeight;
  if (detectedAspect > frameAspect) {
    width = detectedHeight * frameAspect;
  } else {
    height = detectedWidth / frameAspect;
  }
  return {
    x: roundMetric(detectedBox.x + (detectedWidth - width) * 0.5),
    y: roundMetric(detectedBox.y + (detectedHeight - height) * 0.5),
    width: roundMetric(width),
    height: roundMetric(height),
  };
}

function tileRectsForBox(box, cols = TILE_COLS, rows = TILE_ROWS) {
  const rects = [];
  for (let row = 0; row < rows; row += 1) {
    const top = box.y + (box.height * row) / rows;
    const bottom = box.y + (box.height * (row + 1)) / rows;
    for (let col = 0; col < cols; col += 1) {
      const left = box.x + (box.width * col) / cols;
      const right = box.x + (box.width * (col + 1)) / cols;
      rects.push({
        row,
        col,
        index: row * cols + col,
        clip: clipRect(left, top, right - left, bottom - top),
      });
    }
  }
  return rects;
}

function listFramesFromSummary(pageName = DEFAULT_PAGE_NAME) {
  const summary = JSON.parse(fs.readFileSync(SUMMARY_PATH, "utf8"));
  const nodes = Array.isArray(summary.nodes) ? summary.nodes : [];
  const byId = new Map(nodes.filter((node) => node && node.id).map((node) => [node.id, node]));
  const frames = nodes
    .filter((node) => node && node.type === "FRAME")
    .filter((node) => {
      const parent = byId.get(node.parentId);
      return parent?.type === "CANVAS"
        && (PAGE_ID_FILTER ? parent?.id === PAGE_ID_FILTER : parent?.name === pageName)
        && node.visible !== false
        && (!FRAME_ID_FILTER.size || FRAME_ID_FILTER.has(node.id));
    })
    .map((node) => ({
      id: node.id,
      name: node.name || node.id,
      pageId: node.pageId,
      x: Number(node.x) || 0,
      y: Number(node.y) || 0,
      width: Number(node.width) || 0,
      height: Number(node.height) || 0,
    }))
    .sort((a, b) => (a.y - b.y) || (a.x - b.x));
  return frames.slice(0, MAX_FRAMES);
}

async function waitFor(callback, message, timeoutMs = 30000, pollMs = 150) {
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
  let nextId = 0;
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
      id: ++nextId,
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
    await session.send("Page.enable");
    await session.send("Runtime.enable");
    await session.send("DOM.enable");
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
    await Promise.race([
      new Promise((resolve) => this.ws.addEventListener("close", resolve, { once: true })),
      delay(1000),
    ]);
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
    if (payload.exceptionDetails) {
      throw new Error(payload.exceptionDetails.text || "Runtime evaluation failed.");
    }
    return payload.result ? payload.result.value : undefined;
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
    await this.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none", buttons });
  }

  async mouseDown(x, y, buttons = 1) {
    await this.send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      x,
      y,
      button: "left",
      buttons,
      clickCount: 1,
    });
  }

  async mouseUp(x, y) {
    await this.send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      x,
      y,
      button: "left",
      buttons: 0,
      clickCount: 1,
    });
  }

  async click(x, y, settleMs = 320) {
    await this.mouseMove(x, y, 0);
    await delay(120);
    await this.mouseDown(x, y, 1);
    await delay(70);
    await this.mouseUp(x, y);
    await delay(settleMs);
  }

  async keyDown({ key, code, text = "", modifiers = 0, windowsVirtualKeyCode = 0 }) {
    await this.send("Input.dispatchKeyEvent", {
      type: text ? "keyDown" : "rawKeyDown",
      key,
      code,
      text,
      unmodifiedText: text,
      modifiers,
      windowsVirtualKeyCode,
      nativeVirtualKeyCode: windowsVirtualKeyCode,
    });
  }

  async keyUp({ key, code, modifiers = 0, windowsVirtualKeyCode = 0 }) {
    await this.send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key,
      code,
      modifiers,
      windowsVirtualKeyCode,
      nativeVirtualKeyCode: windowsVirtualKeyCode,
    });
  }

  async keyPress({ key, code, text = "", modifiers = 0, windowsVirtualKeyCode = 0 }, settleMs = 120) {
    await this.keyDown({ key, code, text, modifiers, windowsVirtualKeyCode });
    await delay(50);
    await this.keyUp({ key, code, modifiers, windowsVirtualKeyCode });
    await delay(settleMs);
  }
}

async function findPageTarget(urlPart) {
  const targets = await fetchTargetInfos();
  const pageTargets = targets.filter((item) => item.type === "page" && String(item.url || "").includes(urlPart));
  let pageTarget = null;
  for (const candidate of pageTargets) {
    const probe = await pageTargetProbe(candidate);
    if (
      probe?.viewerReady ||
      probe?.figmaCanvasReady ||
      String(probe?.title || "").includes("Figma Viewer App")
    ) {
      pageTarget = candidate;
      break;
    }
  }
  pageTarget ||= pageTargets[pageTargets.length - 1];
  if (!pageTarget?.webSocketDebuggerUrl) {
    if (pageTarget?.targetId) {
      const version = await fetchJson(`http://${HOST}:${PORT}/json/version`);
      return {
        ...pageTarget,
        webSocketDebuggerUrl: `ws://127.0.0.1:${PORT}/devtools/page/${pageTarget.targetId}`,
        browserWebSocketDebuggerUrl: version?.webSocketDebuggerUrl || "",
      };
    }
    throw new Error(`No page target found for ${urlPart}`);
  }
  return pageTarget;
}

async function pageTargetProbe(target) {
  const wsUrl = target?.webSocketDebuggerUrl || (target?.targetId ? `ws://127.0.0.1:${PORT}/devtools/page/${target.targetId}` : "");
  if (!wsUrl) {
    return null;
  }
  const session = await CdpSession.open(wsUrl);
  try {
    return await session.evaluate(`(() => {
      const canvases = Array.from(document.querySelectorAll("canvas"));
      const hasVisibleCanvas = canvases.some((canvas) => {
        const rect = canvas.getBoundingClientRect();
        const style = getComputedStyle(canvas);
        return rect.width > 100 && rect.height > 100 && style.display !== "none" && style.visibility !== "hidden";
      });
      const center = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2);
      const loadingCenter = /progress_bar|loading|spinner/i.test(String(center?.className || "") + " " + String(center?.parentElement?.className || ""));
      return {
        href: location.href,
        title: document.title,
        viewerReady: !!document.getElementById("viewport") && !!document.getElementById("scene-stage") && !!window.__viewerDebug?.fitNode,
        figmaCanvasReady: hasVisibleCanvas && !loadingCenter,
      };
    })()`);
  } catch {
    return null;
  } finally {
    await session.close();
  }
}

function writeBase64Png(filePath, base64) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, Buffer.from(base64, "base64"));
}

async function resetBrowserZoom(session) {
  await session.keyDown({
    key: "Meta",
    code: "MetaLeft",
    modifiers: 4,
    windowsVirtualKeyCode: 91,
  });
  await session.keyDown({
    key: "0",
    code: "Digit0",
    text: "0",
    modifiers: 4,
    windowsVirtualKeyCode: 48,
  });
  await delay(50);
  await session.keyUp({
    key: "0",
    code: "Digit0",
    modifiers: 4,
    windowsVirtualKeyCode: 48,
  });
  await session.keyUp({
    key: "Meta",
    code: "MetaLeft",
    windowsVirtualKeyCode: 91,
  });
  await delay(450);
}

async function pressEscape(session, settleMs = 250) {
  await session.keyPress({
    key: "Escape",
    code: "Escape",
    windowsVirtualKeyCode: 27,
  }, settleMs);
}

async function pressShift2(session, settleMs = 850) {
  await session.keyDown({
    key: "Shift",
    code: "ShiftLeft",
    modifiers: 8,
    windowsVirtualKeyCode: 16,
  });
  await session.keyDown({
    key: "@",
    code: "Digit2",
    text: "@",
    modifiers: 8,
    windowsVirtualKeyCode: 50,
  });
  await delay(60);
  await session.keyUp({
    key: "@",
    code: "Digit2",
    modifiers: 8,
    windowsVirtualKeyCode: 50,
  });
  await session.keyUp({
    key: "Shift",
    code: "ShiftLeft",
    windowsVirtualKeyCode: 16,
  });
  await delay(settleMs);
}

async function focusBody(session, x = 360, y = 180, settleMs = 220) {
  await session.click(x, y, settleMs);
}

async function setCloneSelectionChromeVisible(session, visible) {
  await session.evaluate(`window.__viewerDebug?.setSelectionChromeVisible?.(${visible ? "true" : "false"}) || null`);
  await delay(180);
}

async function clickVisibleTextInRegion(session, text, options = {}) {
  const {
    leftMaxRatio = 1,
    topMin = 0,
    topMaxRatio = 1,
    settleMs = 450,
    errorMessage = `Could not find visible text: ${text}`,
  } = options;
  const point = await waitFor(async () => {
    try {
      return await session.evaluate(`(() => {
        const target = ${JSON.stringify(text)};
        const leftMax = window.innerWidth * ${JSON.stringify(leftMaxRatio)};
        const topMin = ${JSON.stringify(topMin)};
        const topMax = window.innerHeight * ${JSON.stringify(topMaxRatio)};
        const nodes = Array.from(document.querySelectorAll('button, [role="button"], [role="treeitem"], [role="row"], div, span'));
        const candidates = nodes
          .map((el) => {
            const rect = el.getBoundingClientRect();
            const label = (el.getAttribute('aria-label') || '').trim().replace(/\\s+/g, ' ');
            const textContent = (el.innerText || el.textContent || '').trim().replace(/\\s+/g, ' ');
            return { el, rect, label, textContent };
          })
          .filter(({ rect, label, textContent }) => {
            if (!rect.width || !rect.height) return false;
            if (rect.left > leftMax || rect.top < topMin || rect.top > topMax) return false;
            return label === target || textContent === target;
          })
          .map(({ rect, label, textContent }) => ({
            x: Math.round(rect.left + (rect.width / 2)),
            y: Math.round(rect.top + (rect.height / 2)),
            width: rect.width,
            height: rect.height,
            left: rect.left,
            top: rect.top,
            score: (
              (rect.left < leftMax * 0.8 ? 1000 : 0) +
              (rect.height >= 16 && rect.height <= 36 ? 500 : 0) +
              (rect.width >= 60 && rect.width <= 420 ? 250 : 0) -
              (label === target && textContent !== target ? 25 : 0)
            ),
          }))
          .sort((a, b) => b.score - a.score || a.top - b.top || a.left - b.left);
        return candidates[0] || null;
      })()`);
    } catch {
      return null;
    }
  }, errorMessage, 12000, 200);
  await session.click(point.x, point.y, settleMs);
  return point;
}

async function waitForFigma(session) {
  await waitFor(async () => {
    try {
      return await session.evaluate(
        `document.querySelectorAll("canvas").length > 0 || !!document.querySelector('[role="toolbar"], [aria-label*="Toolbar"], [data-testid*="toolbar"]')`,
      );
    } catch {
      return false;
    }
  }, "Figma canvas did not appear.", 45000, 500);
}

async function waitForClone(session) {
  await waitFor(async () => {
    try {
      return await session.evaluate(
        `!!document.getElementById("viewport") && !!document.getElementById("scene-stage") && !!window.__viewerDebug?.fitNode`,
      );
    } catch {
      return false;
    }
  }, "Clone app viewport did not load.", 30000, 250);
}

async function prepareClone(session) {
  await session.bringToFront();
  if (CLONE_FULL_URL) {
    const currentUrl = await session.evaluate(`location.href`);
    if (currentUrl !== CLONE_FULL_URL) {
      await session.navigate(CLONE_FULL_URL);
    } else {
      await session.reload(true);
    }
  } else {
    await session.reload(true);
  }
  await waitForClone(session);
  await delay(700);
  await resetBrowserZoom(session);
  await focusBody(session, 480, 240);
}

async function chooseFigmaPage(session, pageName) {
  await clickVisibleTextInRegion(session, pageName, {
    leftMaxRatio: 0.35,
    topMin: 40,
    topMaxRatio: 0.5,
    settleMs: 750,
    errorMessage: `Could not find the visible Figma page button for ${pageName}.`,
  });
}

async function chooseFigmaLayer(session, layerName) {
  return clickVisibleTextInRegion(session, layerName, {
    leftMaxRatio: 0.35,
    topMin: 70,
    topMaxRatio: 0.95,
    settleMs: 650,
    errorMessage: `Could not find the visible Figma layer row for ${layerName}.`,
  });
}

async function prepareFigma(session) {
  await session.bringToFront();
  await waitForFigma(session);
  await delay(500);
  await resetBrowserZoom(session);
  await focusBody(session, 520, 200, 300);
  await pressEscape(session);
  await pressEscape(session);
  if (String(process.env.FRAME_AUDIT_FIGMA_DIRECT || "") !== "1") {
    await chooseFigmaPage(session, DEFAULT_PAGE_NAME);
  }
}

async function projectCloneFrame(session, frameId, captureSelected = true) {
  const node = await waitFor(async () => {
    try {
      return await session.evaluate(`window.__viewerDebug?.getNodeSummary?.(${JSON.stringify(frameId)}) || null`);
    } catch {
      return null;
    }
  }, `Clone node summary did not settle for ${frameId}.`, 8000, 180);
  const projected = await waitFor(async () => {
    try {
      return await session.evaluate(
        `window.__viewerDebug?.projectNodeClientRect?.(${JSON.stringify(frameId)}, false) || null`,
      );
    } catch {
      return null;
    }
  }, `Clone projected bounds did not settle for ${frameId}.`, 8000, 180);
  const viewportClip = await session.viewportClip();
  const selectedBase64 = captureSelected ? await session.captureScreenshotBase64(viewportClip) : null;
  const projectedClip = clipRect(projected.x, projected.y, projected.width, projected.height);
  return {
    node,
    selectedBase64,
    detected: { clip: projectedClip },
    clip: projectedClip,
    viewportClip,
  };
}

async function fitCloneFrame(session, frameId) {
  await session.evaluate(`window.__viewerDebug?.setOverlayMode?.('frame') || null`);
  await session.evaluate(`window.__viewerDebug?.selectNode?.(${JSON.stringify(frameId)}) || false`);
  const fitted = await session.evaluate(`(() => {
    window.__viewerDebug?.setOverlayMode?.('frame', { fit: true });
    return true;
  })()`);
  if (!fitted) {
    throw new Error(`Clone frame-fit failed for ${frameId}`);
  }
  await delay(700);
  return projectCloneFrame(session, frameId, true);
}

async function clearCloneSelectionForCapture(session, frameId) {
  await setCloneSelectionChromeVisible(session, false);
  await session.evaluate(`window.__viewerDebug?.clearSelection?.() || null`);
  await delay(250);
  return projectCloneFrame(session, frameId, false);
}

async function matchCloneFrameScaleToTarget(session, frameId, targetClip) {
  const result = await session.evaluate(
    `window.__viewerDebug?.matchNodeClientSize?.(${JSON.stringify(frameId)}, ${roundMetric(targetClip.width, 6)}, ${roundMetric(targetClip.height, 6)}, { maxAttempts: 4, tolerance: 1 }) || null`,
  );
  if (!result?.after) {
    throw new Error(`Clone scale match failed for ${frameId}`);
  }
  await delay(250);
  const updated = await projectCloneFrame(session, frameId, true);
  updated.scaleMatch = result;
  return updated;
}

function figmaUrlForFrame(frameId) {
  const url = new URL(FIGMA_FILE_URL);
  url.searchParams.set("node-id", String(frameId || "").replace(/:/g, "-"));
  return url.toString();
}

async function focusFigmaFrame(session, frameId) {
  const frame = listFramesFromSummary(DEFAULT_PAGE_NAME).find((entry) => entry.id === frameId);
  if (!frame) {
    throw new Error(`Could not resolve frame metadata for ${frameId}`);
  }
  const duplicateNameCount = listFramesFromSummary(DEFAULT_PAGE_NAME)
    .filter((entry) => entry.name === frame.name)
    .length;
  const shouldNavigateDirectly = duplicateNameCount > 1
    || String(process.env.FRAME_AUDIT_FIGMA_DIRECT || "") === "1"
    || FRAME_ID_FILTER.size > 0;
  await session.bringToFront();
  await focusBody(session, 240, 140, 220);
  if (shouldNavigateDirectly) {
    await session.navigate(figmaUrlForFrame(frameId));
    await waitForFigma(session, 30000);
    await delay(1800);
    await focusBody(session, 520, 200, 300);
    await pressEscape(session, 180);
    await pressShift2(session, 1400);
    await pressShift2(session, 900);
    await delay(700);
    return;
  }
  try {
    await chooseFigmaPage(session, DEFAULT_PAGE_NAME);
    await chooseFigmaLayer(session, frame.name);
    await pressShift2(session, 1200);
    await delay(700);
  } catch (error) {
    log(`Figma layer lookup failed for ${frame.name}; falling back to direct node navigation.`);
    await session.navigate(figmaUrlForFrame(frameId));
    await waitForFigma(session, 30000);
    await delay(1800);
    await focusBody(session, 520, 200, 300);
    await pressEscape(session, 180);
    await pressShift2(session, 1400);
    await pressShift2(session, 900);
    await delay(700);
  }
}

const BROWSER_IMAGE_HELPERS = String.raw`
async function decodePngDimensions(base64) {
  const bytes = Uint8Array.from(atob(base64), (ch) => ch.charCodeAt(0));
  const blob = new Blob([bytes], { type: "image/png" });
  const bitmap = await createImageBitmap(blob);
  return { width: bitmap.width, height: bitmap.height };
}

async function decodeImageData(base64, targetWidth = 0, targetHeight = 0) {
  const bytes = Uint8Array.from(atob(base64), (ch) => ch.charCodeAt(0));
  const blob = new Blob([bytes], { type: "image/png" });
  const bitmap = await createImageBitmap(blob);
  const width = targetWidth || bitmap.width;
  const height = targetHeight || bitmap.height;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(bitmap, 0, 0, width, height);
  return {
    width,
    height,
    imageData: ctx.getImageData(0, 0, width, height).data,
  };
}
`;

const DETECT_FIGMA_BBOX_FN = `
async ({ screenshotBase64, expectedAspect = 0, minArea = 0 }) => {
  ${BROWSER_IMAGE_HELPERS}
  const decoded = await decodeImageData(screenshotBase64);
  const data = decoded.imageData;
  const width = decoded.width;
  const height = decoded.height;
  const mask = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let matchCount = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = (y * width + x) * 4;
      const r = data[index];
      const g = data[index + 1];
      const b = data[index + 2];
      const a = data[index + 3];
      const isSelectionBlue =
        a > 180 &&
        b > 165 &&
        g > 100 &&
        r < 120 &&
        (b - g) > 18 &&
        (b - r) > 45;
      const isSelectionPurple =
        a > 160 &&
        r > 95 &&
        r < 205 &&
        g > 25 &&
        g < 155 &&
        b > 150 &&
        (b - r) > 25 &&
        (r - g) > 15;
      if (isSelectionBlue || isSelectionPurple) {
        mask[y * width + x] = 1;
        matchCount += 1;
      }
    }
  }
  if (!matchCount) {
    return { ok: false, reason: "no-blue-pixels", width, height };
  }
  const visited = new Uint8Array(width * height);
  const components = [];
  for (let start = 0; start < mask.length; start += 1) {
    if (!mask[start] || visited[start]) {
      continue;
    }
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
      const neighbors = [
        current - 1,
        current + 1,
        current - width,
        current + width,
      ];
      if (x === 0) neighbors[0] = -1;
      if (x === width - 1) neighbors[1] = -1;
      if (y === 0) neighbors[2] = -1;
      if (y === height - 1) neighbors[3] = -1;
      for (const next of neighbors) {
        if (next < 0 || next >= mask.length || !mask[next] || visited[next]) {
          continue;
        }
        visited[next] = 1;
        queue[tail++] = next;
      }
    }
    const boxWidth = maxX - minX + 1;
    const boxHeight = maxY - minY + 1;
    const boxArea = boxWidth * boxHeight;
    const fillRatio = pixelCount / Math.max(1, boxArea);
    const centerX = minX + boxWidth / 2;
    const centerY = minY + boxHeight / 2;
    const dx = Math.abs(centerX - (width / 2)) / Math.max(1, width / 2);
    const dy = Math.abs(centerY - (height / 2)) / Math.max(1, height / 2);
    const centerPenalty = Math.min(1.5, dx + dy);
    const detectedAspect = boxWidth / Math.max(boxHeight, 1);
    const aspectPenalty = expectedAspect > 0
      ? Math.min(1.5, Math.abs(Math.log(Math.max(detectedAspect, 0.001) / expectedAspect)))
      : 0;
    const largeEnough = boxArea >= Math.max(1, minArea);
    const outlineBias = fillRatio < 0.25 ? 1 : 0.35;
    const aspectBias = expectedAspect > 0 ? Math.max(0.15, 1.35 - aspectPenalty) : 1;
    const score = (largeEnough ? 1 : 0.2) * boxArea * outlineBias * aspectBias * (1.6 - centerPenalty);
    components.push({
      x: minX,
      y: minY,
      width: boxWidth,
      height: boxHeight,
      pixelCount,
      fillRatio,
      detectedAspect,
      aspectPenalty,
      score,
    });
  }
  components.sort((a, b) => b.score - a.score);
  const best = components[0] || null;
  if (!best) {
    return { ok: false, reason: "no-components", width, height, matchCount };
  }
  return {
    ok: true,
    width,
    height,
    matchCount,
    componentCount: components.length,
    bbox: best,
    topComponents: components.slice(0, 5),
  };
}
`;

const COMPARE_TILES_FN = `
async ({ figmaBase64, cloneBase64, width, height }) => {
  ${BROWSER_IMAGE_HELPERS}
  const figma = await decodeImageData(figmaBase64, width, height);
  const clone = await decodeImageData(cloneBase64, width, height);
  const totalPixels = width * height;
  const diffCanvas = document.createElement("canvas");
  diffCanvas.width = width;
  diffCanvas.height = height;
  const diffCtx = diffCanvas.getContext("2d");
  const diffImage = diffCtx.createImageData(width, height);
  let channelDiffTotal = 0;
  let changedPixels = 0;
  let maxDiff = 0;
  for (let i = 0; i < figma.imageData.length; i += 4) {
    const dr = Math.abs(figma.imageData[i] - clone.imageData[i]);
    const dg = Math.abs(figma.imageData[i + 1] - clone.imageData[i + 1]);
    const db = Math.abs(figma.imageData[i + 2] - clone.imageData[i + 2]);
    const da = Math.abs(figma.imageData[i + 3] - clone.imageData[i + 3]);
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
    width,
    height,
    avgDiff: channelDiffTotal / Math.max(1, totalPixels * 4 * 255),
    changedRatio: changedPixels / Math.max(1, totalPixels),
    maxDiff: maxDiff / (4 * 255),
    diffBase64: diffCanvas.toDataURL("image/png").replace(/^data:image\\/png;base64,/, ""),
  };
}
`;

function figmaNodeIdValue(frameId) {
  return String(frameId || "").replace(/:/g, "-");
}

function aspectErrorRatio(detectedBox, frame) {
  if (!detectedBox || !frame?.width || !frame?.height) {
    return Number.POSITIVE_INFINITY;
  }
  const expectedAspect = Math.max(Number(frame.width) || 0.001, 0.001) / Math.max(Number(frame.height) || 0.001, 0.001);
  const detectedAspect = Math.max(Number(detectedBox.width) || 0.001, 0.001) / Math.max(Number(detectedBox.height) || 0.001, 0.001);
  return Math.abs(Math.log(detectedAspect / expectedAspect));
}

async function detectFigmaFrameBox(session, screenshotBase64, frame = null, viewportClip = null) {
  const expectedAspect = frame?.width && frame?.height
    ? Math.max(Number(frame.width) || 0.001, 0.001) / Math.max(Number(frame.height) || 0.001, 0.001)
    : 0;
  const minArea = frame
    ? Math.max(250, Math.min(((Number(frame.width) || 0) * (Number(frame.height) || 0)) * 0.02, 120000))
    : 0;
  const result = await session.evalFunction(DETECT_FIGMA_BBOX_FN, {
    screenshotBase64,
    expectedAspect,
    minArea,
  });
  if (!result?.ok || !result?.bbox) {
    throw new Error(`Could not detect selected Figma frame bounds (${result?.reason || "unknown"}).`);
  }
  const viewportWidth = Math.max(Number(viewportClip?.width) || 0, 1);
  const viewportHeight = Math.max(Number(viewportClip?.height) || 0, 1);
  const scaleX = viewportWidth > 1 ? Math.max(Number(result.width) || 1, 1) / viewportWidth : Math.max(Number(viewportClip?.dpr) || 1, 1);
  const scaleY = viewportHeight > 1 ? Math.max(Number(result.height) || 1, 1) / viewportHeight : Math.max(Number(viewportClip?.dpr) || 1, 1);
  return {
    raw: result,
    pixelClip: clipRect(result.bbox.x, result.bbox.y, result.bbox.width, result.bbox.height),
    clip: clipRect(
      result.bbox.x / scaleX,
      result.bbox.y / scaleY,
      result.bbox.width / scaleX,
      result.bbox.height / scaleY,
    ),
    pixelToCssScale: {
      x: roundMetric(scaleX, 6),
      y: roundMetric(scaleY, 6),
    },
  };
}

async function waitForFigmaFrameSelection(session, frame) {
  const targetNodeId = figmaNodeIdValue(frame?.id);
  return waitFor(async () => {
    try {
      const domState = await session.evaluate(`(() => {
        const url = new URL(location.href);
        const bodyText = document.body?.innerText || "";
        return {
          href: location.href,
          nodeId: url.searchParams.get("node-id") || "",
          hasFrameInspector: /(^|\\n)Frame(\\n|$)/.test(bodyText),
          hasTargetName: bodyText.includes(${JSON.stringify(frame?.name || "")}),
          hasTargetWidth: bodyText.includes(${JSON.stringify(`(${Math.round(Number(frame?.width) || 0)})`)}),
          hasTargetHeight: bodyText.includes(${JSON.stringify(`(${Math.round(Number(frame?.height) || 0)})`)}),
        };
      })()`);
      if (String(domState?.nodeId || "") !== targetNodeId) {
        return null;
      }
      const viewportClip = await session.viewportClip();
      const screenshotBase64 = await session.captureScreenshotBase64(viewportClip);
      const detected = await detectFigmaFrameBox(session, screenshotBase64, frame, viewportClip);
      const area = detected.clip.width * detected.clip.height;
      const aspectError = aspectErrorRatio(detected.clip, frame);
      const smallFrame = (Number(frame?.width) || 0) < 140 || (Number(frame?.height) || 0) < 140;
      const minSelectionArea = smallFrame
        ? 120
        : Math.max(500, viewportClip.width * viewportClip.height * 0.002);
      const largeEnough = area >= minSelectionArea && detected.clip.width >= 8 && detected.clip.height >= 8;
      if (!largeEnough || aspectError > 0.65) {
        return null;
      }
      return {
        domState,
        detected,
        viewportClip,
        screenshotBase64,
      };
    } catch {
      return null;
    }
  }, `Figma frame selection did not settle for ${frame?.id || "unknown"}.`, 45000, 900);
}

async function clearFigmaSelection(session, detectedClip, viewportClip) {
  const viewportWidth = Math.max(Number(viewportClip?.width) || 0, 1);
  const viewportHeight = Math.max(Number(viewportClip?.height) || 0, 1);
  const clickX = Math.max(
    250,
    Math.min(
      Math.round((Number(detectedClip?.x) || 0) - 20),
      viewportWidth - 24,
    ),
  );
  const clickY = Math.max(
    24,
    Math.min(
      Math.round((Number(detectedClip?.y) || 0) + ((Number(detectedClip?.height) || 0) * 0.5)),
      viewportHeight - 24,
    ),
  );
  await focusBody(session, clickX, clickY, 120);
  await session.click(clickX, clickY, 220);
  await pressEscape(session, 180);
}

async function compareTileBase64(session, figmaBase64, cloneBase64, width, height) {
  return session.evalFunction(COMPARE_TILES_FN, {
    figmaBase64,
    cloneBase64,
    width,
    height,
  });
}

function comparisonSize(figmaClip, cloneClip) {
  return {
    width: Math.max(24, Math.round((figmaClip.width + cloneClip.width) / 2)),
    height: Math.max(24, Math.round((figmaClip.height + cloneClip.height) / 2)),
  };
}

function isTileMismatch(metrics) {
  return (
    metrics.avgDiff >= MISMATCH_THRESHOLDS.avgDiff ||
    metrics.changedRatio >= MISMATCH_THRESHOLDS.changedRatio ||
    metrics.maxDiff >= MISMATCH_THRESHOLDS.maxDiff
  );
}

async function auditFrame(figma, clone, frame, index) {
  const slug = frameSlug(frame, index);
  const frameDir = path.join(OUT_DIR, slug);
  fs.mkdirSync(frameDir, { recursive: true });

  log(`Auditing frame ${index + 1}: ${frame.name} (${frame.id})`);

  const cloneBounds = await fitCloneFrame(clone, frame.id);
  const cloneBox = {
    x: cloneBounds.clip.x,
    y: cloneBounds.clip.y,
    width: cloneBounds.clip.width,
    height: cloneBounds.clip.height,
  };

  await focusFigmaFrame(figma, frame.id);
  let figmaReady;
  try {
    figmaReady = await waitForFigmaFrameSelection(figma, frame);
  } catch (error) {
    log(`Figma selection did not settle for ${frame.id}; retrying direct frame focus.`);
    await focusFigmaFrame(figma, frame.id);
    figmaReady = await waitForFigmaFrameSelection(figma, frame);
  }
  const figmaViewportClip = figmaReady.viewportClip;
  const figmaSelectedPath = path.join(frameDir, "figma-selected-frame.png");
  const figmaSelectedBase64 = figmaReady.screenshotBase64;
  writeBase64Png(figmaSelectedPath, figmaSelectedBase64);
  const figmaDetected = figmaReady.detected;
  const figmaSelectionBox = {
    x: figmaDetected.clip.x,
    y: figmaDetected.clip.y,
    width: figmaDetected.clip.width,
    height: figmaDetected.clip.height,
  };
  await clearFigmaSelection(figma, figmaSelectionBox, figmaViewportClip);
  await delay(400);
  const figmaBox = contentBoxForFrameAspect(frame, figmaSelectionBox);
  const figmaInset = insetBox(figmaBox, 1);
  const figmaOverviewPath = path.join(frameDir, "figma-frame.png");
  await figma.captureScreenshotToFile(figmaOverviewPath, clipRect(figmaBox.x, figmaBox.y, figmaBox.width, figmaBox.height));

  const matchedCloneBounds = await matchCloneFrameScaleToTarget(clone, frame.id, figmaBox);
  const matchedCloneBox = {
    x: matchedCloneBounds.clip.x,
    y: matchedCloneBounds.clip.y,
    width: matchedCloneBounds.clip.width,
    height: matchedCloneBounds.clip.height,
  };
  const cloneSelectedPath = path.join(frameDir, "clone-selected-frame.png");
  writeBase64Png(cloneSelectedPath, matchedCloneBounds.selectedBase64);
  const captureCloneBounds = await clearCloneSelectionForCapture(clone, frame.id);
  const captureCloneBox = {
    x: captureCloneBounds.clip.x,
    y: captureCloneBounds.clip.y,
    width: captureCloneBounds.clip.width,
    height: captureCloneBounds.clip.height,
  };
  const cloneOverviewPath = path.join(frameDir, "clone-frame.png");
  await clone.captureScreenshotToFile(
    cloneOverviewPath,
    clipRect(captureCloneBox.x, captureCloneBox.y, captureCloneBox.width, captureCloneBox.height),
  );

  const matchedCloneInset = insetBox(captureCloneBox, 1);
  const figmaTiles = tileRectsForBox(figmaInset);
  const cloneTiles = tileRectsForBox(matchedCloneInset);
  const tiles = [];

  for (let tileIndex = 0; tileIndex < figmaTiles.length; tileIndex += 1) {
    const figmaTile = figmaTiles[tileIndex];
    const cloneTile = cloneTiles[tileIndex];
    const tileLabel = `r${figmaTile.row + 1}-c${figmaTile.col + 1}`;
    const figmaPath = path.join(frameDir, `figma-${tileLabel}.png`);
    const clonePath = path.join(frameDir, `clone-${tileLabel}.png`);
    const diffPath = path.join(frameDir, `diff-${tileLabel}.png`);
    const figmaBase64 = await figma.captureScreenshotToFile(figmaPath, figmaTile.clip);
    const cloneBase64 = await clone.captureScreenshotToFile(clonePath, cloneTile.clip);
    const compareSize = comparisonSize(figmaTile.clip, cloneTile.clip);
    const metrics = await compareTileBase64(clone, figmaBase64, cloneBase64, compareSize.width, compareSize.height);
    writeBase64Png(diffPath, metrics.diffBase64);
    tiles.push({
      tile: tileLabel,
      row: figmaTile.row + 1,
      col: figmaTile.col + 1,
      figmaClip: figmaTile.clip,
      cloneClip: cloneTile.clip,
      compareSize,
      metrics: {
        avgDiff: roundMetric(metrics.avgDiff, 6),
        changedRatio: roundMetric(metrics.changedRatio, 6),
        maxDiff: roundMetric(metrics.maxDiff, 6),
      },
      mismatch: isTileMismatch(metrics),
      files: {
        figma: path.relative(ROOT, figmaPath),
        clone: path.relative(ROOT, clonePath),
        diff: path.relative(ROOT, diffPath),
      },
    });
  }

  const mismatchTiles = tiles.filter((tile) => tile.mismatch).sort((a, b) => {
    const aScore = a.metrics.avgDiff + a.metrics.changedRatio;
    const bScore = b.metrics.avgDiff + b.metrics.changedRatio;
    return bScore - aScore;
  });
  return {
    id: frame.id,
    name: frame.name,
    pageId: frame.pageId,
    slug,
    files: {
      cloneSelectedFrame: path.relative(ROOT, cloneSelectedPath),
      cloneFrame: path.relative(ROOT, cloneOverviewPath),
      figmaSelectedFrame: path.relative(ROOT, figmaSelectedPath),
      figmaFrame: path.relative(ROOT, figmaOverviewPath),
    },
    cloneBounds: {
      node: matchedCloneBounds.node,
      clip: {
        x: roundMetric(captureCloneBox.x),
        y: roundMetric(captureCloneBox.y),
        width: roundMetric(captureCloneBox.width),
        height: roundMetric(captureCloneBox.height),
      },
      selectedClip: matchedCloneBounds.clip,
    },
    figmaBounds: {
      detected: figmaDetected.raw,
      selectionClip: {
        x: roundMetric(figmaSelectionBox.x),
        y: roundMetric(figmaSelectionBox.y),
        width: roundMetric(figmaSelectionBox.width),
        height: roundMetric(figmaSelectionBox.height),
      },
      clip: {
        x: roundMetric(figmaBox.x),
        y: roundMetric(figmaBox.y),
        width: roundMetric(figmaBox.width),
        height: roundMetric(figmaBox.height),
      },
    },
    tiles,
    mismatchCount: mismatchTiles.length,
    topMismatches: mismatchTiles.slice(0, 5),
  };
}

function buildMarkdownReport(report) {
  const lines = [];
  lines.push("# Frame Visual Audit");
  lines.push("");
  lines.push(`- Generated: ${report.generatedAt}`);
  lines.push(`- Chrome attach port: ${report.port}`);
  lines.push(`- Frames audited: ${report.frames.length}`);
  lines.push(`- Tile grid: ${report.tileGrid.cols} x ${report.tileGrid.rows}`);
  lines.push(`- Thresholds: avgDiff >= ${report.thresholds.avgDiff}, changedRatio >= ${report.thresholds.changedRatio}, maxDiff >= ${report.thresholds.maxDiff}`);
  lines.push("");
  lines.push("## Frames");
  lines.push("");
  for (const frame of report.frames) {
    lines.push(`### ${frame.name} (\`${frame.id}\`)`);
    lines.push("");
    lines.push(`- Mismatch tiles: ${frame.mismatchCount}/${frame.tiles.length}`);
    lines.push(`- Clone selected frame: \`${frame.files.cloneSelectedFrame}\``);
    lines.push(`- Clone frame: \`${frame.files.cloneFrame}\``);
    lines.push(`- Figma frame: \`${frame.files.figmaFrame}\``);
    lines.push(`- Figma selected frame: \`${frame.files.figmaSelectedFrame}\``);
    if (frame.topMismatches.length) {
      lines.push("");
      lines.push("| Tile | avgDiff | changedRatio | maxDiff | Clone | Figma | Diff |");
      lines.push("| --- | ---: | ---: | ---: | --- | --- | --- |");
      for (const tile of frame.topMismatches) {
        lines.push(`| ${tile.tile} | ${tile.metrics.avgDiff} | ${tile.metrics.changedRatio} | ${tile.metrics.maxDiff} | \`${tile.files.clone}\` | \`${tile.files.figma}\` | \`${tile.files.diff}\` |`);
      }
    } else {
      lines.push("");
      lines.push("- No tiles crossed the mismatch thresholds.");
    }
    lines.push("");
  }
  const topTiles = report.frames
    .flatMap((frame) => frame.tiles.map((tile) => ({ frameId: frame.id, frameName: frame.name, ...tile })))
    .filter((tile) => tile.mismatch)
    .sort((a, b) => (b.metrics.avgDiff + b.metrics.changedRatio) - (a.metrics.avgDiff + a.metrics.changedRatio))
    .slice(0, 20);
  lines.push("## Top Tile Mismatches");
  lines.push("");
  if (!topTiles.length) {
    lines.push("- No mismatches crossed the configured thresholds.");
  } else {
    lines.push("| Frame | Tile | avgDiff | changedRatio | maxDiff | Diff |");
    lines.push("| --- | --- | ---: | ---: | ---: | --- |");
    for (const tile of topTiles) {
      lines.push(`| ${tile.frameName} | ${tile.tile} | ${tile.metrics.avgDiff} | ${tile.metrics.changedRatio} | ${tile.metrics.maxDiff} | \`${tile.files.diff}\` |`);
    }
  }
  lines.push("");
  return `${lines.join("\n")}\n`;
}

async function main() {
  if (typeof fetch !== "function" || typeof WebSocket !== "function") {
    throw new Error("This script requires a recent Node runtime with fetch and WebSocket support.");
  }

  const frames = listFramesFromSummary(DEFAULT_PAGE_NAME);
  if (!frames.length) {
    throw new Error(`No top-level frames found for ${DEFAULT_PAGE_NAME} in ${SUMMARY_PATH}`);
  }

  const figmaTarget = await findPageTarget(FIGMA_URL_PART);
  const cloneTarget = await findPageTarget(CLONE_URL_PART);
  const figma = await CdpSession.open(figmaTarget.webSocketDebuggerUrl);
  const clone = await CdpSession.open(cloneTarget.webSocketDebuggerUrl);

  const report = {
    generatedAt: new Date().toISOString(),
    port: PORT,
    summaryPath: path.relative(ROOT, SUMMARY_PATH),
    framesRequested: frames.map((frame) => ({ id: frame.id, name: frame.name })),
    tileGrid: { cols: TILE_COLS, rows: TILE_ROWS },
    thresholds: MISMATCH_THRESHOLDS,
    tabs: {
      figma: { id: figmaTarget.id, title: figmaTarget.title, url: figmaTarget.url },
      clone: { id: cloneTarget.id, title: cloneTarget.title, url: cloneTarget.url },
    },
    frames: [],
    failures: [],
  };

  try {
    log(`Attaching to visible Chrome on port ${PORT}`);
    await prepareClone(clone);
    await prepareFigma(figma);
    for (let index = 0; index < frames.length; index += 1) {
      const frame = frames[index];
      try {
        const frameReport = await auditFrame(figma, clone, frame, index);
        report.frames.push(frameReport);
      } catch (error) {
        report.failures.push({
          frameId: frame.id,
          frameName: frame.name,
          message: error?.stack || String(error),
        });
      }
    }

    const reportJsonPath = path.join(OUT_DIR, "report.json");
    const reportMdPath = path.join(OUT_DIR, "report.md");
    fs.writeFileSync(reportJsonPath, JSON.stringify(report, null, 2));
    fs.writeFileSync(reportMdPath, buildMarkdownReport(report));

    const mismatchCount = report.frames.reduce((total, frame) => total + frame.mismatchCount, 0);
    log(`Audit finished: ${report.frames.length} frames, ${mismatchCount} mismatched tiles, ${report.failures.length} failures.`);
    log(`Saved JSON report to ${path.relative(ROOT, reportJsonPath)}`);
    log(`Saved Markdown report to ${path.relative(ROOT, reportMdPath)}`);
    console.log(JSON.stringify({
      reportJson: path.relative(ROOT, reportJsonPath),
      reportMd: path.relative(ROOT, reportMdPath),
      frames: report.frames.length,
      mismatchTiles: mismatchCount,
      failures: report.failures.length,
    }, null, 2));
  } finally {
    try {
      await setCloneSelectionChromeVisible(clone, true);
    } catch {}
    await figma.close();
    await clone.close();
  }
}

main().catch((error) => {
  console.error(error.stack || String(error));
  process.exit(1);
});
