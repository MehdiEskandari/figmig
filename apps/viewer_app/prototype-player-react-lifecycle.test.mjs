import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { createPrototypePlayerNativeAdapter } from './viewer-app/prototype-player-native-adapter.js';
import { createPrototypeInlinePreviewDragController, prototypeInlinePreviewBoundPosition } from './viewer-app/prototype-inline-preview-drag.js';
import { trapPrototypeInlinePreviewTab } from './viewer-app/prototype-playback-a11y.js';

const compiled = await build({ stdin: { resolveDir: fileURLToPath(new URL('.', import.meta.url)), contents: `export * from './src/features/prototype-player/store';export * from './src/features/prototype-player/controller';export * from './src/features/prototype-player/gesture-intent';` }, bundle: true, write: false, platform: 'node', format: 'esm',
  // Keep the real native module's file URL: its device registry resolves local
  // assets from import.meta.url, which cannot use this compiled data: carrier.
  plugins: [{ name: 'actual-native-player-module', setup(bundler) { bundler.onResolve({ filter: /prototype-player-native-adapter\.js$/ }, () => ({ path: new URL('./viewer-app/prototype-player-native-adapter.js', import.meta.url).href, external: true })); } }],
  banner: { js: `import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});` } });
const actual = await import(`data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].contents).toString('base64')}`);
const copy = value => structuredClone(value), fixtures = [];
afterEach(() => { for (const h of fixtures.splice(0)) { h.facade.dispose();assert.deepEqual(h.errors, []); } });
const deferred = () => { let resolve;const promise = new Promise(yes => { resolve = yes; });return { promise, resolve }; };
function playerSnapshot() {
  return { version: 1, context: { scopeKey: 'document:actor', sessionKey: 'playback-1', surface: 'prototype', mode: 'present', embedded: false, available: true }, visible: true,
    layout: { footerCenterOffset: 0, commentsWidth: 0 }, header: { title: 'Example', filesHref: '/files/', editorHref: '/design/?doc=example', editorAction: 'navigate', identityName: 'You', identityInitial: 'Y' },
    navigation: { frameKey: 'frame-generation-1', frameId: 'alpha', frameName: 'Alpha', index: 0, count: 2, previousEnabled: true, nextEnabled: true, restartEnabled: true, exitEnabled: true, controlsVisible: true, counterVisible: true, leadingDividerVisible: true, trailingDividerVisible: true },
    flows: { available: true, anonymousDeepLink: false, catalogKey: 'catalog-1', entries: [{ key: 'entry-a', nodeId: 'alpha', name: 'Flow A', active: true }, { key: 'entry-b', nodeId: 'beta', name: 'Flow B', active: false }], activeNodeId: 'alpha', description: [{ key: 'rich-1', kind: 'p', href: '', children: [{ key: 'text-1', kind: 'text', text: 'Description' }] }] },
    options: { scaleMode: 'fit', contentScaling: 'fixed', uiHidden: false, shortcuts: true, hints: true }, device: { available: true, label: 'Phone', defaultLabel: 'Phone', presetId: 'phone', width: 320, height: 600, frameAvailable: true, frameShown: true, nextScaleMode: 'fill' },
    accessibility: { settings: { screenReaders: true, underlineLinks: false, simplifyActionsFocus: false, enhancedContrast: false, ignoreTextFieldShortcuts: false, rotateLayersShortcut: false, autoFollowSpotlight: true }, enabled: true, statusText: 'Enabled', semanticKey: 'semantic-1', tree: { key: 'article', kind: 'article', role: 'article', nodeId: 'alpha', name: 'Alpha', text: '', href: '', openInNewTab: false, children: [{ key: 'link', kind: 'hyperlink', role: 'link', nodeId: 'child', name: 'Go', text: '', href: '', openInNewTab: false, children: [] }] } },
    fullscreen: { available: true, enabled: false }, offline: { available: true, requestKey: 'offline-1', phase: 'idle', error: '' }, shared: { shareAvailable: true, commentsAvailable: true, commentsOpen: false }, loading: { phase: 'idle', title: '', message: '' } };
}
function inlineSnapshot() { return { version: 1, scopeKey: 'document:actor', openingKey: 'preview-1', childKey: 'load-1', available: true, open: true, nodeId: 'alpha', pageId: 'page', name: 'Alpha', previewHref: '/design/?preview=alpha', presentHref: '/proto/example', load: { phase: 'ready', message: '' }, navigation: { frameId: 'alpha', previousEnabled: true, nextEnabled: true }, geometry: { mode: 'custom', dialogWidth: 400, dialogHeight: 500, deviceRect: { x: 0, y: 0, width: 400, height: 460 }, contentRect: null, sourceImageRect: null, frameHref: '', presetId: '', styleName: '', frameTransform: '' }, controls: { previous: true, next: true, restart: true, retry: false, present: true, close: true } }; }
function nativeFixture(snapshot) {
  let revision = 1, cancelEpoch = 0, sequence = 0, active = null;
  const views = new WeakMap(), tokens = new WeakMap(), hooks = {}, calls = { read: 0, capture: [], execute: [], release: [], releaseView: [], cancel: 0, dispose: 0 };
  const state = { snapshot }, source = () => ({ revision, cancelEpoch, snapshot: state.snapshot });
  const same = saved => { const now = source();return Object.keys(now).every(key => now[key] === saved[key]); };
  const makeView = () => { const view = Object.freeze({ id: `view-${++sequence}` });views.set(view, { source: source(), released: false });return view; };
  const current = view => { hooks.current?.(view);const record = views.get(view);return !!record && !record.released && same(record.source); };
  const tokenCurrent = token => { const record = tokens.get(token);return !!record && !record.released && (same(record.source) || active === token && record.own && same(record.own)); };
  const accept = (token, mutate, effect = 'completed') => { const record = tokens.get(token);if (!record || active !== token || !tokenCurrent(token)) return { status: 'rejected', reason: 'stale' };mutate?.(state.snapshot);revision++;record.own = source();return { status: 'accepted', effect, successor: makeView() }; };
  const engine = {
    read() { calls.read++;hooks.read?.();return hooks.nullRead ? null : { snapshot: state.snapshot, view: makeView() }; }, current,
    capture(view, command) { calls.capture.push(copy(command));hooks.capture?.();if (!current(view) || hooks.denyCapture) return null;const token = Object.freeze({ id: `token-${++sequence}` });tokens.set(token, { source: source(), released: false, own: null });return token; }, tokenCurrent,
    execute(token, command, operation) { calls.execute.push({ token, command: copy(command), operation });if (!tokenCurrent(token) || !operation.isCurrent()) return { status: 'rejected', reason: 'stale' };active = token;
      if (hooks.execute) return hooks.execute({ token, command, operation, accept });return { status: 'accepted', effect: 'noop', successor: null }; },
    release(token) { calls.release.push(token);const record = tokens.get(token);if (record) record.released = true;if (active === token) active = null;hooks.release?.(token); },
    releaseView(view) { calls.releaseView.push(view);const record = views.get(view);if (record) record.released = true; },
    cancel() { calls.cancel++;cancelEpoch++;hooks.cancel?.(); }, dispose() { calls.dispose++;cancelEpoch++; },
  };
  return { engine, calls, hooks, state, views, tokens, accept, replace(next) { state.snapshot = next;revision++; }, touch() { revision++; }, cancelOnly() { engine.cancel(); } };
}
function clockFixture() {
  let sequence = 0;const tasks = new Map(), delays = [];
  return { tasks, delays, schedule: { frame(callback) { const id = ++sequence;tasks.set(id, callback);return id; }, cancelFrame(id) { tasks.delete(id); }, timeout(callback, delay) { const id = ++sequence;tasks.set(id, callback);delays.push(delay);return id; }, clearTimeout(id) { tasks.delete(id); } }, flush() { const callbacks = [...tasks.values()];tasks.clear();for (const callback of callbacks) callback(); } };
}
/** Actual TS/Zustand/controller + retained pure native drag math. Engine ports
 * and DOM below are explicit private protocol fixtures, not main native ACK,
 * browser focus/caret/iframe/resize rendering or external service effect proof. */
function fixture({ playerSnapshot: initialPlayer = playerSnapshot(), inlineSnapshot: initialInline = inlineSnapshot() } = {}) {
  const errors = [], player = nativeFixture(initialPlayer), inline = nativeFixture(initialInline), clock = clockFixture();
  const store = actual.createPrototypePlayerStore(error => errors.push(error));
  const facade = actual.createPrototypePlayerReactController(store, { report: error => errors.push(error) }, clock.schedule);
  facade.install(player.engine);facade.install(inline.engine, 'inline');
  const h = { store, facade, errors, player, inline, clock, version: (slot = 'player') => store.getState()[slot === 'player' ? 'playerSnapshot' : 'inlineSnapshot'].version,
    records: () => copy({ documents: [{ id: 'alpha', private: { keep: ['all', 'fields'] } }], history: [] }) };
  fixtures.push(h);return h;
}
const restart = { kind: 'restart' }, full = { kind: 'fullscreen', enabled: true };

test('both state snapshots copy declared scalar trees/rects/layout and exclude native records/tokens/functions', () => {
  const h = fixture();const p = h.player.state.snapshot, i = h.inline.state.snapshot;
  p.secret = { record: true };p.flows.entries[0].record = new Map();p.accessibility.tree.source = h.player.engine;
  i.geometry.record = { source: true };i.extra = () => {};
  h.facade.publish(p);h.facade.publish(i, 'inline');
  const state = h.store.getState();assert.equal(state.playerSnapshot.secret, undefined);assert.equal(state.playerSnapshot.flows.entries[0].record, undefined);
  assert.equal(state.playerSnapshot.accessibility.tree.source, undefined);assert.equal(state.inlineSnapshot.geometry.record, undefined);assert.equal(state.inlineSnapshot.extra, undefined);
  assert.ok(Object.isFrozen(state.playerSnapshot.accessibility.tree.children));assert.ok(Object.isFrozen(state.inlineSnapshot.geometry.deviceRect));
  p.flows.entries[0].name = 'External';assert.equal(state.playerSnapshot.flows.entries[0].name, 'Flow A');assert.equal(JSON.stringify(state.playerSnapshot).includes('token-'), false);
});

test('duplicate actual read keeps version/view/receipt; scalar publication cannot manufacture an engine view', () => {
  const h = fixture(), snapshot = h.store.getState().playerSnapshot, version = h.version(), receipt = h.store.getState().begin(restart, version);
  h.facade.publish({ ...h.player.state.snapshot, header: { title: 'Forged' } });
  assert.equal(h.store.getState().playerSnapshot, snapshot);assert.equal(h.version(), version);assert.equal(h.player.calls.release.length, 0);
  assert.ok(receipt);assert.equal(h.player.calls.read, 2);
});

test('initiating-stack fullscreen/clipboard execute starts before Promise continuation', async () => {
  const h = fixture(), gate = deferred(), order = [];
  h.player.hooks.execute = ({ operation }) => { order.push('native invocation');return gate.promise.then(() => operation.isCurrent() ? { status: 'accepted', effect: 'dispatched', successor: null } : { status: 'rejected', reason: 'cancelled' }); };
  const result = h.store.getState().run(full, h.version());order.push('caller continuation');assert.deepEqual(order, ['native invocation', 'caller continuation']);
  gate.resolve();assert.equal(await result, true);
});

for (const slot of ['player', 'inline']) test(`${slot} prepared pointer receipt consumes exactly once before synchronous native reentry`, async () => {
  const h = fixture(), owner = h[slot], version = h.version(slot), c = restart;
  const receipt = slot === 'player' ? h.store.getState().begin(c, version) : h.store.getState().begin(c, version, slot);let nested;
  owner.hooks.execute = () => { nested = h.store.getState().run(c, version, receipt, slot);return { status: 'accepted', effect: 'noop', successor: null }; };
  assert.equal(await h.store.getState().run(c, version, receipt, slot), true);assert.equal(await nested, false);
  assert.equal(await h.store.getState().run(c, version, receipt, slot), false);assert.equal(owner.calls.capture.length, 1);assert.equal(owner.calls.execute.length, 1);assert.equal(owner.calls.release.length, 1);
});

test('false pointer preparation never falls back to a fresh click capture', async () => {
  const h = fixture();h.player.hooks.denyCapture = true;const version = h.version(), receipt = h.store.getState().begin(restart, version);assert.equal(receipt, null);
  h.player.hooks.denyCapture = false;assert.equal(await h.store.getState().run(restart, version, 'denied-pointer-receipt'), false);assert.equal(h.player.calls.capture.length, 1);assert.equal(h.player.calls.execute.length, 0);
});

