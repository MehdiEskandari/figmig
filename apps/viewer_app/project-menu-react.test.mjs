import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const { outputFiles } = await build({ entryPoints: [fileURLToPath(new URL('./src/features/project-menu/store.ts', import.meta.url)), fileURLToPath(new URL('./src/features/project-menu/placement.ts', import.meta.url))], bundle: true, write: false, platform: 'node', format: 'esm', outdir: 'out' });
const modules = await Promise.all(outputFiles.map(file => import(`data:text/javascript;base64,${Buffer.from(file.contents).toString('base64')}`)));
const { createProjectMenuStore, projectMenuEntries } = modules.find(module => module.createProjectMenuStore);
const { projectMenuPlacement } = modules.find(module => module.projectMenuPlacement);
function harness(overrides = {}) {
  let snapshot = { documentKey: 'doc:one', historyOpen: false, starred: false, colorProfile: 'srgb', renaming: false, fileActionsRestricted: false, activeBranchId: '', activeBranchServerOwned: false, hasBranches: false, ...overrides }, visible = true;
  const store = createProjectMenuStore(), calls = [];
  const engine = { snapshot: () => snapshot, isTriggerVisible: () => visible, closeOtherMenus: () => calls.push('close-peers'), dispatch: action => calls.push(action) };
  store.getState().connect(engine);
  return { store, state: () => store.getState(), engine, calls, snapshot: () => snapshot, replace: next => { snapshot = next; }, visibility: next => { visible = next; } };
}
test('unready project menu never opens or dispatches commands', () => {
  const store = createProjectMenuStore(); store.getState().openMenu(); store.getState().toggle(); store.getState().activate('main', 'rename-file');
  assert.equal(store.getState().open, false); assert.equal(store.getState().ready, false);
});
test('pointer open preserves panel focus; keyboard open picks first or last enabled item', () => {
  const h = harness(); h.state().openMenu(); assert.equal(h.state().focus.target, 'panel'); assert.equal(h.state().focused.main, '');
  h.state().close(); h.state().openMenu('first'); assert.equal(h.state().focused.main, 'show-version-history');
  h.state().close(); h.state().openMenu('last'); assert.equal(h.state().focused.main, 'move-to-trash');
  h.visibility(false); h.state().publish(); assert.equal(h.state().open, false); h.state().openMenu(); assert.equal(h.state().open, false);
});
test('root keyboard navigation skips disabled and hidden branch rows and wraps', () => {
  const h = harness(); h.state().openMenu('first'); h.state().navigate('main', 'ArrowDown'); assert.equal(h.state().focused.main, 'export-file-png-1x');
  h.state().navigate('main', 'End'); assert.equal(h.state().focused.main, 'move-to-trash');
  h.state().navigate('main', 'ArrowDown'); assert.equal(h.state().focused.main, 'show-version-history');
  h.state().navigate('main', 'ArrowUp'); assert.equal(h.state().focused.main, 'move-to-trash');
  h.state().focusItem('main', 'add-to-sidebar'); h.state().navigate('main', 'ArrowDown'); assert.equal(h.state().focused.main, 'create-branch');
});
test('submenu keyboard lifecycle returns to parent without reopening on focus', () => {
  const h = harness(); h.state().openMenu(); h.state().focusItem('main', 'file-color-profile'); h.state().enter('file-color-profile');
  assert.equal(h.state().focused.submenu, 'color-profile-srgb'); h.state().navigate('submenu', 'ArrowUp'); assert.equal(h.state().focused.submenu, 'color-profile-display-p3');
  h.state().back(); h.state().focusItem('main', 'file-color-profile'); assert.equal(h.state().submenu, ''); assert.equal(h.state().focus.target, 'main');
  h.state().enter('add-to-sidebar'); h.state().navigate('submenu', 'End'); assert.equal(h.state().focused.submenu, 'add-starred');
  h.state().close({ focusTrigger: true }); assert.equal(h.state().submenu, ''); assert.equal(h.state().focus.target, 'trigger');
});
test('hover changes child menus without stealing focus and ordinary rows close them', () => {
  const h = harness(); h.state().openMenu(); const focus = h.state().focus;
  h.state().hover('add-to-sidebar'); assert.equal(h.state().submenu, 'add-to-sidebar'); assert.equal(h.state().focus, focus);
  h.state().hover('file-color-profile'); assert.equal(h.state().submenu, 'file-color-profile');
  h.state().hover('rename-file'); assert.equal(h.state().submenu, '');
});
test('activation rechecks branch visibility before dispatch and closes synchronously', () => {
  const h = harness(); h.state().openMenu(); h.state().activate('main', 'update-from-main'); h.state().activate('main', 'publish-library');
  assert.deepEqual(h.calls, ['close-peers']); assert.equal(h.state().open, true);
  let openDuringDispatch = true; h.engine.dispatch = action => { openDuringDispatch = h.state().open; h.calls.push(action); };
  h.state().activate('main', 'export-file-png-3x'); assert.equal(openDuringDispatch, false); assert.equal(h.calls.at(-1), 'export-file-png-3x');
  h.state().activate('main', 'rename-file'); assert.equal(h.calls.at(-1), 'export-file-png-3x');
});
test('persisted color/star commands are typed but never optimistically duplicate engine state', () => {
  const h = harness(); h.state().openMenu(); h.state().enter('file-color-profile'); h.state().activate('submenu', 'color-profile-display-p3');
  assert.equal(h.calls.at(-1), 'color-profile-display-p3'); assert.equal(h.state().snapshot.colorProfile, 'srgb');
  h.snapshot().colorProfile = 'display-p3'; h.state().publish(); h.state().openMenu(); h.state().enter('file-color-profile');
  assert.deepEqual(projectMenuEntries(h.state(), 'submenu').map(item => item.checked), [false, true]);
  h.state().enter('add-to-sidebar'); h.state().activate('submenu', 'add-starred'); assert.equal(h.calls.at(-1), 'add-starred'); assert.equal(h.state().snapshot.starred, false);
});
test('branch variants and version-history labels update from engine snapshots', () => {
  const h = harness({ activeBranchId: 'branch:a', activeBranchServerOwned: true, hasBranches: true, historyOpen: true });
  const row = id => projectMenuEntries(h.state(), 'main').find(item => item.id === id);
  assert.equal(row('create-branch').hidden, true); assert.equal(row('return-to-main').hidden, false); assert.equal(row('update-from-main').hidden, false);
  assert.equal(row('rename-file').label, 'Rename branch'); assert.equal(row('move-to-trash').label, 'Archive branch'); assert.equal(row('show-version-history').label, 'Hide version history');
  h.snapshot().activeBranchServerOwned = false; h.state().publish(); assert.equal(row('update-from-main').hidden, true);
});
test('document and branch replacement retire open UI and fence the initiating stale command', () => {
  for (const field of ['documentKey', 'activeBranchId']) {
    const h = harness(); h.state().openMenu(); h.state().enter('file-color-profile'); h.snapshot()[field] = 'replacement';
    h.state().activate('submenu', 'color-profile-display-p3'); assert.equal(h.state().open, false); assert.equal(h.state().submenu, ''); assert.deepEqual(h.calls, ['close-peers']);
  }
});
test('rename ingress closes menus while rename visibility updates even when closed', () => {
  const h = harness(); h.state().openMenu(); h.snapshot().renaming = true; h.state().publish(); assert.equal(h.state().open, false);
  h.state().openMenu(); assert.equal(h.state().open, false);
  h.snapshot().renaming = false; h.state().publish(); assert.equal(h.state().snapshot.renaming, false);
  h.state().openMenu(); assert.equal(h.state().open, true);
});
test('existing public/read-only file-action restrictions also own keyboard eligibility', () => {
  const h = harness({ fileActionsRestricted: true }); h.state().openMenu('last'); assert.equal(h.state().focused.main, 'rename-file');
  h.state().activate('main', 'move-file'); h.state().activate('main', 'move-to-trash'); assert.deepEqual(h.calls, ['close-peers']);
});
test('snapshot is an immutable normalized copy and unchanged publication does not rerender', () => {
  const h = harness({ colorProfile: 'invalid', starred: 1, activeBranchId: 42 });
  assert.equal(h.state().snapshot.colorProfile, 'srgb'); assert.equal(h.state().snapshot.starred, false); assert.equal(h.state().snapshot.activeBranchId, '42');
  assert.equal(Object.isFrozen(h.state().snapshot), true); h.snapshot().starred = true; assert.equal(h.state().snapshot.starred, false);
  h.state().publish(); let changes = 0; h.store.subscribe(() => changes++); for (let i = 0; i < 20; i++) h.state().publish(); assert.equal(changes, 0);
});
test('reconnect retires stale UI and uses only the replacement engine after reopening', () => {
  const h = harness(), next = harness(); h.state().openMenu(); h.state().connect(next.engine);
  h.state().activate('main', 'rename-file'); assert.deepEqual(next.calls, []); assert.equal(h.state().focus.sequence, 0);
  h.state().openMenu(); h.state().activate('main', 'rename-file'); assert.deepEqual(next.calls, ['close-peers', 'rename-file']);
});
test('placement retains project gaps, flips children and clamps short viewports', () => {
  const anchor = { left: 30, right: 60, top: 20, bottom: 44 }, panel = { width: 223, height: 400 }, viewport = { width: 1000, height: 800 };
  assert.deepEqual(projectMenuPlacement(anchor, panel, viewport), { left: 30, top: 48 });
  assert.deepEqual(projectMenuPlacement(anchor, panel, viewport, true), { left: 61, top: 16 });
  assert.deepEqual(projectMenuPlacement({ left: 800, right: 900, top: 720, bottom: 744 }, panel, viewport, true), { left: 576, top: 392 });
  assert.deepEqual(projectMenuPlacement(anchor, { width: 2000, height: 2000 }, viewport, true), { left: 8, top: 8 });
});
