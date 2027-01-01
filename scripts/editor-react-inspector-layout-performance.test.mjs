import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import vm from 'node:vm';
import {
  createInspectorLayoutPerformanceFixture, inspectorLayoutPerformanceUrl,
  assertInspectorLayoutPerformanceFixture, capturedPaintInterval, startLayoutPerformanceTrace,
  LAYOUT_PERFORMANCE_MANIFEST, installLayoutPerformanceObserver,
  layoutPerformancePaintProbes, assertLayoutPerformanceProbeBounds,
} from './editor-react-inspector-layout-performance.mjs';
import { createLocalObjectRecordUtils } from '../apps/viewer_app/viewer-app/local-object-record-utils.js';
import { createSceneHierarchyModel, sceneNodeKey } from '../apps/viewer_app/viewer-app/scene-hierarchy-model.js';
import { captureInspectorLayoutTargets } from '../apps/viewer_app/viewer-app/inspector-layout-capture.js';
import { computeAutoLayoutReflow, resolveAutoLayoutSpec } from '../apps/viewer_app/viewer-app/auto-layout-reflow-utils.js';

const href = `http://127.0.0.1:8123/design/?manifest=${LAYOUT_PERFORMANCE_MANIFEST}&audit=1`;
const byId = values => new Map(values.map(value => [value.id, value]));

function hierarchy(fixture, size) {
  const pageId = `layout-perf-${size}`, documents = byId(fixture.nodes);
  const children = new Map();
  for (const node of fixture.nodes) children.set(node.parentId, [...children.get(node.parentId) || [], node.id]);
  return createSceneHierarchyModel({ pageId, documentById: documents,
    documentChildrenByParent: children, rootDocumentIds: [`${pageId}-root`],
    localObjects: fixture.figmigEditorState.localObjects.filter(value => value.pageId === pageId) });
}

test('independent performance fixture has exactly 10/520 mixed descendants, stable transforms and no external resources', () => {
  const fixture = createInspectorLayoutPerformanceFixture(), docs = byId(fixture.nodes);
  assert.deepEqual(fixture, createInspectorLayoutPerformanceFixture());
  const all = [...fixture.nodes, ...fixture.figmigEditorState.localObjects];
  assert.equal(new Set(all.map(value => value.id)).size, all.length);
  assert.deepEqual(fixture.imageMap, {});
  assert.equal(fixture.fontFaceCss, '');
  for (const [size, expected, locals] of [['small', 10, 2], ['large', 520, 20]]) {
    const graph = hierarchy(fixture, size), rootKey = sceneNodeKey('document', `layout-perf-${size}-root`);
    const capture = captureInspectorLayoutTargets({ entries: [{ key: rootKey }] }, graph, {
      read: (owner, id) => ({ record: graph.entry(sceneNodeKey(owner, id))?.record }),
      layout: entry => resolveAutoLayoutSpec(entry.record),
    });
    assert.equal(capture.length, expected + 1, 'Actual native read/write closure includes root and every descendant');
    assert.equal(capture.filter(value => value.owner === 'local').length, locals);
    assert.equal(graph.recordsByKey.size, expected + 1);
  }
  for (const node of fixture.nodes) {
    const parent = docs.get(node.parentId);
    assert.equal(node.x, (parent?.x || 0) + node.localTransform.m02);
    assert.equal(node.y, (parent?.y || 0) + node.localTransform.m12);
    assert.equal(node.absoluteTransform.m02, node.x);
    assert.equal(node.absoluteTransform.m12, node.y);
  }
});

test('all portable locals already contain actual native defaults before full-record history comparisons', () => {
  const fixture = createInspectorLayoutPerformanceFixture();
  const pages = byId(fixture.pages);
  const tools = createLocalObjectRecordUtils({ state: { localObjects: fixture.figmigEditorState.localObjects },
    pageById: pages, currentPage: () => fixture.pages[0], sanitizeLocalObjectParentId: value => value,
    worldRectForItem: value => value, currentPageBackgroundColor: () => '#F5F5F5',
    rgbaParts: () => ({ r: 245, g: 245, b: 245, a: 1 }) });
  for (const value of fixture.figmigEditorState.localObjects) assert.deepEqual(tools.normalizeLocalObjectRecord(value), value);
});

