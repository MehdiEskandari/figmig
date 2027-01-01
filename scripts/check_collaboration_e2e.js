#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium, firefox, webkit } = require("playwright");
const { launchNativeSafari } = require("./native-safari-browser");

const ROOT = path.resolve(__dirname, "..");
const API_BASE = process.env.FIGMA_API_BASE || "http://127.0.0.1:8080";
const VIEWER_BASE = process.env.FIGMA_VIEWER_BASE || "http://127.0.0.1:8123";
const CHROME_BIN =
  process.env.CHROME_BIN ||
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const BROWSER_ENGINE = String(
  process.env.FIGMA_QA_BROWSER_ENGINE || "chromium",
).trim().toLowerCase();
const IS_NATIVE_SAFARI = BROWSER_ENGINE === "safari";
const IS_WEBKIT_FAMILY = BROWSER_ENGINE === "webkit" || IS_NATIVE_SAFARI;
const BROWSER_EXECUTABLE = String(
  process.env.FIGMA_QA_BROWSER_EXECUTABLE || "",
).trim();
const BROWSER_PROXY_SERVER = String(
  process.env.FIGMA_QA_PROXY_SERVER || "",
).trim();
const PASSWORD = process.env.FIGMA_QA_PASSWORD || "TestPass123!";
const ACCOUNT_A = process.env.FIGMA_QA_ACCOUNT_A || "qa01-130951@example.local";
const ACCOUNT_B = process.env.FIGMA_QA_ACCOUNT_B || "qa02-130951@example.local";
const PRESERVE_FIXTURE = /^(?:1|true|yes)$/i.test(
  String(process.env.FIGMA_QA_PRESERVE_FIXTURE || ""),
);
const SKIP_OFFLINE_RELOAD = /^(?:1|true|yes)$/i.test(
  String(process.env.FIGMA_QA_SKIP_OFFLINE_RELOAD || ""),
);
const ARTIFACT_DIR = process.env.FIGMA_QA_ARTIFACT_DIR
  ? path.resolve(process.env.FIGMA_QA_ARTIFACT_DIR)
  : path.join(ROOT, "trash", "collaboration-audit", "local-e2e");
const NETWORK_LATENCY_MS = Math.max(0, Number(process.env.FIGMA_QA_NETWORK_LATENCY_MS) || 0);
const NETWORK_JITTER_MS = Math.max(0, Number(process.env.FIGMA_QA_NETWORK_JITTER_MS) || 0);
const NETWORK_DOWNLOAD_KBPS = Math.max(
  0,
  Number(process.env.FIGMA_QA_NETWORK_DOWNLOAD_KBPS) || 0,
);
const NETWORK_UPLOAD_KBPS = Math.max(
  0,
  Number(process.env.FIGMA_QA_NETWORK_UPLOAD_KBPS) || 0,
);
const NAVIGATION_TIMEOUT_MS = Math.max(
  30_000,
  Number(process.env.FIGMA_QA_NAVIGATION_TIMEOUT_MS) || 30_000,
);
const VIEWER_READY_TIMEOUT_MS = Math.max(
  12_000,
  Number(process.env.FIGMA_QA_VIEWER_READY_TIMEOUT_MS) || 12_000,
);
const TRANSPORT_RETRY_ATTEMPTS = Math.max(
  1,
  Number(process.env.FIGMA_QA_TRANSPORT_RETRY_ATTEMPTS)
    || (API_BASE.startsWith("http://127.0.0.1") ? 1 : 3),
);
const TRANSPORT_RETRY_DELAY_MS = Math.max(
  250,
  Number(process.env.FIGMA_QA_TRANSPORT_RETRY_DELAY_MS) || 1_000,
);
const VIEWER_IS_LOOPBACK = new Set(["localhost", "127.0.0.1", "::1"])
  .has(new URL(VIEWER_BASE).hostname);
const HOST_RESOLVER_RULES = String(
  process.env.FIGMA_QA_HOST_RESOLVER_RULES || "",
).trim();
const IGNORE_HTTPS_ERRORS = VIEWER_IS_LOOPBACK || /^(?:1|true|yes)$/i.test(
  String(process.env.FIGMA_QA_IGNORE_HTTPS_ERRORS || ""),
);
const API_BLACKOUT_STORAGE_KEY = "figma.qa.api-blackout";
const NATIVE_SAFARI_CONTEXT_QUERY_KEY = "__figma_native_safari_context";
const NATIVE_SAFARI_API_BLACKOUT_MESSAGE = "FIGMA_QA_SET_API_BLACKOUT";
const nativeSafariExpectedNetworkDiagnostics = { active: false, until: 0 };
const transportRetries = [];

function setNativeSafariExpectedNetworkDiagnostics(active) {
  if (!IS_NATIVE_SAFARI) return;
  nativeSafariExpectedNetworkDiagnostics.active = active === true;
  nativeSafariExpectedNetworkDiagnostics.until = active
    ? Number.POSITIVE_INFINITY
    : Date.now() + 10_000;
}

function isExpectedNativeSafariNetworkDiagnostic(value) {
  if (!IS_NATIVE_SAFARI) return false;
  if (
    !nativeSafariExpectedNetworkDiagnostics.active
    && Date.now() > nativeSafariExpectedNetworkDiagnostics.until
  ) return false;
  const text = String(value || "");
  return /Unhandled Promise Rejection:\s*NetworkError:\s*A network error occurred/i.test(text)
    || /FetchEvent\.respondWith received an error:\s*TypeError:\s*Native Safari QA API blackout/i.test(text)
    || /Fetch API cannot load .*\/v1\//i.test(text)
    || /WebSocket connection .* failed:\s*The network connection was lost/i.test(text);
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function api(pathname, options = {}) {
  let response = null;
  for (let attempt = 1; attempt <= TRANSPORT_RETRY_ATTEMPTS; attempt += 1) {
    try {
      response = await fetch(`${API_BASE}${pathname}`, {
        method: options.method || "GET",
        headers: {
          ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
          ...(options.body ? { "content-type": "application/json" } : {}),
        },
        body: options.body ? JSON.stringify(options.body) : undefined,
      });
      if (![502, 503, 504].includes(response.status) || attempt === TRANSPORT_RETRY_ATTEMPTS) {
        break;
      }
      transportRetries.push({
        kind: "api-gateway",
        pathname,
        attempt,
        status: response.status,
      });
    } catch (error) {
      if (attempt === TRANSPORT_RETRY_ATTEMPTS) throw error;
      transportRetries.push({
        kind: "api-transport",
        pathname,
        attempt,
        error: String(error?.message || error),
      });
    }
    await wait(TRANSPORT_RETRY_DELAY_MS * attempt);
  }
  const text = await response.text();
  let body = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  if (!response.ok && !options.allowFailure) {
    throw new Error(
      `${options.method || "GET"} ${pathname} -> ${response.status}: ${
        typeof body === "string" ? body : JSON.stringify(body)
      }`,
    );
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
    await wait(120);
  }
  throw new Error(`${message}${lastError ? `: ${lastError.message}` : ""}`);
}

async function setNativeSafariApiBlackout(page, enabled) {
  return page.evaluate(async ({ apiBase, contextQueryKey, enabled: active, messageType }) => {
    if (!("serviceWorker" in navigator)) {
      throw new Error("native Safari API blackout requires a service worker");
    }
    const contextToken = new URL(window.location.href).searchParams.get(contextQueryKey);
    if (!contextToken) {
      throw new Error("native Safari page is missing its isolated context token");
    }
    const registration = await navigator.serviceWorker.ready;
    await registration.update().catch(() => {});
    const waitForState = (worker, expected, timeoutMs = 8_000) => new Promise((resolve) => {
      if (!worker || worker.state === expected) {
        resolve();
        return;
      }
      const timer = window.setTimeout(resolve, timeoutMs);
      const changed = () => {
        if (worker.state !== expected) return;
        window.clearTimeout(timer);
        worker.removeEventListener("statechange", changed);
        resolve();
      };
      worker.addEventListener("statechange", changed);
    });
    await waitForState(registration.installing || registration.waiting, "activated");
    const send = (worker) => new Promise((resolve, reject) => {
      if (!worker) {
        reject(new Error("service worker is unavailable"));
        return;
      }
      const channel = new MessageChannel();
      const timer = window.setTimeout(() => {
        channel.port1.close();
        reject(new Error("service worker blackout acknowledgment timed out"));
      }, 2_000);
      channel.port1.onmessage = (event) => {
        window.clearTimeout(timer);
        channel.port1.close();
        if (event.data?.type === messageType && event.data?.ok === true) {
          resolve(event.data);
          return;
        }
        reject(new Error(`service worker rejected API blackout: ${JSON.stringify(event.data)}`));
      };
      worker.postMessage({
        type: messageType,
        enabled: active,
        apiBase,
        contextToken,
      }, [channel.port2]);
    });
    const candidates = [
      navigator.serviceWorker.controller,
      registration.active,
      registration.waiting,
      registration.installing,
    ].filter((worker, index, list) => worker && list.indexOf(worker) === index);
    let lastError = null;
    for (const worker of candidates) {
      try {
        return await send(worker);
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError || new Error("native Safari API blackout worker is unavailable");
  }, {
    apiBase: API_BASE,
    contextQueryKey: NATIVE_SAFARI_CONTEXT_QUERY_KEY,
    enabled,
    messageType: NATIVE_SAFARI_API_BLACKOUT_MESSAGE,
  });
}

async function permissionEventCursor(page) {
  return page.evaluate(() => {
    const documentEvents = window.__docAccessEvents || [];
    const memberEvents = window.__memberPermissionEvents || [];
    const realtime = window.FigmaViewerRealtime?._debug?.() || {};
    return {
      documentEvents: documentEvents.length,
      memberEvents: memberEvents.length,
      documentEventIds: documentEvents.map((event) => String(event?.event_id || '')),
      memberEventIds: memberEvents.map((event) => String(event?.event_id || '')),
      lastDocumentEventId: String(realtime.lastDocAccessEvent?.event_id || ''),
      lastMemberEventId: String(realtime.lastMemberEvent?.event_id || ''),
    };
  });
}

async function waitForPermissionEvent(
  page,
  cursor,
  targetUserId,
  documentKind,
  message,
) {
  const target = String(targetUserId || '');
  try {
    await waitFor(
      () => page.evaluate(({ start, expectedUserId, expectedDocumentKind }) => {
        const realtime = window.FigmaViewerRealtime?._debug?.() || {};
        const documentEvents = [
          ...(window.__docAccessEvents || []),
          realtime.lastDocAccessEvent,
        ].filter(Boolean);
        const memberEvents = [
          ...(window.__memberPermissionEvents || []),
          realtime.lastMemberEvent,
        ].filter(Boolean);
        const isFresh = (event, knownIds, lastId) => {
          const eventId = String(event?.event_id || '');
          if (!eventId) return false;
          return eventId !== String(lastId || '') && !(knownIds || []).includes(eventId);
        };
        return documentEvents.some((event) => (
          event?.kind === expectedDocumentKind
          && String(event?.user_id || '') === expectedUserId
          && isFresh(event, start.documentEventIds, start.lastDocumentEventId)
        )) || memberEvents.some((event) => (
          event?.kind === 'authorization_changed'
          && String(event?.user_id || '') === expectedUserId
          && isFresh(event, start.memberEventIds, start.lastMemberEventId)
        ));
      }, {
        start: cursor,
        expectedUserId: target,
        expectedDocumentKind: documentKind,
      }),
      message,
      30_000,
    );
  } catch (error) {
    const state = await page.evaluate((start) => ({
      cursor: start,
      documentEvents: window.__docAccessEvents || [],
      memberEvents: window.__memberPermissionEvents || [],
      connectionState: window.FigmaViewerRealtime?.connectionState || null,
      access: window.FigmaViewerSessionAccess || null,
      realtime: window.FigmaViewerRealtime?._debug?.() || null,
      bootstrap: window.__figmaRealtimeBootstrap || null,
    }), cursor).catch((stateError) => ({
      evaluationError: String(stateError?.message || stateError),
    }));
    throw new Error(`${error.message}\npermissionEventState=${JSON.stringify(state)}`);
  }
}

async function waitForPreciseDocumentAccessEvent(
  page,
  targetUserId,
  kind,
  expectedRole,
  message,
) {
  const target = String(targetUserId || '');
  try {
    await waitFor(
      () => page.evaluate(({ expectedUserId, expectedKind, role }) => (
        window.__docAccessEvents?.some((event) => (
          event?.kind === expectedKind
          && String(event?.user_id || '') === expectedUserId
          && (role === null || event?.role === role)
        ))
      ), {
        expectedUserId: target,
        expectedKind: kind,
        role: expectedRole,
      }),
      message,
      30_000,
    );
  } catch (error) {
    const state = await page.evaluate(() => ({
      documentEvents: window.__docAccessEvents || [],
      memberEvents: window.__memberPermissionEvents || [],
      sentinel: window.__docAccessNoReloadSentinel || null,
      connectionState: window.FigmaViewerRealtime?.connectionState || null,
      lastDocAccessEvent: window.FigmaViewerRealtime?.lastDocAccessEvent || null,
      access: window.FigmaViewerSessionAccess || null,
      realtime: window.FigmaViewerRealtime?._debug?.() || null,
      bootstrap: window.__figmaRealtimeBootstrap || null,
    })).catch((stateError) => ({
      evaluationError: String(stateError?.message || stateError),
    }));
    throw new Error(`${error.message}\npreciseDocumentAccessState=${JSON.stringify(state)}`);
  }
}

async function probeStaleRealtimeToken(page, session, documentId) {
  return page.evaluate(async ({ realtimeSession, staleDocId }) => {
    const codec = window.FigmaRealtimeCodec;
    return new Promise((resolve) => {
      const result = { closed: false, frames: [], accepted: false, timedOut: false };
      const socket = new WebSocket(realtimeSession.ws_url);
      socket.binaryType = "arraybuffer";
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        resolve(result);
      };
      const timer = window.setTimeout(() => {
        result.timedOut = true;
        try { socket.close(); } catch (_error) { /* best effort */ }
        finish();
      }, 5_000);
      socket.addEventListener("open", () => {
        socket.send(codec.encodeFrame({
          type: "auth",
          jwt: realtimeSession.token,
        }));
        socket.send(codec.encodeFrame({ type: "open_doc", docId: staleDocId }));
      });
      socket.addEventListener("message", (event) => {
        try {
          const frame = codec.decodeFrame(new Uint8Array(event.data));
          result.frames.push(frame.type);
          if (frame.type === "session_status") result.accepted = true;
        } catch (_error) { /* diagnostics only */ }
      });
      socket.addEventListener("close", () => {
        result.closed = true;
        window.clearTimeout(timer);
        finish();
      });
      socket.addEventListener("error", () => {});
    });
  }, { realtimeSession: session, staleDocId: documentId });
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
    ignoreHTTPSErrors: IGNORE_HTTPS_ERRORS,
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

async function openViewer(context, documentId, label) {
  const page = await context.newPage();
  const cdp = BROWSER_ENGINE === "chromium"
    ? await context.newCDPSession(page)
    : null;
  if (cdp) {
    await cdp.send("Network.enable");
    await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  }
  const browserErrors = [];
  const expectedTransportDiagnostics = [];
  const expectedHttpDiagnostics = [];
  const expectedHttpFailures = [];
  const requestFailures = [];
  const httpFailures = [];
  const expectedNetworkState = { offline: false };
  let expectedOfflineFailureUntil = 0;
  const networkProfileEnabled = (
    NETWORK_LATENCY_MS > 0
    || NETWORK_JITTER_MS > 0
    || NETWORK_DOWNLOAD_KBPS > 0
    || NETWORK_UPLOAD_KBPS > 0
  );
  if (networkProfileEnabled && !cdp) {
    throw new Error(
      `network latency/bandwidth emulation requires chromium; received ${BROWSER_ENGINE}`,
    );
  }
  const latencySequence = [
    Math.max(0, NETWORK_LATENCY_MS - NETWORK_JITTER_MS),
    NETWORK_LATENCY_MS,
    NETWORK_LATENCY_MS + NETWORK_JITTER_MS,
    NETWORK_LATENCY_MS,
  ];
  let latencyIndex = 0;
  const applyNetworkProfile = async () => {
    if (!cdp || expectedNetworkState.offline) return;
    if (!networkProfileEnabled) {
      await cdp.send("Network.emulateNetworkConditions", {
        offline: false,
        latency: 0,
        downloadThroughput: -1,
        uploadThroughput: -1,
        connectionType: "none",
      });
      return;
    }
    const latency = latencySequence[latencyIndex % latencySequence.length];
    latencyIndex += 1;
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency,
      downloadThroughput: NETWORK_DOWNLOAD_KBPS > 0
        ? NETWORK_DOWNLOAD_KBPS * 1024 / 8
        : -1,
      uploadThroughput: NETWORK_UPLOAD_KBPS > 0
        ? NETWORK_UPLOAD_KBPS * 1024 / 8
        : -1,
      connectionType: "cellular3g",
    });
  };
  await applyNetworkProfile();
  const jitterTimer = networkProfileEnabled && NETWORK_JITTER_MS > 0
    ? setInterval(() => {
      void applyNetworkProfile().catch(() => {});
    }, 1_000)
    : null;
  let loaderHasParallelCollaboration = null;
  const observePage = (observedPage) => {
    const isExpectedFirefoxRejectedSocket = (value) => (
      BROWSER_ENGINE === "firefox"
      && /The connection to wss?:\/\/[^ ]+\/ws was interrupted while the page was loading/i.test(
        String(value || ""),
      )
      && /debugger eval code/i.test(String(value || ""))
    );
    observedPage.on("pageerror", (error) => {
      const diagnostic = [error?.message, error?.stack, String(error || "")]
        .filter(Boolean)
        .join("\n");
      if (isExpectedFirefoxRejectedSocket(diagnostic)) {
        expectedTransportDiagnostics.push(`${label}: ${error.message}`);
        return;
      }
      if (isExpectedNativeSafariNetworkDiagnostic(diagnostic)) {
        expectedTransportDiagnostics.push(`${label}: ${error.message}`);
        return;
      }
      browserErrors.push(`${label}: ${error.message}`);
    });
    observedPage.on("requestfailed", (request) => {
      requestFailures.push(`${request.failure()?.errorText || "failed"} ${request.url()}`);
    });
    observedPage.on("console", (message) => {
      if (message.type() === "error") {
        const text = message.text();
        if (isExpectedFirefoxRejectedSocket(text)) {
          expectedTransportDiagnostics.push(`${label}: ${text}`);
          return;
        }
        const expectedWebKitTransportDiagnostic = (
          IS_WEBKIT_FAMILY
          && /WebSocket connection to 'wss?:\/\/[^']+\/ws' failed:.*(?:Socket is not connected|Connection reset by peer|The network connection was lost)/is.test(
            text,
          )
        );
        if (expectedWebKitTransportDiagnostic) {
          expectedTransportDiagnostics.push(`${label}: ${text}`);
          return;
        }
        const expectedOfflineFailure = isExpectedNativeSafariNetworkDiagnostic(text) || (
          (
            expectedNetworkState.offline
            || Date.now() <= expectedOfflineFailureUntil
          ) && (
            /net::ERR_(?:FAILED|INTERNET_DISCONNECTED)/i.test(text)
            || /Cross-Origin Request Blocked:.*CORS request did not succeed.*Status code: \(null\)/is.test(text)
            || /WebSocket connection .* failed:.*(?:not connected|offline)/is.test(text)
            || /Failed to load resource: WebKit encountered an internal error/i.test(text)
            || /Failed to load resource: (?:Load failed|The Internet connection appears to be offline)/i.test(text)
          )
        );
        if (!expectedOfflineFailure) {
          browserErrors.push(`${label}: ${text}`);
        }
      }
    });
    observedPage.on("response", async (response) => {
      if (response.status() >= 400) {
        const failure = {
          status: response.status(),
          resourceType: response.request().resourceType(),
          url: response.url(),
        };
        const expectedIndex = expectedHttpFailures.findIndex((rule) => (
          Number(rule.status) === failure.status
          && failure.url.includes(String(rule.urlIncludes || ""))
        ));
        if (expectedIndex >= 0) {
          if (expectedHttpFailures[expectedIndex].repeatable !== true) {
            expectedHttpFailures.splice(expectedIndex, 1);
          }
          expectedHttpDiagnostics.push(failure);
        } else {
          httpFailures.push(failure);
        }
      }
      if (!response.url().endsWith("/design/viewer-loader.js")) return;
      try {
        loaderHasParallelCollaboration = (await response.text()).includes(
          "startDocumentCollaboration(doc, me)",
        );
      } catch {
        loaderHasParallelCollaboration = false;
      }
    });
  };
  observePage(page);
  const viewerUrl = `${VIEWER_BASE}/design/?doc=${documentId}`;
  for (let attempt = 1; attempt <= TRANSPORT_RETRY_ATTEMPTS; attempt += 1) {
    try {
      await page.goto(viewerUrl, {
        waitUntil: "domcontentloaded",
        timeout: NAVIGATION_TIMEOUT_MS,
      });
      break;
    } catch (error) {
      if (attempt === TRANSPORT_RETRY_ATTEMPTS) throw error;
      transportRetries.push({
        kind: "viewer-navigation",
        label,
        attempt,
        error: String(error?.message || error).split("\n")[0],
      });
      await page.goto("about:blank", {
        waitUntil: "commit",
        timeout: 5_000,
      }).catch(() => {});
      await wait(TRANSPORT_RETRY_DELAY_MS * attempt);
    }
  }
  try {
    await waitFor(
      () => page.evaluate(() => (
        !!window.__viewerDebug
        && window.FigmaViewerRealtime?.isReady?.() === true
      )),
      `${label} realtime viewer did not become ready`,
      VIEWER_READY_TIMEOUT_MS,
    );
  } catch (error) {
    const state = await page.evaluate(() => ({
      href: window.location.href,
      title: document.title,
      bodyClass: document.body.className,
      status: document.querySelector("#viewer-shell-status")?.textContent || "",
      loading: document.querySelector("#viewer-loading-label")?.textContent || "",
      loadingError: document.querySelector("#viewer-loading-error")?.textContent || "",
      hasDebug: !!window.__viewerDebug,
      hasRealtime: !!window.FigmaViewerRealtime,
      stackGlobals: {
        codec: !!window.FigmaRealtimeCodec,
        client: !!window.FigmaRealtime,
        sync: !!window.FigmaRealtimeSync,
        outbox: !!window.FigmaRealtimeOutbox,
        spotlight: !!window.FigmaSpotlight,
      },
      connectionState: window.FigmaViewerRealtime?.connectionState || null,
      diagnostics: window.FigmaViewerRealtime?.diagnostics?.() || null,
      bootstrap: window.__figmaRealtimeBootstrap || null,
      yjsReady: window.__yjsReady,
      hasYjs: !!window.Y,
      authPresent: !!window.localStorage.getItem("figma.auth"),
    })).catch(() => null);
    if (state) {
      state.loaderHasParallelCollaboration = loaderHasParallelCollaboration;
    }
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, `${label.toLowerCase()}-startup-failure.png`),
      fullPage: true,
    }).catch(() => {});
    throw new Error(
      `${error.message}\nstate=${JSON.stringify(state)}\nerrors=${browserErrors.join("\n")}\nrequestFailures=${requestFailures.join("\n")}`,
    );
  }
  return {
    page,
    browserErrors,
    expectedTransportDiagnostics,
    expectedHttpDiagnostics,
    httpFailures,
    observePage,
    setExpectedOffline(value) {
      expectedNetworkState.offline = value === true;
      expectedOfflineFailureUntil = expectedNetworkState.offline
        ? Number.POSITIVE_INFINITY
        : Date.now() + 5_000;
    },
    expectHttpFailure(rule) {
      expectedHttpFailures.push({ ...rule });
    },
    async setOffline(value) {
      expectedNetworkState.offline = value === true;
      expectedOfflineFailureUntil = expectedNetworkState.offline
        ? Number.POSITIVE_INFINITY
        : Date.now() + 5_000;
      await context.setOffline(expectedNetworkState.offline);
      if (expectedNetworkState.offline) {
        // Context-level offline state updates navigator.onLine, while this
        // page-scoped command also overrides the active throttling profile.
        // Applying both prevents a previous latency rule from winning during
        // the service-worker/offline-cache reload proof.
        if (cdp) await cdp.send("Network.emulateNetworkConditions", {
          offline: true,
          latency: 0,
          downloadThroughput: 0,
          uploadThroughput: 0,
          connectionType: "none",
        });
      } else {
        await applyNetworkProfile();
      }
    },
    stopNetworkProfile() {
      if (jitterTimer) clearInterval(jitterTimer);
    },
  };
}

async function addPage(page, name) {
  await page.locator("#add-page-button").click();
  const input = page.locator("[data-page-rename-input]").last();
  await input.waitFor({ state: "visible" });
  await input.fill(name);
  await input.press("Enter");
  return page.evaluate(() => window.__viewerDebug?.getStateSnapshot?.().pageId || "");
}

async function pageCount(page) {
  return page.locator("[data-page-id]").count();
}

async function activePageId(page) {
  return page.evaluate(() => window.__viewerDebug?.getStateSnapshot?.().pageId || "");
}

async function moveCaretToEnd(locator) {
  await locator.evaluate((input) => {
    const end = input.value.length;
    input.focus();
    input.setSelectionRange(end, end);
  });
}

function commentThreadCard(page, commentId) {
  return page.locator(
    `#viewer-comments-panel [data-vc-thread-id="${commentId}"]`,
  );
}

function commentThreadSurface(page, commentId) {
  return commentThreadCard(page, commentId).locator('[data-vc-thread-surface]');
}

function expandedCommentThread(page, commentId) {
  return page.locator(`[data-comment-thread-dialog="${commentId}"]`);
}

async function clickUntilVisible(trigger, target, message, options = {}) {
  const attempts = Math.max(1, Number(options.attempts) || 3);
  const attemptTimeout = Math.max(250, Number(options.attemptTimeout) || 4_000);
  let lastError = null;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (await target.isVisible()) return;
    await trigger.click();
    try {
      await target.waitFor({ state: 'visible', timeout: attemptTimeout });
      return;
    } catch (error) {
      lastError = error;
    }
  }
  throw new Error(`${message}${lastError ? `: ${lastError.message}` : ''}`);
}