test('prepared Flow command keeps exact catalog/entry/node and rejects altered click payload', async () => {
  const h = fixture(), version = h.version(), command = { kind: 'start-flow', entryKey: 'entry-a', nodeId: 'alpha', catalogKey: 'catalog-1', record: h.player.state.snapshot };
  const receipt = h.store.getState().begin(command, version);assert.deepEqual(h.player.calls.capture[0], { kind: 'start-flow', entryKey: 'entry-a', nodeId: 'alpha', catalogKey: 'catalog-1' });
  assert.equal(await h.store.getState().run({ ...command, nodeId: 'beta' }, version, receipt), false);assert.equal(h.player.calls.execute.length, 0);assert.equal(h.player.calls.release.length, 1);
});

for (const result of [true, undefined, null, { status: 'accepted', effect: 'unknown', successor: null }, { status: 'rejected', reason: 'native' }]) test(`malformed/bare/native rejected completion ${JSON.stringify(result)} never authorizes acceptance`, async () => {
  const h = fixture();h.player.hooks.execute = () => result;assert.equal(await h.store.getState().run(restart, h.version()), false);assert.equal(h.store.getState().playerPending, false);
});

for (const effect of ['completed', 'dispatched', 'noop']) test(`explicit bounded ${effect} outcome is preserved without inferring browser/service achievement`, async () => {
  const h = fixture(), before = h.records();h.player.hooks.execute = () => ({ status: 'accepted', effect, successor: null });
  assert.equal(await h.store.getState().run({ kind: 'copy-link' }, h.version()), true);assert.equal(h.store.getState().playerUi.feedback.kind, null);assert.deepEqual(h.records(), before);
});

for (const slot of ['player', 'inline']) test(`${slot} foreign replacement during async completion retires immediately on publication`, async () => {
  const h = fixture(), owner = h[slot], gate = deferred();let operation;
  owner.hooks.execute = ({ operation: op }) => { operation = op;return gate.promise; };
  const result = h.store.getState().run(restart, h.version(slot), undefined, slot);assert.equal(operation.isCurrent(), true);
  owner.replace(copy(owner.state.snapshot));h.facade.publish(undefined, slot);assert.equal(operation.isCurrent(), false);assert.equal(h.store.getState()[slot === 'player' ? 'playerPending' : 'inlinePending'], false);
  gate.resolve({ status: 'accepted', effect: 'completed', successor: null });assert.equal(await result, false);
});

test('exact native own navigation publication queues until accepted successor; no ID-based adoption', async () => {
  const h = fixture();h.store.getState().changeUi({ kind: 'flow-sidebar', open: true }, h.version());
  h.player.hooks.execute = ({ token, accept }) => {
    const result = accept(token, snapshot => { snapshot.navigation.frameId = 'beta';snapshot.navigation.frameKey = 'frame-generation-2';snapshot.context.sessionKey = 'playback-2'; });
    h.facade.publish();assert.equal(h.store.getState().playerSnapshot.navigation.frameId, 'alpha');return result;
  };
  assert.equal(await h.store.getState().run({ kind: 'adjacent', offset: 1 }, h.version()), true);
  assert.equal(h.store.getState().playerSnapshot.navigation.frameId, 'beta');assert.equal(h.store.getState().playerUi.flowSidebarOpen, true);
});

test('foreign view substituted for accepted successor and reentrant source change during read are denied', async () => {
  const h = fixture();h.player.hooks.execute = () => ({ status: 'accepted', effect: 'completed', successor: { id: 'same-looking-view' } });
  assert.equal(await h.store.getState().run(restart, h.version()), false);
  h.player.hooks.execute = ({ token, accept }) => { const result = accept(token);h.player.hooks.read = () => h.player.touch();return result; };
  assert.equal(await h.store.getState().run(restart, h.version()), false);h.player.hooks.read = null;
});

test('native cancel without publication blocks old prepared callback and late async completion', async () => {
  const h = fixture(), version = h.version(), receipt = h.store.getState().begin(restart, version);h.player.cancelOnly();
  assert.equal(await h.store.getState().run(restart, version, receipt), false);assert.equal(h.player.calls.execute.length, 0);
  h.facade.publish();const gate = deferred();h.player.hooks.execute = () => gate.promise;const pending = h.store.getState().run(restart, h.version());
  h.facade.cancel('player');gate.resolve({ status: 'accepted', effect: 'completed', successor: null });assert.equal(await pending, false);
});

for (const what of ['scope', 'opening', 'engine', 'disconnect']) test(`${what} replacement resets only its exact private view/transients`, () => {
  const h = fixture();h.store.getState().changeUi({ kind: 'spotlight', active: true }, h.version());const inlineVersion = h.version('inline'), inlineReceipt = h.store.getState().begin(restart, inlineVersion, 'inline');
  if (what === 'scope') { const next = copy(h.player.state.snapshot);next.context.scopeKey = 'document:other-actor';h.player.replace(next);h.facade.publish(); }
  if (what === 'opening') { const next = copy(h.player.state.snapshot);next.context.sessionKey = 'playback-foreign';h.player.replace(next);h.facade.publish(); }
  if (what === 'engine') h.facade.install({ ...h.player.engine });
  if (what === 'disconnect') h.facade.disconnect('player');
  assert.equal(h.store.getState().playerUi.spotlightActive, false);assert.equal(h.version('inline'), inlineVersion);assert.ok(inlineReceipt);assert.equal(h.inline.calls.release.length, 0);
});

test('independent concurrent Player and parent Preview executions do not retire each other', async () => {
  const h = fixture(), a = deferred(), b = deferred();h.player.hooks.execute = () => a.promise;h.inline.hooks.execute = () => b.promise;
  const player = h.store.getState().run(restart, h.version()), inline = h.store.getState().run(restart, h.version('inline'), undefined, 'inline');
  assert.equal(h.store.getState().playerPending, true);assert.equal(h.store.getState().inlinePending, true);
  h.facade.cancel('player');a.resolve({ status: 'accepted', effect: 'noop', successor: null });b.resolve({ status: 'accepted', effect: 'noop', successor: null });
  assert.equal(await player, false);assert.equal(await inline, true);
});

test('scope unavailable and per-command capability gates deny before capture, including semantic/catalog mismatches', () => {
  const h = fixture();const next = copy(h.player.state.snapshot);next.device.frameAvailable = false;next.fullscreen.available = false;next.shared.shareAvailable = false;next.navigation.nextEnabled = false;
  h.player.replace(next);h.facade.publish();for (const c of [{ kind: 'set-device-frame', shown: false }, full, { kind: 'open-share' }, { kind: 'adjacent', offset: 1 }, { kind: 'activate-semantic', semanticKey: 'foreign', entryKey: 'link' }, { kind: 'start-flow', catalogKey: 'foreign', entryKey: 'entry-a', nodeId: 'alpha' }]) assert.equal(h.store.getState().begin(c, h.version()), null);
  assert.equal(h.player.calls.capture.length, 0);
  next.context.available = false;h.player.touch();h.facade.publish();assert.equal(h.store.getState().begin(restart, h.version()), null);
});

test('exclusive menus/nesting/modal/sidebar/Spotlight are UI-only and preserve full records/history', () => {
  const h = fixture(), before = h.records();const ui = c => h.store.getState().changeUi(c, h.version());
  assert.equal(ui({ kind: 'menu', menu: 'options' }), true);assert.equal(ui({ kind: 'advanced', menu: 'options' }), true);assert.equal(ui({ kind: 'menu', menu: 'device' }), true);
  assert.equal(h.store.getState().playerUi.advanced, null);assert.equal(ui({ kind: 'advanced', menu: 'options' }), false);
  assert.equal(ui({ kind: 'accessibility-dialog', open: true }), true);assert.equal(h.store.getState().playerUi.menu, null);
  assert.equal(ui({ kind: 'flow-sidebar', open: true }), true);assert.equal(ui({ kind: 'spotlight', active: true }), true);assert.deepEqual(h.records(), before);assert.equal(h.player.calls.execute.length, 0);
});

test('native frame/geometry publication keeps Preview position/size and child-opening lifecycle isolated', () => {
  const h = fixture(), fence = h.store.getState().fence('inline');assert.equal(h.store.getState().inlineGeometry({ left: 20, top: 30, width: 500, height: 400 }, fence), true);
  const next = copy(h.inline.state.snapshot);next.navigation.frameId = 'beta';next.childKey = 'load-2';next.geometry.dialogHeight = 600;h.inline.replace(next);h.facade.publish(undefined, 'inline');
  assert.deepEqual(h.store.getState().inlineUi, { left: 20, top: 30, width: 500, height: 400, dragging: false, resizing: false });
  next.openingKey = 'preview-2';h.inline.touch();h.facade.publish(undefined, 'inline');assert.equal(h.store.getState().inlineUi.left, null);assert.equal(h.store.getState().inlineUi.width, null);
});

class FakeWindow extends EventTarget { constructor() { super();this.innerWidth = 1000;this.innerHeight = 700;this.observers = [];const owner = this;this.ResizeObserver = class { constructor(callback) { this.callback = callback;owner.observers.push(this);this.disconnected = false; } observe(element) { this.element = element; } disconnect() { this.disconnected = true; } fire() { this.callback([{ target: this.element }]); } }; } }
class FakeDocument extends EventTarget { constructor() { super();this.defaultView = new FakeWindow();this.body = new FakeElement(this, 'body');this.activeElement = this.body; } }
class FakeElement extends EventTarget {
  constructor(doc, id = '', attributes = {}) { super();this.ownerDocument = doc;this.nodeType = 1;this.id = id;this.attributes = { ...attributes };this.children = [];this.parent = null;this.isConnected = true;this.style = { width: '', height: '' };this.dataset = {};this.tabIndex = ['button', 'input', 'iframe', 'a', 'select', 'textarea'].includes(attributes.tag) ? 0 : -1;this.disabled = false;this.focuses = 0;this.clicks = 0;this.rect = { left: 100, top: 20, width: 400, height: 500 };for (const [key, value] of Object.entries(attributes)) if (key.startsWith('data-')) this.dataset[key.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = value; }
  append(...children) { for (const child of children) { child.parent = this;this.children.push(child); }return this; }
  all() { return this.children.flatMap(child => [child, ...child.all()]); }
  contains(element) { return element === this || this.all().includes(element); }
  matches(selector) { if (selector.startsWith('#')) return this.id === selector.slice(1);const m = selector.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);if (m) return m[1] === 'id' ? !!this.id : m[1] === 'tabindex' ? this.tabIndex !== undefined : m[2] === undefined ? Object.hasOwn(this.attributes, m[1]) : this.attributes[m[1]] === m[2];return this.attributes.tag === selector; }
  closest(selector) { const choices = selector.split(',');for (let element = this; element;element = element.parent) if (choices.some(choice => element.matches(choice))) return element;return null; }
  querySelectorAll(selector) { return this.all().filter(element => selector.split(',').some(choice => element.matches(choice))); }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  getAttribute(key) { return this.attributes[key] ?? null; }
  getBoundingClientRect() { return { ...this.rect, x: this.rect.left, y: this.rect.top }; }
  focus() { this.ownerDocument.activeElement = this;this.focuses++; }
  blur() { this.blurs = (this.blurs || 0) + 1;if (this.ownerDocument.activeElement === this) this.ownerDocument.activeElement = this.ownerDocument.body; }
  click() { this.clicks++;this.onClick?.(); }
  setPointerCapture(id) { this.capture = id; } hasPointerCapture(id) { return this.capture === id; } releasePointerCapture() { this.capture = null; }
}
function domFixture(h) {
  const doc = new FakeDocument(), p = new FakeElement(doc, 'player-host'), i = new FakeElement(doc, 'inline-host');doc.body.append(p, i);
  const add = (root, id, attrs = {}) => { const element = new FakeElement(doc, id, attrs);root.append(element);return element; };
  const chrome = add(p, 'prototype-playback-chrome'), title = add(chrome, 'prototype-playback-title-options', { tag: 'button' }), options = add(chrome, 'prototype-playback-options', { tag: 'button' }), multiplayer = add(chrome, 'prototype-playback-multiplayer', { tag: 'button' });
  const menu = add(chrome, 'prototype-playback-options-menu', { role: 'menu' }), first = add(menu, 'first', { tag: 'button', role: 'menuitemcheckbox', 'data-player-menu-key': 'first', 'aria-checked': 'true' }), advanced = add(menu, 'advanced', { tag: 'button', role: 'menuitem', 'data-player-menu-key': 'advanced', 'data-prototype-playback-options-action': 'advanced' });
  const nested = add(chrome, 'prototype-playback-advanced-menu', { role: 'menu' }), nestedFirst = add(nested, 'nested-first', { tag: 'button', role: 'menuitemcheckbox', 'data-player-menu-key': 'nested:first' });
  const modal = add(chrome, 'prototype-playback-accessibility-dialog'), modalFirst = add(modal, 'prototype-accessibility-screen-readers', { tag: 'input' }), modalLast = add(modal, 'modal-close', { tag: 'button' });
  const tree = add(chrome, 'prototype-playback-accessibility-tree'), status = add(chrome, 'prototype-playback-screenreader-status');
  const sidebar = add(chrome, 'prototype-playback-flow-sidebar'), flowA = add(sidebar, 'flow-a', { tag: 'button', 'data-prototype-playback-flow-start': 'alpha' }), flowB = add(sidebar, 'flow-b', { tag: 'button', 'data-prototype-playback-flow-start': 'beta' });
  const dialog = add(i, 'prototype-inline-preview'), toolbar = add(dialog, 'prototype-inline-preview-toolbar'), close = add(toolbar, 'prototype-inline-preview-close', { tag: 'button', 'data-prototype-inline-preview-drag-exclude': 'true' }), frame = add(dialog, 'prototype-inline-preview-frame', { tag: 'iframe' });
  h.facade.render('player', p);h.facade.render('inline', i);
  return { doc, p, i, chrome, title, options, multiplayer, menu, first, advanced, nested, nestedFirst, modal, modalFirst, modalLast, tree, status, sidebar, flowA, flowB, dialog, toolbar, close, frame, add };
}
const key = (target, value, extra = {}) => ({ target, key: value, keyCode: 0, isComposing: false, defaultPrevented: false, stopped: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; }, stopImmediatePropagation() { this.stopped = true; }, ...extra });
const pointer = (target, extra = {}) => ({ target, button: 0, pointerId: 1, isPrimary: true, clientX: 100, clientY: 20, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, ...extra });

