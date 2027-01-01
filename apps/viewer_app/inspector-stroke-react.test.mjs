import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { createStrokePresentationFixture, strokeNode, strokePaint } from './viewer-app/inspector-stroke-test-support.mjs';

const { outputFiles } = await build({ stdin: {
  contents: `export * from './src/features/inspector-stroke/store';export * from './src/features/inspector-stroke/pointer-controller';export * from './src/features/inspector-stroke/field-controller';
    export * from './src/features/inspector-stroke/components/atoms/StrokeField';export * from './src/features/inspector-stroke/components/atoms/StrokeChoice';
    export * from './src/features/inspector-stroke/components/organisms/InspectorStroke';
    export * from './src/features/inspector-stroke/components/molecules/StrokeSettings';
    export {createElement} from 'react';export {renderToStaticMarkup} from 'react-dom/server';`,
  resolveDir: fileURLToPath(new URL('.', import.meta.url)),
}, bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic',
banner: { js: `import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});` } });
const api = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const { presenter } = createStrokePresentationFixture();

/** Actual typed store/controller/projector; native ports are explicitly observed.
 * This harness does not claim native geometry, history, renderer or browser QA. */
function fixture(node = strokeNode()) {
  const calls = [], errors = [], captures = new Map(), handles = new Set();
  let revision = 0, sequence = 0, editable = true, available = true;
  const store = api.createInspectorStrokeStore({ report: error => errors.push(error) }), get = store.getState;
  const engine = {
    capture() { calls.push(['capture']);if (!available) return null;const token = `stroke:${++sequence}`;captures.set(token, revision);return token; },
    isCurrent(token) { return captures.get(token) === revision; },
    read(token, ui) { calls.push(['read', token]);return presenter.read({ active: available, node, editable }, ui); },
    release(token) { calls.push(['release', token]);captures.delete(token); },
    begin(token, field, kind, op) { assert.equal(op.isCurrent(), true);const id = `edit:${++sequence}`;handles.add(id);calls.push(['begin', field, kind, id]);return { sessionToken: id, value: field === 'strokeWeight' ? node.strokeWeight : '' }; },
    preview(token, id, value, op) { assert.equal(op.isCurrent(), true);calls.push(['preview', id, value]);return { accepted: true, valid: true }; },
    step(token, id, direction, modifiers, op) { assert.equal(op.isCurrent(), true);calls.push(['step', id, direction, modifiers]);return { accepted: true, valid: true, draft: 'native step' }; },
    finish(token, id, reason, op) { calls.push(['finish', id, reason, op.isCurrent()]);handles.delete(id);return { status: reason === 'cancel' ? 'cancelled' : 'unchanged', accepted: reason === 'cancel' }; },
    execute(token, command, op) { assert.equal(op.isCurrent(), true);calls.push(['execute', command]);return true; },
  };
  return { store, get, engine, calls, errors, handles, connect() { get().connect(engine);return get().sectionToken; },
    replace(next = node) { node = next;revision++; }, readonly() { editable = false;revision++; }, unavailable() { available = false;revision++; } };
}
const count = (h, kind) => h.calls.filter(call => call[0] === kind).length;

test('cold store reads no native state; capture and own publication preserve opaque token and draft', () => {
  const h = fixture();assert.deepEqual(h.calls, []);
  const token = h.connect(), id = h.get().begin(token, 'strokeWeight');
  assert.equal(h.get().input(token, id, '7.25'), true);h.get().publish();
  assert.equal(h.get().sectionToken, token);assert.equal(h.get().edit.draft, '7.25');assert.equal(count(h, 'capture'), 1);
  assert.equal(h.get().snapshot.fields[0].value, 1, 'UI never installs a record from its draft');
  h.get().disconnect();assert.equal(h.handles.size, 0);assert.equal(h.get().snapshot, null);assert.equal(count(h, 'release'), 1);
});

