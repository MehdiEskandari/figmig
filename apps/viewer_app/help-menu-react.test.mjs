import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const { outputFiles } = await build({ entryPoints: [fileURLToPath(new URL('./src/features/help-menu/store.ts', import.meta.url))], bundle: true, write: false, platform: 'node', format: 'esm' });
const { createHelpMenuStore } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
function harness() {
  const calls = [], store = createHelpMenuStore();
  const engine = {
    closeOtherMenus: () => calls.push('close-peers'),
    openKeyboardShortcuts: options => calls.push(['shortcuts', options, store.getState().open]),
    showHint: (message, duration) => calls.push(['hint', message, duration, store.getState().open]),
  };
  store.getState().connect(engine);
  return { store, state: () => store.getState(), calls, engine };
}
test('unready Help cannot open or execute an engine command', () => {
  const store = createHelpMenuStore();
  store.getState().openMenu({ focus: 'first' }); store.getState().toggle(); store.getState().runAction('keyboard-shortcuts');
  assert.equal(store.getState().open, false); assert.equal(store.getState().ready, false); assert.equal(store.getState().focus.sequence, 0);
});
test('pointer opening closes competing menus without moving keyboard focus', () => {
  const h = harness(); h.state().toggle();
  assert.deepEqual(h.calls, ['close-peers']); assert.equal(h.state().open, true);
  assert.equal(h.state().focused, null); assert.equal(h.state().focus.sequence, 0);
  h.state().toggle(); assert.equal(h.state().open, false); assert.deepEqual(h.calls, ['close-peers']);
});
test('arrow entry and wrapping skip separators and focus all twelve actionable rows', () => {
  const h = harness(); h.state().openMenu({ focus: 'first' });
  assert.equal(h.state().focused, 0); assert.equal(h.state().focus.target, 'item');
  h.state().navigate('ArrowUp'); assert.equal(h.state().focused, 11);
  h.state().navigate('ArrowDown'); assert.equal(h.state().focused, 0);
  h.state().navigate('End'); assert.equal(h.state().focused, 11);
  h.state().navigate('Home'); assert.equal(h.state().focused, 0);
  h.state().openMenu({ focus: 'last' }); assert.equal(h.state().focused, 11);
  assert.equal(h.state().focus.sequence, 6);
});
test('navigation from a pointer-open menu selects the correct boundary and ignores invalid focus', () => {
  const h = harness(); h.state().openMenu(); h.state().navigate('ArrowUp'); assert.equal(h.state().focused, 11);
  h.state().openMenu(); h.state().navigate('ArrowDown'); assert.equal(h.state().focused, 0);
  h.state().focusItem(8); assert.equal(h.state().focused, 8);
  for (const index of [-1, 12, NaN, 1.5]) h.state().focusItem(index);
  assert.equal(h.state().focused, 8);
  h.state().close(); const before = h.state(); h.state().navigate('Home'); h.state().focusItem(0); assert.equal(h.state(), before);
});
test('Escape focus restoration is explicit; outside and link close never steal focus', () => {
  const h = harness(); h.state().openMenu({ focus: 'last' }); const before = h.state().focus;
  h.state().close(); assert.equal(h.state().focus, before);
  h.state().openMenu(); h.state().close({ focusTrigger: true });
  assert.equal(h.state().focus.target, 'trigger'); assert.equal(h.state().focus.sequence, before.sequence + 1);
  const closed = h.state(); h.state().close(); assert.equal(h.state(), closed);
});
test('shortcuts actions close synchronously and retain drawer-owned focus', () => {
  const h = harness(); h.state().openMenu({ focus: 'last' }); const before = h.state().focus;
  h.state().runAction('keyboard-shortcuts'); assert.equal(h.state().focus, before);
  assert.deepEqual(h.calls.at(-1), ['shortcuts', { tabId: 'essential', focus: 'tab' }, false]);
  h.state().runAction('keyboard-shortcuts'); assert.equal(h.calls.length, 2);
  h.state().openMenu(); h.state().runAction('change-keyboard-layout');
  assert.deepEqual(h.calls.at(-1), ['shortcuts', { tabId: 'layout', focus: 'picker' }, false]);
});
test('read-only help actions preserve existing honest feedback; unknown actions are inert', () => {
  const h = harness();
  for (const action of ['contact-support', 'report-abuse', 'change-language']) {
    h.state().openMenu(); h.state().runAction(action);
    const [, message, duration, open] = h.calls.at(-1);
    assert.match(message, action === 'change-language' ? /English/ : /administrator/); assert.equal(duration, 1800); assert.equal(open, false);
  }
  h.state().openMenu(); const before = h.state(), calls = h.calls.length;
  h.state().runAction('unknown'); assert.equal(h.state(), before); assert.equal(h.calls.length, calls);
});
test('reconnection and disposal retire old menu commands without scheduling focus', () => {
  const h = harness(), next = harness(); h.state().openMenu({ focus: 'last' });
  h.state().connect(next.engine); assert.equal(h.state().open, false); assert.equal(h.state().focused, null);
  h.state().openMenu(); h.state().runAction('keyboard-shortcuts');
  assert.deepEqual(h.calls, ['close-peers']); assert.equal(next.calls[1][0], 'shortcuts');
  h.state().disconnect(); h.state().openMenu(); h.state().runAction('keyboard-shortcuts');
  assert.equal(h.state().ready, false); assert.equal(h.state().open, false); assert.equal(next.calls.length, 2);
});
