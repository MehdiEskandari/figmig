#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");
const { setTimeout: delay } = require("timers/promises");

const ROOT = path.resolve(__dirname, "..");
const DEFAULT_OUT_DIR = path.join(ROOT, "trash", "viewer-performance-audit");
const DEFAULT_TIMEOUT_MS = 15000;
const FRAME_BUDGET_MS = 1000 / 60;
const DEFAULT_BUDGETS = Object.freeze({
  warmPageTransitionMs: 1000,
  interactionP95Ms: FRAME_BUDGET_MS,
  longTaskMs: 50,
  layoutShiftScore: 0.01,
});

function usage() {
  console.error([
    "Usage:",
    "  node scripts/viewer_performance_audit.js [options]",
    "",
    "Attach to an existing Chrome DevTools session and audit the local viewer.",
    "Chrome must have been started with --remote-debugging-port=<port>.",
    "",
    "Options:",
    "  --host <host>              DevTools host. Default: 127.0.0.1",
    "  --port <port>              DevTools port. Default: 9333",
    "  --url-part <text>          Page target URL substring. Default: 127.0.0.1:8123/design",
    "  --pages <names-or-ids>     Comma-separated page names or ids. Default: Cover,Colors",
    "  --page-cycles <n>          Number of alternating page passes. Default: 2",
    "  --interactions <names>     Comma-separated debug interaction profiles.",
    "  --iterations <n>           Measured samples per interaction. Default: 3",
    "  --warmup <n>               Warmup samples per interaction. Default: 1",
    "  --timeout <ms>             Page reveal/CDP timeout. Default: 15000",
    "  --manifest <path>          Optional manifest.json used for complexity inventory.",
    "  --out <dir>                Report directory. Default: trash/viewer-performance-audit",
    "  --json-only                Do not write the Markdown report.",
    "  --fail-on-budget           Exit non-zero when a measured budget is exceeded.",
    "  --help                     Show this help.",
  ].join("\n"));
}

function parseArgs(argv) {
  const options = {
    host: "127.0.0.1",
    port: 9333,
    urlPart: "127.0.0.1:8123/design",
    pages: ["Cover", "Colors"],
    pageCycles: 2,
    interactions: ["camera-pan", "zoom-pan", "selection-change"],
    iterations: 3,
    warmup: 1,
    timeoutMs: DEFAULT_TIMEOUT_MS,
    manifestPath: "",
    outDir: DEFAULT_OUT_DIR,
    jsonOnly: false,
    failOnBudget: false,
  };
  const valueAfter = (index, flag) => {
    const value = argv[index + 1];
    if (!value || value.startsWith("--")) {
      throw new Error(`Missing value for ${flag}.`);
    }
    return value;
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--help" || arg === "-h") {
      usage();
      return null;
    }
    if (arg === "--json-only") {
      options.jsonOnly = true;
      continue;
    }
    if (arg === "--fail-on-budget") {
      options.failOnBudget = true;
      continue;
    }
    const value = valueAfter(index, arg);
    index += 1;
    if (arg === "--host") options.host = value;
    else if (arg === "--port") options.port = positiveInteger(value, arg);
    else if (arg === "--url-part") options.urlPart = value;
    else if (arg === "--pages") options.pages = commaList(value);
    else if (arg === "--page-cycles") options.pageCycles = positiveInteger(value, arg);
    else if (arg === "--interactions") options.interactions = commaList(value);
    else if (arg === "--iterations") options.iterations = positiveInteger(value, arg);
    else if (arg === "--warmup") options.warmup = nonNegativeInteger(value, arg);
    else if (arg === "--timeout") options.timeoutMs = positiveInteger(value, arg);
    else if (arg === "--manifest") options.manifestPath = resolvePath(value);
    else if (arg === "--out") options.outDir = resolvePath(value);
    else throw new Error(`Unknown argument: ${arg}`);
  }
  if (!options.pages.length) throw new Error("--pages must contain at least one page name or id.");
  if (!options.interactions.length) throw new Error("--interactions must contain at least one interaction.");
  return options;
}

function resolvePath(value) {
  return path.isAbsolute(value) ? value : path.resolve(ROOT, value);
}

