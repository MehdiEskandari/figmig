import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as CONST from '../core/constants.js';
import { createNodeOrderUtils } from '../core/node-order.js';
import { explicitAutoLayoutMode } from './auto-layout-child-utils.js';
import { layerTreeSceneIndexForStoredSibling } from './layer-tree-order-utils.js';
import { sectionParentAcceptsSection } from './section-lifecycle-utils.js';
import {
  documentRecordReparentedToParent, documentDuplicateSelectionOffset, documentDuplicateSiblingOrder,
  translatedDocumentDuplicateRecord, duplicatedDocumentPrimaryRootId, createDuplicatePlacement,
} from './document-duplicate-placement.js';
import { dragPointerPosition } from './canvas-transform-gesture-utils.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const lift = (env, names, selection) => Function('env', 'with(env){\n' +
  names.map(name => viewerFunctionSource(source, name)).join('\n') + '\nreturn ' + selection + '}')(env);

function handoff(tiles) {
  const snapshot = { pageId: 'p', identityKey: 'key', contentRevision: 7 };
  const env = {
    state: { pageId: 'p', documentNodePreview: { pageId: 'p', settling: true, startedAt: 20 } },
    sceneDocumentSnapshot: snapshot, documentContentRevision: 8, useDocumentTiles: tiles,
    useGpuDocumentScene: false, gpuSceneSnapshot: null,
    sceneDocumentTileSnapshot: { pageId: 'p' }, sceneDocumentTileSnapshotSignature: () => 'tiles',
    sceneDocumentTileDrawState: { pageId: 'p', canvasReady: true, snapshotSignature: 'tiles', lastDrawnAt: 22 },
    sceneDocumentTilesHaveExactReadyImages: () => true, sceneDocumentTileSnapshotHasVisibleMissingTile: () => false,
    sceneDocumentFontState: { revision: 1 }, sceneDocumentAssetRevisionForPage: () => 1,
    sceneDocumentRasterState: {
      ...snapshot, canvasReady: true, image: {}, lastDrawnAt: 22, fontRevision: 1, assetRevision: 1,
      cacheKey: 'a', markupSignature: 'a', drawnIdentityKey: 'key', drawnContentRevision: 7, drawnPageId: 'p',
      drawnCacheKey: 'a', drawnMarkupSignature: 'a', drawnFontRevision: 1, drawnAssetRevision: 1,
    },
  };
  const ready = lift(env, ['sceneDocumentGpuReady', 'sceneDocumentGpuPresentedFrameOwnsVisual',
    'sceneDocumentRasterIdentityMatchesSnapshot', 'sceneDocumentRasterMatchesSnapshot',
    'sceneDocumentRasterDrawnMatchesSnapshot', 'documentNodePreviewCanReleaseAfterDocumentDraw'],
  'documentNodePreviewCanReleaseAfterDocumentDraw');
  return { env, ready };
}

for (const tiles of [false, true]) {
  test('a redraw during deferred drag commit cannot release the move over stale ' + (tiles ? 'tiles' : 'SVG'), () => {
    const { env, ready } = handoff(tiles);
    assert.equal(ready(), false);
    env.sceneDocumentSnapshot.contentRevision = 8;
    if (tiles) {
      env.sceneDocumentTileSnapshotSignature = () => 'new tiles';
      assert.equal(ready(), false);
      env.sceneDocumentTileDrawState.snapshotSignature = 'new tiles';
    } else {
      env.sceneDocumentRasterState.contentRevision = 8;
      assert.equal(ready(), false);
      env.sceneDocumentRasterState.drawnContentRevision = 8;
    }
    assert.equal(ready(), true);
    env.state.pageId = 'next';
    assert.equal(ready(), false);
  });
}

test('moving the selected layer publishes only position until drop and ignores stale samples', () => {
  const calls = [];
  const node = { id: 'title', x: 10, y: 25 };
  const state = {
    selectedId: node.id, nodeDrag: { active: true, nodeId: node.id },
    documentNodePreview: { branchNodeIds: new Set([node.id]), dx: 4, dy: 8 },
  };
  const update = lift({
    state,
    publishInspectorPosition: () => calls.push('position'),
    publishInspectorSections: () => calls.push('sections'),
  }, ['applyInspectorGeometryPreviewValues', 'updateInspectorGeometryPreviewForNode'], 'updateInspectorGeometryPreviewForNode');
  update(node);
  state.documentNodePreview.dx = 12;
  update(node);
  assert.deepEqual(calls, ['position', 'position']);
  update({ id: 'previous-selection' });
  assert.equal(calls.length, 2);
  state.nodeDrag = null;
  state.documentNodePreview.settling = true;
  update(node);
  assert.deepEqual(calls, ['position', 'position', 'sections']);
});

