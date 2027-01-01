import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { createInspectorFramePresetsReactAdapter } from './viewer-app/inspector-frame-presets-react-adapter.js';
import { viewerFunctionSource } from './viewer-app/viewer-function-test-support.mjs';
import { FRAME_PRESET_GROUPS, DEFAULT_FRAME_PRESET_PANEL_GROUP_ID } from './viewer-app/inspector-options-data.js';

const { outputFiles } = await build({ stdin: { contents: "export * from './src/features/inspector-frame-presets/store';",
  resolveDir: fileURLToPath(new URL('.', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm' });
const { createInspectorFramePresetsStore } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
function fixture() {
  const scope = { scopeKey: 'file:actor', pageId: 'page-a', selectionKey: 'selected', routeKey: 'frame', generation: 1, available: true, editable: true };
  const groups = Object.freeze(['phone', 'desktop'].map(id => Object.freeze({ id, title: id, items: Object.freeze([
    Object.freeze({ key: id, label: id, width: 402, height: 874 }),
  ]), ...(id === 'desktop' ? { banner: Object.freeze({ icon: 'sites', title: 'Sites', message: 'Feedback', cta: 'Try' }) } : {}) })));
  const anchor = {}, writes = [], errors = [], feedback = [];
  let beforeInsert = null, duringInsert = null;
  const engine = createInspectorFramePresetsReactAdapter({ context: () => ({ ...scope }), groups, defaultGroup: 'phone',
    ownsAnchor: value => value === anchor,
    insert(key, guard) { beforeInsert?.(); if (!guard()) return false; writes.push({ key, pageId: scope.pageId });
      duringInsert?.(); scope.available = false; return true; },
    companion(group, guard) { if (!guard()) return false; feedback.push(group); return true; },
  });
  const store = createInspectorFramePresetsStore(error => errors.push(error)); store.getState().connect(engine);
  return { scope, groups, anchor, writes, errors, feedback, engine, store,
    token: () => store.getState().token, beforeInsert: callback => { beforeInsert = callback; }, duringInsert: callback => { duringInsert = callback; } };
}

test('Frame disclosure and banner session are typed UI state with no canonical document/history writes', () => {
  const h = fixture(), token = h.token();
  assert.equal(h.store.getState().expanded, 'phone');
  assert.equal(h.store.getState().toggle(token, 'desktop'), true); assert.equal(h.store.getState().expanded, 'desktop');
  assert.equal(h.store.getState().toggle(token, 'desktop'), true); assert.equal(h.store.getState().expanded, '');
  assert.equal(h.store.getState().toggle(token, 'unknown'), false);
  assert.equal(h.store.getState().dismiss(token), true); assert.equal(h.store.getState().dismissed, true);
  assert.deepEqual(h.writes, []); assert.deepEqual(h.errors, []);
  assert.deepEqual(Object.keys(h.store.getState().snapshot).sort(), ['defaultGroup', 'editable', 'groups', 'scopeKey']);
  assert.throws(() => { h.store.getState().snapshot.groups[0].items[0].width = 1; }, TypeError);
});
test('an accepted native Frame creation can retire its tool route without becoming a false UI command', () => {
  const h = fixture(), token = h.token();
  assert.equal(h.store.getState().command(token, { kind: 'insert', key: 'phone' }, h.anchor), true);
  assert.deepEqual(h.writes, [{ key: 'phone', pageId: 'page-a' }]);
  assert.equal(h.store.getState().token, null); assert.equal(h.engine.isCurrent(token), false);
  h.scope.available = true; h.store.getState().publish(); assert.notEqual(h.token(), token);
  assert.equal(h.store.getState().command(token, { kind: 'insert', key: 'phone' }, h.anchor), false);
});
test('document, page, selection, tool, capability and generation ABA retire an observed Frame offer permanently', () => {
  for (const field of ['scopeKey', 'pageId', 'selectionKey', 'routeKey', 'generation', 'editable', 'available']) {
    const h = fixture(), token = h.token(), old = h.scope[field];
    h.scope[field] = typeof old === 'boolean' ? !old : typeof old === 'number' ? old + 1 : 'other';
    assert.equal(h.engine.isCurrent(token), false, field); h.scope[field] = old;
    assert.equal(h.engine.isCurrent(token), false, `${field} ABA`);
    assert.equal(h.store.getState().command(token, { kind: 'insert', key: 'phone' }, h.anchor), false);
    assert.deepEqual(h.writes, []); h.store.getState().publish(); assert.notEqual(h.token(), token);
  }
});
test('unknown presets, foreign anchors and retired source intents cannot enter the native insert owner', () => {
  const h = fixture(), token = h.token();
  assert.equal(h.store.getState().command(token, { kind: 'insert', key: 'unknown' }, h.anchor), false);
  assert.equal(h.store.getState().command(token, { kind: 'insert', key: 'phone' }, {}), false);
  h.beforeInsert(() => { h.scope.pageId = 'page-b'; });
  assert.equal(h.store.getState().command(token, { kind: 'insert', key: 'phone' }, h.anchor), false);
  assert.deepEqual(h.writes, []);
});
test('readonly Frame inspection keeps disclosure and companion feedback while rejecting insertion', () => {
  const h = fixture(); h.scope.editable = false; h.store.getState().publish(); const token = h.token();
  assert.equal(h.store.getState().toggle(token, 'desktop'), true);
  assert.equal(h.store.getState().command(token, { kind: 'companion', groupId: 'desktop' }, h.anchor), true);
  assert.equal(h.store.getState().command(token, { kind: 'companion', groupId: 'phone' }, h.anchor), false);
  assert.equal(h.store.getState().command(token, { kind: 'insert', key: 'phone' }, h.anchor), false);
  assert.deepEqual(h.feedback, ['desktop']); assert.deepEqual(h.writes, []);
});
test('synchronous insert callbacks cannot reenter a second command or revoke acknowledged creation on publication', () => {
  const h = fixture(), token = h.token();
  h.duringInsert(() => {
    h.store.getState().publish();
    assert.equal(h.store.getState().command(token, { kind: 'insert', key: 'desktop' }, h.anchor), false);
    assert.equal(h.store.getState().toggle(token, 'desktop'), false);
  });
  assert.equal(h.store.getState().command(token, { kind: 'insert', key: 'phone' }, h.anchor), true);
  assert.equal(h.writes.length, 1); assert.deepEqual(h.errors, []);
});
test('Frame UI session survives tool/Page retirement but resets for an actor/file successor or cold connection', () => {
  const h = fixture(); h.store.getState().toggle(h.token(), 'desktop'); h.store.getState().dismiss(h.token());
  h.scope.available = false; h.store.getState().publish(); h.scope.pageId = 'page-b'; h.scope.available = true; h.store.getState().publish();
  assert.equal(h.store.getState().expanded, 'desktop'); assert.equal(h.store.getState().dismissed, true);
  h.scope.scopeKey = 'other-file:actor'; h.store.getState().publish();
  assert.equal(h.store.getState().expanded, 'phone'); assert.equal(h.store.getState().dismissed, false);
  h.store.getState().toggle(h.token(), 'desktop'); h.store.getState().connect(h.engine);
  assert.equal(h.store.getState().expanded, 'phone');
});

test('actual installed Frame factory projects the shared catalog and fences native insertion after draft preparation', () => {
  const source = readFileSync(new URL('./viewer-app.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /function (?:renderDesignFramePresetBrowser|renderFramePresetBannerMarkup)\(/);
  assert.doesNotMatch(source, /framePresetPanelOpenSection|framePresetPanelDismissedBanners/);
  assert.doesNotMatch(readFileSync(new URL('./state/create-state.js', import.meta.url), 'utf8'),
    /framePresetPanelOpenSection|framePresetPanelDismissedBanners/);
  const page = { id: 'page' }, anchor = { isConnected: true }, store = createInspectorFramePresetsStore();
  const writes = [], drafts = [], errors = [];
  let editable = true, actor = 0, revokeDuringDraft = false;
  const identities = new WeakMap(); let identity = 0;
  const env = { FRAME_PRESET_GROUPS, DEFAULT_FRAME_PRESET_PANEL_GROUP_ID, createInspectorFramePresetsReactAdapter,
    nativeInspectorFramePresets: null, inspectorFramePresetsReady: true, inspectorFramePresetsAttached: true,
    state: { selectedId: 'original', selectedLayerTreeIds: ['original'], activeLocalObjectId: null,
      activeToolbarMode: 'design', activeTool: 'frame', activeFrameTool: 'frame' },
    versionHistory: { open: false }, prototypePlayerSurface: false, currentPage: () => page,
    fileHeaderContextKey: () => 'file', viewerSessionAllowsMutation: () => editable,
    inspectorUiValue: () => ({ tab: 'design' }),
    designPencilToolPanelIsActive: () => false,
    contextMenuIdentity(value) { if (!identities.has(value)) identities.set(value, ++identity); return identities.get(value); },
    window: { FigmaViewerComments: { service: { getScopeEpoch: () => actor } },
      FigmigEditorUI: { connectInspectorFramePresets(engine) { store.getState().connect(engine); } } },
    document: { getElementById: () => ({ contains: value => value === anchor }) },
    el: { sceneStage: { getBoundingClientRect: () => ({ width: 500, height: 800 }) } },
    preferredFramePresetInsertRect: (_page, _stage, width, height) => ({ x: 10, y: 20, width, height }),
    nativeDocumentNodeFromDraft(draft) { drafts.push(draft); if (revokeDuringDraft) editable = false;
      return { id: 'created', type: 'FRAME', pageId: draft.pageId, width: draft.endX - draft.startX, height: draft.endY - draft.startY }; },
    nextFramePresetNodeName: label => label + ' - 1', insertNativeDocumentNode(node, options) { writes.push({ node, options }); return node; },
    structuralMutationFinalize() {}, setFramePresetCreatedCamera() {}, renderSidebarPanel() {},
    nodeById: new Map(), setActiveTool(tool) { env.state.activeTool = tool; }, flashToolHint: value => errors.push(value),
  };
  for (const name of ['designFramePresetToolPanelIsActive', 'getInspectorFramePresetsContext', 'createNativeInspectorFramePresets', 'framePresetEntryForKey', 'insertFramePreset'])
    env[name] = Function('env', `with(env){return (${viewerFunctionSource(source, name)});}`)(env);
  env.createNativeInspectorFramePresets(); const token = store.getState().token;
  const renderPanel = Function('env', `with(env){return (${viewerFunctionSource(source, 'renderDesignPanel')});}`)(env);
  assert.equal(renderPanel(null, page), '<div class="design-panel design-panel--frame-presets"><div data-inspector-react-slot="frame-presets" style="display:contents"></div></div>');
  assert.equal(store.getState().snapshot.groups.length, 9);
  assert.equal(store.getState().snapshot.groups.reduce((sum, group) => sum + group.items.length, 0), 69);
  assert.equal(store.getState().snapshot.groups[0].items[0].width, 402);
  assert.notEqual(store.getState().snapshot.groups[0], FRAME_PRESET_GROUPS[0]);
  revokeDuringDraft = true;
  assert.equal(store.getState().command(token, { kind: 'insert', key: 'iphone-17' }, anchor), false);
  assert.equal(drafts.length, 1); assert.deepEqual(writes, []);
  editable = true; revokeDuringDraft = false; store.getState().publish();
  assert.equal(store.getState().command(token, { kind: 'insert', key: 'iphone-17' }, anchor), false);
  const current = store.getState().token;
  assert.equal(store.getState().command(current, { kind: 'insert', key: 'iphone-17' }, anchor), true);
  assert.deepEqual(writes, [{ node: { id: 'created', type: 'FRAME', pageId: 'page', width: 402, height: 874, name: 'iPhone 17 - 1' }, options: { historyLabel: 'create frame preset' } }]);
  assert.equal(store.getState().token, null); assert.deepEqual(errors, []);
  env.state.activeTool = 'frame'; store.getState().publish(); const captured = store.getState().token; actor++;
  assert.equal(store.getState().command(captured, { kind: 'insert', key: 'iphone-17' }, anchor), false);
  assert.equal(writes.length, 1);
});
