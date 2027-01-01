import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { resizeAffineRecordDimensions } from './multi-selection-transform-utils.js';
import { isFigmaNativeLineNode } from './native-line-geometry-utils.js';
import { layoutVariableFieldsForProperty } from '../inspector/layout-variable-binding-utils.js';
import { createSceneHierarchyModel, createLiveSceneHierarchyView, sceneNodeKey } from './scene-hierarchy-model.js';
import { computeAutoLayoutReflow, resolveAutoLayoutSpec } from './auto-layout-reflow-utils.js';
import { decodedCornerRadiiValues, smoothedRectPathData, smoothedRectPathSegmentCount } from './corner-smoothing-geometry.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const fixture = JSON.parse(readFileSync(new URL('../fixtures/canvas-affine-handles-20260920.json', import.meta.url)));
const copy = value => JSON.parse(JSON.stringify(value));
function implementation(name) {
  const start = source.indexOf(`    function ${name}(`);
  assert.ok(start >= 0, name);
  const remaining = source.slice(start + 10);
  const next = remaining.search(/\n    (?:async )?function /);
  assert.ok(next >= 0, name);
  return source.slice(start, start + 10 + next);
}

function harness(records = fixture.nodes, ids = records.map(n => n.id), localRecords = []) {
  const nodeById = new Map(records.map(n => [n.id, copy(n)]));
  const state = { localObjects: copy(localRecords), numericScrub: { active: true }, inspectorMutationPreview: null };
  const page = { id: records[0].pageId, topLevelIds: records.filter(n => !n.parentId || n.parentId === n.pageId).map(n => n.id) };
  const childrenById = new Map();
  records.forEach(n => { const p = n.parentId || n.pageId; childrenById.set(p, [...(childrenById.get(p) || []), n.id]); });
  const history = [], publications = [];
  const noop = () => {};
  const ctx = {
    Map, Set, state, nodeById, childrenById, pageById: new Map([[page.id, page]]),
    sceneNodeKey, createSceneHierarchyModel, createLiveSceneHierarchyView, computeAutoLayoutReflow,
    utils: { formatMetric: String, clamp: (n, min, max) => Math.max(min, Math.min(n, max)) }, roundMetric: n => Math.round(n * 1e6) / 1e6,
    isNativeToolDocumentNode: n => Boolean(n.nativeToolKind),
    roundedRectPathNodeTypes: new Set(['RECTANGLE', 'FRAME']),
    figmaCornerRadiiValues: decodedCornerRadiiValues, smoothedRectPathData, smoothedRectPathSegmentCount,
    resizeAffineRecordDimensions, isFigmaNativeLineNode, layoutVariableFieldsForProperty,
    cloneNodeRecord: copy, cloneLocalObject: copy,
    viewerSessionAllowsMutation: () => true, currentPage: () => page, pageBounds: () => ({}),
    autoLayoutInfo: resolveAutoLayoutSpec, nodeEffectivelyVisible: () => true,
    layerTreeSceneOrderFromPageRoots: ids => ids,
    stableAutoLayoutDraftForReflow: (_before, after) => after,
    localObjectForId: id => state.localObjects.find(n => n.id === id),
    inspectorNodeForLocalObject: n => n, localObjectFromInspectorDraft: (_before, after) => after,
    selectedNode: () => nodeById.get(ids[0]),
    selectedInspectorSelectionModel: () => {
      const entries = ids.map(id => {
        const owner = nodeById.has(id) ? 'document' : 'local';
        const record = owner === 'document' ? nodeById.get(id) : ctx.localObjectForId(id);
        return { owner, sourceId: id, record, inspectorNode: record, pageId: page.id, primary: id === ids[0], locked: record.locked === true };
      });
      return { entries, rootEntries: entries, primary: entries[0], isMulti: entries.length > 1 };
    },
    documentRecordsEquivalent: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    immediateLocalPresentation: { guardInteraction: () => true },
    captureLocalHistoryCursor: () => ({ length: history.length }),
    restoreLocalHistoryCursor: cursor => { history.length = cursor.length; },
    persistLocalScene: noop,
    beginInspectorMutationPreview: (kind, options = {}) => {
      if (!state.inspectorMutationPreview || state.inspectorMutationPreview.interactionId !== options.interactionId) {
        state.inspectorMutationPreview = { kind, interactionId: options.interactionId, historyCaptured: false };
      }
    },
    pushLocalHistorySnapshot: () => history.push(copy([...nodeById.values(), ...state.localObjects])),
    childConstraintResizeEntries: () => [], groupResizeBranchEntries: () => [], groupAncestorFitEntriesForDraft: () => [],
    syncInspectorSelectionRecordsFast: (docs, locals, options) => {
      publications.push({ docs: copy([...docs.values()]), locals: copy([...locals.values()]), options });
      docs.forEach((n, id) => nodeById.set(id, n));
      state.localObjects = state.localObjects.map(n => locals.get(n.id) || n);
      return true;
    },
    updateInlineDesignFieldDisplay: noop, rememberTextToolTypography: noop,
  };
  vm.createContext(ctx);
  for (const name of [
    'isAspectRatioLocked', 'setAspectRatioLocked', 'resizedNodeWithAspectLock',
    'nodeWithoutLayoutVariableBindings', 'nodeWithDetachedLayoutNumericValue',
    'clampCornerRadiusMetric', 'normalizedCornerRadiiForSize', 'roundedRectPathData', 'roundedRectPathDataForNode',
    'nativeVectorPathRecord', 'nodeWithGeneratedRoundedRectPath',
    'createAutoLayoutReflowHierarchyModel', 'currentAutoLayoutReflowHierarchyView', 'autoLayoutReflowEntriesForDraft',
    'inspectorSelectionPreviewRecords', 'beginInspectorMultiSelectionMutationPreview',
    'commitInspectorSelectionMutation', 'commitInspectorSelectionDimensionValue', 'finishNumericInspectorPresentationInteraction',
  ]) vm.runInContext(implementation(name), ctx);
  const target = { dataset: { designProperty: 'width' }, closest: () => null };
  const change = (property, value, id = 'size-1') => {
    target.dataset.designProperty = property;
    return ctx.commitInspectorSelectionDimensionValue(property, value, target, { interactive: true, interactionId: id, phase: 'update' });
  };
  return { ctx, nodeById, state, history, publications, change, target };
}

