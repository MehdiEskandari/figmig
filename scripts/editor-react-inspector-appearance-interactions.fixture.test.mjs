import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import {
  createInspectorAppearanceInteractionsFixture, inspectorAppearanceInteractionsUrl,
  assertInspectorAppearanceInteractionsFixture, installInspectorAppearanceInteractionsObserver,
  assertAppearanceTrustedEvents, assertAppearanceProtocolCompositionEnd, assertAppearanceInteractionFootprint, assertInspectorAppearanceCanvasFocused, captureInspectorAppearanceInteractions,
  INSPECTOR_APPEARANCE_INTERACTIONS_LIMITS, readInspectorAppearanceScrubPaintDiagnostic, createInspectorAppearanceScrubPaintDiagnostics,
} from './editor-react-inspector-appearance-interactions.mjs';
import { createInspectorAppearanceFixture, materializeInspectorAppearanceRecords,
  INSPECTOR_APPEARANCE_FIXTURE_NAME, INSPECTOR_APPEARANCE_FIXTURE_MARKER } from './editor-react-inspector-appearance-capture.mjs';
import { normalizeUrlImportCoordinates } from '../apps/viewer_app/viewer-app/normalize-url-import.js';
import { mergeVariableLibraryCatalogs } from '../apps/viewer_app/viewer-app/variable-library-catalogs.js';
import { compactPersistedNodeRecord } from '../apps/viewer_app/viewer-app/persisted-node-delta.js';
import { APPEARANCE_BLEND_MODE_GROUPS } from '../apps/viewer_app/viewer-app/inspector-options-data.js';
import { createAppearanceTestPresentation, renderAppearanceSnapshot } from '../apps/viewer_app/inspector/inspector-appearance-react-test-support.mjs';

const href = 'http://127.0.0.1:8123/design/?manifest=/inspector-appearance-interactions-fixture.json&audit=1';
const sessionKey = 'figmig:editor-inspector-appearance-interactions:v1';
const observerKey = '__editorAppearanceInteractionsFixture';
const plain = value => JSON.parse(JSON.stringify(value));
const config = () => ({ fixtureName: INSPECTOR_APPEARANCE_FIXTURE_NAME, marker: INSPECTOR_APPEARANCE_FIXTURE_MARKER,
  sessionKey, nodeIds: createInspectorAppearanceFixture().nodes.map(node => node.id) });
const storage = pairs => {
  const values = new Map(pairs);
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value),
    clear: () => values.clear(), removeItem: key => values.delete(key), values };
};
function observer({ url = href, token = INSPECTOR_APPEARANCE_FIXTURE_MARKER, originalApp } = {}) {
  const location = new URL(url), sessionStorage = storage([[sessionKey, token]]), listeners = new Map();
  const window = { FigmaViewerRuntime: { getStateSnapshot: () => ({ pageId: 'page-1' }) },
    FigmaViewerSessionAccess: { userId: 'fixture', mode: 'edit', canEdit: true } };
  if (originalApp) window.FigmaViewerApp = originalApp;
  const document = { pointerLockElement: null,
    addEventListener: (type, listener, capture) => { assert.equal(capture, true); listeners.set(type, listener); },
    removeEventListener: (type, listener, capture) => { assert.equal(capture, true); assert.equal(listeners.get(type), listener); listeners.delete(type); } };
  const context = vm.createContext({ window, location, sessionStorage, document, URL });
  vm.runInContext(`(${installInspectorAppearanceInteractionsObserver.toString()})(${JSON.stringify(config())})`, context);
  return { window, location, sessionStorage, listeners, document, api: window[observerKey], read: () => plain(window[observerKey].read()) };
}
async function optedIn(run) {
  const names = ['FIGMIG_EDITOR_INSPECTOR_APPEARANCE_INTERACTIONS', 'FIGMIG_EDITOR_FOCUS_CHECK'];
  const saved = names.map(name => process.env[name]);
  try { process.env[names[0]] = '1'; delete process.env[names[1]]; return await run(); }
  finally { names.forEach((name, i) => { if (saved[i] === undefined) delete process.env[name]; else process.env[name] = saved[i]; }); }
}