test('retiring an inspector does not clear a live or retained move transform', () => {
  const env = { state: { documentNodePreview: { dx: 55, dy: 20 } }, syncDocumentNodePreviewInteractionVisuals: () => {
    assert.fail('drag owner was reset by inspector cleanup');
  } };
  const sync = lift(env, ['syncInteractiveInspectorSourceVisibility'], 'syncInteractiveInspectorSourceVisibility');
  sync();
  env.state.documentNodePreview = { settling: true, dx: 0, dy: 0 };
  sync();
});

test('Alt pressed and released mid-drag keeps a preview and the pointer displacement on each branch', () => {
  const original = { id: 'a', pageId: 'p', x: 10, y: 20 };
  const copy = { ...original, id: 'b' };
  const nodeById = new Map([['a', original], ['b', copy]]);
  const state = {
    nodeDrag: {
      active: true, pointerId: 3, nodeId: 'a', originalNodeId: 'a', startX: 0, startY: 0,
      originalDragRootIds: ['a'], originalSelectionIds: ['a'], originalSourceParentIds: new Map(),
      originalBranchNodeIds: new Set(['a']), selectionIds: ['a'], dragRootIds: ['a'],
    },
    documentNodePreview: { pageId: 'p', branchNodeIds: new Set(['a']), dx: 5, dy: 8 },
  };
  const noop = () => {};
  const env = {
    nodeById, state, localHistory: { undo: [{}] },
    dragPointerPosition, transformPointerSample: e => e, scenePointFromClient: (worldX, worldY) => ({ worldX, worldY }),
    movableDocumentRootIdsForSelection: ids => ids, duplicateDocumentRootIds: () => ['b'],
    withRealtimeNodeMirrorSuppressed: run => run(),
    captureLocalHistoryCursor: () => ({ undoLength: 0 }), pushLocalHistorySnapshot: noop,
    duplicatedDocumentPrimaryRootId: () => 'b',
    branchSnapshotsForRootIds: () => ({ branchNodeIds: ['b'], branchSnapshots: new Map([['b', copy]]) }),
    finalizeInsertedDocumentSelection: () => { state.documentNodePreview = null; },
    restoreLocalHistorySnapshot: () => { state.documentNodePreview = null; }, restoreLocalHistoryCursor: noop,
    setDocumentCommandSelection: noop, snapOriginRectForDocumentRootIds: noop, collectSnapCandidatesForNodeDrag: noop,
    documentNodePreviewBranchSourceRect: ids => ({ owner: [...ids][0] }), triggerKeyboardShortcutFeedbackForLabel: noop,
    constrainMoveDeltaWithEvent: (dx, dy) => ({ dx, dy }), snapMoveDeltaForRect: (_, dx, dy) => ({ dx, dy }),
    canvasNodeAlwaysSnapsToPixelGrid: () => false, setAndSyncSmartGuides: noop, updateNodeDragDropTarget: noop,
    roundMetric: n => n, renderCanvas: noop, syncDocumentNodePreviewInteractionVisuals: noop,
    syncDocumentSelectionFrameDomForNode: noop, updateInspectorGeometryPreviewForNode: noop,
  };
  const update = lift(env, ['documentMovePreviewForDrag', 'captureDuplicateDragWrites', 'activateAltDuplicateNodeDrag', 'rollbackAltDuplicateNodeDrag',
    'restoreAltDuplicateNodeDragToOriginal', 'updateNodeDrag'], 'updateNodeDrag');
  for (const [altKey, owner, x] of [[true, 'b', 64], [false, 'a', 79]]) {
    update({ pointerId: 3, clientX: x, clientY: 18, altKey });
    assert.equal(state.documentNodePreview?.sourceRect.owner, owner);
    assert.deepEqual([...state.documentNodePreview.branchNodeIds], [owner]);
    assert.deepEqual([state.documentNodePreview.dx, state.documentNodePreview.dy], [x, 18]);
  }
});

