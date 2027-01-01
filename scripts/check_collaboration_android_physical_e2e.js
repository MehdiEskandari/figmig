#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { chromium } = require("playwright");

const ROOT = path.resolve(__dirname, "..");
const API_BASE = process.env.FIGMA_API_BASE || "http://127.0.0.1:8080";
const VIEWER_BASE = process.env.FIGMA_VIEWER_BASE || "http://127.0.0.1:8123";
const PASSWORD = process.env.FIGMA_QA_PASSWORD || "TestPass123!";
const ACCOUNT_A = process.env.FIGMA_QA_ACCOUNT_A || "qa01-130951@example.local";
const ACCOUNT_B = process.env.FIGMA_QA_ACCOUNT_B || "qa02-130951@example.local";
const CHROME_BIN = process.env.CHROME_BIN
  || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const ARTIFACT_DIR = path.resolve(
  process.env.FIGMA_QA_ARTIFACT_DIR
    || path.join(ROOT, "trash", "collaboration-audit", "android-physical"),
);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function adb(serial, args, options = {}) {
  return execFileSync("adb", ["-s", serial, ...args], {
    encoding: options.binary ? null : "utf8",
    maxBuffer: 16 * 1024 * 1024,
    ...options,
  });
}

function discoverAndroidDevice() {
  const requested = String(process.env.FIGMA_QA_ANDROID_DEVICE_ID || "").trim();
  const lines = execFileSync("adb", ["devices", "-l"], { encoding: "utf8" }).split(/\r?\n/);
  const devices = lines.map((line) => {
    const match = /^(\S+)\s+device\s+(.*)$/.exec(line.trim());
    if (!match || /^emulator-/i.test(match[1])) return null;
    const fields = Object.fromEntries(
      match[2].split(/\s+/).map((part) => part.split(/:(.*)/s).slice(0, 2)).filter((part) => part.length === 2),
    );
    return { serial: match[1], model: fields.model || "Android", product: fields.product || "" };
  }).filter(Boolean);
  const device = requested
    ? devices.find((entry) => entry.serial === requested)
    : devices[0];
  assert.ok(device, requested ? `physical Android ${requested} is not authorized` : "no authorized physical Android device found");
  return device;
}

async function api(pathname, options = {}) {
  const response = await fetch(`${API_BASE}${pathname}`, {
    method: options.method || "GET",
    headers: {
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
      ...(options.body ? { "content-type": "application/json" } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const text = await response.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  if (!response.ok && !options.allowFailure) {
    throw new Error(`${options.method || "GET"} ${pathname} -> ${response.status}: ${text}`);
  }
  return { response, body };
}

async function login(email) {
  const { body } = await api("/v1/auth/password", {
    method: "POST",
    body: { email, password: PASSWORD },
  });
  assert.equal(typeof body?.access_token, "string", `missing token for ${email}`);
  return body;
}

function authRecord(tokens) {
  return {
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
    expires_at: Date.now() + Math.max(Number(tokens.expires_in) || 900, 60) * 1000,
  };
}

async function waitFor(check, message, timeoutMs = 45_000) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await wait(125);
  }
  throw new Error(`${message}${lastError ? `: ${lastError.message}` : ""}`);
}

async function reservePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = address && typeof address === "object" ? address.port : 0;
      server.close((error) => (error ? reject(error) : resolve(port)));
    });
  });
}

function deviceFingerprint(serial) {
  return `sha256:${crypto.createHash("sha256").update(serial).digest("hex").slice(0, 16)}`;
}

function readScreenSize(serial) {
  const output = adb(serial, ["shell", "wm", "size"]);
  const match = /Physical size:\s*(\d+)x(\d+)/.exec(output) || /(\d+)x(\d+)/.exec(output);
  assert.ok(match, `could not read Android screen size: ${output}`);
  return { width: Number(match[1]), height: Number(match[2]) };
}

async function saveNativeScreenshot(serial, filename) {
  const output = adb(serial, ["exec-out", "screencap", "-p"], { binary: true });
  const outputPath = path.join(ARTIFACT_DIR, filename);
  fs.writeFileSync(outputPath, output);
  return outputPath;
}

