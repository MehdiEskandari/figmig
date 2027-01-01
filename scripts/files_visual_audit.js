#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = process.cwd();
const HOST = "127.0.0.1";
const PORT = Number(process.env.ATTACH_PORT || 9333);
const OUT_DIR = path.join(ROOT, "trash", "files-visual-audit");
const TILE_COLS = Number(process.env.FILES_AUDIT_COLS || 6);
const TILE_ROWS = Number(process.env.FILES_AUDIT_ROWS || 6);
const FIGMA_URL_PART = process.env.FILES_AUDIT_FIGMA_URL_PART || "figma.com/files/";
const CLONE_URL_PART = process.env.FILES_AUDIT_CLONE_URL_PART || "127.0.0.1:8124/files/";

fs.mkdirSync(OUT_DIR, { recursive: true });

function log(message) {
  const stamp = new Date().toISOString().slice(11, 19);
  console.log(`[${stamp}] ${message}`);
}

async function fetchJson(url, options) {
  const response = await fetch(url, options);
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`Request failed for ${url}: ${response.status} ${response.statusText}\n${text}`.trim());
  }
  return text ? JSON.parse(text) : {};
}

function sanitizeSegment(value) {
  return String(value || "")
    .trim()
    .replace(/[^a-z0-9._-]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120) || "item";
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
      new Promise((resolve) => setTimeout(resolve, 600)),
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
    return payload.result ? payload.result.value : undefined;
  }

  async screenshot(clip) {
    const payload = await this.send("Page.captureScreenshot", {
      format: "png",
      fromSurface: true,
      captureBeyondViewport: false,
      clip,
    });
    return payload.data;
  }
}

async function findTarget(urlPart) {
  const targets = await fetchJson(`http://${HOST}:${PORT}/json/list`);
  const target = targets.find((item) => item.type === "page" && String(item.url || "").includes(urlPart));
  if (!target?.webSocketDebuggerUrl) {
    throw new Error(`No page target found for ${urlPart}`);
  }
  return target;
}

function tileRectsForSize(width, height, cols = TILE_COLS, rows = TILE_ROWS) {
  const rects = [];
  for (let row = 0; row < rows; row += 1) {
    const top = Math.round((height * row) / rows);
    const bottom = Math.round((height * (row + 1)) / rows);
    for (let col = 0; col < cols; col += 1) {
      const left = Math.round((width * col) / cols);
      const right = Math.round((width * (col + 1)) / cols);
      rects.push({
        row,
        col,
        index: row * cols + col,
        x: left,
        y: top,
        width: Math.max(1, right - left),
        height: Math.max(1, bottom - top),
      });
    }
  }
  return rects;
}

const IMAGE_COMPARE_FN = `
async ({ figmaBase64, cloneBase64, width, height, tiles }) => {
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

  function buildTilePreview(source, tile) {
    const previewCanvas = document.createElement("canvas");
    previewCanvas.width = tile.width;
    previewCanvas.height = tile.height;
    const previewCtx = previewCanvas.getContext("2d");
    previewCtx.drawImage(
      source.canvas,
      tile.x,
      tile.y,
      tile.width,
      tile.height,
      0,
      0,
      tile.width,
      tile.height,
    );
    return previewCanvas.toDataURL("image/png").split(",")[1];
  }

  function buildDiffPreview(figma, clone, tile) {
    const diffCanvas = document.createElement("canvas");
    diffCanvas.width = tile.width;
    diffCanvas.height = tile.height;
    const diffCtx = diffCanvas.getContext("2d", { willReadFrequently: true });
    const image = diffCtx.createImageData(tile.width, tile.height);
    for (let y = 0; y < tile.height; y += 1) {
      for (let x = 0; x < tile.width; x += 1) {
        const srcIndex = ((tile.y + y) * width + (tile.x + x)) * 4;
        const dstIndex = (y * tile.width + x) * 4;
        const rDiff = Math.abs(figma.imageData[srcIndex] - clone.imageData[srcIndex]);
        const gDiff = Math.abs(figma.imageData[srcIndex + 1] - clone.imageData[srcIndex + 1]);
        const bDiff = Math.abs(figma.imageData[srcIndex + 2] - clone.imageData[srcIndex + 2]);
        const alpha = Math.max(rDiff, gDiff, bDiff);
        image.data[dstIndex] = rDiff;
        image.data[dstIndex + 1] = gDiff;
        image.data[dstIndex + 2] = bDiff;
        image.data[dstIndex + 3] = Math.max(50, alpha);
      }
    }
    diffCtx.putImageData(image, 0, 0);
    return diffCanvas.toDataURL("image/png").split(",")[1];
  }

  const figma = await decodeImageData(figmaBase64);
  const clone = await decodeImageData(cloneBase64);
  const report = [];
  let totalChangedPixels = 0;
  let totalPixels = 0;

  for (const tile of tiles) {
    let diffSum = 0;
    let maxDiff = 0;
    let changedPixels = 0;
    const pixelCount = tile.width * tile.height;
    for (let y = tile.y; y < tile.y + tile.height; y += 1) {
      for (let x = tile.x; x < tile.x + tile.width; x += 1) {
        const index = (y * width + x) * 4;
        const rDiff = Math.abs(figma.imageData[index] - clone.imageData[index]);
        const gDiff = Math.abs(figma.imageData[index + 1] - clone.imageData[index + 1]);
        const bDiff = Math.abs(figma.imageData[index + 2] - clone.imageData[index + 2]);
        const alphaDiff = Math.abs(figma.imageData[index + 3] - clone.imageData[index + 3]);
        const pixelDiff = Math.max(rDiff, gDiff, bDiff, alphaDiff) / 255;
        diffSum += pixelDiff;
        if (pixelDiff > maxDiff) {
          maxDiff = pixelDiff;
        }
        if (pixelDiff > 0.08) {
          changedPixels += 1;
        }
      }
    }
    totalChangedPixels += changedPixels;
    totalPixels += pixelCount;
    report.push({
      ...tile,
      avgDiff: pixelCount ? diffSum / pixelCount : 0,
      maxDiff,
      changedRatio: pixelCount ? changedPixels / pixelCount : 0,
      figmaPng: buildTilePreview(figma, tile),
      clonePng: buildTilePreview(clone, tile),
      diffPng: buildDiffPreview(figma, clone, tile),
    });
  }

  return {
    width,
    height,
    tileCols: ${TILE_COLS},
    tileRows: ${TILE_ROWS},
    overallChangedRatio: totalPixels ? totalChangedPixels / totalPixels : 0,
    tiles: report,
  };
}
`;