test('shared Share/Comments keyboard yields without consuming and native runtime grammar is invoked once', () => {
  const h = fixture(), d = domFixture(h);let shared = true, native = 0;h.facade.configure({ sharedKeyboard: () => shared, nativeKeyboard: () => { native++;return true; } });
  const event = key(d.options, 'Escape');assert.equal(h.facade.handleKeyboard(event), false);assert.equal(event.defaultPrevented, false);assert.equal(native, 0);
  shared = false;assert.equal(h.facade.handleKeyboard(event), true);assert.equal(native, 1);
  assert.equal(h.facade.handleKeyboard(key(d.options, 'r', { isComposing: true })), false);assert.equal(h.facade.handleKeyboard(key(d.options, 'r', { keyCode: 229 })), false);assert.equal(native, 1);
});

test('menus own roving/home/end/Enter/nested Escape, preserving native fallback after all local stages', () => {
  const h = fixture(), d = domFixture(h);let native = 0;h.facade.configure({ nativeKeyboard: () => { native++;return true; } });
  h.facade.playerActions().changeUi({ kind: 'menu', menu: 'options' }, h.version());h.clock.flush();assert.equal(d.first.focuses, 1);
  assert.equal(h.facade.handleKeyboard(key(d.first, 'End')), true);assert.equal(d.doc.activeElement, d.advanced);assert.equal(h.store.getState().playerUi.rovingKey, 'advanced');
  assert.equal(h.facade.handleKeyboard(key(d.advanced, 'ArrowRight')), true);h.clock.flush();assert.equal(h.store.getState().playerUi.advanced, 'options');assert.equal(d.doc.activeElement, d.nestedFirst);
  assert.equal(h.facade.handleKeyboard(key(d.nestedFirst, 'Escape')), true);h.clock.flush();assert.equal(h.store.getState().playerUi.advanced, null);assert.equal(d.doc.activeElement, d.advanced);
  assert.equal(h.facade.handleKeyboard(key(d.advanced, 'Enter')), true);assert.equal(d.advanced.clicks, 1);assert.equal(native, 0);
  assert.equal(h.facade.handleKeyboard(key(d.advanced, 'Escape')), true);h.clock.flush();assert.equal(d.doc.activeElement, d.options);
  assert.equal(h.facade.handleKeyboard(key(d.options, 'Escape')), true);assert.equal(native, 1);
});

for(const activation of ['Enter',' '])test(`menu capture ${JSON.stringify(activation)} clears its exact mounted pointer gesture before programmatic keyboard click`,()=>{
  const h=fixture(),d=domFixture(h),calls=[];h.facade.playerActions().changeUi({kind:'menu',menu:'options'},h.version());
  const cleanup=actual.registerPlayerCommandGesture(d.first,()=>calls.push('pointer-cancel'));d.first.onClick=()=>calls.push('keyboard-click');
  assert.equal(h.facade.handleKeyboard(key(d.first,activation)),true);assert.deepEqual(calls,['pointer-cancel','keyboard-click']);cleanup();
});
for(const replacement of ['gesture','native-view'])test(`menu keyboard cleanup ${replacement} reentry cannot click a foreign mounted owner`,()=>{
  const h=fixture(),d=domFixture(h),calls=[];h.facade.playerActions().changeUi({kind:'menu',menu:'options'},h.version());
  const cleanup=actual.registerPlayerCommandGesture(d.first,()=>{calls.push('pointer-cancel');if(replacement==='gesture')actual.registerPlayerCommandGesture(d.first,()=>{});else h.player.cancelOnly();});
  d.first.onClick=()=>calls.push('foreign-click');assert.equal(h.facade.handleKeyboard(key(d.first,'Enter')),true);assert.deepEqual(calls,['pointer-cancel']);cleanup();
});
test('Player owned pointerleave reveals then auto-hides current chrome without native commands',()=>{
  const h=fixture(),d=domFixture(h);h.store.getState().reveal(false);d.p.dispatchEvent(new Event('pointerleave'));
  assert.equal(h.store.getState().playerUi.chromeVisible,true);assert.equal(h.clock.delays.at(-1),2000);h.clock.flush();
  assert.equal(h.store.getState().playerUi.chromeVisible,false);assert.equal(h.player.calls.execute.length,0);
});
for(const protection of ['menu','focus'])test(`Player pointerleave auto-hide preserves ${protection} ownership`,()=>{
  const h=fixture(),d=domFixture(h);
  if(protection==='menu'){h.facade.playerActions().changeUi({kind:'menu',menu:'options'},h.version());h.clock.tasks.clear();}else d.options.focus();
  d.p.dispatchEvent(new Event('pointerleave'));h.clock.flush();assert.equal(h.store.getState().playerUi.chromeVisible,true);assert.equal(h.player.calls.execute.length,0);
});
test('Player pointerleave scheduled work is fenced against native cancel without a publication',()=>{
  const h=fixture(),d=domFixture(h);d.p.dispatchEvent(new Event('pointerleave'));const callback=[...h.clock.tasks.values()].at(-1);assert.ok(callback);
  h.player.cancelOnly();callback();assert.equal(h.store.getState().playerUi.chromeVisible,true);assert.equal(h.player.calls.execute.length,0);
});
test('retained Player pointerleave callback cannot schedule against an exact-container remount',()=>{
  const h=fixture(),d=domFixture(h),callbacks=[],add=d.p.addEventListener.bind(d.p);
  d.p.addEventListener=(name,callback,options)=>{if(name==='pointerleave')callbacks.push(callback);add(name,callback,options);};
  h.facade.render('player',d.p);const old=callbacks.at(-1);h.facade.render('player',d.p);h.clock.tasks.clear();h.store.getState().reveal(false);
  old();assert.equal(h.store.getState().playerUi.chromeVisible,false);assert.equal(h.clock.tasks.size,0);
  callbacks.at(-1)();assert.equal(h.store.getState().playerUi.chromeVisible,true);assert.equal(h.clock.delays.at(-1),2000);
});
test('Accessibility modal traps both Tab directions and Escape restores exact Options trigger', () => {
  const h = fixture(), d = domFixture(h);h.facade.playerActions().changeUi({ kind: 'accessibility-dialog', open: true }, h.version());h.clock.flush();assert.equal(d.doc.activeElement, d.modalFirst);
  d.modalLast.focus();assert.equal(h.facade.handleKeyboard(key(d.modalLast, 'Tab')), true);assert.equal(d.doc.activeElement, d.modalFirst);
  assert.equal(h.facade.handleKeyboard(key(d.modalFirst, 'Tab', { shiftKey: true })), true);assert.equal(d.doc.activeElement, d.modalLast);
  h.facade.handleKeyboard(key(d.modalLast, 'Escape'));h.clock.flush();assert.equal(h.store.getState().playerUi.accessibilityOpen, false);assert.equal(d.doc.activeElement, d.options);
});

test('Flow list arrows/Home/End own focus while accepted native Flow successor keeps row return', async () => {
  const h = fixture(), d = domFixture(h);h.facade.playerActions().changeUi({ kind: 'flow-sidebar', open: true }, h.version());d.flowA.focus();
  assert.equal(h.facade.handleKeyboard(key(d.flowA, 'ArrowDown')), true);assert.equal(d.doc.activeElement, d.flowB);
  assert.equal(h.facade.handleKeyboard(key(d.flowB, 'Home')), true);assert.equal(d.doc.activeElement, d.flowA);
  h.player.hooks.execute = ({ token, accept }) => accept(token, p => { p.navigation.frameId = 'beta';p.flows.activeNodeId = 'beta'; });
  assert.equal(await h.facade.playerActions().run({ kind: 'start-flow', entryKey: 'entry-b', nodeId: 'beta', catalogKey: 'catalog-1' }, h.version()), true);h.clock.flush();assert.equal(d.doc.activeElement, d.flowB);
});

for (const invalidate of ['cancel-only', 'view-replacement', 'foreign-focus', 'disconnected-target', 'duplicate-ref']) test(`delayed menu focus rejects ${invalidate} without capture/renew`, () => {
  const h = fixture(), d = domFixture(h);h.facade.playerActions().changeUi({ kind: 'menu', menu: 'options' }, h.version());const captures = h.player.calls.capture.length;
  if (invalidate === 'cancel-only') h.player.cancelOnly();
  if (invalidate === 'view-replacement') h.player.touch();
  if (invalidate === 'foreign-focus') d.close.focus();
  if (invalidate === 'disconnected-target') { d.first.isConnected = false;d.advanced.isConnected = false; }
  if (invalidate === 'duplicate-ref') d.add(d.chrome, 'prototype-playback-options-menu', { role: 'menu' });
  h.clock.flush();assert.equal(d.first.focuses, 0);assert.equal(h.player.calls.capture.length, captures);
});

test('Skip current semantic/status focus is fenced, and cancel-only blocks reveal/status timers without publication', () => {
  const h = fixture(), d = domFixture(h);h.facade.playerActions().changeUi({ kind: 'skip-content' }, h.version());h.clock.flush();assert.equal(d.doc.activeElement, d.tree);
  d.doc.activeElement = d.doc.body;h.facade.reveal(true);h.facade.feedback('scale', 'Device scale: Fill screen', 1800);h.player.cancelOnly();h.clock.flush();
  assert.equal(h.store.getState().playerUi.chromeVisible, true);assert.equal(h.store.getState().playerUi.feedback.kind, 'scale');assert.equal(h.player.calls.capture.length, 0);
});

test('independent Inline installation does not cancel current Player focus/status/reveal schedules', () => {
  const h = fixture(), d = domFixture(h);h.facade.playerActions().changeUi({ kind: 'menu', menu: 'options' }, h.version());h.facade.install({ ...h.inline.engine }, 'inline');h.clock.flush();assert.equal(d.doc.activeElement, d.first);
});

test('committed refs/layout are unique,current,measured and deduplicated; read-only port cannot make a publication loop', () => {
  const h = fixture(), d = domFixture(h), observations = [];h.facade.configure({ committed(slot, observation) { observations.push({ slot, observation });h.facade.commit(slot); } });
  assert.equal(h.facade.commit('player'), true);assert.equal(h.facade.commit('player'), true);assert.equal(observations.length, 1);
  assert.equal(observations[0].observation.refs['prototype-playback-title-options'], d.title);assert.equal(observations[0].observation.layout.flowWidth, d.sidebar.rect.width);
  assert.equal(h.store.getState().playerUi.titleMenuLeft, 300);h.player.cancelOnly();assert.equal(observations[0].observation.isCurrent(), false);assert.equal(h.facade.commit('player'), false);assert.equal(observations.length, 1);
});

test('Preview header drag reuses exact native threshold/bounds; explicitly excluded Close never starts a drag', () => {
  const h = fixture(), d = domFixture(h), before = h.records();assert.equal(h.facade.beginGeometry(pointer(d.close)), false);
  assert.equal(h.facade.beginGeometry(pointer(d.toolbar)), true);assert.equal(h.facade.moveGeometry(pointer(d.toolbar, { clientX: 101, clientY: 21 })), true);assert.equal(h.store.getState().inlineUi.dragging, false);
  const moved = pointer(d.toolbar, { clientX: 5000, clientY: 5000 });h.facade.moveGeometry(moved);
  assert.deepEqual({ left: h.store.getState().inlineUi.left, top: h.store.getState().inlineUi.top }, prototypeInlinePreviewBoundPosition({ left: 5000, top: 5000 }, { viewportWidth: 1000, viewportHeight: 700, width: 400 }));
  assert.equal(h.store.getState().inlineUi.dragging, true);assert.equal(h.facade.finishGeometry(pointer(d.toolbar, { pointerId: 2 })), false);assert.equal(h.facade.finishGeometry(pointer(d.toolbar)), true);assert.equal(h.store.getState().inlineUi.dragging, false);assert.deepEqual(h.records(), before);assert.equal(h.inline.calls.execute.length, 0);
});