async function main() {
  const startedAt = Date.now();
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
  const tokensA = await login(ACCOUNT_A);
  const tokensB = await login(ACCOUNT_B);
  const meA = (await api("/v1/me", { token: tokensA.access_token })).body;
  const meB = (await api("/v1/me", { token: tokensB.access_token })).body;

  let workspaceId = "";
  let projectId = "";
  let documentId = "";
  let browser = null;
  let duplicatePresenceContext = null;
  const evidence = {
    accounts: [ACCOUNT_A, ACCOUNT_B],
    browserEngine: BROWSER_ENGINE,
    fixturePreserved: PRESERVE_FIXTURE,
    checks: {},
    browserErrors: [],
    transportRetries,
    networkProfile: {
      latencyMs: NETWORK_LATENCY_MS,
      jitterMs: NETWORK_JITTER_MS,
      downloadKbps: NETWORK_DOWNLOAD_KBPS,
      uploadKbps: NETWORK_UPLOAD_KBPS,
      blackoutRecovery: true,
      offlineReopenMode: IS_WEBKIT_FAMILY
        ? "api-fetch-blackout"
        : "full-network-offline",
    },
  };

  try {
    const workspace = (await api("/v1/workspaces", {
      method: "POST",
      token: tokensA.access_token,
      body: { name: `Collaboration E2E ${new Date().toISOString()}` },
    })).body;
    workspaceId = workspace.id;
    await api(`/v1/workspaces/${workspaceId}/members`, {
      method: "POST",
      token: tokensA.access_token,
      body: { user_id: meB.id, role: "editor" },
    });
    const project = (await api(`/v1/workspaces/${workspaceId}/projects`, {
      method: "POST",
      token: tokensA.access_token,
      body: { name: "Collaboration E2E Project" },
    })).body;
    projectId = project.id;
    const document = (await api("/v1/documents", {
      method: "POST",
      token: tokensA.access_token,
      body: {
        workspace_id: workspaceId,
        project_id: null,
        name: "Collaboration E2E",
        draft: false,
        kind: "design",
      },
    })).body;
    documentId = document.id;
    evidence.workspaceId = workspaceId;
    evidence.projectId = projectId;
    evidence.documentId = documentId;
    fs.writeFileSync(
      path.join(ARTIFACT_DIR, "fixture.json"),
      `${JSON.stringify({
        accounts: [ACCOUNT_A, ACCOUNT_B],
        workspaceId,
        projectId,
        documentId,
        preserved: PRESERVE_FIXTURE,
      }, null, 2)}\n`,
    );

    if (IS_NATIVE_SAFARI) {
      browser = await launchNativeSafari({ viewport: { width: 1440, height: 960 } });
    } else {
      const browserType = { chromium, firefox, webkit }[BROWSER_ENGINE];
      assert.ok(
        browserType,
        `FIGMA_QA_BROWSER_ENGINE must be chromium, firefox, webkit, or safari; received ${BROWSER_ENGINE}`,
      );
      const launchOptions = { headless: true };
      if (BROWSER_PROXY_SERVER) {
        launchOptions.proxy = { server: BROWSER_PROXY_SERVER };
      }
      if (BROWSER_EXECUTABLE) {
        launchOptions.executablePath = BROWSER_EXECUTABLE;
      } else if (BROWSER_ENGINE === "chromium") {
        launchOptions.executablePath = CHROME_BIN;
      }
      if (BROWSER_ENGINE === "chromium") {
        launchOptions.args = [
          "--disable-background-timer-throttling",
          ...(IGNORE_HTTPS_ERRORS ? ["--ignore-certificate-errors"] : []),
          ...(HOST_RESOLVER_RULES
            ? [`--host-resolver-rules=${HOST_RESOLVER_RULES}`]
            : []),
        ];
      }
      browser = await browserType.launch(launchOptions);
    }
    const contextA = await createContext(browser, tokensA);
    const contextB = await createContext(browser, tokensB);
    const a = await openViewer(contextA, documentId, "A");
    const b = await openViewer(contextB, documentId, "B");

    // The owner Share surface is backed by the actual public-token state.
    // Exercise the complete settings lifecycle on this disposable document:
    // private -> public viewer -> anonymous preview/session -> private again.
    await a.page.locator('#inspector-share-trigger').click();
    const ownerAudienceButton = a.page.locator('[data-share-modal-action="audience-settings"]');
    await ownerAudienceButton.waitFor({ state: 'visible' });
    await waitFor(
      async () => (await ownerAudienceButton.getAttribute('aria-busy')) === 'false',
      'owner public-access summary did not settle',
    );
    assert.match(await ownerAudienceButton.textContent(), /Only invited people/i);
    const ownerShareBaseState = await a.page.evaluate(() => {
      const rect = (selector) => {
        const box = document.querySelector(selector)?.getBoundingClientRect?.();
        return box ? { x: box.x, y: box.y, width: box.width, height: box.height } : null;
      };
      return {
        title: document.querySelector('.share-modal-title')?.textContent?.trim() || '',
        stack: rect('.share-modal-stack'),
        audience: rect('[data-share-modal-action="audience-settings"]'),
        selfRole: document.querySelector('.share-modal-user-row .share-modal-user-role')
          ?.textContent?.trim() || '',
        inviteDisabled: document.querySelector('.share-modal-invite-button')?.disabled,
        draftBanner: document.querySelector('.share-modal-banner-message')?.textContent?.trim() || '',
        moveFileLabel: document.querySelector('[data-share-modal-action="move-file"]')
          ?.textContent?.trim() || '',
        actionLabels: Array.from(document.querySelectorAll('.share-modal-row-label'))
          .map((element) => element.textContent?.trim() || ''),
      };
    });
    assert.equal(ownerShareBaseState.title, 'Share this file');
    assert.equal(ownerShareBaseState.stack.width, 480);
    assert.equal(ownerShareBaseState.stack.height, 410);
    assert.equal(ownerShareBaseState.audience.width, 496);
    assert.equal(ownerShareBaseState.audience.height, 36);
    assert.equal(ownerShareBaseState.selfRole, 'owner');
    assert.equal(ownerShareBaseState.inviteDisabled, true);
    assert.equal(
      ownerShareBaseState.draftBanner,
      'To invite people to edit, move this draft into your projects.',
    );
    assert.equal(ownerShareBaseState.moveFileLabel, 'Move file');
    assert.deepEqual(ownerShareBaseState.actionLabels, [
      'Publish to Community',
      'Copy Dev Mode link',
      'Copy prototype link',
      'Get embed code',
    ]);

    await ownerAudienceButton.click();
    const audienceSelect = a.page.locator('[data-share-settings-audience]');
    await audienceSelect.waitFor({ state: 'visible' });
    assert.equal(await audienceSelect.inputValue(), 'invited');
    assert.equal(
      await a.page.locator('[data-share-settings-role][value="editor"]').isDisabled(),
      true,
      'draft Share settings exposed public edit access',
    );
    assert.equal(
      await a.page.locator('[data-share-settings-password]').isDisabled(),
      true,
      'unimplemented password protection was actionable',
    );
    const shareSettingsSave = a.page.locator('[data-share-modal-action="settings-save"]');
    assert.equal(await shareSettingsSave.isDisabled(), true);
    await audienceSelect.selectOption('anyone');
    assert.equal(await shareSettingsSave.isEnabled(), true);
    const publicCreateResponse = a.page.waitForResponse((response) => (
      response.url().endsWith(`/v1/documents/${documentId}/share-tokens`)
      && response.request().method() === 'POST'
    ));
    await shareSettingsSave.click();
    const publicCreate = await publicCreateResponse;
    assert.equal(publicCreate.status(), 201);
    const createdPublicToken = await publicCreate.json();
    assert.match(createdPublicToken.token, /^fmshr_/);
    assert.equal(createdPublicToken.role, 'viewer');
    await waitFor(
      async () => /Anyone\s*can view/i.test((await ownerAudienceButton.textContent()) || ''),
      'owner Share summary did not expose the active public-viewer permission',
    );
    const publicPreview = await api(`/v1/share/${createdPublicToken.token}`);
    assert.equal(publicPreview.body.document_id, documentId);
    assert.equal(publicPreview.body.role, 'viewer');
    const publicSession = await api(`/v1/share/${createdPublicToken.token}/session`, {
      method: 'POST',
      body: {},
    });
    assert.equal(publicSession.body.role, 'viewer');
    assert.equal(typeof publicSession.body.token, 'string');

    await ownerAudienceButton.click();
    await audienceSelect.selectOption('invited');
    const publicRevokeResponse = a.page.waitForResponse((response) => (
      response.url().includes(`/v1/documents/${documentId}/share-tokens/`)
      && response.request().method() === 'DELETE'
    ));
    await shareSettingsSave.click();
    assert.equal((await publicRevokeResponse).status(), 204);
    await waitFor(
      async () => /Only invited people/i.test((await ownerAudienceButton.textContent()) || ''),
      'owner Share summary did not return to invited-only after revocation',
    );
    const revokedPublicPreview = await api(`/v1/share/${createdPublicToken.token}`, {
      allowFailure: true,
    });
    assert.equal(revokedPublicPreview.response.status, 401);
    const activePublicTokens = await api(`/v1/documents/${documentId}/share-tokens`, {
      token: tokensA.access_token,
    });
    assert.equal(activePublicTokens.body.tokens.length, 0);

    // The draft banner is actionable. Match Figma's documented canvas flow:
    // open a searchable project picker, choose a destination, and confirm.
    await a.page.locator('[data-share-modal-action="move-file"]').click();
    const moveForm = a.page.locator('[data-share-move-form]');
    await moveForm.waitFor({ state: 'visible' });
    assert.equal(
      (await a.page.locator('#share-move-title').textContent())?.trim(),
      'Move file',
    );
    const moveSearch = a.page.locator('[data-share-move-search]');
    await moveSearch.waitFor({ state: 'visible' });
    await waitFor(
      () => a.page.locator(`[data-share-move-project="${projectId}"]`).count(),
      'destination project did not load in the Move file picker',
    );
    const destinationProject = a.page.locator(`[data-share-move-project="${projectId}"]`);
    assert.equal(await destinationProject.getAttribute('role'), 'radio');
    assert.equal(await destinationProject.getAttribute('aria-checked'), 'true');
    assert.match(await destinationProject.textContent(), /Collaboration E2E Project/);
    const moveSubmit = moveForm.locator('button[type="submit"]');
    assert.equal(await moveSubmit.isEnabled(), true);

    await moveSearch.fill('no-project-with-this-name');
    const emptyMoveSearchState = a.page.locator('.share-move-empty[role="status"]');
    await emptyMoveSearchState.waitFor({ state: 'visible' });
    assert.equal((await emptyMoveSearchState.textContent())?.trim(), 'No matching projects.');
    assert.equal(await moveSubmit.isDisabled(), true);
    await moveSearch.fill('Collaboration');
    await destinationProject.waitFor({ state: 'visible' });
    await destinationProject.click();
    assert.equal(await destinationProject.getAttribute('aria-checked'), 'true');

    const moveResponsePromise = a.page.waitForResponse((response) => (
      response.url().endsWith(`/v1/documents/${documentId}`)
      && response.request().method() === 'PATCH'
    ));
    await moveSubmit.click();
    const moveResponse = await moveResponsePromise;
    assert.equal(moveResponse.status(), 200);
    const movePayload = await moveResponse.json();
    assert.equal(movePayload.project_id, projectId);
    await a.page.locator('[data-share-modal-action="audience-settings"]').waitFor({ state: 'visible' });
    assert.equal(await a.page.locator('.share-modal-banner').count(), 0);
    assert.match(
      (await a.page.locator('.share-modal-toast').textContent()) || '',
      /Moved to Collaboration E2E Project/,
    );
    const movedDocument = await api(`/v1/documents/${documentId}`, {
      token: tokensA.access_token,
    });
    assert.equal(movedDocument.body.project_id, projectId);

    // The canvas file menu is the second documented entry point and reuses
    // the same picker. Moving back to Drafts proves the nullable destination
    // contract and restores this test's original projectless baseline.
    await a.page.locator('[data-share-modal-action="close"]').click();
    await a.page.locator('#sidebar-title-menu-trigger').click();
    const sidebarMoveFile = a.page.locator('[data-sidebar-project-menu-action="move-file"]');
    await sidebarMoveFile.waitFor({ state: 'visible' });
    await sidebarMoveFile.click();
    await moveForm.waitFor({ state: 'visible' });
    const draftsDestination = a.page.locator('[data-share-move-project="__drafts__"]');
    await draftsDestination.waitFor({ state: 'visible' });
    assert.equal(await draftsDestination.getAttribute('aria-checked'), 'true');
    const moveToDraftsResponsePromise = a.page.waitForResponse((response) => (
      response.url().endsWith(`/v1/documents/${documentId}`)
      && response.request().method() === 'PATCH'
    ));
    await moveSubmit.click();
    const moveToDraftsResponse = await moveToDraftsResponsePromise;
    assert.equal(moveToDraftsResponse.status(), 200);
    const moveToDraftsPayload = await moveToDraftsResponse.json();
    assert.equal(moveToDraftsPayload.project_id, null);
    await a.page.locator('[data-share-modal-action="move-file"]').waitFor({ state: 'visible' });
    const draftDocumentAgain = await api(`/v1/documents/${documentId}`, {
      token: tokensA.access_token,
    });
    assert.equal(draftDocumentAgain.body.project_id, null);
    evidence.shareMoveFile = {
      projectId,
      responseStatus: moveResponse.status(),
      bannerRemoved: true,
      persistedProjectId: movedDocument.body.project_id,
      sidebarEntryPoint: true,
      movedBackToDraftsStatus: moveToDraftsResponse.status(),
      finalProjectId: draftDocumentAgain.body.project_id,
    };
    evidence.checks.shareMoveFileLifecycle = true;

    evidence.publicShareSettings = {
      base: ownerShareBaseState,
      activeRole: publicPreview.body.role,
      revokedStatus: revokedPublicPreview.response.status,
    };
    evidence.checks.shareSettingsPrivateState = true;
    evidence.checks.shareSettingsPublicViewerLifecycle = true;
    evidence.checks.publicViewerSession = true;
    evidence.checks.publicShareRevocation = true;
    await a.page.locator('[data-share-modal-action="close"]').click();

    await a.page.mouse.move(520, 420);
    await b.page.mouse.move(720, 460);
    await waitFor(
      () => a.page.evaluate((userId) => (
        window.FigmaViewerRealtime?.viewers?.some((viewer) => viewer.user_id === userId)
      ), meB.id),
      "A did not observe B in the presence roster",
    );
    evidence.checks.presence = true;
    await a.page.locator(
      `[data-peer-cursor-user-id="${meB.id}"]`,
    ).waitFor({ state: "visible" });
    evidence.checks.cursorWorldProjection = true;

    // Figma's participant roster is identity-owned even though transport
    // presence remains connection-owned. Open a second authenticated B
    // context so Redis/API truth contains two distinct sessions, then prove
    // the runtime pill, participant row, follow target, and nested action
    // target remain one human collaborator in every supported engine.
    duplicatePresenceContext = await createContext(browser, tokensB);
    const duplicateB = await openViewer(
      duplicatePresenceContext,
      documentId,
      "B duplicate presence",
    );
    await duplicateB.page.mouse.move(760, 500);
    const duplicateServerSessions = await waitFor(async () => {
      const payload = (await api(`/v1/documents/${documentId}/viewers`, {
        token: tokensA.access_token,
      })).body;
      const sessions = (payload?.viewers || []).filter(
        (viewer) => String(viewer?.user_id || "") === String(meB.id),
      );
      return sessions.length >= 2
        && new Set(sessions.map((viewer) => String(viewer?.session_id || ""))).size >= 2
        ? sessions
        : null;
    }, "the viewers API did not retain both of B's transport sessions");
    await waitFor(
      () => a.page.evaluate((peerUserId) => (
        (window.FigmaViewerRealtime?.viewers || []).filter(
          (viewer) => String(viewer?.user_id || "") === peerUserId,
        ).length === 1
      ), String(meB.id)),
      "A did not collapse B's duplicate transport sessions by user identity",
    );

    const profileTrigger = a.page.locator("#inspector-profile-trigger");
    const profileMenu = a.page.locator("#inspector-profile-menu");
    await clickUntilVisible(
      profileTrigger,
      profileMenu,
      "A did not open the multiplayer profile menu for roster deduplication",
    );
    const duplicateParticipantRows = profileMenu.locator(
      `[data-profile-participant-row][data-user-id="${meB.id}"]`,
    );
    const duplicateFollowTargets = profileMenu.locator(
      `[data-profile-participant-follow][data-user-id="${meB.id}"]`,
    );
    const duplicateMoreTargets = profileMenu.locator(
      `[data-profile-peer-more][data-user-id="${meB.id}"]`,
    );
    const duplicateTopPeerAvatars = a.page.locator(
      "[data-profile-peer-stack] > .inspector-profile-avatar.is-peer",
    );
    assert.equal(await duplicateTopPeerAvatars.count(), 1);
    assert.equal(await duplicateParticipantRows.count(), 1);
    assert.equal(await duplicateFollowTargets.count(), 1);
    assert.equal(await duplicateMoreTargets.count(), 1);
    assert.equal(
      (await profileMenu.locator("[data-profile-participant-status]").textContent())?.trim(),
      "1 user found",
    );
    const visibleRosterBeforeClose = await a.page.evaluate((peerUserId) => ({
      viewerCount: (window.FigmaViewerRealtime?.viewers || []).filter(
        (viewer) => String(viewer?.user_id || "") === peerUserId,
      ).length,
      topPeerAvatars: document.querySelectorAll(
        "[data-profile-peer-stack] > .inspector-profile-avatar.is-peer",
      ).length,
      participantRows: document.querySelectorAll(
        `[data-profile-participant-row][data-user-id="${peerUserId}"]`,
      ).length,
      followTargets: document.querySelectorAll(
        `[data-profile-participant-follow][data-user-id="${peerUserId}"]`,
      ).length,
      moreTargets: document.querySelectorAll(
        `[data-profile-peer-more][data-user-id="${peerUserId}"]`,
      ).length,
      triggerLabel: document.querySelector("#inspector-profile-trigger")?.getAttribute("aria-label") || "",
      representativeSessionId: document.querySelector(
        `[data-profile-participant-row][data-user-id="${peerUserId}"]`,
      )?.getAttribute("data-session-id") || "",
    }), String(meB.id));
    await a.page.screenshot({
      path: path.join(ARTIFACT_DIR, "presence-roster-identity-deduplication.png"),
      fullPage: true,
    });
    await profileTrigger.click();
    await profileMenu.waitFor({ state: "hidden" });

    await duplicatePresenceContext.close();
    duplicatePresenceContext = null;
    const remainingServerSessions = await waitFor(async () => {
      const payload = (await api(`/v1/documents/${documentId}/viewers`, {
        token: tokensA.access_token,
      })).body;
      const sessions = (payload?.viewers || []).filter(
        (viewer) => String(viewer?.user_id || "") === String(meB.id),
      );
      return sessions.length === 1 ? sessions : null;
    }, "B's closed duplicate transport session remained in the viewers API");
    await waitFor(
      () => a.page.evaluate((peerUserId) => (
        (window.FigmaViewerRealtime?.viewers || []).filter(
          (viewer) => String(viewer?.user_id || "") === peerUserId,
        ).length === 1
      ), String(meB.id)),
      "closing B's duplicate session removed the remaining visible collaborator",
    );
    evidence.presenceRosterIdentityDeduplication = {
      serverSessionsWhileDuplicated: duplicateServerSessions.length,
      distinctServerSessionIds: new Set(
        duplicateServerSessions.map((viewer) => String(viewer?.session_id || "")),
      ).size,
      visibleRosterBeforeClose,
      serverSessionsAfterClose: remainingServerSessions.length,
      visibleCollaboratorRetainedAfterClose: true,
    };
    evidence.checks.presenceRosterIdentityDeduplication = true;

    const cursorLimitState = await a.page.evaluate(() => {
      const controller = window.FigmaCursorLimit?.createCursorLimitController?.({
        document,
        documentId: 'collaboration-e2e-cursor-limit',
        storage: window.sessionStorage,
      });
      window.__collaborationE2ECursorLimit = controller;
      return controller?.apply?.({
        mode: 'view',
        reason: 'editor_limit',
        participants: 201,
        editors: 200,
      }) || null;
    });
    assert.equal(cursorLimitState?.hidden, true, "cursor-limit controller did not enter hidden state");
    const cursorLimitDialog = a.page.locator('[data-cursor-limit-dialog="true"]');
    const cursorLimitBanner = a.page.locator('[data-cursor-limit-banner="true"]');
    await cursorLimitDialog.waitFor({ state: "visible" });
    await cursorLimitBanner.waitFor({ state: "visible" });
    await a.page.screenshot({
      path: path.join(ARTIFACT_DIR, "cursor-limit-notification.png"),
      fullPage: true,
    });
    await a.page.locator('[data-cursor-limit-done="true"]').click();
    await cursorLimitDialog.waitFor({ state: "detached" });
    assert.equal(await cursorLimitBanner.isVisible(), true, "dismissing the dialog removed the durable banner");
    await a.page.evaluate(() => {
      window.__collaborationE2ECursorLimit?.apply?.({
        mode: 'edit',
        reason: '',
        participants: 199,
        editors: 199,
      });
      window.__collaborationE2ECursorLimit?.destroy?.();
      delete window.__collaborationE2ECursorLimit;
    });
    await cursorLimitBanner.waitFor({ state: "detached" });
    evidence.checks.cursorLimitNotificationLifecycle = true;

    // Cursor chat is an awareness-only multiplayer surface: every keystroke
    // is visible to peers, Enter clears without leaving the mode, Escape
    // exits, and idle chat disappears after Figma's five-second lifetime.
    await b.page.keyboard.press("/");
    const localCursorChatInput = b.page.locator("[data-local-cursor-chat-input]");
    await localCursorChatInput.waitFor({ state: "visible" });
    assert.equal(await localCursorChatInput.getAttribute("maxlength"), "50");
    const cursorChatMessage = `Live cursor chat ${Date.now()}`;
    await localCursorChatInput.fill(cursorChatMessage);
    const peerCursorChat = a.page.locator(
      `[data-peer-cursor-user-id="${meB.id}"] [data-peer-cursor-chat]`,
    );
    const peerCursorChatText = async () => {
      if (IS_NATIVE_SAFARI) {
        return a.page.evaluateBackground((peerUserId) => (
          document.querySelector(
            `[data-peer-cursor-user-id="${peerUserId}"] [data-peer-cursor-chat]`,
          )?.textContent ?? null
        ), meB.id);
      }
      return (await peerCursorChat.count()) > 0
        ? peerCursorChat.textContent()
        : null;
    };
    const peerCursorChatCount = () => (
      IS_NATIVE_SAFARI
        ? a.page.evaluateBackground((peerUserId) => (
          document.querySelectorAll(
            `[data-peer-cursor-user-id="${peerUserId}"] [data-peer-cursor-chat]`,
          ).length
        ), meB.id)
        : peerCursorChat.count()
    );
    const peerCursorPresenceCount = () => (
      IS_NATIVE_SAFARI
        ? a.page.evaluateBackground((peerUserId) => (
          document.querySelectorAll(`[data-peer-cursor-user-id="${peerUserId}"]`).length
        ), meB.id)
        : a.page.locator(`[data-peer-cursor-user-id="${meB.id}"]`).count()
    );
    try {
      await waitFor(
        async () => (await peerCursorChatText()) === cursorChatMessage,
        "A did not receive B's live cursor-chat text",
      );
    } catch (error) {
      const cursorChatFailureState = await Promise.all([
        (IS_NATIVE_SAFARI ? a.page.evaluateBackground.bind(a.page) : a.page.evaluate.bind(a.page))((peerUserId) => ({
          role: "receiver",
          visibilityState: document.visibilityState,
          hasFocus: document.hasFocus(),
          connectionState: window.FigmaViewerRealtime?.connectionState || null,
          viewers: window.FigmaViewerRealtime?.viewers || [],
          peerCursor: document.querySelector(
            `[data-peer-cursor-user-id="${peerUserId}"]`,
          )?.outerHTML?.slice(0, 1_000) || null,
        }), meB.id),
        b.page.evaluate(() => {
          const input = document.querySelector("[data-local-cursor-chat-input]");
          return {
            role: "sender",
            visibilityState: document.visibilityState,
            hasFocus: document.hasFocus(),
            connectionState: window.FigmaViewerRealtime?.connectionState || null,
            inputConnected: input?.isConnected === true,
            inputVisible: !!input && !input.hidden,
            inputValue: input?.value || "",
            activeElement: document.activeElement === input,
            cursorChat: window.FigmaViewerRealtime?.cursorChat || null,
            realtime: window.FigmaViewerRealtime?._debug?.() || null,
          };
        }),
      ]).catch((stateError) => [{
        evaluationError: String(stateError?.message || stateError),
      }]);
      throw new Error(
        `${error.message}\ncursorChatFailureState=${JSON.stringify(cursorChatFailureState)}`,
      );
    }
    if (IS_NATIVE_SAFARI) {
      // SafariDriver represents the two isolated accounts as tabs in one
      // browser window. Activating A for a WebDriver screenshot would blur B,
      // correctly closing B's transient cursor chat before Enter/Escape and
      // idle-expiry can be tested. The BiDi read above observes A in the
      // background without changing either product lifecycle.
      evidence.nativeCursorChatBackgroundObservation = true;
    } else {
      await peerCursorChat.screenshot({
        path: path.join(ARTIFACT_DIR, "cursor-chat-live.png"),
      });
    }

    if (IS_NATIVE_SAFARI && !(await localCursorChatInput.isVisible())) {
      const nativeCursorChatState = await b.page.evaluate(() => {
        const input = document.querySelector('[data-local-cursor-chat-input]');
        return {
          activeElement: document.activeElement === input,
          inputConnected: input?.isConnected === true,
          inputValue: input?.value || '',
          rootHidden: input?.closest('[data-local-cursor-chat]')?.hidden ?? null,
          visibilityState: document.visibilityState,
          documentHasFocus: document.hasFocus(),
          realtimeCursorChat: window.FigmaViewerRealtime?.cursorChat || null,
        };
      });
      throw new Error(
        `Native Safari cursor chat closed during peer observation: ${JSON.stringify(nativeCursorChatState)}`,
      );
    }
    await localCursorChatInput.press("Enter");
    await waitFor(
      async () => (
        await localCursorChatInput.isVisible()
        && (await localCursorChatInput.inputValue()) === ""
        && (await peerCursorChatCount()) === 0
      ),
      "Enter did not clear the peer message while keeping B's local mode active",
    );
    const replacementCursorChat = "replacement message";
    await localCursorChatInput.fill(replacementCursorChat);
    await waitFor(
      async () => (await peerCursorChatText()) === replacementCursorChat,
      "A did not receive B's replacement cursor-chat text",
    );
    await localCursorChatInput.press("Escape");
    await waitFor(
      async () => (await peerCursorChatCount()) === 0,
      "Escape did not remove B's cursor chat from A",
    );
    evidence.checks.cursorChatRealtime = true;
    evidence.checks.cursorChatEnterEscape = true;

    // Live Figma exposes cursor chat from the blank-canvas context menu in
    // addition to the slash shortcut. Prove the exact compact menu, direct
    // peer delivery from that entry point, and the three documented exit
    // paths: canvas click, tool switch, and opening another menu.
    const cursorChatCanvas = b.page.locator('#scene-stage');
    await b.page.mouse.move(720, 460);
    await cursorChatCanvas.click({
      button: 'right',
      position: { x: 640, y: 360 },
    });
    const cursorChatCanvasMenu = b.page.locator('#context-menu');
    await cursorChatCanvasMenu.waitFor({ state: 'visible' });
    const cursorChatCanvasMenuItems = cursorChatCanvasMenu.locator('[role="menuitemcheckbox"]');
    assert.deepEqual(
      (await cursorChatCanvasMenuItems.allTextContents()).map((value) => value.replace(/\s+/g, ' ').trim()),
      [
        'Show/Hide UI ⌘\\',
        'Show/Hide comments ⇧C',
        'Cursor chat /',
        'Actions… ⌘K',
      ],
    );
    const cursorChatCanvasMenuGeometry = await cursorChatCanvasMenu.evaluate((menu) => {
      const rect = menu.getBoundingClientRect();
      const style = getComputedStyle(menu);
      return {
        width: rect.width,
        height: rect.height,
        padding: style.padding,
        borderRadius: style.borderRadius,
        background: style.backgroundColor,
        fontFamily: style.fontFamily,
        fontSize: style.fontSize,
        fontWeight: style.fontWeight,
      };
    });
    assert.deepEqual(cursorChatCanvasMenuGeometry, {
      width: 200,
      height: 129,
      padding: '8px',
      borderRadius: '13px',
      background: 'rgb(30, 30, 30)',
      fontFamily: 'Inter, sans-serif',
      fontSize: '11px',
      fontWeight: '400',
    });
    await cursorChatCanvasMenu
      .locator('[data-context-action="collaboration.cursor-chat"]')
      .click();
    await localCursorChatInput.waitFor({ state: 'visible' });
    const menuCursorChatMessage = `Canvas menu cursor chat ${Date.now()}`;
    await localCursorChatInput.fill(menuCursorChatMessage);
    await waitFor(
      async () => (await peerCursorChatText()) === menuCursorChatMessage,
      'canvas-menu cursor chat did not reach the peer',
    );
    await b.page.mouse.click(720, 460);
    await waitFor(
      async () => await localCursorChatInput.isHidden() && (await peerCursorChatCount()) === 0,
      'canvas click did not exit cursor chat for both participants',
    );
    evidence.cursorChatCanvasMenuGeometry = cursorChatCanvasMenuGeometry;
    evidence.checks.cursorChatCanvasMenuEntry = true;
    evidence.checks.cursorChatCanvasClickExit = true;

    await b.page.mouse.move(720, 460);
    await b.page.keyboard.press('/');
    await localCursorChatInput.waitFor({ state: 'visible' });
    await localCursorChatInput.fill('tool switch cursor chat');
    await waitFor(
      async () => (await peerCursorChatText()) === 'tool switch cursor chat',
      'peer did not receive cursor chat before the tool-switch exit',
    );
    await b.page.locator('button[aria-label="Comment"]').click();
    await waitFor(
      async () => await localCursorChatInput.isHidden() && (await peerCursorChatCount()) === 0,
      'tool switch did not exit cursor chat for both participants',
    );
    await b.page.locator('button[data-toolbar-primary="move"]').click();
    evidence.checks.cursorChatToolSwitchExit = true;

    await b.page.mouse.move(720, 460);
    await b.page.keyboard.press('/');
    await localCursorChatInput.waitFor({ state: 'visible' });
    await localCursorChatInput.fill('menu exit cursor chat');
    await waitFor(
      async () => (await peerCursorChatText()) === 'menu exit cursor chat',
      'peer did not receive cursor chat before the menu-open exit',
    );
    const cursorChatActionsButton = b.page.locator('button[aria-label="Actions"]');
    const cursorChatActionsPanel = b.page.locator('[data-toolbar-menu="actions"]');
    await cursorChatActionsButton.click();
    await cursorChatActionsPanel.waitFor({ state: 'visible' });
    await waitFor(
      async () => await localCursorChatInput.isHidden() && (await peerCursorChatCount()) === 0,
      'opening another menu did not exit cursor chat for both participants',
    );
    await cursorChatActionsButton.click();
    await cursorChatActionsPanel.waitFor({ state: 'hidden' });
    evidence.checks.cursorChatMenuOpenExit = true;

    await b.page.mouse.move(720, 460);
    await b.page.keyboard.press("/");
    await localCursorChatInput.waitFor({ state: "visible" });
    await localCursorChatInput.fill("five second cursor chat");
    await waitFor(
      async () => (await peerCursorChatText()) === "five second cursor chat",
      "A did not receive B's cursor chat before the idle check",
    );
    await waitFor(
      async () => (
        await localCursorChatInput.isVisible()
        && (await localCursorChatInput.inputValue()) === ""
        && (await peerCursorChatCount()) === 0
      ),
      "cursor-chat message paint did not clear after five idle seconds",
      8_000,
    );
    evidence.checks.cursorChatMessageExpiry = true;
    await waitFor(
      async () => await localCursorChatInput.isHidden(),
      "cursor-chat mode did not exit after the longer eight-second idle lifetime",
      5_000,
    );
    evidence.checks.cursorChatModeExpiry = true;

    const typingAwarenessThread = await b.page.evaluate(async () => {
      const snapshot = window.__viewerDebug?.getStateSnapshot?.() || {};
      return window.FigmaViewerComments.create({
        body: "Typing awareness anchor",
        pageId: snapshot.pageId,
        x: 120,
        y: 120,
      });
    });
    await b.page.evaluate(() => window.FigmaViewerComments.open());
    const typingAwarenessSurface = commentThreadSurface(b.page, typingAwarenessThread.id);
    await typingAwarenessSurface.waitFor({ state: "visible" });
    await typingAwarenessSurface.click();
    const typingThread = expandedCommentThread(b.page, typingAwarenessThread.id);
    await typingThread.waitFor({ state: "visible" });
    const typingInput = typingThread.locator(
      `[data-comment-thread-reply-input="${typingAwarenessThread.id}"]`,
    );
    try {
      await typingInput.waitFor({ state: "visible", timeout: 5_000 });
    } catch (error) {
      const commentsVisibility = await b.page.evaluate(() => {
        const input = document.querySelector("[data-comment-thread-reply-input]");
        const chain = [];
        let current = input;
        while (current && chain.length < 8) {
          const style = getComputedStyle(current);
          const rect = current.getBoundingClientRect();
          chain.push({
            tag: current.tagName,
            id: current.id || "",
            className: typeof current.className === "string" ? current.className : "",
            hidden: current.hidden === true,
            display: style.display,
            visibility: style.visibility,
            opacity: style.opacity,
            rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
          });
          current = current.parentElement;
        }
        return {
          chain,
          inspectorTab: window.__viewerDebug?.getStateSnapshot?.().inspectorTab || null,
        };
      });
      fs.writeFileSync(
        path.join(ARTIFACT_DIR, "comments-startup-visibility.json"),
        `${JSON.stringify(commentsVisibility, null, 2)}\n`,
      );
      await b.page.screenshot({
        path: path.join(ARTIFACT_DIR, "comments-startup-visibility.png"),
        fullPage: true,
      });
      throw new Error(`${error.message}\ncommentsVisibility=${JSON.stringify(commentsVisibility)}`);
    }
    await typingInput.fill("Typing awareness check");
    await waitFor(
      () => a.page.evaluate((userId) => (
        window.FigmaViewerRealtime?.typingPeers?.some((peer) => peer.user_id === userId)
      ), meB.id),
      "A did not receive B's comment typing awareness",
    );
    await typingInput.fill("");
    await typingInput.blur();
    await waitFor(
      () => a.page.evaluate((userId) => (
        !window.FigmaViewerRealtime?.typingPeers?.some((peer) => peer.user_id === userId)
      ), meB.id),
      "A did not clear B's typing awareness",
    );
    await typingThread.locator('[data-comment-action="close"]').click();
    await b.page.evaluate(() => window.FigmaViewerComments.close());
    evidence.checks.typingAwareness = true;

    const firstPageId = await addPage(a.page, "Realtime page");
    assert.ok(firstPageId, "A did not create a page");
    try {
      await waitFor(
        async () => (await pageCount(b.page)) === 2,
        "B did not receive A's Yjs page mutation",
      );
    } catch (error) {
      const mutationState = await Promise.all([a, b].map(async (client) => client.page.evaluate(() => {
        const pages = window.FigmaViewerRealtime?.pages;
        return {
          connectionState: window.FigmaViewerRealtime?.connectionState || null,
          ready: window.FigmaViewerRealtime?.isReady?.() === true,
          pageIds: Array.from(document.querySelectorAll("[data-page-id]"))
            .map((node) => node.getAttribute("data-page-id")),
          sharedPages: pages && typeof pages.entries === "function"
            ? Array.from(pages.entries()).map(([id, value]) => [
              id,
              value && typeof value.toJSON === "function" ? value.toJSON() : value,
            ])
            : null,
          diagnostics: window.FigmaViewerRealtime?.diagnostics?.() || null,
          offlineChanges: window.FigmaViewerRealtime?.offlineChanges || null,
          bootstrap: window.__figmaRealtimeBootstrap || null,
        };
      })));
      await Promise.all([a, b].map((client, index) => client.page.screenshot({
        path: path.join(ARTIFACT_DIR, `${index === 0 ? "a" : "b"}-yjs-page-failure.png`),
        fullPage: true,
      }).catch(() => {})));
      throw new Error(
        `${error.message}\nmutationState=${JSON.stringify(mutationState)}`
        + `\nbrowserErrors=${JSON.stringify([...a.browserErrors, ...b.browserErrors])}`,
      );
    }
    evidence.checks.yjsPageConvergence = true;

    if (await b.page.evaluate((pageId) => (
      window.__viewerDebug?.getStateSnapshot?.().pageId !== pageId
    ), firstPageId)) {
      await b.page.locator(`[data-page-id="${firstPageId}"]`).first().click();
      await waitFor(
        () => b.page.evaluate((pageId) => (
          window.__viewerDebug?.getStateSnapshot?.().pageId === pageId
        ), firstPageId),
        "B did not switch to A's realtime page for shared selection checks",
      );
    }

    await b.page.locator('[data-quick-tool="shape"]').click();
    const shapeCanvasRect = await b.page.evaluate(() => window.__viewerDebug?.getCanvasClientRect?.());
    assert.ok(shapeCanvasRect, "viewer did not expose a canvas rect for node creation");
    const shapeStart = {
      x: shapeCanvasRect.left + Math.min(280, shapeCanvasRect.width * 0.32),
      y: shapeCanvasRect.top + Math.min(220, shapeCanvasRect.height * 0.32),
    };
    await b.page.mouse.move(shapeStart.x, shapeStart.y);
    await b.page.mouse.down();
    await b.page.mouse.move(shapeStart.x + 120, shapeStart.y + 80, { steps: 6 });
    await b.page.mouse.up();
    const createdNode = await waitFor(
      () => b.page.evaluate(() => {
        const snapshot = window.__viewerDebug?.getStateSnapshot?.();
        const node = window.__viewerDebug?.getNodeSummary?.(snapshot?.selectedId);
        return node && node.type !== "CANVAS" ? node : null;
      }),
      "B did not create a native document node",
    );
    await waitFor(
      () => a.page.evaluate((nodeId) => (
        window.__viewerDebug?.getNodeSummary?.(nodeId) || null
      ), createdNode.id),
      "A did not receive B's native node creation",
    );
    await a.page.locator(
      `.layer-row[data-node-id="${createdNode.id}"]`,
    ).waitFor({ state: "visible", timeout: 10_000 });
    evidence.checks.remoteNodeStructuralHydration = true;
    const remoteSelection = a.page.locator(
      `[data-peer-selection-user-id="${meB.id}"] [data-peer-selection-node-id="${createdNode.id}"]`,
    );
    await remoteSelection.waitFor({ state: "visible", timeout: 10_000 });
    const remoteSelectionGeometry = await waitFor(async () => {
      const [box, expected] = await Promise.all([
        remoteSelection.boundingBox(),
        a.page.evaluate((nodeId) => (
          window.__viewerDebug?.projectNodeClientRect?.(nodeId, true) || null
        ), createdNode.id),
      ]);
      if (!box || !expected) return null;
      const errors = {
        x: Math.abs(box.x - expected.x),
        y: Math.abs(box.y - expected.y),
        width: Math.abs(box.width - expected.width),
        height: Math.abs(box.height - expected.height),
      };
      return Object.values(errors).every((value) => value <= 2)
        ? { box, expected, errors }
        : null;
    }, "A did not project B's selection onto its own camera");
    await a.page.screenshot({
      path: path.join(ARTIFACT_DIR, "remote-selection-live.png"),
      fullPage: true,
    });
    evidence.remoteSelection = {
      userId: meB.id,
      nodeId: createdNode.id,
      ...remoteSelectionGeometry,
    };
    evidence.checks.remoteSelectionAwareness = true;
    evidence.checks.remoteSelectionWorldProjection = true;
    const remoteSelectionBeforeNudge = await remoteSelection.boundingBox();
    const remoteSelectionNudgeStartedAt = Date.now();
    const nudgeKeyboardReady = await waitFor(
      () => b.page.evaluate((nodeId) => {
        const selectedId = window.__viewerDebug?.getStateSnapshot?.().selectedId || null;
        if (selectedId !== nodeId || !document.hasFocus()) return null;
        window.__collaborationE2ENudgeKeys = [];
        window.__collaborationE2ENudgeKeyHandler = (event) => {
          window.__collaborationE2ENudgeKeys.push({
            key: event.key,
            code: event.code,
            shiftKey: event.shiftKey,
            target: event.target?.tagName || null,
          });
        };
        document.addEventListener(
          'keydown',
          window.__collaborationE2ENudgeKeyHandler,
          true,
        );
        return { selectedId, focused: true };
      }, createdNode.id),
      "B was not focused with the shared node selected before the keyboard nudge",
      5_000,
    );
    evidence.remoteSelection.nudgeKeyboardReady = nudgeKeyboardReady;
    await b.page.keyboard.press("Shift+ArrowRight");
    let movedNode;
    try {
      movedNode = await waitFor(
        () => b.page.evaluate(({ nodeId, initialX }) => {
          const node = window.__viewerDebug?.getNodeSummary?.(nodeId);
          return node && node.x > initialX ? node : null;
        }, { nodeId: createdNode.id, initialX: createdNode.x }),
        "B did not apply the selected-node nudge",
      );
    } catch (error) {
      const nudgeFailureState = await b.page.evaluate((nodeId) => ({
        focused: document.hasFocus(),
        activeElement: document.activeElement?.outerHTML?.slice(0, 300) || null,
        selectedId: window.__viewerDebug?.getStateSnapshot?.().selectedId || null,
        node: window.__viewerDebug?.getNodeSummary?.(nodeId) || null,
        keys: window.__collaborationE2ENudgeKeys || [],
      }), createdNode.id);
      throw new Error(
        `${error.message}\nnudgeFailureState=${JSON.stringify(nudgeFailureState)}`,
      );
    } finally {
      await b.page.evaluate(() => {
        if (window.__collaborationE2ENudgeKeyHandler) {
          document.removeEventListener(
            'keydown',
            window.__collaborationE2ENudgeKeyHandler,
            true,
          );
        }
        delete window.__collaborationE2ENudgeKeyHandler;
      }).catch(() => {});
    }
    await waitFor(
      () => a.page.evaluate(({ nodeId, expectedX }) => {
        const node = window.__viewerDebug?.getNodeSummary?.(nodeId);
        return node && Math.abs(node.x - expectedX) < 0.01;
      }, { nodeId: createdNode.id, expectedX: movedNode.x }),
      "A did not receive B's native node update",
    );
    let remoteSelectionAfterNudge;
    try {
      remoteSelectionAfterNudge = await waitFor(async () => {
        const [box, expected] = await Promise.all([
          remoteSelection.boundingBox(),
          a.page.evaluate((nodeId) => (
            window.__viewerDebug?.projectNodeClientRect?.(nodeId, true) || null
          ), createdNode.id),
        ]);
        if (!box || !expected || !remoteSelectionBeforeNudge) return null;
        const errors = [
          Math.abs(box.x - expected.x),
          Math.abs(box.y - expected.y),
          Math.abs(box.width - expected.width),
          Math.abs(box.height - expected.height),
        ];
        return box.x >= remoteSelectionBeforeNudge.x + 4
          && errors.every((value) => value <= 2)
          ? { box, expected, maxError: Math.max(...errors) }
          : null;
      }, "A's remote outline did not stay attached to B's keyboard nudge", 1_200);
    } catch (error) {
      const [box, state] = await Promise.all([
        remoteSelection.boundingBox().catch(() => null),
        a.page.evaluate((nodeId) => ({
          expected: window.__viewerDebug?.projectNodeClientRect?.(nodeId, true) || null,
          node: window.__viewerDebug?.getNodeSummary?.(nodeId) || null,
          peerSelection: document.querySelector(
            `[data-peer-selection-node-id="${nodeId}"]`,
          )?.outerHTML?.slice(0, 1_000) || null,
          viewers: window.FigmaViewerRealtime?.viewers || [],
        }), createdNode.id),
      ]);
      throw new Error(
        `${error.message}\nremoteSelectionNudgeState=${JSON.stringify({
          before: remoteSelectionBeforeNudge,
          box,
          ...state,
        })}`,
      );
    }
    evidence.remoteSelection.keyboardNudge = {
      elapsedMs: Date.now() - remoteSelectionNudgeStartedAt,
      ...remoteSelectionAfterNudge,
    };
    evidence.checks.remoteSelectionLiveGeometry = true;
    await a.page.evaluate((nodeId) => {
      window.__figmaViewerDebug?.selectNode?.(nodeId, {
        center: false,
        scroll: false,
        render: true,
      });
    }, createdNode.id);
    await waitFor(
      () => a.page.evaluate((nodeId) => (
        window.__viewerDebug?.getStateSnapshot?.().selectedId === nodeId
      ), createdNode.id),
      "A did not select the shared node before the peer-deletion lifecycle check",
    );
    await b.page.keyboard.press("Delete");
    await waitFor(
      () => a.page.evaluate((nodeId) => (
        window.__viewerDebug?.getNodeSummary?.(nodeId) == null
      ), createdNode.id),
      "A did not receive B's native node deletion",
    );
    await waitFor(
      () => a.page.evaluate(() => {
        const snapshot = window.__viewerDebug?.getStateSnapshot?.();
        const hash = new URLSearchParams(String(window.location.hash || '').replace(/^#/, ''));
        return !!snapshot
          && snapshot.selectedId === snapshot.pageId
          && !hash.has('selection');
      }),
      "A did not clear its selected node and deep-link hash after B deleted it",
    );
    await waitFor(
      async () => (await remoteSelection.count()) === 0,
      "A did not clear B's remote selection after its selected node was deleted",
      10_000,
    );
    evidence.checks.remoteSelectedNodeDeletionLifecycle = true;
    evidence.checks.remoteSelectionCleanup = true;
    evidence.checks.nodeMutationConvergence = true;

    await a.page.evaluate(() => window.FigmaViewerRealtime.setSpotlight(true));
    await waitFor(
      () => b.page.evaluate(() => !!window.FigmaViewerRealtime?.getSpotlightInvite?.()),
      "B did not receive the spotlight grace-period invitation",
    );
    await b.page.locator("#spotlight-status-bar").waitFor({ state: "visible", timeout: 1500 });
    await b.page.locator("#spotlight-status-bar").screenshot({
      path: path.join(ARTIFACT_DIR, "spotlight-invitation.png"),
    });
    await b.page.locator("#spotlight-status-stop").click({ timeout: 2000 });
    const afterNotNow = await b.page.evaluate(() => ({
      invite: window.FigmaViewerRealtime?.getSpotlightInvite?.() || null,
      followingSpotlightUserId: window.FigmaViewerRealtime?.followingSpotlightUserId || null,
    }));
    assert.equal(afterNotNow.invite, null, `Not now did not clear invite: ${JSON.stringify(afterNotNow)}`);
    assert.equal(afterNotNow.followingSpotlightUserId, null, `Not now followed immediately: ${JSON.stringify(afterNotNow)}`);
    await wait(5400);
    assert.equal(
      await b.page.evaluate(() => window.FigmaViewerRealtime?.followingSpotlightUserId),
      null,
      "Not now should suppress automatic follow",
    );
    evidence.checks.spotlightNotNow = true;

    await a.page.evaluate(() => window.FigmaViewerRealtime.setSpotlight(false));
    await wait(500);
    await a.page.evaluate(() => window.FigmaViewerRealtime.setSpotlight(true));
    await waitFor(
      () => b.page.evaluate(() => !!window.FigmaViewerRealtime?.getSpotlightInvite?.()),
      "B did not receive a new invitation after spotlight restarted",
    );
    try {
      await waitFor(
        () => b.page.evaluate((userId) => (
          window.FigmaViewerRealtime?.followingSpotlightUserId === userId
        ), meA.id),
        "B did not automatically follow after the grace period",
        10_000,
      );
    } catch (error) {
      const followState = await b.page.evaluate(() => ({
        observedUserId: window.FigmaViewerRealtime?.observedUserId || null,
        followingSpotlightUserId: window.FigmaViewerRealtime?.followingSpotlightUserId || null,
        invite: window.FigmaViewerRealtime?.getSpotlightInvite?.() || null,
        viewers: window.FigmaViewerRealtime?.viewers || [],
        statusHidden: document.querySelector("#spotlight-status-bar")?.hidden,
        statusLabel: document.querySelector("[data-spotlight-status-label]")?.textContent || "",
      }));
      throw new Error(`${error.message}\nfollowState=${JSON.stringify(followState)}`);
    }

    await a.page.evaluate((pageId) => {
      window.__viewerDebug.followViewportState({
        pageId,
        scale: 0.72,
        centerWorldX: 360,
        centerWorldY: 240,
      }, { source: "e2e-presenter" });
    }, firstPageId);
    await waitFor(
      () => b.page.evaluate(() => {
        const snapshot = window.__viewerDebug?.getStateSnapshot?.();
        const rect = window.__viewerDebug?.getCanvasClientRect?.();
        if (!snapshot || !rect) return false;
        const center = window.__viewerDebug.scenePointFromClient(
          rect.left + (rect.width * 0.5),
          rect.top + (rect.height * 0.5),
        );
        return Math.abs(snapshot.viewport.scale - 0.72) < 0.01
          && Math.abs(center.worldX - 360) < 3
          && Math.abs(center.worldY - 240) < 3;
      }),
      "B did not follow A's page/zoom/world-center camera",
    );
    await waitFor(
      () => a.page.evaluate(() => (
        (window.FigmaViewerRealtime?.spotlightFollowers || []).length === 1
      )),
      "A did not receive B's spotlight follower acknowledgement",
    );
    await waitFor(
      () => a.page.evaluate(() => {
        const status = window.FigmaViewerRealtime?.cursorVisibility;
        return status?.visible === true && status?.observed === true;
      }),
      "A's cursor was not globally exempted after B followed it",
    );
    evidence.checks.spotlightCameraAndAck = true;

    await b.page.evaluate(() => window.FigmaViewerRealtime.setObservedUser(null));
    await waitFor(
      () => a.page.evaluate(() => (
        (window.FigmaViewerRealtime?.spotlightFollowers || []).length === 0
      )),
      "A did not remove B after explicit unfollow",
    );
    await waitFor(
      () => a.page.evaluate(() => {
        const status = window.FigmaViewerRealtime?.cursorVisibility;
        return status?.visible === true && status?.observed === false;
      }),
      "A's cursor did not return to ordinary admission after B unfollowed it",
    );
    evidence.checks.cursorObservationVisibilityLifecycle = true;
    await a.page.evaluate(() => window.FigmaViewerRealtime.setSpotlight(false));

    await a.page.evaluate((target) => window.FigmaViewerRealtime.requestSpotlight(target), meB.id);
    await waitFor(
      () => b.page.evaluate(() => !!window.FigmaViewerRealtime?.getSpotlightRequest?.()),
      "B did not receive A's Ask to spotlight request",
    );
    await b.page.screenshot({
      path: path.join(ARTIFACT_DIR, "spotlight-request.png"),
      fullPage: true,
    });
    await b.page.locator("#spotlight-status-follow").click();
    await waitFor(
      () => b.page.evaluate(() => window.FigmaViewerRealtime?.isSpotlightActive?.() === true),
      "B did not accept the spotlight request",
    );
    await waitFor(
      () => a.page.evaluate(() => !!window.FigmaViewerRealtime?.getSpotlightInvite?.()),
      "A did not receive B's spotlight invitation after request acceptance",
    );
    await a.page.locator("#spotlight-status-stop").click();
    await b.page.evaluate(() => window.FigmaViewerRealtime.setSpotlight(false));
    evidence.checks.askToSpotlight = true;

    const anchoredFrame = await b.page.evaluate(() => (
      window.__figmaViewerDebug?.createNativeFrameForTest?.({
        viewportXRatio: 0.45,
        viewportYRatio: 0.4,
        width: 300,
        height: 220,
      }) || null
    ));
    assert.ok(anchoredFrame?.id, "B did not create a frame for the anchored-comment check");
    assert.equal(anchoredFrame.pageId, firstPageId);
    await waitFor(
      () => a.page.evaluate((nodeId) => (
        window.__viewerDebug?.getNodeSummary?.(nodeId) || null
      ), anchoredFrame.id),
      "A did not receive the anchored-comment frame",
    );
    const nestedShape = await b.page.evaluate(() => (
      window.__figmaViewerDebug?.createNativeToolForTest?.("rectangle", {
        viewportXRatio: 0.45,
        viewportYRatio: 0.4,
        width: 110,
        height: 84,
      }) || null
    ));
    assert.ok(nestedShape?.id, "B did not create a nested shape for the comment hit target");
    const nestedShapeSummary = await b.page.evaluate((nodeId) => (
      window.__viewerDebug?.getNodeSummary?.(nodeId) || null
    ), nestedShape.id);
    assert.equal(
      nestedShapeSummary?.parentId,
      anchoredFrame.id,
      "the comment hit target was not nested inside the top-level frame",
    );
    await waitFor(
      () => a.page.evaluate(({ nodeId, parentId }) => (
        window.__viewerDebug?.getNodeSummary?.(nodeId)?.parentId === parentId
      ), { nodeId: nestedShape.id, parentId: anchoredFrame.id }),
      "A did not receive the nested comment hit target",
    );

    const conflictBaseline = await a.page.evaluate((nodeId) => {
      const node = window.__figmaViewerDebug?.nodeById?.get?.(nodeId);
      const shared = window.FigmaViewerRealtime?.nodes?.get?.(nodeId);
      return node ? {
        x: Number(node.x),
        opacity: Number(node.opacity),
        sharedRecord: !!shared && typeof shared.set === "function" && typeof shared.toJSON === "function",
      } : null;
    }, anchoredFrame.id);
    assert.equal(conflictBaseline?.sharedRecord, true, "the frame was not stored as a field-level shared record");
    await Promise.all([
      a.page.evaluate(({ nodeId, nextX }) => {
        const realtime = window.FigmaViewerRealtime;
        realtime.transact(() => {
          realtime.nodes.get(nodeId).set("x", nextX);
        }, "e2e-concurrent-x");
      }, {
        nodeId: anchoredFrame.id,
        nextX: conflictBaseline.x + 13,
      }),
      b.page.evaluate(({ nodeId }) => {
        const realtime = window.FigmaViewerRealtime;
        realtime.transact(() => {
          realtime.nodes.get(nodeId).set("opacity", 0.63);
        }, "e2e-concurrent-opacity");
      }, {
        nodeId: anchoredFrame.id,
      }),
    ]);
    await waitFor(
      () => Promise.all([
        a.page.evaluate(({ nodeId, expectedX }) => {
          const node = window.__figmaViewerDebug?.nodeById?.get?.(nodeId);
          return !!node
            && Math.abs(Number(node.x) - expectedX) < 0.01
            && Math.abs(Number(node.opacity) - 0.63) < 0.001;
        }, {
          nodeId: anchoredFrame.id,
          expectedX: conflictBaseline.x + 13,
        }),
        b.page.evaluate(({ nodeId, expectedX }) => {
          const node = window.__figmaViewerDebug?.nodeById?.get?.(nodeId);
          return !!node
            && Math.abs(Number(node.x) - expectedX) < 0.01
            && Math.abs(Number(node.opacity) - 0.63) < 0.001;
        }, {
          nodeId: anchoredFrame.id,
          expectedX: conflictBaseline.x + 13,
        }),
      ]).then((values) => values.every(Boolean)),
      "concurrent edits to separate properties of one frame did not converge",
    );
    evidence.checks.concurrentPropertyConvergence = true;

    const sharedTextNode = await b.page.evaluate(() => (
      window.__figmaViewerDebug?.createNativeTextForTest?.({
        viewportXRatio: 0.68,
        viewportYRatio: 0.34,
        initialText: "middle",
      }) || null
    ));
    assert.ok(sharedTextNode?.id, "B did not create the shared text node");
    await b.page.evaluate(() => window.__figmaViewerDebug?.commitLocalTextEditor?.());
    await waitFor(
      () => a.page.evaluate((nodeId) => (
        window.__figmaViewerDebug?.nodeById?.get?.(nodeId)?.text === "middle"
      ), sharedTextNode.id),
      "A did not receive B's shared text node",
    );
    const openedEditors = await Promise.all([
      a.page.evaluate((nodeId) => (
        window.__figmaViewerDebug?.openDocumentTextEditorForTest?.(nodeId, { flash: false }) === true
      ), sharedTextNode.id),
      b.page.evaluate((nodeId) => (
        window.__figmaViewerDebug?.openDocumentTextEditorForTest?.(nodeId, { flash: false }) === true
      ), sharedTextNode.id),
    ]);
    assert.deepEqual(openedEditors, [true, true], "both peers did not enter the same text editor");
    await waitFor(
      () => Promise.all([
        a.page.locator('[data-local-text-editor-input="true"]').isVisible(),
        b.page.locator('[data-local-text-editor-input="true"]').isVisible(),
      ]).then((values) => values.every(Boolean)),
      "both text editor overlays did not become visible",
    );

    await Promise.all([
      a.page.evaluate(() => {
        const input = document.querySelector('[data-local-text-editor-input="true"]');
        if (!(input instanceof HTMLTextAreaElement)) return false;
        input.value = `left ${input.value}`;
        input.setSelectionRange(5, 5);
        input.dispatchEvent(new InputEvent("input", {
          bubbles: true,
          inputType: "insertText",
          data: "left ",
        }));
        return true;
      }),
      b.page.evaluate(() => {
        const input = document.querySelector('[data-local-text-editor-input="true"]');
        if (!(input instanceof HTMLTextAreaElement)) return false;
        input.value = `${input.value} right`;
        input.setSelectionRange(input.value.length, input.value.length);
        input.dispatchEvent(new InputEvent("input", {
          bubbles: true,
          inputType: "insertText",
          data: " right",
        }));
        return true;
      }),
    ]);
    const mergedText = "left middle right";
    await waitFor(
      () => Promise.all([
        a.page.evaluate(({ nodeId, expected }) => {
          const node = window.__figmaViewerDebug?.nodeById?.get?.(nodeId);
          const input = document.querySelector('[data-local-text-editor-input="true"]');
          const shared = window.FigmaViewerRealtime?.nodes?.get?.(nodeId)?.get?.("text");
          return node?.text === expected
            && input?.value === expected
            && typeof shared?.insert === "function"
            && typeof shared?.delete === "function";
        }, { nodeId: sharedTextNode.id, expected: mergedText }),
        b.page.evaluate(({ nodeId, expected }) => {
          const node = window.__figmaViewerDebug?.nodeById?.get?.(nodeId);
          const input = document.querySelector('[data-local-text-editor-input="true"]');
          const shared = window.FigmaViewerRealtime?.nodes?.get?.(nodeId)?.get?.("text");
          return node?.text === expected
            && input?.value === expected
            && typeof shared?.insert === "function"
            && typeof shared?.delete === "function";
        }, { nodeId: sharedTextNode.id, expected: mergedText }),
      ]).then((values) => values.every(Boolean)),
      "concurrent edits inside one text node did not merge in both active editors",
    );
    await a.page.screenshot({
      path: path.join(ARTIFACT_DIR, "concurrent-text-edit.png"),
      fullPage: true,
    });
    await Promise.all([
      a.page.evaluate(() => window.__figmaViewerDebug?.commitLocalTextEditor?.()),
      b.page.evaluate(() => window.__figmaViewerDebug?.commitLocalTextEditor?.()),
    ]);
    evidence.checks.concurrentTextConvergence = true;
    evidence.checks.concurrentTextEditorMerge = true;

    const uploadedImage = await b.page.evaluate(async () => {
      const canvas = document.createElement("canvas");
      canvas.width = 8;
      canvas.height = 8;
      const context = canvas.getContext("2d");
      context.fillStyle = "#7c3aed";
      context.fillRect(0, 0, 8, 8);
      context.fillStyle = "#facc15";
      context.fillRect(0, 0, 4, 4);
      context.fillRect(4, 4, 4, 4);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
      const file = new File([blob], "shared-canvas-image.png", { type: "image/png" });
      return window.__figmaViewerDebug?.uploadImageAssetForTest?.(file) || null;
    });
    assert.ok(uploadedImage?.nodeId, "B did not insert the uploaded canvas image");
    assert.match(
      uploadedImage.renderUrl,
      /[?&]X-Amz-Signature=/i,
      "canvas upload did not return a browser-readable signed URL",
    );
    assert.equal(
      /[?#]/.test(uploadedImage.assetUrl),
      false,
      "canvas upload canonical URL contained an expiring signature",
    );

    const bImageState = await b.page.evaluate((nodeId) => {
      const node = window.__figmaViewerDebug?.nodeById?.get?.(nodeId);
      const paint = node?.fills?.find?.((entry) => entry?.type === "IMAGE") || null;
      const shared = window.FigmaViewerRealtime?.nodes?.get?.(nodeId);
      const sharedNode = typeof shared?.toJSON === "function" ? shared.toJSON() : shared;
      const sharedPaint = sharedNode?.fills?.find?.((entry) => entry?.type === "IMAGE") || null;
      const imageMap = window.__figmaViewerDebug?.documentImageMapSnapshot?.() || {};
      return {
        nodeId: node?.id || "",
        imageRef: paint?.imageRef || "",
        canonicalUrl: paint?.imageUrl || "",
        runtimeUrl: imageMap[paint?.imageRef] || "",
        sharedUrl: sharedPaint?.imageUrl || "",
        resolver: window.__figmaViewerDebug?.documentAssetResolverSnapshot?.() || null,
      };
    }, uploadedImage.nodeId);
    assert.equal(bImageState.canonicalUrl, uploadedImage.assetUrl);
    assert.equal(bImageState.sharedUrl, uploadedImage.assetUrl);
    assert.equal(/[?#]/.test(bImageState.sharedUrl), false);
    assert.match(bImageState.runtimeUrl, /[?&]X-Amz-Signature=/i);

    const aImageState = await waitFor(
      () => a.page.evaluate(async (nodeId) => {
        const node = window.__figmaViewerDebug?.nodeById?.get?.(nodeId);
        const paint = node?.fills?.find?.((entry) => entry?.type === "IMAGE") || null;
        const imageMap = window.__figmaViewerDebug?.documentImageMapSnapshot?.() || {};
        const runtimeUrl = imageMap[paint?.imageRef] || "";
        if (!paint || !/[?&]X-Amz-Signature=/i.test(runtimeUrl)) return null;
        const response = await fetch(runtimeUrl);
        return response.ok ? {
          imageRef: paint.imageRef,
          canonicalUrl: paint.imageUrl,
          runtimeUrl,
          status: response.status,
          contentType: response.headers.get("content-type") || "",
        } : null;
      }, uploadedImage.nodeId),
      "A did not resolve and load B's private shared canvas image",
      30_000,
    );
    assert.equal(aImageState.canonicalUrl, uploadedImage.assetUrl);
    assert.equal(/[?#]/.test(aImageState.canonicalUrl), false);
    assert.equal(aImageState.status, 200);
    assert.match(aImageState.contentType, /image\/png/i);
    evidence.checks.sharedCanvasAssetPrivateDelivery = true;

    await wait(1100);
    const refreshedRuntimeUrl = await a.page.evaluate(async (assetUrl) => {
      await window.__figmaViewerDebug?.forceDocumentAssetRefreshForTest?.(assetUrl);
      await window.__figmaViewerDebug?.waitForDocumentAssetResolverIdle?.();
      const resolver = window.__figmaViewerDebug?.documentAssetResolverSnapshot?.();
      return resolver?.assets?.find?.((asset) => asset.canonicalUrl === assetUrl)?.downloadUrl || "";
    }, uploadedImage.assetUrl);
    assert.match(refreshedRuntimeUrl, /[?&]X-Amz-Signature=/i);
    assert.notEqual(
      refreshedRuntimeUrl,
      aImageState.runtimeUrl,
      "forced expiry refresh reused the old signed canvas URL",
    );
    const refreshedResponseStatus = await a.page.evaluate(async (url) => (
      (await fetch(url)).status
    ), refreshedRuntimeUrl);
    assert.equal(refreshedResponseStatus, 200);
    evidence.checks.sharedCanvasAssetRefresh = true;

    const coldContext = await createContext(browser, tokensA);
    const cold = await openViewer(coldContext, documentId, "A-cold");
    try {
      const coldImageState = await waitFor(
        () => cold.page.evaluate(async (nodeId) => {
          const node = window.__figmaViewerDebug?.nodeById?.get?.(nodeId);
          const paint = node?.fills?.find?.((entry) => entry?.type === "IMAGE") || null;
          const imageMap = window.__figmaViewerDebug?.documentImageMapSnapshot?.() || {};
          const runtimeUrl = imageMap[paint?.imageRef] || "";
          if (!paint || !/[?&]X-Amz-Signature=/i.test(runtimeUrl)) return null;
          const response = await fetch(runtimeUrl);
          return response.ok ? {
            canonicalUrl: paint.imageUrl,
            runtimeUrl,
            status: response.status,
          } : null;
        }, uploadedImage.nodeId),
        "a brand-new peer did not hydrate the shared image from canonical Yjs state",
        30_000,
      );
      assert.equal(coldImageState.canonicalUrl, uploadedImage.assetUrl);
      assert.equal(/[?#]/.test(coldImageState.canonicalUrl), false);
      assert.equal(coldImageState.status, 200);
      await cold.page.screenshot({
        path: path.join(ARTIFACT_DIR, "shared-canvas-image-cold-peer.png"),
        fullPage: true,
      });
      evidence.sharedCanvasAsset = {
        nodeId: uploadedImage.nodeId,
        imageRef: bImageState.imageRef,
        canonicalUrl: uploadedImage.assetUrl,
        uploaderRuntimeSigned: /[?&]X-Amz-Signature=/i.test(bImageState.runtimeUrl),
        peerRuntimeSigned: /[?&]X-Amz-Signature=/i.test(aImageState.runtimeUrl),
        coldPeerRuntimeSigned: /[?&]X-Amz-Signature=/i.test(coldImageState.runtimeUrl),
        refreshChangedSignature: refreshedRuntimeUrl !== aImageState.runtimeUrl,
      };
      evidence.checks.sharedCanvasAssetColdHydration = true;
    } finally {
      a.browserErrors.push(...cold.browserErrors);
      a.expectedTransportDiagnostics.push(...cold.expectedTransportDiagnostics);
      a.expectedHttpDiagnostics.push(...cold.expectedHttpDiagnostics);
      a.httpFailures.push(...cold.httpFailures);
      cold.stopNetworkProfile();
      await coldContext.close();
    }

    const regionCommentBody = `Region bridge ${Date.now()}`;
    await b.page.locator('[data-quick-tool="comment"]').click();
    const regionGesture = await b.page.evaluate((nodeId) => {
      const node = window.__viewerDebug?.getNodeSummary?.(nodeId);
      const rect = node?.displayRect;
      if (!rect) return null;
      const start = window.__viewerDebug?.clientPointFromWorld?.(
        Number(rect.x) + (Number(rect.width) * 0.2),
        Number(rect.y) + (Number(rect.height) * 0.2),
      );
      const end = window.__viewerDebug?.clientPointFromWorld?.(
        Number(rect.x) + (Number(rect.width) * 0.7),
        Number(rect.y) + (Number(rect.height) * 0.65),
      );
      return start && end ? { start, end } : null;
    }, nestedShape.id);
    assert.ok(regionGesture, "viewer did not project the region-comment gesture");
    const frameBeforeCommentGesture = await b.page.evaluate((nodeId) => (
      window.__viewerDebug?.getNodeSummary?.(nodeId) || null
    ), anchoredFrame.id);
    await b.page.mouse.move(
      regionGesture.start.clientX,
      regionGesture.start.clientY,
    );
    await b.page.mouse.down();
    await b.page.mouse.move(
      regionGesture.end.clientX,
      regionGesture.end.clientY,
      { steps: 8 },
    );
    await b.page.mouse.up();
    const regionComposer = b.page.locator('[data-comment-compose-input="true"]');
    await regionComposer.waitFor({ state: "visible" });
    const frameAfterCommentGesture = await b.page.evaluate((nodeId) => (
      window.__viewerDebug?.getNodeSummary?.(nodeId) || null
    ), anchoredFrame.id);
    assert.ok(frameBeforeCommentGesture && frameAfterCommentGesture);
    assert.ok(
      Math.abs(Number(frameAfterCommentGesture.x) - Number(frameBeforeCommentGesture.x)) < 0.01
      && Math.abs(Number(frameAfterCommentGesture.y) - Number(frameBeforeCommentGesture.y)) < 0.01,
      "comment-mode drag moved the underlying frame",
    );
    await regionComposer.fill(regionCommentBody);
    await b.page.locator('[data-comment-compose-action="submit"]').click();
    let persistedRegionComment;
    try {
      persistedRegionComment = await waitFor(async () => {
        const list = (await api(`/v1/documents/${documentId}/comments`, {
          token: tokensB.access_token,
        })).body;
        return list.comments.find((item) => item.body === regionCommentBody) || null;
      }, "region comment did not persist through the comment API");
    } catch (error) {
      const [composerState, comments] = await Promise.all([
        b.page.evaluate(() => ({
          composer: window.__viewerDebug?.getStateSnapshot?.().commentComposer || null,
          input: document.querySelector('[data-comment-compose-input="true"]')?.value || null,
          submit: document.querySelector('[data-comment-compose-action="submit"]')
            ?.outerHTML?.slice(0, 500) || null,
          lastClick: window.__figmaNativeSafariLastClick || null,
          hint: document.querySelector('#tool-hint')?.textContent || null,
        })),
        api(`/v1/documents/${documentId}/comments`, {
          token: tokensB.access_token,
        }).then(({ body }) => body.comments.slice(-5)),
      ]);
      throw new Error(
        `${error.message}\nregionComposerState=${JSON.stringify(composerState)}`
        + `\nrecentComments=${JSON.stringify(comments)}`,
      );
    }
    assert.equal(persistedRegionComment.page_id, firstPageId);
    assert.equal(persistedRegionComment.node_id, anchoredFrame.id);
    assert.ok(Number(persistedRegionComment.region_width) > 0);
    assert.ok(Number(persistedRegionComment.region_height) > 0);
    const aRegionOutline = a.page.locator(
      `.comment-region-outline[data-comment-region-id="${persistedRegionComment.id}"]`,
    );
    await aRegionOutline.waitFor({ state: "visible" });
    const regionOutlineBeforeMove = await aRegionOutline.boundingBox();
    assert.ok(regionOutlineBeforeMove, "A did not render the persisted comment region");
    const bRegionShell = b.page.locator(
      `.server-comment-pin-shell[data-comment-id="${persistedRegionComment.id}"]`,
    );
    await bRegionShell.locator('[data-comment-action="close"]').first().click();
    evidence.checks.commentRegionBridge = true;
    evidence.checks.commentModeLocksEditing = true;

    const canvasCommentPrefix = `Canvas bridge ${Date.now()} `;
    await b.page.locator('[data-quick-tool="comment"]').click();
    const commentPoint = await b.page.evaluate((nodeId) => {
      const node = window.__viewerDebug?.getNodeSummary?.(nodeId);
      const rect = node?.displayRect;
      if (!rect) return null;
      return window.__viewerDebug?.clientPointFromWorld?.(
        Number(rect.x) + (Number(rect.width) * 0.5),
        Number(rect.y) + (Number(rect.height) * 0.5),
      ) || null;
    }, nestedShape.id);
    assert.ok(commentPoint, "viewer did not project the nested comment target");
    await b.page.mouse.click(commentPoint.clientX, commentPoint.clientY);
    const canvasComposer = b.page.locator('[data-comment-compose-input="true"]');
    await canvasComposer.waitFor({ state: "visible" });
    await canvasComposer.fill(canvasCommentPrefix);
    await b.page.locator('[data-comment-compose-action="emoji"]').click();
    await b.page.locator('[data-comment-compose-insert="👍"]').click();
    await moveCaretToEnd(canvasComposer);
    await canvasComposer.type(" ");
    await b.page.locator('[data-comment-compose-action="mention"]').click();
    await b.page.locator(
      `[data-comment-compose-mention="${ACCOUNT_A}"]`,
    ).click();
    const attachmentChooserPromise = b.page.waitForEvent("filechooser");
    await b.page.locator('[data-comment-compose-action="attach"]').click();
    const attachmentChooser = await attachmentChooserPromise;
    await attachmentChooser.setFiles(path.join(
      ROOT,
      "trash",
      "collaboration-audit",
      "figma-comment-modal-reference.png",
    ));
    await b.page.locator(".comment-compose-attachment img").waitFor({ state: "visible" });
    assert.match(
      await b.page.locator(".comment-compose-attachment img").getAttribute("src"),
      /[?&]X-Amz-Signature=/i,
      "comment attachment preview did not use a presigned private-object URL",
    );
    const canvasComposerValue = `${canvasCommentPrefix}👍 @${ACCOUNT_A} `;
    const canvasCommentBody = canvasComposerValue.trim();
    assert.equal(await canvasComposer.inputValue(), canvasComposerValue);
    await b.page.locator('[data-comment-compose-action="submit"]').click();
    const persistedCanvasComment = await waitFor(async () => {
      const list = (await api(`/v1/documents/${documentId}/comments`, {
        token: tokensB.access_token,
      })).body;
      const comment = list.comments.find((item) => item.body === canvasCommentBody) || null;
      return comment
        && comment.mentions.includes(meA.id)
        && comment.attachments.length === 1
        ? comment
        : null;
    }, "canvas comment aggregate did not persist its mention and attachment");
    assert.equal(persistedCanvasComment.page_id, firstPageId);
    assert.equal(Number.isFinite(Number(persistedCanvasComment.position_x)), true);
    assert.equal(Number.isFinite(Number(persistedCanvasComment.position_y)), true);
    assert.equal(
      persistedCanvasComment.node_id,
      anchoredFrame.id,
      "the comment did not attach to the top-level frame",
    );
    assert.equal(Number.isFinite(Number(persistedCanvasComment.anchor_offset_x)), true);
    assert.equal(Number.isFinite(Number(persistedCanvasComment.anchor_offset_y)), true);
    assert.equal(
      persistedCanvasComment.mentions.includes(meA.id),
      true,
      "the canvas composer mention did not resolve to the collaborator",
    );
    assert.equal(persistedCanvasComment.attachments.length, 1);
    assert.equal(persistedCanvasComment.attachments[0].content_type, "image/png");
    assert.equal(
      /[?#]/.test(persistedCanvasComment.attachments[0].asset_url),
      false,
      "comment attachment persisted an expiring signed URL",
    );
    assert.match(
      persistedCanvasComment.attachments[0].download_url,
      /[?&]X-Amz-Signature=/i,
      "comment attachment response did not mint a presigned download URL",
    );
    evidence.checks.commentComposerActions = true;
    evidence.checks.commentAttachmentBridge = true;
    evidence.checks.commentAttachmentPrivateDelivery = true;
    const aCanvasPin = a.page.locator(
      `.server-comment-pin-shell[data-comment-id="${persistedCanvasComment.id}"]`,
    );
    await aCanvasPin.waitFor({ state: "visible" });
    const pinBeforeMove = await aCanvasPin.boundingBox();
    assert.ok(pinBeforeMove, "A did not expose the anchored pin geometry");
    const frameBeforeMove = await b.page.evaluate((nodeId) => (
      window.__viewerDebug?.getNodeSummary?.(nodeId) || null
    ), anchoredFrame.id);
    await b.page.evaluate((nodeId) => {
      window.__figmaViewerDebug?.selectNode?.(nodeId, { render: false });
      window.__figmaViewerDebug?.nudgeSelectedNodeForTest?.(48, 24);
    }, anchoredFrame.id);
    const frameAfterMove = await waitFor(
      () => a.page.evaluate(({ nodeId, initialX, initialY }) => {
        const node = window.__viewerDebug?.getNodeSummary?.(nodeId);
        return node
          && node.x >= initialX + 47.9
          && node.y >= initialY + 23.9
          ? node
          : null;
      }, {
        nodeId: anchoredFrame.id,
        initialX: frameBeforeMove.x,
        initialY: frameBeforeMove.y,
      }),
      "A did not receive the attached frame movement",
    );
    const pinAfterMove = await waitFor(async () => {
      const box = await aCanvasPin.boundingBox();
      return box
        && box.x > pinBeforeMove.x + 20
        && box.y > pinBeforeMove.y + 8
        ? box
        : null;
    }, "the persisted comment pin did not move with its attached frame");
    const regionOutlineAfterMove = await waitFor(async () => {
      const box = await aRegionOutline.boundingBox();
      return box
        && box.x > regionOutlineBeforeMove.x + 20
        && box.y > regionOutlineBeforeMove.y + 8
        ? box
        : null;
    }, "the persisted comment region did not move with its attached frame");
    await a.page.locator(
      `.server-comment-pin-shell[data-comment-id="${persistedCanvasComment.id}"] .server-comment-pin`,
    ).click();
    await a.page.locator(
      `#viewer-comments-panel [data-vc-thread-id="${persistedCanvasComment.id}"].is-focused-from-canvas`,
    ).waitFor({ state: "visible" });
    const aFocusedThreadBeforeNavigation = expandedCommentThread(
      a.page,
      persistedCanvasComment.id,
    );
    await aFocusedThreadBeforeNavigation.waitFor({ state: 'visible' });
    await aFocusedThreadBeforeNavigation.locator('[data-comment-action="close"]').click();
    await aFocusedThreadBeforeNavigation.waitFor({ state: 'detached' });
    await a.page.locator(
      `#viewer-comments-panel [data-vc-thread-id="${persistedCanvasComment.id}"].is-selected`,
    ).waitFor({ state: 'detached' });
    const otherPageId = await a.page.evaluate((activePageId) => (
      Array.from(new Set(
        Array.from(document.querySelectorAll('[data-page-id]'))
          .map((button) => button.getAttribute('data-page-id')),
      )).find((pageId) => (
        pageId
        && pageId !== activePageId
        && window.__viewerDebug?.getPageSummary?.(pageId)
      )) || null
    ), firstPageId);
    assert.ok(otherPageId, "the comment navigation check needs a second page");
    const visibleOtherPageButton = a.page.locator(
      `[data-page-id="${otherPageId}"]:visible`,
    );
    assert.equal(
      await visibleOtherPageButton.count(),
      1,
      'the comment navigation setup needs one visible target page button',
    );
    const pageClickProbe = await visibleOtherPageButton.evaluate((button) => {
      const pageTabs = button.closest('#page-tabs');
      const probe = {
        captured: false,
        bubbled: false,
        defaultPrevented: false,
        targetPageId: button.getAttribute('data-page-id'),
        beforePageId: window.__viewerDebug?.getStateSnapshot?.().pageId || null,
        afterPageId: null,
      };
      const capture = (event) => {
        probe.captured = true;
        probe.defaultPrevented = event.defaultPrevented;
      };
      const bubble = (event) => {
        probe.bubbled = true;
        probe.defaultPrevented = event.defaultPrevented;
      };
      pageTabs?.addEventListener('click', capture, { capture: true, once: true });
      pageTabs?.addEventListener('click', bubble, { once: true });
      button.click();
      probe.afterPageId = window.__viewerDebug?.getStateSnapshot?.().pageId || null;
      return probe;
    });
    assert.equal(
      pageClickProbe.afterPageId,
      otherPageId,
      `the target page click did not synchronously switch pages: ${JSON.stringify(pageClickProbe)}`,
    );
    try {
      await waitFor(
        () => a.page.evaluate((pageId) => (
          window.__viewerDebug?.getStateSnapshot?.().pageId === pageId
        ), otherPageId),
        "A did not switch away from the comment page",
      );
    } catch (error) {
      const pageSwitchState = await a.page.evaluate((targetPageId) => {
        const rows = Array.from(document.querySelectorAll('[data-page-id]')).map((row) => ({
          pageId: row.getAttribute('data-page-id'),
          visible: !!(row.getClientRects().length && getComputedStyle(row).visibility !== 'hidden'),
          active: row.classList.contains('is-active'),
          readyTargetIds: Array.from(row.querySelectorAll('[data-page-ready-target-id]'))
            .map((target) => target.getAttribute('data-page-ready-target-id')),
          html: row.outerHTML.slice(0, 500),
        }));
        return {
          targetPageId,
          activePageId: window.__viewerDebug?.getStateSnapshot?.().pageId || null,
          targetPageSummary: window.__viewerDebug?.getPageSummary?.(targetPageId) || null,
          rows,
        };
      }, otherPageId);
      throw new Error(`${error.message}\npageSwitchState=${JSON.stringify(pageSwitchState)}`);
    }
    await a.page.evaluate(() => window.FigmaViewerComments.open());
    await a.page.evaluate((commentId) => {
      window.__collaborationE2EThreadClickEvents = [];
      for (const type of ['pointerdown', 'mousedown', 'mouseup', 'click']) {
        document.addEventListener(type, (event) => {
          window.__collaborationE2EThreadClickEvents.push({
            type,
            target: event.target?.outerHTML?.slice(0, 300) || null,
            surface: event.target?.closest?.('[data-vc-thread-surface]')
              ?.getAttribute('data-vc-thread-surface') || null,
          });
        }, { capture: true, once: true });
      }
      const surface = document.querySelector(
        `[data-vc-thread-surface="${commentId}"]`,
      );
      const rect = surface?.getBoundingClientRect?.() || null;
      window.__collaborationE2EThreadClickHitBefore = rect ? {
        rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
        hit: document.elementFromPoint(
          rect.left + (rect.width * 0.5),
          rect.top + (rect.height * 0.5),
        )?.outerHTML?.slice(0, 500) || null,
      } : null;
    }, persistedCanvasComment.id);
    await clickUntilVisible(
      commentThreadSurface(a.page, persistedCanvasComment.id),
      expandedCommentThread(a.page, persistedCanvasComment.id),
      'clicking A\'s aggregate thread did not open its canvas dialog',
    );
    const expectedAnchor = {
      x: Number(frameAfterMove.displayRect.x) + Number(persistedCanvasComment.anchor_offset_x),
      y: Number(frameAfterMove.displayRect.y) + Number(persistedCanvasComment.anchor_offset_y),
    };
    try {
      await waitFor(
        () => a.page.evaluate(({ pageId, anchor }) => {
          const snapshot = window.__viewerDebug?.getStateSnapshot?.();
          const rect = window.__viewerDebug?.getCanvasClientRect?.();
          if (!snapshot || !rect || snapshot.pageId !== pageId) return false;
          const center = window.__viewerDebug.scenePointFromClient(
            rect.left + (rect.width * 0.5),
            rect.top + (rect.height * 0.5),
          );
          return Math.abs(center.worldX - anchor.x) < 4
            && Math.abs(center.worldY - anchor.y) < 4;
        }, { pageId: firstPageId, anchor: expectedAnchor }),
        "clicking the sidebar thread did not navigate to its page and canvas anchor",
      );
    } catch (error) {
      const threadNavigationState = await a.page.evaluate(({ commentId, anchor }) => {
        const snapshot = window.__viewerDebug?.getStateSnapshot?.() || null;
        const rect = window.__viewerDebug?.getCanvasClientRect?.() || null;
        const center = rect ? window.__viewerDebug?.scenePointFromClient?.(
          rect.left + (rect.width * 0.5),
          rect.top + (rect.height * 0.5),
        ) : null;
        return {
          href: window.location.href,
          snapshot,
          rect,
          center,
          expectedAnchor: anchor,
          threadCard: document.querySelector(
            `[data-vc-thread-id="${commentId}"]`,
          )?.outerHTML?.slice(0, 1_200) || null,
          expanded: !!document.querySelector(
            `[data-comment-thread-dialog="${commentId}"]`,
          ),
          clickHitBefore: window.__collaborationE2EThreadClickHitBefore || null,
          clickEvents: window.__collaborationE2EThreadClickEvents || [],
        };
      }, { commentId: persistedCanvasComment.id, anchor: expectedAnchor });
      await a.page.screenshot({
        path: path.join(ARTIFACT_DIR, 'thread-navigation-failure.png'),
        fullPage: true,
      }).catch(() => {});
      throw new Error(
        `${error.message}\nthreadNavigationState=${JSON.stringify(threadNavigationState)}`,
      );
    }
    const replyPrefix = `Reply bridge ${Date.now()} `;
    const replyBody = `${replyPrefix}🎉 @${ACCOUNT_B}`.trim();
    const aExpandedThread = expandedCommentThread(a.page, persistedCanvasComment.id);
    await aExpandedThread.waitFor({ state: "visible" });
    const threadReplyComposer = aExpandedThread.locator(
      `[data-comment-thread-reply-input="${persistedCanvasComment.id}"]`,
    );
    await threadReplyComposer.fill(replyBody);
    assert.equal(
      (await threadReplyComposer.inputValue()).trim(),
      replyBody,
    );
    await aExpandedThread.locator('[data-comment-thread-reply-form] button[type="submit"]').click();
    const persistedReply = await waitFor(async () => {
      const list = (await api(`/v1/documents/${documentId}/comments`, {
        token: tokensA.access_token,
      })).body;
      return list.comments.find((item) => (
        item.parent_id === persistedCanvasComment.id
        && item.body === replyBody
      )) || null;
    }, "sidebar reply did not persist through the comment API");
    assert.equal((persistedReply.attachments || []).length, 0);
    assert.equal(persistedReply.mentions.includes(meB.id), true);
    await waitFor(
      async () => (
        await commentThreadCard(b.page, persistedCanvasComment.id)
          .locator('[data-vc-thread-reply-count]')
          .getAttribute('data-count')
      ) === '1',
      "B did not receive the realtime aggregate reply count",
    );
    await b.page.locator(
      `#viewer-comments-panel [data-vc-thread-id="${persistedCanvasComment.id}"].is-unread`,
    ).waitFor({ state: "visible" });
    await clickUntilVisible(
      commentThreadSurface(b.page, persistedCanvasComment.id),
      expandedCommentThread(b.page, persistedCanvasComment.id),
      'clicking B\'s aggregate thread did not open its canvas dialog',
    );
    const bExpandedPersistedThread = expandedCommentThread(b.page, persistedCanvasComment.id);
    await bExpandedPersistedThread.waitFor({ state: 'visible' });
    await bExpandedPersistedThread.locator(
      `[data-comment-thread-message="${persistedReply.id}"]`,
    ).filter({ hasText: replyPrefix.trim() }).waitFor({ state: 'visible' });
    await waitFor(async () => {
      const list = (await api(`/v1/documents/${documentId}/comments`, {
        token: tokensB.access_token,
      })).body;
      const thread = list.comments.filter((item) => (
        item.id === persistedCanvasComment.id
        || item.parent_id === persistedCanvasComment.id
      ));
      return thread.length >= 2 && thread.every((item) => item.read_at);
    }, "opening a comment thread did not persist user-scoped read state");
    evidence.checks.commentReadState = true;
    evidence.checks.commentReplyComposerBridge = true;

    await bExpandedPersistedThread.locator('[data-comment-action="close"]').click();
    const bAggregateCard = commentThreadCard(b.page, persistedCanvasComment.id);
    const aggregateGeometry = await bAggregateCard.evaluate((card) => {
      const inner = card.querySelector('.viewer-comment-thread__inner');
      const header = card.querySelector('.viewer-comment-card-header');
      const avatar = card.querySelector('.viewer-comment-avatar');
      const controls = card.querySelector('.viewer-comment-card-controls');
      const cardRect = card.getBoundingClientRect();
      const innerRect = inner?.getBoundingClientRect();
      const headerRect = header?.getBoundingClientRect();
      const avatarRect = avatar?.getBoundingClientRect();
      return {
        card: cardRect && { width: cardRect.width, height: cardRect.height },
        inner: innerRect && { width: innerRect.width, x: innerRect.x, y: innerRect.y },
        header: headerRect && { height: headerRect.height },
        avatar: avatarRect && { width: avatarRect.width, height: avatarRect.height },
        controlsOpacity: controls ? getComputedStyle(controls).opacity : null,
      };
    });
    assert.equal(aggregateGeometry.card.width, 240);
    assert.equal(aggregateGeometry.inner.width, 224);
    assert.equal(aggregateGeometry.header.height, 28);
    assert.deepEqual(aggregateGeometry.avatar, { width: 24, height: 24 });

    const aReceiptBeforeUnread = (await api(
      `/v1/documents/${documentId}/comments`,
      { token: tokensA.access_token },
    )).body.comments
      .filter((item) => (
        item.id === persistedCanvasComment.id
        || item.parent_id === persistedCanvasComment.id
      ))
      .map((item) => [item.id, item.read_at]);
    await bAggregateCard.hover();
    const bThreadMore = bAggregateCard.locator('[data-vc-thread-more]');
    assert.equal(await bThreadMore.evaluate((button) => getComputedStyle(button.parentElement).opacity), '1');
    await bThreadMore.click();
    const rowMenu = b.page.locator('#viewer-comment-row-menu');
    await rowMenu.waitFor({ state: 'visible' });
    assert.equal(
      await b.page.evaluate(() => document.activeElement?.id),
      'viewer-comment-row-menu',
      'opening a thread menu did not focus its painted shell',
    );
    await b.page.keyboard.press('ArrowDown');
    assert.equal(
      await b.page.evaluate(() => document.activeElement?.dataset?.vcThreadAction),
      'mark-unread',
      'thread menu ArrowDown did not focus its first action',
    );
    await b.page.keyboard.press('Escape');
    assert.equal(
      await b.page.evaluate((commentId) => (
        document.activeElement?.getAttribute('data-vc-thread-more') === commentId
      ), persistedCanvasComment.id),
      true,
      'thread menu Escape did not restore More focus',
    );
    await bThreadMore.click();
    const markUnreadResponsePromise = b.page.waitForResponse((response) => (
      response.request().method() === 'DELETE'
      && response.url().endsWith(`/v1/comments/${persistedCanvasComment.id}/read`)
    ), { timeout: 10_000 });
    await rowMenu.locator('[data-vc-thread-action="mark-unread"]').click();
    const markUnreadResponse = await markUnreadResponsePromise;
    assert.equal(
      markUnreadResponse.status(),
      204,
      'Mark as unread did not return the recursive-unread success status',
    );
    try {
      await waitFor(async () => {
        const list = (await api(`/v1/documents/${documentId}/comments`, {
          token: tokensB.access_token,
        })).body;
        const thread = list.comments.filter((item) => (
          item.id === persistedCanvasComment.id
          || item.parent_id === persistedCanvasComment.id
        ));
        return thread.length >= 2 && thread.every((item) => !item.read_at);
      }, 'Mark as unread did not recursively clear B\'s thread receipts');
    } catch (error) {
      const unreadState = (await api(`/v1/documents/${documentId}/comments`, {
        token: tokensB.access_token,
      })).body.comments.filter((item) => (
        item.id === persistedCanvasComment.id
        || item.parent_id === persistedCanvasComment.id
      )).map((item) => ({
        id: item.id,
        parentId: item.parent_id || null,
        readAt: item.read_at || null,
        updatedAt: item.updated_at || null,
      }));
      throw new Error(`${error.message}\nunreadState=${JSON.stringify(unreadState)}`);
    }
    const aReceiptAfterUnread = (await api(
      `/v1/documents/${documentId}/comments`,
      { token: tokensA.access_token },
    )).body.comments
      .filter((item) => (
        item.id === persistedCanvasComment.id
        || item.parent_id === persistedCanvasComment.id
      ))
      .map((item) => [item.id, item.read_at]);
    assert.deepEqual(
      aReceiptAfterUnread,
      aReceiptBeforeUnread,
      'B marking unread changed A\'s user-scoped receipts',
    );
    await b.page.evaluate(() => {
      window.dispatchEvent(new CustomEvent('figma:comment-thread-selection-changed', {
        detail: { commentId: null },
      }));
    });
    await b.page.locator(
      `#viewer-comments-panel [data-vc-thread-id="${persistedCanvasComment.id}"].is-selected`,
    ).waitFor({ state: 'detached' });
    await b.page.mouse.move(500, 500);
    await b.page.locator(
      `#viewer-comments-panel [data-vc-thread-id="${persistedCanvasComment.id}"].is-unread`,
    ).waitFor({ state: 'visible' });
    const unreadRestState = await bAggregateCard.evaluate((card) => ({
      className: card.className,
      hovered: card.matches(':hover'),
      activeElement: document.activeElement?.outerHTML?.slice(0, 240) || '',
      rect: (() => {
        const value = card.getBoundingClientRect();
        return { x: value.x, y: value.y, width: value.width, height: value.height };
      })(),
      dotDisplay: getComputedStyle(card.querySelector('.viewer-comment-unread')).display,
      dotVisibility: getComputedStyle(card.querySelector('.viewer-comment-unread')).visibility,
      controlsOpacity: getComputedStyle(card.querySelector('.viewer-comment-card-controls')).opacity,
      background: getComputedStyle(card.querySelector('.viewer-comment-thread__inner')).backgroundColor,
    }));
    assert.equal(
      unreadRestState.dotDisplay,
      'block',
      `unread rest paint mismatch: ${JSON.stringify(unreadRestState)}`,
    );
    assert.equal(unreadRestState.dotVisibility, 'visible');
    assert.equal(unreadRestState.controlsOpacity, '0');
    assert.equal(unreadRestState.background, 'rgba(0, 0, 0, 0)');
    await bAggregateCard.hover();
    const unreadHoverState = await bAggregateCard.evaluate((card) => ({
      dotDisplay: getComputedStyle(card.querySelector('.viewer-comment-unread')).display,
      dotVisibility: getComputedStyle(card.querySelector('.viewer-comment-unread')).visibility,
      controlsOpacity: getComputedStyle(card.querySelector('.viewer-comment-card-controls')).opacity,
      background: getComputedStyle(card.querySelector('.viewer-comment-thread__inner')).backgroundColor,
    }));
    assert.equal(unreadHoverState.dotDisplay, 'block');
    assert.equal(unreadHoverState.dotVisibility, 'hidden');
    assert.equal(unreadHoverState.controlsOpacity, '1');
    assert.equal(unreadHoverState.background, 'rgb(56, 56, 56)');
    await b.page.screenshot({
      path: path.join(ARTIFACT_DIR, 'comment-thread-card-unread-hover.png'),
      fullPage: true,
    });

    await b.page.evaluate(() => {
      window.__copiedCommentThreadLink = null;
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async (value) => {
            window.__copiedCommentThreadLink = String(value);
          },
        },
      });
    });
    const beforeCopyUrl = b.page.url();
    await bThreadMore.click();
    await rowMenu.locator('[data-vc-thread-action="copy-link"]').click();
    const copiedCommentLink = await waitFor(
      () => b.page.evaluate(() => window.__copiedCommentThreadLink),
      'Copy link did not write the thread deep link',
    );
    const expectedCommentLink = new URL(beforeCopyUrl);
    expectedCommentLink.searchParams.set('doc', documentId);
    expectedCommentLink.hash = `comment=${persistedCanvasComment.id}`;
    assert.equal(copiedCommentLink, expectedCommentLink.href);
    assert.equal(b.page.url(), beforeCopyUrl, 'Copy link navigated the current page');
    const copyLinkToast = b.page.locator('#viewer-comment-resolution-toast');
    await copyLinkToast.waitFor({ state: 'visible' });
    assert.equal(await copyLinkToast.getAttribute('role'), 'group');
    assert.equal(
      await copyLinkToast.locator('[role="alert"]').textContent(),
      'Link to selection copied to clipboard',
    );
    await b.page.evaluate((commentId) => {
      window.location.hash = `comment=${encodeURIComponent(commentId)}`;
    }, persistedCanvasComment.id);
    await expandedCommentThread(b.page, persistedCanvasComment.id).waitFor({ state: 'visible' });
    await b.page.locator(
      `#viewer-comments-panel [data-vc-thread-id="${persistedCanvasComment.id}"].is-selected`,
    ).waitFor({ state: 'visible' });
    await waitFor(async () => {
      const list = (await api(`/v1/documents/${documentId}/comments`, {
        token: tokensB.access_token,
      })).body;
      return list.comments
        .filter((item) => (
          item.id === persistedCanvasComment.id
          || item.parent_id === persistedCanvasComment.id
        ))
        .every((item) => item.read_at);
    }, 'thread deep link did not mark the aggregate thread read');
    await b.page.evaluate((url) => history.replaceState(null, '', url), beforeCopyUrl);
    evidence.checks.commentThreadCardGeometry = true;
    evidence.checks.commentThreadMoreMenuLifecycle = true;
    evidence.checks.commentThreadMarkUnreadLifecycle = true;
    evidence.checks.commentThreadCopyLink = true;
    evidence.checks.commentThreadDeepLink = true;

    await threadReplyComposer.waitFor({ state: "visible" });
    await threadReplyComposer.fill("Styled");
    await threadReplyComposer.selectText();
    await threadReplyComposer.press("Meta+b");
    assert.equal(await threadReplyComposer.inputValue(), "**Styled**");
    await moveCaretToEnd(threadReplyComposer);
    await threadReplyComposer.type("\n- First item\n- Second item\n[Docs](https://example.com)");
    const styledCommentBody = await threadReplyComposer.inputValue();
    await aExpandedThread.locator('[data-comment-thread-reply-form] button[type="submit"]').click();
    const persistedStyledComment = await waitFor(async () => {
      const list = (await api(`/v1/documents/${documentId}/comments`, {
        token: tokensA.access_token,
      })).body;
      return list.comments.find((item) => item.body === styledCommentBody) || null;
    }, "styled comment did not persist");
    const styledThread = bExpandedPersistedThread.locator(
      `[data-comment-thread-message="${persistedStyledComment.id}"]`,
    );
    await styledThread.waitFor({ state: "visible" });
    try {
      await waitFor(async () => (
        await styledThread.locator("strong").count() === 1
        && await styledThread.locator("li").count() === 2
        && await styledThread.locator('a[href="https://example.com"]').count() === 1
      ), "styled comment did not render its rich-text structure");
      assert.equal(await styledThread.locator("strong").textContent(), "Styled");
    } catch (error) {
      const richTextState = await b.page.evaluate(({ commentId, body }) => {
        const element = document.querySelector(
          `[data-comment-thread-message="${CSS.escape(commentId)}"]`,
        );
        return {
          body,
          innerHTML: element?.innerHTML || null,
          textContent: element?.textContent || null,
          reactCommentsOwner: !!element?.closest('[data-editor-comments-canvas="react"]'),
          richTextPresent: !!element?.querySelector('.comment-rich-text'),
          comment: window.FigmaViewerComments?.getComments?.()
            ?.find((item) => item.id === commentId) || null,
        };
      }, {
        commentId: persistedStyledComment.id,
        body: styledCommentBody,
      });
      await b.page.screenshot({
        path: path.join(ARTIFACT_DIR, "styled-comment-failure.png"),
        fullPage: true,
      }).catch(() => {});
      throw new Error(`${error.message}\nrichTextState=${JSON.stringify(richTextState)}`);
    }
    await b.page.locator(
      `#viewer-comments-panel [data-vc-thread-id="${persistedCanvasComment.id}"].is-unread`,
    ).waitFor({ state: "visible" });
    assert.equal(
      await commentThreadCard(b.page, persistedCanvasComment.id)
        .locator('[data-vc-thread-reply-count]')
        .getAttribute('data-count'),
      '2',
      'the aggregate card did not recursively count both replies',
    );
    const selectedUnreadState = await commentThreadCard(b.page, persistedCanvasComment.id)
      .evaluate((card) => ({
        background: getComputedStyle(card.querySelector('.viewer-comment-thread__inner')).backgroundColor,
        controlsOpacity: getComputedStyle(card.querySelector('.viewer-comment-card-controls')).opacity,
        dotDisplay: getComputedStyle(card.querySelector('.viewer-comment-unread')).display,
        dotVisibility: getComputedStyle(card.querySelector('.viewer-comment-unread')).visibility,
      }));
    assert.equal(selectedUnreadState.background, 'rgb(57, 67, 96)');
    assert.equal(selectedUnreadState.controlsOpacity, '1');
    assert.equal(selectedUnreadState.dotDisplay, 'block');
    assert.equal(selectedUnreadState.dotVisibility, 'hidden');
    evidence.checks.commentThreadReplyCount = true;

    await commentThreadCard(b.page, persistedCanvasComment.id)
      .locator('[data-vc-toggle-resolve]')
      .click();
    const resolveToast = b.page.locator('#viewer-comment-resolution-toast');
    await resolveToast.waitFor({ state: 'visible' });
    await waitFor(async () => (
      await resolveToast.locator('.viewer-comment-resolution-toast__message').textContent()
    ) === 'Comment resolved', 'resolve feedback did not replace the Copy link alert');
    assert.equal(await resolveToast.getAttribute('role'), 'group');
    assert.equal(await resolveToast.locator('[role="alert"]').count(), 1);
    await waitFor(async () => {
      const list = (await api(`/v1/documents/${documentId}/comments`, {
        token: tokensB.access_token,
      })).body;
      return !!list.comments.find((item) => item.id === persistedCanvasComment.id)?.resolved_at;
    }, 'resolving the aggregate thread did not persist');
    await commentThreadCard(b.page, persistedCanvasComment.id).waitFor({ state: 'detached' });
    await commentThreadCard(a.page, persistedCanvasComment.id).waitFor({ state: 'detached' });
    await b.page.screenshot({
      path: path.join(ARTIFACT_DIR, 'comment-thread-resolve-undo.png'),
      fullPage: true,
    });
    await resolveToast.locator('[data-vc-resolve-undo]').click();
    await waitFor(async () => {
      const list = (await api(`/v1/documents/${documentId}/comments`, {
        token: tokensB.access_token,
      })).body;
      return list.comments.find((item) => item.id === persistedCanvasComment.id)?.resolved_at == null;
    }, 'Undo did not reopen the resolved aggregate thread');
    await commentThreadCard(b.page, persistedCanvasComment.id).waitFor({ state: 'visible' });
    await commentThreadCard(a.page, persistedCanvasComment.id).waitFor({ state: 'visible' });
    evidence.checks.commentThreadResolveUndoLifecycle = true;

    const markAllUnreadProbe = (await api(`/v1/documents/${documentId}/comments`, {
      method: 'POST',
      token: tokensA.access_token,
      body: {
        body: `Mark all unread probe ${Date.now()}`,
        parent_id: null,
        node_id: null,
      },
    })).body;
    await b.page.locator(
      `#viewer-comments-panel [data-vc-thread-id="${markAllUnreadProbe.id}"].is-unread`,
    ).waitFor({ state: 'visible' });

    await b.page.locator('[data-vc-menu-trigger="settings"]').click();
    assert.equal(
      await b.page.evaluate(() => (
        document.activeElement?.matches?.('[data-vc-menu="settings"]') === true
      )),
      true,
      "opening comment settings did not transfer focus into the menu",
    );
    await b.page.keyboard.press("ArrowDown");
    assert.equal(
      await b.page.evaluate(() => (
        document.activeElement?.matches?.('[data-vc-hide-comments]') === true
      )),
      true,
      "comment settings ArrowDown did not focus the first menu item",
    );
    await b.page.keyboard.press("Escape");
    assert.equal(
      await b.page.evaluate(() => (
        document.activeElement?.matches?.('[data-vc-menu-trigger="settings"]') === true
      )),
      true,
      "comment settings Escape did not restore trigger focus",
    );
    await b.page.locator('[data-vc-menu-trigger="settings"]').click();
    assert.notEqual(
      await b.page.locator('[data-vc-mark-all-read]').getAttribute('aria-disabled'),
      'true',
      "Mark all as read was disabled while unread comments existed",
    );
    await b.page.locator('[data-vc-mark-all-read]').click();
    await waitFor(async () => {
      const list = (await api(`/v1/documents/${documentId}/comments`, {
        token: tokensB.access_token,
      })).body;
      return list.comments.length > 0 && list.comments.every((item) => item.read_at);
    }, "Mark all as read did not persist for the current document");
    await b.page.locator('[data-vc-menu-trigger="settings"]').click();
    assert.equal(
      await b.page.locator('[data-vc-mark-all-read]').getAttribute('aria-disabled'),
      'true',
      "Mark all as read stayed enabled after every comment became read",
    );
    await b.page.locator('[data-vc-notification="mentions"]').click();
    const notificationKey = `email.comments.file.${documentId}`;
    await waitFor(async () => {
      const prefs = (await api('/v1/me/notification-prefs', {
        token: tokensB.access_token,
      })).body?.prefs || {};
      return prefs[`${notificationKey}.mentions`] === true
        && prefs[`${notificationKey}.everything`] === false
        && prefs[`${notificationKey}.nothing`] === false;
    }, "per-file comment notification preference did not persist");
    await b.page.locator('[data-vc-menu-trigger="filter"]').click();
    assert.equal(
      await b.page.evaluate(() => (
        document.activeElement?.matches?.('[data-vc-menu="filter"]') === true
      )),
      true,
      "opening comment filters did not transfer focus into the menu",
    );
    assert.equal(
      await b.page.locator('[data-vc-filter-toggle="resolved"]').getAttribute('aria-checked'),
      'false',
      "resolved comments were visible by default instead of matching Figma's hidden default",
    );
    await b.page.locator('[data-vc-filter-toggle="resolved"]').click();
    assert.equal(
      await b.page.locator('[data-vc-menu="filter"]').isVisible(),
      false,
      "a comment filter choice did not close its menu",
    );
    await b.page.locator('[data-vc-menu-trigger="filter"]').click();
    assert.equal(
      await b.page.locator('[data-vc-filter-toggle="resolved"]').getAttribute('aria-checked'),
      'true',
      "resolved-comments filter did not retain its session value",
    );
    await b.page.locator('[data-vc-filter-toggle="resolved"]').click();

    await b.page.locator('[data-vc-menu-trigger="settings"]').click();
    assert.equal(
      await b.page.locator('[data-vc-hide-comments]').getAttribute('aria-checked'),
      'false',
      "comments started hidden before the visibility lifecycle test",
    );
    await b.page.locator('[data-vc-hide-comments]').click();
    await waitFor(
      () => b.page.evaluate(() => (
        window.FigmaViewerCommentsVisibility?.isVisible?.() === false
        && document.getElementById('viewer-comments-shell')?.hidden === true
      )),
      "Hide comments did not hide pins and close the panel",
    );
    await b.page.evaluate(() => window.FigmaViewerComments.open());
    await b.page.locator('[data-vc-menu-trigger="settings"]').waitFor({ state: 'visible' });
    await b.page.locator('[data-vc-menu-trigger="settings"]').click();
    assert.equal(
      await b.page.locator('[data-vc-hide-comments]').getAttribute('aria-checked'),
      'true',
      "reopening Comments lost the hidden-pin state",
    );
    await b.page.locator('[data-vc-hide-comments]').click();
    assert.equal(
      await b.page.evaluate(() => window.FigmaViewerCommentsVisibility?.isVisible?.()),
      true,
      "Hide comments did not restore comment pins on its second activation",
    );
    assert.equal(
      await b.page.locator('#viewer-comments-shell').isVisible(),
      true,
      "restoring comment pins unexpectedly closed the open Comments panel",
    );
    await b.page.keyboard.press('Shift+C');
    await waitFor(
      () => b.page.evaluate(() => (
        window.FigmaViewerCommentsVisibility?.isVisible?.() === false
        && document.getElementById('viewer-comments-shell')?.hidden === true
      )),
      "Shift+C did not hide comments and close the open panel",
    );
    await b.page.keyboard.press('Shift+C');
    await waitFor(
      () => b.page.evaluate(() => (
        window.FigmaViewerCommentsVisibility?.isVisible?.() === true
        && document.getElementById('viewer-comments-shell')?.hidden === true
      )),
      "Shift+C did not restore pins while leaving the closed panel closed",
    );
    await b.page.evaluate(() => window.FigmaViewerComments.open());
    await b.page.locator('[data-vc-menu-trigger="settings"]').waitFor({ state: 'visible' });
    evidence.checks.commentMenuKeyboardLifecycle = true;
    evidence.checks.commentFilterLifecycle = true;
    evidence.checks.commentMarkAllDisabledState = true;
    evidence.checks.commentVisibilityLifecycle = true;
    evidence.checks.commentVisibilityShortcut = true;
    evidence.checks.commentTextStyling = true;

    const detachedLocation = await a.page.evaluate((frameId) => {
      const frame = window.__viewerDebug?.getNodeSummary?.(frameId);
      const rect = frame?.displayRect;
      const canvas = window.__viewerDebug?.getCanvasClientRect?.();
      if (!rect || !canvas) return null;
      const candidates = [
        [Number(rect.x) + Number(rect.width) + 120, Number(rect.y) + Number(rect.height) + 80],
        [Number(rect.x) - 120, Number(rect.y) + Number(rect.height) + 80],
        [Number(rect.x) + Number(rect.width) + 120, Number(rect.y) - 80],
        [Number(rect.x) - 120, Number(rect.y) - 80],
      ];
      for (const [worldX, worldY] of candidates) {
        const client = window.__viewerDebug?.clientPointFromWorld?.(worldX, worldY);
        if (
          !client
          || client.clientX < canvas.left + 40
          || client.clientX > canvas.right - 40
          || client.clientY < canvas.top + 40
          || client.clientY > canvas.bottom - 40
        ) {
          continue;
        }
        const hits = window.__viewerDebug?.getSelectionCandidateIdsAtClientPoint?.(
          client.clientX,
          client.clientY,
        ) || [];
        if (hits.length === 0) {
          return { worldX, worldY, ...client };
        }
      }
      return null;
    }, anchoredFrame.id);
    assert.ok(detachedLocation, "could not find a visible blank-canvas relocation target");
    const movablePin = a.page.locator(
      `.server-comment-pin-shell[data-comment-id="${persistedCanvasComment.id}"] .server-comment-pin`,
    );
    const movablePinBox = await movablePin.boundingBox();
    assert.ok(movablePinBox, "the persisted comment pin was not draggable");
    await a.page.mouse.move(
      movablePinBox.x + (movablePinBox.width * 0.5),
      movablePinBox.y + (movablePinBox.height * 0.5),
    );
    await a.page.mouse.down();
    await a.page.mouse.move(detachedLocation.clientX, detachedLocation.clientY, { steps: 8 });
    await a.page.mouse.up();
    const detachedComment = await waitFor(async () => {
      const list = (await api(`/v1/documents/${documentId}/comments`, {
        token: tokensA.access_token,
      })).body;
      const item = list.comments.find((candidate) => candidate.id === persistedCanvasComment.id);
      return item
        && !item.node_id
        && Math.abs(Number(item.position_x) - detachedLocation.worldX) < 2
        && Math.abs(Number(item.position_y) - detachedLocation.worldY) < 2
        ? item
        : null;
    }, "dragging the comment pin did not persist its detached canvas location");
    assert.equal(detachedComment.anchor_offset_x, undefined);
    assert.equal(detachedComment.anchor_offset_y, undefined);
    await waitFor(
      () => b.page.evaluate((commentId) => {
        const comment = window.FigmaViewerComments?.getComments?.()
          ?.find((item) => item.id === commentId);
        return !!comment && !comment.node_id;
      }, persistedCanvasComment.id),
      "B did not receive the realtime comment relocation",
    );
    await a.page.screenshot({
      path: path.join(ARTIFACT_DIR, "canvas-comment-bridge.png"),
      fullPage: true,
    });
    evidence.canvasComment = {
      id: persistedCanvasComment.id,
      nodeId: persistedCanvasComment.node_id,
      anchorOffsetX: persistedCanvasComment.anchor_offset_x,
      anchorOffsetY: persistedCanvasComment.anchor_offset_y,
      pinDelta: {
        x: pinAfterMove.x - pinBeforeMove.x,
        y: pinAfterMove.y - pinBeforeMove.y,
      },
      detachedAt: {
        x: detachedComment.position_x,
        y: detachedComment.position_y,
      },
    };
    evidence.regionComment = {
      id: persistedRegionComment.id,
      nodeId: persistedRegionComment.node_id,
      width: persistedRegionComment.region_width,
      height: persistedRegionComment.region_height,
      outlineDelta: {
        x: regionOutlineAfterMove.x - regionOutlineBeforeMove.x,
        y: regionOutlineAfterMove.y - regionOutlineBeforeMove.y,
      },
    };
    evidence.commentReply = {
      id: persistedReply.id,
      parentId: persistedReply.parent_id,
      attachments: (persistedReply.attachments || []).length,
      mentions: (persistedReply.mentions || []).length,
    };
    evidence.checks.canvasCommentBridge = true;
    evidence.checks.commentRelocationBridge = true;

    const comment = (await api(`/v1/documents/${documentId}/comments`, {
      method: "POST",
      token: tokensA.access_token,
      body: {
        body: "Reaction bridge check",
        parent_id: null,
        node_id: null,
        page_id: firstPageId,
        position_x: 240,
        position_y: 180,
      },
    })).body;
    await a.page.evaluate(() => window.FigmaViewerComments.open());
    await b.page.evaluate(() => window.FigmaViewerComments.open());
    const bThread = commentThreadCard(b.page, comment.id);
    await bThread.waitFor({ state: "visible" });
    const bReactionThread = expandedCommentThread(b.page, comment.id);
    await clickUntilVisible(
      commentThreadSurface(b.page, comment.id),
      bReactionThread,
      'clicking B\'s reaction thread did not open its canvas dialog',
    );
    const bReactionPickerTrigger = bReactionThread.locator(
      `[data-comment-thread-reaction-picker="${comment.id}"]`,
    );
    const bReactionPicker = bReactionThread.locator('.comment-thread-reaction-picker');
    await clickUntilVisible(
      bReactionPickerTrigger,
      bReactionPicker,
      'clicking the add-reaction trigger did not open its picker',
    );
    await b.page.screenshot({
      path: path.join(ARTIFACT_DIR, "comment-reaction-picker.png"),
      fullPage: true,
    });
    await bReactionThread.locator(
      `[data-comment-thread-reaction="${comment.id}"][data-comment-thread-reaction-emoji="👍"]`,
    ).click();
    await waitFor(async () => {
      const list = (await api(`/v1/documents/${documentId}/comments`, {
        token: tokensA.access_token,
      })).body;
      return list.comments.find((item) => item.id === comment.id)?.reactions?.["👍"]?.count === 1;
    }, "reaction API did not persist the viewer action");
    await waitFor(
      () => a.page.evaluate((commentId) => (
        window.FigmaViewerComments?.getComments?.()
          ?.find((item) => item.id === commentId)
          ?.reactions?.['👍']?.count === 1
      ), comment.id),
      "A's comment snapshot did not live-refresh B's reaction",
    );
    const aReactionThread = expandedCommentThread(a.page, comment.id);
    await clickUntilVisible(
      commentThreadSurface(a.page, comment.id),
      aReactionThread,
      'clicking A\'s reaction thread did not open its canvas dialog',
    );
    await aReactionThread.locator(
      `[data-comment-thread-reaction-toggle="${comment.id}"][data-comment-thread-reaction-emoji="👍"]`,
    ).waitFor({ state: 'visible' });
    await a.page.screenshot({
      path: path.join(ARTIFACT_DIR, "comment-reaction.png"),
      fullPage: true,
    });
    await aReactionThread.locator('[data-comment-action="close"]').click();
    await bReactionThread.locator('[data-comment-action="close"]').click();
    evidence.checks.commentReactionBridge = true;

    // Recurse past the twelve quick reactions in the sidebar. The canvas
    // thread exposes Figma's full emoji catalog, so a complex ZWJ sequence
    // must persist, aggregate for the receiving user, live-refresh the peer,
    // and toggle back off through the visible reaction pill.
    const complexReactionEmoji = "😶‍🌫️";
    const bCanvasCommentPin = b.page.locator(
      `.comment-pin[data-comment-id="${persistedCanvasComment.id}"]`,
    );
    assert.equal(
      await bCanvasCommentPin.count(),
      1,
      "B did not render exactly one pin for the persisted canvas comment",
    );
    await bCanvasCommentPin.click();
    const bCanvasThread = b.page.locator(
      `[data-comment-thread-dialog="${persistedCanvasComment.id}"]`,
    );
    await bCanvasThread.waitFor({ state: "visible" });
    const bFullReactionPicker = bCanvasThread.locator(
      `[data-comment-thread-reaction-picker="${persistedCanvasComment.id}"]`,
    );
    assert.equal(await bFullReactionPicker.count(), 1);
    await bFullReactionPicker.click();
    const bFullReactionPickerShell = bCanvasThread.locator(
      '.comment-thread-reaction-picker',
    );
    const frequentReactionOrder = await bFullReactionPickerShell
      .locator('[data-comment-emoji-section="frequent"] [data-comment-emoji]')
      .allTextContents();
    assert.deepEqual(
      frequentReactionOrder,
      ["➕", "👍", "👎", "👀", "😍", "😂", "🔥", "😀", "😅"],
      "fresh-account frequently-used reactions diverged from the live Figma seed",
    );
    const bComplexReactionChoice = bCanvasThread.locator(
      `[data-comment-thread-reaction="${persistedCanvasComment.id}"][data-comment-thread-reaction-emoji="${complexReactionEmoji}"]`,
    );
    await bComplexReactionChoice.waitFor({ state: "visible" });
    const complexReactionPickerBox = await waitFor(
      () => bCanvasThread.locator('.comment-thread-reaction-picker').boundingBox(),
      'full reaction picker has no painted box',
    );
    const complexReactionViewport = await b.page.evaluate(() => ({
      width: window.innerWidth,
      height: window.innerHeight,
    }));
    assert.ok(
      complexReactionPickerBox.x >= 15.5
      && complexReactionPickerBox.y >= 15.5
      && complexReactionPickerBox.x + complexReactionPickerBox.width
        <= complexReactionViewport.width - 15.5
      && complexReactionPickerBox.y + complexReactionPickerBox.height
        <= complexReactionViewport.height - 15.5,
      `full reaction picker escaped the viewport: ${JSON.stringify({
        box: complexReactionPickerBox,
        viewport: complexReactionViewport,
      })}`,
    );
    await b.page.screenshot({
      path: path.join(ARTIFACT_DIR, "comment-reaction-full-catalog.png"),
      fullPage: true,
    });
    const bReactionSearch = bFullReactionPickerShell.locator(
      '[data-comment-emoji-search="true"]',
    );
    await bReactionSearch.fill("clouds");
    await bComplexReactionChoice.waitFor({ state: "visible" });
    await waitFor(
      async () => (
        await bComplexReactionChoice.getAttribute("aria-selected") === "true"
        && await bComplexReactionChoice.getAttribute("tabindex") === "0"
      ),
      "filtered reaction choice did not become the active roving-tabindex option",
    );
    assert.equal(await bComplexReactionChoice.getAttribute("aria-label"), "face_in_clouds");
    assert.equal(await bComplexReactionChoice.getAttribute("aria-selected"), "true");
    assert.equal(await bComplexReactionChoice.getAttribute("tabindex"), "0");
    await bReactionSearch.press("Enter");
    await waitFor(async () => {
      const list = (await api(`/v1/documents/${documentId}/comments`, {
        token: tokensA.access_token,
      })).body;
      return list.comments
        .find((item) => item.id === persistedCanvasComment.id)
        ?.reactions?.[complexReactionEmoji]?.count === 1;
    }, "complex canvas-thread reaction did not persist");
    await waitFor(
      () => a.page.evaluate(({ commentId, emoji }) => (
        window.FigmaViewerComments?.getComments?.()
          ?.find((item) => item.id === commentId)
          ?.reactions?.[emoji]?.count === 1
      ), { commentId: persistedCanvasComment.id, emoji: complexReactionEmoji }),
      "A's comment snapshot did not live-refresh the complex reaction",
    );
    const bComplexReactionPill = bCanvasThread.locator(
      `[data-comment-thread-reaction-toggle="${persistedCanvasComment.id}"][data-comment-thread-reaction-emoji="${complexReactionEmoji}"]`,
    );
    await bComplexReactionPill.waitFor({ state: "visible" });
    assert.equal(await bComplexReactionPill.getAttribute("aria-pressed"), "true");
    await bComplexReactionPill.click();
    await waitFor(async () => {
      const list = (await api(`/v1/documents/${documentId}/comments`, {
        token: tokensB.access_token,
      })).body;
      return !list.comments
        .find((item) => item.id === persistedCanvasComment.id)
        ?.reactions?.[complexReactionEmoji];
    }, "complex canvas-thread reaction did not toggle off");
    await waitFor(
      () => a.page.evaluate(({ commentId, emoji }) => (
        !window.FigmaViewerComments?.getComments?.()
          ?.find((item) => item.id === commentId)
          ?.reactions?.[emoji]
      ), { commentId: persistedCanvasComment.id, emoji: complexReactionEmoji }),
      "A's comment snapshot did not live-refresh the reaction removal",
    );
    await bFullReactionPicker.click();
    const bEscapeSearch = bCanvasThread.locator(
      '.comment-thread-reaction-picker [data-comment-emoji-search="true"]',
    );
    await bEscapeSearch.fill("melting");
    const bMeltingChoice = bCanvasThread.locator(
      `[data-comment-thread-reaction="${persistedCanvasComment.id}"][data-comment-thread-reaction-emoji="🫠"]`,
    );
    assert.equal(await bMeltingChoice.getAttribute("aria-label"), "melting_face");
    assert.equal(await bMeltingChoice.getAttribute("aria-selected"), "true");
    await bEscapeSearch.press("Escape");
    await waitFor(
      async () => (await bCanvasThread.locator('.comment-thread-reaction-picker').count()) === 0,
      "Escape did not close the full reaction picker",
    );
    await waitFor(
      () => b.page.evaluate((commentId) => (
        document.activeElement?.getAttribute('data-comment-thread-message') === commentId
      ), persistedCanvasComment.id),
      "Escape did not return focus to the Figma-aligned thread message",
      5_000,
    );
    evidence.commentReaction = {
      emoji: complexReactionEmoji,
      addedBy: ACCOUNT_B,
      peerAddObserved: true,
      removedBySameUser: true,
      peerRemovalObserved: true,
      keyboardSearchSelected: true,
      escapeReturnedFocusToThreadMessage: true,
      freshAccountFrequentlyUsedOrder: frequentReactionOrder,
      pickerBox: complexReactionPickerBox,
      viewport: complexReactionViewport,
    };
    evidence.checks.commentReactionCatalogBridge = true;
    evidence.checks.commentReactionPickerContainment = true;
    evidence.checks.commentReactionToggleBridge = true;
    evidence.checks.commentReactionKeyboardSearch = true;
    evidence.checks.commentReactionEscapeFocusReset = true;

    await b.page.evaluate(() => window.FigmaViewerComments.close());
    setNativeSafariExpectedNetworkDiagnostics(true);
    b.setExpectedOffline(true);
    await b.setOffline(true);
    await waitFor(
      () => b.page.evaluate(() => (
        window.FigmaViewerRealtime?.connectionState !== "connected"
      )),
      "B did not enter a disconnected/reconnecting state",
    );
    await addPage(b.page, "Offline page");
    await waitFor(
      () => b.page.evaluate(() => (
        Number(window.FigmaViewerRealtime?.offlineChanges?.pendingCount) > 0
      )),
      "B did not persist the offline Yjs mutation",
    );
    await b.page.locator("#offline-sync-banner").waitFor({ state: "visible" });
    assert.match(
      await b.page.locator("[data-offline-sync-message]").textContent(),
      /haven't synced yet/i,
    );
    await b.page.locator("#offline-sync-banner").screenshot({
      path: path.join(ARTIFACT_DIR, "offline-pending.png"),
    });
    assert.equal(await pageCount(a.page), 2, "A received B's mutation while B was offline");
    await b.setOffline(false);
    b.setExpectedOffline(false);
    await waitFor(
      () => b.page.evaluate(() => (
        window.FigmaViewerRealtime?.connectionState === "connected"
        && Number(window.FigmaViewerRealtime?.offlineChanges?.pendingCount) === 0
      )),
      "B did not reconnect and drain its durable outbox",
      45_000,
    );
    await waitFor(
      async () => (await pageCount(a.page)) === 3,
      "A did not receive B's replayed offline page mutation",
      30_000,
    );
    setNativeSafariExpectedNetworkDiagnostics(false);
    evidence.checks.offlineReconnectReplay = true;

    if (!SKIP_OFFLINE_RELOAD) {
    await waitFor(
      () => b.page.evaluate(() => (
        window.FigmaViewerOffline?.cacheReady === true
        && window.FigmaViewerOffline?.shellReady === true
      )),
      "offline document or app-shell cache did not become ready",
      20_000,
    );
    // Install before the destructive reload so a cross-engine failure can
    // distinguish a missed browser lifecycle event from an application-level
    // reconnect bug. This init script runs before viewer-loader on the restored
    // page and intentionally survives only for this disposable E2E context.
    await contextB.addInitScript(() => {
      window.__collaborationE2ENetworkLifecycle = [{
        type: "init",
        at: Date.now(),
        online: navigator.onLine,
        visibilityState: document.visibilityState,
      }];
      const record = (event) => {
        window.__collaborationE2ENetworkLifecycle.push({
          type: event.type,
          at: Date.now(),
          online: navigator.onLine,
          visibilityState: document.visibilityState,
          persisted: event.type === "pageshow" ? event.persisted === true : undefined,
        });
      };
      window.addEventListener("online", record);
      window.addEventListener("offline", record);
      window.addEventListener("pageshow", record);
      document.addEventListener("visibilitychange", record);
    });
    if (IS_NATIVE_SAFARI) {
      setNativeSafariExpectedNetworkDiagnostics(true);
      await setNativeSafariApiBlackout(b.page, true);
    } else if (IS_WEBKIT_FAMILY) {
      await contextB.addInitScript(({ apiBase, storageKey }) => {
        const nativeFetch = window.fetch.bind(window);
        window.fetch = (input, init) => {
          const rawUrl = typeof input === "string" || input instanceof URL
            ? String(input)
            : input?.url;
          const url = new URL(rawUrl || "", window.location.href).href;
          if (
            window.localStorage.getItem(storageKey) === "1"
            && url.startsWith(`${apiBase}/`)
          ) {
            return Promise.reject(new TypeError("Failed to fetch"));
          }
          return nativeFetch(input, init);
        };
      }, {
        apiBase: API_BASE,
        storageKey: API_BLACKOUT_STORAGE_KEY,
      });
      await b.page.evaluate((storageKey) => {
        window.localStorage.setItem(storageKey, "1");
      }, API_BLACKOUT_STORAGE_KEY);
    }
    b.setExpectedOffline(true);
    if (IS_WEBKIT_FAMILY) {
      await b.page.reload({ waitUntil: "domcontentloaded", timeout: NAVIGATION_TIMEOUT_MS });
    } else {
      await b.setOffline(true);
      await b.page.reload({ waitUntil: "domcontentloaded", timeout: NAVIGATION_TIMEOUT_MS });
    }
    try {
      await waitFor(
        () => b.page.evaluate(() => (
          !!window.__viewerDebug
          && window.FigmaViewerOffline?.restored === true
        )),
        "B did not reopen the cached document during the network blackout",
        20_000,
      );
    } catch (error) {
      const offlineReloadState = await b.page.evaluate(async () => ({
        href: window.location.href,
        readyState: document.readyState,
        bodyClass: document.body.className,
        online: navigator.onLine,
        hasController: !!navigator.serviceWorker?.controller,
        registrations: navigator.serviceWorker
          ? (await navigator.serviceWorker.getRegistrations()).map((registration) => ({
            scope: registration.scope,
            active: registration.active?.state || null,
          }))
          : [],
        cacheNames: typeof caches !== "undefined" ? await caches.keys() : [],
        offline: window.FigmaViewerOffline?.diagnostics?.()
          || window.FigmaViewerOffline
          || null,
        lifecycle: window.__collaborationE2ENetworkLifecycle || [],
        offlineDocumentRecord: await new Promise((resolve) => {
          if (!window.indexedDB) {
            resolve({ available: false });
            return;
          }
          const request = window.indexedDB.open('figma-viewer-offline-documents', 1);
          request.onerror = () => resolve({
            available: true,
            error: String(request.error?.message || request.error || 'open failed'),
          });
          request.onblocked = () => resolve({ available: true, blocked: true });
          request.onsuccess = () => {
            const database = request.result;
            try {
              const transaction = database.transaction('documents', 'readonly');
              const getRequest = transaction.objectStore('documents').get(
                new URL(window.location.href).searchParams.get('doc'),
              );
              getRequest.onerror = () => resolve({
                available: true,
                error: String(getRequest.error?.message || getRequest.error || 'read failed'),
              });
              getRequest.onsuccess = () => resolve({
                available: true,
                found: !!getRequest.result,
                documentId: getRequest.result?.documentId || null,
                cachedAt: getRequest.result?.cachedAt || null,
                pageCount: getRequest.result?.payload?.pages?.length || 0,
              });
            } catch (indexedDbError) {
              resolve({
                available: true,
                error: String(indexedDbError?.message || indexedDbError),
              });
            }
          };
        }),
        hasDebug: !!window.__viewerDebug,
        navigation: performance.getEntriesByType("navigation").map((entry) => ({
          type: entry.type,
          startTime: entry.startTime,
          duration: entry.duration,
        })),
      })).catch((stateError) => ({
        evaluationError: String(stateError?.message || stateError),
      }));
      await b.page.screenshot({
        path: path.join(ARTIFACT_DIR, "offline-reload-failure.png"),
        fullPage: true,
      }).catch(() => {});
      throw new Error(
        `${error.message}\nofflineReloadState=${JSON.stringify(offlineReloadState)}`
        + `\nbrowserErrors=${JSON.stringify(b.browserErrors)}`,
      );
    }
    try {
      await waitFor(
        async () => (await pageCount(b.page)) === 3,
        "offline reload did not restore the local document state",
        12_000,
      );
    } catch (error) {
      const offlineDocumentState = await b.page.evaluate(async () => {
        const pages = window.FigmaViewerRealtime?.pages;
        const realtimePages = [];
        try {
          pages?.forEach?.((value, key) => realtimePages.push({ key, value }));
        } catch (_err) { /* diagnostics only */ }
        const cachedRecord = await new Promise((resolve) => {
          if (!window.indexedDB) return resolve(null);
          const request = window.indexedDB.open('figma-viewer-offline-documents', 1);
          request.onerror = () => resolve({ error: String(request.error || 'open failed') });
          request.onsuccess = () => {
            try {
              const documentId = new URL(window.location.href).searchParams.get('doc');
              const getRequest = request.result
                .transaction('documents', 'readonly')
                .objectStore('documents')
                .get(documentId);
              getRequest.onerror = () => resolve({ error: String(getRequest.error || 'read failed') });
              getRequest.onsuccess = () => resolve({
                found: !!getRequest.result,
                cachedAt: getRequest.result?.cachedAt || null,
                realtimeStateAt: getRequest.result?.realtimeStateAt || null,
                realtimeStateBytes: getRequest.result?.realtimeState?.byteLength || 0,
                realtimeDocumentRevision: getRequest.result?.realtimeDocumentRevision ?? null,
              });
            } catch (indexedDbError) {
              resolve({ error: String(indexedDbError?.message || indexedDbError) });
            }
          };
        });
        return {
          visiblePageCount: window.__viewerDebug?.getStateSnapshot?.().pageCount || null,
          offline: window.FigmaViewerOffline?.diagnostics?.() || null,
          realtime: window.FigmaViewerRealtime?._debug?.() || null,
          offlineStateRestored: window.FigmaViewerRealtime?.offlineStateRestored,
          offlineCheckpointRestored: window.FigmaViewerRealtime?.offlineCheckpointRestored,
          realtimePages,
          yjsReady: window.FigmaYjsLoader?.state?.(),
          cachedRecord,
        };
      }).catch((stateError) => ({ error: String(stateError?.message || stateError) }));
      throw new Error(`${error.message}\nofflineDocumentState=${JSON.stringify(offlineDocumentState)}`);
    }
    await waitFor(
      () => b.page.evaluate(() => document.body.classList.contains("viewer-ready")),
      "offline-restored viewer did not finish its visual reveal",
      20_000,
    );
    await b.page.locator("#viewer-loading-skeleton").waitFor({ state: "hidden" });
    await b.page.locator("#offline-sync-banner").waitFor({ state: "visible" });
    await b.page.screenshot({
      path: path.join(ARTIFACT_DIR, "offline-reload-restored.png"),
      fullPage: true,
    });
    if (IS_NATIVE_SAFARI) {
      await setNativeSafariApiBlackout(b.page, false);
      b.setExpectedOffline(false);
      await b.page.reload({ waitUntil: "domcontentloaded", timeout: NAVIGATION_TIMEOUT_MS });
    } else if (IS_WEBKIT_FAMILY) {
      await b.page.evaluate((storageKey) => {
        window.localStorage.removeItem(storageKey);
      }, API_BLACKOUT_STORAGE_KEY);
      b.setExpectedOffline(false);
      await b.page.reload({ waitUntil: "domcontentloaded", timeout: NAVIGATION_TIMEOUT_MS });
    } else {
      await b.setOffline(false);
      b.setExpectedOffline(false);
    }
    try {
      await waitFor(
        () => b.page.evaluate(() => (
          window.FigmaViewerRealtime?.connectionState === "connected"
        )),
        "B did not reconnect after the fully offline reload",
        45_000,
      );
    } catch (error) {
      const reconnectState = await b.page.evaluate(() => ({
        online: navigator.onLine,
        readyState: document.readyState,
        visibilityState: document.visibilityState,
        connectionState: window.FigmaViewerRealtime?.connectionState || null,
        realtime: window.FigmaViewerRealtime?._debug?.() || null,
        offline: window.FigmaViewerRealtime?.offlineChanges || null,
        bootstrap: window.__figmaRealtimeBootstrap || null,
        yjsReady: window.__yjsReady,
        hasYjs: !!window.Y,
        hasYDoc: !!window.__viewerYDoc,
        lifecycle: window.__collaborationE2ENetworkLifecycle || [],
      })).catch((stateError) => ({
        evaluationError: String(stateError?.message || stateError),
      }));
      throw new Error(
        `${error.message}\nreconnectState=${JSON.stringify(reconnectState)}`
        + `\nbrowserErrors=${JSON.stringify(b.browserErrors)}`,
      );
    }
    await waitFor(
      () => a.page.evaluate((userId) => (
        window.FigmaViewerRealtime?.viewers?.some((viewer) => viewer.user_id === userId)
      ), meB.id),
      "A did not recover B's presence after offline reload",
    );
    setNativeSafariExpectedNetworkDiagnostics(false);
    try {
      await waitFor(
        () => b.page.evaluate(() => (
          !!window.__viewerYDoc
          && !!window.FigmaViewerRealtime?.pages
          && typeof window.FigmaViewerRealtime?.transact === "function"
          && (
            window.__figmaRealtimeBootstrap?.hasYjs === true
            || window.FigmaYjsLoader?.isLoaded?.() === true
          )
        )),
        "B did not upgrade its offline-loaded presence session to a Yjs peer",
        30_000,
      );
    } catch (error) {
      const yjsUpgradeState = await b.page.evaluate(() => ({
        online: navigator.onLine,
        yjsReady: window.__yjsReady,
        loaderReady: window.FigmaYjsLoader?.isLoaded?.() || false,
        hasYDoc: !!window.__viewerYDoc,
        hasPages: !!window.FigmaViewerRealtime?.pages,
        hasTransact: typeof window.FigmaViewerRealtime?.transact === "function",
        bootstrap: window.__figmaRealtimeBootstrap || null,
        realtime: window.FigmaViewerRealtime?._debug?.() || null,
      })).catch((stateError) => ({
        evaluationError: String(stateError?.message || stateError),
      }));
      await b.page.screenshot({
        path: path.join(ARTIFACT_DIR, "offline-yjs-upgrade-failure.png"),
        fullPage: true,
      }).catch(() => {});
      throw new Error(`${error.message}\nyjsUpgradeState=${JSON.stringify(yjsUpgradeState)}`);
    }
    const offlineYjsProbeId = `offline-yjs-recovery-${Date.now()}`;
    const offlineYjsMutationAccepted = await b.page.evaluate((pageId) => (
      window.FigmaViewerRealtime.transact(() => {
        window.FigmaViewerRealtime.pages.set(pageId, {
          id: pageId,
          name: "Offline Yjs recovery probe",
          sort_index: 999,
        });
      }, "offline-yjs-recovery")
    ), offlineYjsProbeId);
    assert.equal(offlineYjsMutationAccepted, true);
    await waitFor(
      () => a.page.evaluate((pageId) => (
        window.FigmaViewerRealtime?.pages?.has?.(pageId) === true
      ), offlineYjsProbeId),
      "A did not receive B's post-offline-reload Yjs mutation",
      30_000,
    );
    await b.page.evaluate((pageId) => {
      window.FigmaViewerRealtime.transact(() => {
        window.FigmaViewerRealtime.pages.delete(pageId);
      }, "offline-yjs-recovery-cleanup");
    }, offlineYjsProbeId);
    await waitFor(
      () => a.page.evaluate((pageId) => (
        window.FigmaViewerRealtime?.pages?.has?.(pageId) !== true
      ), offlineYjsProbeId),
      "offline Yjs recovery probe cleanup did not converge",
      30_000,
    );
    evidence.offlineYjsRuntimeRecovery = await b.page.evaluate(() => ({
      bootstrap: window.__figmaRealtimeBootstrap,
      debug: window.FigmaViewerRealtime?._debug?.(),
      hasDoc: !!window.__viewerYDoc,
      hasTransact: typeof window.FigmaViewerRealtime?.transact === "function",
    }));
    evidence.checks.offlineYjsRuntimeRecovery = true;
    evidence.checks.offlineReloadRecovery = true;
    } else {
      evidence.skippedChecks = [
        ...(evidence.skippedChecks || []),
        "offlineYjsRuntimeRecovery",
        "offlineReloadRecovery",
      ];
    }

    // Direct document ACL changes have a different precedence path from
    // workspace membership. Prove both access_changed and access_removed are
    // delivered to the already-open tab, that a viewer downgrade fail-closes
    // without reloading, and that deleting the explicit ACL re-resolves the
    // workspace editor fallback through a fresh session mint.
    const staleDocumentAclSession = (await api(`/v1/documents/${documentId}/session`, {
      method: "POST",
      token: tokensB.access_token,
    })).body;
    assert.equal(staleDocumentAclSession.role, "editor");
    const docAccessNoReloadSentinel = await b.page.evaluate(() => {
      const value = `doc-access-${Date.now()}-${Math.random()}`;
      window.__docAccessNoReloadSentinel = value;
      window.__docAccessEvents = [];
      window.__memberPermissionEvents = [];
      window.addEventListener("figma:doc-event", (event) => {
        if (event.detail?.kind === "access_changed"
          || event.detail?.kind === "access_removed") {
          window.__docAccessEvents.push(event.detail);
        }
      });
      window.addEventListener("figma:member-event", (event) => {
        if (event.detail?.kind === "authorization_changed") {
          window.__memberPermissionEvents.push(event.detail);
        }
      });
      return value;
    });

    await api(`/v1/documents/${documentId}/share`, {
      method: "POST",
      token: tokensA.access_token,
      body: {
        principal_type: "user",
        principal_id: meB.id,
        role: "viewer",
      },
    });
    const directViewerSession = (await api(`/v1/documents/${documentId}/session`, {
      method: "POST",
      token: tokensB.access_token,
    })).body;
    assert.equal(directViewerSession.role, "viewer");
    await waitForPreciseDocumentAccessEvent(
      b.page,
      meB.id,
      "access_changed",
      "viewer",
      "B did not receive the live direct document ACL event",
    );
    assert.equal(
      await b.page.evaluate(() => window.__docAccessNoReloadSentinel),
      docAccessNoReloadSentinel,
      "direct ACL transition unexpectedly reloaded the page",
    );
    await waitFor(
      () => b.page.evaluate(() => (
        window.FigmaViewerRealtime?.isReady?.() === true
        && window.FigmaViewerSessionAccess?.mode === "view"
        && window.FigmaViewerSessionAccess?.role === "viewer"
        && document.body.classList.contains("viewer-mode-readonly")
      )),
      "B did not enter direct-ACL view-only realtime mode",
      30_000,
    );
    await b.page.screenshot({
      path: path.join(ARTIFACT_DIR, "live-document-acl-readonly.png"),
      fullPage: true,
    });

    const staleDocumentAclTokenProbe = await probeStaleRealtimeToken(
      a.page,
      staleDocumentAclSession,
      documentId,
    );
    assert.equal(
      staleDocumentAclTokenProbe.accepted,
      false,
      "pre-ACL-change editor token reached SESSION_STATUS",
    );
    assert.equal(
      staleDocumentAclTokenProbe.closed,
      true,
      "pre-ACL-change editor token was not rejected at AUTH",
    );
    evidence.staleDocumentAclTokenProbe = staleDocumentAclTokenProbe;
    evidence.checks.staleDocumentAclTokenRejected = true;

    await api(`/v1/documents/${documentId}/share/${meB.id}`, {
      method: "DELETE",
      token: tokensA.access_token,
    });
    await waitForPreciseDocumentAccessEvent(
      b.page,
      meB.id,
      "access_removed",
      null,
      "B did not receive the direct ACL removal event",
    );
    await waitFor(
      () => b.page.evaluate(() => (
        window.FigmaViewerRealtime?.isReady?.() === true
        && window.FigmaViewerSessionAccess?.mode === "edit"
        && window.FigmaViewerSessionAccess?.role === "editor"
      )),
      "B did not recover workspace-editor access after direct ACL removal",
      30_000,
    );
    assert.equal(
      await b.page.evaluate(() => window.__docAccessNoReloadSentinel),
      docAccessNoReloadSentinel,
      "direct ACL removal unexpectedly reloaded the page",
    );
    evidence.documentAccessEvent = await b.page.evaluate(() => ({
      events: window.__docAccessEvents,
      debug: window.FigmaViewerRealtime?._debug?.(),
      noReloadSentinel: window.__docAccessNoReloadSentinel,
    }));
    evidence.checks.liveDocumentAclRefresh = true;

    // Downgrade B after exercising the editor paths. This is deliberately a
    // live workspace-membership transition: the already-open tab must receive
    // MemberEvent, fail closed, and re-mint without a page reload. A token
    // minted before the transition must also fail AUTH after the authz epoch
    // advances, closing the event-before-OPEN_DOC replay race.
    const staleEditorSession = (await api(`/v1/documents/${documentId}/session`, {
      method: "POST",
      token: tokensB.access_token,
    })).body;
    assert.equal(staleEditorSession.role, "editor");
    const noReloadSentinel = await b.page.evaluate(() => {
      const value = `membership-${Date.now()}-${Math.random()}`;
      window.__membershipNoReloadSentinel = value;
      window.__membershipEvents = [];
      window.addEventListener("figma:member-event", (event) => {
        window.__membershipEvents.push(event.detail);
      });
      return value;
    });

    await api(`/v1/workspaces/${workspaceId}/members/${meB.id}`, {
      method: "PATCH",
      token: tokensA.access_token,
      body: { role: "viewer" },
    });
    const viewerSession = (await api(`/v1/documents/${documentId}/session`, {
      method: "POST",
      token: tokensB.access_token,
    })).body;
    assert.equal(viewerSession.role, "viewer");
    assert.equal(viewerSession.protocol_version, 3);

    await waitFor(
      () => b.page.evaluate(() => (
        window.__membershipEvents?.some((event) => (
          event?.kind === "role_changed" && event?.role === "viewer"
        ))
      )),
      "B did not receive the live workspace membership event",
      30_000,
    );
    assert.equal(
      await b.page.evaluate(() => window.__membershipNoReloadSentinel),
      noReloadSentinel,
      "membership transition unexpectedly reloaded the page",
    );
    await waitFor(
      () => b.page.evaluate(() => (
        window.FigmaViewerRealtime?.isReady?.() === true
        && window.FigmaViewerSessionAccess?.mode === "view"
        && window.FigmaViewerSessionAccess?.role === "viewer"
        && document.body.classList.contains("viewer-mode-readonly")
      )),
      "B did not enter role-bound view-only realtime mode",
      30_000,
    );
    evidence.memberEvent = await b.page.evaluate(() => ({
      events: window.__membershipEvents,
      debug: window.FigmaViewerRealtime?._debug?.(),
      noReloadSentinel: window.__membershipNoReloadSentinel,
    }));
    evidence.checks.liveMembershipRevocation = true;

    const staleTokenProbe = await probeStaleRealtimeToken(
      a.page,
      staleEditorSession,
      documentId,
    );
    assert.equal(staleTokenProbe.accepted, false, "stale editor token reached SESSION_STATUS");
    assert.equal(staleTokenProbe.closed, true, "stale editor token was not rejected at AUTH");
    evidence.staleRealtimeTokenProbe = staleTokenProbe;
    evidence.checks.staleRealtimeTokenRejected = true;

    // Opening Share as a view-only collaborator must not impersonate the
    // current user as the owner or expose any access-management controls.
    await b.page.locator('#inspector-share-trigger').click();
    await b.page.locator('[data-share-modal-shell]').waitFor({ state: 'visible' });
    await waitFor(
      async () => !/Loading shared access/i.test(
        (await b.page.locator('[data-share-modal-shell]').textContent()) || '',
      ),
      'view-only Share surface did not settle after the forbidden ACL-list request',
    );
    const viewerSharePermissionState = await b.page.evaluate(() => ({
      selfName: document.querySelector('.share-modal-user-row .share-modal-user-name')
        ?.textContent?.replace(/\s+/g, ' ').trim() || '',
      selfRole: document.querySelector('.share-modal-user-row .share-modal-user-role')
        ?.textContent?.trim() || '',
      audienceControls: document.querySelectorAll('[data-share-modal-action="audience-settings"]').length,
      inviteForms: document.querySelectorAll('[data-share-invite-form]').length,
      draftBanners: document.querySelectorAll('.share-modal-banner').length,
      publishActions: document.querySelectorAll('[data-share-modal-action="publish-community"]').length,
      prototypeSettings: document.querySelectorAll('[data-share-modal-action="prototype-settings"]').length,
      copyLinkActions: document.querySelectorAll('[data-share-modal-action="copy-link"]').length,
      actionLabels: Array.from(document.querySelectorAll('.share-modal-row-label'))
        .map((element) => element.textContent?.trim() || ''),
    }));
    assert.match(viewerSharePermissionState.selfName, /\(you\)/i);
    assert.equal(viewerSharePermissionState.selfRole, 'viewer');
    assert.equal(viewerSharePermissionState.audienceControls, 0);
    assert.equal(viewerSharePermissionState.inviteForms, 0);
    assert.equal(viewerSharePermissionState.draftBanners, 0);
    assert.equal(viewerSharePermissionState.publishActions, 0);
    assert.equal(viewerSharePermissionState.prototypeSettings, 0);
    assert.equal(viewerSharePermissionState.copyLinkActions, 1);
    assert.deepEqual(viewerSharePermissionState.actionLabels, [
      'Copy Dev Mode link',
      'Copy prototype link',
      'Get embed code',
    ]);
    await b.page.locator('[data-share-modal-action="close"]').click();
    evidence.viewerSharePermissionState = viewerSharePermissionState;
    evidence.checks.viewerSharePermissionGating = true;

    // Figma-style document edit requests are separate from workspace seat
    // requests. A role-bound viewer asks from the canvas toolbar; any editor
    // sees the Share badge and can Deny or Approve. Approval must upgrade the
    // already-open viewer tab through the existing ACL remint path.
    const editRequestNoReloadSentinel = await b.page.evaluate(() => {
      const value = `edit-request-${Date.now()}-${Math.random()}`;
      window.__editRequestNoReloadSentinel = value;
      window.__editRequestEvents = [];
      window.addEventListener('figma:doc-event', (event) => {
        if (event.detail?.kind === 'edit_request_created'
          || event.detail?.kind === 'edit_request_resolved') {
          window.__editRequestEvents.push(event.detail);
        }
      });
      return value;
    });
    await a.page.evaluate(() => {
      window.__editRequestEvents = [];
      window.addEventListener('figma:doc-event', (event) => {
        if (event.detail?.kind === 'edit_request_created'
          || event.detail?.kind === 'edit_request_resolved') {
          window.__editRequestEvents.push(event.detail);
        }
      });
    });

    const askToEditButton = b.page.locator('[data-edit-access-request]');
    await askToEditButton.waitFor({ state: 'visible', timeout: 30_000 });
    const readonlyNavigation = b.page.locator('[data-readonly-navigation]');
    await readonlyNavigation.waitFor({ state: 'visible' });
    await b.page.locator('[data-toolbar-group="move"]').waitFor({ state: 'hidden' });
    const readonlyMoveButton = readonlyNavigation.locator('[data-readonly-navigation-tool="move"]');
    const readonlyHandButton = readonlyNavigation.locator('[data-readonly-navigation-tool="hand"]');
    const readonlyToolbarState = await b.page.evaluate(() => {
      const rect = (element) => {
        const box = element?.getBoundingClientRect?.();
        return box ? {
          x: box.x,
          y: box.y,
          width: box.width,
          height: box.height,
          right: box.right,
          bottom: box.bottom,
        } : null;
      };
      const move = document.querySelector('[data-readonly-navigation-tool="move"]');
      const hand = document.querySelector('[data-readonly-navigation-tool="hand"]');
      const comment = document.querySelector('[data-quick-tool="comment"]');
      const ask = document.querySelector('[data-edit-access-request]');
      const divider = document.querySelector('.quick-toolbar-mode-divider');
      const switcher = document.querySelector('.quick-toolbar-mode-switcher');
      return {
        toolbar: rect(document.querySelector('.quick-toolbar-bar')),
        move: rect(move),
        hand: rect(hand),
        comment: rect(comment),
        ask: rect(ask),
        divider: rect(divider),
        navigationDisplay: getComputedStyle(document.querySelector('[data-readonly-navigation]')).display,
        editorMoveDisplay: getComputedStyle(document.querySelector('[data-toolbar-group="move"]')).display,
        dividerDisplay: getComputedStyle(divider).display,
        switcherDisplay: getComputedStyle(switcher).display,
        movePressed: move?.getAttribute('aria-pressed'),
        handPressed: hand?.getAttribute('aria-pressed'),
        modes: Array.from(document.querySelectorAll('[data-toolbar-mode-option]')).map((input) => ({
          value: input.value,
          checked: input.checked,
          disabled: input.disabled,
          ariaDisabled: input.getAttribute('aria-disabled'),
        })),
      };
    });
    assert.equal(readonlyToolbarState.navigationDisplay, 'flex');
    assert.equal(readonlyToolbarState.editorMoveDisplay, 'none');
    assert.equal(readonlyToolbarState.dividerDisplay, 'block');
    assert.equal(readonlyToolbarState.switcherDisplay, 'flex');
    assert.ok(
      readonlyToolbarState.toolbar.width >= 367.5 && readonlyToolbarState.toolbar.width <= 369,
      `unexpected view-only toolbar geometry: ${JSON.stringify(readonlyToolbarState)}`,
    );
    assert.equal(readonlyToolbarState.toolbar.height, 48);
    for (const tool of ['move', 'hand', 'comment']) {
      assert.equal(readonlyToolbarState[tool].width, 32);
      assert.equal(readonlyToolbarState[tool].height, 32);
    }
    assert.equal(readonlyToolbarState.hand.x - readonlyToolbarState.move.right, 8);
    assert.equal(readonlyToolbarState.comment.x - readonlyToolbarState.hand.right, 8);
    assert.equal(readonlyToolbarState.ask.x - readonlyToolbarState.comment.right, 12);
    assert.equal(readonlyToolbarState.divider.x - readonlyToolbarState.ask.right, 12);
    assert.equal(readonlyToolbarState.movePressed, 'true');
    assert.equal(readonlyToolbarState.handPressed, 'false');
    assert.deepEqual(
      readonlyToolbarState.modes,
      [
        { value: 'illustration', checked: false, disabled: true, ariaDisabled: 'true' },
        { value: 'design', checked: true, disabled: false, ariaDisabled: 'false' },
        { value: 'motion', checked: false, disabled: true, ariaDisabled: 'true' },
        { value: 'handoff', checked: false, disabled: false, ariaDisabled: 'false' },
      ],
    );
    await readonlyHandButton.click();
    assert.equal(await readonlyHandButton.getAttribute('aria-pressed'), 'true');
    assert.equal(await readonlyMoveButton.getAttribute('aria-pressed'), 'false');
    await readonlyMoveButton.click();
    assert.equal(await readonlyMoveButton.getAttribute('aria-pressed'), 'true');
    assert.equal(await readonlyHandButton.getAttribute('aria-pressed'), 'false');
    const readonlyDevModeInput = b.page.locator('[data-toolbar-mode-option="handoff"]');
    const readonlyDesignModeInput = b.page.locator('[data-toolbar-mode-option="design"]');
    await readonlyDevModeInput.click();
    await waitFor(() => b.page.evaluate(() => (
      document.querySelector('[data-toolbar-mode-fieldset]')?.dataset.activeMode === 'handoff'
      && document.querySelector('.app')?.classList.contains('dev-mode') === true
      && document.body.classList.contains('viewer-mode-readonly')
    )), 'view-only collaborator could not enter the implemented Dev Mode inspection surface');
    const readonlyDevModeLifecycle = await b.page.evaluate(() => ({
      activeMode: document.querySelector('[data-toolbar-mode-fieldset]')?.dataset.activeMode || '',
      appDevMode: document.querySelector('.app')?.classList.contains('dev-mode') === true,
      stillReadonly: document.body.classList.contains('viewer-mode-readonly'),
      drawDisabled: document.querySelector('[data-toolbar-mode-option="illustration"]')?.disabled === true,
      motionDisabled: document.querySelector('[data-toolbar-mode-option="motion"]')?.disabled === true,
      devModeDisabled: document.querySelector('[data-toolbar-mode-option="handoff"]')?.disabled === true,
    }));
    assert.deepEqual(readonlyDevModeLifecycle, {
      activeMode: 'handoff',
      appDevMode: true,
      stillReadonly: true,
      drawDisabled: true,
      motionDisabled: true,
      devModeDisabled: false,
    });
    await readonlyDesignModeInput.click();
    await waitFor(() => b.page.evaluate(() => (
      document.querySelector('[data-toolbar-mode-fieldset]')?.dataset.activeMode === 'design'
      && document.querySelector('.app')?.classList.contains('dev-mode') === false
      && document.body.classList.contains('viewer-mode-readonly')
    )), 'view-only collaborator did not return from Dev Mode to Design');
    const askToEditStyle = await askToEditButton.evaluate((button) => {
      const style = getComputedStyle(button);
      const rect = button.getBoundingClientRect();
      return {
        width: rect.width,
        height: rect.height,
        background: style.backgroundColor,
        color: style.color,
        borderRadius: style.borderRadius,
        padding: style.padding,
        fontFamily: style.fontFamily,
        fontSize: style.fontSize,
        fontWeight: style.fontWeight,
        lineHeight: style.lineHeight,
        letterSpacing: style.letterSpacing,
        title: button.getAttribute('title'),
      };
    });
    assert.ok(askToEditStyle.width >= 85 && askToEditStyle.width <= 87);
    assert.equal(askToEditStyle.height, 24);
    assert.equal(askToEditStyle.background, 'rgb(12, 140, 233)');
    assert.equal(askToEditStyle.color, 'rgb(255, 255, 255)');
    assert.equal(askToEditStyle.borderRadius, '5px');
    assert.equal(askToEditStyle.padding, '4px 8px');
    assert.equal(askToEditStyle.fontSize, '11px');
    assert.equal(askToEditStyle.lineHeight, '16px');
    assert.equal(
      askToEditStyle.title,
      "Any of this file's editors can give you access",
    );
    await b.page.screenshot({
      path: path.join(ARTIFACT_DIR, 'ask-to-edit-toolbar-rest.png'),
      fullPage: true,
    });
    if (IS_WEBKIT_FAMILY) {
      // macOS WebKit follows the system's Full Keyboard Access preference and
      // can skip buttons during synthetic Tab traversal. Establish keyboard
      // modality, then focus the same control directly so :focus-visible is
      // tested without depending on that host preference.
      await b.page.keyboard.press('Tab');
      await askToEditButton.focus();
    } else {
      const commentToolBeforeAskToEdit = b.page.locator('[data-quick-tool="comment"]');
      await commentToolBeforeAskToEdit.focus();
      await b.page.keyboard.press('Tab');
    }
    const askToEditFocusStyle = await askToEditButton.evaluate((button) => {
      const style = getComputedStyle(button);
      let authoredBoxShadow = '';
      for (const sheet of document.styleSheets) {
        let rules = [];
        try {
          rules = Array.from(sheet.cssRules || []);
        } catch (_error) {
          continue;
        }
        const rule = rules.find((entry) => (
          entry.selectorText === '.quick-toolbar-edit-request-button:focus-visible'
        ));
        if (rule?.style?.boxShadow) {
          authoredBoxShadow = rule.style.boxShadow;
          break;
        }
      }
      return {
        focused: document.activeElement === button,
        outlineColor: style.outlineColor,
        outlineStyle: style.outlineStyle,
        outlineWidth: style.outlineWidth,
        outlineOffset: style.outlineOffset,
        boxShadow: style.boxShadow,
        authoredBoxShadow,
      };
    });
    assert.equal(askToEditFocusStyle.focused, true);
    assert.equal(askToEditFocusStyle.outlineColor, 'rgb(124, 196, 248)');
    assert.equal(askToEditFocusStyle.outlineStyle, 'solid');
    assert.equal(askToEditFocusStyle.outlineWidth, '1px');
    assert.equal(askToEditFocusStyle.outlineOffset, '-1px');
    const expectedAskToEditFocusShadow = 'rgb(255, 255, 255) 0px 0px 0px 2px inset';
    assert.equal(askToEditFocusStyle.authoredBoxShadow, expectedAskToEditFocusShadow);
    // Playwright WebKit paints this inset shadow but currently serializes its
    // computed value as `none`; the authored-rule assertion plus screenshot
    // keeps that engine covered without treating the serialization quirk as
    // missing paint.
    assert.ok(
      askToEditFocusStyle.boxShadow === expectedAskToEditFocusShadow
        || (IS_WEBKIT_FAMILY && askToEditFocusStyle.boxShadow === 'none'),
      `unexpected computed Ask-to-edit focus shadow: ${askToEditFocusStyle.boxShadow}`,
    );
    await b.page.screenshot({
      path: path.join(ARTIFACT_DIR, 'ask-to-edit-toolbar-keyboard-focus.png'),
      fullPage: true,
    });
    await askToEditButton.evaluate((button) => button.blur());

    // A view-only collaborator keeps cursor-chat access beside Ask to edit.
    // This is the permission combination shown by the live Figma toolbar and
    // must remain awareness-only: no edit grant is required for peer typing.
    const viewerCursorEditorPageId = await activePageId(a.page);
    const viewerCursorViewerPageId = await activePageId(b.page);
    if (viewerCursorEditorPageId && viewerCursorViewerPageId !== viewerCursorEditorPageId) {
      await b.page.locator(`[data-page-id="${viewerCursorEditorPageId}"]`).first().click();
      await waitFor(
        () => activePageId(b.page).then((pageId) => pageId === viewerCursorEditorPageId),
        'view-only collaborator did not switch to the editor peer page for cursor chat',
      );
    }
    const inspectEditorView = IS_NATIVE_SAFARI
      ? a.page.evaluateBackground.bind(a.page)
      : a.page.evaluate.bind(a.page);
    const editorSharedView = await inspectEditorView(() => {
      const debug = window.__viewerDebug;
      const snapshot = debug?.getStateSnapshot?.();
      const rect = debug?.getCanvasClientRect?.();
      const center = rect
        ? debug?.scenePointFromClient?.(
          rect.left + (rect.width * 0.5),
          rect.top + (rect.height * 0.5),
        )
        : null;
      return {
        pageId: snapshot?.pageId || null,
        scale: Number(snapshot?.viewport?.scale),
        centerWorldX: Number(center?.worldX),
        centerWorldY: Number(center?.worldY),
      };
    });
    assert.ok(Number.isFinite(editorSharedView.scale) && editorSharedView.scale > 0);
    assert.ok(Number.isFinite(editorSharedView.centerWorldX));
    assert.ok(Number.isFinite(editorSharedView.centerWorldY));
    await b.page.evaluate((view) => (
      window.__viewerDebug?.followViewportState?.(view, {
        source: 'collaboration-e2e-viewer-cursor-chat',
      }) || null
    ), editorSharedView);
    const viewerCanvasCenter = await b.page.evaluate(() => {
      const rect = window.__viewerDebug?.getCanvasClientRect?.();
      return rect
        ? {
            x: rect.left + (rect.width * 0.5),
            y: rect.top + (rect.height * 0.5),
          }
        : null;
    });
    assert.ok(viewerCanvasCenter);
    await b.page.mouse.move(viewerCanvasCenter.x - 12, viewerCanvasCenter.y - 12);
    await b.page.mouse.move(viewerCanvasCenter.x, viewerCanvasCenter.y);
    try {
      await waitFor(
        async () => (await peerCursorPresenceCount()) > 0,
        'editor peer did not repaint the view-only collaborator after the ACL remint',
      );
    } catch (error) {
      const inspectPeer = IS_NATIVE_SAFARI
        ? a.page.evaluateBackground.bind(a.page)
        : a.page.evaluate.bind(a.page);
      const viewerCursorFailureState = await Promise.all([
        inspectPeer((peerUserId) => ({
          side: 'editor',
          pageId: window.__viewerDebug?.getStateSnapshot?.().pageId || null,
          showMultiplayerCursors: window.__viewerDebug?.getStateSnapshot?.().showMultiplayerCursors,
          peerCursor: document.querySelector(`[data-peer-cursor-user-id="${peerUserId}"]`)?.outerHTML || null,
          cursorVisibility: Array.from(window.FigmaViewerRealtime?.cursorVisibilityByUser?.entries?.() || []),
          realtime: window.FigmaViewerRealtime?._debug?.() || null,
        }), meB.id),
        b.page.evaluate(() => ({
          side: 'viewer',
          pageId: window.__viewerDebug?.getStateSnapshot?.().pageId || null,
          access: window.FigmaViewerSessionAccess || null,
          cursorVisibility: window.FigmaViewerRealtime?.cursorVisibility || null,
          realtime: window.FigmaViewerRealtime?._debug?.() || null,
        })),
      ]).catch((stateError) => [{ stateError: String(stateError?.message || stateError) }]);
      throw new Error(`${error.message}; state=${JSON.stringify(viewerCursorFailureState)}`);
    }
    await cursorChatCanvas.click({
      button: 'right',
      position: { x: 640, y: 360 },
    });
    await cursorChatCanvasMenu.waitFor({ state: 'visible' });
    const viewerCursorChatMenuItem = cursorChatCanvasMenu.locator(
      '[data-context-action="collaboration.cursor-chat"]',
    );
    assert.equal(await viewerCursorChatMenuItem.getAttribute('role'), 'menuitemcheckbox');
    await viewerCursorChatMenuItem.click();
    await localCursorChatInput.waitFor({ state: 'visible' });
    const viewerCursorChatMessage = `Viewer cursor chat ${Date.now()}`;
    await localCursorChatInput.fill(viewerCursorChatMessage);
    const viewerCursorLocalState = await b.page.evaluate(() => ({
      inputValue: document.querySelector('[data-local-cursor-chat-input]')?.value || '',
      cursorChat: window.FigmaViewerRealtime?.cursorChat || null,
      realtime: window.FigmaViewerRealtime?._debug?.() || null,
    }));
    assert.equal(viewerCursorLocalState.inputValue, viewerCursorChatMessage);
    assert.equal(viewerCursorLocalState.cursorChat?.text, viewerCursorChatMessage);
    try {
      await waitFor(
        async () => (await peerCursorChatText()) === viewerCursorChatMessage,
        'view-only cursor-chat message did not reach the editor peer',
        8_000,
      );
    } catch (error) {
      const inspectPeer = IS_NATIVE_SAFARI
        ? a.page.evaluateBackground.bind(a.page)
        : a.page.evaluate.bind(a.page);
      const viewerCursorChatFailureState = await Promise.all([
        inspectPeer((peerUserId) => ({
          side: 'editor',
          pageId: window.__viewerDebug?.getStateSnapshot?.().pageId || null,
          showMultiplayerCursors: window.__viewerDebug?.getStateSnapshot?.().showMultiplayerCursors,
          peerCursor: document.querySelector(`[data-peer-cursor-user-id="${peerUserId}"]`)?.outerHTML || null,
          cursorVisibility: Array.from(window.FigmaViewerRealtime?.cursorVisibilityByUser?.entries?.() || []),
          realtime: window.FigmaViewerRealtime?._debug?.() || null,
        }), meB.id),
        b.page.evaluate(() => ({
          side: 'viewer',
          inputValue: document.querySelector('[data-local-cursor-chat-input]')?.value || '',
          cursorChat: window.FigmaViewerRealtime?.cursorChat || null,
          cursorVisibility: window.FigmaViewerRealtime?.cursorVisibility || null,
          realtime: window.FigmaViewerRealtime?._debug?.() || null,
        })),
      ]).catch((stateError) => [{ stateError: String(stateError?.message || stateError) }]);
      throw new Error(`${error.message}; state=${JSON.stringify(viewerCursorChatFailureState)}`);
    }
    await b.page.screenshot({
      path: path.join(ARTIFACT_DIR, 'ask-to-edit-viewer-cursor-chat.png'),
      fullPage: true,
    });
    await b.page.mouse.click(720, 460);
    await waitFor(
      async () => await localCursorChatInput.isHidden() && (await peerCursorChatCount()) === 0,
      'view-only canvas click did not clear cursor chat for both participants',
    );
    evidence.checks.viewerCursorChatPeerTyping = true;

    await askToEditButton.click();
    await waitFor(
      () => askToEditButton.textContent().then((text) => /View only/.test(text || '')),
      'viewer toolbar did not enter the pending View only state',
    );
    const askToEditPendingStyle = await askToEditButton.evaluate((button) => {
      const style = getComputedStyle(button);
      const rect = button.getBoundingClientRect();
      return {
        text: button.textContent?.trim() || '',
        disabled: button.disabled,
        width: rect.width,
        height: rect.height,
        background: style.backgroundColor,
        color: style.color,
        borderRadius: style.borderRadius,
        fontSize: style.fontSize,
        fontWeight: style.fontWeight,
        lineHeight: style.lineHeight,
        letterSpacing: style.letterSpacing,
      };
    });
    assert.deepEqual(askToEditPendingStyle, {
      text: 'View only',
      disabled: true,
      width: 85,
      height: 24,
      background: 'rgb(117, 117, 117)',
      color: 'rgb(44, 44, 44)',
      borderRadius: '5px',
      fontSize: '11px',
      fontWeight: '450',
      lineHeight: '16px',
      letterSpacing: '0.055px',
    });
    await b.page.screenshot({
      path: path.join(ARTIFACT_DIR, 'ask-to-edit-view-only-pending.png'),
      fullPage: true,
    });
    await waitFor(
      () => a.page.locator('#inspector-share-trigger.has-edit-requests').count(),
      'owner Share button did not receive the pending edit-request badge',
    );
    const ownerSharePendingStyle = await a.page
      .locator('#inspector-share-trigger.has-edit-requests')
      .evaluate((button) => {
        const style = getComputedStyle(button);
        const badge = getComputedStyle(button, '::after');
        const rect = button.getBoundingClientRect();
        return {
          height: rect.height,
          minWidth: style.minWidth,
          padding: style.padding,
          background: style.backgroundColor,
          color: style.color,
          borderRadius: style.borderRadius,
          fontSize: style.fontSize,
          fontWeight: style.fontWeight,
          lineHeight: style.lineHeight,
          letterSpacing: style.letterSpacing,
          badgeContent: badge.content,
          badgeTop: badge.top,
          badgeRight: badge.right,
          badgeWidth: badge.width,
          badgeHeight: badge.height,
          badgePadding: badge.padding,
          badgeBackground: badge.backgroundColor,
          badgeBorder: badge.border,
          badgeBorderRadius: badge.borderRadius,
        };
      });
    assert.deepEqual(ownerSharePendingStyle, {
      height: 32,
      minWidth: '54px',
      padding: '0px 12px',
      background: 'rgb(12, 140, 233)',
      color: 'rgb(255, 255, 255)',
      borderRadius: '5px',
      fontSize: '11px',
      fontWeight: '450',
      lineHeight: '16px',
      letterSpacing: '0.055px',
      badgeContent: '\"\"',
      badgeTop: '-4px',
      badgeRight: '-1px',
      badgeWidth: '12px',
      badgeHeight: '12px',
      badgePadding: '0px',
      badgeBackground: 'rgb(224, 62, 26)',
      badgeBorder: '2px solid rgb(44, 44, 44)',
      badgeBorderRadius: '100%',
    });
    await a.page.locator('#inspector-share-trigger').click();
    const firstRequestRow = a.page.locator('[data-edit-request-row]');
    await firstRequestRow.waitFor({ state: 'visible' });
    assert.match(await firstRequestRow.textContent(), /wants to edit/i);
    assert.equal(
      await a.page.locator('.share-modal-edit-requests .share-modal-section-title').count(),
      0,
      'Figma request rows do not include a visible section heading',
    );
    const ownerRequestRowStyle = await firstRequestRow.evaluate((row) => {
      const rectOf = (element) => {
        const rect = element.getBoundingClientRect();
        return { width: rect.width, height: rect.height };
      };
      const avatarWrap = row.querySelector('.share-modal-edit-request-avatar-wrap');
      const avatar = row.querySelector('.share-modal-edit-request-avatar');
      const badge = row.querySelector('.share-modal-edit-request-dot');
      const main = row.querySelector('.share-modal-edit-request-main');
      const title = row.querySelector('.share-modal-edit-request-title');
      const strong = title.querySelector('strong');
      const email = row.querySelector('.share-modal-edit-request-email');
      const actions = row.querySelector('.share-modal-edit-request-actions');
      const deny = row.querySelector('[data-edit-request-action="deny"]');
      const approve = row.querySelector('[data-edit-request-action="approve"]');
      const rowStyle = getComputedStyle(row);
      const wrapStyle = getComputedStyle(avatarWrap);
      const avatarStyle = getComputedStyle(avatar);
      const badgeStyle = getComputedStyle(badge);
      const mainStyle = getComputedStyle(main);
      const titleStyle = getComputedStyle(title);
      const strongStyle = getComputedStyle(strong);
      const emailStyle = getComputedStyle(email);
      const actionsStyle = getComputedStyle(actions);
      const denyStyle = getComputedStyle(deny);
      const approveStyle = getComputedStyle(approve);
      return {
        row: {
          ...rectOf(row),
          display: rowStyle.display,
          alignItems: rowStyle.alignItems,
          margin: rowStyle.margin,
          fontSize: rowStyle.fontSize,
          fontWeight: rowStyle.fontWeight,
          lineHeight: rowStyle.lineHeight,
          letterSpacing: rowStyle.letterSpacing,
        },
        avatarWrap: {
          ...rectOf(avatarWrap),
          marginRight: wrapStyle.marginRight,
          position: wrapStyle.position,
        },
        avatar: {
          ...rectOf(avatar),
          borderRadius: avatarStyle.borderRadius,
        },
        badge: {
          ...rectOf(badge),
          top: badgeStyle.top,
          right: badgeStyle.right,
          background: badgeStyle.backgroundColor,
          border: badgeStyle.border,
          borderRadius: badgeStyle.borderRadius,
        },
        main: {
          ...rectOf(main),
          display: mainStyle.display,
          alignItems: mainStyle.alignItems,
          justifyContent: mainStyle.justifyContent,
        },
        title: {
          fontSize: titleStyle.fontSize,
          fontWeight: titleStyle.fontWeight,
          lineHeight: titleStyle.lineHeight,
          letterSpacing: titleStyle.letterSpacing,
          color: titleStyle.color,
          strongWeight: strongStyle.fontWeight,
        },
        email: {
          fontSize: emailStyle.fontSize,
          fontWeight: emailStyle.fontWeight,
          lineHeight: emailStyle.lineHeight,
          letterSpacing: emailStyle.letterSpacing,
          color: emailStyle.color,
        },
        actions: {
          gap: actionsStyle.gap,
          role: actions.getAttribute('role'),
          ariaLabel: actions.getAttribute('aria-label'),
        },
        deny: {
          height: rectOf(deny).height,
          padding: denyStyle.padding,
          borderRadius: denyStyle.borderRadius,
          background: denyStyle.backgroundColor,
          color: denyStyle.color,
          fontSize: denyStyle.fontSize,
          fontWeight: denyStyle.fontWeight,
          lineHeight: denyStyle.lineHeight,
          letterSpacing: denyStyle.letterSpacing,
        },
        approve: {
          height: rectOf(approve).height,
          padding: approveStyle.padding,
          borderRadius: approveStyle.borderRadius,
          background: approveStyle.backgroundColor,
          color: approveStyle.color,
          fontSize: approveStyle.fontSize,
          fontWeight: approveStyle.fontWeight,
          lineHeight: approveStyle.lineHeight,
          letterSpacing: approveStyle.letterSpacing,
        },
      };
    });
    assert.deepEqual(ownerRequestRowStyle, {
      row: {
        width: ownerRequestRowStyle.row.width,
        height: 40,
        display: 'flex',
        alignItems: 'center',
        margin: '4px 0px',
        fontSize: '11px',
        fontWeight: '450',
        lineHeight: '16px',
        letterSpacing: '0.05504px',
      },
      avatarWrap: {
        width: 24,
        height: 28,
        marginRight: '8px',
        position: 'relative',
      },
      avatar: { width: 24, height: 24, borderRadius: '100%' },
      badge: {
        width: 8,
        height: 8,
        top: '-1px',
        right: '-2px',
        background: 'rgb(252, 163, 151)',
        border: '1px solid rgb(44, 44, 44)',
        borderRadius: '100%',
      },
      main: {
        width: ownerRequestRowStyle.main.width,
        height: 32,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
      },
      title: {
        fontSize: '11px',
        fontWeight: '450',
        lineHeight: '16px',
        letterSpacing: '0.05504px',
        color: 'rgb(255, 255, 255)',
        strongWeight: '600',
      },
      email: {
        fontSize: '11px',
        fontWeight: '450',
        lineHeight: '16px',
        letterSpacing: '0.05504px',
        color: 'rgba(255, 255, 255, 0.698)',
      },
      actions: {
        gap: '8px',
        role: 'group',
        ariaLabel: `${meB.display_name || meB.email} wants to edit`,
      },
      deny: {
        height: 24,
        padding: '0px 10px',
        borderRadius: '5px',
        background: 'rgba(0, 0, 0, 0)',
        color: 'rgb(255, 255, 255)',
        fontSize: '11px',
        fontWeight: '450',
        lineHeight: '16px',
        letterSpacing: '0.05504px',
      },
      approve: {
        height: 24,
        padding: '0px 10px',
        borderRadius: '5px',
        background: 'rgb(12, 140, 233)',
        color: 'rgb(255, 255, 255)',
        fontSize: '11px',
        fontWeight: '450',
        lineHeight: '16px',
        letterSpacing: '0.05504px',
      },
    });
    await a.page.screenshot({
      path: path.join(ARTIFACT_DIR, 'ask-to-edit-review-deny.png'),
      fullPage: true,
    });
    await firstRequestRow.locator('[data-edit-request-action="deny"]').click();
    await firstRequestRow.waitFor({ state: 'detached' });
    await waitFor(
      () => askToEditButton.textContent().then((text) => /Ask to edit/.test(text || '')),
      'viewer toolbar did not reset after denial',
    );
    await a.page.locator('[data-share-modal-action="close"]').click();

    await askToEditButton.click();
    await waitFor(
      () => askToEditButton.textContent().then((text) => /View only/.test(text || '')),
      'viewer toolbar did not enter the second pending View only state',
    );
    await waitFor(
      () => a.page.locator('#inspector-share-trigger.has-edit-requests').count(),
      'owner did not receive the second pending edit-request badge',
    );
    await a.page.locator('#inspector-share-trigger').click();
    const secondRequestRow = a.page.locator('[data-edit-request-row]');
    await secondRequestRow.waitFor({ state: 'visible' });
    await secondRequestRow.locator('[data-edit-request-action="approve"]').click();
    await waitFor(
      () => b.page.evaluate(() => (
        window.FigmaViewerRealtime?.isReady?.() === true
        && window.FigmaViewerSessionAccess?.mode === 'edit'
        && window.FigmaViewerSessionAccess?.role === 'editor'
        && document.querySelector('[data-edit-access-request-container]')?.hidden === true
      )),
      'approved viewer did not upgrade to editor without refresh',
      30_000,
    );
    assert.equal(
      await b.page.evaluate(() => window.__editRequestNoReloadSentinel),
      editRequestNoReloadSentinel,
      'edit-request approval unexpectedly reloaded the viewer tab',
    );
    await b.page.screenshot({
      path: path.join(ARTIFACT_DIR, 'ask-to-edit-approved-live.png'),
      fullPage: true,
    });
    await a.page.locator('[data-share-modal-action="close"]').click();

    const editRequestEvents = await Promise.all([
      a.page.evaluate(() => window.__editRequestEvents || []),
      b.page.evaluate(() => window.__editRequestEvents || []),
    ]);
    assert.ok(editRequestEvents[0].some((event) => event?.kind === 'edit_request_created'));
    assert.ok(editRequestEvents[1].some((event) => event?.kind === 'edit_request_resolved'));
    evidence.documentEditRequests = {
      liveReferenceStyle: askToEditStyle,
      readonlyToolbar: readonlyToolbarState,
      readonlyDevModeLifecycle,
      pendingStyle: askToEditPendingStyle,
      liveReferenceFocusStyle: {
        outlineColor: 'rgb(124, 196, 248)',
        outlineStyle: 'solid',
        outlineWidth: '1px',
        outlineOffset: '-1px',
        boxShadow: 'rgb(255, 255, 255) 0px 0px 0px 2px inset',
      },
      localFocusStyle: askToEditFocusStyle,
      ownerSharePendingStyle,
      ownerRequestRowStyle,
      ownerEvents: editRequestEvents[0],
      viewerEvents: editRequestEvents[1],
      noReloadSentinel: editRequestNoReloadSentinel,
    };
    evidence.checks.askToEditToolbarParity = true;
    evidence.checks.editRequestDenyRetry = true;
    evidence.checks.editRequestEditorReview = true;
    evidence.checks.editRequestLiveApproval = true;

    // Restore the pre-request workspace-viewer baseline for the independent
    // group-derived ACL checks that follow.
    await api(`/v1/documents/${documentId}/share/${meB.id}`, {
      method: 'DELETE',
      token: tokensA.access_token,
    });
    await waitFor(
      () => b.page.evaluate(() => (
        window.FigmaViewerRealtime?.isReady?.() === true
        && window.FigmaViewerSessionAccess?.mode === 'view'
        && window.FigmaViewerSessionAccess?.role === 'viewer'
      )),
      'viewer did not return to the workspace role after edit-request proof',
      30_000,
    );

    // Group-derived access is resolved additively and can upgrade a workspace
    // viewer. Exercise that separate source of authority: grant editor through
    // a group, prove the live tab re-mints into edit mode, revoke the grant,
    // then prove both the live downgrade and stale group-editor token fence.
    const group = (await api(`/v1/workspaces/${workspaceId}/groups`, {
      method: "POST",
      token: tokensA.access_token,
      body: {
        name: `Collaboration QA ${Date.now()}`,
        description: "Ephemeral two-account realtime ACL proof",
      },
    })).body;
    assert.equal(typeof group?.id, "string", "group creation did not return an id");
    await api(`/v1/workspaces/${workspaceId}/groups/${group.id}/members`, {
      method: "POST",
      token: tokensA.access_token,
      body: { user_ids: [meB.id] },
    });
    const groupEventStart = await permissionEventCursor(b.page);
    await api(`/v1/documents/${documentId}/share/groups`, {
      method: "POST",
      token: tokensA.access_token,
      body: { group_id: group.id, role: "editor" },
    });
    await waitForPermissionEvent(
      b.page,
      groupEventStart,
      meB.id,
      'access_changed',
      "B did not receive the group access grant event",
    );
    await waitFor(
      () => b.page.evaluate(() => (
        window.FigmaViewerRealtime?.isReady?.() === true
        && window.FigmaViewerSessionAccess?.mode === "edit"
        && window.FigmaViewerSessionAccess?.role === "editor"
      )),
      "B did not enter group-derived editor mode",
      30_000,
    );

    const staleGroupMemberSession = (await api(`/v1/documents/${documentId}/session`, {
      method: "POST",
      token: tokensB.access_token,
    })).body;
    assert.equal(staleGroupMemberSession.role, "editor");
    const groupMemberRemovalStart = await permissionEventCursor(b.page);
    await api(`/v1/workspaces/${workspaceId}/groups/${group.id}/members/${meB.id}`, {
      method: "DELETE",
      token: tokensA.access_token,
    });
    await waitForPermissionEvent(
      b.page,
      groupMemberRemovalStart,
      meB.id,
      'access_removed',
      "B did not receive the group membership removal event",
    );
    await waitFor(
      () => b.page.evaluate(() => (
        window.FigmaViewerRealtime?.isReady?.() === true
        && window.FigmaViewerSessionAccess?.mode === "view"
        && window.FigmaViewerSessionAccess?.role === "viewer"
      )),
      "B retained group-derived edit access after membership removal",
      30_000,
    );
    const staleGroupMemberTokenProbe = await probeStaleRealtimeToken(
      a.page,
      staleGroupMemberSession,
      documentId,
    );
    assert.equal(staleGroupMemberTokenProbe.accepted, false);
    assert.equal(staleGroupMemberTokenProbe.closed, true);
    evidence.staleGroupMemberTokenProbe = staleGroupMemberTokenProbe;

    const groupMemberAddStart = await permissionEventCursor(b.page);
    await api(`/v1/workspaces/${workspaceId}/groups/${group.id}/members`, {
      method: "POST",
      token: tokensA.access_token,
      body: { user_ids: [meB.id] },
    });
    await waitForPermissionEvent(
      b.page,
      groupMemberAddStart,
      meB.id,
      'access_changed',
      "B did not receive the group membership add event",
    );
    await waitFor(
      () => b.page.evaluate(() => (
        window.FigmaViewerRealtime?.isReady?.() === true
        && window.FigmaViewerSessionAccess?.mode === "edit"
        && window.FigmaViewerSessionAccess?.role === "editor"
      )),
      "B did not recover group-derived edit access after membership add",
      30_000,
    );
    evidence.checks.liveGroupMembershipRefresh = true;
    evidence.checks.staleGroupMemberTokenRejected = true;

    const staleGroupEditorSession = (await api(`/v1/documents/${documentId}/session`, {
      method: "POST",
      token: tokensB.access_token,
    })).body;
    assert.equal(staleGroupEditorSession.role, "editor");

    const groupRevokeEventStart = await permissionEventCursor(b.page);
    await api(`/v1/documents/${documentId}/share/groups/${group.id}`, {
      method: "DELETE",
      token: tokensA.access_token,
    });
    await waitForPermissionEvent(
      b.page,
      groupRevokeEventStart,
      meB.id,
      'access_removed',
      "B did not receive the group access revoke event",
    );
    await waitFor(
      () => b.page.evaluate(() => (
        window.FigmaViewerRealtime?.isReady?.() === true
        && window.FigmaViewerSessionAccess?.mode === "view"
        && window.FigmaViewerSessionAccess?.role === "viewer"
        && document.body.classList.contains("viewer-mode-readonly")
      )),
      "B did not return to workspace-viewer mode after group revoke",
      30_000,
    );
    const staleGroupAclTokenProbe = await probeStaleRealtimeToken(
      a.page,
      staleGroupEditorSession,
      documentId,
    );
    assert.equal(
      staleGroupAclTokenProbe.accepted,
      false,
      "pre-group-revoke editor token reached SESSION_STATUS",
    );
    assert.equal(
      staleGroupAclTokenProbe.closed,
      true,
      "pre-group-revoke editor token was not rejected at AUTH",
    );
    evidence.staleGroupAclTokenProbe = staleGroupAclTokenProbe;

    // Re-grant once, then delete the group while the grant is live. This
    // covers the ON DELETE CASCADE path, which otherwise loses the affected
    // member/document rows before it can notify active sessions.
    const groupRegrantEventStart = await permissionEventCursor(b.page);
    await api(`/v1/documents/${documentId}/share/groups`, {
      method: "POST",
      token: tokensA.access_token,
      body: { group_id: group.id, role: "editor" },
    });
    await waitForPermissionEvent(
      b.page,
      groupRegrantEventStart,
      meB.id,
      'access_changed',
      "B did not receive the group re-grant event",
    );
    await waitFor(
      () => b.page.evaluate(() => (
        window.FigmaViewerRealtime?.isReady?.() === true
        && window.FigmaViewerSessionAccess?.mode === "edit"
        && window.FigmaViewerSessionAccess?.role === "editor"
      )),
      "B did not recover group edit access before group deletion",
      30_000,
    );
    const staleGroupDeleteSession = (await api(`/v1/documents/${documentId}/session`, {
      method: "POST",
      token: tokensB.access_token,
    })).body;
    assert.equal(staleGroupDeleteSession.role, "editor");
    const groupDeleteEventStart = await permissionEventCursor(b.page);
    await api(`/v1/workspaces/${workspaceId}/groups/${group.id}`, {
      method: "DELETE",
      token: tokensA.access_token,
    });
    await waitForPermissionEvent(
      b.page,
      groupDeleteEventStart,
      meB.id,
      'access_removed',
      "B did not receive the live group deletion access event",
    );
    await waitFor(
      () => b.page.evaluate(() => (
        window.FigmaViewerRealtime?.isReady?.() === true
        && window.FigmaViewerSessionAccess?.mode === "view"
        && window.FigmaViewerSessionAccess?.role === "viewer"
      )),
      "B retained group edit access after the group was deleted",
      30_000,
    );
    const staleGroupDeleteTokenProbe = await probeStaleRealtimeToken(
      a.page,
      staleGroupDeleteSession,
      documentId,
    );
    assert.equal(staleGroupDeleteTokenProbe.accepted, false);
    assert.equal(staleGroupDeleteTokenProbe.closed, true);
    evidence.staleGroupDeleteTokenProbe = staleGroupDeleteTokenProbe;
    evidence.checks.liveGroupDeleteRefresh = true;
    evidence.checks.staleGroupDeleteTokenRejected = true;

    evidence.groupAccessEvent = await b.page.evaluate((start) => ({
      events: window.__docAccessEvents?.slice(start.documentEvents) || [],
      authorizationEvents: window.__memberPermissionEvents?.slice(start.memberEvents) || [],
      debug: window.FigmaViewerRealtime?._debug?.(),
      noReloadSentinel: window.__docAccessNoReloadSentinel,
    }), groupEventStart);
    assert.equal(
      await b.page.evaluate(() => window.__docAccessNoReloadSentinel),
      docAccessNoReloadSentinel,
      "group ACL transitions unexpectedly reloaded the page",
    );
    await b.page.screenshot({
      path: path.join(ARTIFACT_DIR, "live-group-acl-revoked.png"),
      fullPage: true,
    });
    evidence.checks.liveGroupAclRefresh = true;
    evidence.checks.staleGroupAclTokenRejected = true;

    assert.equal(await b.page.locator("#add-page-button").isVisible(), false);
    await b.page.evaluate(() => window.FigmaViewerComments.open());
    await b.page.locator('[data-vc-menu-trigger="settings"]').click();
    await waitFor(
      async () => (
        await b.page.locator('[data-vc-notification="mentions"]').getAttribute('aria-checked')
      ) === 'true',
      "per-file comment notification preference did not survive permission refresh",
    );
    evidence.checks.commentNotificationPreferences = true;
    const blockedMutation = await b.page.evaluate(() => {
      const pages = window.FigmaViewerRealtime?.pages;
      const before = pages?.has?.("viewer-forbidden-page") === true;
      const result = window.FigmaViewerRealtime?.transact?.(() => {
        pages?.set?.("viewer-forbidden-page", {
          id: "viewer-forbidden-page",
          name: "Must not sync",
        });
      }, "viewer-role-e2e");
      return {
        before,
        after: pages?.has?.("viewer-forbidden-page") === true,
        result,
        canEdit: window.FigmaViewerRealtime?.canEdit?.(),
        access: window.FigmaViewerSessionAccess,
      };
    });
    assert.equal(blockedMutation.before, false);
    assert.equal(blockedMutation.after, false);
    assert.notEqual(blockedMutation.result, true);
    assert.equal(blockedMutation.canEdit, false);
    await b.page.locator("#collaboration-access-banner").waitFor({ state: "visible" });
    await b.page.screenshot({
      path: path.join(ARTIFACT_DIR, "live-membership-readonly.png"),
      fullPage: true,
    });
    evidence.viewerRoleAccess = blockedMutation.access;
    evidence.checks.viewerRoleReadOnly = true;

    const viewerComment = (await api(`/v1/documents/${documentId}/comments`, {
      method: "POST",
      token: tokensB.access_token,
      body: {
        body: "Viewer role can still comment",
        parent_id: null,
        node_id: null,
      },
    })).body;
    await a.page.evaluate(() => window.FigmaViewerComments.open());
    await waitFor(
      () => commentThreadCard(a.page, viewerComment.id).count(),
      "A did not receive the viewer-role comment event",
    );
    await b.page.evaluate(() => window.FigmaViewerComments.open());
    await commentThreadCard(b.page, viewerComment.id).waitFor({ state: 'visible' });
    assert.equal(
      await commentThreadCard(b.page, viewerComment.id).locator('[data-vc-toggle-resolve]').count(),
      0,
      'viewer-role comment card exposed the editor-only Resolve action',
    );
    assert.equal(
      await commentThreadCard(b.page, viewerComment.id).locator('[data-vc-thread-more]').count(),
      1,
      'viewer-role comment card lost read/copy menu access',
    );
    evidence.checks.viewerRoleCommentActions = true;
    evidence.checks.viewerRoleComments = true;

    // Removing the final source of access is categorically different from an
    // editor -> viewer downgrade. The live tab must cover the decoded file,
    // quarantine unsent edits, destroy the old JS/canvas heap through reload,
    // and land on the inaccessible-file surface. The resulting document 404
    // is an intentional terminal diagnostic, not an unexpected resource loss.
    b.expectHttpFailure({
      status: 404,
      urlIncludes: `/v1/documents/${documentId}`,
      repeatable: true,
    });
    const accessRevocationReload = b.page.waitForNavigation({
      waitUntil: "domcontentloaded",
      timeout: 30_000,
    });
    await api(`/v1/workspaces/${workspaceId}/members/${meB.id}`, {
      method: "DELETE",
      token: tokensA.access_token,
    });
    await accessRevocationReload;
    await b.page.locator("#viewer-loading-error")
      .waitFor({ state: "visible", timeout: 30_000 });
    const totalAccessRevocation = await b.page.evaluate(() => ({
      href: window.location.href,
      bodyClass: document.body.className,
      loadingError: document.querySelector("#viewer-loading-error")?.textContent || "",
      hasViewerDebug: !!window.__viewerDebug,
      hasRealtime: !!window.FigmaViewerRealtime,
      staleSentinelPresent: Object.prototype.hasOwnProperty.call(
        window,
        "__membershipNoReloadSentinel",
      ),
      viewerReady: document.body.classList.contains("viewer-ready"),
    }));
    assert.equal(totalAccessRevocation.hasViewerDebug, false);
    assert.equal(totalAccessRevocation.hasRealtime, false);
    assert.equal(totalAccessRevocation.staleSentinelPresent, false);
    assert.equal(totalAccessRevocation.viewerReady, false);
    assert.match(totalAccessRevocation.loadingError, /not found or not accessible/i);
    await b.page.screenshot({
      path: path.join(ARTIFACT_DIR, "live-total-access-revoked.png"),
      fullPage: true,
    });
    evidence.totalAccessRevocation = totalAccessRevocation;
    evidence.checks.liveTotalAccessRevocation = true;

    // A lost final awareness frame must not leave a revoked collaborator in
    // the owner's presence pill. Awareness-only cache entries expire quickly
    // and force a reconciliation against the Redis-backed viewers endpoint.
    await waitFor(
      () => a.page.evaluate((revokedUserId) => (
        !(window.FigmaViewerRealtime?.viewers || []).some(
          (viewer) => String(viewer?.user_id || '') === revokedUserId,
        )
      ), String(meB.id)),
      'revoked collaborator remained as a ghost participant for the owner',
      20_000,
    );
    const ownerPresenceAfterRevocation = await a.page.evaluate((revokedUserId) => ({
      viewers: (window.FigmaViewerRealtime?.viewers || []).map((viewer) => ({
        user_id: viewer?.user_id || null,
        session_id: viewer?.session_id || null,
        display_name: viewer?.display_name || '',
      })),
      triggerLabel: document.querySelector('#inspector-profile-trigger')?.getAttribute('aria-label') || '',
      revokedUserId,
    }), String(meB.id));
    assert.equal(
      ownerPresenceAfterRevocation.viewers.some(
        (viewer) => String(viewer.user_id || '') === String(meB.id),
      ),
      false,
    );
    evidence.ownerPresenceAfterRevocation = ownerPresenceAfterRevocation;
    evidence.checks.liveRevokedPresenceCleanup = true;

    evidence.browserErrors = [...a.browserErrors, ...b.browserErrors].filter((message) => (
      !/favicon|Failed to load resource.*404/i.test(message)
    ));
    evidence.expectedTransportDiagnostics = [
      ...a.expectedTransportDiagnostics,
      ...b.expectedTransportDiagnostics,
    ];
    evidence.expectedHttpDiagnostics = [
      ...a.expectedHttpDiagnostics,
      ...b.expectedHttpDiagnostics,
    ];
    evidence.httpFailures = [...a.httpFailures, ...b.httpFailures];
    evidence.elapsedMs = Date.now() - startedAt;
    assert.deepEqual(
      evidence.browserErrors,
      [],
      `browser console/page errors were observed; httpFailures=${JSON.stringify(evidence.httpFailures)}`,
    );
    assert.deepEqual(
      evidence.httpFailures,
      [],
      'unexpected HTTP failures were observed',
    );
    fs.writeFileSync(
      path.join(ARTIFACT_DIR, "result.json"),
      `${JSON.stringify(evidence, null, 2)}\n`,
    );
    console.log(JSON.stringify(evidence, null, 2));
  } finally {
    if (duplicatePresenceContext) {
      await duplicatePresenceContext.close().catch(() => {});
    }
    if (browser) {
      await Promise.race([
        browser.close(),
        wait(10_000),
      ]).catch(() => {});
    }
    if (!PRESERVE_FIXTURE && documentId) {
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
    if (!PRESERVE_FIXTURE && workspaceId) {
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
