import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { createInspectorFillPresentation } from './viewer-app/inspector-fill-presentation.js';

const built = await build({ entryPoints: [new URL('./src/main.tsx', import.meta.url).pathname], bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic',
  plugins: [{ name: 'fill-bootstrap-renderer', setup(builder) {
    builder.onResolve({ filter: /^react-dom(?:\/client)?$/ }, args => args.importer.includes('/node_modules/react-dom/') ? undefined : { path: args.path, namespace: 'bootstrap' });
    builder.onLoad({ filter: /.*/, namespace: 'bootstrap' }, () => ({ contents: `import {createElement} from 'react';import {renderToStaticMarkup} from 'react-dom/server';import {InspectorFillSection} from './src/components/organisms/InspectorFillSection';globalThis.__renderFill=snapshot=>renderToStaticMarkup(createElement(InspectorFillSection,{snapshot,callbacks:{command(){},field(){},scrub(){},reorder(){}}}));export const createRoot=node=>({render:element=>globalThis.__mount(node,element,node.id==='editor-inspector-frame-root'?renderToStaticMarkup(element):'')});export const createPortal=x=>x;export const flushSync=callback=>callback();`, loader: 'js', resolveDir: new URL('.', import.meta.url).pathname }));
  } }],
});
const frameIds = ['editor-inspector-section-parking', 'editor-inspector-position-root', 'editor-inspector-layout-root', 'editor-inspector-appearance-root', 'editor-inspector-fill-root', 'viewer-comments-shell'];
function bootstrap(mode = 'editor') {
  const nodes = new Map(), mounts = [];
  const node = id => { if (!nodes.has(id)) nodes.set(id, { id, dataset: {}, isConnected: true });return nodes.get(id); };
  const window = {}, document = { documentElement: { dataset: { figmigSurface: mode === 'player' ? 'prototype' : 'design' } },
    getElementById(id) {
      if (mode === 'missing' && ['editor-inspector-frame-root', 'editor-paint-editor-root'].includes(id)) return null;
      if (frameIds.includes(id)) return nodes.get(id) || null;
      return node(id);
    } };
  const sandbox = { window, document, console, process,
    require: createRequire(import.meta.url), module: { exports: {} }, exports: {}, AbortController, URL,
    setTimeout, clearTimeout, setImmediate, clearImmediate, queueMicrotask, Buffer, TextEncoder, TextDecoder, ReadableStream,
    __mount(host, element, html) {
      mounts.push({ host, element });host.html = html;
      for (const [, id] of html.matchAll(/\bid="([^"]+)"/g)) { assert.equal(nodes.has(id), false, `duplicate ${id}`);node(id); }
    } };
  vm.runInNewContext(Buffer.from(built.outputFiles[0].contents).toString(), sandbox, { timeout: 10000 });
  return { ui: window.FigmigEditorUI, nodes, mounts, store: id => mounts.find(mount => mount.host.id === id)?.element.props.store,
    renderFill: snapshot => sandbox.__renderFill(snapshot) };
}
function paintEngine(collection) {
  const calls = [];let live = false, epoch = 0, captured = 0, target;
  return { calls, retire() { epoch++; },
    open(next) { calls.push(['open', next]);target = next;live = true;captured = epoch;return 'native-token'; },
    isCurrent: token => live && token === 'native-token' && epoch === captured,
    read: () => ({ target: { collection, sourceIndex: target.index, gradientStopIndex: null, createMissing: false }, metrics: { width: 240, height: 500 } }),
    close(token, reason) { calls.push(['close', token, reason]);live = false; },
    begin(token, control, kind, operation) { assert.equal(operation.editorToken, token);assert.equal(operation.isCurrent(), true);calls.push(['begin', kind]);return { token: 'native-session', value: '60' }; },
    preview: (_token, _session, _value, operation) => ({ valid: operation.isCurrent(), accepted: operation.isCurrent() }),
    finish(token, session, reason, operation) { calls.push(['finish', token, session, reason, operation.isCurrent()]);return { status: operation.isCurrent() ? 'cancelled' : 'released', accepted: operation.isCurrent() }; },
    execute: () => true, request: async () => false,
  };
}
function fillEngine({ readPaintUi = () => ({}), node = { id: 'shape', type: 'RECTANGLE', fills: [{ type: 'SOLID', color: '#123456', opacity: .6 }] } } = {}) {
  const calls = [];
  const projector = createInspectorFillPresentation({ clamp: (n, a, b) => Math.max(a, Math.min(b, n)), paintDisplayColor: paint => paint.color,
    paintPreviewBackground: paint => paint.color, colorHexToken: value => value.slice(1).toUpperCase(), assetPreviewUrlForPaint: () => '', designVariableNameForPaint: () => '' });
  let live = false;
  return { calls, capture() { calls.push('capture');live = true;return 'section'; }, isCurrent: token => token === 'section' && live,
    read(_token, ui) { calls.push('read');return projector.read({ active: true, node, editable: true }, { ...ui, ...readPaintUi() }); },
    release() { calls.push('release');live = false; }, begin() { calls.push('begin');return { sessionToken: 'field', value: '60' }; },
    preview: () => ({ valid: true, accepted: true }),
    finish(_token, _session, reason, op) { calls.push(['finish', reason, op.isCurrent()]);return { status: 'cancelled', accepted: op.isCurrent() }; },
    autocomplete: () => null, execute: () => true, capturePicker: () => 'handoff', releasePicker() {},
  };
}
const anchor = () => ({ isConnected: true, getBoundingClientRect: () => ({ left: 1200, right: 1224, top: 300, width: 24, height: 24 }) });
const fillPorts = () => ({ openPaintEditor: () => true, inspectorBounds: () => ({ right: 1400 }) });

