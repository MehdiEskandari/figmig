import { createLayersDisclosureHarness } from './layers-disclosure-test-harness.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import * as Y from 'yjs';

import { createComponentPropertyHelpers } from '../core/component-properties.js';
import { createNodeOrderUtils } from '../core/node-order.js';
import { componentPropsWithVariableVariantBinding } from '../data/variable-variant-binding.js';
import { canvasSelectionAccessibilitySemantics } from './canvas-accessibility-utils.js';
import { layerTreeDisplayOrderForParent } from './layer-tree-order-utils.js';
import { createPageFirstVisitReadiness } from './page-first-visit-readiness.js';
import {
  sharedRecordKeysFromEvents,
  sharedRecordToPlain,
  writeSharedRecord,
} from './realtime-record-map.js';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  assert.notEqual(end, -1, `missing source marker: ${endMarker}`);
  return viewerSource.slice(start, end);
}

function connectDocs(left, right) {
  Y.applyUpdateV2(right, Y.encodeStateAsUpdateV2(left), 'remote-bootstrap');
  Y.applyUpdateV2(left, Y.encodeStateAsUpdateV2(right), 'remote-bootstrap');
}

function position(index) {
  return `idx:${String(index).padStart(8, '0')}`;
}

function actualDocumentTileSpatialIndex() {
  const source = sourceBetween(
    'function documentSpatialCellsForRect(rect, fn)',
    '// Unique sceneNodes whose buckets overlap a rect, preserving scene order.',
  );
  return Function(
    'CONST',
    'sceneNodeEffectiveVisibleBounds',
    `"use strict";
      const documentTileSpatialRev = new Map();
      let documentTileBoundsMap = new Map();
      let documentTileBoundsPageId = '';
      let documentTileMaskScopeSignature = '';
      let documentTileMaskScopePageId = '';
      ${source}
      return {
        rebuildDocumentTileSpatialIndex,
        documentTileEffectiveRev,
      };`,
  )(
    { SCENE_DOC_SPATIAL_CELL: 512 },
    (sceneNode) => sceneNode?.worldBounds || null,
  );
}

function rectangle({
  id,
  parentId,
  pageId = 'page-1',
  index,
  name = id,
  color = '#000000',
}) {
  return {
    id,
    pageId,
    parentId,
    parentPosition: position(index),
    index,
    type: 'RECTANGLE',
    name,
    visible: true,
    locked: false,
    x: 20,
    y: 20,
    width: 120,
    height: 80,
    fills: [{ type: 'SOLID', color }],
  };
}

function componentStringValue(text) {
  return {
    type: 'STRING',
    boolValue: null,
    symbolId: null,
    text,
    numberValue: null,
  };
}

function createActualInstanceVariantRuntime({
  nodeById,
  childrenById,
  componentPropDefById,
  symbolDefaultComponentPropsCache,
  symbolVariantTextCache,
}) {
  const {
    canonicalComponentPropId,
    componentPropComparableValue,
    inheritedComponentPropStateForNode,
    mergeComponentPropEntries,
  } = createComponentPropertyHelpers({
    componentPropCanonicalCache: new Map(),
    componentPropDefById,
  });
  const source = sourceBetween(
    'function defaultComponentPropsForSymbolId(symbolId)',
    'function nodeComponentSummary(node)',
  );
  return Function(
    'nodeById',
    'childrenById',
    'componentPropDefById',
    'symbolDefaultComponentPropsCache',
    'symbolVariantTextCache',
    'canonicalComponentPropId',
    'componentPropComparableValue',
    'inheritedComponentPropStateForNode',
    'mergeComponentPropEntries',
    'componentPropsWithVariableVariantBinding',
    'resolveComponentPropertyVariableValueForNode',
    `"use strict";
      function activeVariableModesForNode() { return new Map(); }
      function prototypeVariableScalar() { return null; }
      function prototypePlaybackVariableRecord() { return null; }
      function symbolChildIds(nodeId) { return (childrenById.get(nodeId) || []).slice(); }
      function isComponentSetNode(node) {
        return node?.type === "COMPONENT_SET" || node?.kind === "COMPONENT_SET";
      }
      ${source}
      return {
        componentPropStateForInstanceNode,
        resolveVariantSymbolId,
      };`,
  )(
    nodeById,
    childrenById,
    componentPropDefById,
    symbolDefaultComponentPropsCache,
    symbolVariantTextCache,
    canonicalComponentPropId,
    componentPropComparableValue,
    inheritedComponentPropStateForNode,
    mergeComponentPropEntries,
    componentPropsWithVariableVariantBinding,
    (_node, _propertyType, value) => value,
  );
}

