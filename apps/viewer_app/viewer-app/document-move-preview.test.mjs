import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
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
    transformPointerSample: e => e, scenePointFromClient: (worldX, worldY) => ({ worldX, worldY }),
    movableDocumentRootIdsForSelection: ids => ids, duplicateDocumentRootIds: () => ['b'],
    captureLocalHistoryCursor: () => ({ undoLength: 0 }), duplicatedDocumentPrimaryRootId: () => 'b',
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
  const update = lift(env, ['documentMovePreviewForDrag', 'activateAltDuplicateNodeDrag', 'rollbackAltDuplicateNodeDrag',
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
