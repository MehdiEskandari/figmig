import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import {
  createInspectorAppearanceFixture, materializeInspectorAppearanceRecords,
  INSPECTOR_APPEARANCE_FIXTURE_NAME, INSPECTOR_APPEARANCE_FIXTURE_MARKER,
} from './editor-react-inspector-appearance-capture.mjs';
import { decodedCornerRadiiValues } from '../apps/viewer_app/viewer-app/corner-smoothing-geometry.js';

const SESSION = 'figmig:editor-inspector-appearance-interactions:v1';
const OBSERVER = '__editorAppearanceInteractionsFixture';
const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
// Native corner edits regenerate the rectangle path in its existing box.
const CORNER_FIELDS = ['cornerRadius', 'cornerRadii', 'vectorViewWidth', 'vectorViewHeight', 'vectorPaths'];
export const INSPECTOR_APPEARANCE_SCRUB_PAINT_DIAGNOSTIC_FLAG = 'FIGMIG_EDITOR_INSPECTOR_APPEARANCE_SCRUB_PAINT_DIAGNOSTICS';
export const INSPECTOR_APPEARANCE_INTERACTIONS_LIMITS = Object.freeze([
  'Chromium CDP composition tests browser composition events, not an operating-system IME candidate window or language engine.',
  'CDP composition cancellation can emit compositionend with isTrusted:false. Its occurrence, data and ended state are protocol evidence only; its observed trust is recorded separately. Pointer, input and keyboard evidence must remain trusted.',
  'Trusted touch cancellation tests the actual range pointercancel route; it is not physical touchscreen hardware coverage.',
  'Scrub trials observe actual trusted movement, modifiers and native results; they do not measure hardware pointer latency or every speed tier.',
  'Live document observation is private bootstrap instrumentation; unchanged local records are compared through complete persisted records.',
  'Screenshots and settled records are correctness evidence, not exact input-to-display timings or all renderer-plane parity.',
]);
export const createInspectorAppearanceInteractionsFixture = () => createInspectorAppearanceFixture();

export function inspectorAppearanceInteractionsUrl(href) {
  const url = new URL(href);
  assert.equal(url.protocol, 'http:');
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'Appearance interactions require loopback');
  assert.equal(url.username, ''); assert.equal(url.password, ''); assert.equal(url.pathname, '/design/');
  assert.deepEqual(url.searchParams.getAll('audit'), ['1']);
  assert.equal(url.searchParams.getAll('manifest').length, 1);
  assert.ok(['/fixture.json', '/inspector-appearance-interactions-fixture.json'].includes(url.searchParams.get('manifest')));
  for (const key of ['doc', 'branch-id', 'version-id', 'share', 'prototype-flow-session', 'prototype-flow-session-mode']) {
    assert.equal(url.searchParams.has(key), false, `Unexpected ${key}`);
  }
  return url;
}
export async function assertInspectorAppearanceInteractionsFixture(page) {
  assert.ok(process.env.FIGMIG_EDITOR_INSPECTOR_APPEARANCE_INTERACTIONS === '1'
    || process.env.FIGMIG_EDITOR_FOCUS_CHECK === 'inspector-appearance-interactions', 'Enable private Appearance interactions explicitly');
  const url = inspectorAppearanceInteractionsUrl(page.url());
  const response = await page.request.get(new URL(url.searchParams.get('manifest'), url).href);
  assert.ok(response.ok(), 'Private interaction manifest must load');
  const fixture = await response.json();
  assert.deepEqual(fixture, createInspectorAppearanceInteractionsFixture(), 'Exact private fixture equality is required before storage access');
  return { url, fixture };
}

/** Read-only fixture instrumentation, installed before bootstrap. The loader keeps
 * the native node array. We verify that observation follows real UI commits and
 * history by comparing it to independently materialized persisted records.
 * No listeners cancel events; no payload, product store or command is modified. */
