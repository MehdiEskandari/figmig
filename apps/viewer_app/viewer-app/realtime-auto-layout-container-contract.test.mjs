import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { createLayersDisclosureHarness } from './layers-disclosure-test-harness.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import * as Y from 'yjs';

import {
  computeAutoLayoutReflow,
  resolveAutoLayoutSpec,
} from './auto-layout-reflow-utils.js';
import {
  autoLayoutStrokesIncluded,
  autoLayoutTextBaselineEnabled,
} from './auto-layout-advanced-utils.js';
import { canvasSelectionAccessibilitySemantics } from './canvas-accessibility-utils.js';
import {
  sharedRecordKeysFromEvents,
  sharedRecordToPlain,
  writeSharedRecord,
} from './realtime-record-map.js';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const iosManifest = JSON.parse(await readFile(
  new URL('../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json', import.meta.url),
  'utf8',
));
const iosNodeById = new Map(iosManifest.nodes.map((node) => [node.id, node]));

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

function createRealtimeAutoLayoutRuntime({
  nodeById,
  initialNodeById,
  childrenById,
  rt,
  caches,
  commitNodeRecord,
  renderSidebarPanel,
  renderCanvas,
}) {
  const rebuildPredicateSource = sourceBetween(
    'function realtimeNodeCollectionsNeedRebuild(previousNode, nextNode)',
    'function rebuildRealtimeNodeCollections()',
  );
  const applySnapshotSource = sourceBetween(
    'function applyRealtimeNodeSnapshot(nodesMap)',
    'function applyRealtimeNodeEntry(nodeId, value)',
  );
  const applyEntrySource = sourceBetween(
    'function applyRealtimeNodeEntry(nodeId, value)',
    'function handleRealtimeMutationsAcknowledged(event)',
  );
  const clearCachesSource = sourceBetween(
    'function clearDerivedNodeCaches(options = {})',
    'function finalizeInteractiveDerivedCaches()',
  );
  const autoLayoutSignatureSource = sourceBetween(
    'function realtimeAutoLayoutContainerSignature(node)',
    'function applyRealtimeAutoLayoutContainerReflows',
  );
  const realtimeBinding = sourceBetween(
    'function bindRealtimeMutationMirror()',
    'function renderAfterRealtimePageMutation(previousPageId)',
  );
  const nodeObserverSource = realtimeBinding.slice(
    realtimeBinding.indexOf('rt.nodes.observeDeep'),
    realtimeBinding.indexOf('rt.meta.observeDeep'),
  );

  const autoLayoutReflowEntriesForDraft = (rootDraft) => {
    const result = computeAutoLayoutReflow({
      rootKey: rootDraft.id,
      rootDraft,
      getRecord: (nodeId) => nodeById.get(nodeId) || null,
      getChildKeys: (nodeId) => childrenById.get(nodeId) || [],
      resolveLayout: (node) => resolveAutoLayoutSpec(node),
      reflowDescendants: false,
      includeAncestors: false,
      clone: structuredClone,
      round: (value) => Math.round((Number(value) || 0) * 100) / 100,
    });
    return Array.from(result.drafts.entries())
      .map(([nodeId, node]) => ({ owner: 'document', nodeId, node }))
      .filter((entry) => (
        JSON.stringify(nodeById.get(entry.nodeId) || null)
        !== JSON.stringify(entry.node)
      ));
  };

  return Function(
    'nodeById',
    'initialNodeById',
    'rt',
    'sharedRecordKeysFromEvents',
    'sharedRecordToPlain',
    'autoLayoutInfo',
    'autoLayoutStrokesIncluded',
    'autoLayoutTextBaselineEnabled',
    'stableAutoLayoutDraftForReflow',
    'autoLayoutReflowEntriesForDraft',
    'commitNodeRecord',
    'renderSidebarPanel',
    'renderCanvas',
    'clearSceneDocumentTileDeferredBackfill',
    'clearSceneDocumentTileImageCache',
    'clearSceneDocumentNodeImageCache',
    'depthCache',
    'orderPathCache',
    'overridePathCache',
    'instanceDataCache',
    'vectorWrapperShapeKindCache',
    'vectorWrapperShapeKindNodeCache',
    'symbolDefaultComponentPropsCache',
    'symbolVariantTextCache',
    'layerTreeCacheByPageId',
    `"use strict";
      let applyingRealtimeUpdate = false;
      let sceneGraphView = { revision: "stale" };
      const orderedVisiblePageDocumentNodesCache = new Map([["stale-page", []]]);
      let documentContentRevision = 30;
      function syncNodeRecord(nodeId, nextNode) {
        return commitNodeRecord(nodeId, nextNode, applyingRealtimeUpdate);
      }
      function cloneNodeRecord(node) { return structuredClone(node); }
      function textContentForNode(node) { return String(node?.text || node?.characters || ""); }
      function applyNodeStyleRefs(node) { return node; }
      function repairLegacyEmptyDetachedInstance(node) { return node; }
      function syncActiveDocumentTextEditorFromRealtime() {}
      function reconcilePrototypeInteractionStateAfterHistoryRestore() {}
      function rebuildRealtimeNodeCollections() {
        throw new Error("Auto Layout property updates must remain non-structural");
      }
      function reconcileSelectionAfterRealtimeNodeStructure() {
        throw new Error("Auto Layout property updates must preserve selection");
      }
      ${autoLayoutSignatureSource}
      function applyRealtimeAutoLayoutContainerReflows(previousNodesById, touchedNodeIds) {
        const touched = touchedNodeIds instanceof Set
          ? touchedNodeIds
          : new Set(touchedNodeIds || []);
        const derivedEntries = new Map();
        for (const nodeId of touched) {
          const previousNode = previousNodesById?.get?.(nodeId) || null;
          const nextNode = nodeById.get(nodeId) || null;
          if (
            !previousNode
            || !nextNode
            || !autoLayoutInfo(nextNode)
            || realtimeAutoLayoutContainerSignature(previousNode)
              === realtimeAutoLayoutContainerSignature(nextNode)
          ) {
            continue;
          }
          const draft = stableAutoLayoutDraftForReflow(previousNode, nextNode);
          autoLayoutReflowEntriesForDraft(draft, { includeAncestors: false })
            .forEach((entry) => {
              if (
                entry?.owner === "local"
                || !entry?.nodeId
                || !entry.node
                || touched.has(entry.nodeId)
              ) {
                return;
              }
              derivedEntries.set(entry.nodeId, entry.node);
            });
        }
        if (!derivedEntries.size) return [];
        const wasApplyingRealtimeUpdate = applyingRealtimeUpdate;
        applyingRealtimeUpdate = true;
        try {
          derivedEntries.forEach((node, nodeId) => syncNodeRecord(nodeId, node));
        } finally {
          applyingRealtimeUpdate = wasApplyingRealtimeUpdate;
        }
        return Array.from(derivedEntries.keys());
      }
      ${rebuildPredicateSource}
      ${applySnapshotSource}
      ${applyEntrySource}
      ${clearCachesSource}
      ${nodeObserverSource}
      return {
        applyRealtimeNodeSnapshot,
        documentContentRevision: () => documentContentRevision,
        sceneGraphView: () => sceneGraphView,
      };`,
  )(
    nodeById,
    initialNodeById,
    rt,
    sharedRecordKeysFromEvents,
    sharedRecordToPlain,
    (node) => resolveAutoLayoutSpec(node),
    autoLayoutStrokesIncluded,
    autoLayoutTextBaselineEnabled,
    (_source, draft) => draft,
    autoLayoutReflowEntriesForDraft,
    commitNodeRecord,
    renderSidebarPanel,
    renderCanvas,
    caches.clearDeferred,
    caches.clearTileImages,
    caches.clearNodeImages,
    caches.depth,
    caches.order,
    caches.override,
    caches.instance,
    caches.vectorShape,
    new WeakMap(),
    caches.symbolDefaults,
    caches.symbolText,
    caches.layerTree,
  );
}