test('reparent redraw retains the settling branch while the old raster is still visible', () => {
  const noop = () => {};
  const preview = { pageId: 'p', settling: true };
  const state = { pageId: 'p', documentNodePreview: preview };
  const nodeById = new Map([['a', { id: 'a', parentId: 'old' }]]);
  const env = {
    state, nodeById, childrenById: new Map([['old', ['a']]]), currentPage: () => ({ id: 'p' }),
    dragDropTargetIsValid: () => true, reparentNodeBranchEntriesForDrop: () => [{ nodeId: 'a', node: { id: 'a', parentId: 'new' } }],
    nodeRecordGeometryChanged: () => false, nodeRecordParentChanged: () => true,
    pushLocalHistorySnapshot: noop, withLocalHistorySuppressed: run => run(), syncNodeRecord: noop,
    normalizeSiblingOrder: noop, syncSceneMetadata: noop, clearDerivedNodeCaches: noop, buildComponentBrowserEntries: noop,
    sceneGraphView: null, layersUi: { changeLayerDisclosure: noop }, setDocumentCommandSelection: noop,
    persistLocalScene: noop, renderSidebarPanel: noop, renderInspector: noop, renderCanvas: () => assert.equal(state.documentNodePreview, preview),
  };
  const commit = lift(env, ['syncNodeDragDropCommit'], 'syncNodeDragDropCommit');
  assert.equal(commit({ dragRootIds: ['a'], sourceParentIds: new Map([['a', 'old']]) }, 50, 25, 'new'), true);
});

test('GPU-only handoff waits for a presented frame of this revision, even if a stale raster was redrawn', () => {
  const { env, ready } = handoff(false);
  env.sceneDocumentSnapshot.contentRevision = 8;
  env.useGpuDocumentScene = true;
  env.gpuSceneSnapshot = { pageId: 'p', contentRevision: 7, documentVisualReady: true };
  env.sceneDocumentGpuPresentedFrameSignature = env.sceneRenderHostLastFrameSignature = 'previous';
  assert.equal(ready(true), false);
  env.gpuSceneSnapshot.contentRevision = 8;
  env.sceneRenderHostLastFrameSignature = 'next';
  assert.equal(ready(true), false);
  env.sceneDocumentGpuPresentedFrameSignature = 'next';
  assert.equal(ready(true), true);
  assert.equal(ready(false), false);
});

test('a change in page origin moves the source cover even while the old canvas is retained', () => {
  const env = {
    nodeById: new Map(), currentPage: () => ({ id: 'p' }), normalizedRenderRect: rect => rect,
    documentPreviewSourceCoverCache: new Map(), useDocumentTiles: false, sceneDocumentRasterState: { drawnCacheKey: 'old' },
    renderPreviewBranchSourceCover: (bounds, ids, rect) => [rect.x - bounds.x, rect.y - bounds.y],
  };
  const cover = lift(env, ['renderDocumentNodePreviewSourceCover'], 'renderDocumentNodePreviewSourceCover');
  const preview = { branchNodeIds: new Set(['a']), sourceRect: { x: 10, y: 25, w: 40, h: 30 } };
  assert.deepEqual(cover({ x: 0, y: 0 }, preview), [10, 25]);
  assert.deepEqual(cover({ x: -40, y: -25 }, preview), [50, 50]);
});

test('release removes a fallback eraser and move DOM without submitting the partially built GPU snapshot', () => {
  const removed = [];
  const child = (id, className) => ({
    id, className, classList: { contains: cls => className.split(' ').includes(cls) },
    remove: () => removed.push(id),
  });
  const children = [
    child('eraser', 'document-node-preview-eraser'),
    child('document-node-preview-root', 'document-node-preview-root'),
    child('inspector', 'document-node-preview-eraser document-node-preview-eraser--interactive-inspector'),
  ];
  const env = {
    state: { documentNodePreview: { settling: true } }, cachedSceneStageHtml: 'old', roundMetric: n => n,
    document: { querySelector: () => ({ children }), getElementById: () => null, querySelectorAll: () => [] },
    gpuSceneSnapshot: {}, sceneChromeSnapshot: {}, selectedNode: () => assert.fail('unexpected host refresh'),
  };
  const end = lift(env, ['documentNodePreviewBoard', 'removeDocumentNodePreviewDom', 'documentNodePreviewTransformValue',
    'syncDocumentNodePreviewInteractionVisuals', 'endSettlingDocumentNodePreview'], 'endSettlingDocumentNodePreview');
  assert.equal(end(), true);
  assert.deepEqual(removed, ['eraser', 'document-node-preview-root']);
  assert.equal(env.state.documentNodePreview, null);
  assert.equal(end(), false);
});

test('late inspector cleanup leaves a newer move or its settling cover untouched', () => {
  for (const settling of [false, true]) {
    const preview = { settling, dx: 84, dy: 17 };
    const state = {
      nodeDrag: settling ? null : { active: true }, documentNodePreview: preview,
      inspectorMutationPreview: { kind: 'position' },
    };
    const noop = () => {};
    const env = {
      state, inspectorPipelineAudit: { previewEnds: 0 },
      selectedInspectorSelectionModel: () => ({ isMulti: false }),
      restoreInspectorPositionPreviewSourceTransforms: noop, clearNativeToolGeometryPreview: noop,
      cancelInteractiveInspectorLayoutPreviewPrewarm: noop, interactiveInspectorLayoutPreviewCache: {},
      immediateInspectorPreviewPublication: {}, document: { querySelectorAll: () => [], getElementById: () => null },
      syncDocumentNodePreviewInteractionVisuals: () => assert.fail('move transform reset'),
      syncDocumentSelectionFrameDomForNode: () => assert.fail('selection reset'),
    };
    lift(env, ['endInspectorMutationPreview'], 'endInspectorMutationPreview')();
    assert.equal(state.documentNodePreview, preview);
    assert.equal(state.inspectorMutationPreview, null);
  }
});