test('actual solver traverses mixed large hierarchy for width, gap and paired padding without mutating fixture', () => {
  const fixture = createInspectorLayoutPerformanceFixture(), before = structuredClone(fixture);
  const graph = hierarchy(fixture, 'large'), rootKey = sceneNodeKey('document', 'layout-perf-large-root');
  const root = graph.entry(rootKey).record;
  const reflow = patch => computeAutoLayoutReflow({ rootKey, rootDraft: { ...root, ...patch },
    getRecord: key => graph.entry(key)?.record, getChildKeys: key => graph.childKeys(key),
    resolveLayout: resolveAutoLayoutSpec, isVisible: record => record.visible !== false, includeAncestors: false });
  const width = reflow({ width: root.width + 40, localWidth: root.width + 40 });
  assert.equal(width.drafts.get(sceneNodeKey('document', 'layout-perf-large-row-0')).width, 904);
  const gap = reflow({ itemSpacing: 16 });
  for (const owner of ['document', 'local']) {
    const id = `layout-perf-large-row-1-${owner === 'document' ? 'doc-0' : 'local'}`, key = sceneNodeKey(owner, id);
    assert.equal(gap.drafts.get(key).y, graph.entry(key).record.y + 10, `${owner} moves through its reflowed parent`);
  }
  const padding = reflow({ paddingLeft: 18, paddingRight: 18 });
  for (const owner of ['document', 'local']) {
    const key = sceneNodeKey(owner, `layout-perf-large-row-1-${owner === 'document' ? 'doc-0' : 'local'}`);
    assert.equal(padding.drafts.get(key).x, graph.entry(key).record.x + 10);
  }
  assert.deepEqual(fixture, before);
});

test('private guard fails before requests for nonopted-in or live/foreign URLs and rejects wrong mounted page', async () => {
  const previous = process.env.FIGMIG_EDITOR_INSPECTOR_LAYOUT_PERFORMANCE;
  let requests = 0;
  const page = (url, pageId = 'layout-perf-small', fixture = createInspectorLayoutPerformanceFixture()) => ({
    url: () => url,
    request: { get: async () => { requests++;return { ok: () => true, json: async () => fixture }; } },
    evaluate: async (fn, ids) => {
      const oldWindow = globalThis.window;
      try { globalThis.window = { FigmaViewerRuntime: { getStateSnapshot: () => ({ pageId }) } };return fn(ids); }
      finally { if (oldWindow === undefined) delete globalThis.window;else globalThis.window = oldWindow; }
    },
  });
  try {
    delete process.env.FIGMIG_EDITOR_INSPECTOR_LAYOUT_PERFORMANCE;
    await assert.rejects(assertInspectorLayoutPerformanceFixture(page(href)), /explicitly/);
    process.env.FIGMIG_EDITOR_INSPECTOR_LAYOUT_PERFORMANCE = '1';
    for (const bad of [href.replace('127.0.0.1', 'example.test'), href.replace('http:', 'https:'),
      href.replace('/design/', '/proto/'), href.replace('&audit=1', ''), `${href}&restore-local-scene=0`,
      href.replace(LAYOUT_PERFORMANCE_MANIFEST, '/jobs/real/manifest.json'),
      ...['doc', 'share', 'branch-id', 'version-id'].map(value => `${href}&${value}=private`)]) {
      assert.throws(() => inspectorLayoutPerformanceUrl(bad));
      await assert.rejects(assertInspectorLayoutPerformanceFixture(page(bad)));
    }
    assert.equal(requests, 0);
    await assert.rejects(assertInspectorLayoutPerformanceFixture(page(href, 'real-page')), /private fixture page/);
    await assertInspectorLayoutPerformanceFixture(page(href));
    const modified = createInspectorLayoutPerformanceFixture();modified.nodes[0].width++;
    await assert.rejects(assertInspectorLayoutPerformanceFixture(page(href, 'layout-perf-small', modified)), /deterministic/);
  } finally {
    if (previous === undefined) delete process.env.FIGMIG_EDITOR_INSPECTOR_LAYOUT_PERFORMANCE;
    else process.env.FIGMIG_EDITOR_INSPECTOR_LAYOUT_PERFORMANCE = previous;
  }
});

test('paint result is a sampled interval, excludes preinput frames and refuses missing evidence', () => {
  assert.equal(capturedPaintInterval([], undefined).status, 'unavailable');
  assert.equal(capturedPaintInterval([{ ts: 900, matches: true }], 1000).status, 'unavailable');
  const result = capturedPaintInterval([{ ts: 21000, matches: true }, { ts: 5000, matches: false },
    { ts: 900, matches: true }], 1000);
  assert.equal(result.earliestMatchingCapturedFrameMs, 20);
  assert.equal(result.latestEarlierMismatchMs, 4);
  assert.match(result.limit, /does not identify exact/);
  assert.equal(capturedPaintInterval([{ ts: 21000, matches: true }], 1000).latestEarlierMismatchMs, null);
});

