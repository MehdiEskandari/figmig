#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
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
const DEVICE_NAME = process.env.FIGMA_QA_IOS_SIMULATOR_NAME || "iPhone 17 Pro";
const DEVICE_UDID = process.env.FIGMA_QA_IOS_SIMULATOR_UDID || "";
const ARTIFACT_DIR = path.resolve(
  process.env.FIGMA_QA_ARTIFACT_DIR
    || path.join(ROOT, "trash", "collaboration-audit", "ios-simulator"),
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
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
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

async function waitFor(check, message, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await wait(100);
  }
  throw new Error(`${message}${lastError ? `: ${lastError.message}` : ""}`);
}

function discoverSimulator() {
  const raw = execFileSync("xcrun", ["simctl", "list", "devices", "available", "-j"], {
    encoding: "utf8",
  });
  const payload = JSON.parse(raw);
  const devices = Object.values(payload.devices || {}).flat();
  const matching = devices.filter((device) => (
    device?.isAvailable !== false
    && (!DEVICE_UDID || device.udid === DEVICE_UDID)
    && (DEVICE_UDID || device.name === DEVICE_NAME)
  ));
  const device = matching.find((entry) => entry.state === "Booted") || matching[0];
  assert.ok(
    device?.udid,
    `no available iOS simulator matched ${DEVICE_UDID || DEVICE_NAME}`,
  );
  return { name: device.name, udid: device.udid, state: device.state };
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

async function startSafariDriver() {
  const port = await reservePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const output = [];
  const child = spawn(SAFARIDRIVER_BIN, ["-p", String(port)], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", (chunk) => output.push(String(chunk)));
  child.stderr.on("data", (chunk) => output.push(String(chunk)));
  await waitFor(async () => {
    if (child.exitCode !== null) {
      throw new Error(`safaridriver exited ${child.exitCode}: ${output.join("")}`);
    }
    const response = await fetch(`${baseUrl}/status`).catch(() => null);
    if (!response?.ok) return false;
    const body = await response.json().catch(() => null);
    return body?.value?.ready === true;
  }, "safaridriver did not become ready", 10_000);
  return { child, baseUrl, output };
}

async function stopChild(child) {
  if (!child || child.exitCode !== null) return;
  child.kill("SIGTERM");
  await Promise.race([
    new Promise((resolve) => child.once("exit", resolve)),
    wait(2_000),
  ]);
  if (child.exitCode === null) child.kill("SIGKILL");
}

async function launchIosSafari(serviceUrl, device) {
  const options = new safari.Options();
  options.set("platformName", "iOS");
  options.set("safari:useSimulator", true);
  options.set("safari:deviceType", "iPhone");
  options.set("safari:deviceName", device.name);
  options.set("safari:deviceUDID", device.udid);
  options.set("pageLoadStrategy", "eager");
  const driver = await new Builder()
    .usingServer(serviceUrl)
    .forBrowser("safari")
    .setSafariOptions(options)
    .build();
  await driver.manage().setTimeouts({
    implicit: 0,
    pageLoad: 30_000,
    script: 30_000,
  });
  return driver;
}

async function createDesktopContext(browser, tokens) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 } });
  await context.addInitScript(({ origin, auth }) => {
    if (window.location.origin === origin) {
      window.localStorage.setItem("figma.auth", JSON.stringify(auth));
    }
  }, {
    origin: new URL(VIEWER_BASE).origin,
    auth: authRecord(tokens),
  });
  return context;
}

async function waitForIosViewer(driver, label = "iOS simulator viewer") {
  return waitFor(
    () => driver.executeScript(`
      return !!window.__viewerDebug
        && !!window.__figmaViewerDebug
        && window.FigmaViewerRealtime?.isReady?.() === true
        && document.body.classList.contains("viewer-ready");
    `),
    `${label} did not become ready`,
    45_000,
  );
}