test('actual bootstrap mounts one retained Fill island and shared Paint host alongside existing Inspector roots', () => {
  const h = bootstrap(), fill = fillEngine(), host = h.nodes.get('editor-inspector-fill-root');
  assert.ok(host);assert.match(h.nodes.get('editor-inspector-frame-root').html, /id="editor-inspector-fill-root" style="display:contents"/);
  assert.equal(h.mounts.filter(mount => mount.host === host).length, 1);
  assert.equal(h.mounts.find(mount => mount.host === host).element.type.name, 'InspectorFillHost');
  assert.equal(h.mounts.filter(mount => mount.host.id === 'editor-paint-editor-root').length, 1);
  const count = h.mounts.length;h.ui.connectInspectorFill(fill, fillPorts());assert.equal(h.ui.isInspectorFillReady(), true);
  const reads = fill.calls.filter(call => call === 'read').length;
  for (let i = 0; i < 10; i++) assert.deepEqual(JSON.parse(JSON.stringify(h.ui.readInspectorFillUi())), { open: null, autocomplete: null });
  assert.equal(fill.calls.filter(call => call === 'read').length, reads, 'UI read is cheap and never projects');
  h.ui.publishInspectorFill();h.ui.disconnectInspectorFill();assert.equal(h.mounts.length, count);assert.equal(h.nodes.get(host.id), host);
});

test('player and missing hosts stay cold without native capture or detached Fill/Paint roots', () => {
  for (const mode of ['player', 'missing']) {
    const h = bootstrap(mode), fill = fillEngine(), paint = paintEngine('drawColor');
    h.ui.connectInspectorFill(fill, fillPorts());h.ui.publishInspectorFill();h.ui.cancelInspectorFillInteractions();h.ui.disconnectInspectorFill();
    assert.equal(h.ui.isInspectorFillReady(), false);assert.equal(h.nodes.has('editor-inspector-fill-root'), false);
    assert.equal(h.ui.connectPaintEditor(paint), false);assert.equal(h.ui.registerPaintEditorEngine(['fills'], paint), false);
    assert.equal(h.ui.openPaintEditor({ collection: 'fills', index: 0 }, anchor()), false);
    h.ui.finishPaintEditor();h.ui.disconnectPaintEditor();assert.deepEqual(fill.calls, []);assert.deepEqual(paint.calls, []);
    assert.deepEqual(scalar(h.ui.readInspectorFillPaintUi()), CLOSED_PAINT);
    assert.equal(h.mounts.some(mount => ['editor-paint-editor-root', 'editor-inspector-fill-root'].includes(mount.host.id)), false);
  }
});

