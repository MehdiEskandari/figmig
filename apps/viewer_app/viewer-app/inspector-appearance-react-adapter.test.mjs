import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { createInspectorAppearanceReactAdapter } from './inspector-appearance-react-adapter.js';
import { createInspectorAppearanceTransaction } from './inspector-appearance-transaction.js';
import { createInspectorAppearancePresentation } from './inspector-appearance-presentation.js';

const { outputFiles } = await build({
  stdin: { contents: "export { createInspectorAppearanceStore } from './src/features/inspector-appearance/store';",
    resolveDir: fileURLToPath(new URL('../', import.meta.url)) },
  bundle: true, write: false, platform: 'node', format: 'esm',
});
const { createInspectorAppearanceStore } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);

function harness(options = {}) {
  const scope = { scopeKey: 'doc:branch:actor:1', pageId: 'page-a', pageRevision: 1,
    selectionKey: 'document:shape', available: true, editable: true };
  let node = { id: 'shape', type: 'RECTANGLE', width: 110, height: 75, opacity: 1, cornerRadius: 4, visible: true };
  let version = 0, host = true, player = false, ready = true, rejectCommit = false;
  const calls = [], history = [], errors = [];
  const store = createInspectorAppearanceStore({ report: error => errors.push(error.message) });
  const get = store.getState;
  const projector = createInspectorAppearancePresentation({
    nodeById: new Map(), childrenById: new Map(), variableById: new Map(), variableCollectionById: new Map(),
    formatMetric: String, formatPercent: value => `${Math.round(value * 100)}%`,
    variableDisplayName: value => value.name, selectionHasVariantOwner: () => false,
    variableBindingRevision: () => 1,
    activeVariableModesForNode: () => new Map(), inheritedVariableModesForNode: () => new Map(),
  });
  const tx = createInspectorAppearanceTransaction({
    getContext: () => scope,
    readTarget: () => ({ record: node, version }),
    canEdit: () => scope.editable,
    acceptsBlend: value => ['NORMAL', 'MULTIPLY'].includes(value),
    acceptsCommand: command => command.kind === 'toggle-visibility',
    capture(target) {
      calls.push(['capture', target]);
      return { target, before: node, cursor: history.length,
        targets: [{ owner: 'document', id: node.id, record: node, version }] };
    },
    prepare: () => true,
    apply(captured, change, metadata) {
      let next;
      if (captured.target?.kind === 'blend') next = { ...node, blendMode: change.value, blendModeApplied: true };
      else if (captured.target?.kind === 'command') next = { ...node, visible: !node.visible };
      else if (captured.target === 'opacity') next = { ...node, opacity: Math.min(1, Math.max(0, change.value / 100)) };
      else if (captured.target === 'smoothing') next = { ...node, cornerSmoothing: Math.min(1, Math.max(0, change.value / 100)) };
      else next = { ...node, [captured.target]: change.value };
      if (JSON.stringify(next) === JSON.stringify(node)) return true;
      const changes = [{ owner: 'document', id: node.id, previousRecord: node, record: next }];
      if (!metadata.willWrite(changes)) return false;
      if (history.length === captured.cursor) history.push({ before: captured.before });
      node = next;version++;
      assert.equal(metadata.acknowledge(changes), true);
      adapter.publish();
      return true;
    },
    terminal(captured, metadata) {
      calls.push(['terminal', metadata.phase, metadata.hasWrites]);
      if (metadata.phase === 'commit' && rejectCommit) return false;
      if (metadata.phase === 'cancel' && metadata.rollback && metadata.hasWrites) {
        const changes = [{ owner: 'document', id: node.id, previousRecord: node, record: captured.before }];
        if (!metadata.willWrite(changes)) return false;
        node = captured.before;version++;
        assert.equal(metadata.acknowledge(changes), true);
        history.length = captured.cursor;
      }
      if (metadata.phase === 'commit') history.at(-1).after = node;
      return true;
    },
    report: error => errors.push(error.message),
  });
  let engine;
  const bridge = {
    connectInspectorAppearance(value) { calls.push(['connect']);engine = value;get().connect(value); },
    publishInspectorAppearance() { calls.push(['publish']);get().publish(); },
    readInspectorAppearanceUi: () => get().readUi(),
    changeInspectorAppearanceUi: change => get().changeUi(change),
    cancelInspectorAppearanceInteractions: () => get().cancelInteractions(),
    disconnectInspectorAppearance() { calls.push(['disconnect']);get().disconnect(); },
  };
  const ports = {
    editorUi: bridge,
    hasHost: () => host, isPlayer: () => player, isReady: () => ready,
    getContext() { calls.push(['context']);return scope; },
    read(ui) { calls.push(['read']);return projector.read({ active: true, route: 'node', node, editable: scope.editable }, ui); },
    menu(value) { calls.push(['menu']);return projector.menu({ active: true, route: 'node', node, editable: scope.editable }, value); },
    visibilityVariables(query, sourceId) { calls.push(['catalog', query, sourceId]);return { rows: [], collections: [], detachable: false }; },
    format: (target, value) => ['opacity', 'smoothing', 'starRatio'].includes(target) ? `${value}%` : String(value),
    begin: tx.begin, preview: tx.preview, finish: tx.finish, completion: tx.result,
    beginBlend: tx.beginBlend, chooseBlend: tx.chooseBlend, cancelBlend: tx.cancelBlend, execute: tx.execute,
    uiChanged: (ui, operation) => calls.push(['ui', ui, operation.isCurrent()]),
    ...options,
  };
  let adapter = createInspectorAppearanceReactAdapter(ports);
  const operation = () => ({ ...scope, isCurrent: () => true });
  return { store, get, tx, scope, bridge, ports, adapter, calls, history, errors, operation,
    engine: () => engine, node: () => node, replace: value => { node = value;version++; },
    setHost: value => { host = value; }, setPlayer: value => { player = value; }, setReady: value => { ready = value; },
    rejectCommit: value => { rejectCommit = value; },
  };
}
const count = (h, name) => h.calls.filter(call => call[0] === name).length;

