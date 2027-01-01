import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { readDevModeInspectorPresentation } from './viewer-app/dev-mode-presentation.js';
import { createDevModeNativeAdapter } from './viewer-app/dev-mode-native-adapter.js';

const compiled = await build({ stdin: { resolveDir: fileURLToPath(new URL('.', import.meta.url)), contents: `
  export * from './src/features/dev-mode/store';
  export * from './src/features/dev-mode/controller';` }, bundle: true, write: false, platform: 'node', format: 'esm',
  banner: { js: `import { createRequire } from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});` } });
const actual = await import(`data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].contents).toString('base64')}`);
const clone = value => structuredClone(value);
const fixtures = [];
afterEach(() => { for (const h of fixtures.splice(0)) { h.facade.dispose();h.adapter?.dispose();assert.deepEqual(h.errors, []); } });

/** Actual TS/Zustand/facade and native scalar code/projector. Canonical fixture
 * refs and scoped token WeakMaps are explicit bounded engine ports. These prove
 * UI lifetime/command forwarding, not main native ACK, mounted caret, external
 * clipboard/server/export success, rendering parity or realtime acceptance. */
function fixture() {
  const page = { id: 'page', name: 'Page', topLevelIds: ['alpha', 'beta'] };
  const nodes = new Map([
    ['alpha', { id: 'alpha', pageId: 'page', parentId: 'page', name: 'Alpha', type: 'FRAME', x: 0, y: 1,
      width: 123.25, height: 90, fills: [{ type: 'SOLID', color: { r: .5, g: 0, b: .25, a: 1 } }],
      codeConnect: { componentName: 'AlphaCard', importPath: './AlphaCard', filePath: 'src/AlphaCard.tsx' }, private: ['keep'] }],
    ['beta', { id: 'beta', pageId: 'page', parentId: 'page', name: 'Beta', type: 'FRAME', width: 20, height: 10, private: { keep: true } }],
  ]);
  const scope = { key: 'document:actor', pageId: 'page', selection: 'alpha', available: true, inspectorVisible: true, readyVisible: true, revision: 1 };
  const calls = { capture: [], execute: [], release: [], read: 0, current: 0 }, errors = [], hooks = {};
  const tokens = new WeakMap();let sequence = 0, store, pluginResult = null;
  const nativeContext = () => ({ scopeKey: scope.key, pageId: scope.pageId, selectionKey: scope.selection,
    available: scope.available, inspectorVisible: scope.inspectorVisible, readyVisible: scope.readyVisible });
  const facts = () => ({ context: JSON.stringify(nativeContext()), revision: scope.revision, page,
    node: nodes.get(scope.selection), nodeText: JSON.stringify(nodes.get(scope.selection)) });
  const same = value => { const now = facts();return Object.keys(now).every(key => now[key] === value[key]); };
  const presentation = ui => ({ version: scope.revision, context: nativeContext(),
    inspector: { ...readDevModeInspectorPresentation(ui, nodes.get(scope.selection) || null, page, hooks.tab || 'inspect', null, pluginResult), visible: scope.inspectorVisible },
    ready: { visible: scope.readyVisible, empty: null, rows: [...nodes.values()].map(node => ({ id: node.id, parentId: null, depth: 0,
      name: node.name, iconClass: 'layer-icon-frame', glyph: { kind: 'static', key: 'frame' }, selected: node.id === scope.selection,
      status: node.id === 'alpha' ? 'ready' : 'completed', hasChildren: false })) },
  });
  const current = token => { calls.current++;const opening = tokens.get(token);return !!opening && !opening.released && same(opening.facts); };
  const engine = {
    context: nativeContext,
    read(ui) { calls.read++;hooks.read?.(ui);return hooks.publication === undefined ? presentation(ui) : hooks.publication; },
    capture(command, ui, expected) {
      calls.capture.push(clone({ command, ui, expected }));hooks.capture?.();
      if (!scope.available || JSON.stringify(expected) !== JSON.stringify(nativeContext()) || hooks.denyCapture) return null;
      const token = Object.freeze({ id: `native-${++sequence}` });tokens.set(token, { facts: facts(), released: false });return token;
    },
    current,
    async execute(token, command, operation) {
      calls.execute.push({ token, command: clone(command), operation });
      if (!operation.isCurrent() || !current(token)) return false;
      if (hooks.execute) return hooks.execute({ token, command, operation, current });
      return operation.isCurrent() && current(token);
    },
    release(token) { calls.release.push(token);const opening = tokens.get(token);if (opening) opening.released = true;hooks.release?.(token); },
  };
  store = actual.createDevModeStore(error => errors.push(error));
  const facade = actual.createDevModeReactController(store);facade.install(engine);
  const h = { facade, store, scope, calls, errors, hooks, nodes, engine, presentation, tokens,
    version: () => store.getState().snapshot.version,
    records: () => clone({ page, nodes: [...nodes], history: [] }),
    plugin(value) { pluginResult = value;scope.revision++;facade.publish(); },
    replace(id, patch = {}) { nodes.set(id, { ...nodes.get(id), ...patch });scope.revision++; },
    acceptReadySelection(token, id) {
      // Explicit bounded native selection successor: only the exact emitted
      // current token can install/adopt this selection receipt before publish.
      const opening = tokens.get(token);if (!opening || !current(token) || !nodes.has(id)) return false;
      scope.selection = id;scope.revision++;opening.facts = facts();return true;
    },
  };
  fixtures.push(h);return h;
}
const copy = Object.freeze({ kind: 'copy-code' });
const deferred = () => { let resolve, reject;const promise = new Promise((yes, no) => { resolve = yes;reject = no; });return { promise, resolve, reject }; };

