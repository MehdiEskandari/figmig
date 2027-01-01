import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const { outputFiles } = await build({ entryPoints: [fileURLToPath(new URL('./src/features/view-options/store.ts', import.meta.url))], bundle: true, write: false, platform: 'node', format: 'esm' });
const { createViewOptionsStore, parseZoomDraft } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
function harness(percent = 100) {
  const calls = [], snapshot = { percent, pixelPreview: 'disabled', toggles: {} };
  const engine = {
    snapshot: () => snapshot,
    closeOtherMenus: () => calls.push('close-peers'),
    setPercent: value => { calls.push(['percent', value]); snapshot.percent = Math.max(2, Math.min(25600, value)); },
    zoom: action => { calls.push(['zoom', action]); snapshot.percent = 50; },
    toggle: key => { calls.push(['toggle', key]); snapshot.toggles[key] = !snapshot.toggles[key]; },
    preview: mode => { calls.push(['preview', mode]); snapshot.pixelPreview = mode; },
  };
  const store = createViewOptionsStore(); store.getState().connect(engine);
  return { store, state: () => store.getState(), calls, snapshot, engine };
}
test('unchanged presentation snapshots do not notify subscribers on camera pan frames', () => {
  const h = harness(125); let updates = 0; h.store.subscribe(() => updates++);
  const before = h.state().snapshot;
  for (let frame = 0; frame < 100; frame++) h.state().publish();
  assert.equal(updates, 0); assert.equal(h.state().snapshot, before);
  h.snapshot.percent = 126; h.state().publish(); assert.equal(updates, 1);
  assert.equal(h.state().draft, '126%');
});
test('snapshots cannot mutate published state behind Zustand', () => {
  const h = harness(125); h.snapshot.toggles.rulers = true;
  assert.equal(h.state().snapshot.toggles.rulers, undefined);
  h.state().publish(); assert.equal(h.state().snapshot.toggles.rulers, true);
});
test('opening closes peer menus, restores authoritative percent and requests input focus', () => {
  const h = harness(125); h.state().edit('unfinished'); h.state().toggleMenu();
  assert.deepEqual(h.calls, ['close-peers']); assert.equal(h.state().draft, '125%');
  assert.equal(h.state().focus.target, 'input'); assert.equal(h.state().open, true);
  h.state().showSubmenu('outlines'); h.state().close({ focusTrigger: true });
  assert.equal(h.state().submenu, ''); assert.equal(h.state().open, false); assert.equal(h.state().focus.target, 'trigger');
});
test('a camera update preserves an active draft and closing discards it', () => {
  const h = harness(); h.state().toggleMenu(); h.state().setEditing(true); h.state().edit('12');
  h.snapshot.percent = 150; h.state().publish(); assert.equal(h.state().draft, '12');
  h.state().close(); assert.equal(h.state().draft, '150%'); assert.equal(h.state().editing, false);
});
test('invalid zoom inputs never execute a camera command; decimals are accepted and the engine owns clamping', () => {
  const h = harness(125); h.state().toggleMenu();
  for (const invalid of ['', ' ', '12abc', '1e3', '1%%', 'Infinity', 'NaN', '1.2.3']) {
    h.state().edit(invalid); assert.equal(h.state().commit(), false); assert.equal(h.state().draft, '125%'); assert.equal(h.state().open, true);
  }
  assert.deepEqual(h.calls, ['close-peers']);
  assert.equal(parseZoomDraft(' 12.5 % '), 12.5);
  assert.equal(parseZoomDraft('.5'), .5);
  h.state().edit('0%'); assert.equal(h.state().commit(), true);
  assert.equal(h.state().snapshot.percent, 2); assert.equal(h.state().open, false);
  assert.equal(h.state().focus.target, 'trigger');
  assert.deepEqual(h.calls.at(-1), ['percent', 0]);
});
test('toggles and preview keep their menu open while zoom commands close it', () => {
  const h = harness(); h.state().toggleMenu(); h.state().showSubmenu('outlines');
  h.state().toggle('show-outlines'); assert.equal(h.state().snapshot.toggles['show-outlines'], true); assert.equal(h.state().submenu, 'outlines');
  h.state().preview('2x'); assert.equal(h.state().snapshot.pixelPreview, '2x'); assert.equal(h.state().open, true);
  h.state().zoom('zoom-fit'); assert.equal(h.state().snapshot.percent, 50); assert.equal(h.state().open, false);
  assert.equal(h.state().focus.target, 'trigger');
  assert.deepEqual(h.calls.slice(1), [['toggle', 'show-outlines'], ['preview', '2x'], ['zoom', 'zoom-fit']]);
});
test('replacement editor sessions close drafts and route later commands only to the new engine', () => {
  const h = harness(), next = harness(33); h.state().toggleMenu(); h.state().setEditing(true); h.state().edit('999');
  h.state().connect(next.engine); assert.equal(h.state().open, false); assert.equal(h.state().draft, '33%');
  h.state().toggle('rulers'); assert.deepEqual(next.calls, [['toggle', 'rulers']]); assert.deepEqual(h.calls, ['close-peers']);
});
test('unconnected controls cannot create open menu state or invoke engine commands', () => {
  const store = createViewOptionsStore(); store.getState().toggleMenu(); store.getState().showSubmenu('outlines');
  assert.equal(store.getState().ready, false); assert.equal(store.getState().open, false); assert.equal(store.getState().submenu, '');
  assert.equal(store.getState().commit(), false);
});
