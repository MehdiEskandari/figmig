#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const ROOT = path.resolve(__dirname, "..");
const API_BASE = process.env.FIGMA_API_BASE || "http://127.0.0.1:8080";
const VIEWER_BASE = process.env.FIGMA_VIEWER_BASE || "http://127.0.0.1:8123";
const CHROME_BIN = process.env.CHROME_BIN
  || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PASSWORD = process.env.FIGMA_QA_PASSWORD || "TestPass123!";
const ACCOUNT_A = process.env.FIGMA_QA_ACCOUNT_A || "qa01-130951@example.local";
const ACCOUNT_B = process.env.FIGMA_QA_ACCOUNT_B || "qa02-130951@example.local";
const ARTIFACT_DIR = process.env.FIGMA_QA_ARTIFACT_DIR
  ? path.resolve(process.env.FIGMA_QA_ARTIFACT_DIR)
  : path.join(ROOT, "trash", "realtime-mutation-path-e2e");

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  if (!response.ok && options.allowFailure !== true) {
    throw new Error(`${options.method || "GET"} ${pathname} -> ${response.status}: ${text}`);
  }
  return { response, body };
}

async function login(email) {
  const { body } = await api("/v1/auth/password", {
    method: "POST",
    body: { email, password: PASSWORD },
  });
  assert.equal(typeof body?.access_token, "string", `missing access token for ${email}`);
  return body;
}

function authRecord(tokens) {
  return {
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
    expires_at: Date.now() + (Math.max(60, Number(tokens.expires_in) || 900) * 1000),
  };
}

async function createContext(browser, tokens) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 960 },
    deviceScaleFactor: 1,
    serviceWorkers: "allow",
  });
  await context.addInitScript(({ viewerOrigin, auth }) => {
    if (window.location.origin === viewerOrigin) {
      window.localStorage.setItem("figma.auth", JSON.stringify(auth));
    }
  }, {
    viewerOrigin: new URL(VIEWER_BASE).origin,
    auth: authRecord(tokens),
  });
  return context;
}

async function openViewer(context, documentId, label, browserErrors) {
  const page = await context.newPage();
  page.on("pageerror", (error) => browserErrors.push(`${label}: ${error.message}`));
  page.on("requestfailed", (request) => {
    const url = request.url();
    const failure = request.failure()?.errorText || "failed";
    if (
      url.startsWith("http://127.0.0.1:8130/api/agents/")
      || (failure === "net::ERR_ABORTED" && /\/v1\/documents\/[^/]+\/viewed$/.test(url))
    ) {
      return;
    }
    browserErrors.push(
      `${label}: request failed ${failure} ${url}`,
    );
  });
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const value = message.text();
    if (/net::ERR_CONNECTION_REFUSED/i.test(value)) return;
    if (!/favicon|Failed to load resource.*404/i.test(value)) {
      browserErrors.push(`${label}: ${value}`);
    }
  });
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  await page.goto(`${VIEWER_BASE}/design/?doc=${documentId}`, {
    waitUntil: "domcontentloaded",
    timeout: 30_000,
  });
  await waitFor(
    () => page.evaluate(() => (
      document.body.classList.contains("viewer-ready")
      && !!window.__figmaViewerDebug
      && window.FigmaViewerRealtime?.isReady?.() === true
    )),
    `${label} did not become realtime-ready`,
  );
  return page;
}