test('Preview pointer cancellation/blur/scope loss restores only exact live opening and never authors records', () => {
  const h = fixture(), d = domFixture(h);h.facade.beginGeometry(pointer(d.toolbar));h.facade.moveGeometry(pointer(d.toolbar, { clientX: 180, clientY: 100 }));assert.equal(h.facade.cancelGeometry(2), false);assert.equal(h.facade.cancelGeometry(1), true);assert.equal(h.store.getState().inlineUi.left, null);
  h.facade.beginGeometry(pointer(d.toolbar));h.facade.moveGeometry(pointer(d.toolbar, { clientX: 190 }));const next = copy(h.inline.state.snapshot);next.openingKey = 'foreign-preview';h.inline.replace(next);h.facade.publish(undefined, 'inline');assert.equal(h.facade.moveGeometry(pointer(d.toolbar, { clientX: 210 })), false);assert.equal(h.store.getState().inlineUi.left, null);
});

test('CSS native resize observation preserves browser grip and is exact-view fenced with no native command', () => {
  const h = fixture(), d = domFixture(h), before = h.records();h.facade.commit('inline');h.clock.flush();const observer = d.doc.defaultView.observers[0];assert.ok(observer);
  d.dialog.style.width = '530px';d.dialog.style.height = '410px';d.dialog.rect.width = 530;d.dialog.rect.height = 410;observer.fire();assert.equal(h.store.getState().inlineUi.width, 530);assert.equal(h.store.getState().inlineUi.height, 410);
  h.inline.cancelOnly();d.dialog.style.width = '600px';d.dialog.rect.width = 600;observer.fire();assert.equal(h.store.getState().inlineUi.width, 530);assert.equal(h.inline.calls.execute.length, 0);assert.deepEqual(h.records(), before);
});

test('Preview iframe ref remains fixed through harmless native frame geometry publication; frame ports reject stale current proof', () => {
  const h = fixture(), d = domFixture(h), calls = [];h.facade.configure({ inlineFrameEvent: (kind, frame, current) => calls.push({ kind, frame, current }) });h.facade.commit('inline');
  h.facade.frameEvent('load', d.frame);assert.equal(calls.length, 1);const next = copy(h.inline.state.snapshot);next.navigation.frameId = 'beta';next.geometry.dialogHeight = 600;h.inline.replace(next);h.facade.publish(undefined, 'inline');h.facade.commit('inline');h.facade.frameEvent('error', d.frame);
  assert.equal(calls.length, 2);assert.equal(calls[0].frame, calls[1].frame);assert.equal(calls[0].current(), false);h.inline.cancelOnly();h.facade.frameEvent('load', d.frame);assert.equal(calls.length, 2);
});

test('Preview keyboard close dispatches exact native close and traps parent Tab; shared priority remains first', async () => {
  const h = fixture(), d = domFixture(h);d.frame.focus();assert.equal(h.facade.handleKeyboard(key(d.frame, 'Tab'), 'inline'), true);assert.equal(d.doc.activeElement, d.close);
  assert.equal(h.facade.handleKeyboard(key(d.close, 'Escape'), 'inline'), true);await Promise.resolve();assert.deepEqual(h.inline.calls.execute[0].command, { kind: 'close' });
});

test('disconnect/rebootstrap retains roots, removes old work and binds a fresh current engine', () => {
  const h = fixture(), d = domFixture(h);h.facade.playerActions().changeUi({ kind: 'menu', menu: 'options' }, h.version());h.facade.disconnect('player');h.clock.flush();assert.equal(d.first.focuses, 0);
  h.facade.install({ ...h.player.engine });h.facade.playerActions().changeUi({ kind: 'menu', menu: 'options' }, h.version());h.clock.flush();assert.equal(d.first.focuses, 1);
});


test('late accepted completion cannot focus or show feedback in a foreign reconnected engine', async () => {
  const h = fixture(), d = domFixture(h);let once = true;
  h.player.hooks.release = () => { if (!once) return;once = false;const next = nativeFixture(playerSnapshot());h.facade.install(next.engine); };
  const accepted = await h.facade.playerActions().run({ kind: 'set-scale', mode: 'fill', showStatus: true }, h.version());
  assert.equal(accepted, true);assert.equal(h.store.getState().playerUi.feedback.kind, null);h.clock.flush();assert.equal(d.first.focuses, 0);
});

// Frozen c14f6371 native togglePrototypePlaybackAdvancedOption114040–114042
// closes Options/Advanced; Device-frame116497–116500 closes its own family.
test('policy closes its native advanced family while scaling restores the initiating menu trigger', async () => {
  const h = fixture(), d = domFixture(h);h.facade.playerActions().changeUi({ kind: 'menu', menu: 'options' }, h.version());h.facade.playerActions().changeUi({ kind: 'advanced', menu: 'options' }, h.version());h.clock.flush();
  assert.equal(await h.facade.playerActions().run({ kind: 'set-policy', option: 'hints', enabled: false }, h.version()), true);
  assert.equal(h.store.getState().playerUi.menu, null);assert.equal(h.store.getState().playerUi.advanced, null);
  h.facade.playerActions().changeUi({ kind: 'menu', menu: 'options' }, h.version());h.clock.flush();
  assert.equal(await h.facade.playerActions().run({ kind: 'set-content-scaling', mode: 'responsive' }, h.version()), true);h.clock.flush();assert.equal(h.store.getState().playerUi.menu, null);assert.equal(d.doc.activeElement.id, d.options.id);
});

for (const [command, expected, delay] of [
  [{ kind: 'set-scale', mode: 'fit', showStatus: true }, 'Device scale: Fit width and height', 1800],
  [{ kind: 'set-scale', mode: 'actual', showStatus: true }, 'Device scale: Actual size (100%)', 1800],
  [{ kind: 'set-ui-hidden', hidden: true }, 'Press ⌘\\ to show the Figmig UI again', 3000],
]) test(`native status spelling and timeout preserved for ${command.kind}:${command.mode || command.hidden}`, async () => {
  const h = fixture();domFixture(h);assert.equal(await h.facade.playerActions().run(command, h.version()), true);assert.equal(h.store.getState().playerUi.feedback.text, expected);assert.equal(h.clock.delays.at(-1), delay);h.clock.flush();assert.equal(h.store.getState().playerUi.feedback.kind, null);
});

test('reentrant native cancellation releases once and cannot recursively keep an opening alive', () => {
  const h = fixture();h.player.hooks.cancel = () => h.facade.cancel('player');const receipt = h.store.getState().begin(restart, h.version());assert.ok(receipt);h.facade.cancel('player');assert.equal(h.player.calls.cancel, 1);assert.equal(h.player.calls.release.length, 1);assert.equal(h.store.getState().fence(), null);
});

test('outgoing pointer blur/focus after async Flow acceptance cannot steal unrelated physical focus', async () => {
  const h = fixture(), d = domFixture(h), gate = deferred();h.facade.playerActions().changeUi({ kind: 'flow-sidebar', open: true }, h.version());d.flowA.focus();
  h.player.hooks.execute = ({ token, accept }) => gate.promise.then(() => accept(token));
  const running = h.facade.playerActions().run({ kind: 'start-flow', entryKey: 'entry-b', nodeId: 'beta', catalogKey: 'catalog-1' }, h.version());d.close.focus();gate.resolve();assert.equal(await running, true);h.clock.flush();assert.equal(d.doc.activeElement.id, d.close.id);assert.equal(d.flowB.focuses, 0);
});


test('native cancel-only during held async completion rejects a no-successor result without a new publication', async () => {
  const h = fixture(), gate = deferred();h.player.hooks.execute = () => gate.promise;const result = h.store.getState().run(restart, h.version());h.player.cancelOnly();gate.resolve({ status: 'accepted', effect: 'completed', successor: null });assert.equal(await result, false);
});

/** Actual foundation adapter + actual feature. Explicit fixture canonical refs,
 * monotonically versioned context and private invocation registry prove this
 * protocol seam only; this is not native main effect or history installation. */
function adapterFixture({ navigation = false } = {}) {
  const h = fixture(), state = { context: { scopeKey: 'document:actor', available: true, frameEpoch: 1, accessEpoch: 1, openingEpoch: 1 }, record: { id: 'alpha', complete: { keep: true } }, version: 1, snapshot: playerSnapshot(), registry: new WeakMap(), staged: null, run: null, runs: 0,
    filesOwner: { href: '/files/', route: { policy: 'local', retained: true } }, filesVersion: 1, descriptionOwner: { key: 'desc-link', href: 'https://example.test/help', private: { retained: true } }, descriptionVersion: 1, navigationHook: null, navigationCalls: 0, reads: 0, captures: 0 };
  state.snapshot.flows.description = [{ key: 'desc-link', kind: 'a', href: 'https://example.test/help', children: [{ key: 'desc-text', kind: 'text', text: 'Help' }] }];
  const source = () => ({ context: copy(state.context), record: state.record, version: state.version, fingerprint: JSON.stringify(state.record), filesOwner: state.filesOwner, filesVersion: state.filesVersion, filesFingerprint: JSON.stringify(state.filesOwner), descriptionOwner: state.descriptionOwner, descriptionVersion: state.descriptionVersion, descriptionFingerprint: JSON.stringify(state.descriptionOwner) });
  const current = value => !!value && JSON.stringify(value.context) === JSON.stringify(state.context) && value.record === state.record && value.version === state.version && value.fingerprint === JSON.stringify(state.record)
    && value.filesOwner === state.filesOwner && value.filesVersion === state.filesVersion && value.filesFingerprint === JSON.stringify(state.filesOwner) && value.descriptionOwner === state.descriptionOwner && value.descriptionVersion === state.descriptionVersion && value.descriptionFingerprint === JSON.stringify(state.descriptionOwner);
  const ports = { getContext: () => copy(state.context), readSource: () => { state.reads++;return source(); }, sourceCurrent: current, project: () => state.snapshot,
    captureSource: observed => { state.captures++;return current(observed) ? source() : null; }, captureCurrent: (before, addressed) => current(before) && current(addressed) && before.record === addressed.record,
    run(observed, command, operation) { state.runs++;if (state.run) return state.run(observed, command, operation);const receipt = Object.freeze({});state.registry.set(receipt, { observed, command, invocation: operation.invocationId, after: source() });return receipt; },
    acknowledge(observed, command, receipt, invocation) { const proof = state.registry.get(receipt);return proof && proof.observed === observed && proof.command === command && proof.invocation === invocation && current(proof.after) ? { effect: 'dispatched', successor: current(observed) ? undefined : proof.after } : null; },
    successorCurrent(before, after, command, receipt) { const proof = state.registry.get(receipt);return proof?.observed === before && proof.after === after && proof.command === command && current(after); },
    successorContextCurrent(before, after, command, receipt) { const proof = state.registry.get(receipt);return proof?.command === command && JSON.stringify(proof.after.context) === JSON.stringify(after) && Object.keys(before).every(key => key === 'frameEpoch' || Object.is(before[key], after[key])); },
    writingCurrent(before, command, invocation) { return state.staged?.observed === before && state.staged.command === command && state.staged.invocation === invocation && current(state.staged.after); },
    writingContextCurrent(before, after, command, invocation) { return state.staged?.command === command && state.staged.invocation === invocation && Object.keys(before).every(key => key === 'frameEpoch' || Object.is(before[key], after[key])); },
  };
  if (navigation) ports.navigationCurrent = (observed, intent, capturedContext, currentContext) => {
    state.navigationCalls++;const reply = state.navigationHook?.({ observed, intent, capturedContext, currentContext });if (reply !== undefined) return reply;
    if (capturedContext.available !== true || currentContext.available !== true || !['scopeKey', 'accessEpoch', 'openingEpoch'].every(key => Object.is(capturedContext[key], currentContext[key]))) return false;
    return intent.kind === 'files' ? observed.filesOwner === state.filesOwner && observed.filesVersion === state.filesVersion && observed.filesFingerprint === JSON.stringify(state.filesOwner) && state.filesOwner.href === intent.href
      : observed.descriptionOwner === state.descriptionOwner && observed.descriptionVersion === state.descriptionVersion && observed.descriptionFingerprint === JSON.stringify(state.descriptionOwner) && state.descriptionOwner.key === intent.entryKey && state.descriptionOwner.href === intent.href;
  };
  const adapter = createPrototypePlayerNativeAdapter(ports);h.facade.install(adapter);return { h, state, source, current, adapter };
}

