#!/usr/bin/env node
"use strict";

const { spawn } = require("child_process");
const fs = require("fs");
const net = require("net");
const os = require("os");
const path = require("path");
const { setTimeout: delay } = require("timers/promises");

const ROOT = path.resolve(__dirname, "..");
const DEFAULT_HOST = "127.0.0.1";
const DEFAULT_CHROME_BINARY =
  process.env.CHROME_BIN ||
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const DEFAULT_TIMEOUT_MS = 15000;
const NAVIGATION_TIMEOUT_MS = Math.max(
  DEFAULT_TIMEOUT_MS,
  Number(process.env.FIGMIG_E2E_NAVIGATION_TIMEOUT_MS) || 60000,
);

function usage() {
  console.error(
    [
      "Usage:",
      "  node scripts/check_viewer_local_tools_e2e.js [options] <fig-file> [more-fig-files]",
      "",
      "Options:",
      "  --chrome-binary <path>   Override the Chrome binary to use.",
      "  --host <host>            Host to bind the local converter app to. Default: 127.0.0.1",
      "  --screenshot-dir <dir>   Save one screenshot per verified file.",
      "  --require-page-switch    Fail unless the fixture exercises a second visible page.",
    ].join("\n"),
  );
}

function parseArgs(argv) {
  const options = {
    chromeBinary: DEFAULT_CHROME_BINARY,
    host: DEFAULT_HOST,
    screenshotDir: "",
    requirePageSwitch: false,
    figPaths: [],
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--chrome-binary") {
      options.chromeBinary = argv[index + 1] || "";
      index += 1;
      continue;
    }
    if (arg === "--host") {
      options.host = argv[index + 1] || "";
      index += 1;
      continue;
    }
    if (arg === "--screenshot-dir") {
      options.screenshotDir = argv[index + 1] || "";
      index += 1;
      continue;
    }
    if (arg === "--require-page-switch") {
      options.requirePageSwitch = true;
      continue;
    }
    if (arg === "--help" || arg === "-h") {
      usage();
      process.exit(0);
    }
    options.figPaths.push(arg);
  }

  if (!options.figPaths.length) {
    usage();
    throw new Error("Provide at least one `.fig` file to verify.");
  }

  options.figPaths = options.figPaths.map((figPath) => path.resolve(ROOT, figPath));
  return options;
}

function createTailBuffer(limit = 12000) {
  let value = "";
  return {
    push(chunk) {
      value = `${value}${chunk}`.slice(-limit);
    },
    read() {
      return value.trim();
    },
  };
}

function spawnTracked(command, args, extraOptions = {}) {
  const stdout = createTailBuffer();
  const stderr = createTailBuffer();
  const child = spawn(command, args, {
    cwd: ROOT,
    stdio: ["ignore", "pipe", "pipe"],
    ...extraOptions,
  });

  if (child.stdout) {
    child.stdout.on("data", (chunk) => stdout.push(String(chunk)));
  }
  if (child.stderr) {
    child.stderr.on("data", (chunk) => stderr.push(String(chunk)));
  }

  return {
    child,
    command: [command, ...args].join(" "),
    stdout,
    stderr,
  };
}

function formatTrackedFailure(label, handle) {
  return [
    `${label} failed: ${handle.command}`,
    handle.stdout.read() ? `stdout:\n${handle.stdout.read()}` : "",
    handle.stderr.read() ? `stderr:\n${handle.stderr.read()}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

async function stopTracked(handle, cleanupDir = "") {
  if (!handle) {
    return;
  }

  const { child } = handle;
  if (child && child.exitCode === null) {
    child.kill("SIGTERM");
    await Promise.race([
      new Promise((resolve) => child.once("exit", resolve)),
      delay(1500),
    ]);
    if (child.exitCode === null) {
      child.kill("SIGKILL");
      await Promise.race([
        new Promise((resolve) => child.once("exit", resolve)),
        delay(1500),
      ]);
    }
  }

  if (cleanupDir) {
    fs.rmSync(cleanupDir, { recursive: true, force: true });
  }
}

async function getFreePort(host) {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once("error", reject);
    server.listen(0, host, () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close((error) => {
        if (error) {
          reject(error);
          return;
        }
        resolve(port);
      });
    });
  });
}

async function waitFor(callback, message, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const value = await callback();
    if (value) {
      return value;
    }
    await delay(100);
  }
  throw new Error(message);
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, options);
  const text = await response.text();
  if (!response.ok) {
    throw new Error(
      `Request failed for ${url}: ${response.status} ${response.statusText}\n${text}`.trim(),
    );
  }
  return text ? JSON.parse(text) : {};
}

async function startConverterApp(host, port) {
  const handle = spawnTracked("python3", [
    "apps/converter_app/server.py",
    "--host",
    host,
    "--port",
    String(port),
  ]);

  try {
    await waitFor(async () => {
      if (handle.child.exitCode !== null) {
        throw new Error(formatTrackedFailure("Converter app", handle));
      }
      try {
        const payload = await fetchJson(`http://${host}:${port}/health`);
        return payload.ok ? payload : false;
      } catch (error) {
        return false;
      }
    }, "Timed out waiting for the converter app to start.");
    return handle;
  } catch (error) {
    await stopTracked(handle);
    throw error;
  }
}

async function startChrome(host, chromeBinary, cdpPort, baseUrl) {
  if (!fs.existsSync(chromeBinary)) {
    throw new Error(`Chrome binary was not found at ${chromeBinary}`);
  }

  const trashRoot = path.resolve(process.cwd(), "trash");
  fs.mkdirSync(trashRoot, { recursive: true });
  const profileDir = fs.mkdtempSync(path.join(trashRoot, ".chrome-headless-e2e-"));
  const handle = spawnTracked(chromeBinary, [
    "--headless=new",
    "--no-first-run",
    "--no-default-browser-check",
    `--remote-debugging-port=${cdpPort}`,
    `--user-data-dir=${profileDir}`,
    `${baseUrl}/design/`,
  ]);

  try {
    await waitFor(async () => {
      if (handle.child.exitCode !== null) {
        throw new Error(formatTrackedFailure("Headless Chrome", handle));
      }
      try {
        const payload = await fetchJson(`http://${host}:${cdpPort}/json/list`);
        return Array.isArray(payload) && payload.some((item) => item.type === "page");
      } catch (error) {
        return false;
      }
    }, "Timed out waiting for headless Chrome to expose DevTools.");
    return { handle, profileDir };
  } catch (error) {
    await stopTracked(handle, profileDir);
    throw error;
  }
}