test('a second move started before raster handoff covers both stale positions', () => {
  const branchNodeIds = new Set(['a']);
  const state = { documentNodePreview: { settling: true, branchNodeIds, sourceRect: { x: 10, y: 1, w: 20, h: 14 } } };
  const env = {
    state, nodeById: new Map([['a', { pageId: 'p' }]]),
    documentNodePreviewBranchSourceRect: () => ({ x: 30, y: 5, w: 20, h: 14 }),
    normalizedRenderRect: r => r,
  };
  const preview = lift(env, ['roundMetric', 'unionRenderRects', 'documentMovePreviewForDrag'], 'documentMovePreviewForDrag');
  assert.deepEqual(preview({ nodeId: 'a', branchNodeIds }).sourceRect, { x: 10, y: 1, w: 40, h: 18 });
});

function frameMoveHarness() {
  const p = { id: 'p' };
  const state = { pageId: p.id, viewport: { scale: 0.47, panX: 20, panY: 40 } };
  const matrix = (x, y) => ({ m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y });
  const rect = (id, type, x, y, index, parentId = p.id) => ({
    id, parentId, pageId: p.id, type, index, x, y, width: 120, height: 100,
    childCount: 0, absoluteTransform: matrix(x, y), localTransform: matrix(x, y),
  });
  const layers = [
    rect('frame', 'FRAME', 100, 4, 0), rect('inner', 'FRAME', 112, 6, 0, 'frame'),
    { ...rect('local-node-a', 'RECTANGLE', 0, 10, 1), width: 10, height: 10 },
    { ...rect('title', 'TEXT', 12, 14, 2), width: 10, height: 10, localWidth: 10, localHeight: 10 },
  ];
  const nodeById = new Map(layers.map(n => [n.id, n]));
  const childrenById = new Map([['p', ['title', 'local-node-a', 'frame']], ['frame', ['inner']], ['inner', []]]);
  const noop = () => {};
  const history = [];
  const env = {
    CONST, state, nodeById, childrenById, pageById: new Map([[p.id, p]]),
    pageBounds: () => ({ x: 100, y: 4 }),
    currentPage: () => p, pageNodeIds: new Map([[p.id, [...nodeById.keys()]]]), documentContentRevision: 7,
    compareNodeTreeOrder: createNodeOrderUtils({ getNodeById: id => nodeById.get(id) }).compareNodeTreeOrder,
    explicitAutoLayoutMode, sectionParentAcceptsSection, layerTreeSceneIndexForStoredSibling, documentRecordReparentedToParent,
    nodeEffectivelyVisible: n => n.visible !== false, nodeEffectivelyLocked: n => !!n.locked,
    normalizedInteractionRect: r => r && ({ ...r, w: r.width, h: r.height }),
    affineDocumentNodeWorldPointHit: () => true, maskInteractionContextAtWorldPoint: noop, canvasMathHost: () => null,
    isFigmaConnectorNode: () => false, visibleRectForNode: n => n, displayRectForNode: n => n,
    setDragDropTarget: id => { state.dragDropTargetId = id; }, clearDragDropTarget: () => { state.dragDropTargetId = null; },
    cloneNodeRecord: structuredClone, syncNodeRecord: (id, node) => nodeById.set(id, node),
    pushLocalHistorySnapshot: label => history.push(label), withLocalHistorySuppressed: run => run(),
    syncSceneMetadata: noop, clearDerivedNodeCaches: noop, buildComponentBrowserEntries: noop, sceneGraphView: null,
    layersUi: { changeLayerDisclosure: noop }, setDocumentCommandSelection: noop,
    persistLocalScene: noop, renderSidebarPanel: noop, renderInspector: noop, renderCanvas: noop,
  };
  const api = lift(env, [
    'documentNodeSelectableForMove', 'documentNodeIsDragDropContainer', 'freeformDragContainer', 'isSelectionAncestorNode',
    'dragDropTargetIsValid', 'dragDropTargetAtWorldPoint', 'updateNodeDragDropTarget', 'roundMetric',
    'normalizedSnapRect', 'translateWorldRect', 'validDragDropTargetRect', 'intersectRects', 'isNativeToolDocumentNode',
    'normalizedNativeToolGeometryNode', 'moveNodeRecord', 'transformWithTranslatedOrigin', 'reparentNodeBranchEntriesForDrop',
    'nodeRecordParentChanged', 'nodeRecordGeometryChanged', 'normalizeSiblingOrder', 'syncNodeDragDropCommit',
    'preserveViewportAfterBoundsOriginShift',
  ], '({ target: updateNodeDragDropTarget, commit: syncNodeDragDropCommit, valid: dragDropTargetIsValid })');
  function gesture(ids = ['title', 'local-node-a']) {
    const n = nodeById.get(ids[0]);
    return {
      active: true, startX: n.x + 3, startY: n.y + 3, snapOriginRect: { ...n },
      dragRootIds: ids, sourceParentIds: new Map(ids.map(id => [id, nodeById.get(id).parentId])),
      branchNodeIds: new Set(ids), branchSnapshots: new Map(ids.map(id => [id, structuredClone(nodeById.get(id))])),
    };
  }
  return { ...api, gesture, nodeById, childrenById, state, history, env };
}