test('player and missing host do not connect or touch native ports, even with no UI bridge', () => {
  for (const guards of [{ hasHost: () => false }, { isPlayer: () => true }]) {
    const adapter = createInspectorAppearanceReactAdapter({ ...guards,
      getContext: () => { throw Error('cold context'); } });
    adapter.publish();assert.deepEqual(adapter.readUi(), { individualCornersOpen: false, menu: null });
    assert.equal(adapter.changeUi({ individualCornersOpen: true }), false);
    adapter.cancelInteractions();adapter.dispose();adapter.dispose();
  }
});

test('missing bridge fails explicitly only for a live host', () => {
  assert.throws(() => createInspectorAppearanceReactAdapter({}), /Refresh the editor/);
  assert.throws(() => createInspectorAppearanceReactAdapter({ editorUi: { connectInspectorAppearance() {} } }), /Refresh the editor/);
});

test('readiness connects cold, inactive routes never project, then first ready publication uses the real store', () => {
  let ready = false;
  const h = harness({ isReady: () => ready });
  assert.equal(count(h, 'connect'), 1);assert.equal(count(h, 'context'), 0);assert.equal(count(h, 'read'), 0);
  assert.equal(h.get().snapshot, null);h.adapter.publish();h.adapter.readUi();
  assert.equal(count(h, 'context'), 0);
  ready = true;h.scope.available = false;h.adapter.publish();
  assert.equal(count(h, 'read'), 0);assert.equal(h.engine().menu({ kind: 'blend', source: 'header' }), null);
  assert.deepEqual(h.engine().visibilityVariables('', 'LOCAL_FILE'), { rows: [], collections: [], detachable: false });
  assert.equal(count(h, 'menu'), 0);assert.equal(count(h, 'catalog'), 0);
  h.scope.available = true;h.adapter.publish();assert.equal(h.get().snapshot.fields[0].target, 'opacity');
  assert.equal(count(h, 'read'), 1);
});

