import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as utils from '../core/utils.js';
import { cloneNodeRecord, documentRecordsEquivalent } from '../core/document-records.js';
import { layoutVariableFieldsForProperty } from '../inspector/layout-variable-binding-utils.js';
import { nodeWithoutTypographyVariableBindings } from '../inspector/typography-variable-binding-utils.js';
import { nodeWithDetachedPaintStyle } from './paint-style-binding-utils.js';
import { nodeWithTypographyMetricValue } from './typography-mutation-utils.js';
import * as textTools from './native-text-tool-utils.js';
import * as childSizing from './auto-layout-child-utils.js';
import { inferLegacyAutoLayoutAlignment } from './auto-layout-alignment-utils.js';
import { computeAutoLayoutReflow } from './auto-layout-reflow-utils.js';
import { createLiveSceneHierarchyView, createSceneHierarchyModel, sceneNodeKey } from './scene-hierarchy-model.js';
import { layerTreeSceneOrderFromPageRoots } from './layer-tree-order-utils.js';
import { prepareAgentImageFills, agentImagePaint } from './agent-image-paint.js';
import { prepareAgentsOperations } from './agents-operation-plan.js';
import { documentRecordReparentedToParent, translatedDocumentDuplicateRecord } from './document-duplicate-placement.js';
import { resizeAffineRecordDimensions } from './multi-selection-transform-utils.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const range = (start, end) => source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)));
const native = [
  'agentsProfessionalPayload', 'agentsProfessionalFinite', 'agentsProfessionalPaint', 'agentsProfessionalEffect',
  'agentsProfessionalCreateNode', 'agentsProfessionalPatchedNode', 'agentsProfessionalPlaceNode', 'applyAgentsProfessionalPlan',
  'normalizeSiblingOrder', 'moveNodeRecord', 'transformWithTranslatedOrigin', 'addNodeToPageIndex', 'withLocalHistorySuppressed',
  'writeBranchRecords', 'nextDocumentNodeName', 'duplicatedDocumentBranchDraftMap', 'rewriteDuplicatedDocumentBranchReferences', 'duplicateNodeBranch', 'deleteNodeBranch',
  'assertAgentsCaptureContext', 'withRealtimeNodeMirrorSuppressed',
  'nodeWithoutLayoutVariableBindings', 'nodeWithDetachedLayoutNumericValue', 'setNodeLayoutSizing',
  'inspectorAutoLayoutParentNode', 'normalizedLayoutSizingMode', 'effectiveLayoutSizingModeForAxis',
  'isHugSizingToken', 'isFillSizingToken', 'importedAutoLayoutAxisMatchesHugSize', 'autoLayoutVisibleChildren',
  'autoLayoutInfo', 'autoLayoutPaintGeometry', 'autoLayoutReflowEntriesForDraft', 'createAutoLayoutReflowHierarchyModel',
  'currentAutoLayoutReflowHierarchyView', 'applyMixedAutoLayoutEntries',
  'textNodeWithInspectorMutationAutoSize', 'textNodeWithTypographyAutoSize', 'nativeDocumentTextResizeMetrics',
  'textContentForNode', 'lineHeightCss', 'letterSpacingCss', 'textFontWeight', 'textFontStyle',
].map(name => viewerFunctionSource(source, name)).join('\n');
const install = Function('env', `with(env) {
  const duplicatedDocumentBranchDrafts = new WeakMap();
  ${range('    const agentsProfessionalOperationTypes = ', '    function agentsProfessionalPayload(')}
  ${native}
  ${range('    window.FigmigAgents = {', '    function publishSidebarSection(')}
  return window.FigmigAgents;
}`);
const matrix = (x, y) => ({ m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y });
const layer = (id, parentId, x = 10) => ({ id, parentId, name: id, type: 'FRAME', pageId: 'page', x, y: 20,
  width: 120, height: 90, opacity: 1, visible: true, absoluteTransform: matrix(x, 20),
  localTransform: matrix(parentId === 'page' ? x : x - 10, parentId === 'page' ? 20 : 0) });