export function installInspectorAppearanceInteractionsObserver(config) {
  const key = '__editorAppearanceInteractionsFixture';
  const allowed = () => {
    const url = new URL(location.href);
    return url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
      && !url.username && !url.password && url.pathname === '/design/'
      && JSON.stringify(url.searchParams.getAll('audit')) === '["1"]'
      && url.searchParams.getAll('manifest').length === 1
      && ['/fixture.json', '/inspector-appearance-interactions-fixture.json'].includes(url.searchParams.get('manifest'))
      && !['doc', 'branch-id', 'version-id', 'share', 'prototype-flow-session', 'prototype-flow-session-mode'].some(value => url.searchParams.has(value))
      && config.marker === 'editor-inspector-appearance-v1' && config.fixtureName === 'Inspector Appearance migration fixture'
      && config.sessionKey === 'figmig:editor-inspector-appearance-interactions:v1'
      && sessionStorage.getItem(config.sessionKey) === config.marker;
  };
  if (!allowed() || window[key]) return;
  const descriptor = Object.getOwnPropertyDescriptor(window, 'FigmaViewerApp');
  if (descriptor && (!descriptor.configurable || descriptor.get || descriptor.set)) throw Error('Unsupported private bootstrap observer descriptor');
  const scope = location.origin + location.pathname + '?' + new URL(location.href).searchParams.get('manifest');
  const actor = () => { const a = window.FigmaViewerSessionAccess || {}; return JSON.stringify([a.userId, a.actorId, a.documentId, a.mode, a.canEdit, a.readOnly]); };
  let app = window.FigmaViewerApp, original, wrapped, nodes = null, actorKey = null, generation = 0, disposed = false;
  let events = [], overflow = false;
  const assertCurrent = () => {
    const url = new URL(location.href);
    if (disposed || !allowed() || scope !== location.origin + location.pathname + '?' + url.searchParams.get('manifest')) throw Error('Appearance observer scope retired');
    if (window.FigmaViewerRuntime?.getStateSnapshot?.().pageId !== 'page-1') throw Error('Appearance observer page retired');
    if (actorKey === null) actorKey = actor(); else if (actorKey !== actor()) throw Error('Appearance observer actor or permission retired');
  };
  const observe = event => {
    if (!allowed() || disposed) return;
    const element = event.target?.closest?.('[data-inspector-appearance-scrub], [data-inspector-appearance-focus], [data-inspector-appearance-popup]');
    if (!element) return;
    if (events.length >= 512) { overflow = true; return; }
    events.push({ type: event.type, trusted: event.isTrusted === true, timeStamp: event.timeStamp,
      target: element.getAttribute('data-inspector-appearance-focus') || element.getAttribute('data-inspector-appearance-scrub') || element.getAttribute('data-inspector-appearance-popup'),
      label: element.getAttribute('aria-label'), key: event.key, data: typeof event.data === 'string' ? event.data.slice(0, 120) : undefined,
      inputType: event.inputType, composing: event.isComposing === true, pointerId: event.pointerId, pointerType: event.pointerType,
      movementX: event.movementX, clientX: event.clientX, clientY: event.clientY,
      shift: event.shiftKey === true, alt: event.altKey === true,
      pointerLocked: !!document.pointerLockElement, value: typeof element.value === 'string' ? element.value.slice(0, 120) : undefined });
  };
  const eventTypes = ['pointerdown', 'pointermove', 'mousemove', 'pointerup', 'pointercancel', 'keydown', 'input', 'compositionstart', 'compositionupdate', 'compositionend'];
  eventTypes.forEach(type => document.addEventListener(type, observe, true));
  const attach = value => {
    if (app?.bootstrapViewer === wrapped && wrapped) app.bootstrapViewer = original;
    app = value;
    if (!value || typeof value.bootstrapViewer !== 'function') return;
    original = value.bootstrapViewer;
    const ownOriginal = original;
    wrapped = function (...args) {
      nodes = null; actorKey = null; generation++;
      const payload = args[0], context = args[1] || {};
      if (allowed() && payload?.sourceFile === config.fixtureName && payload?.meta?.migration_fixture === config.marker
        && Array.isArray(payload.nodes) && !context.documentId && !context.doc && context.surface !== 'prototype') nodes = payload.nodes;
      return ownOriginal.apply(this, args);
    };
    value.bootstrapViewer = wrapped;
  };
  Object.defineProperty(window, 'FigmaViewerApp', { configurable: true, enumerable: descriptor?.enumerable ?? true, get: () => app, set: attach });
  if (app) attach(app);
  window[key] = Object.freeze({
    read() {
      assertCurrent();
      const ids = new Set(config.nodeIds);
      if (!nodes || nodes.length !== ids.size || nodes.some(node => node.pageId !== 'page-1' || !ids.delete(node.id)) || ids.size) throw Error('Appearance observed records escaped the private fixture');
      return { generation, nodes: JSON.parse(JSON.stringify(nodes)) };
    },
    drain() { assertCurrent(); if (overflow) throw Error('Appearance trusted-event evidence overflow'); const result = events; events = []; return result; },
    dispose() {
      if (disposed) return;
      disposed = true; nodes = null; events = [];
      eventTypes.forEach(type => document.removeEventListener(type, observe, true));
      if (app?.bootstrapViewer === wrapped) app.bootstrapViewer = original;
      Object.defineProperty(window, 'FigmaViewerApp', descriptor ? { ...descriptor, value: app } : { configurable: true, enumerable: true, writable: true, value: app });
    },
  });
}