async function surfaceSnapshot(page, nodeId) {
  return page.evaluate((selectedNodeId) => {
    const node = window.__viewerDebug?.getNodeSummary?.(selectedNodeId) || null;
    const frame = document.querySelector("#document-selection-frame");
    const frameRect = frame?.getBoundingClientRect?.() || null;
    const row = document.querySelector(
      `.layer-row[data-node-id="${CSS.escape(selectedNodeId)}"]`,
    );
    const xCarriers = Array.from(document.querySelectorAll('[data-design-property="x"]'));
    const xCarrier = xCarriers.find((element) => {
      const input = element.matches?.("input") ? element : element.querySelector?.("input");
      const rect = input?.getBoundingClientRect?.();
      return input && rect && rect.width > 0 && rect.height > 0;
    }) || null;
    const xInput = xCarrier?.matches?.("input") ? xCarrier : xCarrier?.querySelector?.("input");
    return {
      modelX: Number(node?.x),
      modelY: Number(node?.y),
      canvas: frame && frameRect ? {
        connected: frame.isConnected,
        style: frame.getAttribute("style") || "",
        x: frameRect.x,
        y: frameRect.y,
        width: frameRect.width,
        height: frameRect.height,
      } : null,
      layers: row ? {
        selected: row.getAttribute("aria-selected"),
        name: row.querySelector(".layer-name")?.textContent?.trim() || "",
      } : null,
      inspector: xInput ? {
        value: xInput.value,
        currentValue: xCarrier?.dataset?.designCurrentValue || "",
      } : null,
      history: window.__figmaViewerDebug?.localHistoryState?.() || null,
      realtime: window.FigmaViewerRealtime?._debug?.() || null,
    };
  }, nodeId);
}

async function installSurfaceProbe(page) {
  await page.evaluate(() => {
    window.__realtimeMutationPathProbe?.observers?.forEach?.((observer) => observer.disconnect());
    const counts = { canvas: 0, layers: 0, inspector: 0 };
    const observers = [];
    const targets = {
      canvas: document.querySelector("#scene-stage-content"),
      layers: document.querySelector("#sidebar-panel"),
      inspector: document.querySelector("#inspector-body"),
    };
    Object.entries(targets).forEach(([surface, target]) => {
      if (!target) return;
      const observer = new MutationObserver((records) => {
        counts[surface] += records.length;
      });
      observer.observe(target, {
        attributes: true,
        characterData: true,
        childList: true,
        subtree: true,
      });
      observers.push(observer);
    });
    window.__realtimeMutationPathProbe = { counts, observers };
  });
}

async function readSurfaceProbe(page) {
  return page.evaluate(() => ({
    ...(window.__realtimeMutationPathProbe?.counts || {}),
  }));
}

async function realtimeNodeDiagnostic(page, nodeId) {
  return page.evaluate((targetNodeId) => {
    const shared = window.FigmaViewerRealtime?.nodes?.get?.(targetNodeId);
    return {
      local: window.__viewerDebug?.getNodeSummary?.(targetNodeId) || null,
      sharedPresent: typeof shared !== "undefined" && shared !== null,
      sharedKind: shared?.constructor?.name || typeof shared,
      shared: typeof shared?.toJSON === "function" ? shared.toJSON() : shared || null,
      syncHealth: window.FigmaViewerRealtime?.syncHealth?.() || null,
      realtime: window.FigmaViewerRealtime?._debug?.() || null,
    };
  }, nodeId);
}