test('interaction route reuses the exact current Appearance fixture and real mounted control capabilities', () => {
  const fixture = createInspectorAppearanceInteractionsFixture();
  assert.deepEqual(fixture, createInspectorAppearanceFixture());
  const normalized = mergeVariableLibraryCatalogs(normalizeUrlImportCoordinates(fixture));
  assert.equal(normalized.nodes, fixture.nodes, 'Actual bootstrap normalizers preserve the observed collection');
  const projector = createAppearanceTestPresentation({ nodeById: new Map(fixture.nodes.map(node => [node.id, node])) });
  const a = fixture.nodes.find(node => node.id === 'appearance-a');
  const snapshot = projector.read({ active: true, route: 'node', node: a, editable: true }, { individualCornersOpen: true });
  const radius = snapshot.fields.find(field => field.target === 'cornerRadius');
  assert.equal(radius.value, 4); assert.equal(radius.scrubbable, true);
  const markup = renderAppearanceSnapshot(snapshot);
  assert.match(markup, /data-inspector-appearance-scrub="cornerRadius"/);
  assert.match(markup, /aria-label="Corner smoothing"/);
  const applied = projector.read({ active: true, route: 'node', node: fixture.nodes.find(node => node.id === 'appearance-fractional'), editable: true });
  assert.match(renderAppearanceSnapshot(applied), /data-inspector-appearance-focus="menu:blend:row"/);
  const modes = APPEARANCE_BLEND_MODE_GROUPS.flat();
  assert.equal(modes[modes.findIndex(mode => mode.value === 'MULTIPLY') + 1].label, 'Plus darker');
  assert.deepEqual(modes.slice(0, 2).map(mode => mode.label), ['Pass through', 'Normal']);
});

test('private interaction URL rejects live, ambiguous and foreign scopes before request or storage access', async () => optedIn(async () => {
  let requests = 0, evaluations = 0;
  const page = url => ({ url: () => url, evaluate() { evaluations++; throw Error('Storage must remain untouched'); },
    request: { get: async () => { requests++; return { ok: () => true, json: async () => createInspectorAppearanceInteractionsFixture() }; } } });
  const invalid = [href.replace('127.0.0.1', 'example.org'), href.replace('http:', 'https:'), href.replace('/design/', '/proto/'),
    href.replace('127.0.0.1', 'user:secret@127.0.0.1'), href.replace('/inspector-appearance-interactions-fixture.json', '/inspector-appearance-fixture.json'),
    href.replace('&audit=1', ''), `${href}&audit=1`, `${href}&audit=0`, `${href}&manifest=/fixture.json`,
    ...['doc', 'branch-id', 'version-id', 'share', 'prototype-flow-session', 'prototype-flow-session-mode'].map(key => `${href}&${key}=x`)];
  for (const url of invalid) { assert.throws(() => inspectorAppearanceInteractionsUrl(url)); await assert.rejects(captureInspectorAppearanceInteractions({ page: page(url) })); }
  assert.equal(requests, 0); assert.equal(evaluations, 0);
  delete process.env.FIGMIG_EDITOR_INSPECTOR_APPEARANCE_INTERACTIONS;
  await assert.rejects(assertInspectorAppearanceInteractionsFixture(page(href)), /explicitly/); assert.equal(requests, 0);
  process.env.FIGMIG_EDITOR_FOCUS_CHECK = 'inspector-appearance-interactions';
  await assertInspectorAppearanceInteractionsFixture(page(href)); assert.equal(requests, 1);
  for (const host of ['localhost', '127.0.0.1', '[::1]']) assert.equal(inspectorAppearanceInteractionsUrl(href.replace('127.0.0.1', host)).hostname, host);
}));