export function assertAppearanceTrustedEvents(events, expected, label) {
  assert.ok(Array.isArray(events), `${label}: event evidence is required`);
  for (const requirement of expected) {
    assert.ok(events.some(event => event.trusted === true && Object.entries(requirement).every(([key, value]) => event[key] === value)),
      `${label}: missing trusted ${JSON.stringify(requirement)}; observed ${JSON.stringify(events).slice(0, 6000)}`);
  }
}
export function assertAppearanceProtocolCompositionEnd(events, data, label) {
  const ends = events.filter(event => event.type === 'compositionend');
  assert.equal(ends.length, 1, `${label}: exactly one protocol composition end is required`);
  const end = ends[0];
  assert.equal(end.target, 'field:cornerRadius', `${label}: composition end belongs to the edited numeric field`);
  assert.equal(end.data, data, `${label}: protocol composition end data`);
  assert.equal(end.composing, false, `${label}: protocol composition ended`);
  assert.equal(typeof end.trusted, 'boolean', `${label}: observed composition end trust must be recorded`);
  return { ...end, qualification: 'CDP protocol observation only; not trusted user-event or operating-system IME proof' };
}
export function assertAppearanceInteractionFootprint(before, after, id, keys) {
  assert.equal(after.documents.size, before.documents.size, 'Interaction cannot add/remove document records');
  assert.deepEqual(after.locals, before.locals, 'Document Appearance interaction preserves all local records');
  const allowed = new Set(keys);
  for (const [key, record] of before.documents) {
    const next = after.documents.get(key);
    assert.ok(next, `Missing document record ${key}`);
    if (key !== id) assert.deepEqual(next, record, `Unrelated record ${key} changed`);
    else for (const property of new Set([...Object.keys(record), ...Object.keys(next)])) {
      if (!allowed.has(property)) assert.deepEqual(next[property], record[property], `Unowned ${key}.${property} changed`);
    }
  }
}

export async function assertInspectorAppearanceCanvasFocused(page, label) {
  const focus = await page.evaluate(() => {
    const targets = document.querySelectorAll('.viewer-canvas-focus-target[role="application"]');
    return { count: targets.length, focused: targets.length === 1 && document.activeElement === targets[0],
      activeTag: document.activeElement?.tagName, activeId: document.activeElement?.id,
      activeLabel: document.activeElement?.getAttribute('aria-label') };
  });
  assert.equal(focus.count, 1, `${label}: one native canvas application target`);
  assert.equal(focus.focused, true, `${label}: numeric terminal must focus the native canvas application; observed ${JSON.stringify(focus)}`);
}

/** This function only reads existing public audit surfaces and the guarded
 * private observer. It never publishes an audit, draws, changes a context, or
 * resolves a gesture. Source-only debug fields remain unavailable in release. */
export function readInspectorAppearanceScrubPaintDiagnostic() {
  const observer = window.__editorAppearanceInteractionsFixture;
  if (!observer) throw Error('Scrub paint observation requires the private fixture observer');
  const observed = observer.read(); // Revalidates exact URL/marker/page/actor/record identities.
  const runtime = window.FigmaViewerRuntime?.getStateSnapshot?.();
  if (runtime?.pageId !== 'page-1' || runtime.selectedId !== 'appearance-a') throw Error('Scrub paint observation left its selected private target');
  const sampledAt = performance.now();
  const clone = value => value == null ? value : JSON.parse(JSON.stringify(value));
  const read = (owner, name) => {
    if (typeof owner?.[name] !== 'function') return { available: false, reason: 'Not exposed by this build' };
    try { return { available: true, value: clone(owner[name]()) }; }
    catch (error) { return { available: true, error: String(error) }; }
  };
  const debug = window.__figmaViewerDebug;
  const preview = debug?.state?.inspectorMutationPreview;
  const previewFields = ['nodeId', 'pageId', 'kind', 'source', 'interactionId', 'appearanceProperty', 'startedAt', 'contentRevision', 'overlayReady', 'requiresDocumentRaster'];
  const nativePreview = debug?.state ? { available: true, active: !!preview,
    value: preview ? Object.fromEntries(previewFields.map(key => [key, preview[key] ?? null])) : null,
    releaseFrames: debug.state.inspectorMutationPreviewReleaseFrames ?? null,
    legacyNumericScrubActive: debug.state.numericScrub?.active === true,
  } : { available: false, reason: 'Native preview state is source-only; absence is not an inactive preview' };
  const selected = read(debug, 'selectedNode');
  const nativeSelected = selected.available && !selected.error ? { available: true,
    value: selected.value ? Object.fromEntries(['id', 'pageId', 'cornerRadius', 'cornerRadii', 'cornerSmoothing', 'opacity', 'fills', 'blendMode', 'vectorViewWidth', 'vectorViewHeight', 'vectorPaths'].map(key => [key, selected.value[key] ?? null])) : null,
  } : selected;
  const beacon = document.getElementById('viewer-performance-audit-snapshot');
  let audit = { available: false, reason: 'No existing audit beacon; production disables its publisher' };
  if (beacon) {
    const text = beacon.textContent || '', updatedAt = Number(beacon.dataset.updatedAt);
    audit = { available: true, bytes: text.length, updatedAt: Number.isFinite(updatedAt) ? updatedAt : null,
      ageMs: Number.isFinite(updatedAt) ? sampledAt - updatedAt : null, publishCount: beacon.dataset.publishCount ?? null };
    if (text.length > 262144) audit.error = 'Bounded private audit exceeds 256 KiB; content not read';
    else try {
      const data = JSON.parse(text);
      audit.value = Object.fromEntries(['pageId', 'viewport', 'selection', 'mutationPreview', 'raster', 'partialGpu', 'tiles', 'transform', 'domPipeline', 'inspectorPipeline'].map(key => [key, data[key] ?? null]));
      audit.gpuOwnership = data.gpuText ? { baseHostProfile: data.gpuText.baseHostProfile,
        baseRenderOrder: data.gpuText.baseRenderOrder, documentVisualReady: data.gpuText.documentVisualReady,
        documentPartialVisualReady: data.gpuText.documentPartialVisualReady } : null;
    } catch (error) { audit.error = String(error); }
  }
  const describe = node => {
    const rect = node.getBoundingClientRect(), style = getComputedStyle(node);
    let visible = rect.width > 0 && rect.height > 0 && rect.right > 0 && rect.bottom > 0 && rect.left < innerWidth && rect.top < innerHeight;
    for (let ancestor = node; ancestor && visible; ancestor = ancestor.parentElement) {
      const current = getComputedStyle(ancestor);
      if (current.display === 'none' || ['hidden', 'collapse'].includes(current.visibility) || Number(current.opacity) === 0) visible = false;
    }
    return { id: node.id, tag: node.tagName, class: node.getAttribute('class'), nodeId: node.getAttribute('data-node-id'),
      engineRuntime: node.getAttribute('data-engine-runtime'), visible,
      bounds: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
      bitmap: node.tagName === 'CANVAS' ? { width: node.width, height: node.height } : null,
      style: Object.fromEntries(['display', 'visibility', 'opacity', 'zIndex', 'transform', 'backgroundColor', 'mixBlendMode', 'colorInterpolation'].map(key => [key, style[key]])) };
  };
  const previewSelector = '.document-node-preview-source-cover--interactive-inspector,.document-node-preview-root--position-branch,.document-node-preview-root--interactive-inspector,.painted-box-node--interactive-inspector,.vector-overlay-node--interactive-inspector,.text-overlay-node--interactive-inspector,.document-node-raster-preview--interactive-inspector,.document-node-canvas-preview--interactive-inspector';
  const previewElements = [...document.querySelectorAll(previewSelector)];
  const markers = [...document.querySelectorAll('[data-engine-runtime]')];
  const layers = ['scene-gpu-layer', 'scene-document-layer', 'scene-gpu-overlay-layer', 'scene-gpu-chrome-layer', 'scene-stage-content', 'document-selection-frame']
    .map(id => document.getElementById(id)).filter(Boolean);
  return { sampledAt, timeOrigin: performance.timeOrigin, devicePixelRatio, runtime, observerGeneration: observed.generation,
    liveDocumentRecords: observed.nodes, selectedRecord: observed.nodes.find(node => node.id === 'appearance-a'), nativeSelected, nativePreview,
    audit, tileStatus: read(debug, '__tileStatus'), rasterStatus: read(debug, 'sceneDocumentRasterState'),
    inspectorPipeline: read(window.FigmaViewerApp, 'getInspectorPipelineAuditSnapshot'),
    activeElement: document.activeElement ? { tag: document.activeElement.tagName, id: document.activeElement.id,
      label: document.activeElement.getAttribute('aria-label') } : null,
    engineMarkers: markers.slice(0, 8).map(describe), engineMarkerCount: markers.length,
    layers: layers.map(describe), previewElementCount: previewElements.length,
    previewElements: previewElements.slice(0, 16).map(node => ({ ...describe(node),
      markup: node.outerHTML.slice(0, 8192), markupTruncated: node.outerHTML.length > 8192 })),
  };
}