test('Videos container-only peer update reflows visible Auto Layout children atomically', () => {
  // Exact branch from Videos job 1f0f7e9c9d20417a80896ff80c4d9f9c,
  // page 32:1262 "🤳🏽 Social media drag interactions".
  const helperImport = viewerSource.match(
    /import\s*\{([^}]*)\}\s*from\s*'\.\/viewer-app\/auto-layout-advanced-utils\.js';/,
  );
  assert.ok(helperImport, 'viewer must import the shared Auto Layout signature helpers');
  assert.match(helperImport[1], /\bautoLayoutStrokesIncluded\b/);
  assert.match(helperImport[1], /\bautoLayoutTextBaselineEnabled\b/);
  const container = {
    id: '62:3073',
    pageId: '32:1262',
    parentId: '62:3070',
    parentPosition: '+h',
    index: 1144,
    type: 'FRAME',
    kind: 'FRAME',
    name: 'Bottom information1',
    visible: true,
    locked: false,
    x: 1960,
    y: 544,
    width: 240,
    height: 43,
    localWidth: 240,
    localHeight: 43,
    localTransform: {
      m00: 1, m01: 0, m02: 0,
      m10: 0, m11: 1, m12: 428,
    },
    absoluteTransform: {
      m00: 1, m01: 0, m02: 1960,
      m10: 0, m11: 1, m12: 544,
    },
    rotation: 0,
    layoutMode: 'VERTICAL',
    stackMode: 'VERTICAL',
    itemSpacing: 8,
    primaryAxisSpacing: 8,
    paddingTop: 8,
    paddingRight: 8,
    paddingBottom: 8,
    paddingLeft: 8,
    primaryAxisSizingMode: 'FIXED',
    constraints: { vertical: 'MAX' },
    clipsContent: false,
    fills: [{
      type: 'SOLID',
      opacity: 1,
      visible: false,
      color: 'rgba(255, 255, 255, 1)',
      blendMode: 'NORMAL',
    }],
  };
  const firstChild = {
    id: '62:3074',
    pageId: container.pageId,
    parentId: container.id,
    parentPosition: '!',
    index: 1145,
    type: 'ROUNDED_RECTANGLE',
    name: 'Rectangle 497',
    visible: true,
    locked: false,
    x: 1968,
    y: 552,
    width: 140,
    height: 8,
    localWidth: 140,
    localHeight: 8,
    localTransform: {
      m00: 1, m01: 0, m02: 8,
      m10: 0, m11: 1, m12: 8,
    },
    absoluteTransform: {
      m00: 1, m01: 0, m02: 1968,
      m10: 0, m11: 1, m12: 552,
    },
    fills: [{ type: 'SOLID', color: 'rgba(255, 255, 255, 1)' }],
  };
  const secondChild = {
    id: '62:3075',
    pageId: container.pageId,
    parentId: container.id,
    parentPosition: '"',
    index: 1146,
    type: 'ROUNDED_RECTANGLE',
    name: 'Rectangle 498',
    visible: true,
    locked: false,
    x: 1968,
    y: 568,
    width: 64,
    height: 8,
    localWidth: 64,
    localHeight: 8,
    localTransform: {
      m00: 1, m01: 0, m02: 8,
      m10: 0, m11: 1, m12: 24,
    },
    absoluteTransform: {
      m00: 1, m01: 0, m02: 1968,
      m10: 0, m11: 1, m12: 568,
    },
    fills: [{ type: 'SOLID', color: 'rgba(255, 255, 255, 1)' }],
  };
  const inbound = {
    ...container,
    itemSpacing: 4,
    primaryAxisSpacing: 4,
    paddingTop: 4,
    paddingRight: 12,
    paddingBottom: 4,
    paddingLeft: 12,
    primaryAxisAlignItems: 'MIN',
    counterAxisAlignItems: 'CENTER',
  };
  const left = new Y.Doc();
  const right = new Y.Doc();
  const leftNodes = left.getMap('nodes');
  const rightNodes = right.getMap('nodes');
  left.transact(() => {
    // The shared map is delta-based: this transaction deliberately contains
    // only the container record, never either child.
    writeSharedRecord(leftNodes, container.id, container, {
      createMap: () => new Y.Map(),
      createText: () => new Y.Text(),
    });
  }, 'baseline');
  connectDocs(left, right);

  const nodeById = new Map([
    [container.id, structuredClone(container)],
    [firstChild.id, structuredClone(firstChild)],
    [secondChild.id, structuredClone(secondChild)],
  ]);
  const initialNodeById = new Map(Array.from(nodeById, ([id, node]) => [
    id,
    structuredClone(node),
  ]));
  const childrenById = new Map([
    [container.id, [firstChild.id, secondChild.id]],
  ]);
  const state = {
    pageId: container.pageId,
    selectedId: container.id,
    selectedLayerTreeId: container.id,
    selectedLayerTreeIds: [container.id],
    viewport: { scale: 1.25, panX: 80, panY: -45 },
  };
  const disclosure = createLayersDisclosureHarness(state.pageId, [container.id]);
  const localHistory = {
    entries: [{ label: 'baseline' }],
    index: 0,
  };
  let localPersistenceWrites = 0;
  let localOutboxWrites = 0;
  const publishOrder = [];
  const surfaces = [];
  const caches = {
    clearDeferred: () => publishOrder.push('clear-derived'),
    clearTileImages: () => publishOrder.push('clear-tile-images'),
    clearNodeImages: () => publishOrder.push('clear-node-images'),
    depth: new Map([[container.id, 2]]),
    order: new Map([[container.id, ['$', '+h']]]),
    override: new Map([[container.id, ['stale']]]),
    instance: new Map([[container.id, { stale: true }]]),
    vectorShape: new Map([[container.id, 'frame']]),
    symbolDefaults: new Map([[container.id, { stale: true }]]),
    symbolText: new Map([[container.id, { stale: true }]]),
    layerTree: new Map([[container.pageId, { stale: true }]]),
  };
  const spatial = actualDocumentTileSpatialIndex();
  const tileRect = { x: 1536, y: 512, width: 1024, height: 512 };
  const sceneNodes = () => Array.from(nodeById.values()).map((node) => ({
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
  spatial.rebuildDocumentTileSpatialIndex(container.pageId, sceneNodes());
  assert.equal(spatial.documentTileEffectiveRev(tileRect), 0);

  const captureSurface = () => {
    spatial.rebuildDocumentTileSpatialIndex(container.pageId, sceneNodes());
    const selected = nodeById.get(container.id);
    const children = childrenById.get(container.id).map((id) => nodeById.get(id));
    return {
      inspectorAutoLayout: {
        layoutMode: selected.layoutMode,
        itemSpacing: selected.itemSpacing,
        padding: {
          top: selected.paddingTop,
          right: selected.paddingRight,
          bottom: selected.paddingBottom,
          left: selected.paddingLeft,
        },
        primaryAxisAlignItems: selected.primaryAxisAlignItems,
        counterAxisAlignItems: selected.counterAxisAlignItems,
        primaryAxisSizingMode: selected.primaryAxisSizingMode,
      },
      childLayout: children.map((node) => ({
        id: node.id,
        x: node.x,
        y: node.y,
        width: node.width,
        height: node.height,
        localX: node.localTransform?.m02,
        localY: node.localTransform?.m12,
        absoluteX: node.absoluteTransform?.m02,
        absoluteY: node.absoluteTransform?.m12,
      })),
      canvas: {
        containerBounds: {
          x: selected.x,
          y: selected.y,
          width: selected.width,
          height: selected.height,
        },
        childPaintBounds: children.map((node) => ({
          id: node.id,
          x: node.x,
          y: node.y,
          width: node.width,
          height: node.height,
        })),
        tileRevision: spatial.documentTileEffectiveRev(tileRect),
      },
      layers: {
        selectedRowId: state.selectedLayerTreeId,
        children: childrenById.get(container.id).slice(),
        displayOrder: childrenById.get(container.id).slice(),
        expanded: disclosure.snapshot().sort(),
      },
      selection: {
        selectedId: state.selectedId,
        selectedLayerTreeId: state.selectedLayerTreeId,
        selectedLayerTreeIds: state.selectedLayerTreeIds.slice(),
      },
      camera: { ...state.viewport },
      url: `#page=${state.pageId}&selection=${state.selectedId}`,
      status: canvasSelectionAccessibilitySemantics({
        targetKind: 'doc',
        selectionEntries: [{ owner: 'document', sourceId: state.selectedId }],
        zoomPercent: Math.round(state.viewport.scale * 100),
      }).statusMessage,
    };
  };
  const runtime = createRealtimeAutoLayoutRuntime({
    nodeById,
    initialNodeById,
    childrenById,
    rt: { nodes: leftNodes },
    caches,
    commitNodeRecord(nodeId, nextNode, applyingRealtimeUpdate) {
      assert.equal(applyingRealtimeUpdate, true);
      if (!applyingRealtimeUpdate) {
        localHistory.entries.push({ label: 'Auto Layout' });
        localPersistenceWrites += 1;
      }
      nodeById.set(nodeId, nextNode);
      publishOrder.push(`sync:${nodeId}`);
      return true;
    },
    renderSidebarPanel() {
      publishOrder.push('layers');
      surfaces.push({ surface: 'layers', snapshot: captureSurface() });
    },
    renderCanvas(forceFit, options) {
      publishOrder.push('canvas-inspector-status');
      surfaces.push({
        surface: 'canvas-inspector-status',
        forceFit,
        options,
        snapshot: captureSurface(),
      });
    },
  });
  const localUndo = new Y.UndoManager([leftNodes], {
    trackedOrigins: new Set(['viewer-node']),
  });
  left.on('updateV2', (_update, origin) => {
    if (origin === 'viewer-node') {
      localOutboxWrites += 1;
    }
  });

  const stateVector = Y.encodeStateVector(left);
  right.transact(() => {
    writeSharedRecord(rightNodes, inbound.id, inbound, {
      createMap: () => new Y.Map(),
      createText: () => new Y.Text(),
    });
  }, 'peer-auto-layout-container');
  Y.applyUpdateV2(
    left,
    Y.encodeStateAsUpdateV2(right, stateVector),
    'remote-peer',
  );

  assert.deepEqual(publishOrder, [
    `sync:${container.id}`,
    `sync:${firstChild.id}`,
    `sync:${secondChild.id}`,
    'clear-derived',
    'layers',
    'canvas-inspector-status',
  ]);
  assert.equal(surfaces.length, 2);
  assert.deepEqual(surfaces[0].snapshot, surfaces[1].snapshot);
  for (const publication of surfaces) {
    assert.deepEqual(publication.snapshot.inspectorAutoLayout, {
      layoutMode: 'VERTICAL',
      itemSpacing: 4,
      padding: { top: 4, right: 12, bottom: 4, left: 12 },
      primaryAxisAlignItems: 'MIN',
      counterAxisAlignItems: 'CENTER',
      primaryAxisSizingMode: 'FIXED',
    });
    assert.deepEqual(publication.snapshot.childLayout, [
      {
        id: firstChild.id,
        x: 2010,
        y: 548,
        width: 140,
        height: 8,
        localX: 50,
        localY: 4,
        absoluteX: 2010,
        absoluteY: 548,
      },
      {
        id: secondChild.id,
        x: 2048,
        y: 560,
        width: 64,
        height: 8,
        localX: 88,
        localY: 16,
        absoluteX: 2048,
        absoluteY: 560,
      },
    ]);
    assert.deepEqual(publication.snapshot.canvas.containerBounds, {
      x: 1960,
      y: 544,
      width: 240,
      height: 43,
    });
    assert.deepEqual(publication.snapshot.canvas.childPaintBounds, [
      { id: firstChild.id, x: 2010, y: 548, width: 140, height: 8 },
      { id: secondChild.id, x: 2048, y: 560, width: 64, height: 8 },
    ]);
    assert.ok(
      publication.snapshot.canvas.tileRevision > 0,
      'unchanged container bounds with child reflow must invalidate retained tiles',
    );
    assert.deepEqual(publication.snapshot.layers, {
      selectedRowId: container.id,
      children: [firstChild.id, secondChild.id],
      displayOrder: [firstChild.id, secondChild.id],
      expanded: [container.id],
    });
    assert.deepEqual(publication.snapshot.selection, {
      selectedId: container.id,
      selectedLayerTreeId: container.id,
      selectedLayerTreeIds: [container.id],
    });
    assert.deepEqual(publication.snapshot.camera, {
      scale: 1.25,
      panX: 80,
      panY: -45,
    });
    assert.equal(
      publication.snapshot.url,
      `#page=${container.pageId}&selection=${container.id}`,
    );
    assert.equal(publication.snapshot.status, '1 item selected. Zoom 125%.');
  }
  assert.equal(runtime.documentContentRevision(), 31);
  assert.equal(runtime.sceneGraphView(), null);
  Object.values(caches)
    .filter((value) => value instanceof Map)
    .forEach((cache) => assert.equal(cache.size, 0));
  assert.equal(localPersistenceWrites, 0);
  assert.equal(localOutboxWrites, 0);
  assert.deepEqual(localHistory, {
    entries: [{ label: 'baseline' }],
    index: 0,
  });
  assert.equal(localUndo.undoStack.length, 0);
  assert.equal(localUndo.redoStack.length, 0);

  // Reload-shaped recovery: stale manifest child geometry is present locally,
  // while the authoritative Y.Map still contains only the container delta.
  nodeById.set(container.id, structuredClone(container));
  nodeById.set(firstChild.id, structuredClone(firstChild));
  nodeById.set(secondChild.id, structuredClone(secondChild));
  publishOrder.length = 0;
  runtime.applyRealtimeNodeSnapshot(leftNodes);
  assert.deepEqual([
    nodeById.get(firstChild.id).x,
    nodeById.get(firstChild.id).y,
    nodeById.get(secondChild.id).x,
    nodeById.get(secondChild.id).y,
  ], [2010, 548, 2048, 560]);
  assert.deepEqual({
    selection: [
      state.selectedId,
      state.selectedLayerTreeId,
      state.selectedLayerTreeIds,
    ],
    camera: state.viewport,
    expanded: disclosure.snapshot(),
    layers: childrenById.get(container.id),
    url: `#page=${state.pageId}&selection=${state.selectedId}`,
    status: canvasSelectionAccessibilitySemantics({
      targetKind: 'doc',
      selectionEntries: [{ owner: 'document', sourceId: state.selectedId }],
      zoomPercent: Math.round(state.viewport.scale * 100),
    }).statusMessage,
    localPersistenceWrites,
    localOutboxWrites,
    localHistory,
    undo: localUndo.undoStack.length,
    redo: localUndo.redoStack.length,
  }, {
    selection: [container.id, container.id, [container.id]],
    camera: { scale: 1.25, panX: 80, panY: -45 },
    expanded: [container.id],
    layers: [firstChild.id, secondChild.id],
    url: `#page=${container.pageId}&selection=${container.id}`,
    status: '1 item selected. Zoom 125%.',
    localPersistenceWrites: 0,
    localOutboxWrites: 0,
    localHistory: { entries: [{ label: 'baseline' }], index: 0 },
    undo: 0,
    redo: 0,
  });

  localUndo.destroy();
  left.destroy();
  right.destroy();
});

test('iOS Auto Layout parent and nested children converge through author edits, undo, redo, and reload', () => {
  const parentId = '9:1606';
  const childIds = ['9:1607', '9:1608'];
  const branchIds = [parentId, ...childIds];
  const fixture = new Map(branchIds.map((nodeId) => [
    nodeId,
    structuredClone(iosNodeById.get(nodeId)),
  ]));
  assert.deepEqual({
    pageId: fixture.get(parentId)?.pageId,
    parent: {
      id: fixture.get(parentId)?.id,
      name: fixture.get(parentId)?.name,
      type: fixture.get(parentId)?.type,
      bounds: [
        fixture.get(parentId)?.x,
        fixture.get(parentId)?.y,
        fixture.get(parentId)?.width,
        fixture.get(parentId)?.height,
      ],
      layoutMode: fixture.get(parentId)?.layoutMode,
      itemSpacing: fixture.get(parentId)?.itemSpacing,
      padding: [
        fixture.get(parentId)?.paddingTop,
        fixture.get(parentId)?.paddingRight,
        fixture.get(parentId)?.paddingBottom,
        fixture.get(parentId)?.paddingLeft,
      ],
    },
    firstChild: {
      id: fixture.get(childIds[0])?.id,
      name: fixture.get(childIds[0])?.name,
      type: fixture.get(childIds[0])?.type,
      parentId: fixture.get(childIds[0])?.parentId,
      layoutAlign: fixture.get(childIds[0])?.layoutAlign,
      bounds: [
        fixture.get(childIds[0])?.x,
        fixture.get(childIds[0])?.y,
        fixture.get(childIds[0])?.width,
        fixture.get(childIds[0])?.height,
      ],
    },
  }, {
    pageId: '5:54',
    parent: {
      id: '9:1606',
      name: 'Content',
      type: 'FRAME',
      bounds: [13806, 1124, 273, 92],
      layoutMode: 'VERTICAL',
      itemSpacing: 2,
      padding: [16, 16, 16, 16],
    },
    firstChild: {
      id: '9:1607',
      name: '✏️ Title',
      type: 'TEXT',
      parentId: '9:1606',
      layoutAlign: 'STRETCH',
      bounds: [13822, 1140, 241, 22],
    },
  });

  const authorDoc = new Y.Doc();
  const receiverDoc = new Y.Doc();
  const authorNodes = authorDoc.getMap('nodes');
  const receiverNodes = receiverDoc.getMap('nodes');
  authorDoc.transact(() => {
    branchIds.forEach((nodeId) => {
      writeSharedRecord(authorNodes, nodeId, fixture.get(nodeId), {
        createMap: () => new Y.Map(),
        createText: () => new Y.Text(),
      });
    });
  }, 'baseline');
  connectDocs(authorDoc, receiverDoc);

  const authorRecords = new Map(branchIds.map((nodeId) => [
    nodeId,
    structuredClone(fixture.get(nodeId)),
  ]));
  const receiverRecords = new Map(branchIds.map((nodeId) => [
    nodeId,
    structuredClone(fixture.get(nodeId)),
  ]));
  const initialNodeById = new Map(branchIds.map((nodeId) => [
    nodeId,
    structuredClone(fixture.get(nodeId)),
  ]));
  const childrenById = new Map([[parentId, childIds.slice()]]);
  const state = {
    pageId: '5:54',
    selectedId: parentId,
    selectedLayerTreeId: parentId,
    selectedLayerTreeIds: [parentId],
    viewport: { scale: 1.25, panX: 80, panY: -45 },
  };
  const disclosure = createLayersDisclosureHarness(state.pageId, [parentId]);
  const localHistory = {
    entries: [{ label: 'receiver baseline' }],
    index: 0,
  };
  let localPersistenceWrites = 0;
  let localOutboxWrites = 0;
  const publicationOrder = [];
  const committedNodeIds = [];
  const surfaces = [];
  const caches = {
    clearDeferred: () => publicationOrder.push('clear-derived'),
    clearTileImages: () => publicationOrder.push('clear-tile-images'),
    clearNodeImages: () => publicationOrder.push('clear-node-images'),
    depth: new Map(),
    order: new Map(),
    override: new Map(),
    instance: new Map(),
    vectorShape: new Map(),
    symbolDefaults: new Map(),
    symbolText: new Map(),
    layerTree: new Map(),
  };
  const spatial = actualDocumentTileSpatialIndex();
  const tileRect = { x: 13312, y: 1024, width: 1024, height: 512 };
  const sceneNodes = (records) => branchIds.map((nodeId) => {
    const node = records.get(nodeId);
    return {
      id: node.id,
      sourceId: node.id,
      sourceNode: node,
      worldBounds: {
        x: node.x,
        y: node.y,
        width: node.width,
        height: node.height,
      },
    };
  });
  spatial.rebuildDocumentTileSpatialIndex(state.pageId, sceneNodes(receiverRecords));

  const branchGeometry = (records) => ({
    parent: (() => {
      const node = records.get(parentId);
      const layout = resolveAutoLayoutSpec(node);
      return {
        id: node.id,
        layoutMode: node.layoutMode,
        layoutWrap: node.layoutWrap || 'NO_WRAP',
        itemSpacing: node.itemSpacing,
        counterAxisSpacing: node.counterAxisSpacing ?? 0,
        padding: {
          top: node.paddingTop,
          right: node.paddingRight,
          bottom: node.paddingBottom,
          left: node.paddingLeft,
        },
        layoutSizingHorizontal: node.layoutSizingHorizontal || '',
        layoutSizingVertical: node.layoutSizingVertical || '',
        resolvedWidthSizing: layout?.widthSizing,
        resolvedHeightSizing: layout?.heightSizing,
        x: node.x,
        y: node.y,
        width: node.width,
        height: node.height,
      };
    })(),
    children: childIds.map((nodeId) => {
      const node = records.get(nodeId);
      return {
        id: node.id,
        parentId: node.parentId,
        parentPosition: node.parentPosition,
        x: node.x,
        y: node.y,
        width: node.width,
        height: node.height,
        localX: node.localTransform?.m02,
        localY: node.localTransform?.m12,
        absoluteX: node.absoluteTransform?.m02,
        absoluteY: node.absoluteTransform?.m12,
      };
    }),
  });
  const captureSurface = () => {
    spatial.rebuildDocumentTileSpatialIndex(state.pageId, sceneNodes(receiverRecords));
    const geometry = branchGeometry(receiverRecords);
    return {
      inspector: {
        autoLayout: geometry.parent,
        nestedChildGeometry: geometry.children,
      },
      canvas: {
        parentBounds: {
          x: geometry.parent.x,
          y: geometry.parent.y,
          width: geometry.parent.width,
          height: geometry.parent.height,
        },
        childPaintBounds: geometry.children.map((node) => ({
          id: node.id,
          x: node.x,
          y: node.y,
          width: node.width,
          height: node.height,
        })),
        tileRevision: spatial.documentTileEffectiveRev(tileRect),
      },
      layers: {
        selectedRowId: state.selectedLayerTreeId,
        children: childrenById.get(parentId).slice(),
        displayOrder: childrenById.get(parentId).slice(),
        expanded: disclosure.snapshot().sort(),
      },
      selection: {
        selectedId: state.selectedId,
        selectedLayerTreeId: state.selectedLayerTreeId,
        selectedLayerTreeIds: state.selectedLayerTreeIds.slice(),
      },
      camera: { ...state.viewport },
      url: `#page=${state.pageId}&selection=${state.selectedId}`,
      status: canvasSelectionAccessibilitySemantics({
        targetKind: 'doc',
        selectionEntries: [{ owner: 'document', sourceId: state.selectedId }],
        zoomPercent: Math.round(state.viewport.scale * 100),
      }).statusMessage,
    };
  };

  const runtime = createRealtimeAutoLayoutRuntime({
    nodeById: receiverRecords,
    initialNodeById,
    childrenById,
    rt: { nodes: receiverNodes },
    caches,
    commitNodeRecord(nodeId, nextNode, applyingRealtimeUpdate) {
      assert.equal(applyingRealtimeUpdate, true);
      if (!applyingRealtimeUpdate) {
        localHistory.entries.push({ label: 'Auto Layout' });
        localPersistenceWrites += 1;
      }
      receiverRecords.set(nodeId, nextNode);
      committedNodeIds.push(nodeId);
      publicationOrder.push(`sync:${nodeId}`);
      return true;
    },
    renderSidebarPanel() {
      publicationOrder.push('layers');
      surfaces.push({ surface: 'layers', snapshot: captureSurface() });
    },
    renderCanvas(forceFit, options) {
      publicationOrder.push('canvas-inspector-status');
      surfaces.push({
        surface: 'canvas-inspector-status',
        forceFit,
        options,
        snapshot: captureSurface(),
      });
    },
  });
  const authorUndo = new Y.UndoManager([authorNodes], {
    trackedOrigins: new Set(['viewer-node']),
  });
  const receiverUndo = new Y.UndoManager([receiverNodes], {
    trackedOrigins: new Set(['viewer-node']),
  });
  receiverDoc.on('updateV2', (_update, origin) => {
    if (origin === 'viewer-node') {
      localOutboxWrites += 1;
    }
  });

  const expectedByStep = new Map([
    ['direction', {
      parentHeight: 92,
      layoutMode: 'HORIZONTAL',
      layoutWrap: 'NO_WRAP',
      itemSpacing: 2,
      padding: { top: 16, right: 16, bottom: 16, left: 16 },
      heightSizing: 'FIXED',
      children: [
        { id: '9:1607', x: 13822, y: 1140, width: 241, height: 60 },
        { id: '9:1608', x: 14065, y: 1140, width: 241, height: 60 },
      ],
    }],
    ['gap', {
      parentHeight: 92,
      layoutMode: 'HORIZONTAL',
      layoutWrap: 'NO_WRAP',
      itemSpacing: 12,
      padding: { top: 16, right: 16, bottom: 16, left: 16 },
      heightSizing: 'FIXED',
      children: [
        { id: '9:1607', x: 13822, y: 1140, width: 241, height: 60 },
        { id: '9:1608', x: 14075, y: 1140, width: 241, height: 60 },
      ],
    }],
    ['padding', {
      parentHeight: 92,
      layoutMode: 'HORIZONTAL',
      layoutWrap: 'NO_WRAP',
      itemSpacing: 12,
      padding: { top: 8, right: 24, bottom: 12, left: 20 },
      heightSizing: 'FIXED',
      children: [
        { id: '9:1607', x: 13826, y: 1132, width: 241, height: 72 },
        { id: '9:1608', x: 14079, y: 1132, width: 241, height: 72 },
      ],
    }],
    ['wrap', {
      parentHeight: 92,
      layoutMode: 'HORIZONTAL',
      layoutWrap: 'WRAP',
      itemSpacing: 12,
      padding: { top: 8, right: 24, bottom: 12, left: 20 },
      heightSizing: 'FIXED',
      children: [
        { id: '9:1607', x: 13826, y: 1132, width: 241, height: 72 },
        { id: '9:1608', x: 13826, y: 1214, width: 241, height: 72 },
      ],
    }],
    ['sizing', {
      parentHeight: 174,
      layoutMode: 'HORIZONTAL',
      layoutWrap: 'WRAP',
      itemSpacing: 12,
      padding: { top: 8, right: 24, bottom: 12, left: 20 },
      heightSizing: 'HUG',
      children: [
        { id: '9:1607', x: 13826, y: 1132, width: 241, height: 72 },
        { id: '9:1608', x: 13826, y: 1214, width: 241, height: 72 },
      ],
    }],
  ]);

  function refreshAuthorRecordsFromMap() {
    branchIds.forEach((nodeId) => {
      authorRecords.set(nodeId, sharedRecordToPlain(authorNodes.get(nodeId)));
    });
  }

  function assertPublication(step, expectedChangedNodeIds, previousTileRevision) {
    const expected = expectedByStep.get(step);
    assert.ok(expected, `missing expectation for ${step}`);
    assert.deepEqual(
      committedNodeIds.slice().sort(),
      expectedChangedNodeIds.slice().sort(),
    );
    assert.deepEqual(publicationOrder.slice(-3), [
      'clear-derived',
      'layers',
      'canvas-inspector-status',
    ]);
    assert.equal(surfaces.length, 2);
    assert.deepEqual(surfaces[0].snapshot, surfaces[1].snapshot);
    const snapshot = surfaces[0].snapshot;
    assert.deepEqual(snapshot.inspector.autoLayout, branchGeometry(authorRecords).parent);
    assert.deepEqual(snapshot.inspector.nestedChildGeometry, branchGeometry(authorRecords).children);
    assert.deepEqual({
      parentHeight: snapshot.inspector.autoLayout.height,
      layoutMode: snapshot.inspector.autoLayout.layoutMode,
      layoutWrap: snapshot.inspector.autoLayout.layoutWrap,
      itemSpacing: snapshot.inspector.autoLayout.itemSpacing,
      padding: snapshot.inspector.autoLayout.padding,
      heightSizing: snapshot.inspector.autoLayout.resolvedHeightSizing,
      children: snapshot.canvas.childPaintBounds,
    }, expected);
    assert.ok(
      snapshot.canvas.tileRevision > previousTileRevision,
      `${step} must invalidate the selected branch tile`,
    );
    assert.deepEqual(snapshot.layers, {
      selectedRowId: parentId,
      children: childIds,
      displayOrder: childIds,
      expanded: [parentId],
    });
    assert.deepEqual(snapshot.selection, {
      selectedId: parentId,
      selectedLayerTreeId: parentId,
      selectedLayerTreeIds: [parentId],
    });
    assert.deepEqual(snapshot.camera, {
      scale: 1.25,
      panX: 80,
      panY: -45,
    });
    assert.equal(snapshot.url, '#page=5:54&selection=9:1606');
    assert.equal(snapshot.status, '1 item selected. Zoom 125%.');
    Object.values(caches)
      .filter((value) => value instanceof Map)
      .forEach((cache) => assert.equal(cache.size, 0));
    assert.deepEqual(localHistory, {
      entries: [{ label: 'receiver baseline' }],
      index: 0,
    });
    assert.equal(localPersistenceWrites, 0);
    assert.equal(localOutboxWrites, 0);
    assert.equal(receiverUndo.undoStack.length, 0);
    assert.equal(receiverUndo.redoStack.length, 0);
  }

  function applyAuthorPatch(step, patch) {
    const previousTileRevision = spatial.documentTileEffectiveRev(tileRect);
    const rootDraft = {
      ...structuredClone(authorRecords.get(parentId)),
      ...patch,
    };
    const result = computeAutoLayoutReflow({
      rootKey: parentId,
      rootDraft,
      getRecord: (nodeId) => authorRecords.get(nodeId) || null,
      getChildKeys: (nodeId) => childrenById.get(nodeId) || [],
      resolveLayout: (node) => resolveAutoLayoutSpec(node),
      reflowDescendants: false,
      includeAncestors: false,
      clone: structuredClone,
      round: (value) => Math.round((Number(value) || 0) * 100) / 100,
    });
    const changed = Array.from(result.drafts.entries())
      .filter(([nodeId, node]) => (
        JSON.stringify(authorRecords.get(nodeId) || null)
        !== JSON.stringify(node)
      ))
      .map(([nodeId, node]) => ({ nodeId, node }));
    const receiverVector = Y.encodeStateVector(receiverDoc);
    authorDoc.transact(() => {
      changed.forEach(({ nodeId, node }) => {
        authorRecords.set(nodeId, structuredClone(node));
        writeSharedRecord(authorNodes, nodeId, node, {
          createMap: () => new Y.Map(),
          createText: () => new Y.Text(),
        });
      });
    }, 'viewer-node');
    authorUndo.stopCapturing();
    publicationOrder.length = 0;
    committedNodeIds.length = 0;
    surfaces.length = 0;
    Object.values(caches)
      .filter((value) => value instanceof Map)
      .forEach((cache) => cache.set(`stale-${step}`, true));
    Y.applyUpdateV2(
      receiverDoc,
      Y.encodeStateAsUpdateV2(authorDoc, receiverVector),
      'remote-peer',
    );
    assertPublication(
      step,
      changed.map((entry) => entry.nodeId),
      previousTileRevision,
    );
  }

  applyAuthorPatch('direction', {
    layoutMode: 'HORIZONTAL',
    stackMode: 'HORIZONTAL',
    layoutWrap: 'NO_WRAP',
  });
  applyAuthorPatch('gap', {
    itemSpacing: 12,
    primaryAxisSpacing: 12,
  });
  applyAuthorPatch('padding', {
    paddingTop: 8,
    paddingRight: 24,
    paddingBottom: 12,
    paddingLeft: 20,
    stackHorizontalPadding: 20,
    stackVerticalPadding: 8,
  });
  applyAuthorPatch('wrap', {
    layoutWrap: 'WRAP',
    counterAxisSpacing: 10,
    counterAxisAlignContent: 'AUTO',
    alignContent: 'AUTO',
  });
  applyAuthorPatch('sizing', {
    layoutSizingHorizontal: 'FIXED',
    layoutSizingVertical: 'HUG',
    counterAxisSizingMode: 'AUTO',
  });

  assert.equal(authorUndo.undoStack.length, 5);
  const applyAuthorHistory = (method, expectedStep) => {
    const previousTileRevision = spatial.documentTileEffectiveRev(tileRect);
    const receiverVector = Y.encodeStateVector(receiverDoc);
    publicationOrder.length = 0;
    committedNodeIds.length = 0;
    surfaces.length = 0;
    authorUndo[method]();
    refreshAuthorRecordsFromMap();
    Y.applyUpdateV2(
      receiverDoc,
      Y.encodeStateAsUpdateV2(authorDoc, receiverVector),
      'remote-peer',
    );
    assertPublication(expectedStep, [parentId], previousTileRevision);
  };
  applyAuthorHistory('undo', 'wrap');
  assert.equal(authorUndo.redoStack.length, 1);
  applyAuthorHistory('redo', 'sizing');
  assert.equal(authorUndo.redoStack.length, 0);

  const reloadDoc = new Y.Doc();
  Y.applyUpdateV2(
    reloadDoc,
    Y.encodeStateAsUpdateV2(authorDoc),
    'remote-bootstrap',
  );
  const reloadNodes = reloadDoc.getMap('nodes');
  const reloadRecords = new Map(branchIds.map((nodeId) => [
    nodeId,
    structuredClone(fixture.get(nodeId)),
  ]));
  let reloadPersistenceWrites = 0;
  let reloadOutboxWrites = 0;
  const reloadHistory = {
    entries: [{ label: 'stale local scene' }],
    index: 0,
  };
  const reloadRuntime = createRealtimeAutoLayoutRuntime({
    nodeById: reloadRecords,
    initialNodeById: new Map(branchIds.map((nodeId) => [
      nodeId,
      structuredClone(fixture.get(nodeId)),
    ])),
    childrenById,
    rt: { nodes: reloadNodes },
    caches: {
      clearDeferred() {},
      clearTileImages() {},
      clearNodeImages() {},
      depth: new Map(),
      order: new Map(),
      override: new Map(),
      instance: new Map(),
      vectorShape: new Map(),
      symbolDefaults: new Map(),
      symbolText: new Map(),
      layerTree: new Map(),
    },
    commitNodeRecord(nodeId, nextNode, applyingRealtimeUpdate) {
      assert.equal(applyingRealtimeUpdate, true);
      if (!applyingRealtimeUpdate) {
        reloadHistory.entries.push({ label: 'Auto Layout' });
        reloadPersistenceWrites += 1;
        reloadOutboxWrites += 1;
      }
      reloadRecords.set(nodeId, nextNode);
      return true;
    },
    renderSidebarPanel() {},
    renderCanvas() {},
  });
  reloadRuntime.applyRealtimeNodeSnapshot(reloadNodes);
  assert.deepEqual(branchGeometry(reloadRecords), branchGeometry(authorRecords));
  assert.deepEqual(branchGeometry(reloadRecords), branchGeometry(receiverRecords));
  assert.deepEqual(reloadHistory, {
    entries: [{ label: 'stale local scene' }],
    index: 0,
  });
  assert.equal(reloadPersistenceWrites, 0);
  assert.equal(reloadOutboxWrites, 0);
  assert.deepEqual({
    selection: [
      state.selectedId,
      state.selectedLayerTreeId,
      state.selectedLayerTreeIds,
    ],
    layers: childrenById.get(parentId),
    camera: state.viewport,
    url: `#page=${state.pageId}&selection=${state.selectedId}`,
    status: canvasSelectionAccessibilitySemantics({
      targetKind: 'doc',
      selectionEntries: [{ owner: 'document', sourceId: state.selectedId }],
      zoomPercent: Math.round(state.viewport.scale * 100),
    }).statusMessage,
  }, {
    selection: [parentId, parentId, [parentId]],
    layers: childIds,
    camera: { scale: 1.25, panX: 80, panY: -45 },
    url: '#page=5:54&selection=9:1606',
    status: '1 item selected. Zoom 125%.',
  });

  receiverUndo.destroy();
  authorUndo.destroy();
  authorDoc.destroy();
  receiverDoc.destroy();
  reloadDoc.destroy();
});

test('Grid child span and manual anchor metadata survive realtime, undo-redo, and reload', () => {
  const author = new Y.Doc();
  const receiver = new Y.Doc();
  const authorNodes = author.getMap('nodes');
  const receiverNodes = receiver.getMap('nodes');
  const baseline = {
    id: 'grid-child',
    parentId: 'grid-parent',
    type: 'FRAME',
    gridColumnSpan: 1,
    gridRowSpan: 1,
    gridColumnAnchorIndex: 0,
    gridRowAnchorIndex: 0,
    gridChildHorizontalAlign: 'MIN',
    gridChildVerticalAlign: 'CENTER',
  };
  const write = (map, record) => writeSharedRecord(map, record.id, record, {
    createMap: () => new Y.Map(),
    createText: () => new Y.Text(),
  });
  author.transact(() => write(authorNodes, baseline), 'baseline');
  connectDocs(author, receiver);
  const undo = new Y.UndoManager([authorNodes], {
    trackedOrigins: new Set(['viewer-node']),
  });
  const edited = {
    ...baseline,
    gridColumnSpan: 2,
    gridRowSpan: 3,
    gridColumnAnchorIndex: 4,
    gridRowAnchorIndex: 2,
    gridChildHorizontalAlign: 'STRETCH',
    gridChildVerticalAlign: 'MAX',
  };
  const syncReceiver = (origin) => {
    const vector = Y.encodeStateVector(receiver);
    Y.applyUpdateV2(receiver, Y.encodeStateAsUpdateV2(author, vector), origin);
  };

  author.transact(() => write(authorNodes, edited), 'viewer-node');
  undo.stopCapturing();
  syncReceiver('remote-peer');
  assert.deepEqual(sharedRecordToPlain(receiverNodes.get(baseline.id)), edited);

  undo.undo();
  syncReceiver('remote-undo');
  assert.deepEqual(sharedRecordToPlain(receiverNodes.get(baseline.id)), baseline);

  undo.redo();
  syncReceiver('remote-redo');
  assert.deepEqual(sharedRecordToPlain(receiverNodes.get(baseline.id)), edited);

  const reload = new Y.Doc();
  Y.applyUpdateV2(reload, Y.encodeStateAsUpdateV2(author), 'remote-bootstrap');
  assert.deepEqual(sharedRecordToPlain(reload.getMap('nodes').get(baseline.id)), edited);

  undo.destroy();
  reload.destroy();
  receiver.destroy();
  author.destroy();
});

test('realtime node ingress derives Auto Layout children before one receiver publication', () => {
  const snapshot = sourceBetween(
    'function applyRealtimeNodeSnapshot(nodesMap)',
    'function applyRealtimeNodeEntry(nodeId, value)',
  );
  const binding = sourceBetween(
    'function bindRealtimeMutationMirror()',
    'function renderAfterRealtimePageMutation(previousPageId)',
  );
  const observer = binding.slice(
    binding.indexOf('rt.nodes.observeDeep'),
    binding.indexOf('rt.meta.observeDeep'),
  );

  assert.match(
    snapshot,
    /applyRealtimeAutoLayoutContainerReflows\([\s\S]*clearDerivedNodeCaches\(\)/,
  );
  assert.match(
    observer,
    /applyRealtimeAutoLayoutContainerReflows\([\s\S]*clearDerivedNodeCaches\(\{ preserveRasterAssets: true \}\)[\s\S]*renderSidebarPanel\(\)[\s\S]*renderCanvas\(false/,
  );
  assert.doesNotMatch(
    observer,
    /pushLocalHistorySnapshot|mirrorNodeMutationBatchToRealtime|persistLocalScene/,
  );
});

test('Auto Layout authoring mirrors one reflowed branch while receiver ingress stays isolated', () => {
  const mixedEntries = sourceBetween(
    'function applyMixedAutoLayoutEntries(nextEntries, options = {})',
    'function syncSelectedNodeFast(mutator, options = {})',
  );
  const fastMutation = sourceBetween(
    'function syncSelectedNodeFast(mutator, options = {})',
    'function clearDerivedNodeCaches(options = {})',
  );
  const interactiveMutation = viewerFunctionSource(viewerSource, 'updateSelectedNodeInteractive');
  const observer = sourceBetween(
    'rt.nodes.observeDeep((events) => {',
    'rt.meta.observeDeep((events) => {',
  );

  assert.match(
    mixedEntries,
    /withRealtimeNodeMirrorSuppressed\([\s\S]*syncNodeRecord\(entry\.nodeId, entry\.node\)[\s\S]*mirrorNodeMutationBatchToRealtime\(documentEntries, previousNodesById\)/,
  );
  assert.match(
    fastMutation,
    /options\.reflowAutoLayout === true[\s\S]*autoLayoutReflowEntriesForDraft\([\s\S]*applyMixedAutoLayoutEntries\(nextEntries/,
  );
  assert.match(
    interactiveMutation,
    /pushLocalHistorySnapshot\([\s\S]*syncSelectedNodeFast\([\s\S]*reflowAutoLayout: options\.reflowAutoLayout === true/,
  );
  assert.match(
    observer,
    /applyRealtimeAutoLayoutContainerReflows\([\s\S]*clearDerivedNodeCaches\(\{ preserveRasterAssets: true \}\)[\s\S]*renderSidebarPanel\(\)[\s\S]*renderCanvas\(false/,
  );
  assert.doesNotMatch(
    observer,
    /pushLocalHistorySnapshot|mirrorNodeMutationBatchToRealtime|persistLocalScene/,
  );
});