test('a correct marker with even one changed record cannot authorize storage replacement', async () => optedIn(async () => {
  let evaluations = 0;
  for (const mutate of [fixture => { fixture.nodes[1].opacity = 0.4; }, fixture => { fixture.figmigEditorState.localObjects[0].cornerRadius = 99; },
    fixture => { fixture.meta.migration_fixture = 'other'; }, fixture => { fixture.imageMap.private = 'https://example.org/private'; }]) {
    const fixture = createInspectorAppearanceInteractionsFixture(); mutate(fixture);
    await assert.rejects(captureInspectorAppearanceInteractions({ page: { url: () => href, evaluate() { evaluations++; },
      request: { get: async () => ({ ok: () => true, json: async () => fixture }) } } }));
  }
  assert.equal(evaluations, 0);
}));

test('bootstrap observer preserves call identity/result and native records, follows replacements, and restores its callable/listeners', () => {
  const fixture = createInspectorAppearanceFixture(), before = structuredClone(fixture), calls = [], result = Promise.resolve('same native result');
  const original = function (...args) { calls.push({ receiver: this, args }); return result; };
  const app = { bootstrapViewer: original }, h = observer({ originalApp: app }), receiver = {}, options = { manifestUrl: '/fixture.json' };
  assert.equal(h.window.FigmaViewerApp.bootstrapViewer.call(receiver, fixture, options, 42), result);
  assert.equal(calls.length, 1); assert.equal(calls[0].receiver, receiver); assert.equal(calls[0].args[0], fixture); assert.equal(calls[0].args[1], options); assert.equal(calls[0].args[2], 42);
  assert.deepEqual(fixture, before); assert.deepEqual(h.read().nodes, fixture.nodes);
  const observed = h.read(); observed.nodes[1].opacity = 0; assert.equal(fixture.nodes[1].opacity, 1);
  fixture.nodes[1] = { ...fixture.nodes[1], opacity: 0.5 };
  assert.equal(h.read().nodes[1].opacity, 0.5, 'Observation follows an in-place native record replacement');
  fixture.nodes.splice(0, fixture.nodes.length, ...structuredClone(before.nodes));
  assert.deepEqual(h.read().nodes, before.nodes, 'Observation follows whole-collection in-place history restore');
  assert.equal(h.read().generation, 1); assert.equal(h.listeners.size, 10);
  h.api.dispose(); assert.equal(h.window.FigmaViewerApp, app); assert.equal(app.bootstrapViewer, original); assert.equal(h.listeners.size, 0);
  assert.throws(h.read, /retired/); h.api.dispose();
});

test('observer is cold outside the exact marker/route and fails closed on actor, page, record or URL replacement', () => {
  for (const url of [href.replace('/design/', '/proto/'), `${href}&doc=private`, `${href}&audit=1`, href.replace('127.0.0.1', 'external.test')]) {
    const h = observer({ url }); assert.equal(h.api, undefined); assert.equal(h.listeners.size, 0);
  }
  assert.equal(observer({ token: 'wrong' }).api, undefined);
  for (const replacement of ['actor', 'permission', 'page', 'manifest', 'marker', 'id', 'record-page', 'duplicate', 'source']) {
    const h = observer(), fixture = createInspectorAppearanceFixture(); h.window.FigmaViewerApp = { bootstrapViewer: () => {} };
    h.window.FigmaViewerApp.bootstrapViewer(fixture, {}); h.read();
    if (replacement === 'actor') h.window.FigmaViewerSessionAccess.userId = 'another';
    if (replacement === 'permission') h.window.FigmaViewerSessionAccess.canEdit = false;
    if (replacement === 'page') h.window.FigmaViewerRuntime.getStateSnapshot = () => ({ pageId: 'elsewhere' });
    if (replacement === 'manifest') h.location.search = '?manifest=/fixture.json&audit=1';
    if (replacement === 'marker') h.sessionStorage.removeItem(sessionKey);
    if (replacement === 'id') fixture.nodes[1] = { ...fixture.nodes[1], id: 'foreign' };
    if (replacement === 'record-page') fixture.nodes[1] = { ...fixture.nodes[1], pageId: 'foreign' };
    if (replacement === 'duplicate') fixture.nodes[1] = fixture.nodes[0];
    if (replacement === 'source') h.window.FigmaViewerApp.bootstrapViewer({ ...fixture, sourceFile: 'foreign' }, {});
    assert.throws(h.read, undefined, replacement); h.api.dispose();
  }
});