test('nested drop uses the preview position, keeps text and native geometry and restores front order on exit', () => {
  const { target, commit, nodeById, childrenById, state, history, gesture } = frameMoveHarness();
  const first = gesture();
  assert.equal(target(first, 120, 0), 'inner');
  assert.equal(target(first, 0, 0), null);
  assert.equal(state.dragDropTargetId, null);
  assert.equal(commit(first, 120, 0, target(first, 120, 0), { x: 0, y: 4 }), true);
  assert.deepEqual(state.viewport, { scale: 0.47, panX: 67, panY: 40 });
  assert.deepEqual(childrenById.get('inner'), ['local-node-a', 'title']);
  assert.deepEqual(childrenById.get('p'), ['frame']);
  assert.equal(nodeById.get('inner').childCount, 2);
  assert.equal(nodeById.get('title').localTransform.m02, 20);
  assert.equal(nodeById.get('local-node-a').absoluteTransform.m02, 120);
  const next = gesture();
  assert.equal(target(next, -120, 0), 'p');
  assert.equal(commit(next, -120, 0, 'p'), true);
  assert.deepEqual(childrenById.get('p'), ['title', 'local-node-a', 'frame']);
  assert.equal(nodeById.get('inner').childCount, 0);
  assert.equal(nodeById.get('title').localTransform.m02, 12);
  assert.equal(nodeById.get('local-node-a').x, 0);
  assert.equal(history.length, 2);
});

test('canvas drops reject group extraction, instance internals, locked frames, mixed parents and cycles', () => {
  const { valid, nodeById, gesture } = frameMoveHarness();
  assert.equal(valid('inner', gesture(['frame'])), false);
  assert.equal(valid('inner', {
    ...gesture(), altDuplicateCreated: true, originalBranchNodeIds: new Set(['frame', 'inner']),
  }), false);
  assert.equal(valid('inner', gesture(['title', 'inner'])), false);
  nodeById.get('inner').locked = true;
  assert.equal(valid('inner', gesture()), false);
  nodeById.get('inner').locked = false;
  nodeById.get('frame').type = 'INSTANCE';
  assert.equal(valid('inner', gesture()), false);
  nodeById.get('frame').type = 'GROUP';
  assert.equal(valid('p', gesture(['inner'])), false);
  nodeById.get('frame').type = 'FRAME';
  nodeById.get('frame').layoutMode = 'GRID';
  assert.equal(valid('p', gesture(['inner'])), false);
});

test('dragging a document frame keeps nested local pen anchors and handles with the preview and commit', () => {
  const localObjects = [
    { id: 'ink', pageId: 'p', parentId: 'box', kind: 'pen', points: [{ x: 8, y: 1, controlOut: { x: 2, y: 3 } }] },
    { id: 'box', pageId: 'p', parentId: 'frame', kind: 'frame', x: 4, y: 0 },
    { id: 'outside', pageId: 'p', parentId: 'p', kind: 'text', x: 0, y: 0 },
  ];
  const state = { pageId: 'p', localObjects };
  const drag = { nodeId: 'frame', branchNodeIds: new Set(['frame']) };
  const env = {
    state, nodeById: new Map([['frame', { pageId: 'p' }]]),
    localObjectLookupForPage: () => new Map(localObjects.map(item => [item.id, item])),
    canvasMathHost: () => null, documentNodePreviewBranchSourceRect: () => ({ x: 0, y: 0, w: 60, h: 40 }),
    worldRectForItem: () => ({ x: 4, y: 0, w: 10, h: 10 }), normalizedRenderRect: r => r,
    replaceLocalObjectsState: (items, options) => {
      assert.equal(options.persist, false);
      state.localObjects = items;
    },
  };
  const api = lift(env, ['localChildrenOfDocumentBranch', 'moveDocumentDragLocalChildren', 'moveLocalObject', 'translateWorldRect',
    'roundMetric', 'unionRenderRects', 'documentMovePreviewForDrag'],
  '({ preview: documentMovePreviewForDrag, apply: moveDocumentDragLocalChildren })');
  assert.deepEqual([...api.preview(drag).branchNodeIds], ['frame', 'ink', 'box']);
  assert.deepEqual([...drag.branchNodeIds], ['frame']);
  assert.equal(state.localObjects, localObjects);
  api.apply(drag, 20, -8);
  assert.deepEqual(state.localObjects[0].points[0], { x: 28, y: -7, controlOut: { x: 22, y: -5 } });
  assert.equal(state.localObjects[1].x, 24);
  assert.equal(state.localObjects[2], localObjects[2]);
  assert.equal(localObjects[0].points[0].x, 8);
});

