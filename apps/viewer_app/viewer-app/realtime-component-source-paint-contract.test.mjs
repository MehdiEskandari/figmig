import { createLayersDisclosureHarness } from './layers-disclosure-test-harness.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import * as Y from 'yjs';

import { canvasSelectionAccessibilitySemantics } from './canvas-accessibility-utils.js';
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

function createRealtimeComponentSourceRuntime({
  nodeById,
  initialNodeById,
  rt,
  caches,
  commitNodeRecord,
  renderSidebarPanel,
  renderCanvas,
}) {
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
  const realtimeBinding = sourceBetween(
    'function bindRealtimeMutationMirror()',
    'function renderAfterRealtimePageMutation(previousPageId)',
  );
  const nodeObserverSource = realtimeBinding.slice(
    realtimeBinding.indexOf('rt.nodes.observeDeep'),
    realtimeBinding.indexOf('rt.meta.observeDeep'),
  );

  return Function(
    'nodeById',
    'initialNodeById',
    'rt',
    'sharedRecordKeysFromEvents',
    'sharedRecordToPlain',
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
    'orderedVisiblePageDocumentNodesCache',
    `"use strict";
      let applyingRealtimeUpdate = false;
      let sceneGraphView = { revision: "stale" };
      let documentContentRevision = 90;
      function syncNodeRecord(nodeId, nextNode) {
        return commitNodeRecord(nodeId, nextNode, applyingRealtimeUpdate);
      }
      function cloneNodeRecord(node) { return structuredClone(node); }
      function textContentForNode(node) { return String(node?.text || node?.characters || ""); }
      function applyNodeStyleRefs(node) { return node; }
      function repairLegacyEmptyDetachedInstance(node) { return node; }
      function syncActiveDocumentTextEditorFromRealtime() {}
      function realtimeNodeCollectionsNeedRebuild() { return false; }
      function rebuildRealtimeNodeCollections() {
        throw new Error("component source paint updates must remain non-structural");
      }
      function reconcileSelectionAfterRealtimeNodeStructure() {
        throw new Error("component source paint updates must preserve selection");
      }
      function applyRealtimeAutoLayoutContainerReflows() { return []; }
      function reconcilePrototypeInteractionStateAfterHistoryRestore() {}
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
    new Map(),
  );
}

test('Videos main-component vector repaint invalidates the visible instance tile atomically', () => {
  // Exact source/consumer pair from Videos job
  // 1f0f7e9c9d20417a80896ff80c4d9f9c:
  // source page 0:2, component 62:2424, vector 62:2425;
  // visible page 32:1262, instance 62:3076.
  const master = {
    id: '62:2424',
    pageId: '0:2',
    parentId: '62:1958',
    parentPosition: '~@',
    index: 518,
    type: 'SYMBOL',
    kind: 'SYMBOL',
    name: 'Icon=heart',
    visible: true,
    locked: false,
    x: 41,
    y: 0,
    width: 16,
    height: 16,
    absoluteTransform: {
      m00: 1, m01: 0, m02: 41,
      m10: 0, m11: 1, m12: 0,
    },
  };
  const sourceVector = {
    id: '62:2425',
    pageId: '0:2',
    parentId: master.id,
    parentPosition: '!',
    index: 519,
    type: 'VECTOR',
    kind: 'SHAPE',
    shapeType: 'VECTOR',
    name: 'Vector',
    visible: true,
    locked: false,
    opacity: 1,
    x: 42,
    y: 2,
    width: 14,
    height: 12,
    localWidth: 14,
    localHeight: 12,
    absoluteTransform: {
      m00: 1, m01: 0, m02: 42,
      m10: 0, m11: 1, m12: 2,
    },
    strokes: [{
      type: 'SOLID',
      opacity: 1,
      color: 'rgba(0, 0, 0, 1)',
      blendMode: 'NORMAL',
    }],
    strokeVectorPaths: [{
      blobId: 546,
      windingRule: 'NONZERO',
      styleID: 0,
      svgPath: 'M 12.92 1.06 L 12.22 1.77 L 7 12 L 1.79 6.88 Z',
      segmentCount: 157,
    }],
    strokeWeight: 2,
    strokeAlign: 'CENTER',
    strokeCap: 'ROUND',
    strokeJoin: 'ROUND',
    overrideKey: '1168:3988',
  };
  const instance = {
    id: '62:3076',
    pageId: '32:1262',
    parentId: '62:3071',
    parentPosition: '&P',
    index: 1147,
    type: 'INSTANCE',
    kind: 'INSTANCE',
    name: 'Heart1',
    visible: true,
    locked: false,
    x: 2160,
    y: 480,
    width: 20,
    height: 20,
    absoluteTransform: {
      m00: 1, m01: 0, m02: 2160,
      m10: 0, m11: 1, m12: 480,
    },
    symbolId: master.id,
    instanceOverrides: [{
      path: ['1168:3988'],
      pathKey: '1168:3988',
      fills: [{
        type: 'SOLID',
        opacity: 1,
        color: 'rgba(255, 255, 255, 1)',
        blendMode: 'NORMAL',
      }],
    }],
    instanceDerived: [{
      path: ['1168:3988'],
      pathKey: '1168:3988',
      width: 17.5,
      height: 15,
      transform: {
        m00: 1, m01: 0, m02: 1.249985,
        m10: 0, m11: 1, m12: 2.49997,
      },
      strokeWeight: 2.36,
    }],
  };
  const inboundVector = {
    ...sourceVector,
    strokes: [{
      type: 'SOLID',
      opacity: 1,
      color: 'rgba(255, 0, 128, 1)',
      blendMode: 'NORMAL',
    }],
    strokeVectorPaths: [{
      ...sourceVector.strokeVectorPaths[0],
      svgPath: 'M 12.5 1.06 L 12.22 1.77 L 7 12 L 1.79 6.88 Z',
    }],
    strokeWeight: 3,
  };

  const left = new Y.Doc();
  const right = new Y.Doc();
  const leftNodes = left.getMap('nodes');
  const rightNodes = right.getMap('nodes');
  left.transact(() => {
    // The durable peer record changes only the hidden main-component child.
    // Neither the placed instance nor any visible derived descendant is sent.
    writeSharedRecord(leftNodes, sourceVector.id, sourceVector, {
      createMap: () => new Y.Map(),
      createText: () => new Y.Text(),
    });
  }, 'baseline');
  connectDocs(left, right);

  const nodeById = new Map([
    [master.id, structuredClone(master)],
    [sourceVector.id, structuredClone(sourceVector)],
    [instance.id, structuredClone(instance)],
  ]);
  const initialNodeById = new Map(Array.from(nodeById, ([id, node]) => [
    id,
    structuredClone(node),
  ]));
  const state = {
    pageId: instance.pageId,
    selectedId: instance.id,
    selectedLayerTreeId: instance.id,
    selectedLayerTreeIds: [instance.id],
    viewport: { scale: 1.5, panX: -3200, panY: -610 },
  };
  const disclosure = createLayersDisclosureHarness(state.pageId, [instance.parentId, instance.id]);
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
    depth: new Map([[sourceVector.id, 3]]),
    order: new Map([[sourceVector.id, ['$', '~@', '!']]]),
    override: new Map([[sourceVector.id, ['stale']]]),
    instance: new Map([[instance.id, { stale: true }]]),
    vectorShape: new Map([[sourceVector.id, 'vector']]),
    symbolDefaults: new Map([[master.id, { stale: true }]]),
    symbolText: new Map([[master.id, { stale: true }]]),
    layerTree: new Map([[instance.pageId, { stale: true }]]),
  };
  const spatial = actualDocumentTileSpatialIndex();
  const tileRect = { x: 2048, y: 0, width: 512, height: 1024 };
  const materializedVector = () => {
    const source = nodeById.get(sourceVector.id);
    const host = nodeById.get(instance.id);
    const sourceMaster = nodeById.get(master.id);
    const scaleX = host.width / sourceMaster.width;
    const scaleY = host.height / sourceMaster.height;
    const offsetX = host.x - (sourceMaster.x * scaleX);
    const offsetY = host.y - (sourceMaster.y * scaleY);
    return {
      ...source,
      id: `virtual:${host.id}:${source.id}`,
      pageId: host.pageId,
      parentId: host.id,
      sourceNodeId: source.id,
      originInstanceId: host.id,
      x: Math.round(((source.x * scaleX) + offsetX) * 100) / 100,
      y: Math.round(((source.y * scaleY) + offsetY) * 100) / 100,
      width: 17.5,
      height: 15,
      fills: structuredClone(host.instanceOverrides[0].fills),
      strokes: structuredClone(source.strokes),
      strokeVectorPaths: structuredClone(source.strokeVectorPaths),
      strokeWeight: source.strokeWeight,
      absoluteTransform: {
        m00: scaleX,
        m01: 0,
        m02: Math.round(((source.x * scaleX) + offsetX) * 100) / 100,
        m10: 0,
        m11: scaleY,
        m12: Math.round(((source.y * scaleY) + offsetY) * 100) / 100,
      },
    };
  };
  const sceneNodes = () => {
    const node = materializedVector();
    return [{
      id: `renderable:${instance.pageId}:${node.id}`,
      sourceId: node.id,
      interactionSourceId: instance.id,
      sourceNode: node,
      worldBounds: {
        x: node.x,
        y: node.y,
        width: node.width,
        height: node.height,
      },
    }];
  };
  spatial.rebuildDocumentTileSpatialIndex(instance.pageId, sceneNodes());
  assert.equal(spatial.documentTileEffectiveRev(tileRect), 0);

  const captureSurface = () => {
    const visibleVector = materializedVector();
    spatial.rebuildDocumentTileSpatialIndex(instance.pageId, sceneNodes());
    return {
      canvas: {
        derivedId: visibleVector.id,
        sourceNodeId: visibleVector.sourceNodeId,
        originInstanceId: visibleVector.originInstanceId,
        bounds: {
          x: visibleVector.x,
          y: visibleVector.y,
          width: visibleVector.width,
          height: visibleVector.height,
        },
        strokeColor: visibleVector.strokes[0].color,
        strokeWeight: visibleVector.strokeWeight,
        strokePath: visibleVector.strokeVectorPaths[0].svgPath,
        tileRevision: spatial.documentTileEffectiveRev(tileRect),
      },
      inspector: {
        selectedId: nodeById.get(state.selectedId).id,
        selectedName: nodeById.get(state.selectedId).name,
        symbolId: nodeById.get(state.selectedId).symbolId,
        sourceStrokeColor: nodeById.get(sourceVector.id).strokes[0].color,
      },
      layers: {
        selectedRowId: state.selectedLayerTreeId,
        hostId: instance.id,
        virtualChildId: `layer-virtual:${instance.id}:1168:3988:${sourceVector.id}`,
        virtualChildName: nodeById.get(sourceVector.id).name,
        expanded: disclosure.snapshot(),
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

  const runtime = createRealtimeComponentSourceRuntime({
    nodeById,
    initialNodeById,
    rt: { nodes: leftNodes },
    caches,
    commitNodeRecord(nodeId, nextNode, applyingRealtimeUpdate) {
      assert.equal(applyingRealtimeUpdate, true);
      if (!applyingRealtimeUpdate) {
        localHistory.entries.push({ label: 'component source paint' });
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
    writeSharedRecord(rightNodes, inboundVector.id, inboundVector, {
      createMap: () => new Y.Map(),
      createText: () => new Y.Text(),
    });
  }, 'peer-main-component-vector-paint');
  Y.applyUpdateV2(
    left,
    Y.encodeStateAsUpdateV2(right, stateVector),
    'remote-peer',
  );

  assert.deepEqual(publishOrder, [
    `sync:${sourceVector.id}`,
    'clear-derived',
    'layers',
    'canvas-inspector-status',
  ]);
  assert.equal(surfaces.length, 2);
  assert.deepEqual(surfaces[0].snapshot, surfaces[1].snapshot);
  for (const publication of surfaces) {
    assert.deepEqual(publication.snapshot.canvas.bounds, {
      x: 2161.25,
      y: 482.5,
      width: 17.5,
      height: 15,
    });
    assert.equal(publication.snapshot.canvas.derivedId, 'virtual:62:3076:62:2425');
    assert.equal(publication.snapshot.canvas.sourceNodeId, sourceVector.id);
    assert.equal(publication.snapshot.canvas.originInstanceId, instance.id);
    assert.equal(publication.snapshot.canvas.strokeColor, 'rgba(255, 0, 128, 1)');
    assert.equal(publication.snapshot.canvas.strokeWeight, 3);
    assert.equal(
      publication.snapshot.canvas.strokePath,
      inboundVector.strokeVectorPaths[0].svgPath,
    );
    assert.ok(
      publication.snapshot.canvas.tileRevision > 0,
      'same-bounds source vector paint/path updates must invalidate the visible instance tile',
    );
    assert.deepEqual(publication.snapshot.inspector, {
      selectedId: instance.id,
      selectedName: 'Heart1',
      symbolId: master.id,
      sourceStrokeColor: 'rgba(255, 0, 128, 1)',
    });
    assert.deepEqual(publication.snapshot.layers, {
      selectedRowId: instance.id,
      hostId: instance.id,
      virtualChildId: 'layer-virtual:62:3076:1168:3988:62:2425',
      virtualChildName: 'Vector',
      expanded: [instance.parentId, instance.id],
    });
    assert.deepEqual(publication.snapshot.selection, {
      selectedId: instance.id,
      selectedLayerTreeId: instance.id,
      selectedLayerTreeIds: [instance.id],
    });
    assert.deepEqual(publication.snapshot.camera, {
      scale: 1.5,
      panX: -3200,
      panY: -610,
    });
    assert.equal(
      publication.snapshot.url,
      `#page=${instance.pageId}&selection=${instance.id}`,
    );
    assert.equal(publication.snapshot.status, '1 item selected. Zoom 150%.');
  }
  assert.equal(runtime.documentContentRevision(), 91);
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

  // Reload-shaped recovery: the manifest source vector is stale locally while
  // the authoritative map still contains only the peer-updated source record.
  nodeById.set(sourceVector.id, structuredClone(sourceVector));
  publishOrder.length = 0;
  runtime.applyRealtimeNodeSnapshot(leftNodes);
  const reloadSnapshot = captureSurface();
  assert.equal(reloadSnapshot.canvas.strokeColor, 'rgba(255, 0, 128, 1)');
  assert.equal(reloadSnapshot.canvas.strokeWeight, 3);
  assert.equal(
    reloadSnapshot.canvas.strokePath,
    inboundVector.strokeVectorPaths[0].svgPath,
  );
  assert.deepEqual({
    selection: [
      state.selectedId,
      state.selectedLayerTreeId,
      state.selectedLayerTreeIds,
    ],
    camera: state.viewport,
    expanded: disclosure.snapshot(),
    url: reloadSnapshot.url,
    status: reloadSnapshot.status,
    localPersistenceWrites,
    localOutboxWrites,
    localHistory,
    undo: localUndo.undoStack.length,
    redo: localUndo.redoStack.length,
  }, {
    selection: [instance.id, instance.id, [instance.id]],
    camera: { scale: 1.5, panX: -3200, panY: -610 },
    expanded: [instance.parentId, instance.id],
    url: `#page=${instance.pageId}&selection=${instance.id}`,
    status: '1 item selected. Zoom 150%.',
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

test('Videos main-component text-style update invalidates the unchanged-bounds instance text tile', () => {
  // Exact inherited text pair from Videos job
  // 1f0f7e9c9d20417a80896ff80c4d9f9c, page 32:1267
  // "🎶 Music and audio": source 403:2171 in component 372:1826 is
  // materialized by visible instance 824:3992 without a text/style override.
  const master = {
    id: '372:1826',
    pageId: '32:1267',
    parentId: '372:1827',
    parentPosition: '$',
    index: 1337,
    type: 'SYMBOL',
    kind: 'VARIANT',
    name: 'Property 1=Paused',
    visible: true,
    locked: false,
    opacity: 1,
    x: 1621,
    y: 988,
    width: 200,
    height: 332,
    absoluteTransform: {
      m00: 1, m01: 0, m02: 1621,
      m10: 0, m11: 1, m12: 988,
    },
    variantProps: [{
      defId: '3042298610:1086140708',
      value: 'Paused',
    }],
  };
  const sourceText = {
    id: '403:2171',
    pageId: '32:1267',
    parentId: master.id,
    parentPosition: '%',
    index: 1367,
    type: 'TEXT',
    kind: 'TEXT',
    name: 'Paused',
    visible: true,
    locked: false,
    opacity: 1,
    x: 1693,
    y: 1292.5,
    width: 57,
    height: 19,
    localWidth: 57,
    localHeight: 19,
    absoluteTransform: {
      m00: 1, m01: 0, m02: 1693,
      m10: 0, m11: 1, m12: 1292.5,
    },
    text: 'Paused ',
    fontFamily: 'Inter',
    fontStyle: 'Medium',
    fontSize: 16,
    fontWeight: 500,
    lineHeight: 19,
    lineHeightUnit: 'AUTO',
    letterSpacing: 0,
    letterSpacingUnit: 'PERCENT',
    textAlignVertical: 'TOP',
    textAutoResize: 'WIDTH_AND_HEIGHT',
    textLineBaselineX: 0,
    textLineBaselineY: 15.32,
    textLineWidth: 61,
    fills: [{
      type: 'SOLID',
      opacity: 1,
      color: 'rgba(0, 0, 0, 1)',
      blendMode: 'NORMAL',
    }],
  };
  const instance = {
    id: '824:3992',
    pageId: '32:1267',
    parentId: '208:1940',
    parentPosition: ')SOTQT',
    index: 1731,
    type: 'INSTANCE',
    kind: 'INSTANCE',
    name: '002',
    visible: true,
    locked: false,
    opacity: 1,
    x: 2020,
    y: 192,
    width: 200,
    height: 332,
    absoluteTransform: {
      m00: 1, m01: 0, m02: 2020,
      m10: 0, m11: 1, m12: 192,
    },
    symbolId: master.id,
    instanceOverrides: [{
      path: [master.id],
      pathKey: master.id,
      name: '002',
    }],
    instanceDerived: [{
      path: [sourceText.id],
      pathKey: sourceText.id,
    }],
  };
  const inboundText = {
    ...sourceText,
    fontStyle: 'Bold',
    fontSize: 18,
    fontWeight: 700,
    lineHeight: 22,
    letterSpacing: 2,
    // The source and visible materialized boxes intentionally remain exact.
    x: sourceText.x,
    y: sourceText.y,
    width: sourceText.width,
    height: sourceText.height,
  };

  const left = new Y.Doc();
  const right = new Y.Doc();
  const leftNodes = left.getMap('nodes');
  const rightNodes = right.getMap('nodes');
  left.transact(() => {
    writeSharedRecord(leftNodes, sourceText.id, sourceText, {
      createMap: () => new Y.Map(),
      createText: () => new Y.Text(),
    });
  }, 'baseline');
  connectDocs(left, right);

  const nodeById = new Map([
    [master.id, structuredClone(master)],
    [sourceText.id, structuredClone(sourceText)],
    [instance.id, structuredClone(instance)],
  ]);
  const initialNodeById = new Map(Array.from(nodeById, ([id, node]) => [
    id,
    structuredClone(node),
  ]));
  const virtualLayerId = `layer-virtual:${instance.id}:${sourceText.id}:${sourceText.id}`;
  const state = {
    pageId: instance.pageId,
    selectedId: instance.id,
    selectedLayerTreeId: virtualLayerId,
    selectedLayerTreeIds: [virtualLayerId],
    viewport: { scale: 1.25, panX: -1680, panY: 120 },
  };
  const disclosure = createLayersDisclosureHarness(state.pageId, [instance.parentId, instance.id]);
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
    depth: new Map([[sourceText.id, 3]]),
    order: new Map([[sourceText.id, ['$', '%']]]),
    override: new Map([[sourceText.id, ['stale']]]),
    instance: new Map([[instance.id, { stale: true }]]),
    vectorShape: new Map([[sourceText.id, 'text']]),
    symbolDefaults: new Map([[master.id, { stale: true }]]),
    symbolText: new Map([[master.id, { stale: true }]]),
    layerTree: new Map([[instance.pageId, { stale: true }]]),
  };
  const spatial = actualDocumentTileSpatialIndex();
  const tileRect = { x: 2048, y: 0, width: 512, height: 1024 };
  const materializedText = () => {
    const source = nodeById.get(sourceText.id);
    const host = nodeById.get(instance.id);
    const sourceMaster = nodeById.get(master.id);
    const scaleX = host.width / sourceMaster.width;
    const scaleY = host.height / sourceMaster.height;
    const offsetX = host.x - (sourceMaster.x * scaleX);
    const offsetY = host.y - (sourceMaster.y * scaleY);
    return {
      ...source,
      id: `virtual:${host.id}:${source.id}`,
      pageId: host.pageId,
      parentId: host.id,
      sourceNodeId: source.id,
      originInstanceId: host.id,
      x: Math.round(((source.x * scaleX) + offsetX) * 100) / 100,
      y: Math.round(((source.y * scaleY) + offsetY) * 100) / 100,
      width: source.width,
      height: source.height,
      absoluteTransform: {
        m00: scaleX,
        m01: 0,
        m02: Math.round(((source.x * scaleX) + offsetX) * 100) / 100,
        m10: 0,
        m11: scaleY,
        m12: Math.round(((source.y * scaleY) + offsetY) * 100) / 100,
      },
    };
  };
  const sceneNodes = () => {
    const node = materializedText();
    return [{
      id: `renderable:${instance.pageId}:${node.id}`,
      sourceId: node.id,
      interactionSourceId: instance.id,
      sourceNode: node,
      worldBounds: {
        x: node.x,
        y: node.y,
        width: node.width,
        height: node.height,
      },
    }];
  };
  spatial.rebuildDocumentTileSpatialIndex(instance.pageId, sceneNodes());
  assert.equal(spatial.documentTileEffectiveRev(tileRect), 0);

  const captureSurface = () => {
    const visibleText = materializedText();
    spatial.rebuildDocumentTileSpatialIndex(instance.pageId, sceneNodes());
    return {
      canvas: {
        derivedId: visibleText.id,
        sourceNodeId: visibleText.sourceNodeId,
        originInstanceId: visibleText.originInstanceId,
        bounds: {
          x: visibleText.x,
          y: visibleText.y,
          width: visibleText.width,
          height: visibleText.height,
        },
        text: visibleText.text,
        fontFamily: visibleText.fontFamily,
        fontStyle: visibleText.fontStyle,
        fontSize: visibleText.fontSize,
        fontWeight: visibleText.fontWeight,
        lineHeight: visibleText.lineHeight,
        letterSpacing: visibleText.letterSpacing,
        tileRevision: spatial.documentTileEffectiveRev(tileRect),
      },
      inspector: {
        selectedHostId: nodeById.get(state.selectedId).id,
        selectedHostName: nodeById.get(state.selectedId).name,
        symbolId: nodeById.get(state.selectedId).symbolId,
        sourceTextStyle: {
          fontFamily: nodeById.get(sourceText.id).fontFamily,
          fontStyle: nodeById.get(sourceText.id).fontStyle,
          fontSize: nodeById.get(sourceText.id).fontSize,
          fontWeight: nodeById.get(sourceText.id).fontWeight,
          lineHeight: nodeById.get(sourceText.id).lineHeight,
          letterSpacing: nodeById.get(sourceText.id).letterSpacing,
        },
      },
      layers: {
        selectedRowId: state.selectedLayerTreeId,
        hostId: instance.id,
        virtualChildId: virtualLayerId,
        virtualChildName: nodeById.get(sourceText.id).name,
        expanded: disclosure.snapshot(),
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

  const runtime = createRealtimeComponentSourceRuntime({
    nodeById,
    initialNodeById,
    rt: { nodes: leftNodes },
    caches,
    commitNodeRecord(nodeId, nextNode, applyingRealtimeUpdate) {
      assert.equal(applyingRealtimeUpdate, true);
      if (!applyingRealtimeUpdate) {
        localHistory.entries.push({ label: 'component source text style' });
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
    writeSharedRecord(rightNodes, inboundText.id, inboundText, {
      createMap: () => new Y.Map(),
      createText: () => new Y.Text(),
    });
  }, 'peer-main-component-text-style');
  Y.applyUpdateV2(
    left,
    Y.encodeStateAsUpdateV2(right, stateVector),
    'remote-peer',
  );

  assert.deepEqual(publishOrder, [
    `sync:${sourceText.id}`,
    'clear-derived',
    'layers',
    'canvas-inspector-status',
  ]);
  assert.equal(surfaces.length, 2);
  assert.deepEqual(surfaces[0].snapshot, surfaces[1].snapshot);
  for (const publication of surfaces) {
    assert.deepEqual(publication.snapshot.canvas.bounds, {
      x: 2092,
      y: 496.5,
      width: 57,
      height: 19,
    });
    assert.equal(publication.snapshot.canvas.derivedId, 'virtual:824:3992:403:2171');
    assert.equal(publication.snapshot.canvas.sourceNodeId, sourceText.id);
    assert.equal(publication.snapshot.canvas.originInstanceId, instance.id);
    assert.equal(publication.snapshot.canvas.text, 'Paused ');
    assert.equal(publication.snapshot.canvas.fontFamily, 'Inter');
    assert.equal(publication.snapshot.canvas.fontStyle, 'Bold');
    assert.equal(publication.snapshot.canvas.fontSize, 18);
    assert.equal(publication.snapshot.canvas.fontWeight, 700);
    assert.equal(publication.snapshot.canvas.lineHeight, 22);
    assert.equal(publication.snapshot.canvas.letterSpacing, 2);
    assert.ok(
      publication.snapshot.canvas.tileRevision > 0,
      'same-bounds source text-style updates must invalidate the visible instance tile',
    );
    assert.deepEqual(publication.snapshot.inspector, {
      selectedHostId: instance.id,
      selectedHostName: '002',
      symbolId: master.id,
      sourceTextStyle: {
        fontFamily: 'Inter',
        fontStyle: 'Bold',
        fontSize: 18,
        fontWeight: 700,
        lineHeight: 22,
        letterSpacing: 2,
      },
    });
    assert.deepEqual(publication.snapshot.layers, {
      selectedRowId: virtualLayerId,
      hostId: instance.id,
      virtualChildId: virtualLayerId,
      virtualChildName: 'Paused',
      expanded: [instance.parentId, instance.id],
    });
    assert.deepEqual(publication.snapshot.selection, {
      selectedId: instance.id,
      selectedLayerTreeId: virtualLayerId,
      selectedLayerTreeIds: [virtualLayerId],
    });
    assert.deepEqual(publication.snapshot.camera, {
      scale: 1.25,
      panX: -1680,
      panY: 120,
    });
    assert.equal(
      publication.snapshot.url,
      `#page=${instance.pageId}&selection=${instance.id}`,
    );
    assert.equal(publication.snapshot.status, '1 item selected. Zoom 125%.');
  }
  assert.equal(runtime.documentContentRevision(), 91);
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

  nodeById.set(sourceText.id, structuredClone(sourceText));
  publishOrder.length = 0;
  runtime.applyRealtimeNodeSnapshot(leftNodes);
  const reloadSnapshot = captureSurface();
  assert.deepEqual({
    fontStyle: reloadSnapshot.canvas.fontStyle,
    fontSize: reloadSnapshot.canvas.fontSize,
    fontWeight: reloadSnapshot.canvas.fontWeight,
    lineHeight: reloadSnapshot.canvas.lineHeight,
    letterSpacing: reloadSnapshot.canvas.letterSpacing,
    bounds: reloadSnapshot.canvas.bounds,
    selection: [
      state.selectedId,
      state.selectedLayerTreeId,
      state.selectedLayerTreeIds,
    ],
    camera: state.viewport,
    url: reloadSnapshot.url,
    status: reloadSnapshot.status,
    localPersistenceWrites,
    localOutboxWrites,
    localHistory,
    undo: localUndo.undoStack.length,
    redo: localUndo.redoStack.length,
  }, {
    fontStyle: 'Bold',
    fontSize: 18,
    fontWeight: 700,
    lineHeight: 22,
    letterSpacing: 2,
    bounds: { x: 2092, y: 496.5, width: 57, height: 19 },
    selection: [instance.id, virtualLayerId, [virtualLayerId]],
    camera: { scale: 1.25, panX: -1680, panY: 120 },
    url: `#page=${instance.pageId}&selection=${instance.id}`,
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

test('Videos main-component opacity update repaints inherited instance descendants at unchanged bounds', () => {
  // Exact inherited container pair from Videos job
  // 1f0f7e9c9d20417a80896ff80c4d9f9c, page 32:1262:
  // source frame 438:2000 "info" in component 438:1991 "Video card"
  // is materialized by visible instance 474:2333 "Video 1". The instance has
  // no opacity override for this path, so both text children inherit 0.42.
  const master = {
    id: '438:1991',
    pageId: '32:1262',
    parentId: '438:1989',
    type: 'SYMBOL',
    kind: 'COMPONENT',
    name: 'Video card',
    visible: true,
    locked: false,
    opacity: 1,
    x: 3322,
    y: 1022,
    width: 280,
    height: 520,
  };
  const sourceFrame = {
    id: '438:2000',
    pageId: master.pageId,
    parentId: master.id,
    parentPosition: '#',
    index: 1415,
    type: 'FRAME',
    kind: 'FRAME',
    name: 'info',
    visible: true,
    locked: false,
    opacity: 1,
    x: 3334,
    y: 1446.56,
    width: 254.91,
    height: 76.56,
    childIds: ['438:2001', '438:2002'],
    layoutMode: 'VERTICAL',
  };
  const sourceIndex = {
    id: '438:2001',
    pageId: master.pageId,
    parentId: sourceFrame.id,
    type: 'TEXT',
    kind: 'TEXT',
    name: '01',
    visible: true,
    locked: false,
    opacity: 1,
    x: 3334,
    y: 1446.56,
    width: 254.91,
    height: 55,
    text: '01',
  };
  const sourceDescription = {
    id: '438:2002',
    pageId: master.pageId,
    parentId: sourceFrame.id,
    type: 'TEXT',
    kind: 'TEXT',
    name: 'Description',
    visible: true,
    locked: false,
    opacity: 1,
    x: 3334,
    y: 1506.12,
    width: 254.91,
    height: 17,
    text: 'Description',
  };
  const instance = {
    id: '474:2333',
    pageId: '32:1262',
    parentId: '474:2651',
    type: 'INSTANCE',
    kind: 'INSTANCE',
    name: 'Video 1',
    visible: true,
    locked: false,
    opacity: 1,
    x: 3727,
    y: 1542,
    width: 280,
    height: 520,
    symbolId: master.id,
    instanceDerived: [{
      path: [sourceFrame.id],
      pathKey: sourceFrame.id,
    }],
  };
  const inboundFrame = {
    ...sourceFrame,
    opacity: 0.42,
    // The peer changes only paint semantics, never source or instance geometry.
    x: sourceFrame.x,
    y: sourceFrame.y,
    width: sourceFrame.width,
    height: sourceFrame.height,
  };

  const left = new Y.Doc();
  const right = new Y.Doc();
  const leftNodes = left.getMap('nodes');
  const rightNodes = right.getMap('nodes');
  left.transact(() => {
    writeSharedRecord(leftNodes, sourceFrame.id, sourceFrame, {
      createMap: () => new Y.Map(),
      createText: () => new Y.Text(),
    });
  }, 'baseline');
  connectDocs(left, right);

  const records = [master, sourceFrame, sourceIndex, sourceDescription, instance];
  const nodeById = new Map(records.map((node) => [node.id, structuredClone(node)]));
  const initialNodeById = new Map(records.map((node) => [node.id, structuredClone(node)]));
  const virtualLayerId = `layer-virtual:${instance.id}:${sourceFrame.id}:${sourceFrame.id}`;
  const state = {
    pageId: instance.pageId,
    selectedId: instance.id,
    selectedLayerTreeId: virtualLayerId,
    selectedLayerTreeIds: [virtualLayerId],
    viewport: { scale: 1, panX: -3450, panY: -1700 },
  };
  const disclosure = createLayersDisclosureHarness(state.pageId, [instance.parentId, instance.id, virtualLayerId]);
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
    depth: new Map([[sourceFrame.id, 2]]),
    order: new Map([[sourceFrame.id, ['#']]]),
    override: new Map([[sourceFrame.id, ['stale']]]),
    instance: new Map([[instance.id, { stale: true }]]),
    vectorShape: new Map([[sourceFrame.id, 'frame']]),
    symbolDefaults: new Map([[master.id, { stale: true }]]),
    symbolText: new Map([[master.id, { stale: true }]]),
    layerTree: new Map([[instance.pageId, { stale: true }]]),
  };
  const spatial = actualDocumentTileSpatialIndex();
  const tileRect = { x: 3584, y: 1536, width: 512, height: 1024 };
  const materializedNodes = () => {
    const currentFrame = nodeById.get(sourceFrame.id);
    const host = nodeById.get(instance.id);
    const sourceMaster = nodeById.get(master.id);
    const offsetX = host.x - sourceMaster.x;
    const offsetY = host.y - sourceMaster.y;
    const frameOpacity = currentFrame.opacity;
    return [currentFrame, sourceIndex, sourceDescription].map((source) => ({
      ...source,
      id: `virtual:${host.id}:${source.id}`,
      pageId: host.pageId,
      parentId: source.id === currentFrame.id
        ? host.id
        : `virtual:${host.id}:${currentFrame.id}`,
      sourceNodeId: source.id,
      originInstanceId: host.id,
      x: Math.round((source.x + offsetX) * 100) / 100,
      y: Math.round((source.y + offsetY) * 100) / 100,
      opacity: frameOpacity * (source.id === currentFrame.id ? 1 : source.opacity),
      instanceEffectiveOpacity: frameOpacity * (source.id === currentFrame.id ? 1 : source.opacity),
    }));
  };
  const sceneNodes = () => materializedNodes().map((node) => ({
    id: `renderable:${instance.pageId}:${node.id}`,
    sourceId: node.id,
    interactionSourceId: instance.id,
    sourceNode: node,
    worldBounds: {
      x: node.x,
      y: node.y,
      width: node.width,
      height: node.height,
    },
  }));
  spatial.rebuildDocumentTileSpatialIndex(instance.pageId, sceneNodes());
  assert.equal(spatial.documentTileEffectiveRev(tileRect), 0);

  const captureSurface = () => {
    const visibleNodes = materializedNodes();
    spatial.rebuildDocumentTileSpatialIndex(instance.pageId, sceneNodes());
    return {
      canvas: {
        nodes: visibleNodes.map((node) => ({
          id: node.id,
          sourceNodeId: node.sourceNodeId,
          bounds: {
            x: node.x,
            y: node.y,
            width: node.width,
            height: node.height,
          },
          opacity: node.opacity,
          instanceEffectiveOpacity: node.instanceEffectiveOpacity,
        })),
        tileRevision: spatial.documentTileEffectiveRev(tileRect),
      },
      inspector: {
        selectedHostId: nodeById.get(state.selectedId).id,
        selectedHostName: nodeById.get(state.selectedId).name,
        sourceFrameId: nodeById.get(sourceFrame.id).id,
        sourceFrameOpacity: nodeById.get(sourceFrame.id).opacity,
      },
      layers: {
        selectedRowId: state.selectedLayerTreeId,
        hostId: instance.id,
        virtualChildId: virtualLayerId,
        virtualChildName: nodeById.get(sourceFrame.id).name,
        expanded: disclosure.snapshot(),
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

  const runtime = createRealtimeComponentSourceRuntime({
    nodeById,
    initialNodeById,
    rt: { nodes: leftNodes },
    caches,
    commitNodeRecord(nodeId, nextNode, applyingRealtimeUpdate) {
      assert.equal(applyingRealtimeUpdate, true);
      if (!applyingRealtimeUpdate) {
        localHistory.entries.push({ label: 'component source opacity' });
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
    writeSharedRecord(rightNodes, inboundFrame.id, inboundFrame, {
      createMap: () => new Y.Map(),
      createText: () => new Y.Text(),
    });
  }, 'peer-main-component-opacity');
  Y.applyUpdateV2(
    left,
    Y.encodeStateAsUpdateV2(right, stateVector),
    'remote-peer',
  );

  assert.deepEqual(publishOrder, [
    `sync:${sourceFrame.id}`,
    'clear-derived',
    'layers',
    'canvas-inspector-status',
  ]);
  assert.equal(surfaces.length, 2);
  assert.deepEqual(surfaces[0].snapshot, surfaces[1].snapshot);
  for (const publication of surfaces) {
    assert.deepEqual(publication.snapshot.canvas.nodes, [
      {
        id: 'virtual:474:2333:438:2000',
        sourceNodeId: '438:2000',
        bounds: { x: 3739, y: 1966.56, width: 254.91, height: 76.56 },
        opacity: 0.42,
        instanceEffectiveOpacity: 0.42,
      },
      {
        id: 'virtual:474:2333:438:2001',
        sourceNodeId: '438:2001',
        bounds: { x: 3739, y: 1966.56, width: 254.91, height: 55 },
        opacity: 0.42,
        instanceEffectiveOpacity: 0.42,
      },
      {
        id: 'virtual:474:2333:438:2002',
        sourceNodeId: '438:2002',
        bounds: { x: 3739, y: 2026.12, width: 254.91, height: 17 },
        opacity: 0.42,
        instanceEffectiveOpacity: 0.42,
      },
    ]);
    assert.ok(
      publication.snapshot.canvas.tileRevision > 0,
      'same-bounds source opacity updates must invalidate the visible instance tile',
    );
    assert.deepEqual(publication.snapshot.inspector, {
      selectedHostId: instance.id,
      selectedHostName: 'Video 1',
      sourceFrameId: sourceFrame.id,
      sourceFrameOpacity: 0.42,
    });
    assert.deepEqual(publication.snapshot.layers, {
      selectedRowId: virtualLayerId,
      hostId: instance.id,
      virtualChildId: virtualLayerId,
      virtualChildName: 'info',
      expanded: [instance.parentId, instance.id, virtualLayerId],
    });
    assert.deepEqual(publication.snapshot.selection, {
      selectedId: instance.id,
      selectedLayerTreeId: virtualLayerId,
      selectedLayerTreeIds: [virtualLayerId],
    });
    assert.deepEqual(publication.snapshot.camera, state.viewport);
    assert.equal(
      publication.snapshot.url,
      `#page=${instance.pageId}&selection=${instance.id}`,
    );
    assert.equal(publication.snapshot.status, '1 item selected. Zoom 100%.');
  }
  assert.equal(runtime.documentContentRevision(), 91);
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

  nodeById.set(sourceFrame.id, structuredClone(sourceFrame));
  publishOrder.length = 0;
  runtime.applyRealtimeNodeSnapshot(leftNodes);
  const reloadSnapshot = captureSurface();
  assert.deepEqual({
    sourceOpacity: reloadSnapshot.inspector.sourceFrameOpacity,
    visibleOpacities: reloadSnapshot.canvas.nodes.map((node) => node.opacity),
    visibleBounds: reloadSnapshot.canvas.nodes.map((node) => node.bounds),
    selection: [
      state.selectedId,
      state.selectedLayerTreeId,
      state.selectedLayerTreeIds,
    ],
    camera: state.viewport,
    url: reloadSnapshot.url,
    status: reloadSnapshot.status,
    localPersistenceWrites,
    localOutboxWrites,
    localHistory,
    undo: localUndo.undoStack.length,
    redo: localUndo.redoStack.length,
  }, {
    sourceOpacity: 0.42,
    visibleOpacities: [0.42, 0.42, 0.42],
    visibleBounds: [
      { x: 3739, y: 1966.56, width: 254.91, height: 76.56 },
      { x: 3739, y: 1966.56, width: 254.91, height: 55 },
      { x: 3739, y: 2026.12, width: 254.91, height: 17 },
    ],
    selection: [instance.id, virtualLayerId, [virtualLayerId]],
    camera: { scale: 1, panX: -3450, panY: -1700 },
    url: `#page=${instance.pageId}&selection=${instance.id}`,
    status: '1 item selected. Zoom 100%.',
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

test('component source repaint ingress clears derivations before one receiver publication', () => {
  const binding = sourceBetween(
    'function bindRealtimeMutationMirror()',
    'function renderAfterRealtimePageMutation(previousPageId)',
  );
  const observer = binding.slice(
    binding.indexOf('rt.nodes.observeDeep'),
    binding.indexOf('rt.meta.observeDeep'),
  );
  const materialize = sourceBetween(
    'function materializeSymbolTree(',
    'const prototypePlaybackScrollOffsets = new Map()',
  );
  const tileSpatialIndex = sourceBetween(
    'function documentTilePaintGeometrySignature(node)',
    '// Unique sceneNodes whose buckets overlap a rect, preserving scene order.',
  );

  assert.match(
    observer,
    /applyRealtimeNodeEntry\(key, rt\.nodes\.get\(key\)\)[\s\S]*clearDerivedNodeCaches\(\{ preserveRasterAssets: true \}\)[\s\S]*renderSidebarPanel\(\)[\s\S]*renderCanvas\(false/,
  );
  assert.doesNotMatch(
    observer,
    /pushLocalHistorySnapshot|mirrorNodeMutationBatchToRealtime|persistLocalScene/,
  );
  assert.match(
    materialize,
    /const masterRoot = nodeById\.get\(effectiveSymbolId\)[\s\S]*walk\(nodeById\.get\(childId\)/,
  );
  assert.match(
    materialize,
    /cloneNodeForInstance\(\s*source,[\s\S]*clone = resolveNodeVariablePaints\(clone\)/,
  );
  assert.match(
    tileSpatialIndex,
    /visualSignature: documentTileVisualSignature\(sceneNode\)[\s\S]*ob\.visualSignature !== nb\.visualSignature/,
  );
  assert.match(
    tileSpatialIndex,
    /paintGeometry:/,
    'retained tiles must sign same-bounds fill, stroke, and vector-path paint',
  );
  assert.match(
    tileSpatialIndex,
    /const encoded = JSON\.stringify\(\{[\s\S]*fills:[\s\S]*strokes:[\s\S]*vectorPaths:[\s\S]*strokeVectorPaths:/,
  );
  assert.match(
    tileSpatialIndex,
    /text: String\(node\?\.text \?\? node\?\.characters[\s\S]*fontFamily:[\s\S]*fontStyle:[\s\S]*fontWeight:[\s\S]*fontSize:[\s\S]*lineHeight:[\s\S]*letterSpacing:/,
    'the same bounded signature must cover unchanged-bounds text and typography paint',
  );
  assert.match(
    tileSpatialIndex,
    /opacity: Number\(node\?\.opacity\) \|\| 0/,
    'the retained signature must cover inherited source opacity at unchanged bounds',
  );
  assert.match(
    materialize,
    /clone = applyInstanceAncestorOpacity\(clone, parentClone\)/,
    'materialization must publish inherited opacity before rendering descendants',
  );
  assert.match(
    tileSpatialIndex,
    /Math\.imul\(hash, 16777619\)[\s\S]*return `\$\{encoded\.length\}:\$\{\(hash >>> 0\)\.toString\(36\)\}`/,
    'the retained signature must stay bounded even for long vector paths',
  );
});