test('actual foundation registered own writer publication reaches feature accepted successor exactly once', async () => {
  const { h, state, source } = adapterFixture();const oldVersion = h.version();
  state.run = (observed, command, operation) => {
    state.context.frameEpoch++;state.snapshot.navigation.frameId = 'beta';state.snapshot.navigation.frameKey = 'frame-generation-2';const receipt = Object.freeze({});const proof = { observed, command, invocation: operation.invocationId, after: source() };state.registry.set(receipt, proof);state.staged = proof;
    h.facade.publish();assert.equal(h.store.getState().playerSnapshot.navigation.frameId, 'alpha');assert.equal(operation.isCurrent(), true);return receipt;
  };
  assert.equal(await h.store.getState().run({ kind: 'adjacent', offset: 1 }, oldVersion), true);assert.equal(h.store.getState().playerSnapshot.navigation.frameId, 'beta');assert.equal(state.runs, 1);
});

test('actual foundation denies unregistered/bare results and canonical-record ABA while feature stays fail-closed', async () => {
  const { h, state } = adapterFixture();state.run = () => ({});assert.equal(await h.store.getState().run(restart, h.version()), false);
  state.run = () => true;assert.equal(await h.store.getState().run(restart, h.version()), false);
  const version = h.version(), receipt = h.store.getState().begin(restart, version);state.record = copy(state.record);state.version++;assert.equal(await h.store.getState().run(restart, version, receipt), false);assert.equal(state.runs, 2);
});

test('actual foundation cancellation during async provider invalidates feature completion without reading a fresh scope', async () => {
  const { h, state, adapter } = adapterFixture(), gate = deferred();state.run = () => gate.promise;const result = h.store.getState().run(restart, h.version());adapter.cancel();gate.resolve({});assert.equal(await result, false);assert.equal(h.store.getState().playerPending, false);
});


test('actual captured pointer menu click preserves trigger focus while detail-zero keyboard click roves', () => {
  const h = fixture(), d = domFixture(h), click = new Event('click');Object.defineProperties(click, { target: { value: d.options }, composedPath: { value: () => [d.options, d.doc] }, detail: { value: 1 } });d.options.focus();d.doc.dispatchEvent(click);
  h.facade.playerActions().changeUi({ kind: 'menu', menu: 'options' }, h.version());h.clock.flush();assert.equal(d.doc.activeElement.id, d.options.id);assert.equal(d.first.focuses, 0);
  h.facade.playerActions().changeUi({ kind: 'menu', menu: null }, h.version());h.clock.flush();
  const keyboard = new Event('click');Object.defineProperties(keyboard, { target: { value: d.options }, composedPath: { value: () => [d.options, d.doc] }, detail: { value: 0 } });d.doc.dispatchEvent(keyboard);h.facade.playerActions().changeUi({ kind: 'menu', menu: 'options' }, h.version());h.clock.flush();assert.equal(d.doc.activeElement.id, d.first.id);
});

test('Inline scoped blur cancels an active drag and retirement clears pending schedules without a native write', () => {
  const h = fixture(), d = domFixture(h);h.facade.beginGeometry(pointer(d.toolbar));h.facade.moveGeometry(pointer(d.toolbar, { clientX: 180 }));d.doc.defaultView.dispatchEvent(new Event('blur'));assert.equal(h.store.getState().inlineUi.dragging, false);assert.equal(h.store.getState().inlineUi.left, null);assert.equal(h.inline.calls.execute.length, 0);assert.equal(h.clock.tasks.size, 0);
});


test('geometry/placement accept only locally issued exact-slot read-only fences, never affirmative-shaped callbacks', () => {
  const h = fixture(), before = copy(h.store.getState().inlineUi);assert.equal(h.store.getState().inlineGeometry({ left: 999 }, { isCurrent: () => true }), false);assert.equal(h.store.getState().inlineGeometry({ left: 999 }, h.store.getState().fence('player')), false);assert.deepEqual(h.store.getState().inlineUi, before);assert.equal(h.store.getState().placement({ titleMenuLeft: 999 }, h.store.getState().fence('inline')), false);assert.equal(h.store.getState().playerUi.titleMenuLeft, null);
});


test('exact host unmount retires prepared opening and delayed focus while unrelated retained host stays current', async () => {
  const h = fixture(), d = domFixture(h), cleanup = h.facade.render('player', d.p), version = h.version(), receipt = h.store.getState().begin(restart, version);cleanup();assert.equal(await h.store.getState().run(restart, version, receipt), false);assert.equal(h.player.calls.release.length, 1);assert.ok(h.store.getState().fence('inline'));h.clock.flush();assert.equal(d.first.focuses, 0);
});

// Continuity authority is the exact frozen c14f6371 native main named in
// planning-2/atomic-native-continuity-audit-1.md. These execute the real feature
// and retained native focus helper; injected private engine/DOM fixtures still
// do not prove mounted browser focus or native main effects.
function observedClick(d, target, detail = 1, pointerType = '') {
  const event = new Event('click', { cancelable: true });
  Object.defineProperties(event, { target: { value: target }, composedPath: { value: () => [target, d.doc] }, detail: { value: detail }, pointerType: { value: pointerType } });
  d.doc.dispatchEvent(event);return event;
}
const drainFeature = async () => { for (let turn = 0;turn < 8;turn++) await Promise.resolve(); };
function previewNavigation(d) {
  const previous = d.add(d.toolbar, 'prototype-inline-preview-previous', { tag: 'button', 'aria-disabled': 'true' });
  const next = d.add(d.toolbar, 'prototype-inline-preview-next', { tag: 'button', 'aria-disabled': 'true' });
  const restartButton = d.add(d.toolbar, 'prototype-inline-preview-restart', { tag: 'button' });
  const present = d.add(d.toolbar, 'prototype-inline-preview-present', { tag: 'button' });
  d.toolbar.children = [previous, next, restartButton, present, d.close];return { previous, next, restartButton, present };
}
function acceptedPreviewClose(h) {
  h.inline.hooks.execute = ({ token, command, accept }) => command.kind === 'close' ? accept(token, value => { value.open = false;value.load = { phase: 'idle', message: '' };for (const name of Object.keys(value.controls)) value.controls[name] = false; }) : { status: 'rejected', reason: 'unexpected' };
}
function openingReturnFocus(h, d) {
  const target = d.add(d.doc.body, 'preview-opening-control', { tag: 'button' });target.focus();h.facade.commit('inline');h.clock.flush();assert.equal(d.doc.activeElement, d.frame);return target;
}

// The retired native renderer no longer owns focus RAFs. These are its actual
// current/retired/reentrant focus domains transferred to the real TS controller;
// native iframe Document binding retains separate actual-main protocol coverage.
test('transferred Inline opening focus targets the current iframe once without a second child-body focus owner', () => {
  const h = fixture(), d = domFixture(h), child = d.add(d.doc.body, 'child-body');d.frame.contentDocument = { body: child };
  h.facade.commit('inline');const callback = [...h.clock.tasks.values()].at(-1);assert.ok(callback);callback();callback();
  assert.equal(d.frame.focuses, 1);assert.equal(child.focuses, 0);assert.equal(d.doc.activeElement, d.frame);
});
for (const transition of ['retry', 'reopen', 'physical-focus', 'frame-replacement', 'frame-detach']) test(`transferred Inline opening RAF cannot bind or steal focus after ${transition}`, () => {
  const h = fixture(), d = domFixture(h), child = d.add(d.doc.body, 'child-body');d.frame.contentDocument = { body: child };
  let commits = 0;h.facade.configure({ committed: () => { commits++; } });h.facade.commit('inline');const callback = [...h.clock.tasks.values()].at(-1);assert.ok(callback);
  if (transition === 'retry' || transition === 'reopen') { const next = inlineSnapshot();next.openingKey = 'foreign-opening';h.inline.replace(next);h.facade.publish(undefined, 'inline'); }
  if (transition === 'physical-focus') d.options.focus();
  if (transition === 'frame-replacement') { d.dialog.children = d.dialog.children.filter(item => item !== d.frame);d.add(d.dialog, 'prototype-inline-preview-frame', { tag: 'iframe' });h.inline.touch(); }
  if (transition === 'frame-detach') d.frame.isConnected = false;
  const focus = d.doc.activeElement, before = commits;callback();assert.equal(commits, before);assert.equal(d.frame.focuses, 0);assert.equal(child.focuses, 0);assert.equal(d.doc.activeElement, focus);
});
for (const reentry of ['reopen', 'physical-focus']) test(`transferred Inline focus ${reentry} reentry cannot invoke a second child body owner`, () => {
  const h = fixture(), d = domFixture(h), child = d.add(d.doc.body, 'child-body'), other = d.add(d.doc.body, 'physical-target', { tag: 'button' });d.frame.contentDocument = { body: child };
  d.frame.focus = () => { d.frame.focuses++;d.doc.activeElement = d.frame;if (reentry === 'reopen') { const next = inlineSnapshot();next.openingKey = 'reentrant-opening';h.inline.replace(next);h.facade.publish(undefined, 'inline'); }else other.focus(); };
  h.facade.commit('inline');const callback = [...h.clock.tasks.values()].at(-1);assert.ok(callback);callback();
  assert.equal(d.frame.focuses, 1);assert.equal(child.focuses, 0);if (reentry === 'physical-focus') assert.equal(d.doc.activeElement, other);
});
test('transferred accepted Inline Close restores the exact native opener once', async () => {
  const h = fixture(), d = domFixture(h), target = d.add(d.doc.body, 'native-opener', { tag: 'button' });
  h.facade.configure({ inlineReturnFocusTarget: () => target });h.facade.commit('inline');h.clock.flush();acceptedPreviewClose(h);
  assert.equal(await h.facade.inlineActions().run({ kind: 'close' }, h.version('inline')), true);
  const callback = [...h.clock.tasks.values()].at(-1);assert.ok(callback);callback();callback();
  assert.equal(target.focuses, 1);assert.equal(d.doc.activeElement, target);assert.equal(await h.facade.inlineActions().run({ kind: 'close' }, h.version('inline')), false);
});
for (const transition of ['reopen', 'reopen-close', 'physical-focus', 'target-detach']) test(`transferred Inline Close RAF cannot restore old opener after ${transition}`, async () => {
  const h = fixture(), d = domFixture(h), target = openingReturnFocus(h, d);acceptedPreviewClose(h);
  assert.equal(await h.facade.inlineActions().run({ kind: 'close' }, h.version('inline')), true);const callback = [...h.clock.tasks.values()].at(-1);assert.ok(callback);const count = target.focuses;
  if (transition === 'reopen' || transition === 'reopen-close') { h.inline.replace(inlineSnapshot());h.facade.publish(undefined, 'inline');h.facade.commit('inline');if (transition === 'reopen-close') await h.facade.inlineActions().run({ kind: 'close' }, h.version('inline')); }
  if (transition === 'physical-focus') d.options.focus();if (transition === 'target-detach') target.isConnected = false;
  const focus = d.doc.activeElement;callback();assert.equal(target.focuses, count);assert.equal(d.doc.activeElement, focus);
});
test('transferred Inline Escape closes once and focuses only the native canvas after accepted completion', async () => {
  const h = fixture(), d = domFixture(h), target = openingReturnFocus(h, d), canvas = d.add(d.doc.body, 'native-canvas');canvas.tabIndex = 0;
  h.facade.configure({ canvasFocusTarget: () => canvas });acceptedPreviewClose(h);const event = key(d.frame, 'Escape');
  assert.equal(h.facade.handleKeyboard(event, 'inline'), true);assert.equal(event.defaultPrevented, true);await drainFeature();
  assert.equal(h.inline.calls.execute.length, 1);assert.equal(canvas.focuses, 0);const callback = [...h.clock.tasks.values()].at(-1);assert.ok(callback);callback();callback();
  assert.equal(canvas.focuses, 1);assert.equal(target.focuses, 1);assert.equal(h.facade.handleKeyboard(key(d.frame, 'Escape'), 'inline'), false);
});
for (const transition of ['reopen', 'reopen-close', 'physical-focus']) test(`transferred Inline Escape canvas RAF cannot steal focus after ${transition}`, async () => {
  const h = fixture(), d = domFixture(h), target = openingReturnFocus(h, d), canvas = d.add(d.doc.body, 'native-canvas');canvas.tabIndex = 0;
  h.facade.configure({ canvasFocusTarget: () => canvas });acceptedPreviewClose(h);h.facade.handleKeyboard(key(d.frame, 'Escape'), 'inline');await drainFeature();
  const callback = [...h.clock.tasks.values()].at(-1);assert.ok(callback);
  if (transition === 'reopen' || transition === 'reopen-close') { h.inline.replace(inlineSnapshot());h.facade.publish(undefined, 'inline');h.facade.commit('inline');if (transition === 'reopen-close') await h.facade.inlineActions().run({ kind: 'close' }, h.version('inline')); }
  if (transition === 'physical-focus') d.options.focus();const focus = d.doc.activeElement;callback();
  assert.equal(canvas.focuses, 0);assert.equal(target.focuses, 1);assert.equal(d.doc.activeElement, focus);
});