test('Zustand receives an explicit frozen scalar copy, excluding records/functions and private native tokens', () => {
  const h = fixture(), source = h.presentation(h.store.getState().ui);
  source.extra = h.nodes;source.inspector.private = { record: h.nodes.get('alpha') };
  source.ready.rows[0].record = h.nodes.get('alpha');
  h.facade.publish(source);const result = h.store.getState().snapshot;
  assert.equal(result.extra, undefined);assert.equal(result.inspector.private, undefined);assert.equal(result.ready.rows[0].record, undefined);
  assert.ok(Object.isFrozen(result));assert.ok(Object.isFrozen(result.ready.rows));assert.ok(Object.isFrozen(result.inspector.codeConnect));
  assert.equal(JSON.stringify(result).includes('native-'), false);
  source.ready.rows[0].name = 'outside changed';assert.equal(result.ready.rows[0].name, 'Alpha');
});

test('Code/CSS/px defaults and native iOS/Android optional px preferences survive same-scope Page and selection', () => {
  const h = fixture();assert.deepEqual(h.store.getState().ui, { view: 'code', language: 'css', unit: 'px', query: '' });
  assert.equal(h.store.getState().changeUi({ language: 'swiftui' }), true);assert.equal(h.store.getState().ui.unit, 'pt');
  assert.equal(h.store.getState().changeUi({ unit: 'px', view: 'list', query: 'コード' }), true);
  h.scope.selection = 'beta';h.scope.pageId = 'other-page';h.scope.revision++;h.facade.publish();
  assert.deepEqual(h.store.getState().ui, { view: 'list', language: 'swiftui', unit: 'px', query: 'コード' });
  assert.equal(h.store.getState().changeUi({ language: 'compose' }), true);assert.equal(h.store.getState().ui.unit, 'dp');
  assert.equal(h.store.getState().changeUi({ unit: 'sp' }), true);assert.equal(h.store.getState().changeUi({ unit: 'px' }), true);
});

for (const replace of ['scope', 'engine', 'disconnect']) test(`${replace} replacement resets preferences and aborts/releases prepared exact lease`, () => {
  const h = fixture();h.store.getState().changeUi({ view: 'list', language: 'css', unit: 'rem', query: 'lint' });
  const version = h.version(), receipt = h.store.getState().begin(copy, version);assert.ok(receipt);
  if (replace === 'scope') { h.scope.key = 'document:other-actor';h.facade.publish(); }
  if (replace === 'engine') h.facade.install({ ...h.engine });
  if (replace === 'disconnect') h.facade.disconnect();
  assert.deepEqual(h.store.getState().ui, { view: 'code', language: 'css', unit: 'px', query: '' });
  assert.equal(h.calls.release.length, 1);assert.equal(h.store.getState().pending, false);
});

