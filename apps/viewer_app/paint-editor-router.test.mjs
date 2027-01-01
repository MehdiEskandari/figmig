import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createRecordPaintTestHarness } from './viewer-app/paint-editor-record-test-support.mjs';
const built = await build({ stdin: { contents: `export {createPaintEditorStore} from './store';export {createPaintEditorEngineRouter} from './engine-router';`,
  resolveDir: new URL('./src/features/paint-editor/', import.meta.url).pathname, loader: 'ts' }, bundle: true, write: false, platform: 'node', format: 'esm' });
const { createPaintEditorStore, createPaintEditorEngineRouter } = await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].contents).toString('base64')}`);
const field = { kind: 'field', field: 'hex' };
function engine(collection) {
  const calls = [];let current = false;
  return { calls,
    open(target) { calls.push(['open', target]);current = true;return 'same-token'; },
    initialUi(token) { assert.equal(token, 'same-token');return { tab: 'custom' }; },
    isCurrent: token => current && token === 'same-token',
    read(token) { assert.equal(token, 'same-token');return { target: { collection, index: 0 }, metrics: { width: 240, height: 500 } }; },
    readNested(token, ui, index) { assert.equal(token, 'same-token');return { target: { collection, index: 0, gradientStopIndex: index }, ui }; },
    close(token, reason) { calls.push(['close', token, reason]);current = false; },
    begin(token, control, kind, op) { calls.push(['begin', token, control, kind, op]);assert.equal(op.editorToken, token);assert.equal(op.isCurrent(), true);return { token: 'same-session', value: '112233' }; },
    preview(token, session, value, op) { calls.push(['preview', token, session, value, op]);return { valid: op.isCurrent(), accepted: op.isCurrent() }; },
    finish(token, session, reason, op) { calls.push(['finish', token, session, reason, op.isCurrent()]);return { status: op.isCurrent() ? 'cancelled' : 'released', accepted: op.isCurrent() }; },
    execute(token, command, op) { calls.push(['execute', token, command]);return op.isCurrent(); },
    request: async (_token, _request, op) => op.isCurrent(),
  };
}
function harness() { const router = createPaintEditorEngineRouter(), store = createPaintEditorStore();store.getState().connect(router.engine);return { router, store, get: () => store.getState() }; }

test('router delivers a Pencil terminal library receipt through the typed store and retires only its original route', () => {
  const h = harness(), pencil = engine('designPencilStrokes');h.router.register(['designPencilStrokes'], pencil);
  assert.equal(h.get().open({ collection: 'designPencilStrokes', index: 1 }), true);const token = h.get().editorToken;
  pencil.execute = () => ({ accepted: true, closed: true });
  assert.equal(h.get().execute({ kind: 'library-selection', entryType: 'style', id: 'captured-style' }), true);
  assert.equal(h.get().editorToken, null);assert.equal(h.get().snapshot, null);assert.equal(h.router.collection(token), null);
  assert.deepEqual(pencil.calls.filter(call => call[0] === 'close'), [['close', 'same-token', 'close']]);
});

test('Pencil terminal receipt cannot borrow a replaced router registration', () => {
  const h = harness(), pencil = engine('designPencilStrokes'), next = engine('designPencilStrokes');
  h.router.register(['designPencilStrokes'], pencil);h.get().open({ collection: 'designPencilStrokes', index: 1 });
  pencil.execute = () => { h.router.register(['designPencilStrokes'], next);return { accepted: true, closed: true }; };
  assert.equal(h.get().execute({ kind: 'library-selection', entryType: 'style', id: 'captured-style' }), false);
  h.get().publish();assert.equal(h.get().editorToken, null);assert.deepEqual(next.calls, []);
  assert.deepEqual(pencil.calls.filter(call => call[0] === 'close'), [['close', 'same-token', 'retire']]);
});

test('typed terminal receipt rejects a second UI or definition namespace', () => {
  for (const additional of [{ ui: { model: 'css' } }, { definitionToken: 'foreign' }, { navigationToken: 'foreign' }]) {
    const h = harness(), pencil = engine('designPencilStrokes');h.router.register(['designPencilStrokes'], pencil);
    h.get().open({ collection: 'designPencilStrokes', index: 1 });const token = h.get().editorToken;
    pencil.execute = () => ({ accepted: true, closed: true, ...additional });
    assert.equal(h.get().execute({ kind: 'library-selection', entryType: 'style', id: 'captured-style' }), false);
    assert.equal(h.get().editorToken, token);assert.equal(h.get().definitionToken, null);
  }
});

test('registering Fill does not reconnect or lose an active Draw capture, draft or UI', () => {
  const h = harness(), draw = engine('drawColor'), fill = engine('fills');h.router.register(['drawColor'], draw);
  assert.equal(h.get().open({ collection: 'drawColor', index: 0 }), true);h.get().begin(field);h.get().setDraft('ABCDEF');
  h.get().updateUi({ model: 'rgb' });const before = h.get(), token = before.editorToken, edit = before.edit;
  h.router.register(['fills', 'strokes'], fill);h.get().publish();
  assert.equal(h.get().editorToken, token);assert.equal(h.get().edit, edit);assert.equal(h.get().ui.model, 'rgb');
  assert.equal(draw.calls.some(call => call[0] === 'close'), false);assert.deepEqual(fill.calls, []);
  h.router.register(['drawColor'], draw);assert.equal(h.get().editorToken, token);assert.equal(h.router.engine.isCurrent(token), true);
});

test('identical native editor/session strings cannot cross route or operation ownership', () => {
  const h = harness(), draw = engine('drawColor'), fill = engine('fills');h.router.register(['drawColor'], draw);h.router.register(['fills'], fill);
  const native = h.router.engine, first = native.open({ collection: 'drawColor', index: 0 });
  const op = token => ({ editorToken: token, signal: new AbortController().signal, isCurrent: () => native.isCurrent(token) });
  const a = native.begin(first, field, 'field', op(first));native.finish(first, a.token, 'cancel', op(first));native.close(first, 'replace');
  const second = native.open({ collection: 'fills', index: 0 }), b = native.begin(second, field, 'field', op(second));
  assert.notEqual(first, second);assert.notEqual(a.token, b.token);
  assert.deepEqual(native.preview(second, a.token, 'BAD', op(second)), { valid: false, accepted: false });
  assert.deepEqual(native.preview(second, b.token, 'BAD', op(first)), { valid: false, accepted: false });
  assert.equal(native.preview(second, b.token, 'AABBCC', op(second)).accepted, true);
  assert.equal(fill.calls.filter(call => call[0] === 'preview').length, 1);
  assert.equal(fill.calls.find(call => call[0] === 'preview')[4].editorToken, 'same-token');
  assert.equal(h.router.collection(second), 'fills');
});

test('nested controls and snapshots stay on the active native owner with explicit stop index', () => {
  const h = harness(), fill = engine('fills');h.router.register(['fills'], fill);h.get().open({ collection: 'fills', index: 0 });
  h.get().updateUi({ gradientStopColorOpen: 2 });assert.equal(h.get().nestedSnapshot.target.gradientStopIndex, 2);
  assert.equal(h.get().begin({ ...field, gradientStopIndex: 2 }), true);
  assert.equal(fill.calls.find(call => call[0] === 'begin')[2].gradientStopIndex, 2);
});

test('unregister then re-register the same engine retires an outstanding asynchronous request', async () => {
  const h = harness(), fill = engine('fills');let resolve;
  fill.request = () => new Promise(done => { resolve = done; });h.router.register(['fills'], fill);h.get().open({ collection: 'fills', index: 0 });
  const promise = h.get().request({ kind: 'library', sourceId: 'local' });
  h.router.unregister(['fills']);h.router.register(['fills'], fill);resolve(true);
  assert.equal(await promise, false);assert.equal(h.get().editorToken, null);assert.equal(h.get().pending, null);
});

test('unregistering inactive Draw leaves Fill current; active replacement releases old sessions without borrowing new engine', () => {
  const h = harness(), draw = engine('drawColor'), first = engine('fills'), second = engine('fills');
  h.router.register(['drawColor'], draw);h.router.register(['fills'], first);h.get().open({ collection: 'fills', index: 0 });h.get().begin(field);
  const token = h.get().editorToken;h.router.unregister(['drawColor']);assert.equal(h.router.engine.isCurrent(token), true);
  h.router.register(['fills'], second);assert.equal(h.get().finish('cancel').accepted, false);h.get().publish();
  assert.equal(first.calls.find(call => call[0] === 'finish').at(-1), false);assert.deepEqual(second.calls, []);
});

for (const pointer of [false, true]) test(`real native ${pointer ? 'pointer' : 'field'} cancel completes before page retirement and rolls back exact records/history`, () => {
  const h = createRecordPaintTestHarness(), before = h.records(), router = createPaintEditorEngineRouter();
  router.register(['fills'], h.engine);h.ui().connect(router.engine);assert.equal(h.ui().open({ collection: 'fills', index: 0 }), true);
  assert.equal(h.ui().begin(pointer ? { kind: 'alpha' } : { kind: 'field', field: 'opacity' }, pointer ? 7 : undefined), true);
  assert.equal(pointer ? h.ui().previewPointer(7, .25) : h.ui().setDraft('25'), true);assert.equal(h.count(), 1);
  assert.equal(h.ui().finish('cancel').status, 'cancelled');
  assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);assert.equal(h.state.inspectorMultiSelectionMutationPreview, null);
  h.scope.editorEpoch++;h.ui().publish();assert.equal(h.ui().editorToken, null);assert.deepEqual(h.records(), before);
  assert.deepEqual(h.calls.reports, []);
});

test('foreign native replacement stays untouched when the router receives a late cancellation', () => {
  const h = createRecordPaintTestHarness(), router = createPaintEditorEngineRouter();router.register(['fills'], h.engine);h.ui().connect(router.engine);
  h.ui().open({ collection: 'fills', index: 0 });h.ui().begin({ kind: 'alpha' }, 7);h.ui().previewPointer(7, .25);
  const foreign = { ...h.documents.get('shape'), fills: [{ type: 'SOLID', color: '#AABBCC', opacity: .9 }] };
  h.documents.set('shape', foreign);h.ui().finish('cancel');
  assert.equal(h.documents.get('shape'), foreign);assert.equal(h.state.inspectorMultiSelectionMutationPreview, null);assert.equal(h.ui().editorToken, null);
});

test('router exposes only frozen current entrance scalars, never captured tokens or native target objects', () => {
  const h = harness(), fill = engine('fills');h.router.register(['fills'], fill);
  const target = { collection: 'fills', index: 3, entrance: 'apply-style', captureToken: 'private-capture' };
  const token = h.router.engine.open(target), entrance = h.router.readEntrance(token);
  assert.deepEqual(entrance, { collection: 'fills', sourceIndex: 3, entrance: 'apply-style' });assert.equal(Object.isFrozen(entrance), true);
  target.index = 0;assert.equal(h.router.readEntrance(token).sourceIndex, 3);
  assert.equal(JSON.stringify(entrance).includes('private-capture'), false);
  h.router.unregister(['fills']);assert.equal(h.router.readEntrance(token), null);
  h.router.register(['fills'], fill);assert.equal(h.router.readEntrance(token), null, 'same engine re-registration cannot revive an old route');
  const next = h.router.engine.open({ collection: 'fills', index: 1 });assert.deepEqual(h.router.readEntrance(next), { collection: 'fills', sourceIndex: 1, entrance: 'paint' });
  h.router.engine.close(next, 'close');assert.equal(h.router.readEntrance(next), null);
});

function navigationHarness() {
  const h = harness(), fill = engine('fills'), calls = [], anchor = { isConnected: true };
  let pending = false, openHook = () => true, stageHook = () => {};
  const namespace = { isCurrent: token => token === 'same-navigation' && pending,
    open(token, received) { assert.equal(token, 'same-navigation');assert.equal(received, anchor);pending = false;calls.push(['open', received]);return openHook(); },
    close(token) { calls.push(['close', token]);pending = false; } };
  fill.navigation = namespace;
  fill.execute = (_token, command, op) => {
    assert.equal(op.anchor, anchor);assert.equal(Object.hasOwn(command, 'anchor'), false);assert.equal(op.isCurrent(), true);
    pending = true;stageHook();return { accepted: true, navigationToken: 'same-navigation' };
  };
  h.router.register(['fills'], fill);h.get().open({ collection: 'fills', index: 0 });
  return { ...h, fill, namespace, calls, anchor, onOpen: fn => { openHook = fn; }, onStage: fn => { stageHook = fn; } };
}
const navigationCommand = { kind: 'edit-definition', entryType: 'style', id: 'style' };

test('navigation route keeps actual anchor private and accepts intentional parent retirement without focus restoration', () => {
  const h = navigationHarness(), old = h.get().editorToken;h.anchor.self = h.anchor;
  h.onOpen(() => { h.get().close();return true; });
  assert.equal(h.get().execute(navigationCommand, h.anchor), true);
  assert.equal(h.get().editorToken, null);assert.equal(h.router.engine.isCurrent(old), false);
  assert.deepEqual(h.calls, [['open', h.anchor]]);assert.doesNotThrow(() => JSON.stringify(h.get()));
});

test('navigation rejected or thrown destination releases exact ticket, preserving parent and newer navigation owners', () => {
  for (const mode of ['false', 'throw']) {
    const h = navigationHarness(), old = h.get().editorToken;
    h.onOpen(() => { if (mode === 'throw') throw new Error('destination failed');return false; });
    assert.equal(h.get().execute(navigationCommand, h.anchor), false);assert.equal(h.get().editorToken, old);
    assert.deepEqual(h.calls.map(call => call[0]), ['open', 'close']);
  }
});

test('navigation registration ABA during stage closes old exact ticket and cannot dispatch through replacement namespace', () => {
  const h = navigationHarness(), replacement = engine('fills');
  replacement.navigation = { isCurrent: () => true, open: () => assert.fail('new owner not called'), close: () => assert.fail('new owner not closed') };
  h.onStage(() => { h.router.unregister(['fills']);h.router.register(['fills'], replacement); });
  assert.equal(h.get().execute(navigationCommand, h.anchor), false);
  assert.deepEqual(h.calls, [['close', 'same-navigation']]);assert.equal(h.get().editorToken, null);
});

test('navigation token consumes once and stale token cannot close a later same-native-token destination', () => {
  const h = navigationHarness(), route = h.get().editorToken;
  const op = { editorToken: route, signal: new AbortController().signal, anchor: h.anchor, isCurrent: () => h.router.engine.isCurrent(route) };
  const first = h.router.engine.execute(route, navigationCommand, op);
  assert.ok(first.navigationToken);assert.notEqual(first.navigationToken, 'same-navigation');
  assert.equal(h.router.engine.navigation.open(first.navigationToken, h.anchor), true);
  assert.equal(h.router.engine.navigation.open(first.navigationToken, h.anchor), false);
  const second = h.router.engine.execute(route, navigationCommand, op);assert.notEqual(second.navigationToken, first.navigationToken);
  h.router.engine.navigation.close(first.navigationToken);assert.equal(h.router.engine.navigation.isCurrent(second.navigationToken), true);
  h.router.engine.navigation.close(second.navigationToken);assert.deepEqual(h.calls.map(call => call[0]), ['open', 'close']);
});

test('detached navigation anchor cleans staged token without destination call, while provider UI-only inspection stays mounted', () => {
  const h = navigationHarness(), token = h.get().editorToken;h.anchor.isConnected = false;
  assert.equal(h.get().execute(navigationCommand, h.anchor), false);assert.deepEqual(h.calls, [['close', 'same-navigation']]);
  assert.equal(h.get().editorToken, token);
  h.fill.execute = (_token, command, op) => ({ accepted: op.isCurrent(), ui: { providerStyleViewerId: command.id } });
  assert.equal(h.get().execute({ kind: 'open-definition', entryType: 'style', id: 'provider' }), true);
  assert.equal(h.get().editorToken, token);assert.equal(h.get().ui.providerStyleViewerId, 'provider');
});

test('navigation guard exception after stage retires exact ticket and does not open or close a newer namespace', () => {
  const h = navigationHarness(), next = { isCurrent: () => true, open: () => assert.fail('new open'), close: () => assert.fail('new close') };
  h.namespace.isCurrent = () => { h.fill.navigation = next;throw new Error('old navigation guard failed'); };
  assert.equal(h.get().execute(navigationCommand, h.anchor), false);
  assert.deepEqual(h.calls, [['close', 'same-navigation']]);assert.ok(h.get().editorToken);
});