test('event observation never consumes events, records native trust/modifiers/composition and fails on truncation', () => {
  const h = observer(); h.window.FigmaViewerApp = { bootstrapViewer: () => {} }; h.window.FigmaViewerApp.bootstrapViewer(createInspectorAppearanceFixture(), {});
  const element = { getAttribute: key => ({ 'data-inspector-appearance-focus': 'field:cornerRadius', 'aria-label': 'Corner radius' })[key] ?? null, value: '18' };
  const event = { type: 'input', isTrusted: true, isComposing: true, data: '18', inputType: 'insertCompositionText', timeStamp: 4,
    target: { closest: () => element }, preventDefault() { assert.fail('Observer cannot consume'); }, stopPropagation() { assert.fail('Observer cannot consume'); } };
  h.listeners.get('input')(event);
  const events = plain(h.api.drain()); assert.equal(events.length, 1); assert.deepEqual(events[0].target, 'field:cornerRadius');
  assertAppearanceTrustedEvents(events, [{ type: 'input', composing: true, data: '18' }], 'protocol');
  assert.throws(() => assertAppearanceTrustedEvents([{ ...events[0], trusted: false }], [{ type: 'input', composing: true }], 'synthetic'), /missing trusted/);
  assert.throws(() => assertAppearanceTrustedEvents(events, [{ type: 'pointercancel', pointerType: 'touch' }], 'missing'), /missing trusted/);
  assert.deepEqual(plain(h.api.drain()), []);
  for (let index = 0; index < 513; index++) h.listeners.get('input')(event);
  assert.throws(() => h.api.drain(), /overflow/); h.api.dispose();
});

test('scrub proof accepts trusted mouse pointer movement without compatibility mousemove and rejects wrong trust, pointer or modifiers', () => {
  const h = observer(); h.window.FigmaViewerApp = { bootstrapViewer: () => {} }; h.window.FigmaViewerApp.bootstrapViewer(createInspectorAppearanceFixture(), {});
  const element = { getAttribute: key => key === 'data-inspector-appearance-scrub' ? 'cornerRadius' : null };
  for (const mode of ['normal', 'Shift', 'Alt']) {
    const required = { type: 'pointermove', pointerType: 'mouse', shift: mode === 'Shift', alt: mode === 'Alt' };
    h.listeners.get('pointermove')({ type: 'pointermove', isTrusted: true, pointerType: 'mouse', pointerId: 1,
      shiftKey: required.shift, altKey: required.alt, movementX: 1, clientX: 1325.5, clientY: 502,
      target: { closest: () => element } });
    const events = plain(h.api.drain());
    assert.equal(events.length, 1); assert.equal(events[0].type, 'pointermove');
    assertAppearanceTrustedEvents(events, [required], mode);
    for (const changed of [{ trusted: false }, { pointerType: 'touch' }, { shift: !required.shift }, { alt: !required.alt }, { type: 'mousemove' }]) {
      assert.throws(() => assertAppearanceTrustedEvents([{ ...events[0], ...changed }], [required], mode), /missing trusted/);
    }
  }
  h.api.dispose();
});

