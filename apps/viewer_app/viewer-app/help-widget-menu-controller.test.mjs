import test from 'node:test';
import assert from 'node:assert/strict';
import { createHelpWidgetMenuController } from './help-widget-menu-controller.js';

function harness(state = {}) {
  const calls = []; let connected;
  const controller = createHelpWidgetMenuController({
    state,
    closeContextMenu: () => calls.push('context'),
    closeZoomMenu: options => calls.push(['zoom', options]),
    closePrototypeViewMenu: () => calls.push('prototype'),
    closeProfileMenu: () => calls.push('profile'),
    closeSidebarMainMenu: () => calls.push('sidebar'),
    closeSidebarProjectMenu: () => calls.push('project'),
    closeActiveDesignFlyouts: () => calls.push('design'),
    openKeyboardShortcutsPanel: options => calls.push(['shortcuts', options]),
    flashToolHint: (message, duration) => calls.push(['hint', message, duration]),
    editorUi: { connectHelpMenu: engine => { connected = engine; }, closeHelpMenu: options => calls.push(['close-help', options]) },
  });
  return { controller, engine: connected, calls, state };
}
test('Help connects one explicit engine boundary without issuing commands during connection', () => {
  const h = harness();
  assert.deepEqual(Object.keys(h.engine).sort(), ['closeOtherMenus', 'openKeyboardShortcuts', 'showHint']);
  assert.deepEqual(h.calls, []);
  assert.deepEqual(Object.keys(h.controller), ['closeHelpWidgetMenu']);
});
test('peer dismissal preserves zoom restoration and only closes active design flyouts', () => {
  const h = harness();
  h.engine.closeOtherMenus();
  assert.deepEqual(h.calls, ['context', ['zoom', { restoreInput: true }], 'prototype', 'profile', 'sidebar', 'project']);
  h.calls.length = 0; h.state.activeColorEditor = { nodeId: 'selected' }; h.engine.closeOtherMenus();
  assert.equal(h.calls.at(-1), 'design');
  h.state.activeColorEditor = null; h.state.activeDesignMenu = { menuId: 'layout' }; h.calls.length = 0; h.engine.closeOtherMenus();
  assert.equal(h.calls.at(-1), 'design');
});
test('drawer commands preserve requested tab and focus without new drawer state', () => {
  const h = harness();
  h.engine.openKeyboardShortcuts({ tabId: 'essential', focus: 'tab' });
  h.engine.openKeyboardShortcuts({ tabId: 'layout', focus: 'picker' });
  h.engine.showHint('Existing support feedback', 1800);
  h.controller.closeHelpWidgetMenu({ focusTrigger: true });
  assert.deepEqual(h.calls, [
    ['shortcuts', { tabId: 'essential', focus: 'tab' }], ['shortcuts', { tabId: 'layout', focus: 'picker' }],
    ['hint', 'Existing support feedback', 1800], ['close-help', { focusTrigger: true }],
  ]);
  assert.equal('helpWidgetMenuOpen' in h.state, false);
});
test('missing React bridge remains inert for suppressed player editor controls', () => {
  const controller = createHelpWidgetMenuController({ state: {}, editorUi: null });
  assert.doesNotThrow(() => controller.closeHelpWidgetMenu({ focusTrigger: true }));
});
