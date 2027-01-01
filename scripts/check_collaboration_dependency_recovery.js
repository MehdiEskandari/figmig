#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const { execFile } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { promisify } = require("node:util");
const { chromium } = require("playwright");

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(__dirname, "..");
const API_BASE = process.env.FIGMA_API_BASE || "http://127.0.0.1:8080";
const REALTIME_BASE = process.env.FIGMA_REALTIME_BASE || "http://127.0.0.1:8081";
const ACCOUNT = process.env.FIGMA_QA_ACCOUNT_A || "qa01-130951@example.local";
const ACCOUNT_B = process.env.FIGMA_QA_ACCOUNT_B || "qa02-130951@example.local";
const PASSWORD = process.env.FIGMA_QA_PASSWORD || "TestPass123!";
const VIEWER_BASE = process.env.FIGMA_VIEWER_BASE || "http://127.0.0.1:8123";
const CHROME_BIN = process.env.CHROME_BIN
  || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const ARTIFACT_DIR = process.env.FIGMA_QA_ARTIFACT_DIR
  ? path.resolve(process.env.FIGMA_QA_ARTIFACT_DIR)
  : path.join(ROOT, "trash", "collaboration-audit", "dependency-recovery");
const RESULT_PATH = path.join(ARTIFACT_DIR, "result.json");
const CONTAINERS = {
  postgres: process.env.FIGMA_QA_POSTGRES_CONTAINER || "figma-postgres",
  redis: process.env.FIGMA_QA_REDIS_CONTAINER || "figma-redis",
  nats: process.env.FIGMA_QA_NATS_CONTAINER || "figma-nats",
  s3: process.env.FIGMA_QA_S3_CONTAINER || "figma-minio",
};

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function docker(...args) {
  const { stdout } = await execFileAsync("docker", args, {
    maxBuffer: 4 * 1024 * 1024,
  });
  return stdout.trim();
}

async function request(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs || 8_000);
  try {
    const response = await fetch(url, {
      method: options.method || "GET",
      headers: {
        ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
        ...(options.body ? { "content-type": "application/json" } : {}),
        ...(options.headers || {}),
      },
      body: options.body ? JSON.stringify(options.body) : options.rawBody,
      signal: controller.signal,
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
    return { status: response.status, body };
  } finally {
    clearTimeout(timer);
  }
}

async function api(pathname, options = {}) {
  const result = await request(`${API_BASE}${pathname}`, options);
  if (!options.allowFailure && (result.status < 200 || result.status >= 300)) {
    throw new Error(
      `${options.method || "GET"} ${pathname} -> ${result.status}: ${
        typeof result.body === "string" ? result.body : JSON.stringify(result.body)
      }`,
    );
  }
  return result;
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
    await wait(250);
  }
  throw new Error(`${message}${lastError ? `: ${lastError.message}` : ""}`);
}

async function waitForProbe(url, predicate, message, timeoutMs = 45_000) {
  return waitFor(async () => {
    const result = await request(url);
    return predicate(result) ? result : null;
  }, message, timeoutMs);
}

async function waitForContainerHealthy(container) {
  return waitFor(async () => {
    const output = await docker(
      "inspect",
      "--format",
      "{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}",
      container,
    );
    return output === "healthy" || output === "running" ? output : null;
  }, `${container} did not become healthy`, 60_000);
}

function dependency(body, name) {
  return body?.dependencies?.find((entry) => entry.name === name) || null;
}

