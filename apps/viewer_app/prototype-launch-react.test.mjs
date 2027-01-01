import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const { outputFiles } = await build({ entryPoints: [fileURLToPath(new URL('./src/features/prototype-launch/store.ts', import.meta.url))], bundle: true, write: false, platform: 'node', format: 'esm' });
const { createPrototypeLaunchStore } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
function harness(mode = 'present') {
  const calls = [], store = createPrototypeLaunchStore(); let succeeds = true;
  const engine = { snapshot: () => mode, closeOtherMenus: () => calls.push('close-peers'), launch: (next, focus) => { mode = next; calls.push(['launch', next, focus]); return succeeds; } };
  store.getState().connect(engine);
  return { store, state: () => store.getState(), calls, engine, setMode: next => { mode = next; }, fail: () => { succeeds = false; } };
}
test('unready controls do not open or issue playback commands', () => {
  const store = createPrototypeLaunchStore(); store.getState().toggle();
  assert.equal(store.getState().open, false); assert.equal(store.getState().launch('present', null), false);
});
test('opening uses engine mode, closes peers, and navigation never changes checked playback mode', () => {
  const h = harness('preview'); h.state().toggle();
  assert.deepEqual(h.calls, ['close-peers']); assert.equal(h.state().focused, 'preview'); assert.equal(h.state().focus.target, 'item');
  h.state().navigate('ArrowDown'); assert.equal(h.state().focused, 'present');
  h.state().navigate('ArrowUp'); assert.equal(h.state().focused, 'preview');
  h.state().navigate('Home'); assert.equal(h.state().focused, 'present');
  h.state().navigate('End'); assert.equal(h.state().focused, 'preview');
  assert.equal(h.state().mode, 'preview'); assert.deepEqual(h.calls, ['close-peers']);
  h.state().close({ focusTrigger: true }); assert.equal(h.state().open, false); assert.equal(h.state().focus.target, 'trigger');
});
test('launch dispatch is synchronous and primary Present overrides a previous Preview selection', () => {
  const h = harness('preview'), returnFocus = { id: 'trigger' }; h.state().toggle();
  assert.equal(h.state().launch('present', returnFocus), true);
  assert.deepEqual(h.calls, ['close-peers', ['launch', 'present', returnFocus]]);
  assert.equal(h.state().mode, 'present'); assert.equal(h.state().open, false);
});
test('failed launch restores the trigger; successful inline launch keeps engine-owned focus', () => {
  const h = harness(); h.state().toggle(); const before = h.state().focus;
  h.state().launch('preview', null); assert.equal(h.state().focus, before);
  h.fail(); h.state().toggle(); h.state().launch('preview', null); assert.equal(h.state().focus.target, 'trigger');
});
test('unchanged playback publication does not render; replacement sessions close stale menus', () => {
  const h = harness(); let count = 0; h.store.subscribe(() => count++);
  for (let i = 0; i < 100; i++) h.state().publish(); assert.equal(count, 0);
  h.setMode('preview'); h.state().publish(); assert.equal(count, 1);
  const next = harness(); h.state().toggle(); h.state().connect(next.engine);
  assert.equal(h.state().open, false); assert.equal(h.state().mode, 'present');
  h.state().launch('preview', null); assert.deepEqual(next.calls, [['launch', 'preview', null]]);
});