test('CDP composition end is separately qualified while real input, pointer and key evidence still require trust', () => {
  const end = { type: 'compositionend', target: 'field:cornerRadius', data: '', composing: false, trusted: false };
  const report = assertAppearanceProtocolCompositionEnd([end], '', 'CDP cancellation');
  assert.equal(report.trusted, false); assert.match(report.qualification, /protocol observation only/);
  assert.deepEqual(end, { type: 'compositionend', target: 'field:cornerRadius', data: '', composing: false, trusted: false }, 'Observation is not relabeled as trusted');
  const commit = assertAppearanceProtocolCompositionEnd([{ ...end, trusted: true, data: '18' }], '18', 'CDP commit');
  assert.equal(commit.trusted, true); assert.match(commit.qualification, /not trusted user-event/);
  for (const events of [[], [end, end], [{ ...end, data: 'wrong' }], [{ ...end, composing: true }],
    [{ ...end, target: 'field:opacity' }], [{ ...end, trusted: undefined }]]) {
    assert.throws(() => assertAppearanceProtocolCompositionEnd(events, '', 'invalid protocol end'));
  }
  for (const event of [
    { type: 'input', composing: true }, { type: 'keydown', key: 'Enter', composing: true },
    { type: 'pointermove', pointerType: 'mouse' }, { type: 'pointercancel', pointerType: 'touch' },
  ]) {
    assert.throws(() => assertAppearanceTrustedEvents([{ ...event, trusted: false }, end], [event], 'untrusted real input'), /missing trusted/);
    assertAppearanceTrustedEvents([{ ...event, trusted: true }, end], [event], 'trusted real input');
  }
  assert.throws(() => assertAppearanceTrustedEvents([end], [{ type: 'compositionend' }], 'strict generic proof'), /missing trusted/);
});

test('complete record footprint accepts native generated corners but rejects unrelated, local and structural changes', () => {
  const fixture = createInspectorAppearanceFixture(), before = materializeInspectorAppearanceRecords(fixture, null), id = 'appearance-a';
  const original = before.documents.get(id), changed = { ...original, cornerRadius: 14,
    cornerRadii: { topLeft: 14, topRight: 14, bottomRight: 14, bottomLeft: 14 }, vectorViewWidth: 110, vectorViewHeight: 75,
    vectorPaths: [{ svgPath: 'M 14 0 L 96 0 Z', windingRule: 'NONZERO' }] };
  const after = materializeInspectorAppearanceRecords(fixture, { documentState: { updatedNodes: [compactPersistedNodeRecord(original, changed)] } });
  const keys = ['cornerRadius', 'cornerRadii', 'vectorViewWidth', 'vectorViewHeight', 'vectorPaths'];
  assertAppearanceInteractionFootprint(before, after, id, keys);
  for (const corrupt of [value => { value.documents.get(id).opacity = 0.4; }, value => { value.documents.get('appearance-star').pointCount = 6; },
    value => { value.locals[0].x++; }, value => { value.documents.delete('appearance-line'); }, value => { value.documents.set('new', { id: 'new' }); }]) {
    const bad = structuredClone(after); corrupt(bad); assert.throws(() => assertAppearanceInteractionFootprint(before, bad, id, keys));
  }
  assert.deepEqual(before.documents.get(id), original);
});

test('numeric terminal focus proof requires the real canvas application and never repairs focus', async () => {
  const canvas = { tagName: 'DIV', id: 'native-canvas-focus', getAttribute: () => 'Canvas', focus() { assert.fail('Proof cannot change focus'); } };
  const viewport = { tagName: 'DIV', id: 'viewport', getAttribute: () => null };
  const input = { tagName: 'INPUT', id: '', getAttribute: () => 'Corner radius' };
  let targets = [canvas];
  const document = { activeElement: canvas, querySelectorAll(selector) {
    assert.equal(selector, '.viewer-canvas-focus-target[role="application"]'); return targets;
  } };
  const context = vm.createContext({ document });
  const page = { evaluate: fn => vm.runInContext(`(${fn.toString()})()`, context) };
  await assertInspectorAppearanceCanvasFocused(page, 'Expression Enter');
  for (const other of [input, viewport, null]) {
    document.activeElement = other;
    await assert.rejects(assertInspectorAppearanceCanvasFocused(page, 'Invalid Enter/Escape'), /must focus the native canvas application/);
    assert.equal(document.activeElement, other, 'Failed proof leaves actual focus untouched');
  }
  document.activeElement = canvas;
  for (const invalid of [[], [canvas, { ...canvas }]]) {
    targets = invalid;
    await assert.rejects(assertInspectorAppearanceCanvasFocused(page, 'terminal'), /one native canvas application target/);
  }
});