async function authorizationOutboxRows(workspaceId, userId) {
  assert.match(String(workspaceId), /^[0-9a-f-]{36}$/i);
  assert.match(String(userId), /^[0-9a-f-]{36}$/i);
  const sql = `
    SELECT json_build_object(
      'id', id,
      'kind', payload->>'kind',
      'created_at', created_at,
      'authz_epoch_bumped_at', authz_epoch_bumped_at,
      'published_at', published_at,
      'attempt_count', attempt_count,
      'last_error', last_error
    )::text
    FROM realtime_event_outbox
    WHERE workspace_id = '${workspaceId}'::uuid
      AND target_user_id = '${userId}'::uuid
    ORDER BY created_at, id
  `;
  const output = await docker(
    "exec",
    CONTAINERS.postgres,
    "psql",
    "-U",
    "figma",
    "-d",
    "figma",
    "-tAc",
    sql,
  );
  return output
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

async function assertBaseline() {
  const [apiLive, apiReady, realtimeLive, realtimeReady, deep] = await Promise.all([
    request(`${API_BASE}/healthz`),
    request(`${API_BASE}/readyz?strict=1`),
    request(`${REALTIME_BASE}/healthz`),
    request(`${REALTIME_BASE}/readyz?strict=1`),
    request(`${API_BASE}/healthz/deep`),
  ]);
  assert.equal(apiLive.status, 200);
  assert.equal(apiReady.status, 200);
  assert.equal(realtimeLive.status, 200);
  assert.equal(realtimeReady.status, 200);
  assert.equal(deep.status, 200);
  for (const name of ["postgres", "redis", "nats", "s3"]) {
    assert.equal(dependency(deep.body, name)?.status, "ok", `${name} baseline is not healthy`);
  }
  return { apiLive, apiReady, realtimeLive, realtimeReady, deep };
}

async function createFixture() {
  const login = await api("/v1/auth/password", {
    method: "POST",
    body: { email: ACCOUNT, password: PASSWORD },
  });
  const token = login.body.access_token;
  const workspace = await api("/v1/workspaces", {
    method: "POST",
    token,
    body: { name: `Dependency recovery ${new Date().toISOString()}` },
  });
  const document = await api("/v1/documents", {
    method: "POST",
    token,
    body: {
      workspace_id: workspace.body.id,
      project_id: null,
      name: "Dependency recovery sentinel",
      draft: false,
      kind: "design",
    },
  });

  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAE/wJ/l4WvWQAAAABJRU5ErkJggg==",
    "base64",
  );
  const form = new FormData();
  form.append("file", new Blob([png], { type: "image/png" }), "sentinel.png");
  const upload = await request(
    `${API_BASE}/v1/documents/${document.body.id}/assets?purpose=comment`,
    {
      method: "POST",
      token,
      rawBody: form,
      timeoutMs: 20_000,
    },
  );
  assert.equal(upload.status, 200, `sentinel upload failed: ${JSON.stringify(upload.body)}`);
  assert.match(upload.body.download_url, /[?&]X-Amz-Signature=/i);
  const object = await request(upload.body.download_url);
  assert.equal(object.status, 200, "presigned sentinel object was not readable before the drill");
  const resolved = await api(`/v1/documents/${document.body.id}/assets/resolve`, {
    method: "POST",
    token,
    body: { asset_urls: [upload.body.asset_url, upload.body.asset_url] },
  });
  assert.equal(resolved.body.assets.length, 1, "asset resolver did not deduplicate canonical URLs");
  assert.equal(resolved.body.assets[0].asset_url, upload.body.asset_url);
  assert.match(resolved.body.assets[0].download_url, /[?&]X-Amz-Signature=/i);

  return {
    token,
    workspaceId: workspace.body.id,
    documentId: document.body.id,
    assetUrl: upload.body.asset_url,
    downloadUrl: upload.body.download_url,
    resolvedDownloadUrl: resolved.body.assets[0].download_url,
  };
}

async function assertFixture(fixture) {
  const document = await api(`/v1/documents/${fixture.documentId}`, {
    token: fixture.token,
  });
  assert.equal(document.body.id, fixture.documentId);
  assert.equal(document.body.name, "Dependency recovery sentinel");
  return true;
}

function authRecord(tokens) {
  return {
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
    expires_at: Date.now() + (Math.max(60, Number(tokens.expires_in) || 900) * 1000),
  };
}

async function createBrowserContext(browser, tokens) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 960 },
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

async function openViewer(context, documentId, pageErrors) {
  const page = await context.newPage();
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto(`${VIEWER_BASE}/design/?doc=${documentId}`, {
    waitUntil: "domcontentloaded",
    timeout: 30_000,
  });
  await waitFor(
    () => page.evaluate(() => (
      !!window.__viewerDebug
      && window.FigmaViewerRealtime?.isReady?.() === true
    )),
    "live dependency viewer did not become realtime-ready",
    30_000,
  );
  return page;
}