test('duplicate publication keeps rendered version/receipt, while a changed presentation retires old callbacks', async () => {
  const h = fixture(), first = h.store.getState().snapshot, version = h.version();
  const receipt = h.store.getState().begin(copy, version);h.facade.publish();
  assert.equal(h.store.getState().snapshot, first);assert.equal(h.calls.release.length, 0);
  h.replace('alpha', { name: 'New Alpha' });h.facade.publish();
  assert.notEqual(h.version(), version);assert.equal(h.calls.release.length, 1);
  assert.equal(await h.store.getState().run(copy, version, receipt), false);
  assert.equal(await h.store.getState().run(copy, version), false);assert.equal(h.calls.execute.length, 0);
});

test('pointer receipt captures only declared command scalars and executes once, with no fresh fallback after retirement', async () => {
  const h = fixture(), before = h.records(), version = h.version();
  const receipt = h.store.getState().begin({ ...copy, record: h.nodes.get('alpha'), callback() {} }, version);
  assert.deepEqual(h.calls.capture[0].command, copy);assert.ok(receipt);
  assert.equal(await h.store.getState().run(copy, version, receipt), true);
  assert.equal(await h.store.getState().run(copy, version, receipt), false);
  assert.equal(h.calls.capture.length, 1);assert.equal(h.calls.execute.length, 1);assert.equal(h.calls.release.length, 1);assert.deepEqual(h.records(), before);
});

test('changing command or Ready modifiers between pointer preparation and terminal rejects captured intent', async () => {
  const h = fixture(), version = h.version(), command = { kind: 'ready-select', id: 'beta', additive: true, range: false };
  const receipt = h.store.getState().begin(command, version);
  assert.equal(await h.store.getState().run({ ...command, range: true }, version, receipt), false);
  assert.equal(h.calls.execute.length, 0);assert.equal(h.calls.capture.length, 1);assert.equal(h.calls.release.length, 1);
});

test('explicit cancellation consumes exact receipt once and a later same-shaped intent cannot acquire authority', async () => {
  const h = fixture(), version = h.version(), receipt = h.store.getState().begin(copy, version);
  h.store.getState().cancel('foreign receipt');assert.equal(h.calls.release.length, 0);
  h.store.getState().cancel(receipt);h.store.getState().cancel(receipt);
  assert.equal(h.calls.release.length, 1);assert.equal(await h.store.getState().run(copy, version, receipt), false);assert.equal(h.calls.capture.length, 1);
});

test('native idle cancellation during capture preparation cannot defeat a genuine exact opening', async () => {
  const h = fixture();h.hooks.capture = () => h.facade.cancel();
  assert.equal(await h.store.getState().run(copy, h.version()), true);assert.equal(h.calls.capture.length, 1);
});

for (const result of [false, undefined, null, 1, 'true']) test(`native completion ${String(result)} cannot authorize an accepted UI terminal`, async () => {
  const h = fixture();h.hooks.execute = () => result;
  assert.equal(await h.store.getState().run(copy, h.version()), false);assert.equal(h.calls.release.length, 1);assert.equal(h.store.getState().pending, false);
});

test('native currentness failure after pointer capture retires lease without execute/reacquisition', async () => {
  const h = fixture(), version = h.version(), receipt = h.store.getState().begin(copy, version);
  h.replace('alpha');assert.equal(await h.store.getState().run(copy, version, receipt), false);
  assert.equal(h.calls.execute.length, 0);assert.equal(h.calls.capture.length, 1);assert.equal(h.calls.release.length, 1);
});

test('canonical replacement between render and capture is denied by native expected/current guards', async () => {
  const h = fixture(), version = h.version();h.hooks.capture = () => { h.scope.selection = 'beta'; };
  assert.equal(await h.store.getState().run(copy, version), false);assert.equal(h.calls.execute.length, 0);
});

test('one held asynchronous execution keeps operation current through same-scope own selection publication, with no old-token postcheck', async () => {
  const h = fixture(), before = h.records(), gate = deferred(), version = h.version();
  const command = { kind: 'ready-select', id: 'beta', additive: false, range: true };
  h.hooks.execute = async ({ token, operation }) => {
    assert.equal(h.acceptReadySelection(token, 'beta'), true);h.facade.publish(h.presentation(h.store.getState().ui));
    assert.equal(operation.isCurrent(), true);
    // The native port consumed its exact authoritatively accepted old token.
    h.tokens.get(token).released = true;
    await gate.promise;assert.equal(operation.isCurrent(), true);return true;
  };
  const result = h.store.getState().run(command, version);assert.equal(h.store.getState().pending, true);
  assert.equal(h.store.getState().snapshot.context.selectionKey, 'alpha');
  const currentCount = h.calls.current;gate.resolve();assert.equal(await result, true);assert.equal(h.calls.current, currentCount);
  assert.equal(h.store.getState().snapshot.context.selectionKey, 'beta');assert.equal(h.store.getState().pending, false);
  assert.deepEqual(h.records(), before);
});