function createRealtimeOrderingHarness({
  baselineNodes,
  page,
  selectedId,
  nestedParentId = '',
  surfaceSnapshotExtra = null,
}) {
  const left = new Y.Doc();
  const right = new Y.Doc();
  const leftNodes = left.getMap('nodes');
  const rightNodes = right.getMap('nodes');
  left.transact(() => {
    baselineNodes.forEach((node) => {
      writeSharedRecord(leftNodes, node.id, node, {
        createMap: () => new Y.Map(),
        createText: () => new Y.Text(),
      });
    });
  }, 'baseline');
  connectDocs(left, right);

  const nodes = baselineNodes.map((node) => structuredClone(node));
  const data = {
    pages: [structuredClone(page)],
    stats: { nodeCount: nodes.length, pageCount: 1 },
  };
  const nodeById = new Map();
  const pageById = new Map(data.pages.map((entry) => [entry.id, entry]));
  const initialNodeById = new Map(nodes.map((node) => [node.id, structuredClone(node)]));
  const childrenById = new Map();
  const instancesByMasterId = new Map();
  const pageNodeIds = new Map();
  const componentPropDefById = new Map();
  const styleNodeByRef = new Map();
  const depthCache = new Map([['stale-depth', 1]]);
  const orderPathCache = new Map([['stale-order', ['idx:99999999']]]);
  const overridePathCache = new Map([['stale-override', ['x']]]);
  const instanceDataCache = new Map([['stale-instance', {}]]);
  const vectorWrapperShapeKindCache = new Map([['stale-vector', 'rectangle']]);
  const symbolDefaultComponentPropsCache = new Map([['stale-symbol-default', {}]]);
  const symbolVariantTextCache = new Map([['stale-symbol-text', {}]]);
  const layerTreeCacheByPageId = new Map([[page.id, { stale: true }]]);
  const { compareNodeTreeOrder, renderOrderComparatorWithAncestorPriority } = createNodeOrderUtils({
    getNodeById: (nodeId) => nodeById.get(nodeId),
    orderPathCache,
  });
  const state = {
    pageId: page.id,
    selectedId,
    selectedLayerTreeId: selectedId,
    selectedLayerTreeIds: [selectedId],
    viewport: { scale: 1.25, panX: 240, panY: -120 },
  };
  const disclosure = createLayersDisclosureHarness(state.pageId);
  const localHistory = {
    entries: [{ label: 'local-before-peer' }],
    index: 0,
  };
  const publications = [];
  const publishOrder = [];
  let localPersistenceWrites = 0;
  let componentRefreshes = 0;
  const selectedStatus = () => canvasSelectionAccessibilitySemantics({
    targetKind: 'doc',
    selectionEntries: [{ owner: 'document', sourceId: state.selectedId }],
    zoomPercent: Math.round(state.viewport.scale * 100),
  }).statusMessage;
  const surfaceSnapshot = () => {
    const activePage = data.pages.find((entry) => entry.id === state.pageId);
    const selected = nodeById.get(state.selectedId);
    const paintOrder = (pageNodeIds.get(activePage.id) || [])
      .map((nodeId) => nodeById.get(nodeId))
      .filter((node) => node?.visible !== false)
      .sort(renderOrderComparatorWithAncestorPriority(nodeById))
      .map((node) => node.id);
    const layerOrder = nestedParentId
      ? layerTreeDisplayOrderForParent(
        childrenById.get(nestedParentId) || [],
        nodeById.get(nestedParentId),
      )
      : (activePage.topLevelIds || []).slice();
    return {
      paintOrder,
      layerOrder,
      selected: selected && {
        id: selected.id,
        name: selected.name,
        color: selected.fills?.[0]?.color,
      },
      selection: {
        selectedId: state.selectedId,
        selectedLayerTreeId: state.selectedLayerTreeId,
        selectedLayerTreeIds: state.selectedLayerTreeIds.slice(),
      },
      viewport: { ...state.viewport },
      url: `#page=${state.pageId}&selection=${state.selectedId}`,
      status: selectedStatus(),
      pageNodeCount: activePage.nodeCount,
      statsNodeCount: data.stats.nodeCount,
      ...(typeof surfaceSnapshotExtra === 'function'
        ? surfaceSnapshotExtra({
          data,
          nodeById,
          childrenById,
          pageNodeIds,
          state,
          disclosure,
        })
        : {}),
    };
  };

  const rebuildSource = sourceBetween(
    'function rebuildNodeCollections()',
    'function cloneHistoryValue(value)',
  );
  const syncSceneMetadataSource = sourceBetween(
    'function syncSceneMetadata(',
    'function assetPreviewMarkupForEntry(entry)',
  );
  const rebuildPredicateSource = sourceBetween(
    'function realtimeNodeCollectionsNeedRebuild(previousNode, nextNode)',
    'function rebuildRealtimeNodeCollections()',
  );
  const rebuildRealtimeSource = sourceBetween(
    'function rebuildRealtimeNodeCollections()',
    'function reconcileSelectionAfterRealtimeNodeStructure()',
  );
  const applySource = sourceBetween(
    'function applyRealtimeNodeEntry(nodeId, value)',
    'function handleRealtimeMutationsAcknowledged(event)',
  );
  const applySnapshotSource = sourceBetween(
    'function applyRealtimeNodeSnapshot(nodesMap)',
    'function applyRealtimeNodeEntry(nodeId, value)',
  );
  const clearCachesSource = sourceBetween(
    'function clearDerivedNodeCaches(options = {})',
    'function finalizeInteractiveDerivedCaches()',
  );
  const realtimeBinding = sourceBetween(
    'function bindRealtimeMutationMirror()',
    'function renderAfterRealtimePageMutation(previousPageId)',
  );
  const nodeObserverSource = realtimeBinding.slice(
    realtimeBinding.indexOf('rt.nodes.observeDeep'),
    realtimeBinding.indexOf('rt.meta.observeDeep'),
  );

  const runtime = Function(
    'nodes',
    'data',
    'nodeById',
    'pageById',
    'initialNodeById',
    'childrenById',
    'instancesByMasterId',
    'pageNodeIds',
    'componentPropDefById',
    'styleNodeByRef',
    'providerFillStyleById',
    'compareNodeTreeOrder',
    'orderPathCache',
    'depthCache',
    'overridePathCache',
    'instanceDataCache',
    'vectorWrapperShapeKindCache',
    'vectorWrapperShapeKindNodeCache',
    'symbolDefaultComponentPropsCache',
    'symbolVariantTextCache',
    'layerTreeCacheByPageId',
    'orderedVisiblePageDocumentNodesCache',
    'pageFirstVisitReadiness',
    'rt',
    'sharedRecordKeysFromEvents',
    'sharedRecordToPlain',
    'commitNodeRecord',
    'renderSidebarPanel',
    'renderCanvas',
    'clearSceneDocumentTileDeferredBackfill',
    'clearSceneDocumentTileImageCache',
    'clearSceneDocumentNodeImageCache',
    'buildComponentBrowserEntries',
    'reconcileSelectionAfterRealtimeNodeStructure',
    'noteLocalPersistenceWrite',
    `"use strict";
      let applyingRealtimeUpdate = false;
      let sceneGraphView = { revision: "stale" };
      let documentContentRevision = 20;
      function persistLocalScene() { noteLocalPersistenceWrite(); }
      function applyNodeStyleRefs(node) { return node; }
      function repairLegacyEmptyDetachedInstance(node) { return node; }
      function syncActiveDocumentTextEditorFromRealtime() {}
      function cloneNodeRecord(node) { return structuredClone(node); }
      function textContentForNode(node) { return String(node?.text || node?.characters || ""); }
      function syncNodeRecord(nodeId, nextNode) {
        return commitNodeRecord(nodeId, nextNode, applyingRealtimeUpdate);
      }
      function autoLayoutInfo() { return null; }
      function reconcilePrototypeInteractionStateAfterHistoryRestore() {}
      ${rebuildSource}
      ${syncSceneMetadataSource}
      ${rebuildPredicateSource}
      ${rebuildRealtimeSource}
      ${applySnapshotSource}
      ${applySource}
      ${clearCachesSource}
      rebuildNodeCollections();
      syncSceneMetadata();
      ${nodeObserverSource}
      return {
        applyRealtimeNodeSnapshot,
        documentContentRevision: () => documentContentRevision,
        sceneGraphView: () => sceneGraphView,
      };`,
  )(
    nodes,
    data,
    nodeById,
    pageById,
    initialNodeById,
    childrenById,
    instancesByMasterId,
    pageNodeIds,
    componentPropDefById,
    styleNodeByRef,
    new Map(), // This ordering fixture has no external provider catalog.
    compareNodeTreeOrder,
    orderPathCache,
    depthCache,
    overridePathCache,
    instanceDataCache,
    vectorWrapperShapeKindCache,
    new WeakMap(),
    symbolDefaultComponentPropsCache,
    symbolVariantTextCache,
    layerTreeCacheByPageId,
    new Map(),
    createPageFirstVisitReadiness(data.pages.map((entry) => entry.id)),
    { nodes: leftNodes },
    sharedRecordKeysFromEvents,
    sharedRecordToPlain,
    (nodeId, nextNode, applyingRealtimeUpdate) => {
      assert.equal(applyingRealtimeUpdate, true);
      const index = nodes.findIndex((node) => node.id === nodeId);
      if (nextNode) {
        if (index === -1) nodes.push(nextNode);
        else nodes[index] = nextNode;
        nodeById.set(nodeId, nextNode);
      } else {
        if (index !== -1) nodes.splice(index, 1);
        nodeById.delete(nodeId);
      }
      publishOrder.push(`sync:${nodeId}`);
      return true;
    },
    () => {
      publishOrder.push('layers');
      publications.push({ surface: 'layers', snapshot: surfaceSnapshot() });
    },
    (forceFit, options) => {
      publishOrder.push('canvas-inspector-status');
      publications.push({
        surface: 'canvas-inspector-status',
        forceFit,
        options,
        snapshot: surfaceSnapshot(),
      });
    },
    () => publishOrder.push('clear-derived'),
    () => publishOrder.push('clear-tile-images'),
    () => publishOrder.push('clear-node-images'),
    () => {
      componentRefreshes += 1;
      publishOrder.push('components');
    },
    () => {
      assert.equal(nodeById.has(state.selectedId), true);
      publishOrder.push('selection-stable');
      return false;
    },
    () => {
      localPersistenceWrites += 1;
    },
  );

  const localUndo = new Y.UndoManager([leftNodes], {
    trackedOrigins: new Set(['viewer-node']),
  });

  return {
    left,
    right,
    rightNodes,
    state,
    disclosure,
    data,
    nodes,
    nodeById,
    childrenById,
    componentPropDefById,
    caches: {
      depthCache,
      orderPathCache,
      overridePathCache,
      instanceDataCache,
      vectorWrapperShapeKindCache,
      symbolDefaultComponentPropsCache,
      symbolVariantTextCache,
      layerTreeCacheByPageId,
    },
    localHistory,
    localUndo,
    publications,
    publishOrder,
    runtime,
    applyPeerTransaction(callback) {
      const leftVector = Y.encodeStateVector(left);
      right.transact(callback, 'peer-node-order');
      Y.applyUpdateV2(
        left,
        Y.encodeStateAsUpdateV2(right, leftVector),
        'remote-peer',
      );
    },
    localPersistenceWrites: () => localPersistenceWrites,
    componentRefreshes: () => componentRefreshes,
    destroy() {
      localUndo.destroy();
      left.destroy();
      right.destroy();
    },
  };
}