class CdpSession {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.nextId = 0;
    this.pending = new Map();
  }

  static async open(host, port) {
    const targets = await fetchJson(`http://${host}:${port}/json/list`);
    const pageTarget = targets.find((item) => item.type === "page");
    if (!pageTarget?.webSocketDebuggerUrl) {
      throw new Error("No Chrome page target was available over DevTools.");
    }
    const session = new CdpSession(pageTarget.webSocketDebuggerUrl);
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
      delay(1000),
    ]);
  }

  send(method, params = {}, timeoutMs = DEFAULT_TIMEOUT_MS) {
    return new Promise((resolve, reject) => {
      const id = ++this.nextId;
      const timer = setTimeout(() => {
        if (!this.pending.has(id)) {
          return;
        }
        this.pending.delete(id);
        reject(new Error(`Timed out waiting for CDP command: ${method}`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression, timeoutMs = DEFAULT_TIMEOUT_MS) {
    const payload = await this.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
      timeout: timeoutMs,
    }, timeoutMs + 1000);
    if (payload.exceptionDetails) {
      const exception = payload.exceptionDetails.exception;
      throw new Error(
        exception?.description ||
          exception?.value ||
          payload.exceptionDetails.text ||
          "Runtime evaluation failed.",
      );
    }
    return payload.result ? payload.result.value : undefined;
  }

  async waitFor(expression, message, timeoutMs = DEFAULT_TIMEOUT_MS) {
    return waitFor(async () => {
      const value = await this.evaluate(expression);
      return value || false;
    }, message, timeoutMs);
  }

  async navigate(url) {
    await this.send("Page.navigate", { url });
    const canonicalUrl = url.split("#", 1)[0];
    const readinessExpression = `document.location.href.split('#', 1)[0] === ${JSON.stringify(canonicalUrl)} && document.readyState === 'complete'`;
    try {
      await waitFor(async () => {
        try {
          return await this.evaluate(readinessExpression);
        } catch (error) {
          if (/Inspected target navigated or closed|Cannot find context with specified id/i.test(error.message)) {
            return false;
          }
          throw error;
        }
      },
        `Navigation did not finish for ${url}`,
        NAVIGATION_TIMEOUT_MS,
      );
    } catch (error) {
      const state = await this.evaluate(`(() => ({
        href: document.location.href,
        readyState: document.readyState,
        viewerReady: document.documentElement.dataset.viewerReady || '',
        quickSceneStatus: document.getElementById('quick-scene-status')?.textContent?.trim() || '',
      }))()`).catch(() => null);
      throw new Error(`${error.message}; state=${JSON.stringify(state)}`);
    }
  }

  async captureScreenshot(filePath) {
    const payload = await this.send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(filePath, Buffer.from(payload.data, "base64"));
  }
}

async function seedViewerAuth(session) {
  const auth = {
    access_token: "local-tools-e2e-token",
    refresh_token: "local-tools-e2e-refresh",
    expires_at: Date.now() + 60 * 60 * 1000,
  };
  const account = {
    ...auth,
    active: true,
    email: "local-tools-e2e@example.test",
    name: "Local Tools E2E",
  };
  await session.evaluate(`(() => {
    window.localStorage.setItem('figma.auth', ${JSON.stringify(JSON.stringify(auth))});
    window.localStorage.setItem('figma.accounts', ${JSON.stringify(JSON.stringify([account]))});
    return true;
  })()`);
}

async function convertFig(baseUrl, figPath) {
  const form = new FormData();
  const payload = fs.readFileSync(figPath);
  form.append("file", new Blob([payload]), path.basename(figPath));
  return fetchJson(`${baseUrl}/api/convert`, {
    method: "POST",
    body: form,
  });
}

function buildSeedScene(page, manifestUrl) {
  const baseX = Math.round(page.bounds.x + 260);
  const baseY = Math.round(page.bounds.y + 220);
  return {
    persistenceKey: `figma-viewer:local-scene:${manifestUrl}`,
    scene: {
      version: 1,
      localObjects: [
        {
          id: "seed-pen",
          pageId: page.id,
          kind: "pen",
          label: "Path 1",
          closed: false,
          points: [
            { x: baseX, y: baseY },
            { x: baseX + 90, y: baseY + 36 },
            { x: baseX + 170, y: baseY - 18 },
          ],
        },
      ],
      comments: [
        {
          id: "seed-comment",
          pageId: page.id,
          x: baseX + 235,
          y: baseY + 85,
          text: "Seed comment",
        },
      ],
    },
  };
}

function firstViewerPage(manifest) {
  const pages = Array.isArray(manifest?.pages) ? manifest.pages : [];
  const nodes = Array.isArray(manifest?.nodes) ? manifest.nodes : [];
  const nodeById = new Map(nodes.filter((node) => node?.id).map((node) => [node.id, node]));
  return pages.find((page) => page?.id && nodeById.get(page.id)?.visible !== false) || pages[0] || null;
}

async function runScenario(session, baseUrl, figPath, screenshotDir = "", requirePageSwitch = false) {
  const conversion = await convertFig(baseUrl, figPath);
  const manifest = await fetchJson(conversion.manifestUrl);
  const fallbackPage = firstViewerPage(manifest);
  await session.navigate(conversion.viewerUrl);
  const bootstrapPageId = await session.waitFor(
    `window.__figmaViewerDebug?.state?.pageId || ''`,
    `The viewer did not publish its bootstrap page for ${path.basename(figPath)}.`,
    NAVIGATION_TIMEOUT_MS,
  );
  const page = (manifest.pages || []).find((candidate) => candidate?.id === bootstrapPageId)
    || fallbackPage;
  if (!page?.bounds) {
    throw new Error(`The manifest for ${path.basename(figPath)} is missing page bounds.`);
  }

  const { persistenceKey, scene } = buildSeedScene(page, conversion.manifestUrl);
  await session.navigate(`${baseUrl}/files/`);
  await session.evaluate(`(() => {
    localStorage.removeItem(${JSON.stringify(persistenceKey)});
    localStorage.setItem(
      ${JSON.stringify(persistenceKey)},
      ${JSON.stringify(JSON.stringify(scene))}
    );
    return true;
  })()`);

  await session.navigate(conversion.viewerUrl);
  const initialStatus = await session.waitFor(
    `(() => {
      const el = document.getElementById('quick-scene-status');
      return el && /Restored/i.test(el.textContent) ? el.textContent.trim() : '';
    })()`,
    `The viewer did not restore local scene state for ${path.basename(figPath)}.`,
  );
  const visualStateBeforeInteractions = await session.waitFor(
    `(() => {
      const skeleton = document.getElementById('viewer-loading-skeleton');
      const style = skeleton ? getComputedStyle(skeleton) : null;
      const ready = document.body.classList.contains('viewer-ready');
      const skeletonHidden = !skeleton || skeleton.hidden || style?.visibility === 'hidden' || Number(style?.opacity) === 0;
      return ready && skeletonHidden ? { ready, skeletonHidden } : null;
    })()`,
    `The viewer did not settle before interactions for ${path.basename(figPath)}.`,
    NAVIGATION_TIMEOUT_MS,
  );

  const dragResult = await session.evaluate(`(async () => {
    const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));
    const pointer = (type, x, y, pointerId, buttons) => new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      composed: true,
      pointerId,
      pointerType: 'mouse',
      clientX: x,
      clientY: y,
      button: 0,
      buttons,
    });
    const statusText = () => document.getElementById('quick-scene-status')?.textContent?.trim() || '';
    const pen = document.querySelector('.local-object--pen[data-local-object-id="seed-pen"]');
    if (!pen) {
      return {
        error: 'missing-pen',
        activePageId: window.__figmaViewerDebug?.state?.pageId || '',
        localObjects: (window.__figmaViewerDebug?.state?.localObjects || []).map((item) => ({
          id: item.id,
          pageId: item.pageId,
          kind: item.kind,
        })),
        renderedLocalObjects: [...document.querySelectorAll('[data-local-object-id]')].map((item) => ({
          id: item.dataset.localObjectId || '',
          className: item.getAttribute('class') || '',
        })),
      };
    }
    pen.click();
    await nextFrame();
    (document.activeElement || pen).dispatchEvent(new KeyboardEvent('keydown', {
      bubbles: true,
      cancelable: true,
      composed: true,
      key: 'Enter',
      code: 'Enter',
    }));
    await nextFrame();
    const path = document.querySelector('.local-object--pen path');
    const point = document.querySelector('[data-local-pen-point="seed-pen"]');
    if (!path || !point) {
      return { error: 'missing-point' };
    }
    const beforePath = path.getAttribute('d') || '';
    const rect = point.getBoundingClientRect();
    const startX = rect.left + rect.width / 2;
    const startY = rect.top + rect.height / 2;
    point.dispatchEvent(pointer('pointerdown', startX, startY, 21, 1));
    await nextFrame();
    const during = statusText();
    document.dispatchEvent(pointer('pointermove', startX + 48, startY + 32, 21, 1));
    await nextFrame();
    document.dispatchEvent(pointer('pointerup', startX + 48, startY + 32, 21, 0));
    await nextFrame();
    const after = statusText();
    const afterPath = document.querySelector('.local-object--pen path')?.getAttribute('d') || '';
    return { during, after, beforePath, afterPath };
  })()`);

  if (dragResult?.error) {
    throw new Error(`Pen tool verification failed for ${path.basename(figPath)}: ${JSON.stringify(dragResult)}`);
  }
  if (!/Unsaved/.test(dragResult.during || "")) {
    throw new Error(`The status badge never showed an unsaved draft for ${path.basename(figPath)}.`);
  }
  if (!/Saved locally/.test(dragResult.after || "")) {
    throw new Error(`The status badge never returned to saved for ${path.basename(figPath)}.`);
  }
  if (dragResult.beforePath === dragResult.afterPath) {
    throw new Error(`The pen path did not change after dragging an anchor point for ${path.basename(figPath)}.`);
  }

  const commentResult = await session.evaluate(`(async () => {
    const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));
    const pin = document.querySelector('.comment-pin[data-comment-id="seed-comment"]');
    if (!pin) {
      return { error: 'missing-pin' };
    }
    pin.click();
    await nextFrame();
    const editMenu = document.querySelector('[data-comment-thread-menu-toggle="thread:seed-comment"]');
    if (!(editMenu instanceof HTMLButtonElement)) {
      return { error: 'missing-edit-menu' };
    }
    editMenu.click();
    await nextFrame();
    const edit = document.querySelector('[data-comment-action="edit"][data-comment-id="seed-comment"]');
    if (!edit) {
      return { error: 'missing-edit' };
    }
    edit.click();
    await nextFrame();
    const input = document.querySelector('[data-comment-compose-input="true"]');
    if (!(input instanceof HTMLTextAreaElement)) {
      return { error: 'missing-compose-input' };
    }
    input.value = 'Edited comment from script';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await nextFrame();
    const submit = document.querySelector('[data-comment-compose-action="submit"]');
    if (!(submit instanceof HTMLButtonElement)) {
      return { error: 'missing-submit' };
    }
    submit.click();
    await nextFrame();
    let remove = document.querySelector('[data-comment-thread-delete-entry="seed-comment"]');
    if (!remove) {
      const deleteMenu = document.querySelector('[data-comment-thread-menu-toggle="thread:seed-comment"]');
      if (!(deleteMenu instanceof HTMLButtonElement)) {
        return { error: 'missing-delete-menu' };
      }
      deleteMenu.click();
      await nextFrame();
      remove = document.querySelector('[data-comment-thread-delete-entry="seed-comment"]');
    }
    if (!remove) {
      return { error: 'missing-delete' };
    }
    const editedVisible = (document.body.textContent || '').includes('Edited comment from script');
    remove.click();
    await nextFrame();
    const confirmDelete = document.querySelector('[data-share-modal-action="comment-delete-confirm"]');
    if (!(confirmDelete instanceof HTMLButtonElement)) {
      return { error: 'missing-delete-confirmation' };
    }
    confirmDelete.click();
    let deleted = false;
    for (let attempt = 0; attempt < 12; attempt += 1) {
      await nextFrame();
      deleted = !document.querySelector('.comment-pin[data-comment-id="seed-comment"]');
      if (deleted) break;
    }
    return {
      editedVisible,
      deleted,
      activeCommentId: window.__figmaViewerDebug?.state?.activeCommentId || null,
      commentIds: (window.__figmaViewerDebug?.state?.comments || []).map((comment) => comment.id),
    };
  })()`);

  if (commentResult?.error) {
    throw new Error(`Comment verification failed for ${path.basename(figPath)}: ${commentResult.error}`);
  }
  if (!commentResult.editedVisible) {
    throw new Error(`Edited comment text did not render for ${path.basename(figPath)}.`);
  }
  if (!commentResult.deleted) {
    throw new Error(`Comment deletion did not persist for ${path.basename(figPath)}: ${JSON.stringify(commentResult)}`);
  }

  await session.evaluate(`(() => {
    const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));
    const setProgress = (label) => {
      window.__localToolsE2eProgress = String(label || '');
    };
    const pointer = (type, x, y, pointerId, buttons, target) => {
      const event = new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        composed: true,
        pointerId,
        pointerType: 'mouse',
        clientX: x,
        clientY: y,
        button: 0,
        buttons,
      });
      target.dispatchEvent(event);
      return event;
    };
    const clickElement = async (selector) => {
      const element = document.querySelector(selector);
      if (!(element instanceof HTMLElement)) {
        throw new Error(\`Missing element: \${selector}\`);
      }
      element.click();
      await nextFrame();
      return element;
    };
    const fullState = () => window.__figmaViewerDebug?.state;
    const toolbarState = () => {
      const state = fullState();
      return state ? {
        activeTool: state.activeTool,
        activeMoveTool: state.activeMoveTool,
        activeFrameTool: state.activeFrameTool,
        activeShape: state.activeShape,
        activePenTool: state.activePenTool,
        toolbarMenuOpen: state.toolbarMenuOpen,
        localObjects: state.localObjects.length,
        comments: state.comments.length,
      } : null;
    };
    const clientPoint = (worldX, worldY) => window.__viewerDebug?.clientPointFromWorld?.(worldX, worldY);
    const viewport = document.getElementById('viewport');
    const stage = document.getElementById('scene-stage');
    if (!viewport || !stage) {
      return { error: 'missing-viewport' };
    }
    const worldBaseX = ${Math.round(page.bounds.x + 460)};
    const worldBaseY = ${Math.round(page.bounds.y + 420)};
    const emptyWorldX = ${Math.round(page.bounds.x - 120)};
    const emptyWorldY = ${Math.round(page.bounds.y - 120)};
    const dragDraft = async (toolSelector, startOffset, endOffset, pointerId) => {
      await clickElement(toolSelector);
      const start = clientPoint(worldBaseX + startOffset.x, worldBaseY + startOffset.y);
      const end = clientPoint(worldBaseX + endOffset.x, worldBaseY + endOffset.y);
      if (!start || !end) {
        throw new Error('Missing projected draft points');
      }
      pointer('pointerdown', start.clientX, start.clientY, pointerId, 1, viewport);
      await nextFrame();
      pointer('pointermove', end.clientX, end.clientY, pointerId, 1, document);
      await nextFrame();
      pointer('pointerup', end.clientX, end.clientY, pointerId, 0, document);
      await nextFrame();
      return toolbarState();
    };
    const stageClick = async (worldX, worldY, pointerId) => {
      const point = clientPoint(worldX, worldY);
      if (!point) {
        throw new Error('Missing projected stage point');
      }
      pointer('pointerdown', point.clientX, point.clientY, pointerId, 1, stage);
      await nextFrame();
      pointer('pointerup', point.clientX, point.clientY, pointerId, 0, document);
      await nextFrame();
      stage.dispatchEvent(new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        composed: true,
        clientX: point.clientX,
        clientY: point.clientY,
        button: 0,
      }));
      await nextFrame();
      return point;
    };

    const result = {
      moveTools: [],
      frameTools: [],
      shapeTools: [],
      penTools: [],
      textCreated: false,
      commentCreated: false,
      actionsMenuOpened: false,
      actionsActiveToolPreserved: false,
      imageChooserRequested: false,
      imageChooserNoUpload: false,
      nativeDocumentKinds: [],
      localObjectKinds: [],
    };
    const initialLocalObjectIds = new Set(fullState().localObjects.map((item) => item?.id).filter(Boolean));
    const initialDocumentNodeIds = new Set(Array.from(window.__figmaViewerDebug?.nodeById?.keys?.() || []));
    const quickImageFileInput = document.getElementById('quick-image-file-input');
    let imageChooserRequestCount = 0;
    if (quickImageFileInput instanceof HTMLInputElement) {
      quickImageFileInput.addEventListener('click', (event) => {
        imageChooserRequestCount += 1;
        event.preventDefault();
      });
    }

    window.__localToolsE2eToolbarProbe = {
      result,
      async selectMoveTool(value) {
        setProgress(\`toolbar menus: move/\${value}\`);
        await clickElement('[data-quick-toolbar-action=\"toggle-menu\"][data-toolbar-menu-name=\"move-tools\"]');
        await clickElement(\`[data-toolbar-group-item=\"move\"][data-toolbar-item-value=\"\${value}\"]\`);
        result.moveTools.push(toolbarState());
        return toolbarState();
      },
      async selectFrameTool(value) {
        setProgress(\`toolbar menus: frame/\${value}\`);
        await clickElement('[data-quick-toolbar-action=\"toggle-menu\"][data-toolbar-menu-name=\"region-tools\"]');
        await clickElement(\`[data-toolbar-group-item=\"frame\"][data-toolbar-item-value=\"\${value}\"]\`);
        result.frameTools.push(toolbarState());
        return toolbarState();
      },
      async selectShapeTool(value) {
        setProgress(\`toolbar menus: shape/\${value}\`);
        await clickElement('#quick-shape-toggle');
        await clickElement(\`[data-toolbar-group-item=\"shape\"][data-toolbar-item-value=\"\${value}\"]\`);
        result.shapeTools.push(toolbarState());
        return toolbarState();
      },
      async selectPenTool(value) {
        setProgress(\`toolbar menus: pen/\${value}\`);
        await clickElement('[data-quick-toolbar-action=\"toggle-menu\"][data-toolbar-menu-name=\"creation-tools\"]');
        await clickElement(\`[data-toolbar-group-item=\"pen\"][data-toolbar-item-value=\"\${value}\"]\`);
        result.penTools.push(toolbarState());
        return toolbarState();
      },
      async drawFrameKind(kind, startOffset, endOffset, pointerId) {
        setProgress(\`draw \${kind}\`);
        if (kind !== 'frame') {
          await clickElement('[data-quick-toolbar-action=\"toggle-menu\"][data-toolbar-menu-name=\"region-tools\"]');
          await clickElement(\`[data-toolbar-group-item=\"frame\"][data-toolbar-item-value=\"\${kind}\"]\`);
        }
        await dragDraft('[data-quick-tool=\"frame\"]', startOffset, endOffset, pointerId);
        return toolbarState();
      },
      async drawShapeKind(kind, startOffset, endOffset, pointerId) {
        setProgress(\`draw \${kind}\`);
        await clickElement('#quick-shape-toggle');
        await clickElement(\`[data-toolbar-group-item=\"shape\"][data-toolbar-item-value=\"\${kind}\"]\`);
        await dragDraft('[data-quick-tool=\"shape\"]', startOffset, endOffset, pointerId);
        return toolbarState();
      },
      async verifyImageChooserRequest() {
        if (!(quickImageFileInput instanceof HTMLInputElement)) {
          throw new Error('Missing image chooser input');
        }
        const beforeLocalObjectIds = new Set(fullState().localObjects.map((item) => item?.id).filter(Boolean));
        const beforeDocumentNodeIds = new Set(Array.from(window.__figmaViewerDebug?.nodeById?.keys?.() || []));
        const pendingImageCountBefore = fullState().pendingImagePlacements?.length || 0;
        const chooserRequestCountBefore = imageChooserRequestCount;
        setProgress('image chooser request');
        await clickElement('#quick-shape-toggle');
        await clickElement('[data-toolbar-group-item=\"shape\"][data-toolbar-item-value=\"image\"]');
        await nextFrame();
        const nextLocalObjects = fullState().localObjects;
        const nextDocumentNodeIds = Array.from(window.__figmaViewerDebug?.nodeById?.keys?.() || []);
        result.imageChooserRequested = imageChooserRequestCount > chooserRequestCountBefore;
        result.imageChooserNoUpload = (
          (quickImageFileInput.files?.length || 0) === 0
          && (fullState().pendingImagePlacements?.length || 0) === pendingImageCountBefore
          && nextLocalObjects.length === beforeLocalObjectIds.size
          && nextLocalObjects.every((item) => !item?.id || beforeLocalObjectIds.has(item.id))
          && nextDocumentNodeIds.length === beforeDocumentNodeIds.size
          && nextDocumentNodeIds.every((nodeId) => beforeDocumentNodeIds.has(nodeId))
        );
        return {
          requested: result.imageChooserRequested,
          noUpload: result.imageChooserNoUpload,
        };
      },
      async createText() {
        setProgress('text tool create');
        await clickElement('[data-quick-tool=\"text\"]');
        fullState().suppressSceneClick = false;
        await stageClick(emptyWorldX, emptyWorldY, 51);
        const textInput = document.querySelector('[data-local-text-editor-input=\"true\"]');
        if (textInput instanceof HTMLTextAreaElement) {
          textInput.value = 'Toolbar text';
          textInput.dispatchEvent(new Event('input', { bubbles: true }));
          document.body.dispatchEvent(new PointerEvent('pointerdown', {
            bubbles: true,
            cancelable: true,
            composed: true,
            pointerId: 53,
            pointerType: 'mouse',
            clientX: 12,
            clientY: 12,
            button: 0,
            buttons: 1,
          }));
          await nextFrame();
          result.textCreated = Array.from(window.__figmaViewerDebug?.nodeById?.values?.() || [])
            .some((node) => node?.type === 'TEXT' && node.text === 'Toolbar text');
        }
        return result.textCreated;
      },
      async createComment() {
        setProgress('comment tool create');
        await clickElement('[data-quick-tool=\"comment\"]');
        fullState().suppressSceneClick = false;
        await stageClick(worldBaseX + 190, worldBaseY + 420, 52);
        const commentInput = document.querySelector('[data-comment-compose-input=\"true\"]');
        if (commentInput instanceof HTMLTextAreaElement) {
          commentInput.value = 'Toolbar comment';
          commentInput.dispatchEvent(new Event('input', { bubbles: true }));
          const submit = document.querySelector('[data-comment-compose-action=\"submit\"]');
          if (submit instanceof HTMLButtonElement) {
            submit.click();
            await nextFrame();
          }
          result.commentCreated = fullState().comments.some((item) => item.text === 'Toolbar comment');
        }
        return result.commentCreated;
      },
      async activateActionsMenu() {
        const before = toolbarState();
        setProgress('actions menu');
        await clickElement('[data-quick-tool=\"actions\"]');
        const after = toolbarState();
        const actionsMenu = document.querySelector('[data-toolbar-menu=\"actions\"]');
        result.actionsMenuOpened = after?.toolbarMenuOpen === 'actions' && actionsMenu?.hidden === false;
        result.actionsActiveToolPreserved = !!before && after?.activeTool === before.activeTool;
        return {
          menuOpened: result.actionsMenuOpened,
          activeToolPreserved: result.actionsActiveToolPreserved,
          activeToolBefore: before?.activeTool || '',
          activeToolAfter: after?.activeTool || '',
        };
      },
      finish() {
        setProgress('done');
        result.nativeDocumentKinds = Array.from(window.__figmaViewerDebug?.nodeById?.values?.() || [])
          .filter((node) => node?.id && !initialDocumentNodeIds.has(node.id))
          .map((node) => String(node.nativeToolKind || '').toLowerCase())
          .filter(Boolean);
        result.localObjectKinds = fullState().localObjects
          .filter((item) => item?.id && !initialLocalObjectIds.has(item.id))
          .map((item) => item.kind);
        return result;
      },
    };
    setProgress('toolbar probe ready');
    return true;
  })()`);

  const runToolbarStep = async (label, expression, timeoutMs = 30000) => {
    try {
      return await session.evaluate(expression, timeoutMs);
    } catch (error) {
      const progress = await session.evaluate(`window.__localToolsE2eProgress || ''`, 5000).catch(() => "");
      throw new Error(`Quick toolbar verification failed for ${path.basename(figPath)} during ${label} at "${progress || "unknown"}": ${error.message}`);
    }
  };

  for (const value of ['hand', 'scale', 'move']) {
    await runToolbarStep(
      `move/${value}`,
      `window.__localToolsE2eToolbarProbe.selectMoveTool(${JSON.stringify(value)})`,
    );
  }
  for (const value of ['section', 'slice', 'frame']) {
    await runToolbarStep(
      `frame/${value}`,
      `window.__localToolsE2eToolbarProbe.selectFrameTool(${JSON.stringify(value)})`,
    );
  }
  for (const value of ['line', 'arrow', 'ellipse', 'polygon', 'star', 'image', 'rectangle']) {
    await runToolbarStep(
      `shape/${value}`,
      `window.__localToolsE2eToolbarProbe.selectShapeTool(${JSON.stringify(value)})`,
    );
  }

  for (const value of ['pencil', 'pen']) {
    await runToolbarStep(
      `pen/${value}`,
      `window.__localToolsE2eToolbarProbe.selectPenTool(${JSON.stringify(value)})`,
    );
  }

  await runToolbarStep(
    "draw frame",
    `window.__localToolsE2eToolbarProbe.drawFrameKind('frame', { x: 0, y: 0 }, { x: 120, y: 90 }, 41)`,
  );
  await runToolbarStep(
    "draw section",
    `window.__localToolsE2eToolbarProbe.drawFrameKind('section', { x: 150, y: 0 }, { x: 270, y: 90 }, 42)`,
  );
  await runToolbarStep(
    "draw slice",
    `window.__localToolsE2eToolbarProbe.drawFrameKind('slice', { x: 300, y: 0 }, { x: 390, y: 70 }, 43)`,
  );
  await runToolbarStep(
    "draw rectangle",
    `window.__localToolsE2eToolbarProbe.drawShapeKind('rectangle', { x: 0, y: 130 }, { x: 110, y: 220 }, 44)`,
  );
  await runToolbarStep(
    "draw line",
    `window.__localToolsE2eToolbarProbe.drawShapeKind('line', { x: 150, y: 130 }, { x: 260, y: 220 }, 45)`,
  );
  await runToolbarStep(
    "draw arrow",
    `window.__localToolsE2eToolbarProbe.drawShapeKind('arrow', { x: 300, y: 130 }, { x: 410, y: 220 }, 46)`,
  );
  await runToolbarStep(
    "draw ellipse",
    `window.__localToolsE2eToolbarProbe.drawShapeKind('ellipse', { x: 0, y: 260 }, { x: 110, y: 360 }, 47)`,
  );
  await runToolbarStep(
    "draw polygon",
    `window.__localToolsE2eToolbarProbe.drawShapeKind('polygon', { x: 150, y: 260 }, { x: 260, y: 360 }, 48)`,
  );
  await runToolbarStep(
    "draw star",
    `window.__localToolsE2eToolbarProbe.drawShapeKind('star', { x: 300, y: 260 }, { x: 410, y: 360 }, 49)`,
  );
  await runToolbarStep(
    "image chooser request",
    `window.__localToolsE2eToolbarProbe.verifyImageChooserRequest()`,
  );
  await runToolbarStep(
    "text tool create",
    `window.__localToolsE2eToolbarProbe.createText()`,
  );
  await runToolbarStep(
    "comment tool create",
    `window.__localToolsE2eToolbarProbe.createComment()`,
  );
  await runToolbarStep(
    "actions menu",
    `window.__localToolsE2eToolbarProbe.activateActionsMenu()`,
  );

  const toolbarResult = await runToolbarStep(
    "finish",
    `window.__localToolsE2eToolbarProbe.finish()`,
  );

  if (toolbarResult?.error) {
    throw new Error(`Quick toolbar verification failed for ${path.basename(figPath)}: ${toolbarResult.error}`);
  }
  const nativeDocumentKinds = toolbarResult.nativeDocumentKinds || [];
  const localObjectKinds = toolbarResult.localObjectKinds || [];
  const createdKinds = [...new Set([...nativeDocumentKinds, ...localObjectKinds])];
  const expectedNativeDocumentKinds = ['frame', 'section', 'rectangle', 'line', 'arrow', 'ellipse', 'polygon', 'star'];
  for (const kind of expectedNativeDocumentKinds) {
    if (!nativeDocumentKinds.includes(kind)) {
      throw new Error(`Quick toolbar verification did not create a native ${kind} document node for ${path.basename(figPath)}: ${JSON.stringify(toolbarResult)}`);
    }
  }
  for (const kind of ['slice']) {
    if (!localObjectKinds.includes(kind)) {
      throw new Error(`Quick toolbar verification did not create a ${kind} overlay for ${path.basename(figPath)}: ${JSON.stringify(toolbarResult)}`);
    }
  }
  if (!toolbarResult.imageChooserRequested) {
    throw new Error(`Image shape did not request the file chooser for ${path.basename(figPath)}.`);
  }
  if (!toolbarResult.imageChooserNoUpload) {
    throw new Error(`Image chooser mutated the scene without a selected file for ${path.basename(figPath)}.`);
  }
  if (!toolbarResult.textCreated) {
    throw new Error(`Text tool did not commit a text annotation for ${path.basename(figPath)}.`);
  }
  if (!toolbarResult.commentCreated) {
    throw new Error(`Comment tool did not create a comment through the composer for ${path.basename(figPath)}.`);
  }
  if (!toolbarResult.actionsMenuOpened) {
    throw new Error(`Actions menu did not open for ${path.basename(figPath)}.`);
  }
  if (!toolbarResult.actionsActiveToolPreserved) {
    throw new Error(`Actions menu replaced the current active tool for ${path.basename(figPath)}.`);
  }
  if (!toolbarResult.moveTools.every((entry) => entry?.activeTool === 'move')) {
    throw new Error(`Move tool menu did not keep the primary move tool active for ${path.basename(figPath)}.`);
  }
  if (!toolbarResult.frameTools.some((entry) => entry?.activeFrameTool === 'section') || !toolbarResult.frameTools.some((entry) => entry?.activeFrameTool === 'slice')) {
    throw new Error(`Frame tool submenu did not switch section/slice states for ${path.basename(figPath)}.`);
  }
  if (!toolbarResult.shapeTools.some((entry) => entry?.activeShape === 'star')) {
    throw new Error(`Shape tool submenu did not traverse the nested shape options for ${path.basename(figPath)}.`);
  }
  if (!toolbarResult.penTools.some((entry) => entry?.activePenTool === 'pencil')) {
    throw new Error(`Pen tool submenu did not switch to pencil for ${path.basename(figPath)}.`);
  }

  await session.navigate(conversion.viewerUrl);
  const expectedLocalObjectCount = 1 + localObjectKinds.length;
  const expectedCommentCount = toolbarResult.commentCreated ? 1 : 0;
  const restoredStatusAfterReload = await session.waitFor(
    `(() => {
      const debugState = window.__figmaViewerDebug?.state;
      const el = document.getElementById('quick-scene-status');
      if (!debugState || !el) {
        return '';
      }
      const matchesCounts = debugState.localObjects.length === ${expectedLocalObjectCount} && debugState.comments.length === ${expectedCommentCount};
      return matchesCounts ? el.textContent.trim() : '';
    })()`,
    `Reload did not restore the expected local scene counts for ${path.basename(figPath)}.`,
  );
  let visualStateAfterReload;
  try {
    visualStateAfterReload = await session.waitFor(
      `(() => {
        const skeleton = document.getElementById('viewer-loading-skeleton');
        const style = skeleton ? getComputedStyle(skeleton) : null;
        const ready = document.body.classList.contains('viewer-ready');
        const skeletonHidden = !skeleton || skeleton.hidden || style?.visibility === 'hidden' || Number(style?.opacity) === 0;
        return ready && skeletonHidden ? { ready, skeletonHidden } : null;
      })()`,
      `Reload did not settle to a visible viewer for ${path.basename(figPath)}.`,
      NAVIGATION_TIMEOUT_MS,
    );
  } catch (error) {
    const visualDebug = await session.evaluate(`(() => {
      const skeleton = document.getElementById('viewer-loading-skeleton');
      const style = skeleton ? getComputedStyle(skeleton) : null;
      return {
        bodyClasses: document.body.className,
        skeleton: skeleton ? {
          hidden: skeleton.hidden,
          ariaLabel: skeleton.getAttribute('aria-label'),
          ariaHidden: skeleton.getAttribute('aria-hidden'),
          opacity: style?.opacity || '',
          visibility: style?.visibility || '',
          dataset: { ...skeleton.dataset },
        } : null,
        reveal: window.FigmaViewerApp?.getDocumentRevealDebug?.() || null,
        pageFirstVisit: window.FigmaViewerApp?.getPageFirstVisitLoadingDebug?.() || null,
      };
    })()`).catch(() => null);
    throw new Error(`${error.message}; debug=${JSON.stringify(visualDebug)}`);
  }

  const pageNodeById = new Map(
    (manifest.nodes || []).filter((node) => node?.id).map((node) => [node.id, node]),
  );
  const reloadPageId = await session.evaluate(
    `window.__figmaViewerDebug?.state?.pageId || ''`,
  );
  const reloadPage = (manifest.pages || []).find((candidate) => candidate?.id === reloadPageId)
    || page;
  const pageFirstVisitBefore = await session.evaluate(
    `window.FigmaViewerApp?.getPageFirstVisitLoadingDebug?.() || null`,
  );
  const readyPageIds = new Set(pageFirstVisitBefore?.readyPageIds || []);
  const alternatePage = (manifest.pages || []).find((candidate) => (
    candidate?.id
    && candidate.id !== reloadPage.id
    && !readyPageIds.has(candidate.id)
    && pageNodeById.get(candidate.id)?.visible !== false
  )) || null;
  if (requirePageSwitch && !alternatePage) {
    throw new Error(`Page-switch verification requires a second visible page for ${path.basename(figPath)}.`);
  }
  let pageSwitchLifecycle = null;
  if (alternatePage) {
    await session.evaluate(`(() => {
      if (window.__figmaViewerDebug?.state?.showRulers !== true) {
        document.body.dispatchEvent(new KeyboardEvent('keydown', {
          bubbles: true,
          cancelable: true,
          composed: true,
          key: 'R',
          code: 'KeyR',
          shiftKey: true,
        }));
      }
      return window.__figmaViewerDebug?.state?.showRulers === true;
    })()`);
    await session.waitFor(
      `window.__figmaViewerDebug?.state?.showRulers === true`,
      `Rulers did not become active before page-switch verification for ${path.basename(figPath)}.`,
    );
    const switchStarted = await session.evaluate(`(async () => {
      const button = document.querySelector('.page-button[data-page-id=${JSON.stringify(alternatePage.id)}]');
      if (!(button instanceof HTMLButtonElement)) return { error: 'missing-target-page' };
      const sample = (label) => {
        const viewport = document.getElementById('viewport');
        return {
          label,
          now: performance.now(),
          activePageId: window.__figmaViewerDebug?.state?.pageId || '',
          settling: viewport?.classList.contains('is-page-switch-settling') || false,
          rulerInset: viewport?.classList.contains('is-page-switch-ruler-inset') || false,
          ariaBusy: viewport?.getAttribute('aria-busy') || '',
          readiness: window.FigmaViewerApp?.getPageFirstVisitLoadingDebug?.() || null,
        };
      };
      const samples = [sample('before-click')];
      button.click();
      samples.push(sample('after-click'));
      await Promise.resolve();
      samples.push(sample('after-microtask'));
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const viewport = document.getElementById('viewport');
      samples.push(sample('after-animation-frame'));
      return {
        activePageId: window.__figmaViewerDebug?.state?.pageId || '',
        settling: viewport?.classList.contains('is-page-switch-settling') || false,
        rulerInset: viewport?.classList.contains('is-page-switch-ruler-inset') || false,
        ariaBusy: viewport?.getAttribute('aria-busy') || '',
        showRulers: window.__figmaViewerDebug?.state?.showRulers === true,
        hash: location.hash,
        samples,
      };
    })()`);
    if (
      switchStarted?.error
      || switchStarted.activePageId !== alternatePage.id
      || !switchStarted.settling
      || !switchStarted.rulerInset
      || switchStarted.ariaBusy !== 'true'
      || !switchStarted.showRulers
    ) {
      throw new Error(`Ruler page-switch cover did not start correctly for ${path.basename(figPath)}: ${JSON.stringify({ reloadPageId: reloadPage.id, targetPageId: alternatePage.id, pageFirstVisitBefore, switchStarted })}`);
    }
    const switched = await session.waitFor(
      `(() => {
        const viewport = document.getElementById('viewport');
        const activePage = document.querySelector('.page-button[aria-current="page"]')?.dataset.pageId || '';
        const reveal = window.FigmaViewerApp?.getDocumentRevealDebug?.() || null;
        const settled = !viewport?.classList.contains('is-page-switch-settling')
          && !viewport?.classList.contains('is-page-switch-ruler-inset')
          && viewport?.getAttribute('aria-busy') === 'false';
        return window.__figmaViewerDebug?.state?.pageId === ${JSON.stringify(alternatePage.id)}
          && activePage === ${JSON.stringify(alternatePage.id)}
          && settled
          && reveal?.visualReady === true
          ? { activePage, settled, visualReady: true, hash: location.hash }
          : null;
      })()`,
      `Ruler page-switch cover did not settle for ${path.basename(figPath)}.`,
      NAVIGATION_TIMEOUT_MS,
    );
    const cachedReturn = await session.evaluate(`(async () => {
      const button = document.querySelector('.page-button[data-page-id=${JSON.stringify(reloadPage.id)}]');
      if (!(button instanceof HTMLButtonElement)) return { error: 'missing-return-page' };
      button.click();
      await Promise.resolve();
      const viewport = document.getElementById('viewport');
      return {
        activePageId: window.__figmaViewerDebug?.state?.pageId || '',
        settling: viewport?.classList.contains('is-page-switch-settling') || false,
        rulerInset: viewport?.classList.contains('is-page-switch-ruler-inset') || false,
        ariaBusy: viewport?.getAttribute('aria-busy') || '',
        hash: location.hash,
      };
    })()`);
    if (
      cachedReturn?.error
      || cachedReturn.activePageId !== reloadPage.id
      || cachedReturn.settling
      || cachedReturn.rulerInset
      || cachedReturn.ariaBusy !== 'false'
    ) {
      throw new Error(`Cached page revisit replayed the ruler loading cover for ${path.basename(figPath)}: ${JSON.stringify(cachedReturn)}`);
    }
    pageSwitchLifecycle = {
      sourcePageId: reloadPage.id,
      targetPageId: alternatePage.id,
      pageFirstVisitBefore,
      switchStarted,
      switched,
      cachedReturn,
    };
  }

  let screenshotPath = "";
  if (screenshotDir) {
    fs.mkdirSync(screenshotDir, { recursive: true });
    screenshotPath = path.join(
      screenshotDir,
      `${path.basename(figPath, path.extname(figPath))}-viewer-local-tools.png`,
    );
    await session.captureScreenshot(screenshotPath);
  }

  return {
    file: path.basename(figPath),
    jobId: conversion.jobId,
    initialStatus,
    visualStateBeforeInteractions,
    dragStatusDuringMove: dragResult.during,
    dragStatusAfterSave: dragResult.after,
    pathChanged: true,
    commentEdited: true,
    commentDeleted: true,
    quickToolbarVerified: true,
    quickToolbarCreatedKinds: createdKinds,
    quickToolbarNativeDocumentKinds: nativeDocumentKinds,
    quickToolbarLocalObjectKinds: localObjectKinds,
    restoredStatusAfterReload,
    visualStateAfterReload,
    pageSwitchLifecycle,
    screenshotPath,
  };
}

async function main() {
  if (typeof fetch !== "function" || typeof FormData !== "function" || typeof Blob !== "function") {
    throw new Error("This script requires a Node.js runtime with fetch, FormData, and Blob support.");
  }
  if (typeof WebSocket !== "function") {
    throw new Error("This script requires a Node.js runtime with WebSocket support.");
  }

  const options = parseArgs(process.argv.slice(2));
  for (const figPath of options.figPaths) {
    if (!fs.existsSync(figPath)) {
      throw new Error(`Missing .fig file: ${figPath}`);
    }
  }

  const serverPort = await getFreePort(options.host);
  const cdpPort = await getFreePort(options.host);
  const baseUrl = `http://${options.host}:${serverPort}`;

  let converterHandle = null;
  let chromeHandle = null;
  let chromeProfileDir = "";
  let session = null;

  try {
    converterHandle = await startConverterApp(options.host, serverPort);
    const chrome = await startChrome(options.host, options.chromeBinary, cdpPort, baseUrl);
    chromeHandle = chrome.handle;
    chromeProfileDir = chrome.profileDir;
    session = await CdpSession.open(options.host, cdpPort);
    await session.send("Page.navigate", { url: `${baseUrl}/login/` });
    await waitFor(async () => {
      try {
        return await session.evaluate(
          `document.location.origin === ${JSON.stringify(baseUrl)} && document.readyState === 'complete'`,
        );
      } catch (error) {
        if (/Inspected target navigated or closed|Cannot find context with specified id/i.test(error.message)) {
          return false;
        }
        throw error;
      }
    }, "The local origin did not settle before auth seeding.", NAVIGATION_TIMEOUT_MS);
    await seedViewerAuth(session);

    const results = [];
    for (const figPath of options.figPaths) {
      const result = await runScenario(
        session,
        baseUrl,
        figPath,
        options.screenshotDir,
        options.requirePageSwitch,
      );
      results.push(result);
      console.log(
        `${result.file}: ok (job=${result.jobId}, initial="${result.initialStatus}", reload="${result.restoredStatusAfterReload}")`,
      );
      if (result.screenshotPath) {
        console.log(`  screenshot: ${result.screenshotPath}`);
      }
      if (options.screenshotDir) {
        const evidencePath = path.join(
          options.screenshotDir,
          `${path.basename(figPath, path.extname(figPath))}-viewer-local-tools.json`,
        );
        fs.writeFileSync(evidencePath, `${JSON.stringify(result, null, 2)}\n`);
        console.log(`  evidence: ${evidencePath}`);
      }
    }

    console.log("Viewer local-tools E2E checks passed.");
    return results;
  } finally {
    if (session) {
      await session.close();
    }
    await stopTracked(chromeHandle, chromeProfileDir);
    await stopTracked(converterHandle);
  }
}

main()
  .then(() => {
    process.exit(0);
  })
  .catch((error) => {
    console.error(error.stack || String(error));
    process.exit(1);
  });