function commaList(value) {
  return String(value).split(",").map((item) => item.trim()).filter(Boolean);
}

function positiveInteger(value, flag) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) throw new Error(`${flag} must be a positive integer.`);
  return parsed;
}

function nonNegativeInteger(value, flag) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) throw new Error(`${flag} must be a non-negative integer.`);
  return parsed;
}

function round(value, precision = 2) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 0;
  const scale = 10 ** precision;
  return Math.round(numeric * scale) / scale;
}

function percentile(values, percentileValue) {
  const sorted = values.map(Number).filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return 0;
  const index = Math.max(0, Math.min(sorted.length - 1, Math.ceil((percentileValue / 100) * sorted.length) - 1));
  return sorted[index];
}

async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Request failed: ${response.status} ${url}`);
  return response.json();
}

class CdpSession {
  constructor(wsUrl, timeoutMs) {
    this.wsUrl = wsUrl;
    this.timeoutMs = timeoutMs;
    this.ws = null;
    this.nextId = 0;
    this.pending = new Map();
    this.listeners = new Map();
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    this.ws.addEventListener("message", (event) => {
      const message = JSON.parse(String(event.data));
      if (message.id && this.pending.has(message.id)) {
        const pending = this.pending.get(message.id);
        this.pending.delete(message.id);
        clearTimeout(pending.timer);
        if (message.error) pending.reject(new Error(message.error.message || "CDP command failed."));
        else pending.resolve(message.result || {});
        return;
      }
      for (const listener of this.listeners.get(message.method) || []) listener(message.params || {});
    });
    await new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve, { once: true });
      this.ws.addEventListener("error", reject, { once: true });
    });
  }

  on(method, listener) {
    if (!this.listeners.has(method)) this.listeners.set(method, new Set());
    this.listeners.get(method).add(listener);
  }

  send(method, params = {}, timeoutMs = this.timeoutMs) {
    return new Promise((resolve, reject) => {
      const id = ++this.nextId;
      const timer = setTimeout(() => {
        if (!this.pending.has(id)) return;
        this.pending.delete(id);
        reject(new Error(`Timed out waiting for CDP command: ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression, timeoutMs = this.timeoutMs) {
    const payload = await this.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
      timeout: timeoutMs,
    }, timeoutMs + 1000);
    if (payload.exceptionDetails) {
      const exception = payload.exceptionDetails.exception;
      throw new Error(exception?.description || exception?.value || payload.exceptionDetails.text || "Runtime evaluation failed.");
    }
    return payload.result?.value;
  }

  async close() {
    if (!this.ws || this.ws.readyState >= 2) return;
    this.ws.close();
    await Promise.race([
      new Promise((resolve) => this.ws.addEventListener("close", resolve, { once: true })),
      delay(1000),
    ]);
  }
}

async function findTarget(options) {
  const targets = await fetchJson(`http://${options.host}:${options.port}/json/list`);
  const pages = targets.filter((target) => target.type === "page");
  const target = pages.find((item) => String(item.url || "").includes(options.urlPart));
  if (!target?.webSocketDebuggerUrl) {
    const available = pages.map((item) => item.url).filter(Boolean).join("\n  ");
    throw new Error(`No page target matched ${JSON.stringify(options.urlPart)}.\nAvailable pages:\n  ${available || "(none)"}`);
  }
  return target;
}