function mixedFrameGesture() {
  const { env, gesture, state, nodeById, childrenById, commit } = frameMoveHarness();
  const noop = () => {};
  state.localObjects = [
    { id: 'ink', pageId: 'p', parentId: 'box', kind: 'pen', locked: true,
      points: [{ x: 127, y: 17, controlIn: { x: 121, y: 19 } }] },
    { id: 'box', pageId: 'p', parentId: 'inner', kind: 'frame', x: 115, y: 9 },
    { id: 'outside', pageId: 'p', parentId: 'p', kind: 'text', x: 2, y: 0 },
  ];
  const drag = state.nodeDrag = {
    ...gesture(['frame']), nodeId: 'frame', originalNodeId: 'frame', pointerId: 7,
    selectionIds: ['frame'], originalSelectionIds: ['frame'], altDuplicateRequested: true,
  };
  drag.originalDragRootIds = ['frame'];
  drag.originalBranchNodeIds = new Set(['frame', 'inner']);
  drag.originalBranchSnapshots = new Map([...drag.originalBranchNodeIds].map(id => [id, structuredClone(nodeById.get(id))]));
  drag.originalSourceParentIds = new Map([['frame', 'p']]);
  const batches = [];
  const undo = Array.from({ length: CONST.LOCAL_HISTORY_LIMIT }, (_, n) => ({ n }));
  const history = { undo: undo.slice(), redo: [{ n: 81 }] };
  let staging = 0;
  Object.assign(env, {
    documentDuplicateSelectionOffset, documentDuplicateSiblingOrder, translatedDocumentDuplicateRecord,
    duplicatedDocumentPrimaryRootId, duplicatedDocumentBranchDrafts: new WeakMap(), duplicatePlacement: createDuplicatePlacement(),
    localHistory: history, nodeKind: n => n.type, canCreateInstanceFromNode: () => false,
    autoLayoutInfo: () => null, localObjectKindLabel: kind => kind, performanceAuditBeaconEnabled: false,
    rewriteClipboardNodeReferences: n => n, normalizeLocalObjectRecord: item => item,
    sanitizeLocalObjectParentId: id => id, movableDocumentRootIdsForSelection: ids => ids,
    replaceLocalObjectsState: records => { state.localObjects = records; },
    localObjectLookupForPage: () => new Map(state.localObjects.map(item => [item.id, item])),
    localObjectBranchIds: () => ['box', 'ink'], groupAncestorFitEntriesForDraft: () => [],
    worldRectForItem: () => ({ x: 120, y: 10, w: 12, h: 12 }), normalizedRenderRect: r => r,
    documentNodePreviewBranchSourceRect: () => ({ x: 100, y: 4, w: 120, h: 100 }),
    finalizeInsertedDocumentSelection: noop, snapOriginRectForDocumentRootIds: noop,
    clearAndSyncSmartGuides: noop, renderQuickToolbar: noop, updateInspectorGeometryPreviewForNode: noop,
    syncNodeDragDropCommit: commit, scheduleDocumentBranchCommitRefresh: noop,
    pushLocalHistorySnapshot() {
      history.undo.push(structuredClone({ nodeById, childrenById, locals: state.localObjects }));
      if (history.undo.length > CONST.LOCAL_HISTORY_LIMIT) history.undo.shift();
      history.redo = [];
    },
    restoreLocalHistorySnapshot(snapshot, options) {
      assert.equal(options.persist, false);
      for (const [target, original] of [[nodeById, snapshot.nodeById], [childrenById, snapshot.childrenById]]) {
        target.clear();
        for (const [id, value] of original) target.set(id, value);
      }
      state.localObjects = snapshot.locals;
      return true;
    },
    withRealtimeNodeMirrorSuppressed(run) {
      staging++;
      try { return run(); } finally { staging--; }
    },
    syncNodeRecord(id, record) {
      if (!staging) batches.push([id]);
      nodeById.set(id, record);
      return true;
    },
    syncNodeBranchRecordsFast(entries) {
      entries.forEach(({ nodeId, node }) => env.syncNodeRecord(nodeId, node));
      return true;
    },
    mirrorNodeMutationBatchToRealtime(entries, before) { if (!staging) batches.push({ entries, before }); },
  });
  Object.defineProperty(env, 'nodes', { get: () => [...nodeById.values()] });
  const api = lift(env, [
    'documentNodeCommandEligible', 'branchSnapshotsForRootIds', 'collectBranchNodeIds', 'moveNodeBranchSnapshots',
    'moveNodeBranchSnapshotsWithGroupFits', 'roundMetric', 'moveLocalObject', 'moveNodeRecord', 'translateWorldRect',
    'transformWithTranslatedOrigin', 'isNativeToolDocumentNode', 'normalizedNativeToolGeometryNode',
    'nudgeSelectionRecordMaps', 'cloneLocalObject', 'localChildrenOfDocumentBranch', 'moveDocumentDragLocalChildren',
    'nextDuplicatedLocalObjectId', 'cloneLocalBranchRecords', 'duplicateDocumentRootIds', 'duplicateNodeBranch',
    'normalizeSiblingOrder', 'duplicatedDocumentBranchDraftMap', 'rewriteDuplicatedDocumentBranchReferences',
    'writeBranchRecords', 'nextDocumentNodeName',
    'captureLocalHistoryCursor', 'restoreLocalHistoryCursor', 'activateAltDuplicateNodeDrag', 'rollbackAltDuplicateNodeDrag',
    'captureDuplicateDragWrites', 'documentMovePreviewForDrag', 'unionRenderRects', 'finishNodeDrag', 'commitNodeDrag', 'cancelNodeDrag',
    'restoreAltDuplicateNodeDragToOriginal',
  ], '({ nudgeSelectionRecordMaps, duplicateDocumentRootIds, activateAltDuplicateNodeDrag, documentMovePreviewForDrag, finishNodeDrag, cancelNodeDrag, restoreAltDuplicateNodeDragToOriginal })');
  function activate() {
    assert.equal(api.activateAltDuplicateNodeDrag(drag), true);
    state.documentNodePreview = { ...api.documentMovePreviewForDrag(drag), dx: 36, dy: -9 };
    assert.deepEqual(batches, []);
  }
  return { ...api, activate, state, drag, history, undo, batches, nodeById, childrenById };
}

