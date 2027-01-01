import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
const result = await build({ stdin: { contents: `export {createPaintEditorStore} from './store';export {createPaintEditorHostBridge} from './host-bridge';`,
  resolveDir: new URL('./src/features/paint-editor/', import.meta.url).pathname, loader: 'ts' }, bundle: true, write: false, platform: 'node', format: 'esm' });
const { createPaintEditorStore, createPaintEditorHostBridge } = await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].contents).toString('base64')}`);
const target = { collection: 'drawColor', index: 0 };
const snapshot = { target, metrics: { width: 240 } };
function harness() {
  const store = createPaintEditorStore();let sequence = 0;
  const live = new Set();
  const engine = { open: () => { const token = String(++sequence);live.add(token);return token; },
    isCurrent: token => live.has(token), read: () => snapshot, close: token => live.delete(token) };
  store.getState().connect(engine);
  return { store, bridge: createPaintEditorHostBridge(store), engine };
}
function trigger(left, top) { return { isConnected: true, getBoundingClientRect: () => ({ left, top, width: 24, height: 24 }) }; }

test('Draw placement and focus use the actual entrance before the synchronous host publication', () => {
  const { store, bridge } = harness(), anchor = trigger(600, 800);let observed = false;
  store.subscribe(state => {
    if (!state.snapshot) return;
    observed = true;assert.equal(bridge.ports.returnFocus(state.editorToken), anchor);
    assert.deepEqual(bridge.ports.placement(state.editorToken, snapshot, { width: 1400, height: 900 }), { left: 492, top: 348 });
  });
  assert.equal(bridge.open(target, anchor), true);assert.equal(observed, true);
  assert.equal('element' in store.getState(), false);
  const token = store.getState().editorToken;store.getState().close();
  assert.equal(bridge.ports.returnFocus(token), anchor, 'A normal close may restore the captured trigger');
});

test('a replacement picker cannot restore the previous trigger, including a detached toolbar node', () => {
  const { store, bridge } = harness(), first = trigger(100, 700), second = trigger(900, 700);
  bridge.open(target, first);const previous = store.getState().editorToken;
  bridge.open(target, second);const current = store.getState().editorToken;
  assert.equal(bridge.ports.returnFocus(previous), null);assert.equal(bridge.ports.returnFocus(current), second);
  second.isConnected = false;assert.equal(bridge.ports.returnFocus(current), null);
  assert.equal(bridge.open(target, second), false);assert.equal(store.getState().editorToken, current);
  bridge.dispose();assert.equal(bridge.ports.returnFocus(current), null);
});

test('removed Pencil rows restore only their captured current-scope fallback outside UI state', () => {
  const { store, bridge } = harness(), anchor = trigger(600, 300), fallback = trigger(800, 100);let current = true;
  assert.equal(bridge.open({ collection: 'designPencilStrokes', index: 2 }, anchor,
    { returnFocus: () => current ? fallback : null }), true);
  const token = store.getState().editorToken;anchor.isConnected = false;store.getState().close();
  assert.equal(bridge.ports.returnFocus(token), fallback);
  assert.equal('returnFocus' in store.getState(), false);
  current = false;assert.equal(bridge.ports.returnFocus(token), null);bridge.dispose();
});