for (const phase of ['loading', 'ready']) test(`Inline ${phase} aria-disabled navigation retains the actual native button/iframe Tab loop and denies effects`, async () => {
  const h = fixture(), d = domFixture(h), buttons = previewNavigation(d), before = h.records();
  const next = copy(h.inline.state.snapshot);next.load.phase = phase;next.navigation.previousEnabled = false;next.navigation.nextEnabled = false;next.controls.previous = false;next.controls.next = false;h.inline.replace(next);h.facade.publish(undefined, 'inline');
  d.frame.focus();const nativeFirst = trapPrototypeInlinePreviewTab(d.dialog, d.frame);assert.equal(nativeFirst, buttons.previous);
  d.frame.focus();assert.equal(h.facade.handleKeyboard(key(d.frame, 'Tab'), 'inline'), true);assert.equal(d.doc.activeElement, nativeFirst);
  assert.equal(h.facade.handleKeyboard(key(buttons.previous, 'Tab'), 'inline'), true);assert.equal(d.doc.activeElement, buttons.next);
  assert.equal(h.facade.handleKeyboard(key(buttons.next, 'Tab', { shiftKey: true }), 'inline'), true);assert.equal(d.doc.activeElement, buttons.previous);
  assert.equal(h.facade.handleKeyboard(key(buttons.previous, 'Tab', { shiftKey: true }), 'inline'), true);assert.equal(d.doc.activeElement, d.frame);
  assert.equal(h.facade.inlineActions().begin({ kind: 'previous' }, h.version('inline')), null);assert.equal(await h.facade.inlineActions().run({ kind: 'next' }, h.version('inline')), false);
  buttons.previous.disabled = true;d.frame.focus();h.facade.handleKeyboard(key(d.frame, 'Tab'), 'inline');assert.equal(d.doc.activeElement, buttons.next);
  assert.equal(h.inline.calls.capture.length, 0);assert.equal(h.inline.calls.execute.length, 0);assert.deepEqual(h.records(), before);
});

test('Inline pending command keeps aria-disabled Tab targets while rejecting a second native command', async () => {
  const h = fixture(), d = domFixture(h), buttons = previewNavigation(d), gate = deferred();
  h.inline.hooks.execute = () => gate.promise;const result = h.facade.inlineActions().run(restart, h.version('inline'));assert.equal(h.store.getState().inlinePending, true);
  d.frame.focus();h.facade.handleKeyboard(key(d.frame, 'Tab'), 'inline');assert.equal(d.doc.activeElement, buttons.previous);
  assert.equal(h.facade.inlineActions().begin({ kind: 'previous' }, h.version('inline')), null);assert.equal(await h.facade.inlineActions().run({ kind: 'next' }, h.version('inline')), false);assert.equal(h.inline.calls.execute.length, 1);
  gate.resolve({ status: 'rejected', reason: 'cancelled' });assert.equal(await result, false);
});

test('menu aria-disabled targets remain excluded and Tab yields without closing native menu state', () => {
  const h = fixture(), d = domFixture(h);let nativeCalls = 0;h.facade.configure({ nativeKeyboard: () => { nativeCalls++;return false; } });
  d.first.attributes['aria-disabled'] = 'true';h.facade.playerActions().changeUi({ kind: 'menu', menu: 'options' }, h.version());h.clock.flush();assert.equal(d.doc.activeElement, d.advanced);
  const event = key(d.advanced, 'Tab');assert.equal(h.facade.handleKeyboard(event), false);assert.equal(event.defaultPrevented, false);assert.equal(nativeCalls, 1);assert.equal(h.store.getState().playerUi.menu, 'options');
  h.facade.playerActions().changeUi({ kind: 'advanced', menu: 'options' }, h.version());h.clock.flush();const backward = key(d.nestedFirst, 'Tab', { shiftKey: true });assert.equal(h.facade.handleKeyboard(backward), false);assert.equal(backward.defaultPrevented, false);assert.equal(h.store.getState().playerUi.advanced, 'options');
});

for (const command of [{ kind: 'set-policy', option: 'shortcuts', enabled: false }, { kind: 'set-policy', option: 'hints', enabled: false }, { kind: 'set-device-frame', shown: false }]) test(`accepted ${command.kind}:${command.option || 'frame'} closes only its exact native family and denied completion keeps it`, async () => {
  const h = fixture(), family = command.kind === 'set-policy' ? 'options' : 'device', other = family === 'options' ? 'device' : 'options', before = h.records();
  h.store.getState().changeUi({ kind: 'menu', menu: family }, h.version());h.store.getState().changeUi({ kind: 'advanced', menu: family }, h.version());
  h.player.hooks.execute = () => ({ status: 'rejected', reason: 'native' });assert.equal(await h.facade.playerActions().run(command, h.version()), false);assert.equal(h.store.getState().playerUi.menu, family);assert.equal(h.store.getState().playerUi.advanced, family);
  h.player.hooks.execute = () => ({ status: 'accepted', effect: 'noop', successor: null });assert.equal(await h.facade.playerActions().run(command, h.version()), true);assert.equal(h.store.getState().playerUi.menu, null);assert.equal(h.store.getState().playerUi.advanced, null);
  h.store.getState().changeUi({ kind: 'menu', menu: other }, h.version());h.store.getState().changeUi({ kind: 'advanced', menu: other }, h.version());assert.equal(await h.facade.playerActions().run(command, h.version()), true);assert.equal(h.store.getState().playerUi.menu, other);assert.equal(h.store.getState().playerUi.advanced, other);
  h.store.getState().changeUi({ kind: 'accessibility-dialog', open: true }, h.version());assert.equal(await h.facade.playerActions().run({ kind: 'set-accessibility', option: 'underlineLinks', enabled: true }, h.version()), true);assert.equal(h.store.getState().playerUi.accessibilityOpen, true);assert.deepEqual(h.records(), before);
});

for (const phase of ['preparing', 'error']) test(`Offline ${phase} leaves native shortcut grammar active; Accessibility modal alone suppresses it`, () => {
  const h = fixture(), d = domFixture(h), next = copy(h.player.state.snapshot), observed = [];next.offline.phase = phase;next.offline.error = phase === 'error' ? 'service failure' : '';h.player.replace(next);h.facade.publish();h.facade.configure({ nativeKeyboard: event => { observed.push(event.key);return false; } });
  assert.equal(h.store.getState().playerUi.offlineStatusOpen, true);const event = key(d.options, 'r');assert.equal(h.facade.handleKeyboard(event), false);assert.equal(event.defaultPrevented, false);assert.deepEqual(observed, ['r']);
  h.facade.playerActions().changeUi({ kind: 'accessibility-dialog', open: true }, h.version());assert.equal(h.facade.handleKeyboard(key(d.modalFirst, 'r')), false);assert.deepEqual(observed, ['r']);
});

for (const mode of ['physical', 'pointer-type', 'keyboard', 'rejected', 'foreign-focus', 'disconnected', 'duplicate', 'foreign-reconnect', 'late-physical-focus']) test(`Restart ${mode} blurs only the accepted exact physically initiating element`, async () => {
  const h = fixture(), d = domFixture(h), button = d.add(d.chrome, 'prototype-playback-restart', { tag: 'button' }), gate = deferred();
  if (mode !== 'late-physical-focus') button.focus();
  if (mode !== 'keyboard') observedClick(d, button, mode === 'pointer-type' ? 0 : 1, mode === 'pointer-type' ? 'touch' : '');
  h.player.hooks.execute = () => gate.promise;const result = h.facade.playerActions().run(restart, h.version());
  if (mode === 'foreign-focus') d.close.focus();
  if (mode === 'disconnected') button.isConnected = false;
  if (mode === 'duplicate') d.add(d.chrome, 'prototype-playback-restart', { tag: 'button' });
  if (mode === 'foreign-reconnect') h.facade.install(nativeFixture(playerSnapshot()).engine);
  if (mode === 'late-physical-focus') button.focus();
  gate.resolve(mode === 'rejected' ? { status: 'rejected', reason: 'native' } : { status: 'accepted', effect: 'noop', successor: null });
  assert.equal(await result, !['rejected', 'foreign-reconnect'].includes(mode));assert.equal(button.blurs || 0, ['physical', 'pointer-type'].includes(mode) ? 1 : 0);
  if (mode === 'keyboard') assert.equal(d.doc.activeElement, button);if (mode === 'foreign-focus') assert.equal(d.doc.activeElement, d.close);
});

test('Restart accepted writer-release reconnect cannot blur a same-named foreign button', async () => {
  const h = fixture(), d = domFixture(h), button = d.add(d.chrome, 'prototype-playback-restart', { tag: 'button' });button.focus();observedClick(d, button);
  let once = true;h.player.hooks.release = () => { if (!once) return;once = false;h.facade.install(nativeFixture(playerSnapshot()).engine); };
  assert.equal(await h.facade.playerActions().run(restart, h.version()), true);assert.equal(button.blurs || 0, 0);
});

for (const reason of ['close', 'escape']) test(`Inline ${reason} restores its native distinct focus target only after the accepted closed successor`, async () => {
  const h = fixture(), d = domFixture(h), target = openingReturnFocus(h, d), canvas = d.add(d.doc.body, 'canvas', { tag: 'div' });canvas.tabIndex = 0;h.facade.configure({ canvasFocusTarget: () => canvas });acceptedPreviewClose(h);
  if (reason === 'escape') { h.facade.beginGeometry(pointer(d.toolbar));h.facade.moveGeometry(pointer(d.toolbar, { clientX: 180 }));assert.equal(h.store.getState().inlineUi.dragging, true);assert.equal(h.facade.handleKeyboard(key(d.frame, 'Escape'), 'inline'), true);await drainFeature(); }
  else assert.equal(await h.facade.inlineActions().run({ kind: 'close' }, h.version('inline')), true);
  assert.equal(h.inline.calls.execute.length, 1);assert.deepEqual(h.inline.calls.execute[0].command, { kind: 'close' });assert.equal(h.store.getState().inlineUi.dragging, false);h.facade.commit('inline');h.clock.flush();assert.equal(d.doc.activeElement, reason === 'escape' ? canvas : target);
});

for (const retirement of ['reopen', 'reconnect', 'unrelated-focus', 'cancel-only']) test(`Inline accepted Escape close focus rejects ${retirement}`, async () => {
  const h = fixture(), d = domFixture(h), target = openingReturnFocus(h, d), canvas = d.add(d.doc.body, 'canvas', { tag: 'div' });canvas.tabIndex = 0;h.facade.configure({ canvasFocusTarget: () => canvas });acceptedPreviewClose(h);
  h.facade.handleKeyboard(key(d.frame, 'Escape'), 'inline');await drainFeature();h.facade.commit('inline');
  if (retirement === 'reopen') { const next = inlineSnapshot();next.openingKey = 'preview-2';h.inline.replace(next);h.facade.publish(undefined, 'inline');h.facade.commit('inline'); }
  if (retirement === 'reconnect') h.facade.install(nativeFixture(inlineSnapshot()).engine, 'inline');
  if (retirement === 'unrelated-focus') d.options.focus();
  if (retirement === 'cancel-only') h.inline.cancelOnly();
  h.clock.flush();assert.equal(canvas.focuses, 0);assert.equal(target.focuses, 1);if (retirement === 'unrelated-focus') assert.equal(d.doc.activeElement, d.options);
});

test('Inline rejected close keeps the opening return target; duplicate late close cannot retire accepted focus', async () => {
  const h = fixture(), d = domFixture(h), target = openingReturnFocus(h, d);
  h.inline.hooks.execute = () => ({ status: 'rejected', reason: 'native' });assert.equal(await h.facade.inlineActions().run({ kind: 'close' }, h.version('inline')), false);h.clock.flush();assert.equal(target.focuses, 1);
  acceptedPreviewClose(h);assert.equal(await h.facade.inlineActions().run({ kind: 'close' }, h.version('inline')), true);assert.equal(await h.facade.inlineActions().run({ kind: 'close' }, h.version('inline')), false);h.clock.flush();assert.equal(d.doc.activeElement, target);assert.equal(target.focuses, 2);
});

test('Inline toolbar control drag preserves native exclusion, threshold and one-shot click suppression', () => {
  const h = fixture(), d = domFixture(h), button = d.add(d.toolbar, 'prototype-inline-preview-restart', { tag: 'button' }), before = h.records();
  assert.equal(h.facade.beginGeometry(pointer(d.close)), false);assert.equal(h.facade.beginGeometry(pointer(button)), true);h.facade.moveGeometry(pointer(button, { clientX: 101 }));h.facade.finishGeometry(pointer(button));assert.equal(observedClick(d, button).defaultPrevented, false);
  assert.equal(h.facade.beginGeometry(pointer(button)), true);h.facade.moveGeometry(pointer(button, { clientX: 180 }));h.facade.finishGeometry(pointer(button));assert.equal(observedClick(d, button).defaultPrevented, true);assert.equal(observedClick(d, button).defaultPrevented, false);
  assert.equal(h.inline.calls.execute.length, 0);assert.deepEqual(h.records(), before);
});