function paintDiagnosticContext({ source = true } = {}) {
  const fixture = createInspectorAppearanceFixture(), calls = [];
  const selected = fixture.nodes.find(node => node.id === 'appearance-a');
  const preview = { nodeId: selected.id, pageId: 'page-1', interactionId: 'appearance-7', source: 'inspector-appearance', kind: 'appearance', overlayReady: true, startedAt: 65 };
  const element = (id, tag = 'CANVAS', attributes = {}, style = {}) => ({ id, tagName: tag, width: 1440, height: 1000,
    parentElement: null, outerHTML: `<${tag.toLowerCase()} id="${id}"></${tag.toLowerCase()}>`,
    getAttribute: key => attributes[key] ?? null,
    getBoundingClientRect: () => ({ x: 10, y: 20, left: 10, top: 20, right: 1010, bottom: 920, width: 1000, height: 900 }),
    style: { display: 'block', visibility: 'visible', opacity: '1', zIndex: '1', transform: 'none', ...style },
    getContext() { assert.fail('Paint observation must not acquire or alter a canvas context'); },
  });
  const base = element('scene-gpu-layer', 'CANVAS', { 'data-engine-runtime': 'wasm' });
  const overlay = element('scene-gpu-overlay-layer', 'CANVAS', { 'data-engine-runtime': 'wasm' });
  const hidden = element('hidden-engine', 'CANVAS', { 'data-engine-runtime': 'mock' });
  hidden.parentElement = element('hidden-parent', 'DIV', {}, { display: 'none' });
  const carrier = element('preview', 'DIV', { 'data-node-id': selected.id });
  const beacon = { dataset: { updatedAt: '50', publishCount: '2' }, textContent: JSON.stringify({
    pageId: 'page-1', selection: { id: selected.id, cornerRadius: 4 }, mutationPreview: { inspector: null },
    raster: { identityKey: 'before' }, partialGpu: { activePromotedNodeCount: 1 }, gpuText: { baseRenderOrder: [{ kind: 'raster' }] },
  }) };
  const window = { [observerKey]: { read() { calls.push('guard'); return { generation: 1, nodes: structuredClone(fixture.nodes) }; } },
    FigmaViewerRuntime: { getStateSnapshot: () => ({ pageId: 'page-1', selectedId: selected.id }) },
    FigmaViewerApp: { publishScenePerformanceAuditSnapshot() { assert.fail('No audit publication'); } },
  };
  if (source) {
    window.__figmaViewerDebug = { state: { inspectorMutationPreview: preview, inspectorMutationPreviewReleaseFrames: 1, numericScrub: null },
      selectedNode: () => { calls.push('selectedNode'); return selected; },
      __tileStatus: () => { calls.push('__tileStatus'); return { rasterNavigation: { imageIdentity: 'now', snapshotIdentity: 'now' } }; },
      sceneDocumentRasterState: () => { calls.push('sceneDocumentRasterState'); return { pendingMarkup: false }; },
      renderScene() { assert.fail('No render call'); },
    };
    window.FigmaViewerApp.getInspectorPipelineAuditSnapshot = () => { calls.push('getInspectorPipelineAuditSnapshot'); return { bodyCommits: 1 }; };
  }
  const elements = new Map([[base.id, base], [overlay.id, overlay]]);
  if (source) elements.set('viewer-performance-audit-snapshot', beacon);
  const document = { activeElement: element('input', 'INPUT', { 'aria-label': 'Corner radius' }),
    getElementById: id => elements.get(id) ?? null,
    querySelectorAll: selector => selector === '[data-engine-runtime]' ? [base, overlay, hidden] : [carrier],
  };
  const context = vm.createContext({ window, document, performance: { now: () => 100, timeOrigin: 1 },
    devicePixelRatio: 1, innerWidth: 1440, innerHeight: 1000, getComputedStyle: node => node.style });
  return { context, window, calls, fixture, preview, beacon, read: () => plain(vm.runInContext(`(${readInspectorAppearanceScrubPaintDiagnostic.toString()})()`, context)) };
}