function canvas(empty = false) {
  const page = { id: 'page', type: 'PAGE' };
  const existing = empty ? [] : [layer('frame', 'page'), layer('child', 'frame', 38), layer('sibling', 'page')];
  const nodeById = new Map([page, ...existing].map(node => [node.id, node]));
  const childrenById = new Map(existing.map(node => [node.id, []]));
  for (const node of existing) childrenById.set(node.parentId, [...childrenById.get(node.parentId) || [], node.id]);
  const pageNodeIds = new Map([['page', existing.map(n => n.id)]]);
  const localHistory = { undo: [], redo: ['redo'], suppressRecordDepth: 0 };
  const state = { pageId: page.id, selectedId: empty ? 'page' : 'frame', localObjects: [] };
  const events = [];
  let serial = 0;
  const env = {
    state, localHistory, utils, nodes: existing, nodeById, childrenById, pageNodeIds, pageById: new Map([[page.id, page]]), window: {}, instancesByMasterId: new Map(),
    documentRecordsEquivalent, documentRecordReparentedToParent, translatedDocumentDuplicateRecord, resizeAffineRecordDimensions,
    prepareAgentsOperations, prepareAgentImageFills, agentImagePaint, nodeWithDetachedPaintStyle, roundMetric: utils.roundMetric, nodeEffectivelyLocked: n => n.locked,
    currentPage: () => page, selectedNode: () => nodeById.get(state.selectedId), viewerSessionAllowsMutation: () => true,
    getAgentsContext: () => ({ available: true, pageId: page.id, scopeKey: 'file' }),
    agentsDocumentIdentity: () => ({ fileId: 'file', revision: '1' }), branchingDisplayFileName: () => 'Document',
    prepareInspectorSessionMutation: () => true, createLocalNodeId: () => 'generated-' + ++serial,
    isTextDesignSelection: node => node.type === 'TEXT', isFigmaConnectorNode: () => false,
    normalizedNativeToolGeometryNode: node => node, nodeWithGeneratedRoundedRectPath: node => node,
    ...textTools, ...childSizing, layoutVariableFieldsForProperty, nodeWithoutTypographyVariableBindings, nodeWithTypographyMetricValue,
    cloneNodeRecord, inferLegacyAutoLayoutAlignment, computeAutoLayoutReflow, createLiveSceneHierarchyView, createSceneHierarchyModel,
    sceneNodeKey, layerTreeSceneOrderFromPageRoots, nodeEffectivelyVisible: node => node.visible !== false,
    initialNodeById: new Map(), sceneTextMetricCalibrationCurrent: () => false, sceneFontFamilyCssValue: value => value,
    sceneTextMetricScaleX: () => 1, sceneTextMetricLetterSpacingAdjustmentPx: () => 0,
    sceneDocumentTextMeasureContext: null, applyTextCase: value => value,
    isComponentMasterNode: () => false, defaultPaintForType: type => ({ type }),
    layerTreeSceneIndexForStoredSibling: i => i, layersUi: { changeLayerDisclosure() {} },
    rewriteClipboardNodeReferences: record => record,
    collectBranchNodeIds(id, ids) {
      ids.push(id);
      for (const child of childrenById.get(id) || []) env.collectBranchNodeIds(child, ids);
      return ids;
    },
    pushLocalHistorySnapshot() {
      localHistory.undo.push(structuredClone({ nodeById, childrenById, pageNodeIds }));
      localHistory.redo = [];
    },
    restoreLocalHistorySnapshot(snapshot) {
      for (const [name, map] of Object.entries(snapshot)) {
        env[name].clear();
        for (const [id, value] of map) env[name].set(id, value);
      }
      return true;
    },
    syncNodeRecord(id, node) {
      assert.ok(localHistory.suppressRecordDepth > 0);
      if (node) nodeById.set(id, node); else nodeById.delete(id);
      return true;
    },
    suppressRealtimeNodeMirrorDepth: 0,
    mirrorNodeMutationBatchToRealtime(changes) {
      if (!env.suppressRealtimeNodeMirrorDepth) events.push(['mirror', changes.length]);
    },
    structuralMutationFinalize(id) { state.selectedId = id; events.push(['finalize', id]); },
    settleAgentsRenderedDesign: async () => {},
    captureAgentsVisualReview: async selectionId => ({ selectionId, imageDataUrl: 'data:image/jpeg;base64,abc' }),
    startAgentsChat() {},
  };
  const api = install(env);
  const expectedContext = { selectionId: empty ? '' : 'frame', pageId: 'page' };
  const apply = actions => api.applyOperations(actions, expectedContext, { createOnEmptyPage: empty });
  const execute = actions => api.executeCommand({ type: 'apply_operations', payload: { actions }, expectedContext });
  return { ...env, env, events, apply, execute, api, expectedContext };
}
const patch = (targetId, payload) => ({ type: 'patch_node', targetId, payload: JSON.stringify(payload) });
const create = (ref, parentId) => ({ type: 'create_node', ref, parentId, payload: '{"type":"FRAME","x":32,"y":44}' });