function installObserverExpression() {
  return `(() => {
    const previous = window.__viewerPerformanceAuditObserver;
    if (previous?.observers) previous.observers.forEach((observer) => observer.disconnect());
    const store = {
      startedAt: performance.now(),
      longTasks: [],
      layoutShifts: [],
      events: [],
      errors: [],
      observers: [],
    };
    const keep = (items, limit = 2000) => items.length > limit ? items.splice(0, items.length - limit) : items;
    const observe = (type, callback) => {
      if (!PerformanceObserver.supportedEntryTypes?.includes(type)) return false;
      const observer = new PerformanceObserver((list) => callback(list.getEntries()));
      observer.observe({ type, buffered: true, durationThreshold: type === 'event' ? 16 : undefined });
      store.observers.push(observer);
      return true;
    };
    store.support = {
      longtask: observe('longtask', (entries) => {
        entries.forEach((entry) => store.longTasks.push({ startTime: entry.startTime, duration: entry.duration, name: entry.name }));
        keep(store.longTasks);
      }),
      layoutShift: observe('layout-shift', (entries) => {
        entries.forEach((entry) => store.layoutShifts.push({ startTime: entry.startTime, value: entry.value, hadRecentInput: entry.hadRecentInput }));
        keep(store.layoutShifts);
      }),
      event: observe('event', (entries) => {
        entries.forEach((entry) => store.events.push({ name: entry.name, startTime: entry.startTime, duration: entry.duration, processingStart: entry.processingStart, processingEnd: entry.processingEnd }));
        keep(store.events);
      }),
    };
    window.addEventListener('error', (event) => {
      store.errors.push({ type: 'error', message: event.message || '', filename: event.filename || '', line: event.lineno || 0 });
      keep(store.errors, 200);
    });
    window.addEventListener('unhandledrejection', (event) => {
      store.errors.push({ type: 'unhandledrejection', message: String(event.reason?.message || event.reason || '') });
      keep(store.errors, 200);
    });
    window.__viewerPerformanceAuditObserver = store;
    return { support: store.support, startedAt: store.startedAt };
  })()`;
}

function pageCatalogExpression() {
  return `(() => ({
    href: location.href,
    title: document.title,
    pages: [...document.querySelectorAll('[data-page-id]')].map((button) => ({
      id: button.getAttribute('data-page-id') || '',
      name: (button.textContent || '').trim(),
      current: button.getAttribute('aria-current') === 'page' || button.classList.contains('is-active'),
    })),
    state: window.__viewerDebug?.getStateSnapshot?.() || null,
    hasDebug: !!window.__figmaViewerDebug,
    debugKeys: Object.keys(window.__figmaViewerDebug || {}).sort(),
    manifestResourceUrl: performance.getEntriesByType('resource').map((entry) => entry.name).find((name) => /\\/manifest\\.json(?:[?#]|$)/.test(name)) || '',
  }))()`;
}

function pageTransitionExpression(requested, timeoutMs) {
  return `(async () => {
    const requested = ${JSON.stringify(requested)};
    const buttons = [...document.querySelectorAll('[data-page-id]')];
    const normalizedRequested = requested.trim().toLowerCase();
    const normalizedName = (item) => (item.textContent || '').trim().toLowerCase();
    const button = buttons.find((item) => item.getAttribute('data-page-id') === requested)
      || buttons.find((item) => normalizedName(item) === normalizedRequested)
      || buttons.find((item) => normalizedName(item).endsWith(' ' + normalizedRequested));
    if (!button) return { error: 'page-not-found', requested, available: buttons.map((item) => ({ id: item.getAttribute('data-page-id'), name: (item.textContent || '').trim() })) };
    const observer = window.__viewerPerformanceAuditObserver;
    const intervalStart = performance.now();
    const longTaskIndex = observer?.longTasks?.length || 0;
    const layoutShiftIndex = observer?.layoutShifts?.length || 0;
    const eventIndex = observer?.events?.length || 0;
    const beforeState = window.__viewerDebug?.getStateSnapshot?.() || null;
    const beforeTiles = window.__figmaViewerDebug?.__tileStatus?.() || null;
    button.scrollIntoView({ block: 'nearest' });
    const handlerStart = performance.now();
    button.click();
    const handlerEnd = performance.now();
    const revealStart = performance.now();
    const revealReady = await window.FigmaViewerApp.waitForDocumentRevealReady(${timeoutMs}, { requireIdle: true });
    const revealEnd = performance.now();
    await new Promise((resolve) => requestAnimationFrame(() => resolve()));
    const completedAt = performance.now();
    return {
      requested,
      pageId: button.getAttribute('data-page-id') || '',
      pageName: (button.textContent || '').trim(),
      revealReady,
      intervalStart,
      completedAt,
      handlerMs: handlerEnd - handlerStart,
      revealMs: revealEnd - revealStart,
      totalMs: completedAt - handlerStart,
      beforeState,
      afterState: window.__viewerDebug?.getStateSnapshot?.() || null,
      beforeTiles,
      tiles: window.__figmaViewerDebug?.__tileStatus?.() || null,
      renderTiming: window.__figmaViewerDebug?.__renderTiming?.() || null,
      observer: observer ? {
        longTasks: observer.longTasks.slice(longTaskIndex),
        layoutShifts: observer.layoutShifts.slice(layoutShiftIndex),
        events: observer.events.slice(eventIndex),
      } : null,
    };
  })()`;
}