for (const change of ['Page', 'selection', 'route']) test(`foreign same-scope ${change} publication immediately retires held provider operation and replaces stale Ready display`, async () => {
  const h = fixture(), gate = deferred(), before = h.records();let operation;
  h.store.getState().changeUi({ view: 'list', unit: 'rem', query: 'lint' });
  const previous = h.store.getState().snapshot;
  h.hooks.execute = value => { operation = value.operation;return gate.promise; };
  const result = h.store.getState().run(copy, h.version());
  assert.equal(h.store.getState().pending, true);assert.equal(operation.isCurrent(), true);
  if (change === 'Page') h.scope.pageId = 'other-page';
  if (change === 'selection') h.scope.selection = 'beta';
  if (change === 'route') { h.scope.inspectorVisible = false;h.scope.readyVisible = false; }
  h.scope.revision++;
  h.facade.publish(change === 'selection' ? h.presentation(h.store.getState().ui) : undefined);
  assert.equal(operation.signal.aborted, true);assert.equal(operation.isCurrent(), false);
  assert.equal(h.store.getState().pending, false);assert.notEqual(h.store.getState().snapshot, previous);
  assert.deepEqual(h.store.getState().snapshot.context, h.engine.context());
  assert.deepEqual(h.store.getState().ui, { view: 'list', language: 'css', unit: 'rem', query: 'lint' });
  assert.equal(h.calls.release.length, 1);assert.deepEqual(h.records(), before);
  gate.resolve(true);assert.equal(await result, false);assert.equal(h.calls.release.length, 1);
});

for (const retire of ['cancel', 'preference', 'actor-scope', 'engine', 'disconnect']) test(`${retire} during async copy aborts exact operation and rejects late true`, async () => {
  const h = fixture(), gate = deferred();let operation;
  h.hooks.execute = value => { operation = value.operation;return gate.promise; };
  const result = h.store.getState().run(copy, h.version());assert.equal(operation.isCurrent(), true);
  if (retire === 'cancel') h.facade.cancel();
  if (retire === 'preference') h.store.getState().changeUi({ view: 'list' });
  if (retire === 'actor-scope') { h.scope.key = 'document:new-actor';h.facade.publish(); }
  if (retire === 'engine') h.facade.install({ ...h.engine });
  if (retire === 'disconnect') h.facade.disconnect();
  assert.equal(operation.signal.aborted, true);assert.equal(operation.isCurrent(), false);
  gate.resolve(true);assert.equal(await result, false);assert.equal(h.calls.release.length, 1);assert.equal(h.store.getState().pending, false);
});

test('pending execution denies duplicate command and preference change does not get overwritten by late native result', async () => {
  const h = fixture(), gate = deferred();h.hooks.execute = () => gate.promise;
  const version = h.version(), result = h.store.getState().run(copy, version);
  assert.equal(await h.store.getState().run(copy, version), false);assert.equal(h.calls.capture.length, 1);
  h.store.getState().changeUi({ language: 'xml', unit: 'px', query: 'anima' });
  gate.resolve(true);assert.equal(await result, false);assert.equal(h.store.getState().ui.language, 'xml');assert.equal(h.store.getState().ui.query, 'anima');
});