test('MCP validates the entire batch before recording history or changing shared nodes', () => {
  for (const invalid of [
    patch('sibling', { name: 'outside' }), patch('child', { name: 'partial', width: -1 }),
    patch('child', { fills: ['#fff', 'rgb(broken)'] }), patch('child', { effects: [{ type: 'BLUR?' }] }),
    patch('child', { text: 'not text' }), patch('child', { unknown: true }), patch('child', { opacity: null }),
    patch('frame', { name: 'conflict' }), { type: 'patch_node', targetId: 'child', payload: '{' },
    { type: 'delete_node', targetId: 'frame' }, create('new:a', 'page'), create('new:a', 'new:unknown'),
    { type: 'duplicate_node', targetId: 'frame', parentId: 'child', ref: 'new:loop' },
    { type: 'reparent_node', targetId: 'child', parentId: 'sibling' },
  ]) {
    const h = canvas();
    const result = h.apply([patch('frame', { name: 'new title' }), invalid]);
    assert.match(result.error, /Operation 2/);
    assert.deepEqual([result.applied, result.rejected], [0, 2]);
    assert.equal(h.nodeById.get('frame').name, 'frame');
    assert.equal(h.localHistory.undo.length, 0);
    assert.deepEqual(h.localHistory.redo, ['redo']);
    assert.deepEqual(h.events, []);
  }
});

test('one history step and one realtime batch cover subtree translation and resizing', () => {
  const h = canvas();
  const result = h.apply([{ type: 'set_position', x: 100, y: 90 }, { type: 'set_size', width: 410, height: 200 }]);
  assert.equal(result.error, '');
  assert.equal(result.applied, 2);
  assert.deepEqual(h.nodeById.get('frame').absoluteTransform, matrix(100, 90));
  assert.deepEqual(h.nodeById.get('frame').localTransform, matrix(100, 90));
  assert.deepEqual(h.nodeById.get('child').absoluteTransform, matrix(128, 90));
  assert.deepEqual(h.nodeById.get('child').localTransform, matrix(28, 0));
  assert.equal(h.nodeById.get('frame').localWidth, 410);
  assert.equal(h.localHistory.undo.length, 1);
  assert.deepEqual(h.events, [['mirror', 2], ['finalize', 'frame']]);
  h.restoreLocalHistorySnapshot(h.localHistory.undo[0]);
  assert.deepEqual(h.nodeById.get('frame'), layer('frame', 'page'));
  assert.deepEqual(h.nodeById.get('child'), layer('child', 'frame', 38));
});