test('threshold-crossed Inline control drag releases its unconsumed command without retiring view; old Atomic-held receipt cannot run', async () => {
  const h = fixture(), d = domFixture(h), button = d.add(d.toolbar, 'prototype-inline-preview-restart', { tag: 'button' }), version = h.version('inline'), before = h.records(), fence = h.store.getState().fence('inline');
  h.facade.beginGeometry(pointer(button));const receipt = h.facade.inlineActions().begin(restart, version);assert.ok(receipt);
  h.facade.moveGeometry(pointer(button, { clientX: 101 }));assert.equal(h.inline.calls.release.length, 0);
  h.facade.moveGeometry(pointer(button, { clientX: 180 }));assert.equal(h.inline.calls.release.length, 1);assert.equal(fence.isCurrent(), true);assert.equal(h.version('inline'), version);assert.equal(h.inline.calls.cancel, 0);
  h.facade.moveGeometry(pointer(button, { clientX: 190 }));h.facade.finishGeometry(pointer(button));assert.equal(observedClick(d, button).defaultPrevented, true);assert.equal(h.inline.calls.release.length, 1);
  // Atomic's local cell may still contain receipt because the click was stopped
  // before React. It must fail closed rather than recapture on first keyboard
  // use; mounted first/next key behavior remains a separate acceptance check.
  assert.equal(await h.facade.inlineActions().run(restart, version, receipt), false);assert.equal(h.inline.calls.execute.length, 0);assert.equal(h.inline.calls.capture.length, 1);
  const fresh = h.facade.inlineActions().begin(restart, version);assert.ok(fresh);assert.notEqual(fresh, receipt);assert.equal(await h.facade.inlineActions().run(restart, version, fresh), true);assert.equal(h.inline.calls.execute.length, 1);assert.deepEqual(h.records(), before);
});

test('scoped prepared drag cleanup leaves another slot and an executing Inline command current', async () => {
  const h = fixture(), d = domFixture(h), playerReceipt = h.facade.playerActions().begin(restart, h.version()), inlineGate = deferred(), inlineVersion = h.version('inline');
  let operation;h.inline.hooks.execute = value => { operation = value.operation;return inlineGate.promise; };
  const running = h.facade.inlineActions().run(restart, inlineVersion);h.facade.beginGeometry(pointer(d.toolbar));h.facade.moveGeometry(pointer(d.toolbar, { clientX: 180 }));assert.equal(operation.isCurrent(), true);assert.equal(h.inline.calls.release.length, 0);assert.equal(h.player.calls.release.length, 0);
  assert.equal(await h.facade.playerActions().run(restart, h.version(), playerReceipt), true);inlineGate.resolve({ status: 'rejected', reason: 'native' });assert.equal(await running, false);assert.equal(h.inline.calls.execute.length, 1);
});

test('prepared-token release reentry during drag cannot install geometry into a foreign Inline view', () => {
  const h = fixture(), d = domFixture(h), version = h.version('inline');h.facade.beginGeometry(pointer(d.toolbar));assert.ok(h.facade.inlineActions().begin(restart, version));
  h.inline.hooks.release = () => { const next = inlineSnapshot();next.openingKey = 'foreign-preview';h.inline.replace(next);h.facade.publish(undefined, 'inline'); };
  assert.equal(h.facade.moveGeometry(pointer(d.toolbar, { clientX: 180 })), false);assert.equal(h.store.getState().inlineUi.left, null);assert.equal(h.store.getState().inlineUi.dragging, false);assert.equal(h.inline.calls.execute.length, 0);assert.equal(h.inline.calls.release.length, 1);
});

function phasePointer(target) {
  const event = new Event('pointerdown', { bubbles: true, cancelable: true });
  for (const [field, value] of Object.entries({ target, button: 0, pointerId: 1, isPrimary: true, clientX: 100, clientY: 20, composedPath: () => [target] })) Object.defineProperty(event, field, { value });
  return event;
}
for (const kind of ['next', 'restart']) test(`ordinary Inline ${kind} pointer leaves document-capture preparation reachable and stops only at the owned root boundary`, async () => {
  const h = fixture(), d = domFixture(h), button = d.add(d.toolbar, `prototype-inline-preview-${kind}`, { tag: 'button' }), command = { kind }, version = h.version('inline'), event = phasePointer(button), phases = [];
  // EventTarget has no browser propagation tree. These explicit ingress steps
  // prove the actual callbacks' boundary decisions, not mounted React phases.
  // Root must still prove ordinary Next/Restart and toolbar drag in the browser.
  d.doc.dispatchEvent(event);phases.push('document-capture');assert.equal(event.cancelBubble, false);assert.equal(event.defaultPrevented, false);assert.equal(d.toolbar.capture, undefined);
  const receipt = h.facade.inlineActions().begin(command, version);phases.push('target-preparation');assert.ok(receipt);
  d.i.addEventListener('pointerdown', () => phases.push('same-root-delegation'));
  d.i.dispatchEvent(event);assert.equal(event.cancelBubble, true);assert.deepEqual(phases, ['document-capture', 'target-preparation', 'same-root-delegation']);
  h.facade.finishGeometry(pointer(button));assert.equal(observedClick(d, button).defaultPrevented, false);
  assert.equal(await h.facade.inlineActions().run(command, version, receipt), true);assert.equal(h.inline.calls.capture.length, 1);assert.equal(h.inline.calls.execute.length, 1);assert.deepEqual(h.inline.calls.execute[0].command, command);
});

test('retained native toolbar start also leaves child click targeting uncaptured; replaced/cleaned feature roots release only their own bubble boundary', () => {
  const doc = new FakeDocument(), dialog = new FakeElement(doc, 'prototype-inline-preview'), handle = new FakeElement(doc, 'prototype-inline-preview-toolbar'), button = new FakeElement(doc, 'prototype-inline-preview-next', { tag: 'button' });
  dialog.append(handle);handle.append(button);dialog.classList = { remove() {} };
  const native = createPrototypeInlinePreviewDragController({ dialog, handle, windowRef: doc.defaultView, documentRef: doc }), event = phasePointer(button);
  try { handle.dispatchEvent(event);assert.equal(event.cancelBubble, false);assert.equal(event.defaultPrevented, false);assert.equal(handle.capture, undefined); } finally { native.destroy(); }
  const h = fixture(), d = domFixture(h), replacement = new FakeElement(d.doc, 'replacement-inline-host');d.doc.body.append(replacement);
  const sameRootCleanup = h.facade.render('inline', replacement), newerCleanup = h.facade.render('inline', replacement);sameRootCleanup();
  const oldEvent = phasePointer(d.toolbar);d.i.dispatchEvent(oldEvent);assert.equal(oldEvent.cancelBubble, false);
  const currentEvent = phasePointer(replacement);replacement.dispatchEvent(currentEvent);assert.equal(currentEvent.cancelBubble, true);assert.ok(h.store.getState().fence('inline'));
  newerCleanup();const detachedEvent = phasePointer(replacement);replacement.dispatchEvent(detachedEvent);assert.equal(detachedEvent.cancelBubble, false);
});

test('startup projection is detached/frozen, missing raw intent is closed, and malformed supplied intent cannot become UI', () => {
  const legacy = actual.copyPlayerSnapshot(playerSnapshot());assert.deepEqual(legacy.startupUi, { flowSidebarOpen: false, chromeVisible: false });assert.ok(Object.isFrozen(legacy.startupUi));
  const raw = playerSnapshot();raw.startupUi = { flowSidebarOpen: true, chromeVisible: false };const projected = actual.copyPlayerSnapshot(raw);raw.startupUi.flowSidebarOpen = false;assert.equal(projected.startupUi.flowSidebarOpen, true);
  for (const invalid of [null, undefined, [], {}, { flowSidebarOpen: true }, { flowSidebarOpen: 1, chromeVisible: false }, { flowSidebarOpen: true, chromeVisible: false, record: {} }]) assert.throws(() => actual.copyPlayerSnapshot({ ...raw, startupUi: invalid }), /Invalid Player/);
});

for (const deferredBy of ['loading', 'error', 'invisible', 'unavailable']) test(`startup waits for an exact available visible idle opening after ${deferredBy}`, () => {
  const raw = playerSnapshot();raw.startupUi = { flowSidebarOpen: true, chromeVisible: false };raw.flows.anonymousDeepLink = true;
  if (deferredBy === 'loading' || deferredBy === 'error') raw.loading.phase = deferredBy;
  if (deferredBy === 'invisible') raw.visible = false;if (deferredBy === 'unavailable') raw.context.available = false;
  const h = fixture({ playerSnapshot: raw });assert.equal(h.store.getState().playerUi.flowSidebarOpen, false);assert.equal(h.store.getState().playerUi.chromeVisible, false);
  const ready = copy(raw);ready.loading.phase = 'idle';ready.visible = true;ready.context.available = true;h.player.replace(ready);h.facade.publish();assert.equal(h.store.getState().playerUi.flowSidebarOpen, true);assert.equal(h.store.getState().playerUi.chromeVisible, false);
  h.store.getState().changeUi({ kind: 'flow-sidebar', open: false }, h.version());h.player.touch();h.facade.publish();assert.equal(h.store.getState().playerUi.flowSidebarOpen, false);
});

test('anonymous deep-link startup seeds once; user preferences survive frame/RAF/catalog/availability/UI masks', () => {
  const raw = playerSnapshot();raw.startupUi = { flowSidebarOpen: true, chromeVisible: false };raw.flows.anonymousDeepLink = true;raw.flows.entries = [];
  const h = fixture({ playerSnapshot: raw }), before = h.records();assert.equal(h.store.getState().playerUi.flowSidebarOpen, true);assert.equal(h.store.getState().playerUi.chromeVisible, false);
  h.store.getState().changeUi({ kind: 'flow-sidebar', open: false }, h.version());
  for (const alter of [p => { p.navigation.frameKey = 'raf-frame'; }, p => { p.flows.catalogKey = 'catalog-next'; }, p => { p.startupUi.chromeVisible = true; }]) { const next = copy(h.player.state.snapshot);alter(next);h.player.replace(next);h.facade.publish();assert.equal(h.store.getState().playerUi.flowSidebarOpen, false);assert.equal(h.store.getState().playerUi.chromeVisible, true); }
  h.store.getState().changeUi({ kind: 'flow-sidebar', open: true }, h.version());const hidden = copy(h.player.state.snapshot);hidden.flows.available = false;hidden.options.uiHidden = true;h.player.replace(hidden);h.facade.publish();assert.equal(h.store.getState().playerUi.flowSidebarOpen, true);
  hidden.flows.available = true;hidden.options.uiHidden = false;h.player.touch();h.facade.publish();assert.equal(h.store.getState().playerUi.flowSidebarOpen, true);assert.deepEqual(h.records(), before);assert.equal(h.player.calls.execute.length, 0);
});

for (const replacement of ['opening', 'actor', 'engine']) test(`unowned ${replacement} replacement initializes a fresh opening once even with the same frame IDs`, () => {
  const raw = playerSnapshot();raw.startupUi = { flowSidebarOpen: true, chromeVisible: false };const h = fixture({ playerSnapshot: raw });h.store.getState().changeUi({ kind: 'flow-sidebar', open: false }, h.version());
  if (replacement === 'engine') h.facade.install({ ...h.player.engine });
  else { const next = copy(raw);if (replacement === 'opening') next.context.sessionKey = 'reload-generation-2';else next.context.scopeKey = 'document:foreign-actor';h.player.replace(next);h.facade.publish(); }
  assert.equal(h.store.getState().playerSnapshot.navigation.frameId, 'alpha');assert.equal(h.store.getState().playerUi.flowSidebarOpen, true);assert.equal(h.store.getState().playerUi.chromeVisible, false);
  h.store.getState().changeUi({ kind: 'flow-sidebar', open: false }, h.version());h.facade.publish();assert.equal(h.store.getState().playerUi.flowSidebarOpen, false);
});

test('exact accepted own Flow successor preserves the user sidebar choice rather than reapplying opening startup', async () => {
  const raw = playerSnapshot();raw.startupUi = { flowSidebarOpen: true, chromeVisible: false };const h = fixture({ playerSnapshot: raw });h.store.getState().changeUi({ kind: 'flow-sidebar', open: false }, h.version());
  h.player.hooks.execute = ({ token }) => h.player.accept(token, p => { p.context.sessionKey = 'owned-flow-successor';p.navigation.frameId = 'beta';p.startupUi = { flowSidebarOpen: true, chromeVisible: false }; });
  assert.equal(await h.store.getState().run({ kind: 'start-flow', entryKey: 'entry-b', nodeId: 'beta', catalogKey: 'catalog-1' }, h.version()), true);assert.equal(h.store.getState().playerUi.flowSidebarOpen, false);assert.equal(h.store.getState().playerUi.chromeVisible, true);h.facade.publish();assert.equal(h.store.getState().playerUi.flowSidebarOpen, false);
});