test('paint diagnostic reads existing preview/records/audit age and actual visible engine markers without drawing or publishing', () => {
  const h = paintDiagnosticContext(), before = structuredClone(h.fixture), result = h.read();
  assert.equal(h.calls[0], 'guard'); assert.equal(result.sampledAt, 100);
  assert.equal(result.nativePreview.active, true); assert.equal(result.nativePreview.value.interactionId, 'appearance-7');
  assert.equal(result.nativePreview.value.source, 'inspector-appearance'); assert.equal(result.nativePreview.value.overlayReady, true);
  assert.equal(result.nativePreview.legacyNumericScrubActive, false);
  assert.equal(result.audit.updatedAt, 50); assert.equal(result.audit.ageMs, 50);
  assert.equal(result.audit.value.mutationPreview.inspector, null, 'An older audit is not rewritten to agree with current native preview');
  assert.deepEqual(result.liveDocumentRecords, before.nodes); assert.equal(result.nativeSelected.value.cornerRadius, 4);
  assert.deepEqual(result.engineMarkers.map(node => [node.engineRuntime, node.visible]), [['wasm', true], ['wasm', true], ['mock', false]]);
  assert.equal(result.previewElements[0].nodeId, 'appearance-a');
  assert.deepEqual(h.fixture, before); assert.equal(h.preview.interactionId, 'appearance-7');
  result.liveDocumentRecords[0].name = 'tampered diagnostic'; assert.deepEqual(h.fixture, before);
  h.beacon.textContent = 'x'.repeat(262145); assert.match(h.read().audit.error, /exceeds 256 KiB/);
});

test('release audit absence stays unknown, and stale private scope rejects diagnostics before other reads', () => {
  const h = paintDiagnosticContext({ source: false }), result = h.read();
  for (const key of ['nativePreview', 'nativeSelected', 'audit', 'tileStatus', 'rasterStatus', 'inspectorPipeline']) assert.equal(result[key].available, false, key);
  assert.equal(result.nativePreview.active, undefined, 'Unavailable state is never called an inactive preview');
  assert.equal(result.selectedRecord.cornerRadius, 4); assert.equal(result.engineMarkers[0].engineRuntime, 'wasm');
  h.window[observerKey].read = () => { throw Error('retired private scope'); };
  const previous = [...h.calls]; assert.throws(h.read, /retired private scope/); assert.deepEqual(h.calls, previous);
});

test('paint diagnostics are cold without opt-in and keep added PNGs under inspection with timestamped sampling limits', async () => {
  assert.equal(createInspectorAppearanceScrubPaintDiagnostics({ enabled: false,
    get page() { assert.fail('Disabled diagnostics cannot read a page'); } }), null);
  const calls = [], artifacts = [], page = {
    evaluate: async fn => {
      if (fn === readInspectorAppearanceScrubPaintDiagnostic) { calls.push('sample'); return { sampledAt: 100, nativePreview: { available: false } }; }
      if (fn.toString().includes('requestAnimationFrame')) { calls.push('two-raf'); return; }
      calls.push('clock'); return 101;
    }, waitForTimeout: async ms => { assert.equal(ms, 500); calls.push('delay'); },
  };
  const diagnostic = createInspectorAppearanceScrubPaintDiagnostics({ enabled: true, page,
    shot: async name => { assert.ok(name.startsWith('inspection/')); calls.push(name); },
    emitArtifact: async (name, text) => artifacts.push([name, JSON.parse(text)]),
  });
  await diagnostic.sample('movement-1', { pointerHeld: true, requestedDeltaPx: 1 });
  await diagnostic.sample('movement-12', { pointerHeld: true, requestedDeltaPx: 12 });
  await diagnostic.frame('pointer-up'); await diagnostic.subsequentFrames(); await diagnostic.finish('failed');
  assert.deepEqual(calls.filter(value => value.startsWith('inspection/')), [
    'inspection/appearance-normal-scrub-pointer-up', 'inspection/appearance-normal-scrub-two-frames', 'inspection/appearance-normal-scrub-delayed',
  ]);
  assert.equal(artifacts[0][0], 'appearance-normal-scrub-paint-diagnostics.json');
  assert.equal(artifacts[0][1].status, 'failed', 'Delayed capture cannot overwrite the strict interaction outcome');
  assert.equal(artifacts[0][1].samples[0].pointerHeld, true);
  assert.equal(artifacts[0][1].samples[2].screenshotCompletedAt, 101);
  assert.match(artifacts[0][1].qualification, /timing overhead/);
  assert.match(artifacts[0][1].qualification, /does not excuse an earlier mismatch/);
  await assert.rejects(diagnostic.frame('../outside')); await assert.rejects(diagnostic.sample('arbitrary-source'));
});