async function deviceSnapshot(page) {
  return page.evaluate(() => {
    const viewport = document.getElementById("viewport")?.getBoundingClientRect();
    const state = window.__viewerDebug?.getStateSnapshot?.();
    return {
      url: location.href,
      userAgent: navigator.userAgent,
      platform: navigator.platform,
      maxTouchPoints: navigator.maxTouchPoints,
      devicePixelRatio: window.devicePixelRatio,
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      bodyClass: document.body.className,
      appClass: document.querySelector(".app")?.className || "",
      sidebarDisplay: getComputedStyle(document.querySelector(".sidebar")).display,
      inspectorDisplay: getComputedStyle(document.querySelector(".inspector")).display,
      viewportRect: viewport ? { x: viewport.x, y: viewport.y, width: viewport.width, height: viewport.height } : null,
      camera: state?.viewport || null,
      pageId: state?.pageId || null,
      selectedId: state?.selectedId || null,
      session: window.FigmaViewerSessionAccess || null,
      connectionState: window.FigmaViewerRealtime?.connectionState || null,
      viewers: window.FigmaViewerRealtime?.viewers || [],
    };
  });
}

async function main() {
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
  const startedAt = Date.now();
  const device = discoverAndroidDevice();
  const model = adb(device.serial, ["shell", "getprop", "ro.product.model"]).trim() || device.model;
  const osVersion = adb(device.serial, ["shell", "getprop", "ro.build.version.release"]).trim();
  const chromeVersion = adb(device.serial, ["shell", "dumpsys", "package", "com.android.chrome"])
    .match(/versionName=([^\s]+)/)?.[1] || "unknown";
  const screen = readScreenSize(device.serial);
  const tokensA = await login(ACCOUNT_A);
  const tokensB = await login(ACCOUNT_B);
  const meA = (await api("/v1/me", { token: tokensA.access_token })).body;
  const meB = (await api("/v1/me", { token: tokensB.access_token })).body;
  const evidence = {
    schemaVersion: 1,
    qualificationBoundary: "Physical Android Chrome collaboration coverage over an authorized USB device.",
    startedAt: new Date(startedAt).toISOString(),
    device: {
      platform: "android",
      physical: true,
      deviceId: deviceFingerprint(device.serial),
      model,
      osVersion,
      chromeVersion,
      screen,
    },
    accounts: [ACCOUNT_A, ACCOUNT_B],
    actions: ["presence", "create", "update", "delete", "reconnect"],
    checks: {},
  };
  let workspaceId = "";
  let documentId = "";
  let desktopBrowser = null;
  let desktopContext = null;
  let desktopPage = null;
  let deviceBrowser = null;
  let devicePage = null;
  let deviceCdp = null;
  let forwardedPort = 0;

  try {
    const workspace = (await api("/v1/workspaces", {
      method: "POST",
      token: tokensA.access_token,
      body: { name: `Physical Android collaboration ${new Date().toISOString()}` },
    })).body;
    workspaceId = workspace.id;
    await api(`/v1/workspaces/${workspaceId}/members`, {
      method: "POST",
      token: tokensA.access_token,
      body: { user_id: meB.id, role: "editor" },
    });
    const document = (await api("/v1/documents", {
      method: "POST",
      token: tokensA.access_token,
      body: { workspace_id: workspaceId, project_id: null, name: "Physical Android collaboration", draft: false, kind: "design" },
    })).body;
    documentId = document.id;
    evidence.fixture = { workspaceId, documentId };

    desktopBrowser = await chromium.launch({
      headless: true,
      executablePath: CHROME_BIN,
      args: ["--disable-background-timer-throttling"],
    });
    desktopContext = await desktopBrowser.newContext({ viewport: { width: 1440, height: 960 } });
    await desktopContext.addInitScript(({ origin, auth }) => {
      if (location.origin === origin) localStorage.setItem("figma.auth", JSON.stringify(auth));
    }, { origin: new URL(VIEWER_BASE).origin, auth: authRecord(tokensB) });
    desktopPage = await desktopContext.newPage();
    await desktopPage.goto(`${VIEWER_BASE}/design/?doc=${documentId}`, { waitUntil: "domcontentloaded", timeout: 30_000 });
    await waitFor(() => desktopPage.evaluate(() => (
      window.FigmaViewerRealtime?.isReady?.() === true && document.body.classList.contains("viewer-ready")
    )), "desktop collaborator did not become ready");

    for (const port of [8123, 8080, 8081]) adb(device.serial, ["reverse", `tcp:${port}`, `tcp:${port}`]);
    adb(device.serial, ["shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", `${VIEWER_BASE}/login/`, "com.android.chrome"]);
    const socket = await waitFor(() => {
      const output = adb(device.serial, ["shell", "cat", "/proc/net/unix"]);
      return output.match(/@(\S*chrome_devtools_remote\S*)/)?.[1] || null;
    }, "Chrome DevTools socket did not appear");
    forwardedPort = await reservePort();
    adb(device.serial, ["forward", `tcp:${forwardedPort}`, `localabstract:${socket}`]);
    deviceBrowser = await chromium.connectOverCDP(`http://127.0.0.1:${forwardedPort}`);
    const deviceContext = deviceBrowser.contexts()[0];
    assert.ok(deviceContext, "physical Android Chrome did not expose a browser context");
    devicePage = await deviceContext.newPage();
    deviceCdp = await deviceContext.newCDPSession(devicePage);
    await devicePage.goto(`${VIEWER_BASE}/login/`, { waitUntil: "domcontentloaded", timeout: 30_000 });
    await devicePage.evaluate((auth) => localStorage.setItem("figma.auth", JSON.stringify(auth)), authRecord(tokensA));
    await devicePage.goto(`${VIEWER_BASE}/design/?doc=${documentId}`, { waitUntil: "domcontentloaded", timeout: 30_000 });
    await waitFor(() => devicePage.evaluate(() => (
      window.FigmaViewerRealtime?.isReady?.() === true && document.body.classList.contains("viewer-ready")
    )), "physical Android viewer did not become ready");

    const initial = await deviceSnapshot(devicePage);
    evidence.initial = initial;
    await saveNativeScreenshot(device.serial, "physical-document-loaded.png");
    assert.match(initial.userAgent, /Android/i);
    assert.ok(initial.maxTouchPoints > 0);
    assert.match(initial.bodyClass, /viewer-mobile-touch/);
    assert.equal(initial.sidebarDisplay, "none");
    assert.equal(initial.inspectorDisplay, "none");
    assert.equal(initial.session?.role, "owner");
    assert.equal(initial.session?.mode, "view");
    assert.equal(initial.session?.reason, "mobile_touch");
    assert.equal(initial.session?.canEdit, false);
    evidence.checks.physicalAndroidSession = true;
    evidence.checks.nativeMobileShell = true;

    await desktopPage.mouse.move(620, 420);
    await waitFor(() => devicePage.evaluate((userId) => (
      window.FigmaViewerRealtime?.viewers?.some((viewer) => viewer.user_id === userId)
    ), meB.id), "Android did not receive desktop presence");
    await waitFor(() => desktopPage.evaluate((userId) => (
      window.FigmaViewerRealtime?.viewers?.some((viewer) => viewer.user_id === userId)
    ), meA.id), "desktop did not receive Android presence");
    evidence.checks.mutualPresence = true;

    const frame = await desktopPage.evaluate(() => window.__figmaViewerDebug?.createNativeFrameForTest?.({
      viewportXRatio: 0.52, viewportYRatio: 0.42, width: 24, height: 24,
    }) || null);
    assert.ok(frame?.id);
    const created = await waitFor(() => devicePage.evaluate((nodeId) => (
      window.__viewerDebug?.getNodeSummary?.(nodeId) || null
    ), frame.id), "Android did not receive peer create");
    evidence.sharedFrame = { id: frame.id, created };
    evidence.checks.peerCreateConvergence = true;

    const beforePan = (await deviceSnapshot(devicePage)).camera;
    const start = { x: Math.round(screen.width * 0.52), y: Math.round(screen.height * 0.52) };
    const end = { x: start.x + Math.round(64 * initial.devicePixelRatio), y: start.y + Math.round(36 * initial.devicePixelRatio) };
    adb(device.serial, ["shell", "input", "swipe", String(start.x), String(start.y), String(end.x), String(end.y), "350"]);
    const afterPan = await waitFor(async () => {
      const camera = (await deviceSnapshot(devicePage)).camera;
      return Math.abs(camera.panX - beforePan.panX) > 15 && Math.abs(camera.panY - beforePan.panY) > 8 ? camera : null;
    }, "native Android swipe did not pan the canvas", 15_000);
    evidence.nativeTouchPan = { before: beforePan, after: afterPan, input: "adb shell input swipe (physical OS touch injection)" };
    evidence.checks.nativeTouchPan = true;

    await deviceCdp.send("Network.enable");
    await deviceCdp.send("Network.emulateNetworkConditions", {
      offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0,
    });
    await waitFor(() => devicePage.evaluate(() => (
      window.FigmaViewerRealtime?.connectionState !== "connected"
    )), "Android viewer did not enter reconnect state", 15_000);
    const desktopBeforeMove = await desktopPage.evaluate((nodeId) => window.__viewerDebug?.getNodeSummary?.(nodeId), frame.id);
    await desktopPage.evaluate((nodeId) => {
      window.__figmaViewerDebug?.selectNode?.(nodeId, { render: false });
      window.__figmaViewerDebug?.nudgeSelectedNodeForTest?.(48, 24);
    }, frame.id);
    await deviceCdp.send("Network.emulateNetworkConditions", {
      offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1,
    });
    const moved = await waitFor(() => devicePage.evaluate(({ nodeId, x, y }) => {
      const node = window.__viewerDebug?.getNodeSummary?.(nodeId);
      return node && node.x >= x + 47.9 && node.y >= y + 23.9 ? node : null;
    }, { nodeId: frame.id, x: desktopBeforeMove.x, y: desktopBeforeMove.y }), "Android did not catch up after reconnect", 45_000);
    await waitFor(() => devicePage.evaluate(() => window.FigmaViewerRealtime?.connectionState === "connected"), "Android realtime did not reconnect");
    evidence.sharedFrame.moved = moved;
    evidence.checks.peerUpdateConvergence = true;
    evidence.checks.reconnectCatchup = true;

    await desktopPage.keyboard.press("Delete");
    await waitFor(() => devicePage.evaluate((nodeId) => (
      window.__viewerDebug?.getNodeSummary?.(nodeId) == null
    ), frame.id), "Android did not receive peer delete");
    evidence.checks.peerDeleteConvergence = true;
    await saveNativeScreenshot(device.serial, "physical-after-peer-delete.png");

    evidence.finishedAt = new Date().toISOString();
    evidence.elapsedMs = Date.now() - startedAt;
    evidence.result = "passed";
    fs.writeFileSync(path.join(ARTIFACT_DIR, "result.json"), `${JSON.stringify(evidence, null, 2)}\n`);
    console.log(JSON.stringify(evidence, null, 2));
  } finally {
    if (deviceCdp) {
      await deviceCdp.send("Network.emulateNetworkConditions", {
        offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1,
      }).catch(() => {});
    }
    if (devicePage) await devicePage.close().catch(() => {});
    if (deviceBrowser) await deviceBrowser.close().catch(() => {});
    if (forwardedPort) {
      try { adb(device.serial, ["forward", "--remove", `tcp:${forwardedPort}`]); } catch {}
    }
    for (const port of [8123, 8080, 8081]) {
      try { adb(device.serial, ["reverse", "--remove", `tcp:${port}`]); } catch {}
    }
    if (desktopContext) await desktopContext.close().catch(() => {});
    if (desktopBrowser) await desktopBrowser.close().catch(() => {});
    if (documentId) {
      await api(`/v1/documents/${documentId}`, { method: "DELETE", token: tokensA.access_token, allowFailure: true }).catch(() => {});
      await api(`/v1/documents/${documentId}?purge=true`, { method: "DELETE", token: tokensA.access_token, allowFailure: true }).catch(() => {});
    }
    if (workspaceId) {
      await api(`/v1/workspaces/${workspaceId}`, { method: "DELETE", token: tokensA.access_token, allowFailure: true }).catch(() => {});
    }
  }
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error.stack || error);
    process.exit(1);
  },
);