test('registering captured Fill preserves active Draw draft; scoped disconnect leaves other native routes ready', () => {
  const h = bootstrap(), draw = paintEngine('drawColor'), fill = paintEngine('fills'), store = h.store('editor-paint-editor-root');
  assert.equal(h.ui.connectPaintEditor(draw), true);h.ui.openPaintEditor({ collection: 'drawColor', index: 0 }, anchor());
  store.getState().begin({ kind: 'field', field: 'opacity' });store.getState().setDraft('25');const token = store.getState().editorToken;
  h.ui.registerPaintEditorEngine(['fills', 'strokes'], fill);assert.equal(store.getState().editorToken, token);assert.equal(store.getState().edit.draft, '25');
  assert.equal(h.ui.finishPaintEditor('cancel', ['fills']), null);assert.equal(store.getState().edit.draft, '25');
  h.ui.disconnectPaintEditor(['fills', 'strokes']);assert.equal(h.ui.isPaintEditorOpen('drawColor'), true);
  assert.equal(h.ui.isPaintEditorReady('fills'), false);assert.equal(draw.calls.some(call => call[0] === 'finish'), false);
  assert.equal(h.ui.isPaintEditorReady(), true);
  h.ui.disconnectPaintEditor();assert.equal(h.ui.isPaintEditorReady(), false);
  assert.equal(h.ui.isPaintEditorReady('drawColor'), false);assert.equal(h.ui.isPaintEditorOpen(), false);
});

test('native finish bridge handles active pointers before epoch retirement without retiring the picker early', () => {
  const h = bootstrap(), fill = paintEngine('fills'), store = h.store('editor-paint-editor-root');
  h.ui.registerPaintEditorEngine(['fills'], fill);h.ui.openPaintEditor({ collection: 'fills', index: 0, captureToken: 'opaque' }, anchor());
  store.getState().begin({ kind: 'alpha' }, 9);store.getState().previewPointer(9, .25);
  assert.equal(h.ui.finishPaintEditor('cancel', ['fills']).status, 'cancelled');
  assert.deepEqual(fill.calls.find(call => call[0] === 'finish').slice(1), ['native-token', 'native-session', 'cancel', true]);
  assert.equal(h.ui.isPaintEditorOpen('fills'), true);assert.equal(store.getState().edit, null);
  fill.retire();h.ui.publishPaintEditor();assert.equal(h.ui.isPaintEditorOpen('fills'), false);
});

test('active registration replacement cancels before closing the old engine, and reentry keeps newer registration', () => {
  const h = bootstrap(), first = paintEngine('fills'), skipped = paintEngine('fills'), newer = paintEngine('fills'), store = h.store('editor-paint-editor-root');
  h.ui.registerPaintEditorEngine(['fills'], first);h.ui.openPaintEditor({ collection: 'fills', index: 0 }, anchor());
  store.getState().begin({ kind: 'alpha' }, 7);
  const terminal = first.finish;first.finish = (...args) => { const result = terminal(...args);h.ui.registerPaintEditorEngine(['fills'], newer);return result; };
  assert.equal(h.ui.registerPaintEditorEngine(['fills'], skipped), false);
  assert.equal(first.calls.find(call => call[0] === 'finish').at(-1), true);
  assert.equal(h.ui.openPaintEditor({ collection: 'fills', index: 0 }, anchor()), true);
  assert.equal(newer.calls.filter(call => call[0] === 'open').length, 1);assert.deepEqual(skipped.calls, []);
});

test('Fill cancellation finishes its current native row lease and clears transient UI without touching Draw', () => {
  const h = bootstrap(), fill = fillEngine(), draw = paintEngine('drawColor'), store = h.store('editor-inspector-fill-root');
  h.ui.connectInspectorFill(fill, fillPorts());h.ui.connectPaintEditor(draw);h.ui.openPaintEditor({ collection: 'drawColor', index: 0 }, anchor());
  const token = store.getState().sectionToken;store.getState().begin(token, { collection: 'fills', sourceIndex: 0 }, 'opacity', 7);
  h.ui.cancelInspectorFillInteractions();assert.deepEqual(fill.calls.find(Array.isArray), ['finish', 'cancel', true]);
  assert.equal(store.getState().edit, null);assert.equal(h.ui.isPaintEditorOpen('drawColor'), true);assert.equal(draw.calls.some(call => call[0] === 'finish'), false);
});

