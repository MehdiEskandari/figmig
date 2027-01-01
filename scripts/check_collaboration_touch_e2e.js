#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium, webkit } = require("playwright");

const ROOT = path.resolve(__dirname, "..");
const API_BASE = process.env.FIGMA_API_BASE || "http://127.0.0.1:8080";
const VIEWER_BASE = process.env.FIGMA_VIEWER_BASE || "http://127.0.0.1:8123";
const ENGINE = String(process.env.FIGMA_QA_TOUCH_BROWSER_ENGINE || "chromium").toLowerCase();
const CHROME_BIN = process.env.CHROME_BIN
  || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PASSWORD = process.env.FIGMA_QA_PASSWORD || "TestPass123!";
const ACCOUNT_A = process.env.FIGMA_QA_ACCOUNT_A || "qa01-130951@example.local";
const ACCOUNT_B = process.env.FIGMA_QA_ACCOUNT_B || "qa02-130951@example.local";
const ARTIFACT_DIR = path.resolve(
  process.env.FIGMA_QA_ARTIFACT_DIR
    || path.join(ROOT, "trash", "collaboration-audit", `touch-${ENGINE}`),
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

async function createContext(browser, tokens, mobile = false) {
  const context = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 960 },
    deviceScaleFactor: mobile ? 2 : 1,
    isMobile: mobile,
    hasTouch: mobile,
    serviceWorkers: "allow",
  });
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

