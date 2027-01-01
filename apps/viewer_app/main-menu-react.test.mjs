import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { SIDEBAR_MAIN_SUBMENUS, SIDEBAR_MAIN_NESTED_SUBMENUS } from './viewer-app/menu-data.js';
const bundle = await build({ entryPoints: [fileURLToPath(new URL('./src/features/main-menu/store.ts', import.meta.url)), fileURLToPath(new URL('./src/features/main-menu/placement.ts', import.meta.url))], bundle: true, write: false, platform: 'node', format: 'esm', outdir: 'out' });
const modules = await Promise.all(bundle.outputFiles.map(file => import(`data:text/javascript;base64,${Buffer.from(file.contents).toString('base64')}`)));
const { createMainMenuStore, mainMenuEntries } = modules.find(module => module.createMainMenuStore);
const { mainMenuPlacement } = modules.find(module => module.mainMenuPlacement);
function harness() {
  const calls = [], store = createMainMenuStore();
  let snapshot = structuredClone({ submenus: SIDEBAR_MAIN_SUBMENUS, nestedSubmenus: SIDEBAR_MAIN_NESTED_SUBMENUS });
  let visibility = ['header', 'left-rail'];
  const engine = { snapshot: () => structuredClone(snapshot), resolveAnchor: preferred => visibility.includes(preferred) ? preferred : visibility[0] || null, closeOtherMenus: () => calls.push('close-peers'), dispatch: command => calls.push(['dispatch', command]) };
  store.getState().connect(engine);
  const state = () => store.getState();
  const index = (level, label) => mainMenuEntries(state(), level).findIndex(item => item !== 'separator' && (item.label === label || item.action === label || item.childMenu === label));
  return { store, state, calls, engine, index, snapshot: () => snapshot, replace: next => { snapshot = next; }, visibility: next => { visibility = next; } };
}
test('unready menu refuses opening, navigation and dispatch', () => {
  const store = createMainMenuStore(); store.getState().openMenu(); store.getState().toggle(); store.getState().activate('main', 0);
  assert.equal(store.getState().ready, false); assert.equal(store.getState().open, false); assert.equal(store.getState().focus.sequence, 0);
});
test('opening closes peers, uses a visible anchor and focuses the first root action', () => {
  const h = harness(); h.visibility(['left-rail']); h.state().openMenu('header');
  assert.deepEqual(h.calls, ['close-peers']); assert.equal(h.state().anchor, 'left-rail'); assert.equal(h.state().focused.main, 0); assert.equal(h.state().focus.target, 'main');
  h.state().toggle('left-rail'); assert.equal(h.state().open, false);
  h.visibility([]); h.state().toggle(); assert.equal(h.state().open, false); assert.equal(h.calls.length, 1);
});
test('keyboard wraps and Home/End skip disabled items and separators', () => {
  const h = harness(); h.state().openMenu(); h.state().enter('main', h.index('main', 'plugins'));
  assert.equal(h.state().focused.submenu, h.index('submenu', 'Saved plugins'));
  h.state().navigate('submenu', 'End'); assert.equal(h.state().focused.submenu, h.index('submenu', 'Manage plugins…'));
  h.state().navigate('submenu', 'ArrowDown'); assert.equal(h.state().focused.submenu, h.index('submenu', 'Saved plugins'));
  h.state().navigate('submenu', 'ArrowUp'); assert.equal(h.state().focused.submenu, h.index('submenu', 'Manage plugins…'));
  h.state().navigate('submenu', 'Home'); assert.equal(h.state().focused.submenu, h.index('submenu', 'Saved plugins'));
  assert.deepEqual(h.calls, ['close-peers']);
});
test('right enters nested menu and left returns to its parent without reopening children on focus', () => {
  const h = harness(); h.state().openMenu(); const file = h.index('main', 'file');
  h.state().focusItem('main', file); h.state().enter('main', file);
  const child = h.index('submenu', 'file.new'); h.state().focusItem('submenu', child); h.state().enter('submenu', child);
  assert.equal(h.state().nested, 'file.new'); assert.equal(h.state().focus.target, 'nested'); assert.equal(h.state().focused.nested, 0);
  h.state().back('nested'); h.state().focusItem('submenu', child);
  assert.equal(h.state().nested, ''); assert.equal(h.state().submenu, 'file'); assert.equal(h.state().focus.target, 'submenu');
  h.state().back('submenu'); h.state().focusItem('main', file);
  assert.equal(h.state().submenu, ''); assert.equal(h.state().nested, ''); assert.equal(h.state().focus.target, 'main');
});
test('hover opens descendants without stealing focus; switching branches retires the previous child', () => {
  const h = harness(); h.state().openMenu(); const focus = h.state().focus;
  h.state().hover('main', h.index('main', 'file')); h.state().hover('submenu', h.index('submenu', 'file.new'));
  assert.equal(h.state().nested, 'file.new'); assert.equal(h.state().focus, focus);
  h.state().hover('main', h.index('main', 'view')); assert.equal(h.state().submenu, 'view'); assert.equal(h.state().nested, '');
  h.state().hover('main', h.index('main', 'quick-actions')); assert.equal(h.state().submenu, '');
});
test('submenu keyboard activation opens and focuses children; leaf dispatch stays synchronous', () => {
  const h = harness(); h.state().openMenu(); h.state().enter('main', h.index('main', 'file'));
  h.state().activate('submenu', h.index('submenu', 'file.new')); assert.equal(h.state().open, true); assert.equal(h.state().nested, 'file.new');
  h.state().activate('nested', h.index('nested', 'FigJam'));
  assert.equal(h.state().open, false); assert.deepEqual(h.calls.at(-1), ['dispatch', { scope: 'item', action: '', label: 'FigJam' }]);
  h.state().openMenu(); h.state().enter('main', h.index('main', 'file'));
  h.state().activate('submenu', h.index('submenu', 'file.save-local-copy'));
  assert.deepEqual(h.calls.at(-1), ['dispatch', { scope: 'item', action: 'file.save-local-copy', label: 'Save local copy…' }]);
});
test('main actions carry their explicit scope and never bypass command dispatch', () => {
  const h = harness(); h.state().openMenu(); h.state().activate('main', h.index('main', 'back-to-files'));
  assert.equal(h.state().open, false); assert.deepEqual(h.calls.at(-1), ['dispatch', { scope: 'main', action: 'back-to-files', label: 'Back to files' }]);
});
test('click rechecks current engine eligibility before issuing a command', () => {
  const h = harness(); h.state().openMenu(); h.state().enter('main', h.index('main', 'edit')); const undo = h.index('submenu', 'history.undo');
  h.snapshot().submenus.edit.items[undo].disabled = true;
  h.state().activate('submenu', undo);
  assert.equal(h.state().open, true); assert.deepEqual(h.calls, ['close-peers']);
  h.snapshot().submenus.edit.items[undo].disabled = false;
  h.state().activate('submenu', undo); assert.equal(h.state().open, false); assert.equal(h.calls.at(-1)[1].action, 'history.undo');
});
test('publication updates checkmarks in an already open submenu, without dispatching edits', () => {
  const h = harness(); h.state().openMenu(); h.state().enter('main', h.index('main', 'view'));
  const item = h.snapshot().submenus.view.items.find(item => item.action === 'view.toggle-pixel-grid'); item.checked = true;
  h.state().publish(); assert.equal(mainMenuEntries(h.state(), 'submenu').find(item => item.action === 'view.toggle-pixel-grid').checked, true);
  assert.equal(h.state().submenu, 'view'); assert.deepEqual(h.calls, ['close-peers']);
});
test('unchanged publication is render-free; hidden anchors close and removed menu branches retire', () => {
  const h = harness(); let updates = 0, snapshots = 0; h.store.subscribe(() => updates++);
  const readSnapshot = h.engine.snapshot; h.engine.snapshot = () => { snapshots++; return readSnapshot(); };
  for (let i = 0; i < 40; i++) h.state().publish(); assert.equal(updates, 0); assert.equal(snapshots, 0, 'closed canvas updates never re-evaluate selection capabilities');
  h.state().openMenu(); h.state().enter('main', h.index('main', 'view')); h.state().enter('submenu', h.index('submenu', 'view.outline'));
  delete h.snapshot().nestedSubmenus['view.outline']; h.state().publish(); assert.equal(h.state().nested, '');
  delete h.snapshot().submenus.view; h.state().publish(); assert.equal(h.state().submenu, '');
  h.visibility(['left-rail']); h.state().publish(); assert.equal(h.state().anchor, 'left-rail');
  h.visibility([]); h.state().publish(); assert.equal(h.state().open, false);
});
test('closing resets the whole path and requests trigger focus only when requested', () => {
  const h = harness(); h.state().openMenu(); h.state().enter('main', h.index('main', 'file')); h.state().enter('submenu', h.index('submenu', 'file.new'));
  const focus = h.state().focus; h.state().close(); assert.equal(h.state().submenu, ''); assert.equal(h.state().nested, ''); assert.equal(h.state().focus, focus);
  h.state().close({ focusTrigger: true }); assert.equal(h.state().focus.target, 'trigger');
  const sequence = h.state().focus.sequence; h.state().activate('main', 0); assert.equal(h.state().focus.sequence, sequence); assert.deepEqual(h.calls, ['close-peers']);
});
test('new editor sessions retire old menus and command owners', () => {
  const h = harness(), next = harness(); h.state().openMenu(); h.state().connect(next.engine);
  assert.equal(h.state().open, false); assert.equal(h.state().focus.sequence, 0);
  h.state().openMenu(); h.state().activate('main', h.index('main', 'quick-actions'));
  assert.deepEqual(h.calls, ['close-peers']); assert.equal(next.calls.at(-1)[1].action, 'quick-actions');
});
test('placement preserves root gaps and flips/clamps child panels at viewport edges', () => {
  const anchor = { left: 30, right: 60, top: 20, bottom: 44 }, panel = { width: 200, height: 400 }, viewport = { width: 1000, height: 800 };
  assert.deepEqual(mainMenuPlacement(anchor, panel, viewport, 16), { left: 30, top: 60 });
  assert.deepEqual(mainMenuPlacement(anchor, panel, viewport, 5), { left: 30, top: 49 });
  assert.deepEqual(mainMenuPlacement({ left: 800, right: 900, top: 720, bottom: 744 }, panel, viewport, 4, true), { left: 596, top: 392 });
  assert.deepEqual(mainMenuPlacement(anchor, { width: 2000, height: 2000 }, viewport, 4, true), { left: 8, top: 8 });
});