test('main forwards entrance-specific placement privately and retains the captured return-focus element', () => {
  const h = bootstrap(), fill = paintEngine('fills'), store = h.store('editor-paint-editor-root'), element = anchor();
  h.ui.registerPaintEditorEngine(['fills'], fill);let calls = 0;
  h.ui.openPaintEditor({ collection: 'fills', index: 0 }, element, { placement(_token, snapshot, viewport) { calls++;assert.equal(snapshot.target.collection, 'fills');return { left: viewport.width - 500, top: 81 }; } });
  const ports = h.mounts.find(mount => mount.host.id === 'editor-paint-editor-root').element.props.ports;
  assert.deepEqual(ports.placement(store.getState().editorToken, store.getState().snapshot, { width: 1400, height: 900 }), { left: 900, top: 81 });
  assert.equal(ports.returnFocus(store.getState().editorToken), element);assert.equal(calls, 1);
  assert.equal('placement' in store.getState(), false);
});

const scalar = value => JSON.parse(JSON.stringify(value));
const CLOSED_PAINT = { editor: null, libraryCollection: null };
const reads = engine => engine.calls.filter(call => call === 'read').length;
function linkedFill(options = {}) {
  const h = bootstrap(), native = paintEngine('fills'), draw = paintEngine('drawColor');
  const fill = fillEngine({ ...options, readPaintUi: () => h.ui.readInspectorFillPaintUi() });
  h.ui.registerPaintEditorEngine(['fills', 'strokes'], native);h.ui.connectPaintEditor(draw);
  h.ui.connectInspectorFill(fill, fillPorts());
  return { ...h, fill, native, draw, get: () => h.store('editor-inspector-fill-root').getState(), paint: () => h.store('editor-paint-editor-root').getState() };
}
const rowActive = h => h.get().snapshot.rows.filter(row => row.active).map(row => row.sourceIndex);

test('canonical shared picker publishes the exact source row, including the busy section handoff, and clears on close', () => {
  const h = linkedFill({ node: { id: 'shape', type: 'RECTANGLE', fills: [
    { type: 'SOLID', color: '#123456' }, { type: 'SOLID', color: '#654321' },
  ] } });
  assert.deepEqual(scalar(h.ui.readInspectorFillPaintUi()), CLOSED_PAINT);assert.deepEqual(scalar(rowActive(h)), []);
  const before = reads(h.fill), token = h.get().sectionToken;
  assert.equal(h.get().picker(token, { kind: 'editor', target: { collection: 'fills', sourceIndex: 1 } },
    captured => h.ui.openPaintEditor({ collection: 'fills', index: 1, captureToken: captured }, anchor())), true);
  assert.equal(reads(h.fill), before + 1, 'one publication after the busy captured handoff');
  assert.deepEqual(scalar(rowActive(h)), [1]);assert.equal(h.get().snapshot.rows[0].sourceIndex, 1, 'Fill display order remains reversed');
  assert.deepEqual(scalar(h.ui.readInspectorFillPaintUi()), { editor: { collection: 'fills', sourceIndex: 1 }, libraryCollection: null });
  const html = h.renderFill(h.get().snapshot);
  assert.match(html, /class="design-fill-row is-active is-reorderable" data-inspector-fill-row="fills" data-inspector-fill-index="1"/);
  assert.match(html, /data-inspector-fill-action="open-editor" aria-haspopup="dialog" aria-expanded="true"/);
  assert.equal(h.get().snapshot.header.libraryOpen, false);
  const openedReads = reads(h.fill);h.ui.closePaintEditor();
  assert.equal(reads(h.fill), openedReads + 1);assert.deepEqual(scalar(rowActive(h)), []);
  assert.deepEqual(scalar(h.ui.readInspectorFillPaintUi()), CLOSED_PAINT);
  assert.doesNotMatch(h.renderFill(h.get().snapshot), /data-inspector-fill-action="open-editor" aria-haspopup="dialog" aria-expanded="true"/);
});

