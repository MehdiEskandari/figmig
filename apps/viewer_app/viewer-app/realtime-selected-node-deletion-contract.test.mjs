import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { createSelectionController } from '../state/selection-controller.js';
import { canvasSelectionAccessibilitySemantics } from './canvas-accessibility-utils.js';
import { createSelectionShortcutUtils } from './selection-shortcut-utils.js';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  assert.notEqual(end, -1, `missing source marker: ${endMarker}`);
  return viewerSource.slice(start, end);
}

function injectedRealtimeNodeApply(nodeById, syncNodeRecord) {
  const applySource = sourceBetween(
    'function applyRealtimeNodeEntry(nodeId, value)',
    'function handleRealtimeMutationsAcknowledged(event)',
  );
  return Function(
    'nodeById',
    'syncNodeRecord',
    'realtimeNodeCollectionsNeedRebuild',
    `"use strict";
      let applyingRealtimeUpdate = false;
      ${applySource}
      return {
        applyRealtimeNodeEntry,
        applyingRealtimeUpdate: () => applyingRealtimeUpdate,
      };`,
  )(
    nodeById,
    syncNodeRecord,
    (previousNode, nextNode) => previousNode !== nextNode,
  );
}

function injectedSelectionReconciler({
  state,
  nodeById,
  activeLayerTreeNodeExists,
  setMixedSceneCommandSelection,
  selectCurrentPageForInspector,
  awarenessEvents,
}) {
  const reconcileSource = sourceBetween(
    'function reconcileSelectionAfterRealtimeNodeStructure()',
    'function hydrateOfflineRealtimeSnapshot(rt)',
  );
  return Function(
    'state',
    'nodeById',
    'activeLayerTreeNodeExists',
    'returnToMoveToolAfterCreation',
    'setMixedSceneCommandSelection',
    'selectCurrentPageForInspector',
    'window',
    'CustomEvent',
    `"use strict"; ${reconcileSource}; return reconcileSelectionAfterRealtimeNodeStructure;`,
  )(
    state,
    nodeById,
    activeLayerTreeNodeExists,
    () => {},
    setMixedSceneCommandSelection,
    selectCurrentPageForInspector,
    {
      dispatchEvent(event) {
        awarenessEvents.push(event.detail);
      },
    },
    class InjectedCustomEvent {
      constructor(_type, options = {}) {
        this.detail = options.detail;
      }
    },
  );
}

function selectedNodeState() {
  return {
    pageId: 'page-1',
    selectedId: 'nested-selected',
    activeLocalObjectId: null,
    selectedLayerTreeId: 'nested-selected',
    selectedLayerTreeIds: ['nested-selected'],
    layerSelectionAnchorId: 'nested-selected',
    layerKeyboardNavigationActive: true,
    pendingScrollNodeId: 'nested-selected',
    pendingCenterNodeId: 'nested-selected',
    hoveredId: 'nested-selected',
    activeCommentId: 'comment-1',
    nodeDrag: { id: 'nested-selected' },
    nodeResize: { id: 'nested-selected' },
    documentNodePreview: { nodeId: 'nested-selected' },
    localTextEditor: null,
    vectorEditNodeId: null,
  };
}

test('selected nested-node tombstone falls back to one coherent page snapshot', () => {
  const state = selectedNodeState();
  const selectedNode = {
    id: 'nested-selected',
    pageId: 'page-1',
    parentId: 'parent-frame',
    type: 'RECTANGLE',
  };
  const nodeById = new Map([[selectedNode.id, selectedNode]]);
  const applyCalls = [];
  const realtimeApply = injectedRealtimeNodeApply(nodeById, (nodeId, nextNode) => {
    applyCalls.push({ nodeId, nextNode });
    if (nextNode) {
      nodeById.set(nodeId, nextNode);
    } else {
      nodeById.delete(nodeId);
    }
  });
  const publications = [];
  const selectionController = createSelectionController(state, {
    onCommit(result) {
      publications.push({
        url: { pageId: state.pageId, selectedId: result.after.selectedId },
        status: canvasSelectionAccessibilitySemantics({
          targetKind: result.after.targetKind,
          zoomPercent: 100,
        }).statusMessage,
        snapshot: result.after,
      });
    },
  });
  const awarenessEvents = [];
  const reconcileSelection = injectedSelectionReconciler({
    state,
    nodeById,
    activeLayerTreeNodeExists: () => false,
    setMixedSceneCommandSelection: () => false,
    selectCurrentPageForInspector: () => {
      selectionController.commit({
        targetKind: 'page',
        selectedId: state.pageId,
      });
      return true;
    },
    awarenessEvents,
  });

  assert.equal(realtimeApply.applyRealtimeNodeEntry(selectedNode.id, null), true);
  assert.equal(realtimeApply.applyingRealtimeUpdate(), false);
  assert.deepEqual(applyCalls, [{ nodeId: 'nested-selected', nextNode: null }]);
  assert.equal(nodeById.has(selectedNode.id), false);
  assert.equal(reconcileSelection(), true);

  assert.equal(publications.length, 1);
  assert.deepEqual(publications[0], {
    url: { pageId: 'page-1', selectedId: 'page-1' },
    status: 'Page selected. Zoom 100%.',
    snapshot: {
      targetKind: 'page',
      selectedId: 'page-1',
      activeLocalObjectId: null,
      selectedLayerTreeId: null,
      selectedLayerTreeIds: [],
      layerSelectionAnchorId: null,
      layerKeyboardNavigationActive: false,
      pendingScrollNodeId: null,
      pendingCenterNodeId: null,
      hoveredId: null,
      activeCommentId: null,
    },
  });
  assert.equal(state.nodeDrag, null);
  assert.equal(state.nodeResize, null);
  assert.equal(state.documentNodePreview, null);
  assert.deepEqual(awarenessEvents, [{ pageId: 'page-1' }]);

  const commandUtils = createSelectionShortcutUtils({
    state,
    buildLayerTreeForPage: () => ({ byId: new Map(), childrenById: new Map() }),
    currentPage: () => ({ id: 'page-1' }),
    selectedDocumentNodeIds: () => [],
    nodeById,
    localObjectForId: () => null,
    localObjectEffectivelyLocked: () => false,
  });
  assert.deepEqual(commandUtils.selectedDocumentCommandIds(), []);
  assert.deepEqual(commandUtils.selectedLocalCommandIds(), []);
});