function interactionSuiteExpression(options) {
  return `(async () => {
    const debug = window.__figmaViewerDebug;
    if (!debug?.__profileInteractionSuite) return { error: 'profile-suite-unavailable' };
    const observer = window.__viewerPerformanceAuditObserver;
    const longTaskIndex = observer?.longTasks?.length || 0;
    const layoutShiftIndex = observer?.layoutShifts?.length || 0;
    const startedAt = performance.now();
    const suite = await debug.__profileInteractionSuite(${JSON.stringify({
      interactions: options.interactions,
      warmup: options.warmup,
      iterations: options.iterations,
    })});
    return {
      ...suite,
      elapsedMs: performance.now() - startedAt,
      finalTiles: debug.__tileStatus?.() || null,
      finalRenderTiming: debug.__renderTiming?.() || null,
      observer: observer ? {
        longTasks: observer.longTasks.slice(longTaskIndex),
        layoutShifts: observer.layoutShifts.slice(layoutShiftIndex),
      } : null,
    };
  })()`;
}

function metricsMap(payload) {
  return Object.fromEntries((payload?.metrics || []).map((entry) => [entry.name, entry.value]));
}

function metricDelta(before, after) {
  const keys = new Set([...Object.keys(before || {}), ...Object.keys(after || {})]);
  const result = {};
  for (const key of keys) {
    if (Number.isFinite(before?.[key]) && Number.isFinite(after?.[key])) {
      result[key] = round(after[key] - before[key], 6);
    }
  }
  return result;
}