test('apply-style entrance activates header/style only, including missing paint, independently from the picker tab', () => {
  for (const node of [
    { id: 'shape', type: 'RECTANGLE', fills: [] },
    { id: 'shape', type: 'RECTANGLE', fills: [{ type: 'SOLID', color: '#123456' }] },
    { id: 'shape', type: 'RECTANGLE', fills: [{ type: 'SOLID', color: '#123456' }], fillStyleRef: 'style', fillStyleName: 'Surface' },
  ]) {
    const h = linkedFill({ node });
    assert.equal(h.ui.openPaintEditor({ collection: 'fills', index: 0, entrance: 'apply-style', captureToken: 'private' }, anchor()), true);
    assert.deepEqual(scalar(h.ui.readInspectorFillPaintUi()), { editor: null, libraryCollection: 'fills' });
    assert.deepEqual(scalar(rowActive(h)), []);assert.equal((h.get().snapshot.header || h.get().snapshot.style).libraryOpen, true);
    assert.match(h.renderFill(h.get().snapshot), /is-open/);assert.match(h.renderFill(h.get().snapshot), /aria-expanded="true"/);
    const count = reads(h.fill);h.paint().selectTab('libraries');h.paint().selectTab('custom');
    assert.equal(reads(h.fill), count, 'tab selection is not an entrance replacement');
    assert.equal((h.get().snapshot.header || h.get().snapshot.style).libraryOpen, true);
    h.ui.closePaintEditor();assert.equal((h.get().snapshot.header || h.get().snapshot.style).libraryOpen, false);
  }
});

test('picker searches/models/drafts and nested UI keep active row without redundant Fill publication', () => {
  const h = linkedFill();h.ui.openPaintEditor({ collection: 'fills', index: 0 }, anchor());
  const count = reads(h.fill), snapshot = h.get().snapshot;
  for (let i = 0; i < 8; i++) h.paint().updateUi({ librarySearch: `query${i}`, model: i % 2 ? 'hex' : 'rgb', contrastOpen: !!(i % 2) });
  h.paint().selectTab('libraries');h.paint().begin({ kind: 'field', field: 'opacity' });h.paint().setDraft('42');h.ui.publishPaintEditor();
  assert.equal(reads(h.fill), count);assert.equal(h.get().snapshot, snapshot);assert.deepEqual(scalar(rowActive(h)), [0]);
  assert.deepEqual(scalar(h.ui.readInspectorFillPaintUi()), { editor: { collection: 'fills', sourceIndex: 0 }, libraryCollection: null });
  assert.equal(h.get().ui.editor, undefined, 'no mirrored picker state in Fill UI');
});

test('switching row, Draw, registration and disconnect clears only the current Fill presentation', () => {
  const h = linkedFill();h.ui.openPaintEditor({ collection: 'fills', index: 0 }, anchor());
  const first = h.paint().editorToken;h.ui.openPaintEditor({ collection: 'fills', index: 0, entrance: 'apply-style' }, anchor());
  assert.notEqual(h.paint().editorToken, first);assert.equal(h.get().snapshot.header.libraryOpen, true);assert.deepEqual(scalar(rowActive(h)), []);
  h.ui.openPaintEditor({ collection: 'drawColor', index: 0 }, anchor());
  assert.equal(h.get().snapshot.header.libraryOpen, false);assert.deepEqual(scalar(h.ui.readInspectorFillPaintUi()), CLOSED_PAINT);
  const count = reads(h.fill);h.ui.disconnectPaintEditor(['fills', 'strokes']);
  assert.equal(reads(h.fill), count);assert.equal(h.ui.isPaintEditorOpen('drawColor'), true);
  h.ui.registerPaintEditorEngine(['fills'], h.native);h.ui.openPaintEditor({ collection: 'fills', index: 0 }, anchor());
  h.ui.disconnectPaintEditor(['fills']);assert.deepEqual(scalar(rowActive(h)), []);assert.equal(h.ui.isPaintEditorOpen(), false);
  h.ui.registerPaintEditorEngine(['fills'], h.native);h.ui.openPaintEditor({ collection: 'fills', index: 0 }, anchor());
  h.ui.registerPaintEditorEngine(['fills'], paintEngine('fills'));
  assert.deepEqual(scalar(rowActive(h)), []);assert.deepEqual(scalar(h.ui.readInspectorFillPaintUi()), CLOSED_PAINT);
});

