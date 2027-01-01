import assert from 'node:assert/strict';
import test from 'node:test';
import { createSidebarMainMenuUtils } from './sidebar-main-menu-utils.js';
import { SIDEBAR_MAIN_SUBMENUS, SIDEBAR_MAIN_NESTED_SUBMENUS, SIDEBAR_MAIN_MENU_HINTS } from './menu-data.js';
function harness() {
  const state = { pageId: 'first', showPixelGrid: true, showAnnotations: false, snapToGeometry: false, snapToObjects: true, snapToPixelGrid: false, showDimensionsOnObjects: true };
  const calls = []; let engine, selected = null, undo = false, redo = true, vector = false;
  const el = { sidebarLeftRailMainMenuTrigger: { offsetParent: {} }, sidebarMainMenuTrigger: { offsetParent: null } };
  const api = createSidebarMainMenuUtils({
    state, el, SIDEBAR_MAIN_SUBMENUS, SIDEBAR_MAIN_NESTED_SUBMENUS, SIDEBAR_MAIN_MENU_HINTS,
    canArrangeSelectionMode: mode => mode === 'bring-forward', canApplyBooleanOperation: operation => operation === 'union',
    canJoinVectorSelection: () => vector, canDeleteAndHealVectorSelection: () => vector, canSplitVectorSelection: () => vector, canSimplifyVectorSelection: () => vector, canOffsetVectorSelection: () => vector,
    canPasteOverSelection: () => !!selected, canUndoHistory: () => undo, canRedoHistory: () => redo,
    userVisiblePages: () => [{ id: 'first' }, { id: 'last' }], selectedNode: () => selected,
    closeContextMenu: () => calls.push('context'), closeZoomMenu: options => calls.push(['zoom', options]), closePrototypeViewMenu: () => calls.push('prototype'), closeProfileMenu: () => calls.push('profile'), closeSidebarProjectMenu: () => calls.push('project'), closeActiveDesignFlyouts: () => calls.push('flyouts'),
    runSidebarMainItemAction: action => calls.push(['run', action]), flashToolHint: (...args) => calls.push(['hint', ...args]), navigateToFiles: () => calls.push('files'),
    editorUi: { connectMainMenu: next => { engine = next; }, publishMainMenu: () => calls.push('publish'), closeMainMenu: options => calls.push(['close', options]) },
  });
  const item = action => Object.values({ ...engine.snapshot().submenus, ...engine.snapshot().nestedSubmenus }).flatMap(menu => menu.items).find(item => item.action === action);
  return { state, calls, engine, api, item, el, select: next => { selected = next; }, history: (u, r) => { undo = u; redo = r; }, vector: next => { vector = next; } };
}
test('checked values are snapshots of engine preferences, not a second writable owner', () => {
  const h = harness();
  for (const [action, checked] of [['view.toggle-pixel-grid', true], ['view.toggle-annotations', false], ['preferences.toggle-snap-geometry', false], ['preferences.toggle-snap-objects', true], ['preferences.toggle-snap-pixel-grid', false], ['preferences.toggle-show-dimensions', true]]) assert.equal(h.item(action).checked, checked);
  h.state.showPixelGrid = false; assert.equal(h.item('view.toggle-pixel-grid').checked, false);
  const snapshot = h.engine.snapshot(); snapshot.submenus.view.items.find(item => item.action === 'view.toggle-pixel-grid').checked = true;
  assert.equal(h.item('view.toggle-pixel-grid').checked, false);
  assert.notEqual(snapshot.submenus.view.items, SIDEBAR_MAIN_SUBMENUS.view.items);
});
test('history, selection, pages, arrangement, Boolean and vector eligibility refresh from the engine', () => {
  const h = harness();
  assert.equal(h.item('history.undo').disabled, true); assert.equal(h.item('history.redo').disabled, false);
  h.history(true, false); assert.equal(h.item('history.undo').disabled, false); assert.equal(h.item('history.redo').disabled, true);
  assert.equal(h.item('view.zoom-selection').disabled, true); assert.equal(h.item('clipboard.paste-over-selection').disabled, true);
  h.select({ id: 'shape' }); assert.equal(h.item('view.zoom-selection').disabled, false); assert.equal(h.item('clipboard.paste-over-selection').disabled, false);
  assert.equal(h.item('view.previous-page').disabled, true); assert.equal(h.item('view.next-page').disabled, false);
  h.state.pageId = 'last'; assert.equal(h.item('view.previous-page').disabled, false); assert.equal(h.item('view.next-page').disabled, true);
  assert.equal(h.item('arrange.bring-forward').disabled, false); assert.equal(h.item('arrange.send-backward').disabled, true);
  assert.equal(h.item('boolean.union').disabled, false); assert.equal(h.item('boolean.exclude').disabled, true);
  for (const action of ['vector.join-selection', 'vector.smooth-join-selection', 'vector.delete-heal-points', 'vector.split', 'vector.simplify', 'vector.offset']) assert.equal(h.item(action).disabled, true);
  h.vector(true); assert.equal(h.item('vector.offset').disabled, false);
});
test('unsupported static items and checkmarks retain the established menu data', () => {
  const h = harness(), snapshot = h.engine.snapshot();
  assert.equal(snapshot.submenus.text.items[0].disabled, true);
  assert.equal(snapshot.submenus.preferences.items.find(item => item.label === 'Keep tool selected after use').checked, false);
  assert.deepEqual(snapshot.nestedSubmenus['preferences.theme'], SIDEBAR_MAIN_NESTED_SUBMENUS['preferences.theme']);
});
test('anchor fallback follows visibility and exposes no mutable menu state on the engine', () => {
  const h = harness(); assert.equal(h.engine.resolveAnchor('header'), 'left-rail');
  h.el.sidebarMainMenuTrigger.offsetParent = {}; assert.equal(h.engine.resolveAnchor('header'), 'header');
  h.el.sidebarMainMenuTrigger.offsetParent = null; h.el.sidebarLeftRailMainMenuTrigger.offsetParent = null;
  assert.equal(h.engine.resolveAnchor('header'), null);
  assert.equal(Object.keys(h.state).some(key => key.startsWith('sidebarMain')), false);
});
test('open/close/publication adapter retains peer-menu options and only React owns lifecycle', () => {
  const h = harness(); h.engine.closeOtherMenus();
  assert.deepEqual(h.calls, ['context', ['zoom', { restoreInput: true }], 'prototype', 'profile', 'project', 'flyouts']);
  h.api.renderSidebarMainMenu(); h.api.closeSidebarMainMenu({ focusTrigger: true });
  assert.deepEqual(h.calls.slice(-2), ['publish', ['close', { focusTrigger: true }]]);
});
test('commands execute synchronously; unimplemented menu items preserve explanatory hints', () => {
  const h = harness(); h.engine.dispatch({ scope: 'item', action: 'file.save-local-copy', label: 'Save local copy…' });
  h.engine.dispatch({ scope: 'main', action: 'back-to-files', label: 'Back to files' });
  h.engine.dispatch({ scope: 'main', action: 'quick-actions', label: 'Actions…' });
  h.engine.dispatch({ scope: 'item', action: '', label: 'New Design' });
  assert.deepEqual(h.calls, [['run', 'file.save-local-copy'], 'files', ['hint', SIDEBAR_MAIN_MENU_HINTS['quick-actions'], 1600], ['hint', 'New Design is mirrored for parity only right now.', 1600]]);
});