async function openViewer(context, documentId, label) {
  const page = await context.newPage();
  const errors = [];
  const httpFailures = [];
  let expectedOffline = false;
  page.on("pageerror", (error) => errors.push(`${label}: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const text = message.text();
    if (
      expectedOffline
      && /ERR_(?:FAILED|INTERNET_DISCONNECTED)|WebSocket.*failed|Load failed|offline/i.test(text)
    ) {
      return;
    }
    errors.push(`${label}: ${text}`);
  });
  page.on("response", (response) => {
    if (response.status() >= 400 && !/favicon/i.test(response.url())) {
      httpFailures.push({ status: response.status(), url: response.url() });
    }
  });
  await page.goto(`${VIEWER_BASE}/design/?doc=${documentId}`, {
    waitUntil: "domcontentloaded",
    timeout: 30_000,
  });
  await waitFor(
    () => page.evaluate(() => (
      !!window.__viewerDebug
      && !!window.__figmaViewerDebug
      && window.FigmaViewerRealtime?.isReady?.() === true
      && document.body.classList.contains("viewer-ready")
    )),
    `${label} viewer did not become ready`,
  );
  return {
    page,
    errors,
    httpFailures,
    setExpectedOffline(value) {
      expectedOffline = !!value;
    },
  };
}

function syntheticTouchSource() {
  return ({ type, points }) => {
    const viewport = document.getElementById("viewport");
    for (const point of points) {
      viewport.dispatchEvent(new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerType: "touch",
        pointerId: point.id,
        isPrimary: point.id === 1,
        button: 0,
        buttons: type === "pointerup" ? 0 : 1,
        clientX: point.x,
        clientY: point.y,
      }));
    }
  };
}

async function touchPan(page, cdp, center) {
  if (cdp) {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ id: 1, x: center.x, y: center.y, radiusX: 3, radiusY: 3, force: 1 }],
    });
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ id: 1, x: center.x + 64, y: center.y + 36, radiusX: 3, radiusY: 3, force: 1 }],
    });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    return;
  }
  const dispatch = syntheticTouchSource();
  await page.evaluate(dispatch, {
    type: "pointerdown",
    points: [{ id: 1, x: center.x, y: center.y }],
  });
  await page.evaluate(dispatch, {
    type: "pointermove",
    points: [{ id: 1, x: center.x + 64, y: center.y + 36 }],
  });
  await page.evaluate(dispatch, {
    type: "pointerup",
    points: [{ id: 1, x: center.x + 64, y: center.y + 36 }],
  });
}

async function touchPinch(page, cdp, center) {
  const start = [
    { id: 1, x: center.x - 42, y: center.y },
    { id: 2, x: center.x + 42, y: center.y },
  ];
  const end = [
    { id: 1, x: center.x - 78, y: center.y },
    { id: 2, x: center.x + 78, y: center.y },
  ];
  if (cdp) {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: start.map((point) => ({ ...point, radiusX: 3, radiusY: 3, force: 1 })),
    });
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: end.map((point) => ({ ...point, radiusX: 3, radiusY: 3, force: 1 })),
    });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    return;
  }
  const dispatch = syntheticTouchSource();
  await page.evaluate(dispatch, { type: "pointerdown", points: [start[0]] });
  await page.evaluate(dispatch, { type: "pointerdown", points: [start[1]] });
  await page.evaluate(dispatch, { type: "pointermove", points: [end[0]] });
  await page.evaluate(dispatch, { type: "pointermove", points: [end[1]] });
  await page.evaluate(dispatch, { type: "pointerup", points: [end[1]] });
  await page.evaluate(dispatch, { type: "pointerup", points: [end[0]] });
}

async function touchLongPress(page, cdp, point) {
  if (cdp) {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ id: 1, x: point.x, y: point.y, radiusX: 3, radiusY: 3, force: 1 }],
    });
    await wait(700);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    return;
  }
  const dispatch = syntheticTouchSource();
  await page.evaluate(dispatch, {
    type: "pointerdown",
    points: [{ id: 1, x: point.x, y: point.y }],
  });
  await wait(700);
  await page.evaluate(dispatch, {
    type: "pointerup",
    points: [{ id: 1, x: point.x, y: point.y }],
  });
}

async function main() {
  assert.ok(["chromium", "webkit"].includes(ENGINE), "touch engine must be chromium or webkit");
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
  const startedAt = Date.now();
  const tokensA = await login(ACCOUNT_A);
  const tokensB = await login(ACCOUNT_B);
  const meA = (await api("/v1/me", { token: tokensA.access_token })).body;
  const meB = (await api("/v1/me", { token: tokensB.access_token })).body;
  const evidence = {
    browserEngine: ENGINE,
    accounts: [ACCOUNT_A, ACCOUNT_B],
    device: { width: 390, height: 844, deviceScaleFactor: 2, hasTouch: true },
    gestureInput: ENGINE === "chromium" ? "cdp-native-touch-events" : "synthetic-pointer-touch",
    referenceContract: "Figma phone view-only: pan, pinch, long-press comment, live updates",
    checks: {},
    errors: [],
    httpFailures: [],
  };
  let workspaceId = "";
  let documentId = "";
  let browser = null;

  try {
    const workspace = (await api("/v1/workspaces", {
      method: "POST",
      token: tokensA.access_token,
      body: { name: `Touch collaboration ${new Date().toISOString()}` },
    })).body;
    workspaceId = workspace.id;
    await api(`/v1/workspaces/${workspaceId}/members`, {
      method: "POST",
      token: tokensA.access_token,
      body: { user_id: meB.id, role: "viewer" },
    });
    const document = (await api("/v1/documents", {
      method: "POST",
      token: tokensA.access_token,
      body: {
        workspace_id: workspaceId,
        project_id: null,
        name: "Touch collaboration",
        draft: false,
        kind: "design",
      },
    })).body;
    documentId = document.id;
    evidence.workspaceId = workspaceId;
    evidence.documentId = documentId;

    browser = await { chromium, webkit }[ENGINE].launch({
      headless: true,
      ...(ENGINE === "chromium"
        ? {
            executablePath: CHROME_BIN,
            args: ["--disable-background-timer-throttling"],
          }
        : {}),
    });
    const desktopContext = await createContext(browser, tokensA, false);
    const mobileContext = await createContext(browser, tokensB, true);
    const desktop = await openViewer(desktopContext, documentId, "desktop-A");
    const mobile = await openViewer(mobileContext, documentId, "mobile-B");
    const cdp = ENGINE === "chromium"
      ? await mobileContext.newCDPSession(mobile.page)
      : null;

    const mobileLayout = await mobile.page.evaluate(() => {
      const viewport = document.getElementById("viewport")?.getBoundingClientRect();
      const stage = document.getElementById("scene-stage")?.getBoundingClientRect();
      const app = document.querySelector(".app");
      return {
        viewportWidth: viewport?.width || 0,
        viewportHeight: viewport?.height || 0,
        stageWidth: stage?.width || 0,
        bodyClass: document.body.className,
        appClass: app?.className || "",
        sidebarDisplay: getComputedStyle(document.querySelector(".sidebar")).display,
        inspectorDisplay: getComputedStyle(document.querySelector(".inspector")).display,
        toolbarVisible: !!document.querySelector(".quick-toolbar")?.getClientRects().length,
        sessionAccess: window.FigmaViewerSessionAccess,
      };
    });
    assert.equal(mobileLayout.sessionAccess.role, "viewer");
    assert.equal(mobileLayout.sessionAccess.canEdit, false);
    assert.match(mobileLayout.bodyClass, /viewer-mobile-touch/);
    assert.match(mobileLayout.bodyClass, /viewer-mode-readonly/);
    assert.match(mobileLayout.appClass, /ui-minimized/);
    assert.equal(mobileLayout.sidebarDisplay, "none");
    assert.equal(mobileLayout.inspectorDisplay, "none");
    assert.ok(mobileLayout.viewportWidth >= 385, `mobile canvas was only ${mobileLayout.viewportWidth}px wide`);
    assert.equal(mobileLayout.toolbarVisible, true);
    evidence.mobileLayout = mobileLayout;
    evidence.checks.phoneViewOnlyShell = true;

    await desktop.page.mouse.move(620, 420);
    await waitFor(
      () => mobile.page.evaluate((userId) => (
        window.FigmaViewerRealtime?.viewers?.some((viewer) => viewer.user_id === userId)
      ), meA.id),
      "mobile viewer did not receive desktop presence",
    );
    await mobile.page.locator(`[data-peer-cursor-user-id="${meA.id}"]`)
      .waitFor({ state: "visible" });
    evidence.checks.mobilePresenceAndDesktopCursor = true;

    const frame = await desktop.page.evaluate(() => (
      window.__figmaViewerDebug?.createNativeFrameForTest?.({
        viewportXRatio: 0.5,
        viewportYRatio: 0.45,
        width: 260,
        height: 180,
      }) || null
    ));
    assert.ok(frame?.id, "desktop did not create the mirrored frame");
    await waitFor(
      () => mobile.page.evaluate((nodeId) => (
        window.__viewerDebug?.getNodeSummary?.(nodeId) || null
      ), frame.id),
      "mobile viewer did not receive the live desktop frame",
    );
    evidence.checks.mobileRealtimeMirror = true;

    const gestureCenter = await mobile.page.evaluate(() => {
      const rect = document.getElementById("scene-stage")?.getBoundingClientRect();
      return {
        x: Math.round(rect.left + rect.width * 0.55),
        y: Math.round(rect.top + rect.height * 0.38),
      };
    });
    const beforePan = await mobile.page.evaluate(() => {
      const viewport = window.__viewerDebug?.getStateSnapshot?.().viewport;
      return { panX: viewport.panX, panY: viewport.panY, scale: viewport.scale };
    });
    await touchPan(mobile.page, cdp, gestureCenter);
    const afterPan = await waitFor(
      () => mobile.page.evaluate((before) => {
        const viewport = window.__viewerDebug?.getStateSnapshot?.().viewport;
        return (
          Math.abs(viewport.panX - before.panX) > 30
          && Math.abs(viewport.panY - before.panY) > 15
        ) ? { panX: viewport.panX, panY: viewport.panY, scale: viewport.scale } : null;
      }, beforePan),
      "one-finger touch did not pan the mobile canvas",
    );
    evidence.touchPan = {
      deltaX: afterPan.panX - beforePan.panX,
      deltaY: afterPan.panY - beforePan.panY,
    };
    evidence.checks.oneFingerPan = true;

    await touchPinch(mobile.page, cdp, gestureCenter);
    const afterPinch = await waitFor(
      () => mobile.page.evaluate((beforeScale) => {
        const viewport = window.__viewerDebug?.getStateSnapshot?.().viewport;
        return viewport.scale > beforeScale * 1.25 ? viewport.scale : 0;
      }, afterPan.scale),
      "two-finger touch did not zoom the mobile canvas",
    );
    evidence.touchPinch = {
      beforeScale: afterPan.scale,
      afterScale: afterPinch,
    };
    evidence.checks.pinchZoom = true;

    await touchLongPress(mobile.page, cdp, gestureCenter);
    const composer = mobile.page.locator('[data-comment-compose-input="true"]');
    await composer.waitFor({ state: "visible" });
    const commentBody = `Mobile long-press ${Date.now()}`;
    await composer.fill(commentBody);
    const commentSubmit = mobile.page.locator('[data-comment-compose-action="submit"]');
    assert.equal(await commentSubmit.isEnabled(), true, "mobile comment submit stayed disabled");
    await commentSubmit.tap();
    let persistedComment;
    try {
      await waitFor(
        () => mobile.page.evaluate((body) => (
          window.__figmaViewerDebug?.state?.comments?.some?.((comment) => comment.text === body)
        ), commentBody),
        "mobile long-press composer did not commit locally",
        5_000,
      );
      persistedComment = await waitFor(async () => {
        const list = (await api(`/v1/documents/${documentId}/comments`, {
          token: tokensB.access_token,
        })).body;
        return list.comments.find((comment) => comment.body === commentBody) || null;
      }, "mobile long-press comment did not persist");
    } catch (error) {
      const diagnostics = await mobile.page.evaluate((body) => ({
        body,
        composer: window.__figmaViewerDebug?.state?.commentComposer || null,
        comments: window.__figmaViewerDebug?.state?.comments || [],
        inputValue: document.querySelector('[data-comment-compose-input="true"]')?.value || null,
        submitDisabled: document.querySelector('[data-comment-compose-action="submit"]')?.disabled ?? null,
        commentsApi: {
          create: typeof window.FigmaViewerComments?.create,
          open: typeof window.FigmaViewerComments?.open,
          count: window.FigmaViewerComments?.getComments?.()?.length ?? null,
        },
      }));
      await mobile.page.screenshot({
        path: path.join(ARTIFACT_DIR, "mobile-long-press-failure.png"),
        fullPage: true,
      }).catch(() => {});
      throw new Error(
        `${error.message}\ndiagnostics=${JSON.stringify(diagnostics)}`
        + `\nerrors=${JSON.stringify(mobile.errors)}`
        + `\nhttpFailures=${JSON.stringify(mobile.httpFailures)}`,
      );
    }
    await desktop.page.evaluate(() => window.FigmaViewerComments.open());
    await desktop.page.locator(`.viewer-comment-thread[data-comment-id="${persistedComment.id}"]`)
      .waitFor({ state: "visible" });
    evidence.mobileComment = {
      id: persistedComment.id,
      pageId: persistedComment.page_id,
      x: persistedComment.position_x,
      y: persistedComment.position_y,
    };
    evidence.checks.longPressComment = true;

    await mobile.page.evaluate(() => window.FigmaViewerComments.open());
    const drawer = mobile.page.locator(".inspector.inspector--comments-mode");
    await drawer.waitFor({ state: "visible" });
    const drawerBox = await drawer.boundingBox();
    assert.ok(drawerBox && drawerBox.width >= 370, "mobile comments drawer was not phone-width");
    const closeButton = mobile.page.locator("[data-vc-close]");
    await closeButton.waitFor({ state: "visible" });
    await mobile.page.screenshot({
      path: path.join(ARTIFACT_DIR, "mobile-comments-drawer.png"),
      fullPage: true,
    });
    await closeButton.click();
    await waitFor(
      () => mobile.page.evaluate(() => (
        !document.querySelector(".inspector")?.classList.contains("inspector--comments-mode")
      )),
      "mobile comments drawer did not close",
    );
    evidence.checks.mobileCommentsDrawer = true;

    const mutationAttempt = await mobile.page.evaluate(() => {
      const pages = window.FigmaViewerRealtime?.pages;
      const result = window.FigmaViewerRealtime?.transact?.(() => {
        pages?.set?.("mobile-forbidden-page", { id: "mobile-forbidden-page", name: "Blocked" });
      }, "mobile-viewer-mutation");
      return {
        result,
        present: pages?.has?.("mobile-forbidden-page") === true,
      };
    });
    assert.equal(mutationAttempt.result, false);
    assert.equal(mutationAttempt.present, false);
    evidence.checks.mobileViewerWriteDenied = true;

    const beforeOfflineMove = await mobile.page.evaluate((nodeId) => (
      window.__viewerDebug?.getNodeSummary?.(nodeId)?.x
    ), frame.id);
    mobile.setExpectedOffline(true);
    await mobileContext.setOffline(true);
    await waitFor(
      () => mobile.page.evaluate(() => (
        window.FigmaViewerRealtime?.connectionState !== "connected"
      )),
      "mobile viewer did not leave connected state while offline",
    );
    await desktop.page.evaluate((nodeId) => {
      window.__figmaViewerDebug?.selectNode?.(nodeId, { render: false });
      window.__figmaViewerDebug?.nudgeSelectedNodeForTest?.(40, 0);
    }, frame.id);
    const desktopMovedX = await waitFor(
      () => desktop.page.evaluate(({ nodeId, beforeX }) => {
        const x = window.__viewerDebug?.getNodeSummary?.(nodeId)?.x;
        return x > beforeX + 30 ? x : 0;
      }, { nodeId: frame.id, beforeX: beforeOfflineMove }),
      "desktop frame did not move during mobile blackout",
    );
    await wait(500);
    assert.equal(
      await mobile.page.evaluate((nodeId) => (
        window.__viewerDebug?.getNodeSummary?.(nodeId)?.x
      ), frame.id),
      beforeOfflineMove,
      "offline mobile viewer received a live mutation",
    );
    await mobileContext.setOffline(false);
    mobile.setExpectedOffline(false);
    await waitFor(
      () => mobile.page.evaluate(({ nodeId, x }) => (
        window.FigmaViewerRealtime?.connectionState === "connected"
        && Math.abs((window.__viewerDebug?.getNodeSummary?.(nodeId)?.x || 0) - x) < 0.01
      ), { nodeId: frame.id, x: desktopMovedX }),
      "mobile viewer did not reconnect and catch up",
      45_000,
    );
    evidence.checks.mobileReconnectCatchup = true;

    await mobile.page.setViewportSize({ width: 844, height: 390 });
    await wait(300);
    const landscape = await mobile.page.evaluate(() => {
      const viewport = document.getElementById("viewport")?.getBoundingClientRect();
      return {
        width: viewport?.width || 0,
        height: viewport?.height || 0,
        mobileClass: document.body.classList.contains("viewer-mobile-touch"),
        sidebarDisplay: getComputedStyle(document.querySelector(".sidebar")).display,
      };
    });
    assert.equal(landscape.mobileClass, true);
    assert.equal(landscape.sidebarDisplay, "none");
    assert.ok(landscape.width >= 835);
    evidence.landscape = landscape;
    evidence.checks.mobileOrientationLayout = true;
    await mobile.page.screenshot({
      path: path.join(ARTIFACT_DIR, "mobile-landscape-live.png"),
      fullPage: true,
    });

    evidence.errors = [...desktop.errors, ...mobile.errors]
      .filter((message) => !/favicon|Failed to load resource.*404/i.test(message));
    evidence.httpFailures = [...desktop.httpFailures, ...mobile.httpFailures];
    assert.deepEqual(evidence.errors, []);
    assert.deepEqual(evidence.httpFailures, []);
    evidence.elapsedMs = Date.now() - startedAt;
    fs.writeFileSync(
      path.join(ARTIFACT_DIR, "result.json"),
      `${JSON.stringify(evidence, null, 2)}\n`,
    );
    console.log(JSON.stringify(evidence, null, 2));
  } finally {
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