test('scalar reader is frozen/private and fails closed on foreign native scope before repaint; failed opens never activate', () => {
  const h = linkedFill();h.ui.openPaintEditor({ collection: 'fills', index: 0, captureToken: 'never-public' }, anchor());
  const view = h.ui.readInspectorFillPaintUi(), count = reads(h.fill);
  assert.equal(Object.isFrozen(view), true);assert.equal(Object.isFrozen(view.editor), true);
  assert.equal(JSON.stringify(view).includes('never-public'), false);
  for (let i = 0; i < 5; i++) h.ui.readInspectorFillPaintUi();assert.equal(reads(h.fill), count, 'scalar read never publishes/projects');
  h.native.retire();assert.deepEqual(scalar(h.ui.readInspectorFillPaintUi()), CLOSED_PAINT);
  h.ui.publishPaintEditor();assert.deepEqual(scalar(rowActive(h)), []);
  const broken = paintEngine('fills');broken.read = () => null;h.ui.registerPaintEditorEngine(['fills'], broken);
  const retiredReads = reads(h.fill);assert.equal(h.ui.openPaintEditor({ collection: 'fills', index: 0 }, anchor()), false);
  assert.equal(reads(h.fill), retiredReads);assert.deepEqual(scalar(rowActive(h)), []);
  h.ui.disconnectInspectorFill();const disconnectedReads = reads(h.fill);h.ui.closePaintEditor();assert.equal(reads(h.fill), disconnectedReads);
});

test('direct canonical store disconnect/reconnect and mismatched snapshot never leave a stale active row', () => {
  const h = linkedFill();h.ui.openPaintEditor({ collection: 'fills', index: 0 }, anchor());
  h.paint().disconnect();assert.deepEqual(scalar(rowActive(h)), []);assert.deepEqual(scalar(h.ui.readInspectorFillPaintUi()), CLOSED_PAINT);
  h.ui.registerPaintEditorEngine(['fills'], h.native);h.ui.openPaintEditor({ collection: 'fills', index: 0 }, anchor());
  assert.deepEqual(scalar(rowActive(h)), [0]);
  const original = h.native.read;h.native.read = (...args) => ({ ...original(...args), target: { collection: 'fills', sourceIndex: 1 } });
  h.ui.publishPaintEditor();assert.deepEqual(scalar(rowActive(h)), []);assert.deepEqual(scalar(h.ui.readInspectorFillPaintUi()), CLOSED_PAINT);
  h.native.read = original;h.ui.publishPaintEditor();assert.deepEqual(scalar(rowActive(h)), [0]);
});

test('reentrant native validation cannot publish an outgoing active row over a newer Draw route', () => {
  const h = linkedFill();h.ui.openPaintEditor({ collection: 'fills', index: 0 }, anchor());
  const current = h.native.isCurrent;let armed = true;
  h.native.isCurrent = token => { if (armed) { armed = false;h.ui.openPaintEditor({ collection: 'drawColor', index: 0 }, anchor()); }return current(token); };
  assert.deepEqual(scalar(h.ui.readInspectorFillPaintUi()), CLOSED_PAINT);
  assert.equal(h.ui.isPaintEditorOpen('drawColor'), true);assert.deepEqual(scalar(rowActive(h)), []);
  const count = reads(h.fill);h.paint().updateUi({ librarySearch: 'new owner' });
  assert.equal(reads(h.fill), count);assert.deepEqual(scalar(h.ui.readInspectorFillPaintUi()), CLOSED_PAINT);
});