async function addPage(page, name) {
  await page.locator("#add-page-button").click();
  const input = page.locator("[data-page-rename-input]").last();
  await input.waitFor({ state: "visible" });
  await input.fill(name);
  await input.press("Enter");
}

async function browserPageCount(page) {
  return page.locator("[data-page-id]").count();
}

async function stopDependency(name) {
  await docker("stop", "--time", "1", CONTAINERS[name]);
}

async function recoverDependency(name) {
  await docker("start", CONTAINERS[name]).catch(() => {});
  await waitForContainerHealthy(CONTAINERS[name]);
  await waitForProbe(
    `${API_BASE}/readyz?strict=1`,
    (probe) => probe.status === 200,
    `${name}: API did not recover during live collaboration drill`,
    60_000,
  );
  await waitForProbe(
    `${REALTIME_BASE}/readyz?strict=1`,
    (probe) => probe.status === 200,
    `${name}: realtime did not recover during live collaboration drill`,
    60_000,
  );
}

async function exerciseLiveCollaboration(fixture) {
  const loginB = await api("/v1/auth/password", {
    method: "POST",
    body: { email: ACCOUNT_B, password: PASSWORD },
  });
  const meB = await api("/v1/me", { token: loginB.body.access_token });
  await api(`/v1/workspaces/${fixture.workspaceId}/members`, {
    method: "POST",
    token: fixture.token,
    body: { user_id: meB.body.id, role: "editor" },
  });

  const browser = await chromium.launch({
    headless: true,
    executablePath: CHROME_BIN,
    args: ["--disable-background-timer-throttling"],
  });
  const pageErrors = [];
  const result = { pageErrors, checks: {} };
  let contextA = null;
  let contextB = null;
  try {
    const loginA = await api("/v1/auth/password", {
      method: "POST",
      body: { email: ACCOUNT, password: PASSWORD },
    });
    contextA = await createBrowserContext(browser, loginA.body);
    contextB = await createBrowserContext(browser, loginB.body);
    const pageA = await openViewer(contextA, fixture.documentId, pageErrors);
    const pageB = await openViewer(contextB, fixture.documentId, pageErrors);

    await waitFor(
      async () => await browserPageCount(pageA) === 1 && await browserPageCount(pageB) === 1,
      "live dependency fixture did not start with one page",
    );

    let postgresStopped = false;
    const postgresStartedAt = Date.now();
    try {
      await stopDependency("postgres");
      postgresStopped = true;
      await waitForProbe(
        `${API_BASE}/readyz?strict=1`,
        (probe) => probe.status === 503,
        "PostgreSQL outage was not visible to the API",
      );
      await addPage(pageB, "Postgres durable replay");
      await waitFor(
        () => pageB.evaluate(() => (
          Number(window.FigmaViewerRealtime?.offlineChanges?.pendingCount) > 0
          && window.FigmaViewerRealtime?.connectionState !== "connected"
        )),
        "PostgreSQL outage did not retain the local edit in the durable outbox",
        30_000,
      );
      result.postgresPeerSawOptimisticUpdate = await browserPageCount(pageA) === 2;
    } finally {
      if (postgresStopped) {
        await recoverDependency("postgres");
      }
    }
    await waitFor(
      () => pageB.evaluate(() => (
        window.FigmaViewerRealtime?.connectionState === "connected"
        && Number(window.FigmaViewerRealtime?.offlineChanges?.pendingCount) === 0
      )),
      "PostgreSQL recovery did not drain the browser outbox",
      60_000,
    );
    await waitFor(
      async () => await browserPageCount(pageA) === 2,
      "PostgreSQL recovery did not converge the retained edit",
      45_000,
    );
    const coldContext = await createBrowserContext(browser, loginA.body);
    try {
      const coldPage = await openViewer(coldContext, fixture.documentId, pageErrors);
      await waitFor(
        async () => await browserPageCount(coldPage) === 2,
        "a cold peer did not recover the PostgreSQL-replayed page",
        30_000,
      );
    } finally {
      await coldContext.close();
    }
    result.postgresReplayMs = Date.now() - postgresStartedAt;
    result.checks.postgresDurableReplay = true;
    result.checks.postgresColdPeerRecovery = true;

    let redisStopped = false;
    try {
      await stopDependency("redis");
      redisStopped = true;
      await waitForProbe(
        `${REALTIME_BASE}/readyz?strict=1`,
        (probe) => probe.status === 503,
        "Redis outage did not remove realtime from readiness",
      );
      await addPage(pageB, "Redis room continuity");
      await waitFor(
        async () => await browserPageCount(pageA) === 3,
        "an owned room stopped converging during the Redis outage",
        30_000,
      );
      result.checks.redisOwnedRoomContinuity = true;
    } finally {
      if (redisStopped) {
        await recoverDependency("redis");
      }
    }

    let s3Stopped = false;
    const sharedImage = await pageB.evaluate(async () => {
      const canvas = document.createElement("canvas");
      canvas.width = 8;
      canvas.height = 8;
      const context = canvas.getContext("2d");
      context.fillStyle = "#0d99ff";
      context.fillRect(0, 0, 8, 8);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
      const file = new File([blob], "s3-recovery-image.png", { type: "image/png" });
      return window.__figmaViewerDebug?.uploadImageAssetForTest?.(file) || null;
    });
    assert.ok(sharedImage?.nodeId, "S3 recovery drill did not create a shared image node");
    const sharedImagePageId = await pageB.evaluate((nodeId) => (
      window.__figmaViewerDebug?.nodeById?.get?.(nodeId)?.pageId || ""
    ), sharedImage.nodeId);
    assert.ok(sharedImagePageId, "shared S3 recovery image had no page");
    const peerImage = await waitFor(
      () => pageA.evaluate((nodeId) => {
        const node = window.__figmaViewerDebug?.nodeById?.get?.(nodeId);
        const paint = node?.fills?.find?.((entry) => entry?.type === "IMAGE");
        const imageMap = window.__figmaViewerDebug?.documentImageMapSnapshot?.() || {};
        const runtimeUrl = imageMap[paint?.imageRef] || "";
        return paint && /[?&]X-Amz-Signature=/i.test(runtimeUrl)
          ? { canonicalUrl: paint.imageUrl, runtimeUrl }
          : null;
      }, sharedImage.nodeId),
      "peer did not resolve the S3 recovery image",
      30_000,
    );
    assert.equal(/[?#]/.test(peerImage.canonicalUrl), false);
    try {
      await stopDependency("s3");
      s3Stopped = true;
      await waitForProbe(
        `${REALTIME_BASE}/readyz?strict=1`,
        (probe) => probe.status === 503,
        "S3 outage did not remove realtime from readiness",
      );
      await wait(1100);
      const outageRefresh = await pageB.evaluate(async (assetUrl) => {
        const before = window.__figmaViewerDebug?.documentAssetResolverSnapshot?.()
          ?.assets?.find?.((asset) => asset.canonicalUrl === assetUrl)?.downloadUrl || "";
        await window.__figmaViewerDebug?.forceDocumentAssetRefreshForTest?.(assetUrl);
        await window.__figmaViewerDebug?.waitForDocumentAssetResolverIdle?.();
        const after = window.__figmaViewerDebug?.documentAssetResolverSnapshot?.()
          ?.assets?.find?.((asset) => asset.canonicalUrl === assetUrl)?.downloadUrl || "";
        window.__figmaViewerDebug?.requestDocumentAssetBitmapForTest?.(after);
        return { before, after };
      }, peerImage.canonicalUrl);
      assert.match(outageRefresh.after, /[?&]X-Amz-Signature=/i);
      assert.notEqual(
        outageRefresh.after,
        outageRefresh.before,
        "S3 outage refresh did not mint a new signed URL",
      );
      await waitFor(
        () => pageB.evaluate(() => (
          (window.__figmaViewerDebug?.documentAssetResolverSnapshot?.().renderFailureCount || 0) > 0
        )),
        "S3 outage did not reach the shared-image render failure bridge",
        15_000,
      );
      await addPage(pageB, "S3 room continuity");
      await waitFor(
        async () => await browserPageCount(pageA) === 4,
        "a memory-resident room stopped converging during the S3 outage",
        30_000,
      );
      result.checks.s3OwnedRoomContinuity = true;
    } finally {
      if (s3Stopped) {
        await recoverDependency("s3");
      }
    }
    await pageB.locator(`[data-page-id="${sharedImagePageId}"]`).click();
    const recoveredImage = await waitFor(
      () => pageB.evaluate(async ({ nodeId, canonicalUrl }) => {
        const node = window.__figmaViewerDebug?.nodeById?.get?.(nodeId);
        const paint = node?.fills?.find?.((entry) => entry?.type === "IMAGE");
        const imageMap = window.__figmaViewerDebug?.documentImageMapSnapshot?.() || {};
        const runtimeUrl = imageMap[paint?.imageRef] || "";
        const resolver = window.__figmaViewerDebug?.documentAssetResolverSnapshot?.();
        if (runtimeUrl) {
          window.__figmaViewerDebug?.requestDocumentAssetBitmapForTest?.(runtimeUrl);
        }
        if (
          paint?.imageUrl !== canonicalUrl
          || !/[?&]X-Amz-Signature=/i.test(runtimeUrl)
          || (resolver?.renderFailureCount || 0) !== 0
        ) {
          return null;
        }
        try {
          const response = await fetch(runtimeUrl);
          return response.ok ? { runtimeUrl, status: response.status } : null;
        } catch {
          return null;
        }
      }, {
        nodeId: sharedImage.nodeId,
        canonicalUrl: peerImage.canonicalUrl,
      }),
      "shared image did not re-resolve and render after S3 recovery",
      45_000,
    );
    result.s3SharedImage = {
      nodeId: sharedImage.nodeId,
      canonicalUrl: peerImage.canonicalUrl,
      recoveredStatus: recoveredImage.status,
      refreshedSignature: recoveredImage.runtimeUrl !== peerImage.runtimeUrl,
    };
    result.checks.s3SharedImageRecovery = true;

    await pageB.evaluate(() => window.FigmaViewerComments.open());
    let natsStopped = false;
    let pendingAuthorizationEvent = null;
    let authorizationReplayStartedAt = 0;
    const priorAuthorizationRows = await authorizationOutboxRows(
      fixture.workspaceId,
      meB.body.id,
    );
    const priorAuthorizationIds = new Set(priorAuthorizationRows.map((row) => row.id));
    try {
      await stopDependency("nats");
      natsStopped = true;
      await waitForProbe(
        `${REALTIME_BASE}/readyz?strict=1`,
        (probe) => probe.status === 503,
        "NATS outage did not remove realtime from readiness",
      );
      const commentStartedAt = Date.now();
      const created = await api(`/v1/documents/${fixture.documentId}/comments`, {
        method: "POST",
        token: fixture.token,
        body: {
          body: `NATS bridge healing ${commentStartedAt}`,
          parent_id: null,
          node_id: null,
        },
      });
      await pageB.locator(`[data-comment-id="${created.body.id}"]`).waitFor({
        state: "visible",
        timeout: 22_000,
      });
      result.natsCommentHealMs = Date.now() - commentStartedAt;
      assert.ok(
        result.natsCommentHealMs <= 20_000,
        `missed comment event healed too slowly (${result.natsCommentHealMs}ms)`,
      );
      result.checks.natsCommentPollHealing = true;

      // Commit a real authorization revocation while the broker is absent.
      // Redis's epoch check must fail-close the live tab immediately, while
      // PostgreSQL retains the workspace event until NATS comes back.
      authorizationReplayStartedAt = Date.now();
      const revokedNavigation = pageB.waitForNavigation({
        waitUntil: "domcontentloaded",
        timeout: 30_000,
      });
      await api(`/v1/workspaces/${fixture.workspaceId}/members/${meB.body.id}`, {
        method: "DELETE",
        token: fixture.token,
      });
      pendingAuthorizationEvent = await waitFor(async () => {
        const rows = await authorizationOutboxRows(fixture.workspaceId, meB.body.id);
        return rows.find((row) => (
          !priorAuthorizationIds.has(row.id)
          && row.kind === "authorization_changed"
          && !row.published_at
        )) || null;
      }, "NATS outage did not retain the committed authorization event", 20_000);
      assert.ok(
        pendingAuthorizationEvent.authz_epoch_bumped_at,
        "authorization event was retained without its fail-closed Redis epoch",
      );
      await revokedNavigation;
      await pageB.locator("#viewer-loading-error").waitFor({
        state: "visible",
        timeout: 30_000,
      });
      const revokedSurface = await pageB.evaluate(() => ({
        loadingError: document.querySelector("#viewer-loading-error")?.textContent || "",
        hasViewerDebug: !!window.__viewerDebug,
        hasRealtime: !!window.FigmaViewerRealtime,
        viewerReady: document.body.classList.contains("viewer-ready"),
      }));
      assert.equal(revokedSurface.hasViewerDebug, false);
      assert.equal(revokedSurface.hasRealtime, false);
      assert.equal(revokedSurface.viewerReady, false);
      assert.match(revokedSurface.loadingError, /not found or not accessible/i);
      result.natsAuthorizationRevocation = {
        pending: pendingAuthorizationEvent,
        revokedSurface,
      };
      result.checks.natsAuthorizationFailClosedWhileDown = true;
    } finally {
      if (natsStopped) {
        await recoverDependency("nats");
      }
    }
    const replayedAuthorizationEvent = await waitFor(async () => {
      const rows = await authorizationOutboxRows(fixture.workspaceId, meB.body.id);
      return rows.find((row) => (
        row.id === pendingAuthorizationEvent?.id
        && row.published_at
      )) || null;
    }, "authorization event did not publish after NATS recovery", 30_000);
    result.natsAuthorizationRevocation.replayed = replayedAuthorizationEvent;
    result.natsAuthorizationRevocation.replayMs = Date.now() - authorizationReplayStartedAt;
    result.checks.natsAuthorizationOutboxReplay = true;

    assert.deepEqual(pageErrors, [], "page exceptions occurred during live dependency recovery");
    return result;
  } finally {
    await Promise.all([
      contextA?.close().catch(() => {}),
      contextB?.close().catch(() => {}),
    ]);
    await browser.close().catch(() => {});
    for (const name of Object.keys(CONTAINERS)) {
      const running = await docker(
        "inspect",
        "--format",
        "{{.State.Running}}",
        CONTAINERS[name],
      ).catch(() => "false");
      if (running !== "true") {
        await recoverDependency(name).catch(() => {});
      }
    }
  }
}

async function exerciseDependency(name, fixture) {
  const container = CONTAINERS[name];
  const startedAt = Date.now();
  let stopped = false;
  try {
    await docker("stop", "--time", "1", container);
    stopped = true;
    const stoppedAt = Date.now();

    const apiLiveness = await waitForProbe(
      `${API_BASE}/healthz`,
      (probe) => probe.status === 200,
      `${name}: API liveness failed during outage`,
    );
    const realtimeLiveness = await waitForProbe(
      `${REALTIME_BASE}/healthz`,
      (probe) => probe.status === 200,
      `${name}: realtime liveness failed during outage`,
    );

    const expectedApiReady = name === "s3" ? 200 : 503;
    const apiReady = await waitForProbe(
      `${API_BASE}/readyz?strict=1`,
      (probe) => probe.status === expectedApiReady,
      `${name}: API strict readiness did not reach ${expectedApiReady}`,
    );
    const realtimeReady = await waitForProbe(
      `${REALTIME_BASE}/readyz?strict=1`,
      (probe) => probe.status === 503,
      `${name}: realtime strict readiness did not leave the ready set`,
    );
    const deep = await waitForProbe(
      `${API_BASE}/healthz/deep`,
      (probe) => dependency(probe.body, name)?.status === "fail",
      `${name}: deep health did not identify the failed dependency`,
    );

    let objectUnavailable = null;
    if (name === "s3") {
      try {
        const response = await request(fixture.downloadUrl, { timeoutMs: 3_000 });
        objectUnavailable = response.status >= 500;
      } catch {
        objectUnavailable = true;
      }
      assert.equal(objectUnavailable, true, "S3 object stayed reachable after MinIO stopped");
    }

    const detectedAt = Date.now();
    await docker("start", container);
    stopped = false;
    await waitForContainerHealthy(container);

    const recoveredApi = await waitForProbe(
      `${API_BASE}/readyz?strict=1`,
      (probe) => probe.status === 200,
      `${name}: API strict readiness did not recover`,
      60_000,
    );
    const recoveredRealtime = await waitForProbe(
      `${REALTIME_BASE}/readyz?strict=1`,
      (probe) => probe.status === 200,
      `${name}: realtime strict readiness did not recover`,
      60_000,
    );
    const recoveredDeep = await waitForProbe(
      `${API_BASE}/healthz/deep`,
      (probe) => dependency(probe.body, name)?.status === "ok",
      `${name}: deep health did not recover`,
      60_000,
    );
    await assertFixture(fixture);

    let objectRecovered = null;
    if (name === "s3") {
      const object = await request(fixture.downloadUrl, { timeoutMs: 8_000 });
      objectRecovered = object.status === 200;
      assert.equal(objectRecovered, true, "presigned object did not recover after MinIO restart");
    }

    return {
      container,
      outageDetectionMs: detectedAt - stoppedAt,
      recoveryMs: Date.now() - detectedAt,
      totalMs: Date.now() - startedAt,
      apiLivenessStatus: apiLiveness.status,
      realtimeLivenessStatus: realtimeLiveness.status,
      apiStrictStatusDuringOutage: apiReady.status,
      realtimeStrictStatusDuringOutage: realtimeReady.status,
      deepStatusDuringOutage: deep.status,
      deepDependencyDuringOutage: dependency(deep.body, name),
      apiStrictStatusAfterRecovery: recoveredApi.status,
      realtimeStrictStatusAfterRecovery: recoveredRealtime.status,
      deepDependencyAfterRecovery: dependency(recoveredDeep.body, name),
      objectUnavailable,
      objectRecovered,
    };
  } finally {
    if (stopped) {
      await docker("start", container).catch(() => {});
      await waitForContainerHealthy(container).catch(() => {});
    }
  }
}

async function cleanupFixture(fixture) {
  if (!fixture?.token) return;
  if (fixture.documentId) {
    await api(`/v1/documents/${fixture.documentId}`, {
      method: "DELETE",
      token: fixture.token,
      allowFailure: true,
    }).catch(() => {});
    await api(`/v1/documents/${fixture.documentId}?purge=true`, {
      method: "DELETE",
      token: fixture.token,
      allowFailure: true,
    }).catch(() => {});
  }
  if (fixture.workspaceId) {
    await api(`/v1/workspaces/${fixture.workspaceId}`, {
      method: "DELETE",
      token: fixture.token,
      allowFailure: true,
    }).catch(() => {});
  }
}

async function main() {
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
  const result = {
    startedAt: new Date().toISOString(),
    account: ACCOUNT,
    baseline: null,
    dependencies: {},
    error: null,
  };
  let fixture = null;
  try {
    result.baseline = await assertBaseline();
    fixture = await createFixture();
    result.fixture = {
      workspaceId: fixture.workspaceId,
      documentId: fixture.documentId,
      presignedObject: true,
    };
    for (const name of ["postgres", "redis", "nats", "s3"]) {
      result.dependencies[name] = await exerciseDependency(name, fixture);
    }
    result.liveCollaboration = await exerciseLiveCollaboration(fixture);
    result.completedAt = new Date().toISOString();
    result.elapsedMs = Date.now() - Date.parse(result.startedAt);
    fs.writeFileSync(RESULT_PATH, `${JSON.stringify(result, null, 2)}\n`);
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    result.error = String(error?.stack || error);
    result.completedAt = new Date().toISOString();
    result.elapsedMs = Date.now() - Date.parse(result.startedAt);
    fs.writeFileSync(RESULT_PATH, `${JSON.stringify(result, null, 2)}\n`);
    throw error;
  } finally {
    await cleanupFixture(fixture);
  }
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error.stack || error);
    process.exit(1);
  },
);