test('multi-size changes each affine local dimension while keeping its exact world origin and basis', () => {
  const { change, nodeById, publications, history } = harness();
  change('width', 200);
  change('width', 240);
  for (const original of fixture.nodes) {
    const next = nodeById.get(original.id);
    assert.equal(next.width, 240);
    assert.equal(next.localWidth, 240);
    assert.equal(next.height, original.height);
    assert.equal(next.vectorViewWidth, 240, 'a native rounded rectangle regenerates its path without squeezing its radii');
    assert.deepEqual(copy(next.absoluteTransform), original.absoluteTransform);
  }
  assert.equal(history.length, 1);
  assert.equal(publications.length, 2);
  assert.equal(publications[0].docs.length, 2, 'one synchronous publication contains every selected root');
});

test('aspect ratios and dimension variable detachment belong to each selected node', () => {
  const records = fixture.nodes.map(n => ({ ...n, proportionsConstrained: true, variableBindings: [{ field: 'WIDTH', variableId: 'size' }, { field: 'OPACITY', variableId: 'alpha' }] }));
  const { change, nodeById } = harness(records);
  change('width', 240);
  for (const original of records) {
    const next = nodeById.get(original.id);
    assert.ok(Math.abs(next.height - (240 * original.height / original.width)) < 0.00001);
    assert.deepEqual(copy(next.variableBindings), [{ field: 'OPACITY', variableId: 'alpha' }]);
  }
});