function readManifest(filePath) {
  if (!filePath) return null;
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

async function discoverManifest(catalog, explicitPath, warnings) {
  if (explicitPath) {
    if (!fs.existsSync(explicitPath)) throw new Error(`Manifest was not found: ${explicitPath}`);
    return { source: explicitPath, payload: readManifest(explicitPath) };
  }
  const resourceUrl = catalog.manifestResourceUrl;
  if (!resourceUrl) {
    warnings.push("Manifest resource URL was not discoverable; complexity inventory is unavailable. Pass --manifest to include it.");
    return { source: "", payload: null };
  }
  try {
    return { source: resourceUrl, payload: await fetchJson(resourceUrl) };
  } catch (error) {
    warnings.push(`Could not fetch the discovered manifest (${error.message}). Pass --manifest to include complexity inventory.`);
    return { source: resourceUrl, payload: null };
  }
}

function nodeArray(manifest) {
  if (Array.isArray(manifest?.nodes)) return manifest.nodes.filter(Boolean);
  if (manifest?.nodes && typeof manifest.nodes === "object") return Object.values(manifest.nodes).filter(Boolean);
  return [];
}

function visiblePaints(value) {
  return Array.isArray(value) ? value.filter((paint) => paint && paint.visible !== false) : [];
}

function pageInventory(manifest) {
  if (!manifest) return [];
  const nodes = nodeArray(manifest);
  const pages = Array.isArray(manifest.pages) ? manifest.pages : [];
  return pages.map((page) => {
    const pageNodes = nodes.filter((node) => String(node.pageId || "") === String(page.id) || String(node.id || "") === String(page.id));
    const typeCount = {};
    let variableBoundPaints = 0;
    let variableBindings = 0;
    let effects = 0;
    let imagePaints = 0;
    let vectorNodes = 0;
    for (const node of pageNodes) {
      const type = String(node.type || "UNKNOWN").toUpperCase();
      typeCount[type] = (typeCount[type] || 0) + 1;
      const paints = [...visiblePaints(node.fills), ...visiblePaints(node.strokes)];
      variableBoundPaints += paints.filter((paint) => paint.colorVariableId || paint.variableId || paint.boundVariableId).length;
      variableBindings += Array.isArray(node.variableBindings) ? node.variableBindings.length : 0;
      effects += Array.isArray(node.effects) ? node.effects.filter((effect) => effect && effect.visible !== false).length : 0;
      imagePaints += paints.filter((paint) => String(paint.type || "").toUpperCase() === "IMAGE").length;
      if (Array.isArray(node.vectorPaths) && node.vectorPaths.length) vectorNodes += 1;
    }
    return {
      id: String(page.id || ""),
      name: page.name || nodes.find((node) => String(node.id) === String(page.id))?.name || "",
      nodes: pageNodes.length,
      frames: (typeCount.FRAME || 0) + (typeCount.COMPONENT || 0) + (typeCount.COMPONENT_SET || 0),
      text: typeCount.TEXT || 0,
      instances: typeCount.INSTANCE || 0,
      vectors: vectorNodes,
      effects,
      imagePaints,
      variableBoundPaints,
      variableBindings,
      types: typeCount,
    };
  });
}

function summarizePageTransitions(transitions) {
  const groups = new Map();
  transitions.forEach((entry, index) => {
    const key = entry.pageId || entry.requested;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ ...entry, sequenceIndex: index });
  });
  return Array.from(groups.entries()).map(([pageId, entries]) => {
    const warmEntries = entries.slice(1);
    const measuredWarm = warmEntries.length ? warmEntries : entries;
    return {
      pageId,
      pageName: entries[0]?.pageName || entries[0]?.requested || "",
      samples: entries.length,
      coldTotalMs: round(entries[0]?.totalMs),
      warmAvgTotalMs: round(measuredWarm.reduce((sum, entry) => sum + Number(entry.totalMs || 0), 0) / measuredWarm.length),
      warmP95TotalMs: round(percentile(measuredWarm.map((entry) => entry.totalMs), 95)),
      warmAvgHandlerMs: round(measuredWarm.reduce((sum, entry) => sum + Number(entry.handlerMs || 0), 0) / measuredWarm.length),
      warmAvgRevealMs: round(measuredWarm.reduce((sum, entry) => sum + Number(entry.revealMs || 0), 0) / measuredWarm.length),
      revealReady: entries.every((entry) => entry.revealReady === true),
      maxLongTaskMs: round(Math.max(0, ...entries.flatMap((entry) => entry.observer?.longTasks || []).map((task) => task.duration))),
      layoutShiftScore: round(entries.flatMap((entry) => entry.observer?.layoutShifts || []).filter((shift) => !shift.hadRecentInput).reduce((sum, shift) => sum + Number(shift.value || 0), 0), 5),
      lastTiles: entries.at(-1)?.tiles || null,
    };
  });
}

function budgetLedger(pageSummary, interactionSummary, observer) {
  const ledger = [];
  for (const page of pageSummary) {
    ledger.push({
      scope: `page:${page.pageName}`,
      metric: "warm-p95-transition",
      actual: page.warmP95TotalMs,
      budget: DEFAULT_BUDGETS.warmPageTransitionMs,
      unit: "ms",
      pass: page.warmP95TotalMs <= DEFAULT_BUDGETS.warmPageTransitionMs,
    });
  }
  for (const interaction of interactionSummary || []) {
    ledger.push({
      scope: `interaction:${interaction.kind}`,
      metric: "p95-edit-to-present",
      actual: round(interaction.p95TotalEditToPresentMs),
      budget: round(DEFAULT_BUDGETS.interactionP95Ms),
      unit: "ms",
      pass: interaction.p95TotalEditToPresentMs <= DEFAULT_BUDGETS.interactionP95Ms,
    });
  }
  const observerStartedAt = Number(observer?.startedAt) || 0;
  const longTasks = (observer?.longTasks || []).filter((entry) => Number(entry.startTime) >= observerStartedAt);
  const layoutShifts = (observer?.layoutShifts || []).filter((entry) => Number(entry.startTime) >= observerStartedAt);
  const maxLongTask = Math.max(0, ...longTasks.map((entry) => Number(entry.duration) || 0));
  const layoutShiftScore = layoutShifts.filter((entry) => !entry.hadRecentInput).reduce((sum, entry) => sum + Number(entry.value || 0), 0);
  ledger.push({ scope: "browser", metric: "max-long-task", actual: round(maxLongTask), budget: DEFAULT_BUDGETS.longTaskMs, unit: "ms", pass: maxLongTask <= DEFAULT_BUDGETS.longTaskMs });
  ledger.push({ scope: "browser", metric: "layout-shift-score", actual: round(layoutShiftScore, 5), budget: DEFAULT_BUDGETS.layoutShiftScore, unit: "score", pass: layoutShiftScore <= DEFAULT_BUDGETS.layoutShiftScore });
  return ledger;
}