test('readUi is cheap, changeUi allowlists disclosure and readonly UI remains available without record writes', () => {
  const h = harness();h.calls.length = 0;
  const before = h.node();h.adapter.readUi();h.adapter.readUi();
  assert.equal(count(h, 'read'), 0);assert.equal(count(h, 'catalog'), 0);
  assert.equal(h.adapter.changeUi({ individualCornersOpen: true, menu: { kind: 'blend' }, record: before }), true);
  assert.equal(h.adapter.readUi().individualCornersOpen, true);assert.equal(h.adapter.readUi().menu, null);
  assert.equal(h.adapter.changeUi({ individualCornersOpen: true }), true);assert.equal(count(h, 'ui'), 1);
  assert.equal(h.adapter.changeUi({ menu: null }), false);
  h.scope.editable = false;h.adapter.publish();
  assert.equal(h.adapter.changeUi({ individualCornersOpen: false }), true);
  assert.equal(h.get().beginEdit('opacity'), false);assert.equal(h.node(), before);assert.equal(h.history.length, 0);
});

test('real typed store and native transaction commit one history action, reject/rollback a false terminal', () => {
  const h = harness();assert.equal(h.get().beginEdit('opacity'), true);
  assert.equal(h.get().setDraft('50%'), true);assert.equal(h.node().opacity, 0.5);
  assert.equal(h.get().setDraft('25 + 10%'), true);assert.equal(h.node().opacity, 0.35);
  assert.equal(h.get().finishEdit(), true);assert.equal(h.history.length, 1);
  assert.equal(h.history[0].after, h.node());
  h.rejectCommit(true);assert.equal(h.get().beginEdit('cornerRadius'), true);
  h.get().setDraft('12');assert.equal(h.node().cornerRadius, 12);
  assert.equal(h.get().finishEdit(), false);assert.equal(h.node().cornerRadius, 4);assert.equal(h.history.length, 1);
  assert.deepEqual(h.errors, []);
});

test('unchanged completion is detached and permits the next store action without a fabricated commit', () => {
  const h = harness();assert.equal(h.get().beginEdit('opacity'), true);
  assert.equal(h.get().beginEdit('cornerRadius'), true, 'untouched old field does not consume the next action');
  assert.equal(h.get().finishEdit(), false);assert.equal(h.history.length, 0);
  const token = h.engine().begin('opacity', 'input', h.operation());
  assert.equal(h.engine().finish(token, 'commit', h.operation()), false);
  const completion = h.engine().completion(token);
  assert.deepEqual(completion, { status: 'unchanged', acknowledged: false, wrote: false });
  assert.equal(Object.isFrozen(completion), true);assert.equal('token' in completion, false);
  assert.equal('phase' in completion, false);assert.equal(h.engine().completion('unknown'), null);
  assert.equal(h.get().beginEdit('opacity'), true);
  h.replace({ ...h.node(), peer: true });
  assert.equal(h.get().beginEdit('cornerRadius'), false, 'same-key replacement cannot be treated as unchanged');
  assert.equal(h.history.length, 0);
});

test('page revision, actor, readiness and permission retirement release the exact old token without a replacement write', () => {
  for (const kind of ['page', 'actor', 'ready', 'permission']) {
    const h = harness();h.get().beginEdit('opacity');h.get().setDraft('40%');
    const before = h.node();
    if (kind === 'page') h.scope.pageRevision += 2;
    if (kind === 'actor') h.scope.scopeKey = 'doc:actor:epoch3';
    if (kind === 'ready') h.setReady(false);
    if (kind === 'permission') h.scope.editable = false;
    if (kind === 'page' || kind === 'actor') h.replace({ ...before, peer: true });
    const replaced = h.node();h.adapter.publish();h.get().finishEdit();
    assert.equal(h.get().edit, null);assert.equal(count(h, 'terminal'), 1);
    if (kind === 'page' || kind === 'actor') assert.equal(h.node(), replaced);
    else assert.equal(h.node().opacity, 1, 'owned preview is cancelled even when UI context retired');
  }
});

test('synchronous result truth is strict and old-context success cannot leak through a native callback', () => {
  const h = harness(), engine = h.engine(), op = h.operation();
  h.ports.execute = () => undefined;assert.equal(engine.execute({ kind: 'toggle-visibility' }, op), false);
  h.ports.execute = () => Promise.resolve(true);assert.equal(engine.execute({ kind: 'toggle-visibility' }, op), false);
  h.ports.execute = () => { h.scope.pageRevision++;return true; };
  assert.equal(engine.execute({ kind: 'toggle-visibility' }, op), false);
  h.ports.begin = () => { h.scope.pageRevision++;return 'orphan'; };
  const released = [];h.ports.finish = (...args) => { released.push(args);return true; };
  assert.equal(engine.begin('opacity', 'range', h.operation()), null);
  assert.equal(released.length, 1);assert.deepEqual(released[0].slice(0, 2), ['orphan', 'cancel']);
});