test('a failed native write restores earlier operations and the previous redo cursor', () => {
  const h = canvas();
  h.env.syncNodeRecord = (id, node) => id !== 'child' && h.syncNodeRecord(id, node);
  const result = h.apply([patch('frame', { name: 'before' }), patch('child', { name: 'fail' })]);
  assert.equal(result.applied, 0);
  assert.match(result.error, /Operation 2/);
  assert.equal(h.nodeById.get('frame').name, 'frame');
  assert.equal(h.localHistory.undo.length, 0);
  assert.deepEqual(h.localHistory.redo, ['redo']);
  assert.deepEqual(h.events, []);
});

test('same-value requests are unchanged and denied or stale selections never write', () => {
  const h = canvas();
  const rename = [{ type: 'rename_selection', value: 'frame' }];
  const result = h.apply(rename);
  assert.deepEqual([result.applied, result.unchanged, result.rejected], [0, 1, 0]);
  assert.ok(h.api.applyOperations(rename).error);
  assert.ok(h.api.applyOperations(rename, { selectionId: 'sibling' }).error);
  h.nodeById.get('frame').locked = true;
  assert.match(h.apply([patch('child', { name: 'inside' })]).error, /locked/);
  h.env.viewerSessionAllowsMutation = () => false;
  assert.match(h.apply(rename).error, /editable/);
  assert.deepEqual(h.events, []);
  assert.deepEqual(h.localHistory.redo, ['redo']);
});

test('a blank page requires an explicit root and accepts only its newly created references', () => {
  const h = canvas(true);
  assert.ok(h.apply([create('new:a')]).error);
  assert.ok(h.apply([create('new:a', 'page'), create('new:a', 'new:a')]).error);
  assert.ok(h.apply([create('new:a', 'page'), create('new:b', 'page')]).error);
  const result = h.apply([create('new:a', 'page'), create('new:b', 'new:a'), patch('new:b', { name: 'Child' })]);
  assert.equal(result.error, '');
  assert.deepEqual(result.created, [{ ref: 'new:a', id: 'generated-1' }, { ref: 'new:b', id: 'generated-2' }]);
  assert.equal(h.state.selectedId, 'generated-1');
  assert.equal(h.nodeById.get('generated-1').childCount, 1);
  assert.equal(h.nodeById.get('generated-2').name, 'Child');
  h.state.selectedId = 'page';
  assert.ok(h.apply([create('new:extra', 'page')]).error);
});

test('a failed after-capture reports the successful mutation without encouraging replay', async () => {
  const h = canvas();
  h.env.captureAgentsVisualReview = async () => { throw new Error('Raster unavailable'); };
  const result = await h.execute([patch('frame', { name: 'Committed' })]);
  assert.equal(result.applied, 1);
  assert.equal(result.evidence, null);
  assert.match(result.evidenceError, /Do not retry/);
  assert.equal(h.nodeById.get('frame').name, 'Committed');
  assert.equal(h.localHistory.undo.length, 1);
});

test('duplicate, patch and reparent use real generated ids, preserve world placement and normalize sibling order', () => {
  const h = canvas();
  const result = h.apply([
    create('new:folder', 'frame'),
    { type: 'duplicate_node', targetId: 'child', parentId: 'frame', ref: 'new:copy', index: 0,
      payload: JSON.stringify({ x: 65, y: 81 }) },
    patch('new:copy', { name: 'copy' }),
    { type: 'reparent_node', targetId: 'new:copy', parentId: 'new:folder', index: 0 },
  ]);
  assert.equal(result.error, '');
  const [{ id: folder }, { id: copy }] = result.created;
  assert.deepEqual(h.childrenById.get(folder), [copy]);
  assert.deepEqual(h.childrenById.get('frame'), ['child', folder]);
  assert.equal(h.nodeById.get(folder).index, 1);
  assert.equal(h.nodeById.get(copy).index, 0);
  assert.deepEqual(h.nodeById.get(copy).absoluteTransform, matrix(65, 81));
  assert.deepEqual(h.nodeById.get(copy).localTransform, matrix(33, 37));
  assert.equal(h.localHistory.undo.length, 1);
  assert.equal(h.apply([{ type: 'delete_node', targetId: folder }]).applied, 1);
  assert.equal(h.nodeById.has(copy), false);
  assert.equal(h.nodeById.get('frame').childCount, 1);
});

