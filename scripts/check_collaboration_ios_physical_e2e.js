#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");
const { execFileSync, spawn } = require("node:child_process");
const { Builder, Button, Origin } = require("selenium-webdriver");
const { Pointer } = require("selenium-webdriver/lib/input");
const safari = require("selenium-webdriver/safari");
const { chromium } = require("playwright");

const ROOT = path.resolve(__dirname, "..");
const API_BASE = process.env.FIGMA_API_BASE || "http://127.0.0.1:8080";
const VIEWER_BASE = process.env.FIGMA_VIEWER_BASE || "http://127.0.0.1:8123";
const SAFARIDRIVER_BIN = process.env.SAFARIDRIVER_BIN || "/usr/bin/safaridriver";
const CHROME_BIN = process.env.CHROME_BIN
  || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PASSWORD = process.env.FIGMA_QA_PASSWORD || "TestPass123!";
const ACCOUNT_A = process.env.FIGMA_QA_ACCOUNT_A || "qa01-130951@example.local";
const ACCOUNT_B = process.env.FIGMA_QA_ACCOUNT_B || "qa02-130951@example.local";
const ARTIFACT_DIR = path.resolve(
  process.env.FIGMA_QA_ARTIFACT_DIR
    || path.join(ROOT, "trash", "collaboration-audit", "ios-physical"),
);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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

function deviceFingerprint(value) {
  return `sha256:${crypto.createHash("sha256").update(value).digest("hex").slice(0, 16)}`;
}

function discoverPhysicalIphone() {
  const requested = String(process.env.FIGMA_QA_IOS_DEVICE_UDID || "").trim();
  const lines = execFileSync("xcrun", ["xctrace", "list", "devices"], { encoding: "utf8" }).split(/\r?\n/);
  let inDevices = false;
  const devices = [];
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (/^== Devices ==$/i.test(line)) { inDevices = true; continue; }
    if (/^== Simulators ==$/i.test(line)) { inDevices = false; continue; }
    if (!inDevices || !/\biPhone\b/i.test(line)) continue;
    const match = /^(.*?)\s+\(([^()]*)\)\s+\(([0-9a-f-]{8,})\)$/i.exec(line);
    if (match) devices.push({ name: match[1], osVersion: match[2], udid: match[3] });
  }
  const device = requested ? devices.find((entry) => entry.udid === requested) : devices[0];
  assert.ok(device, requested ? `physical iPhone ${requested} was not found` : "no connected physical iPhone found");
  return device;
}

function discoverIphoneUsbAddress() {
  const explicit = String(process.env.FIGMA_QA_IOS_BRIDGE_HOST || "").trim();
  if (explicit) return explicit;
  const services = execFileSync("networksetup", ["-listallnetworkservices"], { encoding: "utf8" })
    .split(/\r?\n/)
    .map((line) => line.replace(/^\*/, "").trim())
    .filter((line) => /iPhone USB/i.test(line));
  for (const service of services) {
    const info = execFileSync("networksetup", ["-getinfo", service], { encoding: "utf8" });
    const match = /^IP address:\s*(\d+\.\d+\.\d+\.\d+)$/m.exec(info);
    if (match && match[1] !== "none") return match[1];
  }
  throw new Error("no routable iPhone USB host address was found; set FIGMA_QA_IOS_BRIDGE_HOST");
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

function createTcpProxy(listenHost, port, targetHost = "127.0.0.1", targetPort = port) {
  let server = null;
  const sockets = new Set();
  return {
    async start() {
      if (server) return;
      server = net.createServer((client) => {
        sockets.add(client);
        const upstream = net.connect(targetPort, targetHost);
        sockets.add(upstream);
        client.pipe(upstream);
        upstream.pipe(client);
        const release = () => {
          sockets.delete(client);
          sockets.delete(upstream);
          client.destroy();
          upstream.destroy();
        };
        client.on("error", release);
        upstream.on("error", release);
        client.on("close", release);
        upstream.on("close", release);
      });
      await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, listenHost, resolve);
      });
    },
    async stop() {
      for (const socket of sockets) socket.destroy();
      sockets.clear();
      const current = server;
      server = null;
      if (current) await new Promise((resolve) => current.close(resolve));
    },
  };
}