function pipelineDiagnosis(pageSummary, interactions) {
  const findings = [];
  const slowPage = pageSummary.slice().sort((a, b) => b.warmP95TotalMs - a.warmP95TotalMs)[0];
  if (slowPage) {
    const tiles = slowPage.lastTiles || {};
    findings.push({
      stage: "page-transition",
      evidence: `${slowPage.pageName} warm p95 ${slowPage.warmP95TotalMs} ms (handler ${slowPage.warmAvgHandlerMs} ms, reveal ${slowPage.warmAvgRevealMs} ms)`,
      status: slowPage.warmP95TotalMs <= DEFAULT_BUDGETS.warmPageTransitionMs ? "within-budget" : "bottleneck",
    });
    findings.push({
      stage: "tile-raster-backfill",
      evidence: `${tiles.visibleTiles || 0} visible / ${tiles.tileCount || 0} total tiles; ${tiles.pendingTiles || 0} pending; ${tiles.deferredTiles || 0} deferred; ${tiles.densePlaceholderVisibleTiles || 0} visible dense placeholders`,
      status: (tiles.pendingTiles || tiles.deferredTiles || tiles.densePlaceholderVisibleTiles) ? "active-work" : "settled",
    });
    if (tiles.lastTransform) {
      const transform = tiles.lastTransform;
      const rankedStages = Object.entries(transform)
        .filter(([key, value]) => /Ms$/.test(key) && Number.isFinite(Number(value)))
        .map(([key, value]) => ({ key, value: Number(value) }))
        .sort((a, b) => b.value - a.value);
      const totalMs = Number(transform.elapsedMs || transform.totalMs || rankedStages[0]?.value || 0);
      findings.push({
        stage: "camera-transform",
        evidence: rankedStages.slice(0, 5).map((entry) => `${entry.key} ${round(entry.value)} ms`).join(", ") || "no numeric timing buckets",
        status: totalMs > FRAME_BUDGET_MS ? "bottleneck" : "within-budget",
      });
    }
    if (tiles.lastDocumentLayer) {
      const layer = tiles.lastDocumentLayer;
      const rankedLayerStages = Object.entries(layer)
        .filter(([key, value]) => key !== "totalMs" && /Ms$/.test(key) && Number.isFinite(Number(value)))
        .map(([key, value]) => ({ key, value: Number(value) }))
        .sort((a, b) => b.value - a.value);
      findings.push({
        stage: "document-layer",
        evidence: `totalMs ${round(layer.totalMs)} ms; ${rankedLayerStages.slice(0, 5).map((entry) => `${entry.key} ${round(entry.value)} ms`).join(", ") || "no timed sub-stages"}; supplemental images ${layer.supplementalImageCount || 0}`,
        status: Number(layer.totalMs || 0) > FRAME_BUDGET_MS ? "bottleneck" : "within-budget",
      });
    }
  }
  for (const interaction of interactions || []) {
    findings.push({
      stage: interaction.kind,
      evidence: `p95 ${round(interaction.p95TotalEditToPresentMs)} ms; dominant ${interaction.dominantBucket?.name || "unknown"} ${round(interaction.dominantBucket?.ms)} ms`,
      status: interaction.p95TotalEditToPresentMs <= FRAME_BUDGET_MS ? "within-budget" : "bottleneck",
    });
  }
  return findings;
}