test('empty-page command normalizes page focus and returns evidence for its new root', async () => {
  const h = canvas(true);
  const result = await h.api.executeCommand({ type: 'apply_operations', expectedContext: h.expectedContext,
    payload: { createOnEmptyPage: true, actions: [create('new:hero', 'page')] } });
  assert.equal(result.selectionId, 'generated-1');
  assert.equal(result.evidence.selectionId, result.selectionId);
});

test('inconsistent subtree links cannot redirect a branch move into a sibling', () => {
  const h = canvas();
  h.childrenById.get('frame').push('sibling');
  const result = h.apply([{ type: 'set_position', x: 70, y: 80 }]);
  assert.match(result.error, /child links/);
  assert.deepEqual(h.nodeById.get('sibling'), layer('sibling', 'page'));
  assert.equal(h.nodeById.get('frame').x, 10);
  assert.equal(h.events.length, 0);
});

test('manual sizes release Fill and Stretch on just the edited axes, explicit Fill takes priority', () => {
  const h = canvas();
  Object.assign(h.nodeById.get('frame'), { layoutMode: 'HORIZONTAL', width: 360, height: 180 });
  Object.assign(h.nodeById.get('child'), { layoutGrow: 1, layoutAlign: 'STRETCH', width: 360, height: 180,
    variableBindings: [{ field: 'WIDTH' }, { field: 'HEIGHT' }] });
  assert.equal(h.apply([patch('child', { width: 85 })]).error, '');
  const child = h.nodeById.get('child');
  assert.equal(child.width, 85);
  assert.equal(child.layoutSizingHorizontal, 'FIXED');
  assert.equal(child.layoutGrow, undefined);
  assert.equal(child.layoutAlign, 'STRETCH');
  assert.deepEqual(child.variableBindings, [{ field: 'HEIGHT' }]);
  assert.equal(h.apply([patch('child', { width: 75, height: 40, layoutSizingHorizontal: 'FILL' })]).error, '');
  const next = h.nodeById.get('child');
  assert.deepEqual([next.width, next.height, next.layoutGrow, next.layoutAlign], [360, 40, 1, undefined]);
  assert.equal(h.localHistory.undo.length, 2);
});

test('native measurement sizes created text and refreshes font-only edits without changing a fixed box', () => {
  const h = canvas();
  const result = h.apply([{ type: 'create_node', parentId: 'frame', ref: 'new:title',
    payload: JSON.stringify({ type: 'TEXT', text: 'Orbit', textAutoResize: 'WIDTH_AND_HEIGHT', fontSize: 24, lineHeight: 30 }) }]);
  assert.equal(result.error, '');
  const id = result.created[0].id;
  const title = h.nodeById.get(id);
  assert.deepEqual([title.width, title.height, title.localWidth, title.localHeight], [61, 30, 61, 30]);
  Object.assign(title, { letterSpacingUnit: 'PERCENT', variableBindings: [{ field: 'FONT_SIZE' }, { field: 'LETTER_SPACING' }] });
  assert.equal(h.apply([patch(id, { fontSize: 40, letterSpacing: 2, lineHeight: 50 })]).error, '');
  const bigger = h.nodeById.get(id);
  assert.deepEqual([bigger.width, bigger.height, bigger.letterSpacingUnit], [109, 50, 'PIXELS']);
  assert.equal(bigger.variableBindings?.length || 0, 0);
  assert.equal(h.apply([patch(id, { width: 160, height: 70, text: 'Type' })]).error, '');
  assert.deepEqual([h.nodeById.get(id).width, h.nodeById.get(id).height, h.nodeById.get(id).textAutoResize], [160, 70, 'NONE']);
});