test('indexed Copy/export and plugin commands only address actual native projected capabilities', async () => {
  const h = fixture();const snapshot = h.store.getState().snapshot;
  const property = snapshot.inspector.properties.flatMap(group => group.rows)[0], asset = snapshot.inspector.assets[0], color = snapshot.inspector.colors[0];
  assert.ok(property);assert.ok(asset);assert.ok(color);
  for (const command of [{ kind: 'copy-property', index: property.index }, { kind: 'copy-color', index: color.index },
    { kind: 'download-asset', index: asset.index }, { kind: 'copy-code-connect' }, { kind: 'run-plugin', id: 'design-lint' }]) {
    assert.equal(await h.store.getState().run(command, h.version()), true);
  }
  const count = h.calls.capture.length;
  for (const command of [{ kind: 'copy-property', index: 99999 }, { kind: 'copy-color', index: -1 }, { kind: 'download-asset', index: .5 },
    { kind: 'run-plugin', id: 'external-plugin' }, { kind: 'copy-plugin-result' }, { kind: 'ready-select', id: 'missing', additive: false, range: false }]) {
    assert.equal(await h.store.getState().run(command, h.version()), false);
  }
  assert.equal(h.calls.capture.length, count);
  h.plugin({ nodeId: 'alpha', title: 'Lint', lines: ['one'], copyText: 'private-copy' });
  assert.equal(await h.store.getState().run({ kind: 'copy-plugin-result' }, h.version()), true);
  assert.equal(JSON.stringify(h.store.getState().snapshot).includes('private-copy'), false);
});

test('hidden/unavailable Inspector route does not grant Copy while independent Ready route stays inspectable', async () => {
  const h = fixture();h.scope.inspectorVisible = false;h.scope.revision++;h.facade.publish();
  assert.equal(await h.store.getState().run(copy, h.version()), false);
  assert.equal(await h.store.getState().run({ kind: 'ready-context-menu', id: 'beta', x: 42.5, y: 13 }, h.version()), true);
  assert.deepEqual(h.calls.execute[0].command, { kind: 'ready-context-menu', id: 'beta', x: 42.5, y: 13 });
  h.scope.available = false;h.facade.publish();assert.equal(h.store.getState().changeUi({ query: 'no' }), false);
  assert.equal(await h.store.getState().run({ kind: 'ready-select', id: 'beta', additive: false, range: false }, h.version()), false);
});

test('malformed scalar publication fails closed and clears the active lease without retaining source data', () => {
  const h = fixture();h.store.getState().begin(copy, h.version());const source = h.presentation(h.store.getState().ui);
  source.ready.rows[1].parentId = 'missing';source.ready.rows[1].depth = 1;
  h.facade.publish(source);assert.equal(h.store.getState().snapshot, null);assert.equal(h.calls.release.length, 1);
  assert.equal(h.errors.length, 1);assert.ok(h.errors.pop() instanceof TypeError);
});

test('capture/current exception releases once and leaves no reusable private gesture', async () => {
  const h = fixture();let token;
  const engine = { ...h.engine, current(value) { token = value;throw new Error('current failed'); } };
  h.facade.install(engine);assert.equal(h.store.getState().begin(copy, h.version()), null);
  assert.equal(h.calls.release.length, 1);assert.equal(h.calls.release[0], token);
  assert.equal(h.errors.length, 1);h.errors.pop();h.facade.cancel();assert.equal(h.calls.release.length, 1);
});

function fakeDocument() {
  const listeners = new Map(), windowListeners = new Map();
  const scope = table => ({ addEventListener(type, handler) { const values = table.get(type) || new Set();values.add(handler);table.set(type, values); },
    removeEventListener(type, handler) { table.get(type)?.delete(handler); } });
  const doc = { ...scope(listeners), defaultView: scope(windowListeners) };
  const root = () => { const owned = new Set(), element = { ownerDocument: doc, isConnected: true, contains: candidate => owned.has(candidate) || candidate === element };return { element, owned }; };
  const send = (type, target, extra = {}) => { let prevented = false;for (const handler of listeners.get(type) || []) handler({ target, composedPath: () => [target],
    preventDefault() { prevented = true; }, stopPropagation() {}, stopImmediatePropagation() {}, ...extra });return prevented; };
  return { doc, listeners, windowListeners, root, send };
}

test('shared retained roots isolate ownership, outside pointer cancels, and native reconnect preserves listeners', () => {
  const h = fixture(), dom = fakeDocument(), inspector = dom.root(), ready = dom.root(), target = { nodeType: 1 };
  inspector.owned.add(target);const a = h.facade.render('inspector', inspector.element), b = h.facade.render('ready', ready.element);
  assert.equal(dom.listeners.get('pointerdown').size, 1);const receipt = h.store.getState().begin(copy, h.version());assert.ok(receipt);
  dom.send('pointerdown', target);assert.equal(h.calls.release.length, 0);
  dom.send('pointerdown', { nodeType: 1 });assert.equal(h.calls.release.length, 1);
  h.facade.disconnect();h.facade.install(h.engine);assert.equal(dom.listeners.get('pointerdown').size, 1);
  h.store.getState().begin(copy, h.version());assert.equal(dom.send('keydown', target, { key: 'Escape', isComposing: true, keyCode: 229 }), false);
  assert.equal(h.calls.release.length, 1);assert.equal(dom.send('keydown', target, { key: 'Escape', isComposing: false, keyCode: 27 }), true);
  assert.equal(h.calls.release.length, 2);a();assert.equal(dom.listeners.get('pointerdown').size, 1);b();assert.equal(dom.listeners.get('pointerdown').size, 0);
  assert.equal(dom.windowListeners.get('blur').size, 0);
});

