import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { createCanvasPrototypeFlowsNative } from './viewer-app/canvas-prototype-flows-native.js';
import { createInspectorSessionCoordinator } from './viewer-app/inspector-session-coordinator.js';

const resolveDir = fileURLToPath(new URL('.', import.meta.url));
const banner = { js: `import { createRequire } from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});` };
const actual = await build({ stdin: { resolveDir, contents: `
  export * from './src/features/canvas-prototype-flows/store';
  export * from './src/components/atoms/CanvasPrototypeFlowNameInput';
  export * from './src/components/molecules/CanvasPrototypeFlowBadge';
  export * from './src/components/organisms/CanvasPrototypeFlows';
  export {createElement} from 'react';export {renderToStaticMarkup} from 'react-dom/server';` },
  bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic', banner });
const ui = await import(`data:text/javascript;base64,${Buffer.from(actual.outputFiles[0].contents).toString('base64')}`);

// Only hook ref cells/effect scheduling are isolated to invoke the actual Atom
// callbacks and organism focus effect without a browser. JSX and Zustand's
// vanilla store remain real. Separate SSR above uses entirely real React.
// This is bounded lifecycle evidence, not mounted input/caret or native history QA.
const isolated = await build({ stdin: { resolveDir, contents: `
  export * from './src/components/atoms/CanvasPrototypeFlowNameInput';
  export * from './src/components/organisms/CanvasPrototypeFlows';
  export * from 'canvas-flow-test-hooks';` },
  bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic', banner,
  plugins: [{ name: 'canvas-flow-ref-effect-cells', setup(builder) {
    const owned = importer => /\/(CanvasPrototypeFlowNameInput|CanvasPrototypeFlows)\.tsx$/.test(importer);
    builder.onResolve({ filter: /^canvas-flow-test-hooks$/ }, () => ({ path: 'cells', namespace: 'canvas-hooks' }));
    builder.onResolve({ filter: /^react$/ }, args => owned(args.importer) ? { path: 'cells', namespace: 'canvas-hooks' } : null);
    builder.onResolve({ filter: /^zustand$/ }, args => args.importer.endsWith('/CanvasPrototypeFlows.tsx') ? { path: 'cells', namespace: 'canvas-hooks' } : null);
    builder.onLoad({ filter: /.*/, namespace: 'canvas-hooks' }, () => ({ loader: 'js', contents: `
      export const refs=[],effects=[];
      export function beginCanvasHooks(){refs.length=0;effects.length=0;}
      export function useRef(value){const ref={current:value};refs.push(ref);return ref;}
      export const useCallback=fn=>fn;
      export const useStore=(store,selector)=>selector(store.getState());
      export function useLayoutEffect(effect){effects.push(effect);}
      export function runCanvasEffects(){const cleanups=effects.splice(0).map(effect=>effect()).filter(value=>typeof value==='function');return()=>cleanups.forEach(cleanup=>cleanup());}` }));
  } }] });
const eventsUi = await import(`data:text/javascript;base64,${Buffer.from(isolated.outputFiles[0].contents).toString('base64')}`);
const clone = value => structuredClone(value);
const pointer = { button: 0, pointerId: 7, clientX: 42.5, clientY: 80.25, buttons: 1,
  altKey: false, ctrlKey: false, metaKey: false, shiftKey: false };
const tick = async () => { await Promise.resolve();await Promise.resolve();await Promise.resolve(); };
const createdFixtures = [];
afterEach(() => {
  for (const { store, errors } of createdFixtures.splice(0)) {
    store.getState().disconnect();
    assert.deepEqual(errors, [], 'unexpected dependency errors cannot masquerade as lifecycle denial');
  }
});

/** A synchronous scalar engine boundary for the actual UI store. Its record
 * installation is an observable test port, not a substitute for the separately
 * tested native planner/ACK/history owner. Preparation below also has one real
 * native factory + coordinator integration case without a durable write. */
function fixture() {
  const page = { id: 'page', type: 'PAGE', children: ['frame', 'other'], privatePage: ['retained'] };
  const nodes = ['frame', 'other'].map((id, index) => ({ id, type: 'FRAME', pageId: 'page', parentId: 'page',
    name: `Screen ${index + 1}`, prototypeStartingPoint: { name: `Flow ${index + 1}`, description: 'Keep',
      descriptionHtml: '<p>Keep</p>', unknown: { retained: [null, false, index] } }, privateNode: { retained: [id] } }));
  const native = { page, nodes, epoch: 0, visible: true, editable: true, panMode: false, geometry: 0, history: [] };
  const calls = { open: [], finish: [], release: [], select: [], preview: [], drag: [], pan: [], snapshot: 0 }, hooks = {}, captured = new Map(), errors = [];
  const env = { active: {}, body: {} }, store = ui.createCanvasPrototypeFlowsStore({ report: error => errors.push(error), focusEnvironment: () => env });
  const state = () => store.getState(), records = () => clone({ page: native.page, nodes: native.nodes });
  const engine = {
    snapshot() { calls.snapshot++;return { visible: native.visible, pageId: native.page.id,
      badges: native.nodes.map((node, index) => ({ nodeId: node.id, name: node.prototypeStartingPoint.name,
        renameName: node.prototypeStartingPoint.name, editable: native.editable, left: 10 + index * 300 + native.geometry,
        top: 20, inverseScale: 1 + native.geometry / 100, worldBounds: { x: index * 300, y: 0, width: 200, height: 400 }, drag: null })) }; },
    open(nodeId) {
      calls.open.push(nodeId);hooks.open?.(nodeId);
      const node = native.nodes.find(value => value.id === nodeId);
      if (!native.visible || !native.editable || !node) return null;
      const token = `native-canvas-token-${calls.open.length}`;captured.set(token, { epoch: native.epoch, consumed: false });
      return { token, nodeId, name: node.prototypeStartingPoint.name };
    },
    isCurrent(token) { hooks.current?.(token);return captured.get(token)?.epoch === native.epoch; },
    finish(token, value, operation) {
      calls.finish.push({ token, value, operation });
      assert.equal(operation.sectionToken, token);assert.equal(state().rename, null, 'UI is cleared before the native terminal');
      const held = captured.get(token);
      if (!held || held.consumed || !operation.isCurrent() || operation.signal.aborted) return false;
      held.consumed = true;
      const result = hooks.finish?.(token, value, operation);if (result !== undefined) return result;
      if (!operation.isCurrent()) return false;
      const normalized = value?.trim(), nodeId = calls.open.at(-1), index = native.nodes.findIndex(node => node.id === nodeId);
      if (normalized && normalized !== native.nodes[index].prototypeStartingPoint.name) {
        const before = records();native.nodes[index] = { ...native.nodes[index], prototypeStartingPoint: { ...native.nodes[index].prototypeStartingPoint, name: normalized } };
        native.history.push({ before, after: records() });
      }
      return true;
    },
    release(token) { calls.release.push(token);captured.delete(token);hooks.release?.(token); },
    select(nodeId) { calls.select.push(nodeId);return hooks.select?.(nodeId) ?? true; },
    preview(nodeId) { calls.preview.push(nodeId);return hooks.preview?.(nodeId) ?? true; },
    beginDrag(nodeId, input) { calls.drag.push({ nodeId, input });return true; },
    pan(input) { calls.pan.push(input);if (!native.panMode) return false;native.geometry += 1;return true; },
  };
  state().connect(engine);
  createdFixtures.push({ store, errors });
  return { store, state, engine, native, calls, hooks, captured, errors, env, records,
    begin: (nodeId = 'frame') => { assert.equal(state().begin(nodeId), true);return state().rename.receipt; },
    foreign: () => { native.epoch++;state().publish(); } };
}
function callbacks(h) {
  return { bindInput() {}, onDraft: (receipt, value) => h.state().draft(receipt, value),
    onComposition: (receipt, active, value) => h.state().composition(receipt, active, value),
    onFinish: (receipt, reason, value) => h.state().finish(receipt, reason, value), onPan: input => h.state().pan(input),
    onBegin: id => h.state().begin(id), onSelect: id => h.state().select(id), onPreview: id => h.state().preview(id),
    onBeginDrag: (id, input) => h.state().beginDrag(id, input) };
}
function event(input = {}) {
  const stats = { prevented: 0, stopped: 0 };
  return { ...pointer, key: '', code: '', keyCode: 0, nativeEvent: {}, currentTarget: { value: '' }, ...input,
    preventDefault() { stats.prevented++; }, stopPropagation() { stats.stopped++; }, stats };
}
function input(h, receipt, value = h.state().rename?.draft ?? '') {
  eventsUi.beginCanvasHooks();
  return eventsUi.CanvasPrototypeFlowNameInput({ nodeId: 'frame', receipt, value, ...callbacks(h) });
}
function badge(h, nodeId = 'frame') {
  return ui.CanvasPrototypeFlowBadge({ badge: h.state().snapshot.badges.find(value => value.nodeId === nodeId), rename: h.state().rename, ...callbacks(h) });
}
function ssr(h) {
  const original = h.store.getInitialState;
  // Zustand SSR reads the explicit server snapshot, independently of browser effects.
  h.store.getInitialState = h.store.getState;
  try { return ui.renderToStaticMarkup(ui.createElement(ui.CanvasPrototypeFlows, { store: h.store })); }
  finally { h.store.getInitialState = original; }
}

test('publications copy/freeze only declared scalar badge metadata and never open native authority', () => {
  const h = fixture(), raw = h.engine.snapshot();
  raw.privateRecord = h.native.nodes[0];raw.camera = { mutate() {} };
  raw.badges[0].privateRecord = h.native.nodes[0];raw.badges[0].worldBounds.secret = new Map();
  h.engine.snapshot = () => raw;h.state().publish();const snapshot = h.state().snapshot;
  assert.deepEqual(Object.keys(snapshot).sort(), ['badges', 'pageId', 'visible']);
  assert.deepEqual(Object.keys(snapshot.badges[0]).sort(), ['drag', 'editable', 'inverseScale', 'left', 'name', 'nodeId', 'renameName', 'top', 'worldBounds']);
  assert.deepEqual(Object.keys(snapshot.badges[0].worldBounds).sort(), ['height', 'width', 'x', 'y']);
  assert.ok(Object.isFrozen(snapshot) && Object.isFrozen(snapshot.badges) && Object.isFrozen(snapshot.badges[0]) && Object.isFrozen(snapshot.badges[0].worldBounds));
  raw.badges[0].name = 'Foreign';raw.badges[0].worldBounds.x = 999;
  assert.equal(snapshot.badges[0].name, 'Flow 1');assert.equal(snapshot.badges[0].worldBounds.x, 0);
  assert.equal(h.calls.open.length, 0);assert.equal(h.calls.finish.length, 0);assert.equal(h.state().rename, null);
});

test('invalid geometry retires an existing draft without a native rename or automatic recapture', () => {
  const h = fixture(), receipt = h.begin(), token = [...h.captured.keys()][0], raw = h.engine.snapshot(), before = h.records();
  h.state().draft(receipt, 'Pending');raw.badges[0].inverseScale = NaN;h.engine.snapshot = () => raw;h.state().publish();
  assert.equal(h.state().snapshot, null);assert.equal(h.state().rename, null);assert.equal(h.calls.finish.length, 0);
  assert.deepEqual(h.calls.release, [token]);assert.deepEqual(h.records(), before);assert.equal(h.calls.open.length, 1);assert.equal(h.errors.length, 1);
  assert.match(h.errors[0].message, /Invalid canvas Flow badge/);h.errors.length = 0;
});

test('opening is idempotent, drafts stay UI-only, Enter consumes before a duplicate blur', () => {
  const h = fixture(), before = h.records(), receipt = h.begin(), token = [...h.captured.keys()][0];
  assert.equal(h.state().begin('frame'), true);assert.equal(h.calls.open.length, 1);
  assert.notEqual(receipt, token);assert.deepEqual(Object.keys(h.state().rename).sort(), ['draft', 'nodeId', 'receipt']);
  h.state().draft(receipt, 'Renamed');assert.deepEqual(h.records(), before);assert.equal(h.native.history.length, 0);
  assert.equal(h.state().finish(receipt, 'enter', 'Renamed'), true);
  assert.equal(h.state().finish(receipt, 'blur', 'Late duplicate'), false);assert.equal(h.state().draft(receipt, 'Late draft'), false);
  assert.equal(h.calls.finish.length, 1);assert.equal(h.native.history.length, 1);
  const expected = clone(before);expected.nodes[0].prototypeStartingPoint.name = 'Renamed';assert.deepEqual(h.records(), expected);
  assert.deepEqual(h.native.history[0], { before, after: expected });h.state().consumeFocus(h.state().focus.sequence);assert.deepEqual(h.calls.release, [token]);
});

for (const [reason, value] of [['escape', 'Discard'], ['enter', '   '], ['enter', 'Flow 1']]) {
  test(`${reason} ${JSON.stringify(value)} accepts a no-write terminal exactly once`, () => {
    const h = fixture(), before = h.records(), receipt = h.begin();h.state().draft(receipt, value);
    assert.equal(h.state().finish(receipt, reason, value), true);assert.equal(h.state().finish(receipt, 'blur', 'Late'), false);
    assert.deepEqual(h.records(), before);assert.equal(h.native.history.length, 0);assert.equal(h.calls.finish.length, 1);
    assert.equal(h.calls.finish[0].value, reason === 'escape' ? null : value);h.state().disconnect();
  });
}

test('idle cancellation has no notification, while active native cancellation clears UI before stale blur', () => {
  const h = fixture();let updates = 0;const unsubscribe = h.store.subscribe(() => updates++);
  h.state().cancel();h.state().cancel();assert.equal(updates, 0);assert.equal(h.calls.release.length, 0);
  const receipt = h.begin(), before = h.records();h.state().composition(receipt, true, '途中');
  h.native.epoch++;h.state().cancel();assert.equal(h.state().rename, null);
  assert.equal(h.state().finish(receipt, 'blur', 'Retired'), false);assert.equal(h.state().composition(receipt, false, '遅い'), false);
  assert.equal(h.calls.finish.length, 0);assert.equal(h.calls.release.length, 1);assert.deepEqual(h.records(), before);unsubscribe();
});

test('native cancellation during a dispatched terminal aborts its exact operation and rejects an unmarked success', () => {
  const h = fixture(), receipt = h.begin(), before = h.records();let captured;
  h.hooks.finish = (_token, _value, operation) => {
    captured = operation;h.native.epoch++;h.state().cancel();
    assert.equal(operation.signal.aborted, true);assert.equal(operation.isCurrent(), false);return true;
  };
  assert.equal(h.state().finish(receipt, 'enter', 'Rejected'), false);assert.equal(h.state().focus, null);
  assert.equal(captured.isCurrent(), false);assert.equal(h.calls.release.length, 1);assert.deepEqual(h.records(), before);
});

test('real native factory/coordinator preparation may cancel idle UI before issuing a valid opening', () => {
  const context = { available: true, editable: true, actor: 'actor', pageId: 'page', selectionKey: 'document:other', permissionKey: 'editor', accessScopeEpoch: 0 };
  const page = { id: 'page', type: 'PAGE', children: ['frame'] }, frame = { id: 'frame', type: 'FRAME', parentId: 'page', pageId: 'page', prototypeStartingPoint: { name: 'Flow' } };
  const coordinator = createInspectorSessionCoordinator(), calls = [], errors = [], store = ui.createCanvasPrototypeFlowsStore({ report: error => errors.push(error) });
  let engine;
  const native = { getContext: () => context, currentPage: () => page, pageVersion: () => 'page-v1', pageNodeIds: () => ['frame'],
    readTarget: () => ({ record: frame, version: 'node-v1' }), eligible: (_record, { editable }) => !editable || context.editable,
    prepareOpening(id) { calls.push('prepare');if (!coordinator.beforeTransition()) return false;context.selectionKey = `document:${id}`;return true; },
    snapshot: () => ({ visible: true, pageId: 'page', badges: [{ nodeId: 'frame', name: 'Flow', renameName: 'Flow', editable: true,
      left: 10, top: 20, inverseScale: 1, worldBounds: { x: 0, y: 0, width: 200, height: 400 }, drag: null }] }),
    rename() { throw Error('No durable write belongs to this preparation case'); },
    onCancel() { calls.push('cancel');store.getState().cancel(); },
    select: () => true, preview: () => true, beginDrag: () => true, pan: () => false };
  engine = createCanvasPrototypeFlowsNative(native);
  coordinator.register('canvas-flow', { interactionId: engine.interaction, writing: engine.writing, requestCancel: engine.requestCancel, cancel: engine.cancel });
  store.getState().connect(engine);assert.equal(store.getState().begin('frame'), true);
  assert.deepEqual(calls, ['prepare', 'cancel']);assert.equal(context.selectionKey, 'document:frame');assert.equal(engine.renameNodeId(), 'frame');
  const receipt = store.getState().rename.receipt;assert.equal(store.getState().finish(receipt, 'escape', 'Discard'), true);
  store.getState().consumeFocus(store.getState().focus.sequence);assert.equal(engine.interaction(), null);assert.deepEqual(errors, []);engine.dispose();
});

test('IME queues one blur, blocks Enter/drag/select/preview, and commits only the exact composition end', () => {
  const h = fixture(), receipt = h.begin(), before = h.records();
  h.state().composition(receipt, true, '初');assert.equal(h.state().finish(receipt, 'blur', '途中'), true);
  assert.equal(h.state().finish(receipt, 'blur', '最終'), true);assert.equal(h.state().finish(receipt, 'enter', 'Forbidden'), false);
  assert.equal(h.state().beforeDrag(), false);assert.equal(h.state().beginDrag('other', pointer), false);
  assert.equal(h.state().select('other'), false);assert.equal(h.state().preview('other'), false);
  assert.deepEqual(h.records(), before);assert.equal(h.calls.finish.length, 0);
  assert.equal(h.state().composition(receipt, false, '完成'), true);assert.equal(h.calls.finish.length, 1);
  assert.equal(h.calls.finish[0].value, '完成');assert.equal(h.native.history.length, 1);assert.equal(h.state().rename, null);
  assert.equal(h.state().composition(receipt, false, '遅い'), false);assert.equal(h.state().finish(receipt, 'blur', '遅い'), false);
  assert.equal(h.calls.select.length + h.calls.preview.length + h.calls.drag.length, 0, 'blocked gestures never replay after IME');
});

for (const command of ['select', 'preview', 'drag']) {
  test(`${command} settles the current noncomposing draft before the native gesture`, () => {
    const h = fixture(), receipt = h.begin(), order = [];
    h.state().draft(receipt, 'Settled');h.hooks.finish = () => { order.push('finish'); };
    h.hooks[command] = () => { order.push(command);return true; };
    if (command === 'drag') h.engine.beginDrag = (id, input) => { order.push(command);h.calls.drag.push({ nodeId: id, input });return true; };
    assert.equal(command === 'drag' ? h.state().beginDrag('other', pointer) : h.state()[command]('other'), true);
    assert.deepEqual(order, ['finish', command]);assert.equal(h.calls.finish.length, 1);assert.equal(h.native.nodes[0].prototypeStartingPoint.name, 'Settled');
    assert.equal(h.state().rename, null);assert.equal(h.state().finish(receipt, 'blur', 'Duplicate'), false);
  });
}

test('Enter then immediate selection retires pending focus before native idle cancellation and still reports acceptance', () => {
  const h = fixture(), receipt = h.begin();assert.equal(h.state().finish(receipt, 'enter', 'Flow 1'), true);
  const focus = h.state().focus, order = [];h.hooks.release = () => order.push('release');
  h.hooks.select = () => { order.push('select');assert.equal(h.state().focus, null);h.state().cancel();return true; };
  assert.equal(h.state().select('other'), true);assert.deepEqual(order, ['release', 'select']);
  assert.equal(h.state().isFocusCurrent(focus.sequence), false);assert.equal(h.calls.release.length, 1);assert.equal(h.calls.open.length, 1);
});

test('geometry-only publications keep the draft/opening/key while culling never commits and foreign scope retires it', () => {
  const h = fixture(), receipt = h.begin();h.state().draft(receipt, 'Unfinished');const rename = h.state().rename, before = h.records();
  const firstInput = badge(h).props.children.props.children[0];h.native.geometry = 25;h.state().publish();
  const secondInput = badge(h).props.children.props.children[0];assert.equal(firstInput.key, receipt);assert.equal(secondInput.key, firstInput.key);
  assert.equal(h.state().rename, rename);assert.equal(secondInput.props.value, 'Unfinished');assert.equal(h.calls.open.length, 1);
  const original = h.engine.snapshot;h.engine.snapshot = () => ({ ...original(), badges: [] });h.state().publish();
  assert.equal(h.state().rename, rename);assert.equal(h.calls.finish.length, 0);assert.deepEqual(h.records(), before);
  h.engine.snapshot = original;h.state().publish();assert.equal(h.state().rename, rename);h.foreign();
  assert.equal(h.state().rename, null);assert.equal(h.state().draft(receipt, 'Late'), false);assert.equal(h.calls.open.length, 1);
});

test('read-only badges remain selectable/previewable/pannable but cannot open or start a Flow drag', () => {
  const h = fixture(), before = h.records();h.native.editable = false;h.native.panMode = true;h.state().publish();
  assert.equal(h.state().begin('frame'), false);assert.equal(h.state().beginDrag('frame', pointer), false);
  assert.equal(h.state().select('frame'), true);assert.equal(h.state().preview('frame'), true);assert.equal(h.state().pan({ ...pointer, button: 1, buttons: 4 }), true);
  assert.equal(h.calls.open.length, 0);assert.equal(h.calls.drag.length, 0);assert.equal(h.calls.finish.length, 0);assert.deepEqual(h.records(), before);
});

// Native Hand/Space eligibility is an engine port; these cases prove that its
// admitted primary/middle pointers preserve UI composition. Actual held-key
// ownership also has the Atom Space-keyup assertion below and mounted QA.
for (const gesture of ['Hand', 'Space', 'middle']) {
  test(`${gesture} pan leaves the exact composition draft and rename lease intact`, () => {
    const h = fixture(), receipt = h.begin(), before = h.records();h.state().composition(receipt, true, '途中');h.native.panMode = true;
    const renamed = h.state().rename, panPointer = { ...pointer, button: gesture === 'middle' ? 1 : 0, buttons: gesture === 'middle' ? 4 : 1, privateRecord: h.native.nodes[0] };
    assert.equal(h.state().pan(panPointer), true);assert.equal(h.state().rename, renamed);assert.equal(h.state().beforeDrag(), false);
    assert.equal('privateRecord' in h.calls.pan[0], false);assert.ok(Object.isFrozen(h.calls.pan[0]));
    assert.equal(h.calls.open.length, 1);assert.equal(h.calls.finish.length, 0);assert.deepEqual(h.records(), before);h.state().cancel();
  });
}

test('actual Atom suppresses IME/229 terminals, drafts on change, and lets held Space keyup reach native', () => {
  const h = fixture(), receipt = h.begin(), field = input(h, receipt);
  field.props.onChange(event({ currentTarget: { value: 'Draft' } }));assert.equal(h.calls.finish.length, 0);assert.equal(h.state().rename.draft, 'Draft');
  for (const held of [{ nativeEvent: { isComposing: true } }, { keyCode: 229 }]) {
    const key = event({ key: 'Enter', currentTarget: { value: 'Ignored' }, ...held });field.props.onKeyDown(key);
    assert.equal(key.stats.prevented, 0);assert.equal(key.stats.stopped, 1);assert.equal(h.calls.finish.length, 0);
  }
  const space = event({ code: 'Space' }), ordinary = event({ code: 'KeyA' });field.props.onKeyUp(space);field.props.onKeyUp(ordinary);
  assert.equal(space.stats.stopped, 0);assert.equal(ordinary.stats.stopped, 1);
  const key = event({ key: 'Enter', currentTarget: { value: 'Done' } });field.props.onKeyDown(key);
  field.props.onBlur(event({ currentTarget: { value: 'Duplicate' } }));assert.equal(key.stats.prevented, 1);assert.equal(h.calls.finish.length, 1);
  h.state().disconnect();
});

test('actual Atom pan prevents focus/caret default only when accepted and preserves a composing opening', () => {
  const h = fixture(), receipt = h.begin(), field = input(h, receipt), normal = event();field.props.onPointerDown(normal);
  assert.equal(normal.stats.prevented, 0);assert.equal(normal.stats.stopped, 1);
  field.props.onCompositionStart(event({ currentTarget: { value: '途中' } }));h.native.panMode = true;
  const middle = event({ button: 1, buttons: 4 });field.props.onPointerDown(middle);
  assert.equal(middle.stats.prevented, 1);assert.equal(h.state().rename.receipt, receipt);assert.equal(h.state().beforeDrag(), false);
  assert.equal(h.calls.finish.length, 0);h.state().cancel();
});

test('actual label has one double-click opening owner and accepted pan never starts a Flow drag', () => {
  const h = fixture(), component = badge(h), label = component.props.children.props.children[0];
  label.props.onClick(event({ detail: 1 }));label.props.onClick(event({ detail: 2 }));assert.equal(h.calls.open.length, 0);
  label.props.onDoubleClick(event());label.props.onDoubleClick(event());assert.equal(h.calls.open.length, 1);
  h.state().cancel();h.native.panMode = true;const next = badge(h).props.children.props.children[0], pan = event();next.props.onPointerDown(pan);
  assert.equal(pan.stats.prevented, 1);assert.equal(h.calls.drag.length, 0);assert.equal(h.calls.finish.length, 1);
});

test('actual Atomic SSR preserves native badge selectors, geometry, preview icon and escaped text', () => {
  const h = fixture();h.native.nodes[0].prototypeStartingPoint.name = '<Flow & one>';h.state().publish();const html = ssr(h);
  assert.match(html, /data-editor-prototype-flows="react"/);assert.match(html, /data-prototype-flow-starting-point-badge="frame"/);
  assert.match(html, /data-prototype-flow-starting-point-world-bounds="0,0,200,400"/);
  assert.match(html, /left:10px;top:20px;--prototype-flow-badge-inverse-scale:1/);
  assert.match(html, /aria-label="Preview &lt;Flow &amp; one&gt; flow"/);assert.match(html, /d="M2.5 2.5h11v11h-11zM2.5 5h11"/);
  assert.doesNotMatch(html, /<Flow/);const receipt = h.begin();h.state().draft(receipt, 'Draft');const editing = ssr(h);
  assert.match(editing, /aria-label="Flow name"/);assert.match(editing, /data-prototype-flow-starting-point-name-input="frame"/);assert.match(editing, /value="Draft"/);
  assert.equal(h.calls.finish.length, 0);h.state().disconnect();
});

function focusFixture(h, { inputOpening = false, duplicate = false, disconnected = false } = {}) {
  const frames = [], focused = [], body = h.env.body;
  const doc = { body, activeElement: h.env.active, defaultView: {
    requestAnimationFrame(callback) { frames.push(callback);return frames.length; }, cancelAnimationFrame() {} },
    querySelectorAll: () => duplicate ? [target, { isConnected: true }] : [target] };
  Object.defineProperty(h.env, 'active', { configurable: true, get: () => doc.activeElement, set: value => { doc.activeElement = value; } });
  const target = { isConnected: !disconnected, dataset: { prototypeFlowStartingPointNameInput: 'frame' },
    closest: () => null, focus(options) { focused.push(['focus', options]);doc.activeElement = target; }, select() { focused.push(['select']); } };
  const carrier = { isConnected: true, ownerDocument: doc, contains: element => element === target,
    querySelectorAll: () => duplicate ? [target, { isConnected: true, dataset: target.dataset }] : [target] };
  eventsUi.beginCanvasHooks();const rendered = eventsUi.CanvasPrototypeFlows({ store: h.store });rendered.props.ref.current = carrier;
  if (inputOpening) {
    const props = rendered.props.children[0].props;
    const field = eventsUi.CanvasPrototypeFlowNameInput({ nodeId: 'frame', receipt: h.state().rename.receipt, value: h.state().rename.draft, ...props });
    field.props.ref(target);
  }
  const cleanup = eventsUi.runCanvasEffects();
  return { frames, focused, doc, target, carrier, cleanup, deliver() { frames.splice(0).forEach(callback => callback()); } };
}

test('actual host focuses its unique connected input once without recapture or draft replacement', () => {
  const h = fixture(), receipt = h.begin(), focus = h.state().focus, f = focusFixture(h, { inputOpening: true });
  const reads = h.calls.snapshot;f.deliver();assert.deepEqual(f.focused, [['focus', { preventScroll: true }], ['select']]);
  assert.equal(h.state().focus, null);assert.equal(h.state().rename.receipt, receipt);assert.equal(h.calls.release.length, 0);
  assert.equal(h.calls.open.length, 1);assert.equal(h.calls.snapshot, reads);assert.equal(h.state().isFocusCurrent(focus.sequence), false);f.cleanup();h.state().disconnect();
});

test('accepted terminal holds only an exact one-use read-only focus lease, then releases it', () => {
  const h = fixture(), receipt = h.begin(), token = [...h.captured.keys()][0];h.state().finish(receipt, 'enter', 'Flow 1');
  const focus = h.state().focus, operation = h.calls.finish[0].operation;assert.equal(h.state().isFocusCurrent(focus.sequence), true);
  assert.equal(h.calls.release.length, 0);assert.equal(h.state().draft(receipt, 'No reacquisition'), false);
  const f = focusFixture(h);f.doc.activeElement = f.doc.body;f.deliver();
  assert.deepEqual(f.focused, [['focus', { preventScroll: true }]]);assert.deepEqual(h.calls.release, [token]);
  assert.equal(h.state().isFocusCurrent(focus.sequence), false);assert.equal(operation.signal.aborted, true);assert.equal(operation.isCurrent(), false);
  h.state().consumeFocus(focus.sequence);f.deliver();assert.equal(h.calls.release.length, 1);assert.equal(h.calls.open.length, 1);f.cleanup();
});

for (const mode of ['foreign-focus', 'duplicate-target', 'disconnected-target', 'foreign-authority', 'disconnect', 'reentrant-removal']) {
  test(`delayed actual host focus rejects ${mode} and never opens a replacement lease`, () => {
    const h = fixture(), receipt = h.begin();h.state().finish(receipt, 'enter', 'Flow 1');
    const f = focusFixture(h, { duplicate: mode === 'duplicate-target', disconnected: mode === 'disconnected-target' });
    f.doc.activeElement = mode === 'foreign-focus' ? {} : f.doc.body;
    if (mode === 'foreign-authority') h.foreign();
    if (mode === 'disconnect') h.state().disconnect();
    if (mode === 'reentrant-removal') h.hooks.current = () => { f.target.isConnected = false; };
    f.deliver();assert.deepEqual(f.focused, []);assert.equal(h.calls.open.length, 1);assert.equal(h.calls.release.length, 1);
    assert.equal(h.state().focus, null);f.cleanup();
  });
}

test('disconnect/reconnect cannot reuse old receipts or queued composition against the same node', async () => {
  const h = fixture(), old = h.begin();h.state().composition(old, true, 'Old');h.state().finish(old, 'blur', 'Queued');
  h.state().disconnect();h.state().connect(h.engine);const fresh = h.begin();assert.notEqual(fresh, old);
  assert.equal(h.state().composition(old, false, 'Late'), false);assert.equal(h.state().finish(old, 'blur', 'Late'), false);
  await tick();assert.equal(h.state().rename.receipt, fresh);assert.equal(h.state().rename.draft, 'Flow 1');assert.equal(h.calls.finish.length, 0);h.state().disconnect();
});