function createApiProxy(listenHost, externalOrigin) {
  let server = null;
  const sockets = new Set();
  return {
    async start() {
      if (server) return;
      server = http.createServer((request, response) => {
        const headers = { ...request.headers };
        headers.host = "127.0.0.1:8080";
        if (headers.origin) headers.origin = "http://127.0.0.1:8123";
        const upstream = http.request({
          host: "127.0.0.1",
          port: 8080,
          method: request.method,
          path: request.url,
          headers,
        }, (upstreamResponse) => {
          const responseHeaders = { ...upstreamResponse.headers };
          if (responseHeaders["access-control-allow-origin"]) {
            responseHeaders["access-control-allow-origin"] = externalOrigin;
          }
          response.writeHead(upstreamResponse.statusCode || 502, responseHeaders);
          upstreamResponse.pipe(response);
        });
        upstream.on("error", (error) => {
          if (!response.headersSent) response.writeHead(502, { "content-type": "text/plain" });
          response.end(error.message);
        });
        request.pipe(upstream);
      });
      server.on("connection", (socket) => {
        sockets.add(socket);
        socket.on("close", () => sockets.delete(socket));
      });
      await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(8080, listenHost, resolve);
      });
    },
    async stop() {
      for (const socket of sockets) socket.destroy();
      sockets.clear();
      const current = server;
      server = null;
      if (current) await new Promise((resolve) => current.close(resolve));
    },
  };
}

function createViewerProxy(listenHost, requestLog) {
  let server = null;
  const sockets = new Set();
  return {
    async start() {
      if (server) return;
      server = http.createServer((request, response) => {
        const entry = { method: request.method, path: request.url, status: null };
        requestLog.push(entry);
        const headers = { ...request.headers, host: "127.0.0.1:8123", connection: "close" };
        const upstream = http.request({
          host: "127.0.0.1",
          port: 8123,
          method: request.method,
          path: request.url,
          headers,
        }, (upstreamResponse) => {
          entry.status = upstreamResponse.statusCode || 0;
          const responseHeaders = { ...upstreamResponse.headers, connection: "close" };
          delete responseHeaders["keep-alive"];
          response.writeHead(upstreamResponse.statusCode || 502, responseHeaders);
          upstreamResponse.pipe(response);
        });
        upstream.on("error", (error) => {
          entry.error = error.message;
          if (!response.headersSent) response.writeHead(502, { "content-type": "text/plain", connection: "close" });
          response.end(error.message);
        });
        request.pipe(upstream);
      });
      server.on("connection", (socket) => {
        sockets.add(socket);
        socket.on("close", () => sockets.delete(socket));
      });
      await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(8123, listenHost, resolve);
      });
    },
    async stop() {
      for (const socket of sockets) socket.destroy();
      sockets.clear();
      const current = server;
      server = null;
      if (current) await new Promise((resolve) => current.close(resolve));
    },
  };
}

async function createBridge(host) {
  const externalOrigin = `http://${host}:8123`;
  const requestLog = [];
  const viewer = createViewerProxy(host, requestLog);
  const apiProxy = createApiProxy(host, externalOrigin);
  const realtime = createTcpProxy(host, 8081);
  await viewer.start();
  await apiProxy.start();
  await realtime.start();
  return {
    viewerBase: externalOrigin,
    realtime,
    requestLog,
    async stop() {
      await realtime.stop();
      await apiProxy.stop();
      await viewer.stop();
    },
  };
}

async function startSafariDriver() {
  const port = await reservePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const output = [];
  const child = spawn(SAFARIDRIVER_BIN, ["-p", String(port)], { stdio: ["ignore", "pipe", "pipe"] });
  child.stdout.on("data", (chunk) => output.push(String(chunk)));
  child.stderr.on("data", (chunk) => output.push(String(chunk)));
  await waitFor(async () => {
    if (child.exitCode !== null) throw new Error(`safaridriver exited ${child.exitCode}: ${output.join("")}`);
    const response = await fetch(`${baseUrl}/status`).catch(() => null);
    const body = response?.ok ? await response.json().catch(() => null) : null;
    return body?.value?.ready === true;
  }, "safaridriver did not become ready", 10_000);
  return { child, baseUrl, output };
}

async function stopChild(child) {
  if (!child || child.exitCode !== null) return;
  child.kill("SIGTERM");
  await Promise.race([new Promise((resolve) => child.once("exit", resolve)), wait(2_000)]);
  if (child.exitCode === null) child.kill("SIGKILL");
}