function markdownTable(headers, rows) {
  const safe = (value) => String(value ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ");
  return [
    `| ${headers.map(safe).join(" | ")} |`,
    `| ${headers.map(() => "---").join(" | ")} |`,
    ...rows.map((row) => `| ${row.map(safe).join(" | ")} |`),
  ].join("\n");
}

function buildMarkdown(report) {
  const interactionSummary = report.interactions?.summary || [];
  const lines = [
    "# Viewer Performance Audit",
    "",
    `- Generated: ${report.finishedAt}`,
    `- Target: ${report.target.url}`,
    `- Manifest: ${report.manifest.source || "not available"}`,
    `- Result: ${report.budgets.every((entry) => entry.pass) ? "PASS" : "BUDGET EXCEEDED"}`,
    "",
    "## Page Transitions",
    "",
    markdownTable(
      ["Page", "Samples", "Cold total", "Warm avg", "Warm p95", "Handler avg", "Reveal avg", "Max long task", "CLS", "Ready"],
      report.pageSummary.map((page) => [page.pageName, page.samples, `${page.coldTotalMs} ms`, `${page.warmAvgTotalMs} ms`, `${page.warmP95TotalMs} ms`, `${page.warmAvgHandlerMs} ms`, `${page.warmAvgRevealMs} ms`, `${page.maxLongTaskMs} ms`, page.layoutShiftScore, page.revealReady]),
    ),
    "",
    "## Interaction Profiles",
    "",
    markdownTable(
      ["Interaction", "Update type", "Samples", "Average", "P95", "Dominant bucket"],
      interactionSummary.map((entry) => [entry.kind, entry.updateType, entry.samples, `${round(entry.avgTotalEditToPresentMs)} ms`, `${round(entry.p95TotalEditToPresentMs)} ms`, `${entry.dominantBucket?.name || "unknown"} (${round(entry.dominantBucket?.ms)} ms)`]),
    ),
    "",
    "## Manifest Complexity",
    "",
    markdownTable(
      ["Page", "Nodes", "Frames", "Text", "Instances", "Images", "Effects", "Variable paints", "Variable bindings"],
      report.manifest.pages.map((page) => [page.name, page.nodes, page.frames, page.text, page.instances, page.imagePaints, page.effects, page.variableBoundPaints, page.variableBindings]),
    ),
    "",
    "## Pipeline Diagnosis",
    "",
    markdownTable(["Stage", "Status", "Evidence"], report.pipeline.map((entry) => [entry.stage, entry.status, entry.evidence])),
    "",
    "Pipeline flow: page selection -> per-page derive cache -> partial GPU promotion -> tile snapshot/culling -> raster backfill -> document composite -> selection/chrome overlay -> base/overlay render hosts -> presented frame.",
    "",
    "## Budgets",
    "",
    markdownTable(["Scope", "Metric", "Actual", "Budget", "Status"], report.budgets.map((entry) => [entry.scope, entry.metric, `${entry.actual} ${entry.unit}`, `${entry.budget} ${entry.unit}`, entry.pass ? "PASS" : "FAIL"])),
  ];
  if (report.warnings.length) lines.push("", "## Warnings", "", ...report.warnings.map((warning) => `- ${warning}`));
  if (report.errors.length) lines.push("", "## Browser Errors", "", ...report.errors.map((entry) => `- ${entry.source}: ${entry.message}`));
  return `${lines.join("\n")}\n`;
}

async function run(options) {
  const startedAt = new Date().toISOString();
  const warnings = [];
  const errors = [];
  const target = await findTarget(options);
  const session = new CdpSession(target.webSocketDebuggerUrl, options.timeoutMs);
  await session.connect();
  session.on("Runtime.exceptionThrown", (params) => errors.push({ source: "Runtime.exceptionThrown", message: params.exceptionDetails?.exception?.description || params.exceptionDetails?.text || "Runtime exception" }));
  session.on("Log.entryAdded", (params) => {
    if (["error", "warning"].includes(params.entry?.level)) errors.push({ source: `Log.${params.entry.level}`, message: params.entry.text || "" });
  });
  try {
    await Promise.all([
      session.send("Runtime.enable"),
      session.send("Page.enable"),
      session.send("Log.enable"),
      session.send("Performance.enable"),
    ]);
    const catalog = await session.evaluate(pageCatalogExpression());
    if (!catalog?.hasDebug || !catalog.debugKeys?.includes("__profileInteractionSuite")) {
      throw new Error("Viewer performance debug hooks are not ready on the target page.");
    }
    const observerSupport = await session.evaluate(installObserverExpression());
    const manifest = await discoverManifest(catalog, options.manifestPath, warnings);
    const browserMetricsBefore = metricsMap(await session.send("Performance.getMetrics"));
    const transitions = [];
    for (let cycle = 0; cycle < options.pageCycles; cycle += 1) {
      for (const requested of options.pages) {
        const transition = await session.evaluate(pageTransitionExpression(requested, options.timeoutMs), options.timeoutMs + 5000);
        if (transition?.error) throw new Error(`Could not measure page ${requested}: ${transition.error}`);
        transitions.push({ cycle: cycle + 1, ...transition });
      }
    }
    const interactions = await session.evaluate(interactionSuiteExpression(options), Math.max(options.timeoutMs, (options.warmup + options.iterations) * options.interactions.length * 3000));
    if (interactions?.error) throw new Error(`Interaction profiling failed: ${interactions.error}`);
    const observer = await session.evaluate(`(() => {
      const store = window.__viewerPerformanceAuditObserver;
      return store ? { startedAt: store.startedAt, support: store.support, longTasks: store.longTasks, layoutShifts: store.layoutShifts, events: store.events, errors: store.errors } : null;
    })()`);
    const browserMetricsAfter = metricsMap(await session.send("Performance.getMetrics"));
    const pageSummary = summarizePageTransitions(transitions);
    const budgets = budgetLedger(pageSummary, interactions.summary, observer);
    const report = {
      schemaVersion: 1,
      startedAt,
      finishedAt: "",
      target: { id: target.id, title: target.title, url: target.url },
      options: { ...options, outDir: path.relative(ROOT, options.outDir), manifestPath: options.manifestPath ? path.relative(ROOT, options.manifestPath) : "" },
      observerSupport,
      catalog,
      manifest: { source: manifest.source, pages: pageInventory(manifest.payload) },
      pageTransitions: transitions,
      pageSummary,
      interactions,
      observer,
      browserMetrics: { before: browserMetricsBefore, after: browserMetricsAfter, delta: metricDelta(browserMetricsBefore, browserMetricsAfter) },
      pipeline: pipelineDiagnosis(pageSummary, interactions.summary),
      budgets,
      warnings,
      errors: [...errors, ...(observer?.errors || []).map((entry) => ({ source: entry.type, message: entry.message }))],
    };
    report.finishedAt = new Date().toISOString();
    fs.mkdirSync(options.outDir, { recursive: true });
    const jsonPath = path.join(options.outDir, "viewer-performance-audit.json");
    fs.writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`);
    let markdownPath = "";
    if (!options.jsonOnly) {
      markdownPath = path.join(options.outDir, "viewer-performance-audit.md");
      fs.writeFileSync(markdownPath, buildMarkdown(report));
    }
    return { report, jsonPath, markdownPath };
  } finally {
    await session.close();
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (!options) return;
  const result = await run(options);
  console.log(`Viewer performance audit: ${result.report.budgets.every((entry) => entry.pass) ? "PASS" : "BUDGET EXCEEDED"}`);
  console.log(`JSON: ${path.relative(ROOT, result.jsonPath)}`);
  if (result.markdownPath) console.log(`Markdown: ${path.relative(ROOT, result.markdownPath)}`);
  for (const page of result.report.pageSummary) {
    console.log(`${page.pageName}: warm p95 ${page.warmP95TotalMs} ms, handler ${page.warmAvgHandlerMs} ms, reveal ${page.warmAvgRevealMs} ms`);
  }
  for (const interaction of result.report.interactions.summary || []) {
    console.log(`${interaction.kind}: p95 ${round(interaction.p95TotalEditToPresentMs)} ms, dominant ${interaction.dominantBucket?.name || "unknown"}`);
  }
  if (options.failOnBudget && result.report.budgets.some((entry) => !entry.pass)) process.exitCode = 1;
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.stack || error.message || String(error));
    process.exitCode = 1;
  });
}

module.exports = {
  budgetLedger,
  pageInventory,
  parseArgs,
  percentile,
  pipelineDiagnosis,
  summarizePageTransitions,
};