async function main() {
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
  const browserErrors = [];
  const tokensA = await login(ACCOUNT_A);
  const tokensB = await login(ACCOUNT_B);
  const meB = (await api("/v1/me", { token: tokensB.access_token })).body;
  let workspaceId = "";
  let documentId = "";
  let browser = null;
  const contexts = [];
  try {
    const workspace = (await api("/v1/workspaces", {
      method: "POST",
      token: tokensA.access_token,
      body: { name: `Realtime mutation path ${new Date().toISOString()}` },
    })).body;
    workspaceId = workspace.id;
    await api(`/v1/workspaces/${workspaceId}/members`, {
      method: "POST",
      token: tokensA.access_token,
      body: { user_id: meB.id, role: "editor" },
    });
    const documentRecord = (await api("/v1/documents", {
      method: "POST",
      token: tokensA.access_token,
      body: {
        workspace_id: workspaceId,
        project_id: null,
        name: "Realtime mutation path",
        draft: false,
        kind: "design",
      },
    })).body;
    documentId = documentRecord.id;

    browser = await chromium.launch({
      headless: true,
      executablePath: CHROME_BIN,
      args: ["--disable-background-timer-throttling"],
    });
    const contextA = await createContext(browser, tokensA);
    const contextB = await createContext(browser, tokensB);
    contexts.push(contextA, contextB);
    const a = await openViewer(contextA, documentId, "A", browserErrors);
    const b = await openViewer(contextB, documentId, "B", browserErrors);

    const created = await a.evaluate(() => (
      window.__figmaViewerDebug?.createNativeFrameForTest?.({
        viewportXRatio: 0.5,
        viewportYRatio: 0.45,
        width: 260,
        height: 180,
      }) || null
    ));
    assert.ok(created?.id, "sender did not create the realtime frame fixture");
    try {
      await waitFor(
        () => b.evaluate((nodeId) => !!window.__viewerDebug?.getNodeSummary?.(nodeId), created.id),
        "peer did not receive the created frame",
      );
    } catch (error) {
      const [senderDiagnostic, peerDiagnostic] = await Promise.all([
        realtimeNodeDiagnostic(a, created.id),
        realtimeNodeDiagnostic(b, created.id),
      ]);
      throw new Error(
        `${error.message}\nsender=${JSON.stringify(senderDiagnostic)}\npeer=${JSON.stringify(peerDiagnostic)}\nbrowserErrors=${JSON.stringify(browserErrors)}`,
      );
    }
    await waitFor(
      () => a.evaluate(() => {
        const health = window.FigmaViewerRealtime?.syncHealth?.();
        return health?.offlinePendingCount === 0 && health?.offlinePersistenceWrites === 0;
      }),
      "fixture creation did not receive a durable ACK",
    );

    assert.equal(await b.evaluate((nodeId) => (
      window.__figmaViewerDebug?.selectNode?.(nodeId, { center: false, scroll: false }) === true
    ), created.id), true, "peer could not select the shared frame");
    await waitFor(
      () => b.locator(`.layer-row[data-node-id="${created.id}"][aria-selected="true"]`).count(),
      "peer Layers row did not select the shared frame",
    );
    await waitFor(async () => {
      const snapshot = await surfaceSnapshot(b, created.id);
      return snapshot.canvas && snapshot.layers && snapshot.inspector ? snapshot : null;
    }, "peer surfaces did not settle before mutation");

    const beforeA = await surfaceSnapshot(a, created.id);
    const beforeB = await surfaceSnapshot(b, created.id);
    await b.screenshot({ path: path.join(ARTIFACT_DIR, "peer-before.png"), fullPage: true });
    await installSurfaceProbe(b);

    await a.locator(".viewer-canvas-focus-target").focus();
    await a.keyboard.press("ArrowRight");
    const expectedX = beforeA.modelX + 1;
    await waitFor(
      () => a.evaluate(({ nodeId, x }) => (
        Math.abs(Number(window.__viewerDebug?.getNodeSummary?.(nodeId)?.x) - x) < 0.001
      ), { nodeId: created.id, x: expectedX }),
      "sender did not apply exactly one keyboard nudge",
    );
    await waitFor(
      () => b.evaluate(({ nodeId, x }) => (
        Math.abs(Number(window.__viewerDebug?.getNodeSummary?.(nodeId)?.x) - x) < 0.001
      ), { nodeId: created.id, x: expectedX }),
      "peer did not receive the keyboard nudge",
    );
    await waitFor(
      () => a.evaluate(() => {
        const health = window.FigmaViewerRealtime?.syncHealth?.();
        return health?.offlinePendingCount === 0 && health?.offlinePersistenceWrites === 0;
      }),
      "keyboard nudge did not receive a durable ACK",
    );
    await wait(250);

    const afterA = await surfaceSnapshot(a, created.id);
    const afterB = await surfaceSnapshot(b, created.id);
    const peerMutations = await readSurfaceProbe(b);
    assert.equal(afterA.modelX, expectedX, "sender applied its own realtime update twice");
    assert.equal(afterA.history.undo, beforeA.history.undo + 1, "sender history did not record exactly one mutation");
    assert.equal(afterB.history.undo, beforeB.history.undo, "receiver incorrectly recorded peer history");
    assert.equal(afterB.modelX, expectedX, "receiver model did not converge");
    assert.equal(Number(afterB.inspector.value), expectedX, "receiver Inspector did not publish peer geometry");
    assert.equal(afterB.layers.selected, "true", "receiver Layers selection was lost");
    assert.ok(afterB.canvas?.connected, "receiver Canvas selection carrier was lost");
    assert.notEqual(afterB.canvas.style, beforeB.canvas.style, "receiver Canvas chrome did not move");
    assert.ok(peerMutations.canvas > 0, "receiver Canvas surface observed no mutation");
    assert.ok(peerMutations.layers > 0, "receiver Layers surface observed no mutation");
    assert.ok(peerMutations.inspector > 0, "receiver Inspector surface observed no mutation");
    await b.screenshot({ path: path.join(ARTIFACT_DIR, "peer-after.png"), fullPage: true });

    await Promise.all([contextA.close(), contextB.close()]);
    contexts.length = 0;
    await wait(350);
    const coldContext = await createContext(browser, tokensB);
    contexts.push(coldContext);
    const cold = await openViewer(coldContext, documentId, "cold B", browserErrors);
    await waitFor(
      () => cold.evaluate(({ nodeId, x }) => (
        Math.abs(Number(window.__viewerDebug?.getNodeSummary?.(nodeId)?.x) - x) < 0.001
      ), { nodeId: created.id, x: expectedX }),
      "cold reload did not restore the acknowledged peer mutation",
    );
    assert.equal(await cold.evaluate((nodeId) => (
      window.__figmaViewerDebug?.selectNode?.(nodeId, { center: false, scroll: false }) === true
    ), created.id), true);
    const coldSnapshot = await waitFor(async () => {
      const snapshot = await surfaceSnapshot(cold, created.id);
      return snapshot.canvas && snapshot.layers && snapshot.inspector ? snapshot : null;
    }, "cold reload surfaces did not settle");
    assert.equal(coldSnapshot.modelX, expectedX);
    assert.equal(Number(coldSnapshot.inspector.value), expectedX);
    assert.equal(coldSnapshot.layers.selected, "true");
    await cold.screenshot({ path: path.join(ARTIFACT_DIR, "cold-reload-after.png"), fullPage: true });

    assert.deepEqual(browserErrors, [], `browser errors: ${browserErrors.join("\n")}`);
    const evidence = {
      documentId,
      nodeId: created.id,
      expectedX,
      sender: {
        beforeX: beforeA.modelX,
        afterX: afterA.modelX,
        historyBefore: beforeA.history,
        historyAfter: afterA.history,
        realtimeAfter: afterA.realtime,
      },
      peer: {
        before: beforeB,
        after: afterB,
        mutations: peerMutations,
      },
      persistence: {
        acknowledged: true,
        coldReloadX: coldSnapshot.modelX,
        coldReloadInspectorX: Number(coldSnapshot.inspector.value),
      },
      browserErrors,
    };
    fs.writeFileSync(
      path.join(ARTIFACT_DIR, "result.json"),
      `${JSON.stringify(evidence, null, 2)}\n`,
    );
    console.log(JSON.stringify({
      ok: true,
      documentId,
      nodeId: created.id,
      expectedX,
      sender: {
        beforeX: beforeA.modelX,
        afterX: afterA.modelX,
        historyBefore: beforeA.history,
        historyAfter: afterA.history,
      },
      peer: {
        beforeX: beforeB.modelX,
        afterX: afterB.modelX,
        mutations: peerMutations,
      },
      persistence: evidence.persistence,
      browserErrors,
      artifactDir: ARTIFACT_DIR,
    }, null, 2));
  } finally {
    await Promise.all(contexts.map((context) => context.close().catch(() => {})));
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