function assertCommonPublication(harness, expected) {
  assert.equal(harness.publications.length, 2);
  assert.equal(harness.publications[0].surface, 'layers');
  assert.equal(harness.publications[1].surface, 'canvas-inspector-status');
  assert.equal(harness.publications[1].forceFit, false);
  assert.deepEqual(harness.publications[1].options, {
    preserveCurrentCanvasOnPendingRaster: true,
  });
  for (const publication of harness.publications) {
    assert.deepEqual(publication.snapshot.paintOrder, expected.paintOrder);
    assert.deepEqual(publication.snapshot.layerOrder, expected.layerOrder);
    assert.deepEqual(publication.snapshot.selection, expected.selection);
    assert.deepEqual(publication.snapshot.viewport, {
      scale: 1.25,
      panX: 240,
      panY: -120,
    });
    assert.equal(publication.snapshot.url, expected.url);
    assert.equal(publication.snapshot.status, '1 item selected. Zoom 125%.');
    assert.equal(publication.snapshot.pageNodeCount, expected.pageNodeCount);
    assert.equal(publication.snapshot.statsNodeCount, expected.pageNodeCount);
  }
  assert.equal(harness.runtime.documentContentRevision(), 21);
  assert.equal(harness.runtime.sceneGraphView(), null);
  assert.equal(harness.caches.orderPathCache.has('stale-order'), false);
  Object.entries(harness.caches)
    .filter(([name]) => name !== 'orderPathCache')
    .forEach(([, cache]) => assert.equal(cache.size, 0));
  assert.equal(harness.componentRefreshes(), 1);
  assert.deepEqual(harness.localHistory, {
    entries: [{ label: 'local-before-peer' }],
    index: 0,
  });
  assert.equal(harness.localUndo.undoStack.length, 0);
  assert.equal(harness.localUndo.redoStack.length, 0);
  assert.equal(harness.localPersistenceWrites(), 0);
  assert.equal(harness.publishOrder.at(-2), 'layers');
  assert.equal(harness.publishOrder.at(-1), 'canvas-inspector-status');
}

test('remote top-level insertion publishes matching canvas and Layers order in one turn', () => {
  const page = {
    id: 'page-1',
    name: 'Active page',
    topLevelIds: ['front', 'middle', 'back'],
    nodeCount: 3,
  };
  const back = rectangle({ id: 'back', parentId: page.id, index: 0, color: '#ff0000' });
  const middle = rectangle({ id: 'middle', parentId: page.id, index: 1, color: '#00ff00' });
  const front = rectangle({ id: 'front', parentId: page.id, index: 2, color: '#0000ff' });
  const harness = createRealtimeOrderingHarness({
    baselineNodes: [back, middle, front],
    page,
    selectedId: middle.id,
  });
  const inserted = rectangle({
    id: 'inserted',
    parentId: page.id,
    index: 1,
    name: 'Inserted by peer',
    color: '#ff00ff',
  });

  harness.applyPeerTransaction(() => {
    [
      back,
      inserted,
      { ...middle, index: 2, parentPosition: position(2) },
      { ...front, index: 3, parentPosition: position(3) },
    ].forEach((node) => {
      writeSharedRecord(harness.rightNodes, node.id, node, {
        createMap: () => new Y.Map(),
        createText: () => new Y.Text(),
      });
    });
  });

  assertCommonPublication(harness, {
    paintOrder: ['back', 'inserted', 'middle', 'front'],
    layerOrder: ['front', 'middle', 'inserted', 'back'],
    selection: {
      selectedId: 'middle',
      selectedLayerTreeId: 'middle',
      selectedLayerTreeIds: ['middle'],
    },
    url: '#page=page-1&selection=middle',
    pageNodeCount: 4,
  });
  assert.deepEqual(harness.data.pages[0].topLevelIds, [
    'front',
    'middle',
    'inserted',
    'back',
  ]);
  harness.destroy();
});

test('remote nested sibling reorder keeps selection and reverses Layers from paint order once', () => {
  const page = {
    id: 'page-1',
    name: 'Active page',
    topLevelIds: ['frame'],
    nodeCount: 4,
  };
  const frame = {
    ...rectangle({ id: 'frame', parentId: page.id, index: 0, color: '#ffffff' }),
    type: 'FRAME',
    name: 'Parent frame',
  };
  const back = rectangle({ id: 'back', parentId: frame.id, index: 0, color: '#ff0000' });
  const middle = rectangle({ id: 'middle', parentId: frame.id, index: 1, color: '#00ff00' });
  const front = rectangle({ id: 'front', parentId: frame.id, index: 2, color: '#0000ff' });
  const harness = createRealtimeOrderingHarness({
    baselineNodes: [frame, back, middle, front],
    page,
    selectedId: middle.id,
    nestedParentId: frame.id,
  });

  harness.applyPeerTransaction(() => {
    [
      { ...middle, index: 0, parentPosition: position(0) },
      { ...front, index: 1, parentPosition: position(1) },
      { ...back, index: 2, parentPosition: position(2) },
    ].forEach((node) => {
      writeSharedRecord(harness.rightNodes, node.id, node, {
        createMap: () => new Y.Map(),
        createText: () => new Y.Text(),
      });
    });
  });

  assertCommonPublication(harness, {
    paintOrder: ['frame', 'middle', 'front', 'back'],
    layerOrder: ['back', 'front', 'middle'],
    selection: {
      selectedId: 'middle',
      selectedLayerTreeId: 'middle',
      selectedLayerTreeIds: ['middle'],
    },
    url: '#page=page-1&selection=middle',
    pageNodeCount: 4,
  });
  assert.deepEqual(harness.childrenById.get(frame.id), ['middle', 'front', 'back']);
  harness.destroy();
});