test('keyboard nudge shifts each local descendant once, including a nested locked path', () => {
  const t = mixedFrameGesture();
  const { documentRecords, localRecords } = t.nudgeSelectionRecordMaps(['frame'], [], 10, -1);
  assert.deepEqual(t.nudgeSelectionRecordMaps(['frame'], ['box'], 10, -1).localRecords, localRecords);
  assert.equal(documentRecords.get('frame').x, 110);
  assert.equal(documentRecords.get('inner').x, 122);
  assert.equal(localRecords.size, 2);
  assert.equal(localRecords.get('box').x, 125);
  assert.deepEqual(localRecords.get('ink').points[0], { x: 137, y: 16, controlIn: { x: 131, y: 18 } });
  assert.equal(t.state.localObjects[0].points[0].x, 127);
});

test('frame duplication remaps document and local parent IDs, including children listed before parents', () => {
  const t = mixedFrameGesture();
  const [copy] = t.duplicateDocumentRootIds(['frame'], { placeTopLevelFrameToRight: true });
  const [innerCopy] = t.childrenById.get(copy);
  const [, , , ink, box] = t.state.localObjects;
  assert.equal(ink.parentId, box.id);
  assert.equal(box.parentId, innerCopy);
  assert.equal(ink.points[0].x, 127 + 160);
  assert.equal(t.nodeById.get(innerCopy).x, 112 + 160);
  assert.deepEqual(t.childrenById.get('p'), ['title', 'local-node-a', copy, 'frame']);
});

test('frame copies increment generated root names while keeping named roots and numbered descendants intact', () => {
  for (const [name, expected] of [['Frame 7', 'Frame 8'], ['Account settings', 'Account settings']]) {
    const t = mixedFrameGesture();
    t.nodeById.get('frame').name = name;
    t.nodeById.get('inner').name = 'Frame 12';
    const [copy] = t.duplicateDocumentRootIds(['frame']);
    const [child] = t.childrenById.get(copy);
    assert.equal(t.nodeById.get(copy).name, expected);
    assert.equal(t.nodeById.get(child).name, 'Frame 12');
    assert.equal(t.nodeById.get('frame').name, name);
  }
});