test('scope change during projection discards stale metadata and native source filtering stays unchanged', () => {
  const h = harness();h.ports.read = () => { h.scope.pageRevision++;return { visible: true, title: 'old' }; };
  assert.equal(h.engine().read({ individualCornersOpen: false, menu: null }).visible, false);
  h.engine().visibilityVariables('show', 'LIBRARY:a');
  assert.deepEqual(h.calls.at(-1)[0], 'context');
  assert.ok(h.calls.some(call => call[0] === 'catalog' && call[1] === 'show' && call[2] === 'LIBRARY:a'));
});

test('acknowledged manager/history destinations may retire their origin, while false results and stale record commands remain false', () => {
  for (const command of [{ kind: 'open-variable-source', property: 'opacity', variableId: 'a' },
    { kind: 'apply-variable-property' }, { kind: 'history', direction: 'undo' }]) {
    const h = harness(), op = h.operation();
    let calls = 0;
    h.ports.execute = () => { calls++;h.scope.selectionKey = 'destination';return true; };
    assert.equal(h.engine().execute(command, op), true);
    assert.equal(h.engine().execute(command, op), false, 'old context cannot issue another command');
    assert.equal(calls, 1);
    for (const result of [false, undefined, Promise.resolve(true)]) {
      const fresh = h.operation();h.ports.execute = () => { h.scope.pageRevision++;return result; };
      assert.equal(h.engine().execute(command, fresh), false);
    }
  }
  const h = harness(), command = { kind: 'toggle-visibility' };
  h.ports.execute = () => { command.kind = 'history';h.scope.pageRevision++;return true; };
  assert.equal(h.engine().execute(command, h.operation()), false, 'native reentry cannot relabel a record command as a destination');
});

test('Blend native acknowledgement and parser semantics are retained at the typed boundary', () => {
  const h = harness(), engine = h.engine();
  assert.equal(engine.parse('25 + 12.5%'), 37.5);assert.equal(engine.parse('25junk'), null);
  assert.equal(engine.parse('2fr'), null);assert.equal(engine.parse('1 / 0'), null);
  const token = engine.beginBlend(h.operation());assert.ok(token);
  assert.equal(engine.chooseBlend(token, 'NORMAL', h.operation()), true);
  assert.equal(h.node().blendModeApplied, true);assert.equal(h.history.length, 1);
  assert.equal(engine.cancelBlend(token, h.operation()), false);
  const cancelled = engine.beginBlend(h.operation());assert.equal(engine.cancelBlend(cancelled, h.operation()), false);
  assert.equal(engine.completion(cancelled).status, 'unchanged');
  h.rejectCommit(true);
  const rejected = engine.beginBlend(h.operation());
  assert.equal(engine.chooseBlend(rejected, 'MULTIPLY', h.operation()), false);
  assert.equal(engine.cancelBlend(rejected, h.operation()), false);
  assert.equal(h.node().blendMode, 'NORMAL');assert.equal(h.history.length, 1);
});

test('older adapter cannot publish, change UI or disconnect a replacement owner; final disposal cancels once', () => {
  const h = harness();h.get().beginEdit('opacity');h.get().setDraft('40%');
  const oldEngine = h.engine(), oldAdapter = h.adapter;
  const replacement = createInspectorAppearanceReactAdapter(h.ports);
  assert.equal(h.node().opacity, 1);assert.equal(count(h, 'terminal'), 1);
  const reads = count(h, 'read');oldAdapter.publish();oldAdapter.dispose();oldAdapter.dispose();
  assert.equal(count(h, 'read'), reads);assert.equal(count(h, 'disconnect'), 0);
  assert.equal(oldAdapter.changeUi({ individualCornersOpen: true }), false);
  assert.equal(oldEngine.completion('old'), null);
  h.get().beginEdit('opacity');h.get().setDraft('20%');replacement.dispose();replacement.dispose();
  assert.equal(count(h, 'disconnect'), 1);assert.equal(count(h, 'terminal'), 2);
  assert.equal(h.node().opacity, 1);assert.equal(h.get().ready, false);
});