test('remote selected-node reparent publishes ancestry, geometry, and inspector parent atomically', () => {
  const page = {
    id: 'page-1',
    name: 'Active page',
    topLevelIds: ['target-parent', 'source-parent'],
    nodeCount: 7,
  };
  const sourceParent = {
    ...rectangle({
      id: 'source-parent',
      parentId: page.id,
      index: 0,
      name: 'Source parent',
      color: '#eeeeee',
    }),
    type: 'FRAME',
    x: 0,
    y: 0,
    width: 300,
    height: 260,
  };
  const targetParent = {
    ...rectangle({
      id: 'target-parent',
      parentId: page.id,
      index: 1,
      name: 'Target parent',
      color: '#dddddd',
    }),
    type: 'FRAME',
    x: 400,
    y: 100,
    width: 320,
    height: 280,
  };
  const sourceBack = rectangle({
    id: 'source-back',
    parentId: sourceParent.id,
    index: 0,
    color: '#880000',
  });
  const selected = {
    ...rectangle({
      id: 'selected',
      parentId: sourceParent.id,
      index: 1,
      name: 'Selected child',
      color: '#00aa00',
    }),
    x: 40,
    y: 50,
    width: 90,
    height: 70,
    constraints: { horizontal: 'RIGHT', vertical: 'BOTTOM' },
    localTransform: { m00: 1, m01: 0, m02: 40, m10: 0, m11: 1, m12: 50 },
    absoluteTransform: { m00: 1, m01: 0, m02: 40, m10: 0, m11: 1, m12: 50 },
  };
  const sourceFront = rectangle({
    id: 'source-front',
    parentId: sourceParent.id,
    index: 2,
    color: '#ff8888',
  });
  const targetBack = rectangle({
    id: 'target-back',
    parentId: targetParent.id,
    index: 0,
    color: '#000088',
  });
  const targetFront = rectangle({
    id: 'target-front',
    parentId: targetParent.id,
    index: 1,
    color: '#8888ff',
  });
  const harness = createRealtimeOrderingHarness({
    baselineNodes: [
      sourceParent,
      sourceBack,
      selected,
      sourceFront,
      targetParent,
      targetBack,
      targetFront,
    ],
    page,
    selectedId: selected.id,
    surfaceSnapshotExtra({ nodeById, childrenById }) {
      const selectedNode = nodeById.get(selected.id);
      const selectedParent = nodeById.get(selectedNode.parentId);
      const ancestry = [];
      let cursor = selectedNode;
      while (cursor) {
        ancestry.push(cursor.id);
        cursor = cursor.parentId === page.id
          ? { id: page.id, parentId: '' }
          : nodeById.get(cursor.parentId);
      }
      return {
        ancestry,
        sourceChildren: (childrenById.get(sourceParent.id) || []).slice(),
        targetChildren: (childrenById.get(targetParent.id) || []).slice(),
        sourceLayerOrder: layerTreeDisplayOrderForParent(
          childrenById.get(sourceParent.id) || [],
          nodeById.get(sourceParent.id),
        ),
        targetLayerOrder: layerTreeDisplayOrderForParent(
          childrenById.get(targetParent.id) || [],
          nodeById.get(targetParent.id),
        ),
        worldGeometry: {
          x: selectedNode.x,
          y: selectedNode.y,
          width: selectedNode.width,
          height: selectedNode.height,
          absoluteX: selectedNode.absoluteTransform?.m02,
          absoluteY: selectedNode.absoluteTransform?.m12,
        },
        inspectorParent: {
          id: selectedParent?.id,
          name: selectedParent?.name,
          localX: selectedNode.localTransform?.m02,
          localY: selectedNode.localTransform?.m12,
          constraints: selectedNode.constraints,
        },
      };
    },
  });
  const reparented = {
    ...selected,
    parentId: targetParent.id,
    parentPosition: position(1),
    index: 1,
    x: 460,
    y: 170,
    localTransform: { ...selected.localTransform, m02: 60, m12: 70 },
    absoluteTransform: { ...selected.absoluteTransform, m02: 460, m12: 170 },
  };

  harness.applyPeerTransaction(() => {
    [
      sourceBack,
      { ...sourceFront, index: 1, parentPosition: position(1) },
      targetBack,
      reparented,
      { ...targetFront, index: 2, parentPosition: position(2) },
    ].forEach((node) => {
      writeSharedRecord(harness.rightNodes, node.id, node, {
        createMap: () => new Y.Map(),
        createText: () => new Y.Text(),
      });
    });
  });

  assertCommonPublication(harness, {
    paintOrder: [
      'source-parent',
      'source-back',
      'source-front',
      'target-parent',
      'target-back',
      'selected',
      'target-front',
    ],
    layerOrder: ['target-parent', 'source-parent'],
    selection: {
      selectedId: 'selected',
      selectedLayerTreeId: 'selected',
      selectedLayerTreeIds: ['selected'],
    },
    url: '#page=page-1&selection=selected',
    pageNodeCount: 7,
  });
  for (const publication of harness.publications) {
    assert.deepEqual(publication.snapshot.ancestry, [
      'selected',
      'target-parent',
      'page-1',
    ]);
    assert.deepEqual(publication.snapshot.sourceChildren, [
      'source-back',
      'source-front',
    ]);
    assert.deepEqual(publication.snapshot.targetChildren, [
      'target-back',
      'selected',
      'target-front',
    ]);
    assert.deepEqual(publication.snapshot.sourceLayerOrder, [
      'source-front',
      'source-back',
    ]);
    assert.deepEqual(publication.snapshot.targetLayerOrder, [
      'target-front',
      'selected',
      'target-back',
    ]);
    assert.deepEqual(publication.snapshot.worldGeometry, {
      x: 460,
      y: 170,
      width: 90,
      height: 70,
      absoluteX: 460,
      absoluteY: 170,
    });
    assert.deepEqual(publication.snapshot.inspectorParent, {
      id: 'target-parent',
      name: 'Target parent',
      localX: 60,
      localY: 70,
      constraints: { horizontal: 'RIGHT', vertical: 'BOTTOM' },
    });
  }
  harness.destroy();
});