test('raw invalid and composing drafts stay UI-owned; native normalization and validity are authoritative', () => {
  const h = fixture(), token = h.connect(), id = h.get().begin(token, 'strokeWeight');
  h.get().input(token, id, '未', true);assert.equal(count(h, 'preview'), 0);
  h.engine.preview = (_t, _s, raw) => ({ accepted: false, valid: false, draft: raw });
  assert.equal(h.get().input(token, id, 'bad'), false);assert.equal(h.get().edit.draft, 'bad');assert.equal(h.get().edit.valid, false);
  h.engine.preview = () => ({ accepted: true, valid: true, draft: '2.5' });
  assert.equal(h.get().input(token, id, '2+0.5'), true);assert.equal(h.get().edit.draft, '2.5');
});

test('unchanged release can continue while a rejected/false commit cannot run the following command', () => {
  const h = fixture(), token = h.connect();h.get().begin(token, 'strokeWeight');
  assert.equal(h.get().command(token, { kind: 'choice', id: 'set-stroke-align', value: 'OUTSIDE' }), true);
  for (const completion of [{ status: 'rejected', accepted: false }, { status: 'committed', accepted: false }]) {
    h.get().begin(token, 'strokeWeight');h.engine.finish = () => completion;
    assert.equal(h.get().command(token, { kind: 'choice', id: 'set-stroke-align', value: 'CENTER' }), false);
  }
  assert.equal(count(h, 'execute'), 1);
});

test('native lease retirement/ABA and permission refresh retire old sessions; stale blur never follows a new capture', () => {
  for (const retire of [h => h.replace(), h => { h.replace();h.replace(); }, h => h.readonly(), h => h.unavailable()]) {
    const h = fixture(), token = h.connect(), id = h.get().begin(token, 'strokeWeight');
    h.get().input(token, id, '8');retire(h);h.get().publish();
    assert.notEqual(h.get().sectionToken, token);assert.equal(h.get().input(token, id, '20'), false);
    assert.equal(h.get().finish(token, id, 'blur'), null);
    assert.deepEqual(h.calls.find(call => call[0] === 'finish').slice(2), ['cancel', false]);
    assert.equal(h.handles.size, 0);
  }
});

test('a reentrant native current check cannot publish or mutate after replacing its UI owner', () => {
  const h = fixture(), token = h.connect(), original = h.engine.isCurrent;
  let first = true;
  h.engine.isCurrent = value => {
    const accepted = original(value);
    if (first) { first = false;h.get().disconnect(); }
    return accepted;
  };
  assert.equal(h.get().begin(token, 'strokeWeight'), null);
  assert.equal(h.get().sectionToken, null);assert.equal(h.get().snapshot, null);assert.equal(count(h, 'begin'), 0);
});

test('capabilities reject read-only, unsupported choice, connector alignment and mixed scrubbing before native begin', () => {
  const h = fixture(), token = h.connect();
  assert.equal(h.get().command(token, { kind: 'choice', id: 'set-stroke-align', value: 'invented' }), false);
  assert.equal(h.get().command(token, { kind: 'swap-endpoints' }), false);
  h.readonly();h.get().publish();const readOnly = h.get().sectionToken;
  assert.equal(h.get().begin(readOnly, 'strokeWeight'), null);
  assert.equal(h.get().command(readOnly, { kind: 'choice', id: 'set-stroke-align', value: 'OUTSIDE' }), false);
  assert.equal(h.get().changeUi(readOnly, { settingsOpen: true }), true, 'inspection remains available');
  const c = fixture(strokeNode({ type: 'CONNECTOR' })), ct = c.connect();
  assert.equal(c.get().command(ct, { kind: 'choice', id: 'set-stroke-align', value: 'CENTER' }), false);
  const m = fixture(strokeNode({ __mixedSelection: true, __mixedSelectionValues: { strokes: { compatible: true } }, __mixedSelectionEntries: [] })), mt = m.connect();
  assert.equal(m.get().begin(mt, 'strokeWeight', 'scrub'), null);assert.ok(m.get().begin(mt, 'strokeWeight'));
});