async function iosSnapshot(driver) {
  return driver.executeScript(`
    const viewport = document.getElementById("viewport")?.getBoundingClientRect();
    const stage = document.getElementById("scene-stage")?.getBoundingClientRect();
    const state = window.__viewerDebug?.getStateSnapshot?.();
    const session = window.FigmaViewerSessionAccess || null;
    return {
      url: location.href,
      hash: location.hash,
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
      stageRect: stage ? { x: stage.x, y: stage.y, width: stage.width, height: stage.height } : null,
      camera: state?.viewport || null,
      pageId: state?.pageId || null,
      selectedId: state?.selectedId || null,
      session,
      connectionState: window.FigmaViewerRealtime?.connectionState || null,
      viewers: window.FigmaViewerRealtime?.viewers || [],
      viewportStorage: Object.fromEntries(
        Object.keys(window.sessionStorage)
          .filter((key) => key.startsWith('figma-viewer:viewport:'))
          .map((key) => [key, window.sessionStorage.getItem(key)]),
      ),
    };
  `);
}

async function saveIosScreenshot(driver, filename) {
  const base64 = await driver.takeScreenshot();
  const outputPath = path.join(ARTIFACT_DIR, filename);
  fs.writeFileSync(outputPath, Buffer.from(base64, "base64"));
  return outputPath;
}

async function nativeTouchPan(driver, center) {
  const finger = new Pointer("ios-pan-finger", Pointer.Type.TOUCH);
  const actions = driver.actions({ async: true });
  actions.insert(
    finger,
    finger.move({ origin: Origin.VIEWPORT, x: center.x, y: center.y, duration: 0 }),
    finger.press(Button.LEFT, 6, 6, 1),
    finger.move({
      origin: Origin.VIEWPORT,
      x: center.x + 64,
      y: center.y + 36,
      duration: 300,
      width: 6,
      height: 6,
      pressure: 1,
    }),
    finger.release(Button.LEFT),
  );
  await actions.perform();
  await actions.clear().catch(() => {});
}

async function nativeTouchPinch(driver, center) {
  const first = new Pointer("ios-pinch-first", Pointer.Type.TOUCH);
  const second = new Pointer("ios-pinch-second", Pointer.Type.TOUCH);
  const startFirst = { x: center.x - 42, y: center.y };
  const startSecond = { x: center.x + 42, y: center.y };
  const endFirst = { x: center.x - 78, y: center.y };
  const endSecond = { x: center.x + 78, y: center.y };
  const actions = driver.actions({ async: true });
  actions.insert(
    first,
    first.move({ origin: Origin.VIEWPORT, ...startFirst, duration: 0 }),
    first.press(Button.LEFT, 6, 6, 1),
    first.move({
      origin: Origin.VIEWPORT,
      ...endFirst,
      duration: 350,
      width: 6,
      height: 6,
      pressure: 1,
    }),
    first.release(Button.LEFT),
  );
  actions.insert(
    second,
    second.move({ origin: Origin.VIEWPORT, ...startSecond, duration: 0 }),
    second.press(Button.LEFT, 6, 6, 1),
    second.move({
      origin: Origin.VIEWPORT,
      ...endSecond,
      duration: 350,
      width: 6,
      height: 6,
      pressure: 1,
    }),
    second.release(Button.LEFT),
  );
  await actions.perform();
  await actions.clear().catch(() => {});
}

async function resetIosPointerTrace(driver) {
  await driver.executeScript(`
    window.__figmaIosPointerTrace = [];
    if (!window.__figmaIosPointerTraceInstalled) {
      window.__figmaIosPointerTraceInstalled = true;
      for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
        window.addEventListener(type, (event) => {
          window.__figmaIosPointerTrace.push({
            type: event.type,
            pointerId: event.pointerId,
            pointerType: event.pointerType,
            isPrimary: event.isPrimary,
            x: event.clientX,
            y: event.clientY,
            time: performance.now(),
          });
        }, true);
      }
    }
  `);
}

async function readIosPointerTrace(driver) {
  return driver.executeScript('return window.__figmaIosPointerTrace || [];');
}