test('sibling Auto Layout reflow sees every pending width instead of overwriting the earlier peer', () => {
  const parent = { id: 'p', pageId: 'qa', type: 'FRAME', layoutMode: 'HORIZONTAL', x: 0, y: 0, width: 500, height: 100, layoutSizingHorizontal: 'HUG', layoutSizingVertical: 'FIXED', itemSpacing: 10 };
  const records = [parent,
    { id: 'a', parentId: 'p', pageId: 'qa', type: 'RECTANGLE', x: 0, y: 0, width: 100, height: 50 },
    { id: 'b', parentId: 'p', pageId: 'qa', type: 'RECTANGLE', x: 110, y: 0, width: 200, height: 50 },
  ];
  const { change, nodeById } = harness(records, ['a', 'b']);
  change('width', 150);
  assert.equal(nodeById.get('a').width, 150);
  assert.equal(nodeById.get('b').width, 150);
  assert.equal(nodeById.get('b').x, 160);
  assert.equal(nodeById.get('p').width, 310);
});

test('cancel restores the full mixed-owner transaction, including descendants first affected on a later update', () => {
  const originals = fixture.nodes.map(copy);
  const late = { id: 'late', pageId: originals[0].pageId, type: 'RECTANGLE', width: 10, height: 10, x: 0, y: 0 };
  const local = { id: 'legacy', pageId: late.pageId, width: 80, height: 40, x: 1000, y: 0 };
  const h = harness([...originals, late], [originals[0].id, 'legacy'], [local]);
  h.ctx.childConstraintResizeEntries = (_before, after) => after.width > 220 ? [{ nodeId: 'late', node: { ...late, width: 20 } }] : [];
  h.change('width', 200);
  h.change('width', 240);
  assert.equal(h.nodeById.get('late').width, 20);
  assert.equal(h.state.localObjects[0].width, 240);
  let saved;
  h.ctx.persistLocalScene = () => { saved = copy({ records: [...h.nodeById.values()], locals: h.state.localObjects, history: h.history }); };
  assert.equal(h.ctx.finishNumericInspectorPresentationInteraction(h.target, 'size-1', 'cancel', 'position'), true);
  assert.deepEqual(copy([...h.nodeById.values()]), [...originals, late]);
  assert.deepEqual(copy(h.state.localObjects), [local]);
  assert.equal(h.history.length, 0, 'Escape leaves no phantom undo step');
  assert.deepEqual(saved, { records: [...originals, late], locals: [local], history: [] }, 'reload restores the same complete transaction and cursor');
});

test('uneditable selections and unrelated numeric actions cannot enter the dimension transaction', () => {
  const records = fixture.nodes.map((n, i) => ({ ...n, locked: i === 0 }));
  const h = harness(records);
  h.change('width', 200);
  assert.equal(h.publications.length, 0);
  assert.equal(h.ctx.commitInspectorSelectionDimensionValue('opacity', 1, h.target), false);
  h.target.dataset.designAction = 'multi-size';
  assert.equal(h.ctx.commitInspectorSelectionDimensionValue('width', 200, h.target), false, 'the explicit union scaling command keeps its separate meaning');
});