test('Videos fixture remote clipped reparent and sibling reorder invalidate paint ownership atomically', () => {
  // Bounded branch from imported Videos fixture job
  // 1f0f7e9c9d20417a80896ff80c4d9f9c, page 32:1262
  // "🤳🏽 Social media drag interactions". Both Social frames clip their
  // children; Bottom information1 is a selected vertical Auto Layout frame.
  const pageId = '32:1262';
  const page = {
    id: pageId,
    name: '🤳🏽 Social media drag interactions',
    topLevelIds: ['62:3100', '62:3070'],
    nodeCount: 12,
  };
  const fixtureNode = ({
    id,
    parentId,
    parentPosition,
    index,
    name,
    x,
    y,
    width,
    height,
    type = 'FRAME',
    ...extra
  }) => ({
    id,
    pageId,
    parentId,
    parentPosition,
    index,
    type,
    name,
    visible: true,
    locked: false,
    x,
    y,
    width,
    height,
    fills: [],
    ...extra,
  });
  const sourceParent = fixtureNode({
    id: '62:3070',
    parentId: pageId,
    parentPosition: '$',
    index: 1141,
    name: 'Social/1',
    x: 1960,
    y: 116,
    width: 240,
    height: 519,
    clipsContent: true,
  });
  const sourceVideo = fixtureNode({
    id: '62:3071',
    parentId: sourceParent.id,
    parentPosition: '+O',
    index: 1142,
    name: 'Video1',
    x: 1960,
    y: 116,
    width: 240,
    height: 519,
    clipsContent: true,
  });
  const selected = fixtureNode({
    id: '62:3073',
    parentId: sourceParent.id,
    parentPosition: '+h',
    index: 1144,
    name: 'Bottom information1',
    x: 1960,
    y: 544,
    width: 240,
    height: 43,
    layoutMode: 'VERTICAL',
    stackMode: 'VERTICAL',
    itemSpacing: 8,
    paddingLeft: 8,
    paddingRight: 8,
    paddingTop: 8,
    paddingBottom: 8,
    verticalConstraint: 'MAX',
    constraints: { vertical: 'MAX' },
    localTransform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 428 },
    absoluteTransform: { m00: 1, m01: 0, m02: 1960, m10: 0, m11: 1, m12: 544 },
  });
  const selectedBack = fixtureNode({
    id: '62:3074',
    parentId: selected.id,
    parentPosition: '!',
    index: 1145,
    name: 'Rectangle 497',
    x: 1968,
    y: 552,
    width: 140,
    height: 8,
    type: 'RECTANGLE',
    fills: [{ type: 'SOLID', color: '#ffffff' }],
  });
  const selectedFront = fixtureNode({
    id: '62:3075',
    parentId: selected.id,
    parentPosition: '"',
    index: 1146,
    name: 'Rectangle 498',
    x: 1968,
    y: 568,
    width: 64,
    height: 8,
    type: 'RECTANGLE',
    fills: [{ type: 'SOLID', color: '#ffffff' }],
  });
  const sourceNavigation = fixtureNode({
    id: '62:3091',
    parentId: sourceParent.id,
    parentPosition: '+f',
    index: 1149,
    name: 'Navigation',
    x: 1960,
    y: 587,
    width: 240,
    height: 48,
    clipsContent: true,
    fills: [{ type: 'SOLID', color: '#000000' }],
  });
  const sourceProfile = fixtureNode({
    id: '223:1878',
    parentId: sourceParent.id,
    parentPosition: '+i',
    index: 1207,
    name: 'Profile Picture1',
    x: 2149,
    y: 415,
    width: 38,
    height: 49,
    clipsContent: true,
  });
  const targetParent = fixtureNode({
    id: '62:3100',
    parentId: pageId,
    parentPosition: '%',
    index: 1157,
    name: 'Social/2',
    x: 2235,
    y: 116,
    width: 240,
    height: 519,
    clipsContent: true,
  });
  const targetVideo = fixtureNode({
    id: '62:3101',
    parentId: targetParent.id,
    parentPosition: '+O',
    index: 1158,
    name: 'Video2',
    x: 2234.266113,
    y: 116,
    width: 240,
    height: 519,
    clipsContent: true,
  });
  const targetInformation = fixtureNode({
    id: '223:1975',
    parentId: targetParent.id,
    parentPosition: '+i',
    index: 1220,
    name: 'Bottom information2',
    x: 2235.266113,
    y: 544,
    width: 240,
    height: 43,
    clipsContent: true,
    layoutMode: 'VERTICAL',
    stackMode: 'VERTICAL',
  });
  const targetProfile = fixtureNode({
    id: '223:1981',
    parentId: targetParent.id,
    parentPosition: '+j',
    index: 1226,
    name: 'Profile Picture2',
    x: 2425,
    y: 416,
    width: 40,
    height: 40,
  });
  const targetNavigation = fixtureNode({
    id: '527:3203',
    parentId: targetParent.id,
    parentPosition: '+k',
    index: 1587,
    name: 'Navigation',
    x: 2235,
    y: 587,
    width: 240,
    height: 48,
    clipsContent: true,
    fills: [{ type: 'SOLID', color: '#000000' }],
  });
  const baselineNodes = [
    sourceParent,
    sourceVideo,
    selected,
    selectedBack,
    selectedFront,
    sourceNavigation,
    sourceProfile,
    targetParent,
    targetVideo,
    targetInformation,
    targetProfile,
    targetNavigation,
  ];
  const spatial = actualDocumentTileSpatialIndex();
  const tileRect = { x: 1536, y: 0, width: 1024, height: 1024 };
  let harness;
  const sceneNodes = () => Array.from(harness.nodeById.values()).map((node) => ({
    id: node.id,
    sourceId: node.id,
    sourceNode: node,
    worldBounds: {
      x: node.x,
      y: node.y,
      width: node.width,
      height: node.height,
    },
  }));
  const clipOwnerFor = (nodeId, nodeById) => {
    let cursor = nodeById.get(nodeId);
    const seen = new Set();
    while (cursor?.parentId && !seen.has(cursor.parentId)) {
      seen.add(cursor.parentId);
      cursor = nodeById.get(cursor.parentId);
      if (cursor?.clipsContent === true) return cursor.id;
    }
    return null;
  };
  harness = createRealtimeOrderingHarness({
    baselineNodes,
    page,
    selectedId: selected.id,
    surfaceSnapshotExtra({ nodeById, childrenById, state, disclosure }) {
      spatial.rebuildDocumentTileSpatialIndex(pageId, sceneNodes());
      const selectedNode = nodeById.get(selected.id);
      const selectedParent = nodeById.get(selectedNode.parentId);
      return {
        tileRevision: spatial.documentTileEffectiveRev(tileRect),
        sourceChildren: (childrenById.get(sourceParent.id) || []).slice(),
        targetChildren: (childrenById.get(targetParent.id) || []).slice(),
        sourceLayerOrder: layerTreeDisplayOrderForParent(
          childrenById.get(sourceParent.id) || [],
          nodeById.get(sourceParent.id),
        ),
        targetLayerOrder: layerTreeDisplayOrderForParent(
          childrenById.get(targetParent.id) || [],
          nodeById.get(targetParent.id),
        ),
        selectedChildLayerOrder: layerTreeDisplayOrderForParent(
          childrenById.get(selected.id) || [],
          nodeById.get(selected.id),
        ),
        clipOwners: {
          selected: clipOwnerFor(selected.id, nodeById),
          back: clipOwnerFor(selectedBack.id, nodeById),
          front: clipOwnerFor(selectedFront.id, nodeById),
        },
        selectedWorldGeometry: {
          x: selectedNode.x,
          y: selectedNode.y,
          width: selectedNode.width,
          height: selectedNode.height,
          absoluteX: selectedNode.absoluteTransform?.m02,
          absoluteY: selectedNode.absoluteTransform?.m12,
        },
        inspectorParent: {
          id: selectedParent?.id,
          name: selectedParent?.name,
          localX: selectedNode.localTransform?.m02,
          localY: selectedNode.localTransform?.m12,
          layoutMode: selectedNode.layoutMode,
          verticalConstraint: selectedNode.verticalConstraint,
        },
        expanded: disclosure.snapshot().sort(),
      };
    },
  });
  harness.disclosure.replace([sourceParent.id, targetParent.id, selected.id]);
  spatial.rebuildDocumentTileSpatialIndex(pageId, sceneNodes());
  assert.equal(spatial.documentTileEffectiveRev(tileRect), 0);
  const reparented = {
    ...selected,
    parentId: targetParent.id,
    parentPosition: '+h',
    index: 1219,
    // Reparenting preserves world geometry; target-relative coordinates change.
    // Because the target clips, the selected branch becomes out-of-clip.
    localTransform: { ...selected.localTransform, m02: -275, m12: 428 },
  };

  harness.applyPeerTransaction(() => {
    [
      { ...sourceVideo, parentPosition: '+f' },
      { ...sourceNavigation, parentPosition: '+O' },
      reparented,
    ].forEach((node) => {
      writeSharedRecord(harness.rightNodes, node.id, node, {
        createMap: () => new Y.Map(),
        createText: () => new Y.Text(),
      });
    });
  });

  assertCommonPublication(harness, {
    paintOrder: [
      sourceParent.id,
      sourceNavigation.id,
      sourceVideo.id,
      sourceProfile.id,
      targetParent.id,
      targetVideo.id,
      selected.id,
      selectedBack.id,
      selectedFront.id,
      targetInformation.id,
      targetProfile.id,
      targetNavigation.id,
    ],
    layerOrder: [targetParent.id, sourceParent.id],
    selection: {
      selectedId: selected.id,
      selectedLayerTreeId: selected.id,
      selectedLayerTreeIds: [selected.id],
    },
    url: `#page=${pageId}&selection=${selected.id}`,
    pageNodeCount: 12,
  });
  for (const publication of harness.publications) {
    assert.ok(
      publication.snapshot.tileRevision > 0,
      'structural clip/order change must invalidate retained document tiles',
    );
    assert.deepEqual(publication.snapshot.sourceChildren, [
      sourceNavigation.id,
      sourceVideo.id,
      sourceProfile.id,
    ]);
    assert.deepEqual(publication.snapshot.targetChildren, [
      targetVideo.id,
      selected.id,
      targetInformation.id,
      targetProfile.id,
      targetNavigation.id,
    ]);
    assert.deepEqual(publication.snapshot.sourceLayerOrder, [
      sourceProfile.id,
      sourceVideo.id,
      sourceNavigation.id,
    ]);
    assert.deepEqual(publication.snapshot.targetLayerOrder, [
      targetNavigation.id,
      targetProfile.id,
      targetInformation.id,
      selected.id,
      targetVideo.id,
    ]);
    assert.deepEqual(publication.snapshot.selectedChildLayerOrder, [
      selectedBack.id,
      selectedFront.id,
    ]);
    assert.deepEqual(publication.snapshot.clipOwners, {
      selected: targetParent.id,
      back: targetParent.id,
      front: targetParent.id,
    });
    assert.deepEqual(publication.snapshot.selectedWorldGeometry, {
      x: 1960,
      y: 544,
      width: 240,
      height: 43,
      absoluteX: 1960,
      absoluteY: 544,
    });
    assert.deepEqual(publication.snapshot.inspectorParent, {
      id: targetParent.id,
      name: 'Social/2',
      localX: -275,
      localY: 428,
      layoutMode: 'VERTICAL',
      verticalConstraint: 'MAX',
    });
    assert.deepEqual(publication.snapshot.expanded, [
      sourceParent.id,
      selected.id,
      targetParent.id,
    ]);
  }

  // Simulate an obsolete local whole-node snapshot, then replay the
  // authoritative receiver Y.Map exactly as reload hydration does.
  const staleIndex = harness.nodes.findIndex((node) => node.id === selected.id);
  harness.nodes[staleIndex] = structuredClone(selected);
  harness.nodeById.set(selected.id, harness.nodes[staleIndex]);
  harness.runtime.applyRealtimeNodeSnapshot(harness.rightNodes);
  assert.equal(harness.nodeById.get(selected.id)?.parentId, targetParent.id);
  assert.equal(harness.nodeById.get(selected.id)?.localTransform?.m02, -275);
  assert.deepEqual(harness.childrenById.get(sourceParent.id), [
    sourceNavigation.id,
    sourceVideo.id,
    sourceProfile.id,
  ]);
  assert.deepEqual(harness.childrenById.get(targetParent.id), [
    targetVideo.id,
    selected.id,
    targetInformation.id,
    targetProfile.id,
    targetNavigation.id,
  ]);
  assert.equal(clipOwnerFor(selected.id, harness.nodeById), targetParent.id);
  assert.deepEqual({
    selectedId: harness.state.selectedId,
    selectedLayerTreeId: harness.state.selectedLayerTreeId,
    selectedLayerTreeIds: harness.state.selectedLayerTreeIds,
    viewport: harness.state.viewport,
    url: `#page=${harness.state.pageId}&selection=${harness.state.selectedId}`,
    status: canvasSelectionAccessibilitySemantics({
      targetKind: 'doc',
      selectionEntries: [{ owner: 'document', sourceId: harness.state.selectedId }],
      zoomPercent: Math.round(harness.state.viewport.scale * 100),
    }).statusMessage,
    expanded: harness.disclosure.snapshot().sort(),
  }, {
    selectedId: selected.id,
    selectedLayerTreeId: selected.id,
    selectedLayerTreeIds: [selected.id],
    viewport: { scale: 1.25, panX: 240, panY: -120 },
    url: `#page=${pageId}&selection=${selected.id}`,
    status: '1 item selected. Zoom 125%.',
    expanded: [sourceParent.id, selected.id, targetParent.id],
  });
  assert.equal(harness.localPersistenceWrites(), 0);
  assert.deepEqual(harness.localHistory, {
    entries: [{ label: 'local-before-peer' }],
    index: 0,
  });
  assert.equal(harness.localUndo.undoStack.length, 0);
  assert.equal(harness.localUndo.redoStack.length, 0);
  harness.destroy();
});