async function launchPhysicalSafari(serviceUrl, device) {
  let lastError = null;
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    execFileSync("xcrun", [
      "devicectl", "manage", "pair", "--device", device.udid, "--timeout", "30",
    ], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    await wait(750 * attempt);
    const options = new safari.Options();
    options.set("platformName", "iOS");
    options.set("safari:useSimulator", false);
    options.set("safari:deviceType", "iPhone");
    options.set("safari:deviceName", device.name);
    options.set("safari:deviceUDID", device.udid);
    // Physical Safari can keep a navigation command pending after the document
    // is already interactive. Navigation is verified explicitly below.
    options.set("pageLoadStrategy", "none");
    try {
      const driver = await new Builder().usingServer(serviceUrl).forBrowser("safari").setSafariOptions(options).build();
      await driver.manage().setTimeouts({ implicit: 0, pageLoad: 30_000, script: 30_000 });
      return driver;
    } catch (error) {
      lastError = error;
      await wait(1_000 * attempt);
    }
  }
  throw lastError || new Error("physical Safari session could not be created");
}

async function iosSnapshot(driver) {
  return driver.executeScript(`
    const viewport = document.getElementById('viewport')?.getBoundingClientRect();
    const state = window.__viewerDebug?.getStateSnapshot?.();
    return {
      url: location.href,
      userAgent: navigator.userAgent,
      platform: navigator.platform,
      maxTouchPoints: navigator.maxTouchPoints,
      devicePixelRatio: devicePixelRatio,
      innerWidth: innerWidth,
      innerHeight: innerHeight,
      bodyClass: document.body.className,
      appClass: document.querySelector('.app')?.className || '',
      sidebarDisplay: getComputedStyle(document.querySelector('.sidebar')).display,
      inspectorDisplay: getComputedStyle(document.querySelector('.inspector')).display,
      viewportRect: viewport ? { x: viewport.x, y: viewport.y, width: viewport.width, height: viewport.height } : null,
      camera: state?.viewport || null,
      pageId: state?.pageId || null,
      selectedId: state?.selectedId || null,
      session: window.FigmaViewerSessionAccess || null,
      connectionState: window.FigmaViewerRealtime?.connectionState || null,
      viewers: window.FigmaViewerRealtime?.viewers || [],
    };
  `);
}

async function saveScreenshot(driver, filename) {
  const outputPath = path.join(ARTIFACT_DIR, filename);
  fs.writeFileSync(outputPath, Buffer.from(await driver.takeScreenshot(), "base64"));
  return outputPath;
}

async function navigatePhysicalSafari(driver, url, label) {
  // SafariDriver can wait indefinitely for a physical-device navigation even
  // after DOMContentLoaded. Schedule the navigation from the current page and
  // prove the destination through subsequent script probes instead.
  await driver.executeScript(`
    window.setTimeout(() => window.location.assign(arguments[0]), 25);
    return true;
  `, url);
  const expected = new URL(url);
  const deadline = Date.now() + 60_000;
  let lastState = null;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      lastState = await driver.executeScript(`
        return {
          href: location.href,
          origin: location.origin,
          readyState: document.readyState,
          title: document.title,
          bodyClass: document.body?.className || '',
          bodyText: (document.body?.innerText || '').slice(0, 500),
          authPresent: !!localStorage.getItem('figma.auth'),
        };
      `);
      if (
        lastState.origin === expected.origin
        && lastState.href.startsWith(url)
        && lastState.readyState !== "loading"
      ) {
        return lastState;
      }
    } catch (error) {
      lastError = error;
    }
    await wait(125);
  }
  fs.writeFileSync(
    path.join(ARTIFACT_DIR, "navigation-debug.json"),
    `${JSON.stringify({ label, expected: url, lastState, lastError: lastError?.message || null }, null, 2)}\n`,
  );
  throw new Error(`${label} did not navigate: ${JSON.stringify(lastState)}`);
}

async function nativeTouchPan(driver, center) {
  const finger = new Pointer("physical-ios-pan", Pointer.Type.TOUCH);
  const actions = driver.actions({ async: true });
  actions.insert(
    finger,
    finger.move({ origin: Origin.VIEWPORT, x: center.x, y: center.y, duration: 0 }),
    finger.press(Button.LEFT, 6, 6, 1),
    finger.move({ origin: Origin.VIEWPORT, x: center.x + 64, y: center.y + 36, duration: 350, width: 6, height: 6, pressure: 1 }),
    finger.release(Button.LEFT),
  );
  await actions.perform();
  await actions.clear().catch(() => {});
}

