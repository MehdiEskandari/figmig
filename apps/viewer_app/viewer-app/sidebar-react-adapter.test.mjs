import test from 'node:test';
import assert from 'node:assert/strict';
import { createSidebarReactAdapter } from './sidebar-react-adapter.js';
test('sidebar adapter delegates typed domain and geometry commands without DOM ownership', async () => {
  let engine; const calls = [], snapshot = { scopeKey: 'file' }, ui = { mode: 'file' }, context = { scopeKey: 'file', isCurrent: () => true };
  const editorUi = new Proxy({ connectSidebar: value => { engine = value; } }, { get: (target, key) => target[key] || ((...args) => { calls.push([key, ...args]); return ui; }) });
  const adapter = createSidebarReactAdapter({ editorUi, getSidebarScopeKey: () => 'file', getSidebarSnapshot: () => snapshot, getInitialSidebarUi: () => ui, sidebarUiChanged: previous => calls.push(['changed', previous]), executeSidebarCommand: (command, expected) => { calls.push(['command', command, expected]); return 'new-page'; }, resizeSidebar: (...args) => calls.push(['resize', ...args]), closeOtherMenus: () => calls.push(['close-other']), openSidebarFind: options => calls.push(['find', options]), flashToolHint: message => calls.push(['hint', message]) });
  assert.equal(engine.snapshot(), snapshot); assert.equal(engine.initialUi(), ui); engine.uiChanged(ui);
  assert.equal(await engine.execute({ type: 'create-page' }, context), 'new-page'); engine.resize('width', 400, 'preview', context); engine.openFind(null);
  assert.deepEqual(calls.at(-1), ['find', { returnFocus: null }]); adapter.patchSidebarUi({ query: 'test' }, { notify: false }); assert.deepEqual(calls.at(-1), ['patchSidebarUi', { query: 'test' }, { notify: false }]);
  adapter.beginPageRename('page-a'); assert.deepEqual(calls.at(-1), ['beginPageRename', 'page-a']); adapter.cancelSidebarInteractions(); assert.deepEqual(calls.at(-1), ['cancelSidebarInteractions']);
});