async function main() {
  log("Connecting to live Figma and local /files tabs...");
  const figmaTarget = await findTarget(FIGMA_URL_PART);
  const cloneTarget = await findTarget(CLONE_URL_PART);
  const figmaSession = await CdpSession.open(figmaTarget.webSocketDebuggerUrl);
  const cloneSession = await CdpSession.open(cloneTarget.webSocketDebuggerUrl);

  try {
    const figmaViewport = await figmaSession.evaluate(`(async () => {
      window.scrollTo(0, 0);
      if (document.fonts && document.fonts.ready) {
        try { await document.fonts.ready; } catch (error) {}
      }
      return { width: window.innerWidth, height: window.innerHeight, title: document.title, url: location.href };
    })()`);
    const cloneViewport = await cloneSession.evaluate(`(async () => {
      window.scrollTo(0, 0);
      if (document.fonts && document.fonts.ready) {
        try { await document.fonts.ready; } catch (error) {}
      }
      return { width: window.innerWidth, height: window.innerHeight, title: document.title, url: location.href };
    })()`);

    const width = Math.max(1, Math.min(figmaViewport.width, cloneViewport.width));
    const height = Math.max(1, Math.min(figmaViewport.height, cloneViewport.height));
    const clip = { x: 0, y: 0, width, height, scale: 1 };
    const tiles = tileRectsForSize(width, height);

    log(`Capturing ${width}x${height} screenshots...`);
    const figmaPng = await figmaSession.screenshot(clip);
    const clonePng = await cloneSession.screenshot(clip);

    fs.writeFileSync(path.join(OUT_DIR, "figma-full.png"), Buffer.from(figmaPng, "base64"));
    fs.writeFileSync(path.join(OUT_DIR, "clone-full.png"), Buffer.from(clonePng, "base64"));

    log("Comparing tiles inside the browser canvas runtime...");
    const result = await cloneSession.evaluate(`(${IMAGE_COMPARE_FN})(${JSON.stringify({
      figmaBase64: figmaPng,
      cloneBase64: clonePng,
      width,
      height,
      tiles,
    })})`);

    const tilesSorted = [...result.tiles].sort((a, b) => {
      if (b.changedRatio !== a.changedRatio) {
        return b.changedRatio - a.changedRatio;
      }
      return b.avgDiff - a.avgDiff;
    });

    for (const tile of tilesSorted) {
      const slug = `${String(tile.index + 1).padStart(2, "0")}-r${tile.row + 1}c${tile.col + 1}`;
      fs.writeFileSync(path.join(OUT_DIR, `${slug}-figma.png`), Buffer.from(tile.figmaPng, "base64"));
      fs.writeFileSync(path.join(OUT_DIR, `${slug}-clone.png`), Buffer.from(tile.clonePng, "base64"));
      fs.writeFileSync(path.join(OUT_DIR, `${slug}-diff.png`), Buffer.from(tile.diffPng, "base64"));
      delete tile.figmaPng;
      delete tile.clonePng;
      delete tile.diffPng;
      tile.slug = slug;
    }

    const reportPath = path.join(OUT_DIR, "report.json");
    fs.writeFileSync(reportPath, JSON.stringify({
      capturedAt: new Date().toISOString(),
      figma: figmaViewport,
      clone: cloneViewport,
      width,
      height,
      tileCols: TILE_COLS,
      tileRows: TILE_ROWS,
      overallChangedRatio: result.overallChangedRatio,
      tiles: tilesSorted,
    }, null, 2));

    log(`Wrote audit report to ${reportPath}`);
    console.log(JSON.stringify({
      overallChangedRatio: result.overallChangedRatio,
      topTiles: tilesSorted.slice(0, 8).map((tile) => ({
        slug: tile.slug,
        row: tile.row + 1,
        col: tile.col + 1,
        avgDiff: tile.avgDiff,
        maxDiff: tile.maxDiff,
        changedRatio: tile.changedRatio,
      })),
    }, null, 2));
  } finally {
    await Promise.allSettled([figmaSession.close(), cloneSession.close()]);
  }
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : String(error));
  process.exitCode = 1;
});
