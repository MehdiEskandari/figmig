import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { createVectorToolbeltReactAdapter } from './viewer-app/vector-toolbelt-react-adapter.js';
import { createVectorToolbeltTransaction } from './viewer-app/vector-toolbelt-transaction.js';
const {outputFiles} = await build({stdin: {contents: `export {createVectorToolbeltStore,vectorToolbeltStore} from './src/features/vector-toolbelt/store';export {vectorToolbeltKey} from './src/features/vector-toolbelt/policy';export {VectorToolbelts} from './src/components/organisms/VectorToolbelts';export {VectorOffsetControls} from './src/components/molecules/VectorOffsetControls';export {VectorSimplifyControls} from './src/components/molecules/VectorSimplifyControls';export {VectorToolbeltActions} from './src/components/molecules/VectorToolbeltActions';export {renderToStaticMarkup} from 'react-dom/server';export {createElement} from 'react';`, resolveDir: fileURLToPath(new URL('.', import.meta.url))}, bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic', banner: {js: `import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});`}});
const {createVectorToolbeltStore, vectorToolbeltStore, vectorToolbeltKey, VectorToolbelts, VectorOffsetControls, VectorSimplifyControls, VectorToolbeltActions, renderToStaticMarkup, createElement} = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
test('failed preparation retires its opening without capturing a native source', () => {
  const store = createVectorToolbeltStore();let captures = 0;const errors = [];
  store.getState().connect({ context: () => ({scopeKey: 'doc', pageId: 'page', ownerKey: 'selection', available: true}),
    beforeOpen() { throw new Error('preparation failed'); }, begin() { captures++;return null; }, read: () => null, preview: () => null,
    confirm: () => false, cancel: () => false, failed: error => errors.push(error.message) });
  assert.equal(store.getState().open('simplify'), false);assert.equal(captures, 0);
  assert.equal(store.getState().active, null);assert.deepEqual(errors, ['preparation failed']);
});
function harness() {
  const body = {isConnected: true}, focus = {activeElement: body, body}, store = createVectorToolbeltStore({focusEnvironment: () => focus});
  let context = {scopeKey: 'doc:actor', pageId: 'a', ownerKey: 'a:epoch1:vector:design', available: true}, node = {id: 'vector', path: 'original'}, invalid = false, previews = 0;
  const calls = [], hooks = {};
  const transaction = createVectorToolbeltTransaction({getContext: () => context, readNode: () => node,
    capture: () => ({node, original: {...node}, geometry: {width: 20, height: 10}, sourcePath: node.path}),
    calculate: (kind, source, controls) => { previews++; hooks.calculate?.(); return invalid ? null : {path: `${source}:${kind}:${controls.value}:${controls.join}`}; },
    makePreview: (original, geometry, result) => ({...original, path: result.path}), writePreview: (id, value) => (node = value),
    publishPreview: () => { store.getState().publish(); hooks.publish?.(); },
    commit: (original, preview, result, kind) => { node = preview; calls.push(['commit', original, preview, kind]); store.getState().publish(); return true; },
    report: (...args) => calls.push(args),
  });
  const adapter = createVectorToolbeltReactAdapter({getContext: () => context, transaction, beforeOpen: () => {calls.push('before'); hooks.before?.();}, onError: error => calls.push(['error', error.message]),
    editorUi: {connectVectorToolbelt: engine => store.getState().connect(engine), publishVectorToolbelt: () => store.getState().publish(), openVectorToolbelt: (...args) => store.getState().open(...args), cancelVectorToolbelt: options => store.getState().cancel(options), confirmVectorToolbelt: () => store.getState().confirm(), readVectorToolbeltSession: () => store.getState().session()}});
  return {store, adapter, transaction, calls, hooks, focus, get context() {return context;}, set context(value) {context = value;}, get node() {return node;}, set node(value) {node = value;}, get previews() {return previews;}, set invalid(value) {invalid = value;}};
}
test('native transaction and typed owner preserve normalized scalar controls without transporting records', () => {
  const h = harness(), s = () => h.store.getState(); assert.equal(h.adapter.open('simplify'), true); assert.equal(s().active.value, 3); assert.equal(s().active.canConfirm, true);
  assert.deepEqual(Object.keys(s().active).sort(), ['canConfirm', 'id', 'join', 'kind', 'range', 'value']);
  s().setValue(-99); assert.equal(s().active.value, -2); assert.equal(Object.isFrozen(s().active.range), true);
  assert.equal(h.adapter.open('offset'), true); assert.equal(s().active.value, 2); assert.equal(s().active.join, 'miter'); assert.match(h.node.path, /^original:offset:/);
  s().setValue(99); assert.equal(s().active.value, 10); s().setJoin('round'); assert.equal(s().active.join, 'round'); assert.match(h.node.path, /:round$/);
});
test('empty numeric drafts do not preview or overwrite the last value and blur restores normalized display', () => {
  const h = harness(), s = () => h.store.getState(); h.adapter.open('offset'); const previews = h.previews;
  s().setNumberDraft(''); assert.equal(s().numberDraft, ''); assert.equal(s().active.value, 2); assert.equal(h.previews, previews);
  s().setNumberDraft('1.237'); assert.equal(s().active.value, 1.24); assert.equal(s().numberDraft, '1.237'); s().publish(); assert.equal(s().numberDraft, '1.237');
  s().settleNumberDraft(); assert.equal(s().numberDraft, '1.24'); s().setValue(0); assert.equal(s().active.value, 0); assert.equal(s().numberDraft, '0');
});
test('an invalid result disables confirmation without losing last preview rollback ownership', () => {
  const h = harness(), s = () => h.store.getState(); h.adapter.open('offset'); h.invalid = true; s().setValue(3);
  assert.equal(s().active.canConfirm, false); assert.equal(s().confirm(), false); assert.equal(h.calls.filter(Array.isArray).length, 0);
  s().cancel({quiet: true, restoreFocus: false}); assert.equal(h.node.path, 'original'); assert.equal(s().active, null); assert.equal(s().focus, null);
});
test('own preview publication remains open and own final commit closes exactly once with its accepted record', () => {
  const h = harness(), s = () => h.store.getState(); h.adapter.open('offset'); s().setValue(4); const expected = {...h.node};
  assert.equal(h.adapter.confirm(), true); assert.equal(s().active, null); assert.equal(h.adapter.confirm(), false);
  assert.deepEqual(h.calls.filter(value => Array.isArray(value) && value[0] === 'commit'), [['commit', {id: 'vector', path: 'original'}, expected, 'offset']]);
  assert.equal(s().focus.target, 'return');
});
test('native scope retirement rolls back only its owned preview and closes scalar drafts without stale focus', () => {
  for (const change of ['page', 'ABA', 'permission', 'record']) {
    const h = harness(), s = () => h.store.getState(); h.adapter.open('offset'); s().setNumberDraft('4'); const preview = h.node;
    if (change === 'record') h.node = {...h.node, path: 'newer edit'};
    else h.context = {...h.context, ...(change === 'page' ? {pageId: 'b'} : change === 'ABA' ? {ownerKey: 'a:epoch2:vector:design'} : {available: false})};
    s().publish(); assert.equal(s().active, null); assert.equal(s().numberDraft, ''); assert.equal(s().focus, null);
    if (change === 'record') assert.equal(h.node.path, 'newer edit'); else if (change === 'permission') assert.equal(h.node, preview); else assert.equal(h.node.path, 'original');
  }
});
test('older synchronous calculation cannot overwrite a reentrantly opened newer session', () => {
  const h = harness(), s = () => h.store.getState(); h.adapter.open('simplify'); let nested = false;
  h.hooks.calculate = () => {if (!nested) {nested = true; s().open('offset');}};
  s().setValue(-2); assert.equal(s().active.kind, 'offset'); assert.equal(s().active.value, 2); assert.match(h.node.path, /^original:offset:2:/);
});
test('disconnect restores owned preview once; unavailable publication does no projection or repeated UI work', () => {
  const h = harness(), s = () => h.store.getState(); h.adapter.open('offset'); s().disconnect(); assert.equal(h.node.path, 'original'); assert.equal(s().ready, false); assert.equal(s().open('simplify'), false);
  const disabled = harness(); disabled.context = {...disabled.context, available: false}; disabled.store.getState().publish(); let publications = 0; disabled.store.subscribe(() => publications++);
  for (let i = 0; i < 100; i++) disabled.store.getState().publish(); assert.equal(publications, 0); assert.equal(disabled.previews, 0); assert.equal(disabled.adapter.open('offset'), false);
});
test('scheduled input/return focus respects intervening focus and outside cancellation schedules none', () => {
  const h = harness(), s = () => h.store.getState(), trigger = {isConnected: true}, external = {isConnected: true}; h.focus.activeElement = trigger;
  s().open('offset', {returnFocus: trigger}); const initial = s().focus; assert.equal(s().canApplyFocus(initial.id), true); h.focus.activeElement = external; assert.equal(s().canApplyFocus(initial.id), false);
  s().cancel({quiet: true, restoreFocus: false}); assert.equal(s().focus, null); s().open('offset'); s().confirm(); const returning = s().focus; h.focus.activeElement = h.focus.body; assert.equal(s().canApplyFocus(returning.id), true);
  h.focus.activeElement = trigger; assert.equal(s().canApplyFocus(returning.id), false); s().consumeFocus(returning.id); assert.equal(s().focus, null);
});
test('focused controls keep native input keys but cannot leak canvas commands; Cancel Enter remains native', () => {
  const calls = [], commands = {cancel: () => calls.push('cancel'), confirm: () => calls.push('confirm')};
  const key = (key, extra = {}, button = false) => vectorToolbeltKey({key, stopPropagation: () => calls.push('stop'), preventDefault: () => calls.push('prevent'), ...extra}, button, commands);
  for (const value of ['ArrowLeft', 'ArrowRight', 'Delete', ' ', 'Tab']) key(value);
  key('c', {metaKey: true}); assert.deepEqual(calls, Array(6).fill('stop')); calls.length = 0;
  key('Enter'); key('Escape'); assert.deepEqual(calls, ['stop', 'prevent', 'confirm', 'stop', 'prevent', 'cancel']); calls.length = 0;
  key('Enter', {}, true); key('Enter', {shiftKey: true}); key('Enter', {nativeEvent: {isComposing: true}}); assert.deepEqual(calls, ['stop', 'stop', 'stop']);
});
test('real Atomic callbacks deliver numeric, empty draft, join and cancellation commands directly', () => {
  const calls = [], active = {id: 1, kind: 'offset', range: {min: -5, max: 10, step: .01}, value: 2, join: 'miter', canConfirm: true};
  const offset = VectorOffsetControls({active, numberDraft: '', onNumber: value => calls.push(['number', value]), onSettle: () => calls.push('settle'), onValue: value => calls.push(['value', value]), onJoin: value => calls.push(['join', value])});
  const group = offset.props.children[2].props.children; group[0].props.onChange({target: {value: ''}}); group[0].props.onBlur(); group[1].props.onChange({target: {value: '0'}});
  offset.props.children[3].props.children[1][1].props.children[0].props.onChange();
  const simplify = VectorSimplifyControls({value: 3, onValue: value => calls.push(['threshold', value])}); simplify.props.children[2].props.onChange({target: {value: '-2'}});
  const actions = VectorToolbeltActions({kind: 'offset', canConfirm: false, onCancel: () => calls.push('cancel'), onConfirm: () => calls.push('apply')}); actions.props.children[0].props.onClick(); assert.equal(actions.props.children[1].props.disabled, true);
  assert.deepEqual(calls, [['number', ''], 'settle', ['value', 0], ['join', 'round'], ['threshold', -2], 'cancel']);
});
test('Atomic SSR preserves two original styled roots and semantic native controls without modal trapping', () => {
  const h = harness(); vectorToolbeltStore.getInitialState = vectorToolbeltStore.getState;
  // Connect this actual singleton through the same scalar engine contract.
  vectorToolbeltStore.getState().connect({context: () => h.context, beforeOpen() {}, begin: (...args) => h.transaction.begin(...args), read: id => h.transaction.read(id), preview: (...args) => h.transaction.preview(...args), cancel: (...args) => h.transaction.cancel(...args), confirm: (...args) => h.transaction.confirm(...args)});
  vectorToolbeltStore.getState().open('simplify'); const simple = renderToStaticMarkup(createElement(VectorToolbelts));
  assert.equal((simple.match(/data-editor-vector-toolbelt="react"/g) || []).length, 2); assert.match(simple, /role="toolbar" aria-label="Simplify vector"/); assert.match(simple, /min="-2" max="3" step="0.1"/); assert.doesNotMatch(simple, /aria-modal|role="dialog"|dangerouslySetInnerHTML/);
  vectorToolbeltStore.getState().open('offset'); vectorToolbeltStore.getState().setJoin('round'); const offset = renderToStaticMarkup(createElement(VectorToolbelts));
  assert.match(offset, /id="vector-offset-toolbelt-root" data-editor-vector-toolbelt="react"><div/); assert.match(offset, /aria-label="Amount"/); const roundInput = offset.match(/<input[^>]+aria-label="Round"[^>]+>/)?.[0] || ''; assert.match(roundInput, /value="round"/); assert.match(roundInput, /checked=""/); assert.equal((offset.match(/name="vector-offset-join"/g) || []).length, 2); vectorToolbeltStore.getState().disconnect();
});
test('adapter rejects missing bridge and revalidates stale commands before native calculation', () => {
  assert.throws(() => createVectorToolbeltReactAdapter({editorUi: {}}), /could not load/);
  const h = harness(), s = () => h.store.getState(); h.adapter.open('offset'); const before = h.previews; h.context = {...h.context, available: false}; s().setValue(3); assert.equal(h.previews, before); assert.equal(s().active, null);
});

test('a newer open from an initial publication keeps its own defaults instead of receiving the older initial preview', () => {
  const h = harness(), s = () => h.store.getState(); let opened = false;
  const unsubscribe = h.store.subscribe(value => { if (!opened && value.active?.kind === 'simplify') { opened = true; s().open('offset'); } });
  assert.equal(s().open('simplify'), false); assert.equal(s().active.kind, 'offset'); assert.equal(s().active.value, 2); assert.match(h.node.path, /^original:offset:2:/); unsubscribe();
});
test('closing an already closed toolbar does not invalidate or republish its completed focus request', () => {
  const h = harness(), s = () => h.store.getState(); s().open('offset'); s().confirm(); const focus = s().focus; let publications = 0; const unsubscribe = h.store.subscribe(() => publications++);
  assert.equal(s().cancel(), false); assert.equal(s().focus, focus); assert.equal(publications, 0); unsubscribe();
});