test('paint and clipping leave authored child positions alone and avoid a layout pass', () => {
  const h = canvas();
  Object.assign(h.nodeById.get('frame'), { layoutMode: 'HORIZONTAL', primaryAxisAlignItems: 'MIN' });
  let calls = 0;
  h.env.computeAutoLayoutReflow = options => { calls++; return computeAutoLayoutReflow(options); };
  assert.equal(h.apply([patch('frame', { clipsContent: true }), patch('child', { fill: '#ffaa55' })]).error, '');
  assert.equal(calls, 0);
  assert.equal(h.nodeById.get('child').x, 38);
  assert.equal(h.nodeById.get('frame').clipsContent, true);
});

test('nested Hug layout resolves inside out with one hierarchy snapshot and one undo', () => {
  const h = canvas();
  for (const id of ['frame', 'child']) Object.assign(h.nodeById.get(id), {
    layoutMode: 'HORIZONTAL', layoutSizingHorizontal: 'HUG', paddingLeft: 4, paddingRight: 4,
    primaryAxisAlignItems: 'MIN', counterAxisAlignItems: 'MIN',
  });
  let snapshots = 0;
  h.env.createSceneHierarchyModel = options => { snapshots++; return createSceneHierarchyModel(options); };
  const result = h.apply([{ type: 'create_node', parentId: 'child', ref: 'new:button',
    payload: JSON.stringify({ type: 'RECTANGLE', width: 40, height: 16 }) }]);
  assert.equal(result.error, '');
  assert.equal(h.nodeById.get('child').width, 48);
  assert.equal(h.nodeById.get('frame').width, 56);
  assert.equal(snapshots, 1);
  assert.equal(h.localHistory.undo.length, 1);
});

test('flow conflicts roll back the batch, while absolute children and new flow layers can be placed', () => {
  const h = canvas();
  Object.assign(h.nodeById.get('frame'), { layoutMode: 'HORIZONTAL', primaryAxisAlignItems: 'MIN' });
  const result = h.apply([patch('frame', { name: 'changed' }), patch('child', { x: 150 })]);
  assert.match(result.error, /Operation 2: Auto layout controls child.x/);
  assert.equal(h.nodeById.get('frame').name, 'frame');
  assert.equal(h.nodeById.get('child').x, 38);
  assert.equal(h.localHistory.undo.length, 0);
  assert.deepEqual(h.events, []);
  h.nodeById.get('child').layoutPositioning = 'ABSOLUTE';
  const next = h.apply([patch('child', { x: 150 }), create('new:flow', 'frame')]);
  assert.equal(next.error, '');
  assert.equal(h.nodeById.get('child').x, 150);
  assert.equal(h.nodeById.get(next.created[0].id).x, 10);
});

test('native numeric spacing replaces automatic distribution and all spacing aliases', () => {
  const h = canvas();
  Object.assign(h.nodeById.get('frame'), { layoutMode: 'HORIZONTAL', width: 600, primaryAxisAlignItems: 'SPACE_BETWEEN',
    primaryAxisAlignment: 'SPACE_BETWEEN', stackSpacing: 30, variableBindings: [{ field: 'STACK_SPACING' }] });
  const result = h.apply([patch('frame', { itemSpacing: 12 }), create('new:flow', 'frame')]);
  assert.equal(result.error, '');
  const parent = h.nodeById.get('frame');
  assert.deepEqual([parent.itemSpacing, parent.primaryAxisSpacing, parent.stackSpacing], [12, 12, 12]);
  assert.equal(parent.primaryAxisAlignItems, 'MIN');
  assert.equal(parent.variableBindings, undefined);
  assert.equal(h.nodeById.get(result.created[0].id).x, 142);
});