test('native preview publication cannot start a competing edit; reentrant retirement cancels the exact handle', () => {
  const h = fixture(), token = h.connect(), id = h.get().begin(token, 'strokeWeight');
  h.engine.preview = (_t, _s, _v, op) => {
    h.get().publish();assert.equal(h.get().begin(token, 'strokeWeight'), null);
    h.get().disconnect();assert.equal(op.isCurrent(), false);return { accepted: true, valid: true };
  };
  assert.equal(h.get().input(token, id, '2'), false);assert.equal(h.get().sectionToken, null);
  assert.equal(h.handles.size, 0);assert.equal(count(h, 'finish'), 1);assert.equal(count(h, 'release'), 1);
});

test('native scope retirement during begin or command cannot publish a stale success', () => {
  const h = fixture(), token = h.connect(), begin = h.engine.begin;
  h.engine.begin = (...args) => { const result = begin(...args);h.replace();return result; };
  assert.equal(h.get().begin(token, 'strokeWeight'), null);assert.equal(h.handles.size, 0);
  const next = h.get().sectionToken;
  h.engine.execute = () => { h.replace();return true; };
  assert.equal(h.get().command(next, { kind: 'choice', id: 'set-stroke-align', value: 'OUTSIDE' }), false);
  assert.notEqual(h.get().sectionToken, next);
});

test('throwing preview/read/terminal releases only the captured owner and reports its error', () => {
  for (const port of ['preview', 'read', 'finish']) {
    const h = fixture(), token = h.connect(), id = h.get().begin(token, 'strokeWeight'), original = h.engine[port];
    let first = true;
    h.engine[port] = (...args) => { if (first) { first = false;throw new Error(port); } return original(...args); };
    if (port === 'preview') h.get().input(token, id, '3');
    else if (port === 'read') h.get().publish();
    else h.get().finish(token, id, 'enter');
    assert.equal(h.errors.length, 1, port);assert.equal(h.handles.size, 0, port);
    assert.equal(h.calls.filter(call => call[0] === 'release' && call[1] === token).length, 1, port);
  }
});

test('controller suppresses stale blur/teardown, keeps IME raw and forwards native step modifiers unchanged', () => {
  const h = fixture(), token = h.connect(), old = api.createStrokeFieldController(h.store, token, () => false);
  old.field('strokeWeight', { kind: 'focus' });old.field('strokeWeight', { kind: 'composition-start', value: '未' });
  assert.equal(old.field('strokeWeight', { kind: 'key', event: { key: 'Enter', nativeEvent: { isComposing: true } } }), false);
  assert.equal(count(h, 'preview'), 0);
  old.field('strokeWeight', { kind: 'composition-end', value: '3' });assert.equal(count(h, 'preview'), 1);
  const newer = api.createStrokeFieldController(h.store, token, () => false);
  newer.field('strokeWeight', { kind: 'focus' });const edit = h.get().edit;
  assert.equal(old.field('strokeWeight', { kind: 'blur' }), false);old.dispose();assert.equal(h.get().edit, edit);
  assert.equal(newer.field('strokeWeight', { kind: 'key', event: { key: 'ArrowUp', nativeEvent: {}, shiftKey: true, altKey: true } }), true);
  assert.deepEqual(h.calls.find(call => call[0] === 'step').slice(2), [1, { shift: true, alt: true }]);
  newer.dispose();assert.equal(h.handles.size, 0);
});

test('completed Enter and Escape retain only their focused field permission to begin a subsequent gesture', () => {
  const h = fixture(), token = h.connect(), fields = api.createStrokeFieldController(h.store, token, () => false);
  const key = value => ({ kind: 'key', event: { key: value, nativeEvent: {} } });
  assert.equal(fields.field('strokeWeight', { kind: 'input', value: '4' }), false, 'unfocused input cannot start a transaction');
  assert.equal(fields.field('strokeWeight', { kind: 'focus' }), true);
  fields.field('strokeWeight', { kind: 'input', value: '4' });assert.equal(fields.field('strokeWeight', key('Enter')), true);
  assert.equal(h.get().edit, null);assert.equal(count(h, 'begin'), 1);
  assert.equal(fields.field('strokeWeight', { kind: 'input', value: '5' }), true);assert.equal(count(h, 'begin'), 2);
  assert.equal(fields.field('strokeWeight', key('Escape')), true);
  assert.equal(fields.field('strokeWeight', key('ArrowUp')), true);assert.equal(count(h, 'begin'), 3);
  assert.equal(fields.field('strokeWeight', key('Enter')), true);
  fields.field('strokeWeight', { kind: 'blur' });
  assert.equal(fields.field('strokeWeight', { kind: 'input', value: '6' }), false, 'blur ends the retained focus permission');
  assert.equal(count(h, 'begin'), 3);fields.dispose();assert.deepEqual(h.errors, []);
});

