import assert from 'node:assert/strict';
import test from 'node:test';
import { createSidebarProjectMenuUtils } from './sidebar-project-menu-utils.js';
function harness() {
  const calls = [], state = { activeColorEditor: null, activeDesignMenu: null }, el = { sidebarTitleMenuTrigger: { offsetParent: {} } };
  let engine, snapshot = { documentKey: 'doc:a', starred: false, colorProfile: 'srgb', renaming: false, historyOpen: false, activeBranchId: '', activeBranchServerOwned: false, hasBranches: false, fileActionsRestricted: false };
  const ui = {
    connectProjectMenu: next => { engine = next; }, publishProjectMenu: () => calls.push('publish'), closeProjectMenu: options => calls.push(['close', options]),
  };
  const api = createSidebarProjectMenuUtils({ state, el, getProjectMenuSnapshot: () => snapshot, runSidebarProjectMenuAction: action => calls.push(['command', action]), closeSidebarMainMenu: () => calls.push('main'), closeContextMenu: () => calls.push('context'), closeZoomMenu: options => calls.push(['zoom', options]), closePrototypeViewMenu: () => calls.push('prototype'), closeProfileMenu: () => calls.push('profile'), closeActiveDesignFlyouts: () => calls.push('flyouts'), editorUi: ui });
  return { calls, state, el, engine, api, replace: next => { snapshot = next; } };
}
test('adapter supplies current snapshots and trigger visibility without owning DOM or state', () => {
  const h = harness(); assert.equal(h.engine.snapshot().documentKey, 'doc:a'); assert.equal(h.engine.isTriggerVisible(), true);
  h.el.sidebarTitleMenuTrigger.offsetParent = null; assert.equal(h.engine.isTriggerVisible(), false);
  h.replace({ documentKey: 'doc:b', colorProfile: 'display-p3' }); assert.equal(h.engine.snapshot().documentKey, 'doc:b');
  assert.equal('sidebarProjectMenuOpen' in h.state, false);
});
test('opening closes existing peers and active design flyouts with established options', () => {
  const h = harness(); h.engine.closeOtherMenus(); assert.deepEqual(h.calls, ['main', 'context', ['zoom', { restoreInput: true }], 'prototype', 'profile']);
  h.state.activeDesignMenu = {}; h.engine.closeOtherMenus(); assert.equal(h.calls.at(-1), 'flyouts');
});
test('commands stay synchronous and engine render/close helpers publish only to React', () => {
  const h = harness(); h.engine.dispatch('export-file-png-3x'); h.engine.dispatch('color-profile-display-p3'); h.engine.dispatch('add-starred');
  h.api.renderSidebarProjectMenu(); h.api.closeSidebarProjectMenu({ focusTrigger: true });
  assert.deepEqual(h.calls, [['command', 'export-file-png-3x'], ['command', 'color-profile-display-p3'], ['command', 'add-starred'], 'publish', ['close', { focusTrigger: true }]]);
});
test('missing frontend bridge fails instead of leaving a partially working native menu', () => {
  assert.throws(() => createSidebarProjectMenuUtils({ state: {}, el: {}, editorUi: null }), /Editor interface could not load/);
});