test('paint probe bounds reject the observed Inspector overlap independently of pixel colors', () => {
  const canvas = { x: 288, y: 48, width: 864, height: 900 };
  const previousFailure = [{ name: 'frame', x: 1206.6817626953125, y: 792.7955322265625, expected: [53, 59, 72] }];
  assert.throws(() => assertLayoutPerformanceProbeBounds(previousFailure, canvas, [{ withinCanvas: true }]), /unobstructed/);
  assert.throws(() => assertLayoutPerformanceProbeBounds([{ x: 600, y: 400 }], canvas,
    [{ withinCanvas: false, id: 'floating-dialog' }]), /unobstructed/);
  assert.doesNotThrow(() => assertLayoutPerformanceProbeBounds([{ x: 600, y: 400 }], canvas, [{ withinCanvas: true }]));
});

test('50% geometry maps both mixed record domains and changed-width edge inside the visible canvas', () => {
  const fixture = createInspectorLayoutPerformanceFixture(), graph = hierarchy(fixture, 'large');
  const beforeFrame = graph.entry(sceneNodeKey('document', 'layout-perf-large-root')).record;
  const frame = { ...beforeFrame, width: 920 }, box = { x: 450, y: 280, width: 460, height: 340 };
  const document = graph.entry(sceneNodeKey('document', 'layout-perf-large-row-1-doc-0')).record;
  const local = graph.entry(sceneNodeKey('local', 'layout-perf-large-row-1-local')).record;
  const probes = layoutPerformancePaintProbes({ frame, beforeFrame, box, document, local });
  assert.equal(probes.find(value => value.name === 'document-0.5').x, 461);
  assert.equal(probes.find(value => value.name === 'local-0.5').x, 821);
  assert.equal(probes.find(value => value.name === 'changed frame edge').x, 900);
  assert.deepEqual(probes.find(value => value.name === 'changed frame edge').expected, [53, 59, 72]);
  assert.doesNotThrow(() => assertLayoutPerformanceProbeBounds(probes,
    { x: 288, y: 48, width: 864, height: 900 }, probes.map(() => ({ withinCanvas: true }))));
  const undo = layoutPerformancePaintProbes({ frame: beforeFrame, beforeFrame: frame,
    box: { ...box, width: 440 }, document, local });
  assert.equal(undo.at(-1).x, 900);
  assert.deepEqual(undo.at(-1).expected, [245, 245, 245]);
});

function traceHarness({ events = [], dataLossOccurred = false, startError, chunkBytes = 100000 } = {}) {
  const cdp = new EventEmitter(), calls = [], raw = Buffer.from(JSON.stringify({ traceEvents: events }));
  let cursor = 0;
  cdp.send = async (command, options) => {
    calls.push([command, options]);
    if (command === 'Tracing.start' && startError) throw new Error(startError);
    if (command === 'Tracing.end') cdp.emit('Tracing.tracingComplete', { stream: 'private-stream', dataLossOccurred });
    if (command === 'IO.read') {
      const next = raw.subarray(cursor, cursor + chunkBytes);cursor += next.length;
      return { data: next.toString('base64'), base64Encoded: true, eof: cursor >= raw.length };
    }
    return {};
  };
  cdp.detach = async () => { calls.push(['detach']); };
  return { page: { context: () => ({ newCDPSession: async () => cdp }) }, cdp, calls, raw };
}

test('CDP owner reads actual stream chunks, preserves trace and always closes resources; stop is single shot', async () => {
  const h = traceHarness({ events: [{ name: 'Screenshot', ts: 100, args: { snapshot: 'jpeg-base64' } },
    { name: 'figmig-private-input-mark', ts: 70 }], chunkBytes: 11 });
  const owner = await startLayoutPerformanceTrace(h.page);
  const [a, b] = await Promise.all([owner.stop(), owner.stop()]);
  assert.equal(a, b);assert.equal(a.available, true);assert.deepEqual(a.raw, h.raw);
  assert.deepEqual(a.frames, [{ ts: 100, jpeg: 'jpeg-base64' }]);
  assert.ok(h.calls.filter(([name]) => name === 'IO.read').length > 1);
  assert.equal(h.calls.filter(([name]) => name === 'Tracing.end').length, 1);
  assert.deepEqual(h.calls.slice(-2).map(([name]) => name), ['IO.close', 'detach']);
  assert.equal(h.cdp.listenerCount('Tracing.tracingComplete'), 0);
});