test('setup/protocol failure still retires observation, restores both storage areas/URL and emits failed evidence', async () => optedIn(async () => {
  const fixture = createInspectorAppearanceFixture(), saved = { local: [['local-user-key', 'original']], session: [['session-user-key', 'original']] };
  const localStorage = storage(saved.local), sessionStorage = storage(saved.session), calls = [], artifacts = [];
  const document = { fonts: { ready: Promise.resolve() } }, window = {};
  const context = vm.createContext({ window, localStorage, sessionStorage, document, requestAnimationFrame: callback => callback() });
  let firstEvaluate = true;
  const page = {
    url: () => href, request: { get: async () => ({ ok: () => true, json: async () => fixture }) }, locator: () => ({}),
    evaluate: async (fn, argument) => {
      if (firstEvaluate) { firstEvaluate = false; return structuredClone(saved); }
      context.argument = argument; return vm.runInContext(`(${fn.toString()})(argument)`, context);
    },
    addInitScript: async () => { throw Error('protocol unavailable'); },
    goto: async url => { calls.push(['goto', url]); }, waitForFunction: async () => {},
    mouse: { up: async () => { calls.push(['pointer-up']); } }, keyboard: { up: async key => { calls.push(['key-up', key]); } },
  };
  await assert.rejects(captureInspectorAppearanceInteractions({ page, checks: [], shot: async name => calls.push(['shot', name]),
    emitArtifact: async (name, text) => artifacts.push([name, JSON.parse(text)]) }), /protocol unavailable/);
  assert.deepEqual([...localStorage.values], saved.local); assert.deepEqual([...sessionStorage.values], saved.session);
  assert.deepEqual(calls.filter(call => call[0] === 'goto').map(call => call[1]), [new URL('/inspector-appearance-interactions-fixture.json', href).href, href]);
  assert.equal(artifacts.length, 1); assert.equal(artifacts[0][0], 'appearance-interactions-evidence.json');
  assert.equal(artifacts[0][1].status, 'failed'); assert.ok(artifacts[0][1].cleanup.every(entry => entry.ok));
}));

test('the bounded helper declares protocol limits and contains no synthetic events or product mutation escape hatches', () => {
  assert.ok(INSPECTOR_APPEARANCE_INTERACTIONS_LIMITS.some(value => value.includes('operating-system IME')));
  assert.ok(INSPECTOR_APPEARANCE_INTERACTIONS_LIMITS.some(value => value.includes('hardware pointer latency')));
  const source = readFileSync(new URL('./editor-react-inspector-appearance-interactions.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /dispatchEvent\(|new (?:Pointer|Composition|Keyboard|Input)Event\(|force:\s*true|__viewerDebug|persistForTest|\.setState\(/);
  assert.match(source, /Input\.imeSetComposition/); assert.match(source, /type: 'touchCancel'/);
  assert.match(source, /searchParams\.delete\('restore-local-scene'\)/);
});