export function createInspectorAppearanceScrubPaintDiagnostics(options) {
  if (options.enabled !== true) return null;
  const { page, shot, emitArtifact } = options;
  assert.equal(typeof emitArtifact, 'function', 'Opt-in paint diagnostics require the private artifact emitter');
  const report = { schemaVersion: 1, fixture: INSPECTOR_APPEARANCE_FIXTURE_MARKER,
    qualification: 'Read-only diagnostic observations add timing overhead. Screenshots are captured intervals, not exact input-to-display timestamps. Two-RAF/delayed recovery does not excuse an earlier mismatch. Source-only audits may be unavailable or stale; no publication or render is requested.',
    originalCapture: 'appearance-interaction-scrub-normal.png', samples: [] };
  const sample = async (label, details = {}) => {
    assert.ok(['movement-1', 'movement-3', 'movement-12', 'pointer-up', 'two-frames', 'delayed'].includes(label));
    const value = { label, ...details, ...await page.evaluate(readInspectorAppearanceScrubPaintDiagnostic) };
    report.samples.push(value); return value;
  };
  const frame = async label => {
    assert.ok(['pointer-up', 'two-frames', 'delayed'].includes(label));
    const value = await sample(label, { pointerHeld: false });
    const name = `inspection/appearance-normal-scrub-${label}`;
    await shot(name);
    value.screenshot = `${name}.png`;
    value.screenshotCompletedAt = await page.evaluate(() => performance.now());
  };
  return Object.freeze({ sample, frame,
    async subsequentFrames() {
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await frame('two-frames');
      await page.waitForTimeout(500); await frame('delayed');
    },
    async finish(status) { await emitArtifact('appearance-normal-scrub-paint-diagnostics.json', JSON.stringify({ ...report, status }, null, 2)); },
  });
}