test('truncated, expired or CDP data-loss traces cannot produce a first-paint result and still release stream/session', async () => {
  for (const mode of ['size', 'duration', 'loss']) {
    const h = traceHarness({ events: [{ name: 'Screenshot', ts: 100, args: { snapshot: 'jpeg' } }], dataLossOccurred: mode === 'loss', chunkBytes: 8 });
    const owner = await startLayoutPerformanceTrace(h.page, mode === 'size' ? { maxBytes: 16 } : mode === 'duration' ? { maxDurationMs: 1 } : {});
    if (mode === 'duration') await new Promise(resolve => setTimeout(resolve, 5));
    const result = await owner.stop();
    assert.equal(result.available, false);assert.deepEqual(result.frames, []);
    assert.ok(result.raw.length <= 32 * 1024 * 1024);
    assert.deepEqual(h.calls.slice(-2).map(([name]) => name), ['IO.close', 'detach']);
    assert.equal(h.cdp.listenerCount('Tracing.tracingComplete'), 0);
  }
});

test('CDP unsupported/start rejection is explicit and does not leave a session or listener', async () => {
  const unavailable = await startLayoutPerformanceTrace({ context: () => ({ newCDPSession: async () => { throw new Error('unsupported'); } }) });
  assert.match((await unavailable.stop()).reason, /CDP unavailable/);
  const h = traceHarness({ startError: 'Tracing already started' }), owner = await startLayoutPerformanceTrace(h.page);
  assert.equal((await owner.stop()).available, false);
  assert.deepEqual(h.calls.map(([name]) => name), ['Tracing.start', 'detach']);
  assert.equal(h.cdp.listenerCount('Tracing.tracingComplete'), 0);
  await assert.rejects(startLayoutPerformanceTrace(h.page, { maxBytes: 100 * 1024 * 1024 }));
});

test('trusted-event observer is passive, rejects synthetic/unrelated events, and disposes only its owned marks/listeners', async () => {
  const listeners = new Map(), marks = new Set(['unrelated-product-mark']);
  const window = { FigmaViewerRuntime: { getStateSnapshot: () => ({ pageId: 'layout-perf-small' }) } };
  const document = {
    addEventListener(type, callback, options) { assert.deepEqual({ ...options }, { capture: true, passive: true });listeners.set(type, callback); },
    removeEventListener(type, callback, capture) { assert.equal(capture, true);assert.equal(listeners.get(type), callback);listeners.delete(type); },
  };
  const scope = vm.createContext({ window, document, navigator: { userAgent: 'fixture-only' },
    innerWidth: 1440, innerHeight: 1000, devicePixelRatio: 1,
    performance: { now: () => 10, timeOrigin: 1000, mark: value => marks.add(value), clearMarks: value => marks.delete(value) } });
  const page = { evaluate: async (fn, args) => { scope.args = args;return vm.runInContext(`(${fn.toString()})(args)`, scope); } };
  await installLayoutPerformanceObserver(page, 'unit');
  const ownerKey = '__figmigPrivateLayoutPerformanceObserverV1', owner = window[ownerKey];
  owner.action('width');
  const target = { closest: () => true };
  const event = (type, changes = {}) => Object.freeze({ type, target, isTrusted: true, timeStamp: 8,
    key: '', preventDefault() { assert.fail('Observer must not cancel events'); }, stopPropagation() { assert.fail('Observer must not stop events'); }, ...changes });
  listeners.get('input')(event('input', { isTrusted: false }));
  listeners.get('input')(event('input', { target: { closest: () => false } }));
  assert.equal(owner.snapshot().events.length, 0);
  listeners.get('keydown')(event('keydown', { key: 'Enter' }));
  listeners.get('pointerdown')(event('pointerdown', { pointerId: 1 }));
  listeners.get('pointerup')(event('pointerup', { pointerId: 1, target: { closest: () => false } }));
  assert.equal(owner.snapshot().events.length, 3);
  assert.equal(owner.snapshot().longTaskObserverAvailable, false);
  for (let i = 0; i < 2000; i++) listeners.get('input')(event('input'));
  assert.equal(owner.snapshot().events.length, 2000);
  assert.equal(owner.snapshot().droppedEvents, 3);
  owner.dispose();
  assert.equal(window[ownerKey], undefined);assert.equal(listeners.size, 0);
  assert.deepEqual([...marks], ['unrelated-product-mark']);
});