async function syntheticTouchPinch(driver, center) {
  await driver.executeScript(`
    const viewport = document.getElementById('viewport');
    const center = arguments[0];
    const start = [
      { id: 1, x: center.x - 42, y: center.y },
      { id: 2, x: center.x + 42, y: center.y },
    ];
    const end = [
      { id: 1, x: center.x - 78, y: center.y },
      { id: 2, x: center.x + 78, y: center.y },
    ];
    const emit = (type, point) => viewport.dispatchEvent(new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      pointerType: 'touch',
      pointerId: point.id,
      isPrimary: point.id === 1,
      button: 0,
      buttons: type === 'pointerup' ? 0 : 1,
      clientX: point.x,
      clientY: point.y,
    }));
    emit('pointerdown', start[0]);
    emit('pointerdown', start[1]);
    emit('pointermove', end[0]);
    emit('pointermove', end[1]);
    emit('pointerup', end[1]);
    emit('pointerup', end[0]);
  `, center);
}

function cameraDistance(left, right) {
  return {
    scale: Math.abs(Number(left?.scale || 0) - Number(right?.scale || 0)),
    panX: Math.abs(Number(left?.panX || 0) - Number(right?.panX || 0)),
    panY: Math.abs(Number(left?.panY || 0) - Number(right?.panY || 0)),
  };
}