test('dimension publications paint the complete ordered batch and keep a bounded canonical fallback', () => {
  const start = source.indexOf("    immediateLocalPresentation.subscribe('canvas', (snapshot) => {");
  const end = source.indexOf("    immediateLocalPresentation.subscribe('selection',", start);
  const calls = [];
  let paintReady = true, present;
  const ctx = {
    Set,
    syncInspectorDimensionPreviewSceneBounds: () => calls.push(['carriers']),
    immediateLocalPresentation: { subscribe: (_surface, callback) => { present = callback; } },
    syncLocalObjectsDom: ids => { calls.push(['local', [...ids]]); return true; },
    renderRealtimeIngressPreviewLayer: snapshot => { calls.push(['ordered', snapshot]); return paintReady; },
    renderCanvas: (full, options) => calls.push(['canonical', full, options]),
    document: { querySelector: () => { throw Error('dimension batch must never reach the primary-only preview'); } },
  };
  vm.runInNewContext(source.slice(start, end), ctx);
  const snapshot = {
    source: 'inspector-selection-dimensions', owner: 'document', kind: 'position',
    derived: { presentationEntries: [
      { owner: 'document', targetId: 'a' }, { owner: 'document', targetId: 'b' },
      { owner: 'local', targetId: 'legacy' },
    ] },
  };
  assert.equal(present(snapshot), true);
  assert.deepEqual(calls.map(c => c[0]), ['local', 'carriers', 'ordered']);
  assert.equal(calls[2][1], snapshot, 'all records reach one ordered painter');
  paintReady = false;
  calls.length = 0;
  assert.equal(present(snapshot), true);
  assert.deepEqual(calls.map(c => c[0]), ['local', 'carriers', 'ordered', 'canonical']);
  assert.equal(calls[3][1], false);
  assert.equal(calls[3][2].skipInspector, true);
  assert.equal(calls[3][2].preserveCurrentCanvasOnPendingRaster, true);
});

test('a retained dimension gesture cannot reacquire a primary-only SVG during stage reconciliation', () => {
  const ctx = {
    state: { inspectorMutationPreview: { source: 'inspector-selection-dimensions', nodeId: 'a' } },
    selectedNode: () => ({ id: 'a', pageId: 'p' }),
    currentPage: () => ({ id: 'p' }),
    nativeToolGeometryPreviewNode: () => null,
  };
  vm.runInNewContext(implementation('activeInspectorPreviewNode'), ctx);
  assert.equal(ctx.activeInspectorPreviewNode(), null);
  ctx.state.inspectorMutationPreview.source = 'inspector-continuous';
  assert.equal(ctx.activeInspectorPreviewNode().id, 'a', 'other single-node preview owners remain available');
});

test('restoring dimensions republishes the React layout owner without writing stale DOM controls', () => {
  const calls = [];
  const ctx = {
    publishInspectorLayout: () => calls.push('layout'),
    publishInspectorPosition: () => calls.push('position'),
    utils: { formatMetric: String },
  };
  vm.runInNewContext(implementation('updateDesignPropertyFieldPreview'), ctx);
  ctx.updateDesignPropertyFieldPreview('width', 200);
  ctx.updateDesignPropertyFieldPreview('height', 100);
  ctx.updateDesignPropertyFieldPreview('width', 250, '250', { publishReact: false });
  ctx.updateDesignPropertyFieldPreview('x', 30);
  assert.deepEqual(calls, ['layout', 'layout', 'position']);
});

test('the dimension painter rebases changed page bounds while ordinary samples retain the fast path', () => {
  const previous = { x: -1024, y: -1048.94, w: 3248, h: 2832.94 };
  let current = { ...previous, y: -1089.04, h: 2873.04 };
  const calls = [];
  const ctx = {
    currentPage: () => ({ id: 'p' }), pageBounds: () => current,
    sceneChromeSnapshot: { bounds: previous },
    renderCanvas: (full, options) => calls.push({ full, options }),
  };
  vm.runInNewContext(implementation('sceneBoundsMatch') + implementation('syncInspectorDimensionPreviewSceneBounds'), ctx);
  assert.equal(ctx.syncInspectorDimensionPreviewSceneBounds(), true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.skipInspector, true);
  assert.equal(calls[0].options.preserveCurrentCanvasOnPendingRaster, true);
  current = { ...previous };
  assert.equal(ctx.syncInspectorDimensionPreviewSceneBounds(), false);
  assert.equal(calls.length, 1, 'stable page bounds do not rebuild the scene');
});