test('SSR uses actual Atomic controls, shared forward paint rows and explicit disabled capabilities', () => {
  const h = fixture(strokeNode({ type: 'CONNECTOR', strokeType: 'DYNAMIC', strokes: [strokePaint('#112233'), strokePaint('#aabbcc')] }));
  const token = h.connect();h.get().changeUi(token, { settingsOpen: true });
  const sectionMarkup = api.renderToStaticMarkup(api.createElement(api.InspectorStroke, {
    snapshot: h.get().snapshot, ui: h.get().ui, edit: h.get().edit,
    fields: { field() {}, scrub() { return false; } }, paints: { command() {}, field() {}, scrub() { return false; }, reorder() { return false; } },
    command() {}, changeUi() {},
  }));
  const markup = sectionMarkup + api.renderToStaticMarkup(api.createElement(api.StrokeSettings, { settings: h.get().snapshot.settings, edit: null, callbacks: { field() {}, scrub() { return false; } }, menu: null, changeMenu() {}, command() {}, close() {} }));
  assert.match(markup, /aria-label="Stroke align"[^>]*disabled/);
  assert.doesNotMatch(sectionMarkup, /role="dialog"/, 'Settings belongs to the host portal, not an inline second owner');
  assert.ok(markup.indexOf('value="112233"') < markup.indexOf('value="AABBCC"'));
  assert.match(markup, /role="dialog" aria-label="Stroke settings"/);
  for (const value of ['75%', '30%', '50%']) assert.ok(markup.includes(`value="${value}"`));
  assert.match(markup, /aria-label="Start point"/);assert.match(markup, /aria-label="End point"/);
  assert.doesNotMatch(markup, /data-design-action=|data-design-menu-trigger=|data-design-stroke-field=|dangerouslySetInnerHTML/);
});

test('actual input atom isolates composing keys without issuing a native callback', () => {
  const field = presenter.read({ active: true, node: strokeNode(), editable: true }).fields[0], calls = [];
  const tree = api.StrokeField({ field, edit: null, callbacks: { field: (...args) => { calls.push(args);return true; }, scrub: () => false } });
  const input = tree.props.children.find(child => child?.type === 'input');let stopped = 0, prevented = 0;
  const event = { key: 'Enter', nativeEvent: { isComposing: true }, stopPropagation() { stopped++; }, preventDefault() { prevented++; } };
  input.props.onKeyDown(event);assert.equal(calls.length, 0);assert.equal(stopped, 1);assert.equal(prevented, 0);
  input.props.onKeyDown({ ...event, nativeEvent: {} });assert.equal(calls.length, 1);assert.equal(prevented, 1);
});

test('stroke weight uses the pointerup coordinate when no move was delivered', () => {
  const h = fixture(), token = h.connect(), win = new EventTarget();
  const controller = api.createStrokePointerController(h.store, token, win);
  const handle = Object.assign(new EventTarget(), {
    classList: { add() {}, remove() {} },
    setPointerCapture() {}, hasPointerCapture() { return false; },
  });
  assert.ok(controller.begin('strokeWeight', { button: 0, pointerId: 7, clientX: 100, currentTarget: handle }));
  win.dispatchEvent(Object.assign(new Event('pointerup'), { pointerId: 7, clientX: 104 }));
  assert.deepEqual(h.calls.filter(row => row[0] === 'preview').map(row => row[2]), [17]);
  assert.equal(count(h, 'finish'), 1);
  controller.dispose();
});