async function main() {
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
  const startedAt = Date.now();
  const device = discoverSimulator();
  const safariDriverVersion = execFileSync(SAFARIDRIVER_BIN, ["--version"], {
    encoding: "utf8",
  }).trim();
  const tokensA = await login(ACCOUNT_A);
  const tokensB = await login(ACCOUNT_B);
  const meA = (await api("/v1/me", { token: tokensA.access_token })).body;
  const meB = (await api("/v1/me", { token: tokensB.access_token })).body;
  const evidence = {
    schemaVersion: 1,
    qualificationBoundary: "Native iOS Simulator Safari coverage; not physical iOS hardware evidence.",
    startedAt: new Date(startedAt).toISOString(),
    safariDriverVersion,
    device: { name: device.name, udid: device.udid, initialState: device.state },
    accounts: [ACCOUNT_A, ACCOUNT_B],
    checks: {},
  };
  let workspaceId = "";
  let documentId = "";
  let browser = null;
  let desktopContext = null;
  let desktopPage = null;
  let safariService = null;
  let iosDriver = null;

  try {
    const workspace = (await api("/v1/workspaces", {
      method: "POST",
      token: tokensA.access_token,
      body: { name: `iOS Simulator collaboration ${new Date().toISOString()}` },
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
      body: {
        workspace_id: workspaceId,
        project_id: null,
        name: "Native iOS Simulator collaboration",
        draft: false,
        kind: "design",
      },
    })).body;
    documentId = document.id;
    evidence.fixture = { workspaceId, documentId };

    browser = await chromium.launch({
      headless: true,
      executablePath: CHROME_BIN,
      args: ["--disable-background-timer-throttling"],
    });
    desktopContext = await createDesktopContext(browser, tokensB);
    desktopPage = await desktopContext.newPage();
    await desktopPage.goto(`${VIEWER_BASE}/design/?doc=${documentId}`, {
      waitUntil: "domcontentloaded",
      timeout: 30_000,
    });
    await waitFor(
      () => desktopPage.evaluate(() => (
        !!window.__viewerDebug
        && !!window.__figmaViewerDebug
        && window.FigmaViewerRealtime?.isReady?.() === true
        && document.body.classList.contains("viewer-ready")
      )),
      "desktop collaborator did not become ready",
      45_000,
    );

    safariService = await startSafariDriver();
    iosDriver = await launchIosSafari(safariService.baseUrl, device);
    const capabilities = await iosDriver.getCapabilities();
    evidence.capabilities = Object.fromEntries(
      Array.from(capabilities.keys(), (key) => [key, capabilities.get(key)]),
    );
    assert.equal(String(evidence.capabilities.platformName).toLowerCase(), "ios");
    assert.equal(evidence.capabilities["safari:useSimulator"], true);
    assert.equal(evidence.capabilities["safari:deviceUDID"], device.udid);
    evidence.checks.realIosSimulatorSession = true;

    await iosDriver.get(`${VIEWER_BASE}/login/`);
    await iosDriver.executeScript(
      "window.localStorage.setItem('figma.auth', arguments[0]);",
      JSON.stringify(authRecord(tokensA)),
    );
    await iosDriver.get(`${VIEWER_BASE}/design/?doc=${documentId}`);
    await waitForIosViewer(iosDriver);
    const initial = await iosSnapshot(iosDriver);
    evidence.initial = initial;
    fs.writeFileSync(
      path.join(ARTIFACT_DIR, "initial-debug.json"),
      `${JSON.stringify(initial, null, 2)}\n`,
    );
    await saveIosScreenshot(iosDriver, "native-document-loaded.png");
    assert.match(initial.userAgent, /iPhone/i);
    assert.ok(initial.maxTouchPoints > 0, "iOS session did not expose touch points");
    assert.match(initial.bodyClass, /viewer-mobile-touch/);
    assert.equal(initial.sidebarDisplay, "none");
    assert.equal(initial.inspectorDisplay, "none");
    assert.equal(initial.connectionState, "connected");
    assert.equal(initial.session?.role, "owner");
    assert.equal(initial.session?.mode, "view");
    assert.equal(initial.session?.reason, "mobile_touch");
    assert.equal(initial.session?.canEdit, false);
    evidence.checks.nativeMobileShell = true;

    await desktopPage.mouse.move(620, 420);
    await waitFor(
      () => iosDriver.executeScript(
        "return window.FigmaViewerRealtime?.viewers?.some((viewer) => viewer.user_id === arguments[0]) === true;",
        meB.id,
      ),
      "iOS simulator did not receive desktop presence",
    );
    await waitFor(
      () => desktopPage.evaluate((userId) => (
        window.FigmaViewerRealtime?.viewers?.some((viewer) => viewer.user_id === userId)
      ), meA.id),
      "desktop collaborator did not receive iOS simulator presence",
    );
    evidence.checks.mutualPresence = true;

    const frame = await desktopPage.evaluate(() => (
      window.__figmaViewerDebug?.createNativeFrameForTest?.({
        viewportXRatio: 0.52,
        viewportYRatio: 0.42,
        width: 24,
        height: 24,
      }) || null
    ));
    assert.ok(frame?.id, "desktop collaborator did not create the shared frame");
    const iosCreated = await waitFor(
      () => iosDriver.executeScript(
        "return window.__viewerDebug?.getNodeSummary?.(arguments[0]) || null;",
        frame.id,
      ),
      "iOS simulator did not receive the shared frame",
    );
    evidence.sharedFrame = { id: frame.id, created: iosCreated };
    evidence.checks.peerCreateConvergence = true;

    const gestureCenter = await iosDriver.executeScript(`
      const rect = document.getElementById("scene-stage")?.getBoundingClientRect();
      return {
        x: Math.round(rect.left + rect.width * 0.55),
        y: Math.round(rect.top + rect.height * 0.38),
      };
    `);
    const beforePan = (await iosSnapshot(iosDriver)).camera;
    await resetIosPointerTrace(iosDriver);
    await nativeTouchPan(iosDriver, gestureCenter);
    const afterPan = await waitFor(async () => {
      const camera = (await iosSnapshot(iosDriver)).camera;
      return Math.abs(camera.panX - beforePan.panX) > 25
        && Math.abs(camera.panY - beforePan.panY) > 12
        ? camera
        : null;
    }, "native one-finger touch did not pan the iOS canvas");
    evidence.touchPan = {
      before: beforePan,
      after: afterPan,
      deltaX: afterPan.panX - beforePan.panX,
      deltaY: afterPan.panY - beforePan.panY,
      input: "SafariDriver W3C touch pointer",
      pointerTrace: await readIosPointerTrace(iosDriver),
    };
    evidence.checks.nativeTouchPan = true;

    await resetIosPointerTrace(iosDriver);
    await nativeTouchPinch(iosDriver, gestureCenter);
    await wait(500);
    const pinchDebug = {
      before: afterPan,
      after: (await iosSnapshot(iosDriver)).camera,
      pointerTrace: await readIosPointerTrace(iosDriver),
    };
    fs.writeFileSync(
      path.join(ARTIFACT_DIR, 'pinch-debug.json'),
      `${JSON.stringify(pinchDebug, null, 2)}\n`,
    );
    let pinchInput = 'two concurrent SafariDriver W3C touch pointers';
    let afterPinch = await (async () => {
      const camera = (await iosSnapshot(iosDriver)).camera;
      return camera.scale > afterPan.scale * 1.2 ? camera : null;
    })();
    const nativePointerIds = new Set(
      pinchDebug.pointerTrace
        .filter((event) => event.pointerType === 'touch')
        .map((event) => event.pointerId),
    );
    const nativeDownCount = pinchDebug.pointerTrace.filter((event) => event.type === 'pointerdown').length;
    if (!afterPinch) {
      evidence.safariDriverMultiTouch = {
        supported: false,
        observedPointerIds: nativePointerIds.size,
        observedPointerDowns: nativeDownCount,
        reason: 'SafariDriver serialized the two W3C touch sources into one pointer stream.',
      };
      const syntheticBefore = (await iosSnapshot(iosDriver)).camera;
      await syntheticTouchPinch(iosDriver, gestureCenter);
      afterPinch = await waitFor(async () => {
        const camera = (await iosSnapshot(iosDriver)).camera;
        return camera.scale > syntheticBefore.scale * 1.2 ? camera : null;
      }, "iOS WebKit did not handle the two-pointer pinch fallback");
      pinchInput = 'in-page two-pointer fallback after SafariDriver serialized native sources';
      evidence.checks.safariDriverMultiTouchCapabilityRecorded = true;
    } else {
      evidence.safariDriverMultiTouch = {
        supported: nativePointerIds.size >= 2 && nativeDownCount >= 2,
        observedPointerIds: nativePointerIds.size,
        observedPointerDowns: nativeDownCount,
      };
      evidence.checks.nativeTouchPinch = true;
    }
    evidence.touchPinch = {
      beforeScale: afterPan.scale,
      afterScale: afterPinch.scale,
      input: pinchInput,
    };
    evidence.checks.iosWebKitPinchHandling = true;

    await iosDriver.executeScript(`
      window.__figmaViewerDebug?.selectNode?.(arguments[0], {
        center: false,
        scroll: false,
        render: true,
      });
    `, frame.id);
    await waitFor(
      () => iosDriver.executeScript(
        "return window.__viewerDebug?.getStateSnapshot?.().selectedId === arguments[0];",
        frame.id,
      ),
      "iOS simulator did not select the shared frame before refresh",
    );
    await wait(900);
    const beforeRefresh = await iosSnapshot(iosDriver);
    await saveIosScreenshot(iosDriver, "native-selected-before-refresh.png");
    const reloadMarker = `ios-reload-${Date.now()}`;
    await iosDriver.executeScript(`
      window.__figmaIosReloadMarker = arguments[0];
      window.setTimeout(() => window.location.reload(), 25);
      return true;
    `, reloadMarker);
    await waitFor(
      () => iosDriver.executeScript(
        'return window.__figmaIosReloadMarker !== arguments[0];',
        reloadMarker,
      ),
      'iOS simulator page did not begin the scheduled reload',
      15_000,
    );
    await waitForIosViewer(iosDriver, "refreshed iOS simulator viewer");
    const afterRefresh = await waitFor(async () => {
      const snapshot = await iosSnapshot(iosDriver);
      return snapshot.selectedId === frame.id ? snapshot : null;
    }, "iOS simulator did not restore selected-layer state after refresh", 45_000);
    const refreshDrift = cameraDistance(beforeRefresh.camera, afterRefresh.camera);
    fs.writeFileSync(
      path.join(ARTIFACT_DIR, 'selection-refresh-debug.json'),
      `${JSON.stringify({ beforeRefresh, afterRefresh, refreshDrift }, null, 2)}\n`,
    );
    assert.ok(refreshDrift.scale <= 0.005, `refresh changed scale by ${refreshDrift.scale}`);
    assert.ok(refreshDrift.panX <= 1, `refresh changed panX by ${refreshDrift.panX}`);
    assert.ok(refreshDrift.panY <= 1, `refresh changed panY by ${refreshDrift.panY}`);
    assert.ok(afterRefresh.camera.scale < 10, "refresh zoomed to the selected 24px frame");
    evidence.selectionRefresh = {
      nodeId: frame.id,
      nodeSize: { width: 24, height: 24 },
      before: beforeRefresh.camera,
      after: afterRefresh.camera,
      drift: refreshDrift,
    };
    evidence.checks.selectedLayerRefreshPreservesCamera = true;
    await saveIosScreenshot(iosDriver, "native-selected-after-refresh.png");

    const desktopBeforeMove = await desktopPage.evaluate((nodeId) => (
      window.__viewerDebug?.getNodeSummary?.(nodeId) || null
    ), frame.id);
    await desktopPage.evaluate((nodeId) => {
      window.__figmaViewerDebug?.selectNode?.(nodeId, { render: false });
      window.__figmaViewerDebug?.nudgeSelectedNodeForTest?.(48, 24);
    }, frame.id);
    const iosMoved = await waitFor(
      () => iosDriver.executeScript(`
        const node = window.__viewerDebug?.getNodeSummary?.(arguments[0]);
        return node && node.x >= arguments[1] + 47.9 && node.y >= arguments[2] + 23.9
          ? node
          : null;
      `, frame.id, desktopBeforeMove.x, desktopBeforeMove.y),
      "iOS simulator did not receive the peer frame update",
    );
    evidence.sharedFrame.moved = iosMoved;
    evidence.checks.peerUpdateConvergence = true;

    await desktopPage.keyboard.press("Delete");
    await waitFor(
      () => iosDriver.executeScript(
        "return window.__viewerDebug?.getNodeSummary?.(arguments[0]) == null;",
        frame.id,
      ),
      "iOS simulator did not receive the peer frame deletion",
    );
    const deletion = await waitFor(async () => {
      const snapshot = await iosSnapshot(iosDriver);
      const hash = await iosDriver.executeScript(
        "return Object.fromEntries(new URLSearchParams(location.hash.replace(/^#/, '')));",
      );
      return snapshot.selectedId === snapshot.pageId && !Object.hasOwn(hash, "selection")
        ? { snapshot, hash }
        : null;
    }, "iOS simulator did not clear deleted selection/deep-link state");
    evidence.deletion = {
      selectedId: deletion.snapshot.selectedId,
      pageId: deletion.snapshot.pageId,
      hash: deletion.hash,
    };
    evidence.checks.peerDeleteConvergence = true;
    evidence.checks.deletedSelectionCleanup = true;
    await saveIosScreenshot(iosDriver, "native-after-peer-delete.png");

    evidence.finishedAt = new Date().toISOString();
    evidence.elapsedMs = Date.now() - startedAt;
    evidence.result = "passed";
    fs.writeFileSync(
      path.join(ARTIFACT_DIR, "result.json"),
      `${JSON.stringify(evidence, null, 2)}\n`,
    );
    console.log(JSON.stringify(evidence, null, 2));
  } finally {
    if (iosDriver) await iosDriver.quit().catch(() => {});
    if (safariService) await stopChild(safariService.child);
    if (desktopContext) await desktopContext.close().catch(() => {});
    if (browser) await browser.close().catch(() => {});
    if (documentId) {
      await api(`/v1/documents/${documentId}`, {
        method: "DELETE",
        token: tokensA.access_token,
        allowFailure: true,
      }).catch(() => {});
      await api(`/v1/documents/${documentId}?purge=true`, {
        method: "DELETE",
        token: tokensA.access_token,
        allowFailure: true,
      }).catch(() => {});
    }
    if (workspaceId) {
      await api(`/v1/workspaces/${workspaceId}`, {
        method: "DELETE",
        token: tokensA.access_token,
        allowFailure: true,
      }).catch(() => {});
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
