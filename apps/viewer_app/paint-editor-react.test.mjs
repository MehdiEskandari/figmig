import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
const bundle = await build({ entryPoints: [new URL('./src/features/paint-editor/store.ts', import.meta.url).pathname],
  bundle: true, write: false, platform: 'node', format: 'esm' });
const { createPaintEditorStore } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`);
const deferred = () => { let resolve, reject;const promise = new Promise((a, b) => { resolve = a;reject = b; });return { promise, resolve, reject }; };
function harness() {
  let sequence = 0, generation = 0, value = '68A0C8';
  const tokens = new Map(), calls = [], reports = [], requests = [];
  const store = createPaintEditorStore({ initialUi: { tab: 'custom', model: 'hex' }, report: error => reports.push(error) });
  const state = () => store.getState();
  const engine = {
    open(target) { const token = `editor:${++sequence}`;tokens.set(token, generation);calls.push(['open', target]);return token; },
    isCurrent(token) { return tokens.get(token) === generation; },
    read(token, ui) { calls.push(['read', token]);return Object.freeze({ value, tab: ui.tab }); },
    close(token, reason) { tokens.delete(token);calls.push(['close', token, reason]); },
    begin(editor, control, kind, operation) { calls.push(['begin', editor, control, kind]);assert.equal(operation.isCurrent(), true);return { token: `gesture:${++sequence}`, value }; },
    preview(editor, token, next, operation) {
      assert.equal(operation.isCurrent(), true);calls.push(['preview', editor, token, next]);
      if (next === 'invalid') return { valid: false, accepted: false };
      value = String(next);state().publish();return { valid: true, accepted: true };
    },
    finish(editor, token, reason) { calls.push(['finish', editor, token, reason]);return { status: reason === 'cancel' ? 'cancelled' : 'committed', accepted: true }; },
    execute(editor, command, operation) { calls.push(['execute', editor, command]);return operation.isCurrent(); },
    request(editor, request, operation) {
      const wait = deferred();requests.push({ editor, request, operation, ...wait });
      return wait.promise.then(result => { if (result && operation.isCurrent()) { calls.push(['async-write', editor]);return true; }return false; });
    },
  };
  state().connect(engine);
  return { store, state, engine, calls, reports, requests, retireNative: () => generation++, value: () => value,
    open: index => state().open({ collection: 'fills', index: index ?? 0 }) };
}
const hex = Object.freeze({ kind: 'field', field: 'hex' });

test('opening a stored Draw gradient seeds its native tab once without another UI owner', () => {
  const h = harness();let seeds = 0;
  h.engine.initialUi = token => { assert.equal(h.engine.isCurrent(token), true);seeds++;return { tab: 'libraries' }; };
  assert.equal(h.open(), true);assert.equal(h.state().snapshot.tab, 'libraries');
  assert.equal(h.state().ui.model, 'hex');assert.equal(Object.isFrozen(h.state().ui), true);
  h.state().selectTab('custom');h.state().publish();
  assert.equal(h.state().ui.tab, 'custom');assert.equal(seeds, 1);
  h.state().close();h.open();assert.equal(seeds, 2);assert.equal(h.state().snapshot.tab, 'libraries');
});

test('a throwing or reentrant initial UI read cannot resurrect a retired paint editor', () => {
  for (const kind of ['throw', 'disconnect', 'retire']) {
    const h = harness();
    h.engine.initialUi = () => {
      if (kind === 'throw') throw new Error('initial UI failed');
      if (kind === 'disconnect') h.state().disconnect();else h.retireNative();
      return { tab: 'libraries' };
    };
    assert.equal(h.open(), false);assert.equal(h.state().editorToken, null);
    assert.equal(h.state().snapshot, null);assert.equal(h.state().ui.tab, 'custom');
    assert.equal(h.calls.filter(c => c[0] === 'close').length, 1);
  }
});

test('typed draft publishes acknowledged values while retaining invalid text and one field terminal', () => {
  const h = harness();assert.equal(h.open(), true);assert.equal(h.state().begin(hex), true);
  assert.equal(h.state().setDraft('ABC'), true);
  assert.equal(h.state().snapshot.value, 'ABC');assert.equal(h.state().edit.draft, 'ABC');
  assert.equal(h.state().setDraft('invalid'), false);
  assert.equal(h.value(), 'ABC');assert.equal(h.state().edit.draft, 'invalid');assert.equal(h.state().edit.invalid, true);
  assert.equal(h.state().finish('escape').status, 'committed');
  assert.equal(h.state().edit, null);assert.equal(h.state().finish('blur'), null);
  assert.deepEqual(h.calls.filter(c => c[0] === 'finish').map(c => c[3]), ['escape'], 'Native policy, not generic UI rollback, owns field Escape');
});

test('composition neither previews partial text nor commits an unfinished IME draft on blur', () => {
  const h = harness();h.open();h.state().begin(hex);h.state().setDraft('あ', true);
  assert.equal(h.calls.some(c => c[0] === 'preview'), false);
  h.state().finish('blur');assert.equal(h.calls.find(c => c[0] === 'finish')[3], 'cancel');
  h.state().begin(hex);h.state().setDraft('AB', true);h.state().setDraft('ABC', false);
  assert.equal(h.value(), 'ABC');h.state().finish('enter');
  assert.deepEqual(h.calls.filter(c => c[0] === 'finish').map(c => c[3]), ['cancel', 'enter']);
});

test('only the captured pointer can preview or terminate a gesture', () => {
  const h = harness();h.open();h.state().begin({ kind: 'spectrum' }, 4);
  assert.equal(h.state().previewPointer(5, { x: 1, y: 2 }), false);
  assert.equal(h.state().finish('pointer-up', 5), null);
  assert.equal(h.state().previewPointer(4, { x: 1, y: 2 }), true);
  h.state().finish('pointer-cancel', 4);assert.equal(h.state().edit, null);
  assert.equal(h.calls.filter(c => c[0] === 'preview').length, 1);
  assert.equal(h.calls.filter(c => c[0] === 'finish').length, 1);
});

test('native context retirement closes the editor and cannot keep an old field alive', () => {
  const h = harness();h.open();h.state().begin(hex);h.retireNative();h.state().publish();
  assert.equal(h.state().editorToken, null);assert.equal(h.state().snapshot, null);assert.equal(h.state().edit, null);
  assert.equal(h.state().setDraft('123456'), false);
  assert.equal(h.calls.filter(c => c[0] === 'close').at(-1)[2], 'retire');
});

test('a late request cannot affect a reopened same-index editor or its pending state', async () => {
  const h = harness();h.open();const old = h.state().request({ kind: 'eyedropper' }), job = h.requests[0];
  h.state().close();h.open();const fresh = h.state().request({ kind: 'eyedropper' });
  assert.equal(job.operation.signal.aborted, true);job.resolve(true);assert.equal(await old, false);
  assert.equal(h.state().pending, 'eyedropper');assert.equal(h.calls.some(c => c[0] === 'async-write'), false);
  h.requests[1].resolve(true);assert.equal(await fresh, true);assert.equal(h.state().pending, null);
  assert.equal(h.calls.filter(c => c[0] === 'async-write').length, 1);
});

test('beginning an edit aborts an outstanding request even in the same editor scope', async () => {
  const h = harness();h.open();const pending = h.state().request({ kind: 'eyedropper' });
  h.state().begin(hex);assert.equal(h.requests[0].operation.signal.aborted, true);
  h.requests[0].resolve(true);assert.equal(await pending, false);assert.equal(h.state().edit.control.field, 'hex');
  assert.equal(h.calls.some(c => c[0] === 'async-write'), false);
});

test('late rejection after disconnect stays silent and cannot overwrite a replacement connection', async () => {
  const h = harness();h.open();const old = h.state().request({ kind: 'eyedropper' });
  h.state().disconnect();h.state().connect({ ...h.engine });h.open(1);
  h.requests[0].reject(new Error('retired request'));assert.equal(await old, false);
  assert.equal(h.state().ready, true);assert.ok(h.state().editorToken);assert.deepEqual(h.reports, []);
});

test('a rejected field terminal prevents the following command from writing', () => {
  const h = harness();h.open();h.state().begin(hex);
  h.engine.finish = () => ({ status: 'rejected', accepted: false });
  assert.equal(h.state().execute({ kind: 'paint-type', value: 'GRADIENT_LINEAR' }), false);
  assert.equal(h.calls.some(c => c[0] === 'execute'), false);assert.equal(h.state().edit, null);
});

test('draw tab conversion always passes through native command and rejects UI-only bypass', () => {
  const h = harness();h.open();assert.equal(h.state().updateUi({ tab: 'libraries' }), false);
  assert.equal(h.state().selectTab('libraries'), true);assert.equal(h.state().snapshot.tab, 'libraries');
  assert.deepEqual(h.calls.filter(c => c[0] === 'execute').map(c => c[2]), [{ kind: 'select-tab', tab: 'libraries' }]);
  h.engine.execute = () => false;assert.equal(h.state().selectTab('custom'), false);assert.equal(h.state().ui.tab, 'libraries');
});

test('acknowledged gradient commands publish their selected stop through the single typed UI owner', () => {
  const h = harness();h.open();
  h.engine.execute = () => ({ accepted: true, ui: { activeGradientStop: 3 } });
  assert.equal(h.state().execute({ kind: 'gradient-add' }), true);
  assert.equal(h.state().ui.activeGradientStop, 3);
  h.engine.execute = () => ({ accepted: false, ui: { activeGradientStop: 0 } });
  assert.equal(h.state().execute({ kind: 'gradient-remove', stopIndex: 3 }), false);
  assert.equal(h.state().ui.activeGradientStop, 3);
});

test('a command result cannot install UI into a replacement editor opened before it returns', () => {
  const h = harness();h.open();
  h.engine.execute = () => {
    h.state().disconnect();h.state().connect({ ...h.engine });
    return { accepted: true, ui: { activeGradientStop: 3 } };
  };
  assert.equal(h.state().execute({ kind: 'gradient-add' }), false);
  assert.equal(h.state().ui.activeGradientStop, undefined);
  assert.equal(h.state().editorToken, null);
});

test('a terminal status without acknowledgment cannot authorize a following command', () => {
  const h = harness();h.open();h.state().begin(hex);
  h.engine.finish = () => ({ status: 'committed', accepted: false });
  assert.equal(h.state().execute({ kind: 'gradient-add' }), false);
  assert.equal(h.calls.some(c => c[0] === 'execute'), false);
});

test('an acknowledged reordered gradient stop updates the field and pointer UI without replacing the gesture', () => {
  for (const pointer of [undefined, 7]) {
    const h = harness();h.open();
    const control = pointer === undefined ? { kind: 'gradient-field', field: 'position', stopIndex: 1 }
      : { kind: 'gradient-stop', stopIndex: 1 };
    h.state().begin(control, pointer);
    h.engine.preview = () => ({ valid: true, accepted: true,
      ui: { activeGradientStop: 3 }, control: { ...control, stopIndex: 3 } });
    assert.equal(pointer === undefined ? h.state().setDraft('90') : h.state().previewPointer(pointer, .9), true);
    assert.equal(h.state().ui.activeGradientStop, 3);
    assert.equal(h.state().edit.control.stopIndex, 3);
    h.engine.preview = () => ({ valid: true, accepted: false,
      ui: { activeGradientStop: 0 }, control: { ...control, stopIndex: 0 } });
    assert.equal(pointer === undefined ? h.state().setDraft('5') : h.state().previewPointer(pointer, .05), false);
    assert.equal(h.state().ui.activeGradientStop, 3);
    assert.equal(h.state().edit.control.stopIndex, 3);
    h.state().finish(pointer === undefined ? 'enter' : 'pointer-up', pointer);
    assert.equal(h.calls.filter(call => call[0] === 'finish').length, 1);
  }
});

test('unacknowledged field completion blocks both a new gesture and asynchronous work', async () => {
  const h = harness();h.open();h.state().begin(hex);
  h.engine.finish = () => ({ status: 'unchanged', accepted: false });
  assert.equal(h.state().begin({ kind: 'hue' }, 7), false);
  assert.equal(h.calls.filter(call => call[0] === 'begin').length, 1);
  h.state().begin(hex);
  assert.equal(await h.state().request({ kind: 'eyedropper' }), false);
  assert.equal(h.requests.length, 0);
});

test('reentrant publication waits until preview acknowledgment has returned', () => {
  const h = harness();h.open();h.state().begin(hex);let writing = false, reads = 0;
  const read = h.engine.read;
  h.engine.read = (...args) => { assert.equal(writing, false, 'No read during an unacknowledged native write');reads++;return read(...args); };
  h.engine.preview = () => { writing = true;h.state().publish();writing = false;return { valid: true, accepted: true }; };
  assert.equal(h.state().setDraft('ABC'), true);assert.equal(reads, 1);
});

test('failed initial read cannot report a successfully opened editor', () => {
  const h = harness();h.engine.read = () => { throw new Error('read failed'); };
  assert.equal(h.open(), false);assert.equal(h.state().editorToken, null);assert.equal(h.reports.length, 1);
  assert.equal(h.calls.filter(c => c[0] === 'close').length, 1);
});

test('a late read cannot replace a new connection or resurrect disconnected UI', () => {
  const h = harness();h.engine.read = () => { h.state().disconnect();return { value: 'old' }; };
  assert.equal(h.open(), false);assert.equal(h.state().ready, false);assert.equal(h.state().snapshot, null);
});

test('closing during begin cancels its returned native gesture without reinstalling an edit', () => {
  const h = harness();h.open();h.engine.begin = () => { h.state().close();return { token: 'late-gesture', value: 'old' }; };
  assert.equal(h.state().begin(hex), false);assert.equal(h.state().edit, null);assert.equal(h.state().editorToken, null);
  assert.equal(h.calls.filter(c => c[0] === 'finish').at(-1)[3], 'cancel');
});

for (const failure of ['reject', 'throw']) {
  test(`a native begin that retires its scope and ${failure}s immediately clears the old picker`, () => {
    const h = harness();h.open();
    h.engine.begin = () => { h.retireNative();if (failure === 'throw') throw new Error('begin retired');return null; };
    assert.equal(h.state().begin(hex), false);
    assert.equal(h.state().editorToken, null);assert.equal(h.state().snapshot, null);assert.equal(h.state().edit, null);
    assert.equal(h.calls.filter(c => c[0] === 'close').at(-1)[2], 'retire');
    assert.equal(h.calls.filter(c => c[0] === 'finish').length, 0, 'No native gesture was acquired');
  });
}

test('nested gradient projection shares the accepted editor and retires with its parent', () => {
  const h = harness();h.open();const token = h.state().editorToken;
  h.engine.readNested = (received, ui, index) => {
    assert.equal(received, token);assert.equal(ui.gradientStopColorOpen, 1);assert.equal(index, 1);
    return Object.freeze({ target: { gradientStopIndex: index }, value: 'nested' });
  };
  h.state().updateUi({ gradientStopColorOpen: 1 });
  assert.equal(h.state().nestedSnapshot.value, 'nested');assert.equal(h.state().snapshot.value, h.value());
  assert.equal(h.calls.filter(c => c[0] === 'open').length, 1, 'Nested color does not acquire a second mutation owner');
  h.retireNative();h.state().publish();assert.equal(h.state().nestedSnapshot, null);assert.equal(h.state().snapshot, null);
});

test('removed gradient stop closes only its nested view and coherently republishes the parent', () => {
  const h = harness();h.open();const token = h.state().editorToken;
  h.engine.readNested = () => null;
  h.engine.read = (_token, ui) => ({ open: ui.gradientStopColorOpen ?? null });
  h.state().updateUi({ gradientStopColorOpen: 9 });
  assert.equal(h.state().editorToken, token);assert.equal(h.state().ui.gradientStopColorOpen, null);
  assert.equal(h.state().nestedSnapshot, null);assert.equal(h.state().snapshot.open, null);
});

test('a reentrant nested read cannot restore either snapshot after disconnection', () => {
  const h = harness();h.open();
  h.engine.readNested = () => { h.state().disconnect();return { value: 'stale' }; };
  assert.equal(h.state().updateUi({ gradientStopColorOpen: 0 }), false);
  assert.equal(h.state().editorToken, null);assert.equal(h.state().snapshot, null);assert.equal(h.state().nestedSnapshot, null);
});
