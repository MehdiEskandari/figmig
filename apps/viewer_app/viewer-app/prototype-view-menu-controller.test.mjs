import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createElement, renderToStaticMarkup, InspectorFrameToolbar } from '../inspector-frame-test-support.mjs';
import { createPrototypeViewMenuController } from './prototype-view-menu-controller.js';
function harness() {
  const state = { prototypeViewMode: 'present' }, calls = []; let engine;
  const controller = createPrototypeViewMenuController({ state,
    closeProfileMenu: () => calls.push('profile'), closeZoomMenu: options => calls.push(['zoom', options]),
    presentPrototypeEditorSelection: () => { calls.push('present'); return true; },
    previewPrototypeEditorSelection: focus => { calls.push(['preview', focus]); return true; },
    editorUi: { connectPrototypeLaunch: value => { engine = value; }, publishPrototypeLaunch: () => calls.push('publish'), closePrototypeLaunch: options => calls.push(['close', options]) },
  });
  return { calls, state, engine, controller };
}
test('adapter snapshots the engine playback mode and delegates peer shutdown and menu publication', () => {
  const h = harness(); assert.equal(h.engine.snapshot(), 'present');
  h.state.prototypeViewMode = 'preview'; assert.equal(h.engine.snapshot(), 'preview');
  h.engine.closeOtherMenus(); h.controller.renderPrototypeViewMenu(); h.controller.closePrototypeViewMenu({ focusTrigger: true });
  assert.deepEqual(h.calls, ['profile', ['zoom', { restoreInput: true }], 'publish', ['close', { focusTrigger: true }]]);
});
test('Preview uses the existing inline session with the trigger return focus, Present dispatches synchronously', () => {
  const h = harness(), trigger = { id: 'trigger' };
  assert.equal(h.engine.launch('preview', trigger), true); assert.equal(h.state.prototypeViewMode, 'preview');
  assert.deepEqual(h.calls, [['preview', trigger]]);
  assert.equal(h.engine.launch('present', trigger), true); assert.equal(h.state.prototypeViewMode, 'present'); assert.equal(h.calls.at(-1), 'present');
});
test('engine contains no migrated transient menu state or duplicate DOM event owner', () => {
  const viewer = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
  const state = readFileSync(new URL('../state/create-state.js', import.meta.url), 'utf8');
  const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(viewer, /el\.present(?:Primary|Trigger|Menu)|togglePrototypeViewMenu|handlePrototypeViewMenuKeydown/);
  assert.doesNotMatch(state, /prototypeViewMenuOpen/); assert.match(state, /prototypeViewMode: 'present'/);
  const chrome = renderToStaticMarkup(createElement(InspectorFrameToolbar));
  assert.match(chrome, /class="inspector-present-menu-anchor" id="editor-prototype-launch-root"/);
  assert.equal((chrome.match(/id="editor-prototype-launch-root"/g) || []).length, 1);
  assert.doesNotMatch(index, /id="editor-prototype-launch-root"/);
  assert.doesNotMatch(index, /id="inspector-present-primary"|data-prototype-view-mode=/);
});