test('nested multi-selection retains only surviving Layers owners', () => {
  const state = {
    ...selectedNodeState(),
    selectedLayerTreeIds: ['nested-selected', 'surviving-sibling'],
  };
  const nodeById = new Map([
    ['surviving-sibling', {
      id: 'surviving-sibling',
      pageId: 'page-1',
      parentId: 'parent-frame',
      type: 'RECTANGLE',
    }],
  ]);
  const selectionController = createSelectionController(state);
  const retainedSelections = [];
  const reconcileSelection = injectedSelectionReconciler({
    state,
    nodeById,
    activeLayerTreeNodeExists: (treeId) => treeId === 'surviving-sibling',
    setMixedSceneCommandSelection: (treeIds, options) => {
      retainedSelections.push({ treeIds, options });
      selectionController.commit({
        targetKind: 'doc',
        selectedId: treeIds[0],
        selectedLayerTreeId: treeIds[0],
        selectedLayerTreeIds: treeIds,
        layerSelectionAnchorId: treeIds[0],
        layerKeyboardNavigationActive: false,
      });
      return true;
    },
    selectCurrentPageForInspector: () => false,
    awarenessEvents: [],
  });

  assert.equal(reconcileSelection(), true);
  assert.deepEqual(retainedSelections, [{
    treeIds: ['surviving-sibling'],
    options: {
      primaryTreeId: 'surviving-sibling',
      preservePrimary: false,
      allowNonMovable: true,
      scroll: false,
      render: false,
    },
  }]);
  assert.equal(state.selectedId, 'surviving-sibling');
  assert.equal(state.selectedLayerTreeId, 'surviving-sibling');
  assert.deepEqual(state.selectedLayerTreeIds, ['surviving-sibling']);
});

test('peer tombstones stay out of local history and publish every surface in one turn', () => {
  const applyNode = sourceBetween(
    'function applyRealtimeNodeEntry(nodeId, value)',
    'function handleRealtimeMutationsAcknowledged(event)',
  );
  const syncNode = sourceBetween(
    'function syncNodeRecord(nodeId, nextNode)',
    'function applyMixedAutoLayoutEntries(nextEntries, options = {})',
  );
  const reconcile = sourceBetween(
    'function reconcileSelectionAfterRealtimeNodeStructure()',
    'function hydrateOfflineRealtimeSnapshot(rt)',
  );
  const realtimeBinding = sourceBetween(
    'function bindRealtimeMutationMirror()',
    'function renderAfterRealtimePageMutation(previousPageId)',
  );
  const nodeObserver = realtimeBinding.slice(
    realtimeBinding.indexOf('rt.nodes.observeDeep'),
    realtimeBinding.indexOf('rt.meta.observeDeep'),
  );
  const selectionCommit = sourceBetween(
    'const selectionController = createSelectionController(state, {',
    'const performanceAuditBeaconEnabled',
  );
  const renderCanvas = sourceBetween(
    'function renderCanvas(forceFit = false, options = {})',
    'function render(forceFit = false, canvasOptions = {})',
  );

  assert.match(
    applyNode,
    /applyingRealtimeUpdate = true;[\s\S]*syncNodeRecord\(nodeId, null\)[\s\S]*applyingRealtimeUpdate = wasApplyingRealtimeUpdate/,
  );
  assert.match(
    syncNode,
    /if \(!applyingRealtimeUpdate && !localHistory\.applying && localHistory\.suppressRecordDepth === 0\) \{\s*pushLocalHistorySnapshot/,
  );
  assert.doesNotMatch(reconcile, /pushLocalHistorySnapshot|persistLocalScene/);
  assert.match(
    nodeObserver,
    /rebuildRealtimeNodeCollections\(\);\s*reconcileSelectionAfterRealtimeNodeStructure\(\);[\s\S]*renderSidebarPanel\(\)[\s\S]*renderCanvas\(false, \{ preserveCurrentCanvasOnPendingRaster: true \}\)/,
  );
  assert.doesNotMatch(nodeObserver, /requestAnimationFrame|setTimeout/);
  assert.match(
    selectionCommit,
    /if \(!bootstrapSelectionCommit\) \{\s*syncViewerLocationFromSelection\(result\);\s*\}\s*if \(!bootstrapSelectionCommit\) \{\s*syncCanvasApplicationAccessibilityTarget\(\{ announce: true \}\);\s*\}/,
  );
  assert.match(
    renderCanvas,
    /if \(!shouldSkipInspectorForCanvasRender\(options\)\) \{\s*renderInspector\(\)/,
  );
});