export async function captureInspectorAppearanceInteractions({ page, checks, shot, emitArtifact }) {
  const { url, fixture } = await assertInspectorAppearanceInteractionsFixture(page);
  const scrubPaint = createInspectorAppearanceScrubPaintDiagnostics({ enabled: process.env[INSPECTOR_APPEARANCE_SCRUB_PAINT_DIAGNOSTIC_FLAG] === '1', page, shot, emitArtifact });
  const originalUrl = url.href, manifestUrl = new URL(url.searchParams.get('manifest'), url).href;
  const saved = await page.evaluate(() => ({ local: Object.entries(localStorage), session: Object.entries(sessionStorage) }));
  const evidence = { fixture: INSPECTOR_APPEARANCE_FIXTURE_MARKER, status: 'running', limits: INSPECTOR_APPEARANCE_INTERACTIONS_LIMITS, trials: [], cleanup: [] };
  let phase = 'setup', failure;
  const root = page.locator('[data-design-section="appearance"][data-inspector-appearance="react"]');
  const row = id => page.locator(`#sidebar-panel .layer-row[data-node-id="${id}"]`);
  const field = label => root.locator(`input[aria-label="${label}"]`);
  const state = () => page.evaluate(() => window.FigmaViewerRuntime.getStateSnapshot());
  const live = async () => new Map((await page.evaluate(key => window[key].read(), OBSERVER)).nodes.map(node => [node.id, node]));
  const scene = () => page.evaluate(name => [localStorage, sessionStorage].flatMap(storage => Object.keys(storage)
    .filter(key => key.startsWith('figma-viewer:local-scene:')).map(key => { try { return JSON.parse(storage.getItem(key)); } catch { return null; } }))
    .filter(value => value?.fileName === name).sort((a, b) => b.updatedAt - a.updatedAt)[0] || null, INSPECTOR_APPEARANCE_FIXTURE_NAME);
  const records = async () => materializeInspectorAppearanceRecords(fixture, await scene());
  const settle = async () => {
    await page.waitForFunction(() => {
      if (document.body.classList.contains('viewer-loading-error')) throw Error(document.getElementById('viewer-loading-error')?.textContent || 'Fixture bootstrap failed');
      const viewport = document.getElementById('viewport');
      return document.body.classList.contains('viewer-ready') && !!window.FigmaViewerRuntime && viewport
        && viewport.getAttribute('aria-busy') !== 'true' && !viewport.classList.contains('is-page-switch-settling');
    }, null, { timeout: 45000 });
    await page.evaluate(async () => { await document.fonts.ready; await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
  };
  const eventually = async (read, accept, label) => {
    const deadline = Date.now() + 15000; let value;
    do { value = await read(); if (accept(value)) return value; await page.waitForTimeout(50); } while (Date.now() < deadline);
    assert.fail(`${label}: ${JSON.stringify(value, (_key, v) => v instanceof Map ? [...v] : v).slice(0, 8000)}`);
  };
  const equalRecords = async (expected, label) => {
    await eventually(records, value => isDeepStrictEqual(value, expected), `${label}: complete durable records`);
    await eventually(live, value => isDeepStrictEqual(value, expected.documents), `${label}: observed live documents`);
  };
  const drain = () => page.evaluate(key => window[key].drain(), OBSERVER);
  const eventProof = async (name, required, details = {}, compositionEndData) => {
    const events = await drain();
    const trial = { name, ...details, events };
    evidence.trials.push(trial);
    assertAppearanceTrustedEvents(events, required, name);
    if (compositionEndData !== undefined) trial.compositionEnd = assertAppearanceProtocolCompositionEnd(events, compositionEndData, name);
  };
  const capture = async name => { phase = name; await settle(); await shot(name); };
  const select = async id => {
    await row(id).locator('.layer-name').click(); await settle();
    assert.equal((await state()).selectedId, id); assert.equal(await root.count(), 1);
  };
  const history = async redo => {
    await page.locator('.viewer-canvas-focus-target[role="application"]').focus();
    await page.keyboard.press(`${modifier}+${redo ? 'Shift+' : ''}z`); await settle();
  };
  const edit = async (label, value) => { await field(label).click(); await field(label).fill(String(value)); await field(label).press('Enter'); await settle(); };
  const radius = node => Object.values(decodedCornerRadiiValues(node));
  const uniform = (node, value) => radius(node).every(item => item === value);
  const roundTrip = async (name, id, keys, invoke, accept) => {
    phase = name; const before = await records(); await equalRecords(before, `${name} start`); await drain();
    await invoke(before); await settle();
    const after = await eventually(records, value => accept(value.documents.get(id)), `${name} accepted record`);
    assert.notDeepEqual(after, before, `${name}: real edit required`);
    assertAppearanceInteractionFootprint(before, after, id, keys);
    await equalRecords(after, `${name} acknowledged observer/persistence identity`); await capture(name);
    if (scrubPaint && name === 'appearance-interaction-scrub-normal') await scrubPaint.subsequentFrames();
    await history(false); await equalRecords(before, `${name} single Undo`);
    await history(true); await equalRecords(after, `${name} single Redo`);
    await history(false); await equalRecords(before, `${name} cleanup Undo`);
    checks.push(`${name}: trusted UI action, complete document/local footprint, exact one Undo/Redo and cleanup Undo`);
    return after;
  };
  // An actual Opacity edit is the previous history entry. A canceled operation
  // must not occupy a hidden extra step: the very next Undo must undo Opacity.
  const cancellationTrial = async (name, invoke) => roundTrip(name, 'appearance-a', ['opacity'], async () => {
    await edit('Opacity', 80); const before = await eventually(records, value => value.documents.get('appearance-a').opacity === 0.8, 'Cancellation sentinel opacity');
    await equalRecords(before, 'Cancellation sentinel live'); await drain();
    await invoke(before); await equalRecords(before, `${name} restores all records`);
    assert.equal((await state()).selectedId, 'appearance-a', 'Field cancellation preserves selection');
  }, node => node.opacity === 0.8);

  try {
    await page.addInitScript(installInspectorAppearanceInteractionsObserver, { marker: INSPECTOR_APPEARANCE_FIXTURE_MARKER,
      fixtureName: INSPECTOR_APPEARANCE_FIXTURE_NAME, sessionKey: SESSION, nodeIds: fixture.nodes.map(node => node.id) });
    await page.goto(manifestUrl);
    await page.evaluate(({ key, marker }) => { localStorage.clear(); sessionStorage.clear(); sessionStorage.setItem(key, marker); }, { key: SESSION, marker: INSPECTOR_APPEARANCE_FIXTURE_MARKER });
    const privateUrl = new URL(url); privateUrl.searchParams.delete('restore-local-scene'); privateUrl.hash = 'page=page-1';
    await page.goto(privateUrl.href); await settle();
    if (await row('appearance-frame').getAttribute('aria-expanded') !== 'true') await row('appearance-frame').locator('[data-toggle-id]').click();
    await select('appearance-a'); await equalRecords(await records(), 'Bootstrap observer provenance');

    const scrubValues = {};
    for (const mode of ['normal', 'Shift', 'Alt']) {
      const name = `appearance-interaction-scrub-${mode.toLowerCase()}`;
      const after = await roundTrip(name, 'appearance-a', CORNER_FIELDS, async before => {
        const target = root.locator('[data-inspector-appearance-scrub="cornerRadius"]');
        await target.scrollIntoViewIfNeeded(); const box = await target.boundingBox(); assert.ok(box && box.width && box.height);
        if (mode !== 'normal') await page.keyboard.down(mode);
        try {
          await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await drain();
          await page.mouse.down(); await settle();
          for (let delta = 1; delta <= 12; delta++) {
            await page.mouse.move(box.x + box.width / 2 + delta, box.y + box.height / 2);
            if (scrubPaint && mode === 'normal' && [1, 3, 12].includes(delta)) await scrubPaint.sample(`movement-${delta}`, { pointerHeld: true, requestedDeltaPx: delta });
            await page.waitForTimeout(20);
          }
          await eventually(live, value => !isDeepStrictEqual(value.get('appearance-a'), before.documents.get('appearance-a')), `${mode} actual live scrub preview`);
          await page.mouse.up();
          if (scrubPaint && mode === 'normal') await scrubPaint.frame('pointer-up');
          await settle();
        } finally { await page.mouse.up(); if (mode !== 'normal') await page.keyboard.up(mode); }
        await eventProof(name, [{ type: 'pointerdown', pointerType: 'mouse' }, { type: 'pointerup', pointerType: 'mouse' },
          { type: 'pointermove', pointerType: 'mouse', shift: mode === 'Shift', alt: mode === 'Alt' }], { requestedDistancePx: 12, modifier: mode });
      }, node => radius(node).every(value => value > 4));
      scrubValues[mode] = radius(after.documents.get('appearance-a'))[0];
    }
    assert.ok(scrubValues.Shift > scrubValues.normal && scrubValues.normal > scrubValues.Alt && scrubValues.Alt > 4,
      `Real coarse/normal/fine scrubs must have ordered effects: ${JSON.stringify(scrubValues)}`);
    evidence.scrubValues = scrubValues;

    await roundTrip('appearance-interaction-expression', 'appearance-a', CORNER_FIELDS, async () => {
      await field('Corner radius').click(); await field('Corner radius').fill('2 + 3 * 4');
      await eventually(live, value => uniform(value.get('appearance-a'), 14), 'Expression previews native radius14');
      await field('Corner radius').press('Enter'); await settle();
      await assertInspectorAppearanceCanvasFocused(page, 'Expression Enter');
      await eventProof('expression', [{ type: 'input', target: 'field:cornerRadius' }, { type: 'keydown', key: 'Enter' }]);
    }, node => uniform(node, 14));

    await cancellationTrial('appearance-interaction-invalid-and-escape', async before => {
      for (const invalid of ['10 / 0', '12oops', '2 +']) {
        await field('Corner radius').click(); await field('Corner radius').fill(invalid); await settle();
        assert.equal(await field('Corner radius').inputValue(), invalid);
        assert.deepEqual(await live(), before.documents, `Invalid ${invalid} never enters native records`);
        await field('Corner radius').press('Enter'); await equalRecords(before, `Invalid ${invalid} terminal cancels`);
        assert.equal(await field('Corner radius').inputValue(), '4');
        await assertInspectorAppearanceCanvasFocused(page, `Invalid ${invalid} Enter`);
      }
      await field('Corner radius').click(); await field('Corner radius').fill('17');
      await eventually(live, value => uniform(value.get('appearance-a'), 17), 'Real draft radius17');
      await field('Corner radius').press('Escape'); await equalRecords(before, 'Escape rolls back real preview');
      await assertInspectorAppearanceCanvasFocused(page, 'Valid draft Escape');
      await eventProof('invalid-and-escape', [{ type: 'input', target: 'field:cornerRadius' }, { type: 'keydown', key: 'Escape' }]);
    });

    const ime = await page.context().newCDPSession(page);
    try {
      await cancellationTrial('appearance-interaction-composition-cancel', async before => {
        await field('Corner radius').click();
        await ime.send('Input.imeSetComposition', { text: '18', selectionStart: 2, selectionEnd: 2, replacementStart: 0, replacementEnd: 1 });
        await settle(); assert.equal(await field('Corner radius').inputValue(), '18');
        assert.deepEqual(await live(), before.documents, 'In-progress composition never previews native radius');
        await page.keyboard.press('Enter'); await settle();
        assert.deepEqual(await live(), before.documents, 'Enter during active composition never commits/finishes the numeric edit');
        assert.equal(await field('Corner radius').evaluate(element => element === document.activeElement), true);
        await ime.send('Input.imeSetComposition', { text: '', selectionStart: 0, selectionEnd: 0 });
        await field('Corner radius').press('Escape'); await settle();
        await assertInspectorAppearanceCanvasFocused(page, 'Ended composition Escape');
        await eventProof('composition-cancel', [{ type: 'compositionstart' }, { type: 'compositionupdate', data: '18' },
          { type: 'input', composing: true }, { type: 'keydown', key: 'Enter', composing: true }, { type: 'keydown', key: 'Escape' }], { protocol: 'Chromium Input.imeSetComposition; not OS IME' }, '');
      });
      await roundTrip('appearance-interaction-composition-commit', 'appearance-a', CORNER_FIELDS, async before => {
        await field('Corner radius').click();
        await ime.send('Input.imeSetComposition', { text: '18', selectionStart: 2, selectionEnd: 2, replacementStart: 0, replacementEnd: 1 });
        await settle(); assert.deepEqual(await live(), before.documents);
        await ime.send('Input.insertText', { text: '18' });
        await eventually(live, value => uniform(value.get('appearance-a'), 18), 'Ended composition previews native radius18');
        await field('Corner radius').press('Enter');
        await eventProof('composition-commit', [{ type: 'compositionstart' }, { type: 'compositionupdate', data: '18' },
          { type: 'input', composing: true }, { type: 'keydown', key: 'Enter', composing: false }], { protocol: 'Chromium composition commit; not OS IME' }, '18');
      }, node => uniform(node, 18));
    } finally { await ime.send('Input.imeSetComposition', { text: '', selectionStart: 0, selectionEnd: 0 }).catch(() => {}); await ime.detach(); }

    await cancellationTrial('appearance-interaction-smoothing-pointer-cancel', async before => {
      const corners = root.getByRole('button', { name: 'Individual corners', exact: true });
      if (await corners.getAttribute('aria-expanded') !== 'true') await corners.click();
      await root.getByRole('button', { name: 'Corner smoothing', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: 'Corner smoothing', exact: true }); await dialog.waitFor();
      const range = dialog.locator('input[type="range"][aria-label="Corner smoothing"]');
      const box = await range.boundingBox(); assert.ok(box && box.width > 50);
      assert.equal(await page.evaluate(() => navigator.maxTouchPoints), 0, 'Trusted cancellation requires the runner’s non-touch desktop context');
      const touch = await page.context().newCDPSession(page);
      try {
        await touch.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
        const point = { x: box.x + box.width * 0.65, y: box.y + box.height / 2, id: 1 };
        await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
        await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...point, x: point.x + 4 }] });
        await eventually(live, value => Number(value.get('appearance-a').cornerSmoothing) > 0, 'Trusted range gesture changes real native smoothing');
        await shot('appearance-interaction-smoothing-pointer-preview');
        await touch.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
        await equalRecords(before, 'Trusted pointercancel restores full native and durable records');
        assert.equal(await range.inputValue(), '0');
        await eventProof('smoothing-pointer-cancel', [{ type: 'pointerdown', pointerType: 'touch' }, { type: 'input', label: 'Corner smoothing' }, { type: 'pointercancel', pointerType: 'touch' }]);
      } finally {
        await touch.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] }).catch(() => {});
        await touch.send('Emulation.setTouchEmulationEnabled', { enabled: false }); await touch.detach();
      }
      await dialog.getByRole('button', { name: 'Close', exact: true }).click(); await dialog.waitFor({ state: 'hidden' });
    });

    await select('appearance-fractional');
    const trigger = root.locator('.design-appearance-blend-field-control[role="listbox"][aria-label="Blend mode"]');
    const menu = page.locator('.design-appearance-blend-select-menu[role="listbox"]');
    const focusedOption = () => page.evaluate(() => document.activeElement?.getAttribute('role') === 'option' ? document.activeElement.getAttribute('aria-label') : null);
    for (const key of ['Enter', 'Space', 'ArrowDown']) {
      phase = `applied Blend keyboard ${key}`; const before = await records(); await drain();
      await trigger.focus(); await page.keyboard.press(key); await menu.waitFor();
      await eventually(focusedOption, value => value === 'Multiply', 'Keyboard-open focuses applied Multiply');
      await page.keyboard.press('ArrowDown'); await eventually(focusedOption, value => value === 'Plus darker', 'ArrowDown focuses next Blend option');
      await equalRecords(before, 'Keyboard navigation does not commit a mode');
      await capture(`appearance-interaction-blend-${key.toLowerCase()}-navigation`);
      await page.keyboard.press('Escape'); await menu.waitFor({ state: 'hidden' });
      assert.equal(await trigger.evaluate(element => element === document.activeElement), true, 'Escape restores applied Blend trigger focus');
      await equalRecords(before, 'Blend Escape preserves all records');
      assert.equal((await state()).selectedId, 'appearance-fractional');
      await eventProof(`blend-open-${key}`, [{ type: 'keydown', key: key === 'Space' ? ' ' : key }, { type: 'keydown', key: 'ArrowDown' }, { type: 'keydown', key: 'Escape' }]);
    }
    checks.push('Applied Blend Enter/Space/ArrowDown opening, focused option navigation and Escape use actual keyboard routes and preserve all records/selection');
    for (const key of ['Enter', 'Space']) {
      await roundTrip(`appearance-interaction-blend-${key.toLowerCase()}-commit`, 'appearance-fractional', ['blendMode', 'blendModeApplied'], async () => {
        await trigger.focus(); await page.keyboard.press('Enter'); await menu.waitFor();
        await page.keyboard.press('Home'); await eventually(focusedOption, value => value === 'Pass through', 'Home focuses first Blend choice');
        await page.keyboard.press('ArrowDown'); await eventually(focusedOption, value => value === 'Normal', 'ArrowDown focuses explicit Normal');
        await page.keyboard.press(key); await menu.waitFor({ state: 'hidden' });
        await eventProof(`blend-commit-${key}`, [{ type: 'keydown', key: 'Home' }, { type: 'keydown', key: key === 'Space' ? ' ' : key }]);
      }, node => node.blendMode === 'NORMAL' && node.blendModeApplied === true);
    }
    evidence.status = 'passed';
  } catch (error) {
    failure = new Error(`[${phase}] ${error?.stack || error}`, { cause: error }); evidence.status = 'failed'; evidence.failure = failure.message;
    try { evidence.failureState = { runtime: await state(), live: [...await live()], records: await records(), events: await drain() }; } catch (diagnostic) { evidence.diagnosticError = String(diagnostic); }
    console.error('Appearance interactions failure', failure.message);
    try { await shot('appearance-interactions-failure'); } catch { /* retain original failure */ }
  } finally {
    const cleanupErrors = [], clean = async (name, run) => {
      try { await run(); evidence.cleanup.push({ name, ok: true }); }
      catch (error) { evidence.cleanup.push({ name, ok: false, error: String(error) }); cleanupErrors.push(error); }
    };
    await clean('release pointer', () => page.mouse.up());
    await clean('release modifiers', async () => { for (const key of ['Shift', 'Alt', 'Meta', 'Control']) await page.keyboard.up(key); });
    await clean('retire read-only observer', () => page.evaluate(key => window[key]?.dispose(), OBSERVER));
    await clean('inert manifest before storage restore', () => page.goto(manifestUrl));
    await clean('restore storage', () => page.evaluate(({ local, session }) => { localStorage.clear(); sessionStorage.clear(); for (const [key, value] of local) localStorage.setItem(key, value); for (const [key, value] of session) sessionStorage.setItem(key, value); }, saved));
    await clean('restore URL', async () => { await page.goto(originalUrl); await settle(); });
    if (cleanupErrors.length) { failure = new AggregateError([failure, ...cleanupErrors].filter(Boolean), 'Appearance interaction capture or cleanup failed'); evidence.status = 'failed'; }
    const json = JSON.stringify(evidence, (_key, value) => value instanceof Map ? [...value] : value, 2);
    if (scrubPaint) {
      try { await scrubPaint.finish(evidence.status); }
      catch (error) { failure = new AggregateError([failure, error].filter(Boolean), 'Appearance paint diagnostic emission failed'); }
    }
    try { if (emitArtifact) await emitArtifact('appearance-interactions-evidence.json', json); else console.log('APPEARANCE_INTERACTIONS_EVIDENCE', json); }
    catch (error) { failure = new AggregateError([failure, error].filter(Boolean), 'Appearance evidence emission failed'); }
  }
  if (failure) throw failure;
  checks.push('Private Appearance interaction capture restores both storage areas and original URL; scoped observers and protocol resources are retired');
  for (const limit of INSPECTOR_APPEARANCE_INTERACTIONS_LIMITS) checks.push(`QUALIFIED Appearance interactions: ${limit}`);
}