async function main() {
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
  const startedAt = Date.now();
  const device = discoverPhysicalIphone();
  const bridgeHost = discoverIphoneUsbAddress();
  const tokensA = await login(ACCOUNT_A);
  const tokensB = await login(ACCOUNT_B);
  const meA = (await api("/v1/me", { token: tokensA.access_token })).body;
  const meB = (await api("/v1/me", { token: tokensB.access_token })).body;
  const evidence = {
    schemaVersion: 1,
    qualificationBoundary: "Physical iPhone Safari collaboration coverage over an authorized cabled device.",
    startedAt: new Date(startedAt).toISOString(),
    device: {
      platform: "ios",
      physical: true,
      deviceId: deviceFingerprint(device.udid),
      deviceFamily: "iPhone",
      osVersion: device.osVersion,
    },
    bridge: { transport: "iPhone USB network", identifiersRecorded: false },
    accounts: [ACCOUNT_A, ACCOUNT_B],
    actions: ["presence", "create", "update", "delete", "reconnect"],
    checks: {},
  };
  let workspaceId = "";
  let documentId = "";
  let desktopBrowser = null;
  let desktopContext = null;
  let desktopPage = null;
  let bridge = null;
  let safariService = null;
  let driver = null;

  try {
    const workspace = (await api("/v1/workspaces", {
      method: "POST", token: tokensA.access_token,
      body: { name: `Physical iOS collaboration ${new Date().toISOString()}` },
    })).body;
    workspaceId = workspace.id;
    await api(`/v1/workspaces/${workspaceId}/members`, {
      method: "POST", token: tokensA.access_token, body: { user_id: meB.id, role: "editor" },
    });
    const document = (await api("/v1/documents", {
      method: "POST", token: tokensA.access_token,
      body: { workspace_id: workspaceId, project_id: null, name: "Physical iOS collaboration", draft: false, kind: "design" },
    })).body;
    documentId = document.id;
    evidence.fixture = { workspaceId, documentId };

    desktopBrowser = await chromium.launch({
      headless: true, executablePath: CHROME_BIN, args: ["--disable-background-timer-throttling"],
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

    bridge = await createBridge(bridgeHost);
    safariService = await startSafariDriver();
    driver = await launchPhysicalSafari(safariService.baseUrl, device);
    const capabilities = await driver.getCapabilities();
    evidence.capabilities = Object.fromEntries(Array.from(capabilities.keys(), (key) => [key, capabilities.get(key)]));
    if (evidence.capabilities["safari:deviceUDID"]) {
      evidence.capabilities["safari:deviceUDID"] = deviceFingerprint(device.udid);
    }
    if (evidence.capabilities["safari:deviceName"]) {
      evidence.capabilities["safari:deviceName"] = "physical iPhone";
    }
    assert.equal(String(evidence.capabilities.platformName).toLowerCase(), "ios");
    assert.equal(evidence.capabilities["safari:useSimulator"], false);
    evidence.checks.physicalIosSession = true;

    await navigatePhysicalSafari(driver, `${bridge.viewerBase}/login/`, "physical iPhone login page");
    await driver.executeScript("localStorage.setItem('figma.auth', arguments[0]);", JSON.stringify(authRecord(tokensA)));
    assert.equal(await driver.executeScript("return !!localStorage.getItem('figma.auth');"), true);
    await navigatePhysicalSafari(driver, `${bridge.viewerBase}/design/?doc=${documentId}`, "physical iPhone viewer");
    await waitFor(() => driver.executeScript(`
      return window.FigmaViewerRealtime?.isReady?.() === true
        && document.body.classList.contains('viewer-ready');
    `), "physical iPhone viewer did not become ready", 60_000);

    const initial = await iosSnapshot(driver);
    evidence.initial = initial;
    await saveScreenshot(driver, "physical-document-loaded.png");
    assert.match(initial.userAgent, /iPhone/i);
    assert.ok(initial.maxTouchPoints > 0);
    assert.match(initial.bodyClass, /viewer-mobile-touch/);
    assert.equal(initial.sidebarDisplay, "none");
    assert.equal(initial.inspectorDisplay, "none");
    assert.equal(initial.session?.role, "owner");
    assert.equal(initial.session?.mode, "view");
    assert.equal(initial.session?.reason, "mobile_touch");
    assert.equal(initial.session?.canEdit, false);
    evidence.checks.nativeMobileShell = true;

    await desktopPage.mouse.move(620, 420);
    await waitFor(() => driver.executeScript(
      "return window.FigmaViewerRealtime?.viewers?.some((viewer) => viewer.user_id === arguments[0]) === true;",
      meB.id,
    ), "iPhone did not receive desktop presence");
    await waitFor(() => desktopPage.evaluate((userId) => (
      window.FigmaViewerRealtime?.viewers?.some((viewer) => viewer.user_id === userId)
    ), meA.id), "desktop did not receive iPhone presence");
    evidence.checks.mutualPresence = true;

    const frame = await desktopPage.evaluate(() => window.__figmaViewerDebug?.createNativeFrameForTest?.({
      viewportXRatio: 0.52, viewportYRatio: 0.42, width: 24, height: 24,
    }) || null);
    assert.ok(frame?.id);
    const created = await waitFor(() => driver.executeScript(
      "return window.__viewerDebug?.getNodeSummary?.(arguments[0]) || null;",
      frame.id,
    ), "iPhone did not receive peer create");
    evidence.sharedFrame = { id: frame.id, created };
    evidence.checks.peerCreateConvergence = true;

    const center = await driver.executeScript(`
      const rect = document.getElementById('scene-stage')?.getBoundingClientRect();
      return { x: Math.round(rect.left + rect.width * 0.55), y: Math.round(rect.top + rect.height * 0.42) };
    `);
    const beforePan = (await iosSnapshot(driver)).camera;
    await nativeTouchPan(driver, center);
    const afterPan = await waitFor(async () => {
      const camera = (await iosSnapshot(driver)).camera;
      return Math.abs(camera.panX - beforePan.panX) > 20 && Math.abs(camera.panY - beforePan.panY) > 10 ? camera : null;
    }, "physical iPhone touch did not pan the canvas", 20_000);
    evidence.nativeTouchPan = { before: beforePan, after: afterPan, input: "SafariDriver W3C touch pointer on physical iPhone" };
    evidence.checks.nativeTouchPan = true;

    await bridge.realtime.stop();
    await waitFor(() => driver.executeScript(
      "return window.FigmaViewerRealtime?.connectionState !== 'connected';",
    ), "iPhone viewer did not enter reconnect state", 20_000);
    const desktopBeforeMove = await desktopPage.evaluate((nodeId) => window.__viewerDebug?.getNodeSummary?.(nodeId), frame.id);
    await desktopPage.evaluate((nodeId) => {
      window.__figmaViewerDebug?.selectNode?.(nodeId, { render: false });
      window.__figmaViewerDebug?.nudgeSelectedNodeForTest?.(48, 24);
    }, frame.id);
    await bridge.realtime.start();
    const moved = await waitFor(() => driver.executeScript(`
      const node = window.__viewerDebug?.getNodeSummary?.(arguments[0]);
      return node && node.x >= arguments[1] + 47.9 && node.y >= arguments[2] + 23.9 ? node : null;
    `, frame.id, desktopBeforeMove.x, desktopBeforeMove.y), "iPhone did not catch up after reconnect", 60_000);
    await waitFor(() => driver.executeScript(
      "return window.FigmaViewerRealtime?.connectionState === 'connected';",
    ), "iPhone realtime did not reconnect", 60_000);
    evidence.sharedFrame.moved = moved;
    evidence.checks.peerUpdateConvergence = true;
    evidence.checks.reconnectCatchup = true;

    await desktopPage.keyboard.press("Delete");
    await waitFor(() => driver.executeScript(
      "return window.__viewerDebug?.getNodeSummary?.(arguments[0]) == null;",
      frame.id,
    ), "iPhone did not receive peer delete");
    evidence.checks.peerDeleteConvergence = true;
    await saveScreenshot(driver, "physical-after-peer-delete.png");

    evidence.finishedAt = new Date().toISOString();
    evidence.elapsedMs = Date.now() - startedAt;
    evidence.result = "passed";
    fs.writeFileSync(path.join(ARTIFACT_DIR, "result.json"), `${JSON.stringify(evidence, null, 2)}\n`);
    console.log(JSON.stringify(evidence, null, 2));
  } finally {
    if (bridge && evidence.result !== "passed") {
      fs.writeFileSync(
        path.join(ARTIFACT_DIR, "bridge-debug.json"),
        `${JSON.stringify({ viewerRequests: bridge.requestLog }, null, 2)}\n`,
      );
    }
    if (driver) await driver.quit().catch(() => {});
    if (safariService) await stopChild(safariService.child);
    if (bridge) await bridge.stop().catch(() => {});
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