test('own command successor arriving before deferred startup preserves UI instead of acting as an unowned entry', async () => {
  const raw = playerSnapshot();raw.startupUi = { flowSidebarOpen: true, chromeVisible: false };raw.loading.phase = 'loading';const h = fixture({ playerSnapshot: raw });
  h.player.hooks.execute = ({ token }) => h.player.accept(token, p => { p.loading.phase = 'idle'; });assert.equal(await h.store.getState().run(restart, h.version()), true);assert.equal(h.store.getState().playerUi.flowSidebarOpen, false);h.facade.publish();assert.equal(h.store.getState().playerUi.flowSidebarOpen, false);
});

test('an unowned read whose exact private view retires before acceptance cannot seed startup from its DTO', () => {
  const h = fixture(), raw = playerSnapshot();raw.startupUi = { flowSidebarOpen: true, chromeVisible: true };const owner = nativeFixture(raw);owner.hooks.current = () => owner.cancelOnly();h.facade.install(owner.engine);
  assert.equal(h.store.getState().playerSnapshot, null);assert.equal(h.store.getState().playerUi.flowSidebarOpen, false);assert.equal(h.store.getState().playerUi.chromeVisible, false);assert.equal(owner.calls.execute.length, 0);assert.equal(owner.calls.capture.length, 0);
});

for (const phase of ['idle', 'error', 'preparing', 'ready']) test(`Offline checkbox ${phase} has one closed desired-state intent, distinct from status cancellation`, async () => {
  const raw = playerSnapshot();raw.offline.phase = phase;const h = fixture({ playerSnapshot: raw }), before = h.records(), on = ['idle', 'error'].includes(phase), command = { kind: 'set-offline', available: on }, version = h.version();
  assert.equal(h.store.getState().begin({ kind: 'set-offline', available: !on }, version), null);assert.equal(h.store.getState().begin({ ...command, inferredRequest: raw.offline.requestKey }, version), null);assert.equal(h.store.getState().begin({ kind: 'set-offline', available: 1 }, version), null);assert.equal(h.player.calls.capture.length, 0);
  h.store.getState().changeUi({ kind: 'menu', menu: 'options' }, version);h.store.getState().changeUi({ kind: 'advanced', menu: 'options' }, version);
  h.player.hooks.execute = ({ token }) => h.player.accept(token, p => { p.offline.phase = on ? 'preparing' : 'idle';p.offline.requestKey = 'offline-next'; }, on ? 'dispatched' : 'completed');
  assert.equal(await h.facade.playerActions().run(command, version), true);assert.deepEqual(h.player.calls.capture[0], command);assert.equal(h.store.getState().playerPending, false);assert.equal(h.store.getState().playerUi.menu, null);assert.equal(h.store.getState().playerUi.advanced, null);assert.equal(h.store.getState().playerUi.offlineStatusOpen, on);
  if (on) { const requestKey = h.store.getState().playerSnapshot.offline.requestKey;h.player.hooks.execute = ({ token }) => h.player.accept(token, p => { p.offline.phase = 'idle'; });assert.equal(await h.store.getState().run({ kind: 'cancel-offline', requestKey }, h.version()), true);assert.equal(h.store.getState().playerUi.offlineStatusOpen, false); }
  assert.deepEqual(h.records(), before);
});

for (const phase of ['preparing', 'error']) test(`status Close in ${phase} consumes exact request while preserving independently open Options/Advanced`, async () => {
  const raw = playerSnapshot();raw.offline.phase = phase;const h = fixture({ playerSnapshot: raw });h.store.getState().changeUi({ kind: 'menu', menu: 'options' }, h.version());h.store.getState().changeUi({ kind: 'advanced', menu: 'options' }, h.version());
  assert.equal(h.store.getState().begin({ kind: 'cancel-offline', requestKey: 'foreign-request' }, h.version()), null);
  h.player.hooks.execute = ({ token }) => h.player.accept(token, p => { p.offline.phase = 'idle';p.offline.requestKey = 'cancelled-request'; });assert.equal(await h.store.getState().run({ kind: 'cancel-offline', requestKey: raw.offline.requestKey }, h.version()), true);
  assert.equal(h.store.getState().playerUi.menu, 'options');assert.equal(h.store.getState().playerUi.advanced, 'options');assert.equal(h.store.getState().playerUi.offlineStatusOpen, false);
});

test('Offline checkbox acceptance leaves unrelated Device menus; compatibility prepare cannot turn ready/preparing off', async () => {
  const h = fixture();h.store.getState().changeUi({ kind: 'menu', menu: 'device' }, h.version());h.store.getState().changeUi({ kind: 'advanced', menu: 'device' }, h.version());
  assert.equal(await h.store.getState().run({ kind: 'set-offline', available: true }, h.version()), true);assert.equal(h.store.getState().playerUi.menu, 'device');assert.equal(h.store.getState().playerUi.advanced, 'device');
  for (const phase of ['preparing', 'ready']) { const next = copy(h.player.state.snapshot);next.offline.phase = phase;h.player.replace(next);h.facade.publish();const count = h.player.calls.capture.length;assert.equal(h.store.getState().begin({ kind: 'prepare-offline' }, h.version()), null);assert.equal(h.player.calls.capture.length, count); }
});

for (const rejection of ['denied', 'silent-source-retirement', 'foreign-reconnect']) test(`rejected/late Offline ${rejection} cannot close current menus or cancel a newer request`, async () => {
  const raw = playerSnapshot();raw.offline.phase = 'preparing';const h = fixture({ playerSnapshot: raw }), gate = deferred();h.store.getState().changeUi({ kind: 'menu', menu: 'options' }, h.version());h.store.getState().changeUi({ kind: 'advanced', menu: 'options' }, h.version());
  h.player.hooks.execute = () => gate.promise;const running = h.store.getState().run({ kind: 'set-offline', available: false }, h.version());
  if (rejection === 'silent-source-retirement') h.player.touch();
  if (rejection === 'foreign-reconnect') { const fresh = copy(raw);fresh.offline.requestKey = 'new-request';fresh.context.sessionKey = 'new-opening';const owner = nativeFixture(fresh);h.facade.install(owner.engine);h.store.getState().changeUi({ kind: 'menu', menu: 'device' }, h.version());h.store.getState().changeUi({ kind: 'advanced', menu: 'device' }, h.version()); }
  const currentUi = h.store.getState().playerUi, request = h.store.getState().playerSnapshot.offline.requestKey;
  gate.resolve(rejection === 'denied' ? { status: 'rejected', reason: 'native' } : { status: 'accepted', effect: 'completed', successor: null });assert.equal(await running, false);assert.equal(h.store.getState().playerUi.menu, currentUi.menu);assert.equal(h.store.getState().playerUi.advanced, currentUi.advanced);assert.equal(h.store.getState().playerSnapshot.offline.requestKey, request);
});

const filesIntent = { kind: 'files', href: '/files/' }, descriptionIntent = { kind: 'flow-description', entryKey: 'desc-link', href: 'https://example.test/help' };
const resourceCounts = state => ({ reads: state.reads, captures: state.captures, runs: state.runs });
for (const intent of [filesIntent, descriptionIntent]) test(`actual adapter permits declared ${intent.kind} browser default during held provider/frame-only changes without renewing authority`, async () => {
  const { h, state, adapter } = adapterFixture({ navigation: true }), gate = deferred(), version = h.version();state.run = () => gate.promise;const running = h.store.getState().run(restart, version);assert.equal(h.store.getState().playerPending, true);
  const before = resourceCounts(state), snapshot = h.store.getState().playerSnapshot, ui = h.store.getState().playerUi;
  state.context.frameEpoch++;state.record = copy(state.record);state.version++;assert.equal(h.store.getState().fence(), null);
  assert.equal(h.facade.playerActions().allowHref(intent, version), true);assert.equal(state.navigationCalls, 4);assert.deepEqual(resourceCounts(state), before);assert.equal(h.store.getState().playerSnapshot, snapshot);assert.equal(h.store.getState().playerUi, ui);assert.equal(h.store.getState().playerPending, true);
  adapter.cancel();assert.equal(h.facade.playerActions().allowHref(intent, version), false);assert.deepEqual(resourceCounts(state), before);gate.resolve({});assert.equal(await running, false);
});

test('href requires exact declared normalized link/version, and optional native port absence denies without any effect', () => {
  const { h, state } = adapterFixture();const before = resourceCounts(state);assert.equal(h.facade.playerActions().allowHref(filesIntent, h.version()), false);assert.deepEqual(resourceCounts(state), before);
  const next = adapterFixture({ navigation: true });const original = resourceCounts(next.state), version = next.h.version();
  for (const intent of [{ kind: 'files', href: '/foreign/' }, { ...filesIntent, extra: true }, { kind: 'files', href: 'javascript:alert(1)' }, { ...descriptionIntent, entryKey: 'foreign' }, { ...descriptionIntent, href: 'https://example.test/changed' }, { kind: 'flow-description', href: descriptionIntent.href }, { kind: 'other', href: '/files/' }]) assert.equal(next.h.facade.playerActions().allowHref(intent, version), false);
  assert.equal(next.h.facade.playerActions().allowHref(filesIntent, version - 1), false);assert.equal(next.state.navigationCalls, 0);assert.deepEqual(resourceCounts(next.state), original);
});

for (const displayedGate of ['visible', 'available']) test(`href requires displayed ${displayedGate} even with a registered native opening`, () => {
  const { h, state } = adapterFixture({ navigation: true });if (displayedGate === 'visible') state.snapshot.visible = false;else state.snapshot.context.available = false;h.facade.publish();const before = resourceCounts(state);
  assert.equal(h.facade.playerActions().allowHref(filesIntent, h.version()), false);assert.equal(state.navigationCalls, 0);assert.deepEqual(resourceCounts(state), before);
});

for (const retirement of ['access-ABA', 'actor', 'opening', 'unavailable', 'file-owner-ABA', 'description-owner-ABA', 'description-value-change', 'native-false', 'native-throw']) test(`href ${retirement} fails closed through actual native membership/private owner checks with no capture/read/cancel`, () => {
  const { h, state } = adapterFixture({ navigation: true }), before = resourceCounts(state), snapshot = h.store.getState().playerSnapshot, ui = h.store.getState().playerUi;
  const intent = retirement.startsWith('description') ? descriptionIntent : filesIntent;
  if (retirement === 'access-ABA') state.context.accessEpoch += 2;
  if (retirement === 'actor') state.context.scopeKey = 'document:foreign-actor';
  if (retirement === 'opening') state.context.openingEpoch++;
  if (retirement === 'unavailable') state.context.available = false;
  if (retirement === 'file-owner-ABA') { state.filesOwner = copy(state.filesOwner);state.filesVersion++; }
  if (retirement === 'description-owner-ABA') { state.descriptionOwner = copy(state.descriptionOwner);state.descriptionVersion++; }
  if (retirement === 'description-value-change') state.descriptionOwner.href = 'https://example.test/new';
  if (retirement === 'native-false') state.navigationHook = () => false;
  if (retirement === 'native-throw') state.navigationHook = () => { throw new Error('provider unavailable'); };
  assert.equal(h.facade.playerActions().allowHref(intent, h.version()), false);assert.deepEqual(resourceCounts(state), before);assert.equal(h.store.getState().playerSnapshot, snapshot);assert.equal(h.store.getState().playerUi, ui);assert.equal(state.runs, 0);
});

for (const reentry of ['cancel-only', 'foreign-install', 'foreign-publication', 'access-change', 'property-getter']) test(`synchronous href ${reentry} cannot validate a different installed view or displayed generation`, () => {
  const { h, state, adapter } = adapterFixture({ navigation: true }), version = h.version(), before = resourceCounts(state);let entered = false;
  const transition = () => { if (entered) return;entered = true;if (reentry === 'cancel-only') adapter.cancel();if (reentry === 'access-change') state.context.accessEpoch++;if (reentry === 'foreign-publication') { state.snapshot.navigation.frameKey = 'published-next';h.facade.publish(); }if (reentry === 'foreign-install' || reentry === 'property-getter') h.facade.install(nativeFixture(playerSnapshot()).engine); };
  let intent = filesIntent;if (reentry === 'property-getter') intent = { kind: 'files', get href() { transition();return '/files/'; } };else state.navigationHook = () => { transition(); };
  assert.equal(h.facade.playerActions().allowHref(intent, version), false);assert.equal(state.captures, before.captures);assert.equal(state.runs, before.runs);assert.equal(state.reads, before.reads + (reentry === 'foreign-publication' ? 1 : 0));
});