test('remote selected-instance variant override republishes materialized paint, Layers, and Inspector atomically', () => {
  // Bounded subset of imported fixture job
  // 0d3b1a4e4e5140318c71113cd6171a61: Radio-button instance 94:1960,
  // component set 94:2018, and its selected=false/true variants.
  const pageId = '94:1407';
  const propId = '3256432611:1346068354';
  const page = {
    id: pageId,
    name: 'Variable Playground',
    topLevelIds: ['94:2018', '94:1958'],
    nodeCount: 12,
  };
  const selectionParent = {
    ...rectangle({
      id: '94:1958',
      parentId: pageId,
      pageId,
      index: 0,
      name: 'Radio example',
      color: '#ffffff',
    }),
    type: 'FRAME',
    x: 80,
    y: 160,
    width: 400,
    height: 120,
  };
  const componentSet = {
    ...rectangle({
      id: '94:2018',
      parentId: pageId,
      pageId,
      index: 1,
      name: 'Radio-button',
      color: '#ffffff',
    }),
    type: 'FRAME',
    kind: 'COMPONENT_SET',
    width: 209,
    height: 145,
    componentPropDefs: [{
      id: propId,
      name: 'selected',
      type: 'VARIANT',
      sortPosition: '!_0',
      defaultValue: componentStringValue(''),
    }],
  };
  const unselectedVariant = {
    ...rectangle({
      id: '94:2019',
      parentId: componentSet.id,
      pageId,
      index: 0,
      name: 'selected=false',
      color: 'rgba(255, 255, 255, 1)',
    }),
    type: 'SYMBOL',
    width: 193,
    height: 48,
    variantProps: [{ defId: propId, value: 'false' }],
  };
  const unselectedCheckbox = {
    ...rectangle({
      id: '94:2020',
      parentId: unselectedVariant.id,
      pageId,
      index: 0,
      name: 'Checkbox',
      color: '',
    }),
    type: 'FRAME',
    width: 24,
    height: 24,
    fills: [],
  };
  const unselectedPill = {
    ...rectangle({
      id: '94:2021',
      parentId: unselectedCheckbox.id,
      pageId,
      index: 0,
      name: 'Pill',
      color: '',
    }),
    type: 'ROUNDED_RECTANGLE',
    width: 16,
    height: 16,
    fills: [],
  };
  const unselectedLabel = {
    ...rectangle({
      id: '94:2022',
      parentId: unselectedVariant.id,
      pageId,
      index: 1,
      name: 'Label goes here',
      color: 'rgba(0, 0, 0, 1)',
    }),
    type: 'TEXT',
    text: 'Label goes here',
    width: 121,
    height: 19,
  };
  const selectedVariant = {
    ...rectangle({
      id: '94:2023',
      parentId: componentSet.id,
      pageId,
      index: 1,
      name: 'selected=true',
      color: 'rgba(255, 255, 255, 1)',
    }),
    type: 'SYMBOL',
    width: 193,
    height: 48,
    variantProps: [{ defId: propId, value: 'true' }],
  };
  const selectedCheckbox = {
    ...rectangle({
      id: '94:2024',
      parentId: selectedVariant.id,
      pageId,
      index: 0,
      name: 'Checkbox',
      color: '',
    }),
    type: 'FRAME',
    width: 24,
    height: 24,
    fills: [],
  };
  const selectedPill = {
    ...rectangle({
      id: '94:2025',
      parentId: selectedCheckbox.id,
      pageId,
      index: 0,
      name: 'Pill',
      color: '',
    }),
    type: 'ROUNDED_RECTANGLE',
    width: 16,
    height: 16,
    fills: [],
  };
  const selectedDot = {
    ...rectangle({
      id: '94:2026',
      parentId: selectedCheckbox.id,
      pageId,
      index: 1,
      name: 'Pill',
      color: 'rgba(10, 129, 235, 1)',
    }),
    type: 'ROUNDED_RECTANGLE',
    width: 10,
    height: 10,
  };
  const selectedLabel = {
    ...rectangle({
      id: '94:2027',
      parentId: selectedVariant.id,
      pageId,
      index: 1,
      name: 'Label goes here',
      color: 'rgba(0, 0, 0, 1)',
    }),
    type: 'TEXT',
    text: 'Label goes here',
    width: 121,
    height: 19,
  };
  const instance = {
    ...rectangle({
      id: '94:1960',
      parentId: selectionParent.id,
      pageId,
      index: 0,
      name: 'Radio-button',
      color: '',
    }),
    type: 'INSTANCE',
    symbolId: unselectedVariant.id,
    width: 360,
    height: 48,
    fills: [],
    componentPropAssignments: [{
      defId: propId,
      value: componentStringValue('false'),
    }],
    instanceOverrides: [{
      path: [unselectedLabel.id],
      pathKey: unselectedLabel.id,
      text: 'I agree to the terms and conditions',
    }],
  };
  const fixtureNodes = [
    selectionParent,
    instance,
    componentSet,
    unselectedVariant,
    unselectedCheckbox,
    unselectedPill,
    unselectedLabel,
    selectedVariant,
    selectedCheckbox,
    selectedPill,
    selectedDot,
    selectedLabel,
  ];

  let variantRuntime = null;
  const harness = createRealtimeOrderingHarness({
    baselineNodes: fixtureNodes,
    page,
    selectedId: instance.id,
    surfaceSnapshotExtra({ nodeById, childrenById }) {
      const selectedInstance = nodeById.get(instance.id);
      const componentProps = variantRuntime.componentPropStateForInstanceNode(selectedInstance);
      const effectiveSymbolId = variantRuntime.resolveVariantSymbolId(
        selectedInstance.symbolId,
        componentProps,
      );
      const materialized = [];
      const walk = (nodeId) => {
        const node = nodeById.get(nodeId);
        if (!node || node.visible === false) return;
        materialized.push(node);
        (childrenById.get(node.id) || []).forEach(walk);
      };
      walk(effectiveSymbolId);
      const ancestry = [];
      let cursor = selectedInstance;
      while (cursor) {
        ancestry.push(cursor.id);
        cursor = cursor.parentId === pageId
          ? { id: pageId, parentId: '' }
          : nodeById.get(cursor.parentId);
      }
      return {
        effectiveSymbolId,
        materializedSourceIds: materialized.map((node) => node.id),
        selectedInstancePaints: materialized.flatMap((node) => (
          (node.fills || [])
            .filter((paint) => paint?.type === 'SOLID' && paint.color)
            .map((paint) => ({ nodeId: node.id, color: paint.color }))
        )),
        layerInstance: {
          id: selectedInstance.id,
          parentId: selectedInstance.parentId,
          ancestry,
          name: effectiveSymbolId !== selectedInstance.symbolId
            ? nodeById.get(effectiveSymbolId)?.name
            : selectedInstance.name,
        },
        inspectorProperties: Object.fromEntries(Array.from(componentProps).map(([id, value]) => [
          id,
          value?.text,
        ])),
      };
    },
  });
  variantRuntime = createActualInstanceVariantRuntime({
    nodeById: harness.nodeById,
    childrenById: harness.childrenById,
    componentPropDefById: harness.componentPropDefById,
    symbolDefaultComponentPropsCache: harness.caches.symbolDefaultComponentPropsCache,
    symbolVariantTextCache: harness.caches.symbolVariantTextCache,
  });

  const baselineState = variantRuntime.componentPropStateForInstanceNode(
    harness.nodeById.get(instance.id),
  );
  assert.equal(baselineState.get(propId)?.text, 'false');
  assert.equal(
    variantRuntime.resolveVariantSymbolId(instance.symbolId, baselineState),
    unselectedVariant.id,
  );
  harness.caches.instanceDataCache.set(instance.id, {
    variant: unselectedVariant.id,
    overridePaths: [unselectedLabel.id],
  });

  const updatedInstance = {
    ...instance,
    componentPropAssignments: [{
      defId: propId,
      value: componentStringValue('true'),
    }],
  };
  harness.applyPeerTransaction(() => {
    writeSharedRecord(harness.rightNodes, instance.id, updatedInstance, {
      createMap: () => new Y.Map(),
      createText: () => new Y.Text(),
    });
  });

  assert.equal(harness.publications.length, 2);
  assert.deepEqual(
    harness.publications.map((publication) => publication.surface),
    ['layers', 'canvas-inspector-status'],
  );
  for (const publication of harness.publications) {
    assert.equal(publication.snapshot.effectiveSymbolId, selectedVariant.id);
    assert.deepEqual(publication.snapshot.materializedSourceIds, [
      selectedVariant.id,
      selectedCheckbox.id,
      selectedPill.id,
      selectedDot.id,
      selectedLabel.id,
    ]);
    assert.deepEqual(publication.snapshot.selectedInstancePaints, [
      { nodeId: selectedVariant.id, color: 'rgba(255, 255, 255, 1)' },
      { nodeId: selectedDot.id, color: 'rgba(10, 129, 235, 1)' },
      { nodeId: selectedLabel.id, color: 'rgba(0, 0, 0, 1)' },
    ]);
    assert.deepEqual(publication.snapshot.layerInstance, {
      id: instance.id,
      parentId: selectionParent.id,
      ancestry: [instance.id, selectionParent.id, pageId],
      name: 'selected=true',
    });
    assert.deepEqual(publication.snapshot.inspectorProperties, {
      [propId]: 'true',
    });
    assert.deepEqual(publication.snapshot.selection, {
      selectedId: instance.id,
      selectedLayerTreeId: instance.id,
      selectedLayerTreeIds: [instance.id],
    });
    assert.deepEqual(publication.snapshot.viewport, {
      scale: 1.25,
      panX: 240,
      panY: -120,
    });
    assert.equal(publication.snapshot.url, `#page=${pageId}&selection=${instance.id}`);
    assert.equal(publication.snapshot.status, '1 item selected. Zoom 125%.');
    assert.equal(publication.snapshot.pageNodeCount, fixtureNodes.length);
    assert.equal(publication.snapshot.statsNodeCount, fixtureNodes.length);
  }
  assert.equal(harness.runtime.documentContentRevision(), 21);
  assert.equal(harness.runtime.sceneGraphView(), null);
  assert.equal(harness.caches.instanceDataCache.has(instance.id), false);
  assert.equal(harness.caches.instanceDataCache.has('stale-instance'), false);
  assert.equal(harness.caches.symbolDefaultComponentPropsCache.has('stale-symbol-default'), false);
  assert.equal(harness.caches.symbolVariantTextCache.has('stale-symbol-text'), false);
  assert.equal(harness.caches.layerTreeCacheByPageId.has(pageId), false);
  assert.equal(harness.componentRefreshes(), 0);
  assert.deepEqual(harness.localHistory, {
    entries: [{ label: 'local-before-peer' }],
    index: 0,
  });
  assert.equal(harness.localUndo.undoStack.length, 0);
  assert.equal(harness.localUndo.redoStack.length, 0);
  assert.equal(harness.localPersistenceWrites(), 0);
  assert.equal(harness.publishOrder.at(-2), 'layers');
  assert.equal(harness.publishOrder.at(-1), 'canvas-inspector-status');

  const materializationSource = sourceBetween(
    'function materializeSymbolTree(targetNode, symbolId, instanceData',
    'const prototypePlaybackScrollOffsets = new Map()',
  );
  const layerSource = sourceBetween(
    'function buildLayerDisplayNode(sourceNode, options = {})',
    'function buildLocalLayerDisplayNode(item, options = {})',
  );
  const inspectorSource = sourceBetween(
    'function designInstancePropertiesSectionMarkup(node)',
    'function designInstanceSwapCandidates(node)',
  );
  const renderableSource = sourceBetween(
    'function collectRenderableDocumentNodes(page, documentNodes = [])',
    'function collectPageRenderableNodes(page)',
  );
  assert.match(
    materializationSource,
    /componentPropStateForInstanceNode\(targetNode[\s\S]*resolveVariantSymbolId\(symbolId, initialComponentProps\)[\s\S]*walk\(masterRoot, rootComponentProps\)/,
  );
  assert.match(
    renderableSource,
    /materializeSymbolTree\(\s*node,\s*node\.symbolId,\s*instanceData/,
  );
  assert.match(
    layerSource,
    /resolveInstanceVariant\([\s\S]*componentPropStateForInstanceNode\(sourceNode[\s\S]*displayNode\.name = nodeById\.get\(displayNode\.symbolId\)\?\.name/,
  );
  assert.match(
    inspectorSource,
    /Array\.from\(componentPropStateForInstanceNode\(node\)\.entries\(\)\)/,
  );
  harness.destroy();
});

test('realtime structural ingress owns rebuild and publication without local persistence', () => {
  const rebuildPredicate = sourceBetween(
    'function realtimeNodeCollectionsNeedRebuild(previousNode, nextNode)',
    'function rebuildRealtimeNodeCollections()',
  );
  const rebuildRealtime = sourceBetween(
    'function rebuildRealtimeNodeCollections()',
    'function reconcileSelectionAfterRealtimeNodeStructure()',
  );
  const realtimeBinding = sourceBetween(
    'function bindRealtimeMutationMirror()',
    'function renderAfterRealtimePageMutation(previousPageId)',
  );
  const nodeObserver = realtimeBinding.slice(
    realtimeBinding.indexOf('rt.nodes.observeDeep'),
    realtimeBinding.indexOf('rt.meta.observeDeep'),
  );
  const rebuildCollections = sourceBetween(
    'function rebuildNodeCollections()',
    'function cloneHistoryValue(value)',
  );
  const constraintsInspector = sourceBetween(
    'function designConstraintsSectionMarkup(node)',
    'function isTextDesignSelection(node)',
  );
  const clipRect = sourceBetween(
    'function clipRectFromNode(node)',
    'function childClipRectFromNode(node)',
  );

  assert.match(rebuildPredicate, /'parentPosition'/);
  assert.match(rebuildPredicate, /'index'/);
  assert.match(rebuildPredicate, /'parentId'/);
  assert.match(rebuildRealtime, /rebuildNodeCollections\(\)/);
  assert.match(rebuildRealtime, /syncSceneMetadata\(\)/);
  assert.match(rebuildRealtime, /layerTreeCacheByPageId\.clear\(\)/);
  assert.match(
    nodeObserver,
    /applyRealtimeNodeEntry\(key, rt\.nodes\.get\(key\)\)[\s\S]*rebuildRealtimeNodeCollections\(\);\s*reconcileSelectionAfterRealtimeNodeStructure\(\);[\s\S]*clearDerivedNodeCaches\(\{ preserveRasterAssets: true \}\);[\s\S]*renderSidebarPanel\(\)[\s\S]*renderCanvas\(false, \{ preserveCurrentCanvasOnPendingRaster: true \}\)/,
  );
  assert.doesNotMatch(
    nodeObserver,
    /requestAnimationFrame|queueMicrotask|setTimeout|pushLocalHistorySnapshot|persistLocalScene/,
  );
  assert.match(rebuildCollections, /ids\.sort\(\(left, right\) => \{[\s\S]*compareNodeTreeOrder\(a, b\)/);
  assert.match(rebuildCollections, /const rootIds = \(childrenById\.get\(page\.id\) \|\| \[\]\)\.slice\(\)\.reverse\(\)/);
  assert.match(
    constraintsInspector,
    /node\.parentId \? \(nodeById\.get\(node\.parentId\)\?\.name \|\| node\.parentId\) : 'Root'/,
  );
  assert.match(clipRect, /x: roundMetric\(node\.x \|\| 0\)/);
  assert.match(clipRect, /y: roundMetric\(node\.y \|\| 0\)/);
});