test('window blur/disposal retire held work without touching native records/history or replacing roots', () => {
  const h = fixture(), before = h.records(), dom = fakeDocument(), root = dom.root();h.facade.render('inspector', root.element);
  h.store.getState().begin(copy, h.version());for (const listener of dom.windowListeners.get('blur')) listener();
  assert.equal(h.calls.release.length, 1);assert.deepEqual(h.records(), before);
  h.store.getState().begin(copy, h.version());h.facade.dispose();h.facade.dispose();assert.equal(h.calls.release.length, 2);assert.equal(h.store.getState().snapshot, null);
  assert.equal(root.element.isConnected, true);assert.equal(dom.listeners.get('keydown').size, 0);
});

/** Actual adapter with private source and completed-effect receipt membership.
 * This is bounded provider/canonical data, not root-main selection ACK or a
 * browser clipboard success oracle. A bare native true/object cannot pass. */
function nativeFixture() {
  const h = fixture(), sources = new WeakSet(), receipts = new WeakSet(), effects = [], hooks = {};
  const facts = () => ({ context: JSON.stringify(h.engine.context()), revision: h.scope.revision,
    node: h.nodes.get(h.scope.selection), text: JSON.stringify(h.nodes.get(h.scope.selection)) });
  const current = source => sources.has(source) && Object.entries(source.facts).every(([key, value]) => facts()[key] === value);
  const adapter = createDevModeNativeAdapter({ context: h.engine.context, presentation: ui => h.presentation(ui),
    captureSource(command, ui) { const source = { command, ui, facts: facts() };sources.add(source);return source; },
    sourceCurrent: current,
    async run(source, command, operation) {
      if (!current(source) || !operation.isCurrent()) return null;
      if (hooks.run) return hooks.run(source, command, operation);
      const effect = { source, command, value: h.presentation(source.ui).inspector.code };effects.push(effect);
      const receipt = Object.freeze({ effect });receipts.add(receipt);return receipt;
    },
    acknowledge(source, command, receipt, operation) { return receipts.has(receipt) && receipt.effect.source === source
      && receipt.effect.command === command && effects.includes(receipt.effect) && current(source) && operation.isCurrent(); },
  });
  h.adapter = adapter;h.facade.install(adapter);return { ...h, effects, nativeHooks: hooks };
}

test('actual native adapter plus UI lease accepts only completed private provider receipt and preserves complete records', async () => {
  const h = nativeFixture(), before = h.records();assert.equal(await h.store.getState().run(copy, h.version()), true);
  assert.equal(h.effects.length, 1);assert.equal(h.effects[0].value, h.store.getState().snapshot.inspector.code);assert.deepEqual(h.records(), before);
});

for (const result of [true, {}, { accepted: true }]) test(`actual native adapter denies unowned native result ${JSON.stringify(result)}`, async () => {
  const h = nativeFixture();h.nativeHooks.run = () => result;assert.equal(await h.store.getState().run(copy, h.version()), false);
  assert.deepEqual(h.effects, []);assert.equal(h.store.getState().pending, false);
});

test('actual adapter rejects canonical replacement during provider await, with no unleased post-await effect', async () => {
  const h = nativeFixture(), gate = deferred();let operation;
  h.nativeHooks.run = async (source, command, held) => { operation = held;await gate.promise;
    if (!held.isCurrent()) return null;assert.fail('foreign source must not authorize a provider completion'); };
  const result = h.store.getState().run(copy, h.version());assert.equal(operation.isCurrent(), true);
  h.replace('alpha');h.facade.publish();assert.equal(operation.isCurrent(), false);
  gate.resolve();assert.equal(await result, false);assert.deepEqual(h.effects, []);
});