test('Option-drag Escape at the history limit removes the entire preview without publishing it', () => {
  const t = mixedFrameGesture();
  t.activate();
  assert.equal(t.state.localObjects.length, 5);
  assert.equal(t.cancelNodeDrag(), true);
  assert.equal(t.state.localObjects.length, 3);
  assert.equal(t.nodeById.size, 4);
  assert.deepEqual(t.history.undo, t.undo);
  assert.deepEqual(t.history.redo, [{ n: 81 }]);
  assert.deepEqual(t.batches, []);
});

test('releasing Option before pointerup moves the original descendants without retaining the copy', () => {
  const t = mixedFrameGesture();
  t.activate();
  assert.equal(t.restoreAltDuplicateNodeDragToOriginal(t.drag), true);
  assert.equal(t.drag.nodeId, 'frame');
  assert.equal(t.state.documentNodePreview.dx, 36);
  assert.deepEqual(t.batches, []);
  assert.equal(t.finishNodeDrag({ pointerId: 7, altKey: false }), true);
  assert.equal(t.nodeById.size, 4);
  assert.equal(t.nodeById.get('frame').x, 136);
  assert.equal(t.nodeById.get('inner').x, 148);
  assert.equal(t.state.localObjects.length, 3);
  assert.equal(t.state.localObjects[0].points[0].x, 163);
});

test('Option-drag sends one batch at the final displacement, preserving the original frame and local path', () => {
  const t = mixedFrameGesture();
  t.activate();
  const copy = t.drag.nodeId;
  assert.equal(t.finishNodeDrag({ pointerId: 7, altKey: true }), true);
  assert.equal(t.nodeById.get(copy).x, 136);
  assert.equal(t.nodeById.get('frame').x, 100);
  assert.equal(t.state.localObjects[0].points[0].x, 127);
  assert.equal(t.state.localObjects[3].points[0].x, 163);
  assert.equal(t.batches.length, 1);
  assert.equal(t.batches[0].before.get(copy), null);
  assert.equal(t.batches[0].entries.find(e => e.nodeId === copy).node.x, 136);
});

test('tiny selections reserve a draggable center in screen space while the corners remain resizable', () => {
  const state = { viewport: { scale: 1 } };
  const { allowSelectionHandleHit: hit, allowQuadHandleHit: quad, radiusHandlesFit: knobs } = lift({ state },
    ['pointInsideScreenRect', 'allowSelectionHandleHit', 'allowQuadHandleHit', 'radiusHandlesFit', 'localChromeInverseScale'],
    '{allowSelectionHandleHit, allowQuadHandleHit, radiusHandlesFit}');
  for (const size of [2, 4, 8, 12, 16, 24]) {
    const rect = { x: 10, y: 20, width: size, height: size };
    assert.equal(hit(rect, 10 + size / 2, 20 + size / 2), false);
    assert.equal(hit(rect, 10, 20), true);
    assert.equal(knobs(rect), false);
  }
  const rotated = [{x: 4, y: 0}, {x: 8, y: 4}, {x: 4, y: 8}, {x: 0, y: 4}];
  assert.equal(quad(rotated, 4, 4), false);
  assert.equal(quad(rotated, 4, 0), true);
  state.viewport.scale = 4;
  assert.equal(knobs({ width: 8, height: 8 }), true);
});

test('hit tests only visit the current cell, preserving repeated owners and falling back on seams and stale scenes', () => {
  const nodes = [{id:'a'}, {id:'b'}, {id:'b'}];
  const page = {id:'p'};
  const cache = {pageId: 'p', rev: 8, documentSceneNodes: nodes,
    documentPreviewSpatialBuckets: new Map([['-1,1', nodes.slice(1)]])};
  const query = lift({CONST, renderDeriveCache:cache, documentContentRevision:8, currentDocumentSceneNodes:nodes},
    ['documentHitSceneNodes'], 'documentHitSceneNodes');
  const x = -20, y = CONST.SCENE_DOC_SPATIAL_CELL + 50;
  assert.deepEqual(query(page, x, y), [nodes[1], nodes[2]]);
  assert.deepEqual(query(page, 10, 7), []);
  assert.equal(query(page, -0.01, 7), nodes);
  assert.equal(query({id:'other'}, x, y), nodes);
  cache.rev = 7;
  assert.equal(query(page, x, y), nodes);
  cache.rev = 8;
  cache.documentSceneNodes = [...nodes];
  assert.equal(query(page, x, y), nodes);
});