test('unconstrained new text hugs content, width-only creation wraps and equal spacing remains a no-op', () => {
  const h = canvas();
  h.nodeById.get('frame').itemSpacing = 8;
  assert.equal(h.apply([patch('frame', { itemSpacing: 8 })]).unchanged, 1);
  const title = { type: 'TEXT', text: 'Orbit', fontSize: 24 };
  const result = h.apply([title, { ...title, width: 65, text: 'Orbit Orbit' }].map((payload, i) => ({
    type: 'create_node', ref: 'new:title' + i, parentId: 'frame', payload: JSON.stringify(payload),
  })));
  assert.equal(result.error, '');
  const [unconstrained, wrapped] = result.created.map(({ id }) => h.nodeById.get(id));
  assert.deepEqual([unconstrained.width, unconstrained.height, unconstrained.textAutoResize], [61, 30, 'WIDTH_AND_HEIGHT']);
  assert.deepEqual([wrapped.width, wrapped.height, wrapped.textAutoResize], [65, 60, 'HEIGHT']);
  assert.equal(h.localHistory.undo.length, 1);
});

test('image replacement still publishes in an auto-layout frame without reflowing siblings', async () => {
  const h = canvas();
  h.nodeById.get('frame').layoutMode = 'HORIZONTAL';
  Object.assign(h.nodeById.get('child'), {
    fills: [{ type: 'SOLID', color: '#ccc' }], fillStyleRef: { nodeId: 'surface' }, fillStyleName: 'Surface',
  });
  const fill = { type: 'IMAGE', dataUrl: 'data:image/webp;base64,UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==' };
  const actions = [patch('child', { fill })];
  const imageFills = await prepareAgentImageFills(actions, async () => ({ width: 1, height: 1 }));
  const result = h.api.applyOperations(actions, h.expectedContext, { imageFills });
  assert.equal(result.error, '');
  assert.equal(h.nodeById.get('child').fills[0].imageUrl, fill.dataUrl);
  assert.equal(h.nodeById.get('child').fillStyleRef, null);
  assert.equal(h.nodeById.get('child').fillStyleName, '');
  assert.equal(h.nodeById.get('child').x, 38);
  assert.deepEqual(h.events, [['mirror', 1], ['finalize', 'frame']]);
});

test('paint and effect overrides survive style rehydration, untouched links and undo remain intact', () => {
  const rehydrate = Function('styleNodeByRef', [
    'clonePaint', 'clonePaintList', 'cloneEffectList', 'styleRefLookupKey', 'resolveStyleNode',
    'resolvePaintStyleRef', 'resolveEffectStyleRef', 'applyNodeStyleRefs',
  ].map(name => viewerFunctionSource(source, name)).join('\n') + '\nreturn applyNodeStyleRefs;')(new Map([
    ['surface', { name: 'Surface', fills: [{ type: 'SOLID', color: '#000' }] }],
    ['border', { name: 'Border', strokes: [{ type: 'SOLID', color: '#abc' }] }],
    ['depth', { name: 'Depth', effects: [{ type: 'LAYER_BLUR', radius: 2 }] }],
  ]));
  for (const [field, value] of [
    ['fill', '#aabbcc'], ['fills', ['#fff', '#111']], ['stroke', '#eeddcc'], ['strokes', []],
    ['effects', [{ type: 'DROP_SHADOW', radius: 4 }]], ['effects', []],
  ]) {
    const h = canvas();
    const linked = rehydrate(Object.assign(h.nodeById.get('child'), {
      fillStyleRef: { nodeId: 'surface' }, strokeStyleRef: { nodeId: 'border' }, effectStyleRef: { nodeId: 'depth' },
    }));
    assert.equal(h.apply([patch('child', { [field]: value })]).error, '');
    const next = h.nodeById.get('child');
    const restored = rehydrate(cloneNodeRecord(next));
    for (const key of ['fill', 'stroke', 'effect']) {
      const changed = field.startsWith(key);
      assert.deepEqual(restored[key + 'StyleRef'], changed ? null : linked[key + 'StyleRef']);
      assert.equal(restored[key + 'StyleName'], changed ? '' : linked[key + 'StyleName']);
      assert.deepEqual(restored[key + 's'], next[key + 's']);
    }
    h.restoreLocalHistorySnapshot(h.localHistory.undo[0]);
    assert.deepEqual(h.nodeById.get('child'), linked);
  }
});
