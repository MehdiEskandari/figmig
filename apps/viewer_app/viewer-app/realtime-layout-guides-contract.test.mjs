import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import * as Y from 'yjs';

import { createInspectorGuidesPresentation } from './inspector-guides-presentation.js';
import { renderGuideSnapshot } from './inspector-guides-react-test-support.mjs';
import {
  autoLayoutStrokesIncluded,
  autoLayoutTextBaselineEnabled,
} from './auto-layout-advanced-utils.js';
import { resolveAutoLayoutSpec } from './auto-layout-reflow-utils.js';
import { canvasSelectionAccessibilitySemantics } from './canvas-accessibility-utils.js';
import { layoutGuideAxisBands } from './layout-guide-geometry.js';
import {
  sharedRecordKeysFromEvents,
  sharedRecordToPlain,
  writeSharedRecord,
} from './realtime-record-map.js';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const fixtureManifest = JSON.parse(await readFile(
  new URL('../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json', import.meta.url),
  'utf8',
));

const fixtureEvidence = Object.freeze({
  jobId: 'f5c80a10fdcd499e89d2ffc532415f60',
  pageId: '0:2',
  pageName: 'Internal Only Canvas',
  nodeId: '1342:22333',
  nodeName: 'iOS Safe Area',
});
const fixturePage = fixtureManifest.pages.find((page) => page.id === fixtureEvidence.pageId);
const safeArea = fixtureManifest.nodes.find((node) => node.id === fixtureEvidence.nodeId);

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  assert.notEqual(end, -1, `missing source marker: ${endMarker}`);
  return viewerSource.slice(start, end);
}

function clone(value) {
  return structuredClone(value);
}

const normalizeLayoutGuide = Function(
  `"use strict";
   ${sourceBetween(
     'function normalizeLayoutGuide(guide = {})',
     'function selectedLayoutGuides(node)',
   )}
   return normalizeLayoutGuide;`,
)();

function connectDocs(left, right) {
  Y.applyUpdateV2(right, Y.encodeStateAsUpdateV2(left), 'remote-bootstrap');
  Y.applyUpdateV2(left, Y.encodeStateAsUpdateV2(right), 'remote-bootstrap');
}

function writeNode(map, node) {
  writeSharedRecord(map, node.id, node, {
    createMap: () => new Y.Map(),
    createText: () => new Y.Text(),
  });
}

function syncPeerUpdate(sourceDoc, destinationDoc, origin = 'remote-peer') {
  Y.applyUpdateV2(
    destinationDoc,
    Y.encodeStateAsUpdateV2(sourceDoc, Y.encodeStateVector(destinationDoc)),
    origin,
  );
}

function mutateAuthorNode(authorDoc, authorNodes, mutator) {
  authorDoc.transact(() => {
    const previous = sharedRecordToPlain(authorNodes.get(fixtureEvidence.nodeId));
    writeNode(authorNodes, mutator(clone(previous)));
  }, 'viewer-node');
}

function normalizedRect(rect) {
  if (!rect) return null;
  return {
    x: Number(rect.x) || 0,
    y: Number(rect.y) || 0,
    width: Math.max(Number(rect.width ?? rect.w) || 0, 0),
    height: Math.max(Number(rect.height ?? rect.h) || 0, 0),
  };
}

function rgbaParts(value) {
  const parts = String(value || '').match(/[\d.]+/g)?.map(Number) || [];
  return {
    r: Number(parts[0]) || 0,
    g: Number(parts[1]) || 0,
    b: Number(parts[2]) || 0,
    a: Number.isFinite(parts[3]) ? parts[3] : 1,
  };
}

function rgbaToHex(value) {
  const { r, g, b } = rgbaParts(value);
  return `#${[r, g, b]
    .map((channel) => Math.max(0, Math.min(255, Math.round(channel)))
      .toString(16)
      .padStart(2, '0'))
    .join('')}`;
}

function inspectorRowsFromMarkup(markup) {
  const matches = Array.from(markup.matchAll(
    /<div class="design-layout-guide-row([^"]*)" data-design-layout-guide-row="(\d+)">/g,
  ));
  return matches.map((match, matchIndex) => {
    const nextMatch = matches[matchIndex + 1];
    const rowMarkup = markup.slice(match.index, nextMatch?.index || markup.length);
    return {
      sourceIndex: Number(match[2]),
      hidden: /\bis-hidden\b/.test(match[1]),
      label: /class="design-layout-guide-type-button[^"]*"[^>]*title="([^"]+)"/
        .exec(rowMarkup)?.[1] || '',
    };
  });
}

function layoutGuideInspectorSnapshot(node) {
  const resolvedRows = Array.isArray(node?.layoutGrids) ? node.layoutGrids.map(normalizeLayoutGuide) : [];
  const project = createInspectorGuidesPresentation({ rgbaParts, rgbaToHex, formatMetric: String,
    resolveStyleNode: () => null, getContext: () => ({ editable: true }), styleMatches: () => false,
    compatibleVariable: () => false });
  const snapshot = project({ representative: node, resolvedRows, visible: true, mixed: false, canApplyStyle: true,
    targets: [{ model: node, resolvedRows }], resources: { variables: new Map(), collections: new Map(), styles: new Map() } });
  const markup = renderGuideSnapshot(snapshot);
  return {
    sectionVisible: markup.includes('data-design-section="layoutGuide"'),
    rowCount: inspectorRowsFromMarkup(markup).length,
    rows: inspectorRowsFromMarkup(markup),
  };
}

function injectedLayoutGuideEntries(nodeById, state) {
  const entrySource = sourceBetween(
    'function layoutGuideEntriesForPage(page = currentPage())',
    'function autoLayoutPaddingBandRect(',
  );
  return Function(
    'nodeById',
    'state',
    'normalizeLayoutGuide',
    `"use strict";
      function currentPage() { return { id: state.pageId }; }
      function selectedNode() { return nodeById.get(state.selectedId) || null; }
      function selectedInspectorSelectionModel() {
        const node = selectedNode();return { entries: node ? [{ owner: 'document', inspectorNode: node }] : [] };
      }
      // This fixture owns unbound Guide/realtime transport, not numeric modes.
      function resolvedLayoutGuides(node) {
        return Array.isArray(node?.layoutGrids)
          ? node.layoutGrids.map((guide) => normalizeLayoutGuide(guide))
          : [];
      }
      function displayRectForNode(node) { return node; }
      function clipRectFromNode(node) { return node; }
      function normalizedRenderRect(rect) {
        if (!rect) return null;
        return {
          x: Number(rect.x) || 0,
          y: Number(rect.y) || 0,
          width: Math.max(Number(rect.width ?? rect.w) || 0, 0),
          height: Math.max(Number(rect.height ?? rect.h) || 0, 0),
        };
      }
      ${entrySource}
      return {
        forPage: () => layoutGuideEntriesForPage(),
        forNode: (node) => layoutGuideEntriesForNode(node),
      };`,
  )(nodeById, state, normalizeLayoutGuide);
}

function layoutGuideIdentity(guide) {
  const normalized = normalizeLayoutGuide(guide);
  return [
    normalized.type,
    normalized.alignment,
    normalized.visible,
    normalized.count,
    normalized.sectionSize,
    normalized.gutterSize,
    normalized.margin,
  ];
}

function canvasLayoutGuideSnapshot(nodeById, state) {
  const reader = injectedLayoutGuideEntries(nodeById, state);
  return reader.forPage().map((entry) => {
    const guide = normalizeLayoutGuide(entry.guide);
    const axisLength = guide.type === 'COLUMNS'
      ? entry.worldRect.width
      : guide.type === 'ROWS'
        ? entry.worldRect.height
        : 0;
    return {
      nodeId: entry.nodeId,
      identity: layoutGuideIdentity(guide),
      worldRect: clone(entry.worldRect),
      bands: axisLength > 0 ? layoutGuideAxisBands(guide, axisLength) : [],
    };
  });
}

function receiverSurfaceSnapshot({
  nodeById,
  state,
  documentContentRevision,
}) {
  const selected = nodeById.get(state.selectedId);
  return {
    node: {
      id: selected.id,
      name: selected.name,
      geometry: {
        x: selected.x,
        y: selected.y,
        width: selected.width,
        height: selected.height,
      },
      layoutGrids: selected.layoutGrids.map((guide) => normalizeLayoutGuide(guide)),
    },
    canvas: {
      guides: canvasLayoutGuideSnapshot(nodeById, state),
      documentContentRevision,
    },
    inspector: layoutGuideInspectorSnapshot(selected, state),
    layers: {
      selectedId: state.selectedId,
      selectedLayerTreeId: state.selectedLayerTreeId,
      selectedLayerTreeIds: clone(state.selectedLayerTreeIds),
      rowName: selected.name,
      rowType: selected.type,
      parentId: selected.parentId,
    },
    pageId: state.pageId,
    viewport: clone(state.viewport),
    url: state.url,
    status: canvasSelectionAccessibilitySemantics({
      targetKind: 'doc',
      selectionEntries: [{ owner: 'document', sourceId: state.selectedId }],
      zoomPercent: Math.round(state.viewport.scale * 100),
    }).statusMessage,
  };
}

function injectedRealtimeLayoutGuideReceiver({
  nodeById,
  initialNodeById,
  rt,
  publish,
  commitNodeRecord,
}) {
  const rebuildPredicateSource = sourceBetween(
    'function realtimeNodeCollectionsNeedRebuild(previousNode, nextNode)',
    'function realtimeAutoLayoutContainerSignature(node)',
  );
  const reflowSource = sourceBetween(
    'function realtimeAutoLayoutContainerSignature(node)',
    'function rebuildRealtimeNodeCollections()',
  );
  const snapshotSource = sourceBetween(
    'function applyRealtimeNodeSnapshot(nodesMap)',
    'function applyRealtimeNodeEntry(nodeId, value)',
  );
  const applySource = sourceBetween(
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
    'autoLayoutInfo',
    'autoLayoutStrokesIncluded',
    'autoLayoutTextBaselineEnabled',
    'commitNodeRecord',
    'publish',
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
      let documentContentRevision = 90;
      let structuralRebuilds = 0;
      let structuralSelectionReconciles = 0;
      function syncNodeRecord(nodeId, nextNode) {
        return commitNodeRecord(nodeId, nextNode, applyingRealtimeUpdate);
      }
      function cloneNodeRecord(node) { return structuredClone(node); }
      function textContentForNode(node) { return String(node?.text || ""); }
      function applyNodeStyleRefs(node) { return node; }
      function repairLegacyEmptyDetachedInstance(node) { return node; }
      function syncActiveDocumentTextEditorFromRealtime() {}
      function stableAutoLayoutDraftForReflow() {
        throw new Error("layout-guide-only edits must not build an Auto Layout draft");
      }
      function autoLayoutReflowEntriesForDraft() {
        throw new Error("layout-guide-only edits must not derive structural writes");
      }
      function rebuildRealtimeNodeCollections() {
        structuralRebuilds += 1;
      }
      function reconcileSelectionAfterRealtimeNodeStructure() {
        structuralSelectionReconciles += 1;
      }
      function reconcilePrototypeInteractionStateAfterHistoryRestore() {}
      function renderSidebarPanel() { publish("layers", documentContentRevision); }
      function renderCanvas() { publish("canvas-inspector", documentContentRevision); }
      ${rebuildPredicateSource}
      ${reflowSource}
      ${snapshotSource}
      ${applySource}
      ${clearCachesSource}
      ${nodeObserverSource}
      return {
        applySnapshot: (nodesMap) => applyRealtimeNodeSnapshot(nodesMap),
        documentContentRevision: () => documentContentRevision,
        sceneGraphView: () => sceneGraphView,
        structuralRebuilds: () => structuralRebuilds,
        structuralSelectionReconciles: () => structuralSelectionReconciles,
      };`,
  )(
    nodeById,
    initialNodeById,
    rt,
    sharedRecordKeysFromEvents,
    sharedRecordToPlain,
    resolveAutoLayoutSpec,
    autoLayoutStrokesIncluded,
    autoLayoutTextBaselineEnabled,
    commitNodeRecord,
    publish,
    () => {},
    () => {},
    () => {},
    new Map(),
    new Map(),
    new Map(),
    new Map(),
    new Map(),
    new WeakMap(),
    new Map(),
    new Map(),
    new Map(),
  );
}

function assertAtomicPublication(publications, step, expectedSnapshot) {
  const stepPublications = publications.filter((entry) => entry.step === step);
  assert.deepEqual(
    stepPublications.map((entry) => entry.surface),
    ['layers', 'canvas-inspector'],
  );
  assert.deepEqual(stepPublications[0].snapshot, expectedSnapshot);
  assert.deepEqual(stepPublications[1].snapshot, expectedSnapshot);
}

test('iOS Safe Area layout guides converge through remote lifecycle without receiver pollution', () => {
  assert.deepEqual(fixtureEvidence, {
    jobId: 'f5c80a10fdcd499e89d2ffc532415f60',
    pageId: '0:2',
    pageName: 'Internal Only Canvas',
    nodeId: '1342:22333',
    nodeName: 'iOS Safe Area',
  });
  assert.equal(fixturePage.name, fixtureEvidence.pageName);
  assert.equal(safeArea.name, fixtureEvidence.nodeName);
  assert.equal(safeArea.type, 'FRAME');
  assert.equal(safeArea.styleType, 'GRID');
  assert.deepEqual([safeArea.width, safeArea.height], [100, 100]);
  assert.deepEqual(safeArea.layoutGrids.map(layoutGuideIdentity), [
    ['COLUMNS', 'STRETCH', true, 1, 8, 20, 0],
    ['COLUMNS', 'MAX', true, 1, 16, 20, 0],
    ['COLUMNS', 'MIN', true, 1, 16, 20, 0],
    ['ROWS', 'MIN', true, 1, 47, 20, 0],
    ['ROWS', 'MAX', true, 1, 83, 20, 0],
  ]);

  const authorDoc = new Y.Doc();
  const authorNodes = authorDoc.getMap('nodes');
  authorDoc.transact(() => writeNode(authorNodes, safeArea), 'viewer-node-baseline');
  const receiverDoc = new Y.Doc();
  connectDocs(authorDoc, receiverDoc);
  const receiverNodes = receiverDoc.getMap('nodes');
  const nodeById = new Map([[safeArea.id, clone(safeArea)]]);
  const initialNodeById = new Map([[safeArea.id, clone(safeArea)]]);
  const state = {
    pageId: fixtureEvidence.pageId,
    selectedId: safeArea.id,
    selectedLayerTreeId: safeArea.id,
    selectedLayerTreeIds: [safeArea.id],
    activeDesignMenu: null,
    activeColorEditor: null,
    showLayoutGuides: true,
    viewport: { scale: 2, panX: 24, panY: 36 },
    url: '#page=0-2&node=1342-22333',
  };
  const invariantState = () => clone(state);
  const localHistory = {
    entries: [{ label: 'receiver baseline' }],
    index: 0,
  };
  const publications = [];
  const liveCommitIds = [];
  let activeStep = '';
  let receiverPersistenceWrites = 0;
  let receiverOutbox = 0;
  let runtime;
  runtime = injectedRealtimeLayoutGuideReceiver({
    nodeById,
    initialNodeById,
    rt: { nodes: receiverNodes },
    commitNodeRecord(nodeId, nextNode, applyingRealtimeUpdate) {
      assert.equal(applyingRealtimeUpdate, true);
      liveCommitIds.push([activeStep, nodeId]);
      if (nextNode) nodeById.set(nodeId, nextNode);
      else nodeById.delete(nodeId);
      return true;
    },
    publish(surface, documentContentRevision) {
      publications.push({
        step: activeStep,
        surface,
        snapshot: receiverSurfaceSnapshot({
          nodeById,
          state,
          documentContentRevision,
        }),
      });
    },
  });
  const receiverUndo = new Y.UndoManager(receiverNodes, {
    trackedOrigins: new Set(['viewer-node']),
  });
  const authorUndo = new Y.UndoManager(authorNodes, {
    trackedOrigins: new Set(['viewer-node']),
    captureTimeout: 0,
  });
  receiverDoc.on('updateV2', (_update, origin) => {
    if (origin === 'viewer-node') receiverOutbox += 1;
  });

  const applyStep = (step, mutation) => {
    const stateBefore = invariantState();
    const geometryBefore = normalizedRect(nodeById.get(safeArea.id));
    const rebuildsBefore = runtime.structuralRebuilds();
    const selectionReconcilesBefore = runtime.structuralSelectionReconciles();
    activeStep = step;
    mutation();
    authorUndo.stopCapturing();
    syncPeerUpdate(authorDoc, receiverDoc);
    assert.deepEqual(invariantState(), stateBefore);
    assert.deepEqual(normalizedRect(nodeById.get(safeArea.id)), geometryBefore);
    const snapshot = receiverSurfaceSnapshot({
      nodeById,
      state,
      documentContentRevision: runtime.documentContentRevision(),
    });
    assertAtomicPublication(publications, step, snapshot);
    assert.equal(runtime.structuralRebuilds(), rebuildsBefore + 1);
    assert.equal(
      runtime.structuralSelectionReconciles(),
      selectionReconcilesBefore + 1,
    );
    assert.equal(runtime.sceneGraphView(), null);
    return snapshot;
  };

  const createdGuide = normalizeLayoutGuide({
    pattern: 'GRID',
    type: 'GRID',
    sectionSize: 10,
    size: 10,
    count: 5,
    sectionCount: 5,
    gutterSize: 20,
    gutter: 20,
    margin: 0,
    offset: 0,
    visible: true,
    color: 'rgba(255, 0, 0, 0.1)',
  });
  const created = applyStep('create-grid', () => {
    mutateAuthorNode(authorDoc, authorNodes, (node) => ({
      ...node,
      layoutGrids: [clone(createdGuide), ...node.layoutGrids],
    }));
  });
  assert.equal(created.node.layoutGrids.length, 6);
  assert.deepEqual(created.inspector.rows.map((row) => row.sourceIndex), [5, 4, 3, 2, 1, 0]);
  assert.equal(created.inspector.rows.at(-1).label, 'Grid 10px');
  assert.equal(created.canvas.guides.length, 6);
  assert.deepEqual(created.canvas.guides.slice(1).map((entry) => entry.bands), [
    [{ start: 0, size: 100 }],
    [{ start: 84, size: 16 }],
    [{ start: 0, size: 16 }],
    [{ start: 0, size: 47 }],
    [{ start: 17, size: 83 }],
  ]);

  const edited = applyStep('edit-grid', () => {
    mutateAuthorNode(authorDoc, authorNodes, (node) => ({
      ...node,
      layoutGrids: node.layoutGrids.map((guide, index) => index === 1
        ? {
            ...guide,
            alignment: 'MIN',
            count: 2,
            sectionCount: 2,
            sectionSize: 12,
            size: 12,
            gutterSize: 4,
            gutter: 4,
            margin: 6,
            offset: 6,
            color: 'rgba(0, 122, 255, 0.2)',
          }
        : guide),
    }));
  });
  assert.deepEqual(edited.node.layoutGrids[1], normalizeLayoutGuide({
    ...safeArea.layoutGrids[0],
    alignment: 'MIN',
    count: 2,
    sectionCount: 2,
    sectionSize: 12,
    size: 12,
    gutterSize: 4,
    gutter: 4,
    margin: 6,
    offset: 6,
    color: 'rgba(0, 122, 255, 0.2)',
  }));
  assert.equal(
    edited.inspector.rows.find((row) => row.sourceIndex === 1)?.label,
    '2 columns',
  );
  assert.deepEqual(edited.canvas.guides[1].bands, [
    { start: 6, size: 12 },
    { start: 22, size: 12 },
  ]);

  const reordered = applyStep('reorder-grids', () => {
    mutateAuthorNode(authorDoc, authorNodes, (node) => {
      const layoutGrids = node.layoutGrids.map(clone);
      const [lastGuide] = layoutGrids.splice(5, 1);
      layoutGrids.splice(1, 0, lastGuide);
      return { ...node, layoutGrids };
    });
  });
  assert.deepEqual(reordered.node.layoutGrids.map(layoutGuideIdentity), [
    ['GRID', 'STRETCH', true, 5, 10, 20, 0],
    ['ROWS', 'MAX', true, 1, 83, 20, 0],
    ['COLUMNS', 'MIN', true, 2, 12, 4, 6],
    ['COLUMNS', 'MAX', true, 1, 16, 20, 0],
    ['COLUMNS', 'MIN', true, 1, 16, 20, 0],
    ['ROWS', 'MIN', true, 1, 47, 20, 0],
  ]);
  assert.deepEqual(
    reordered.inspector.rows.map((row) => row.label),
    ['1 row', '1 column', '1 column', '2 columns', '1 row', 'Grid 10px'],
  );
  assert.deepEqual(
    reordered.canvas.guides.map((entry) => entry.identity),
    reordered.node.layoutGrids.map(layoutGuideIdentity),
  );

  const hidden = applyStep('hide-grid', () => {
    mutateAuthorNode(authorDoc, authorNodes, (node) => ({
      ...node,
      layoutGrids: node.layoutGrids.map((guide, index) => (
        index === 1 ? { ...guide, visible: false } : guide
      )),
    }));
  });
  assert.equal(hidden.inspector.rows.find((row) => row.sourceIndex === 1)?.hidden, true);
  assert.equal(hidden.canvas.guides.length, 5);
  assert.equal(hidden.canvas.guides.some((entry) => (
    entry.identity[0] === 'ROWS'
    && entry.identity[1] === 'MAX'
    && entry.identity[4] === 83
  )), false);
  const selectedId = state.selectedId;
  state.selectedId = '';
  assert.deepEqual(canvasLayoutGuideSnapshot(nodeById, state), []);
  state.selectedId = selectedId;
  assert.equal(canvasLayoutGuideSnapshot(nodeById, state).length, 5);

  const removed = applyStep('remove-grid', () => {
    mutateAuthorNode(authorDoc, authorNodes, (node) => ({
      ...node,
      layoutGrids: node.layoutGrids.filter((_, index) => index !== 3),
    }));
  });
  assert.equal(removed.inspector.rowCount, 5);
  assert.equal(removed.canvas.guides.length, 4);

  const undoRemove = applyStep('author-undo-remove', () => authorUndo.undo());
  assert.equal(undoRemove.inspector.rowCount, 6);
  assert.equal(undoRemove.canvas.guides.length, 5);

  const redoRemove = applyStep('author-redo-remove', () => authorUndo.redo());
  assert.equal(redoRemove.inspector.rowCount, 5);
  assert.equal(redoRemove.canvas.guides.length, 4);
  assert.deepEqual(redoRemove.node.geometry, {
    x: 0,
    y: 0,
    width: 100,
    height: 100,
  });
  assert.deepEqual(redoRemove.layers, {
    selectedId: safeArea.id,
    selectedLayerTreeId: safeArea.id,
    selectedLayerTreeIds: [safeArea.id],
    rowName: 'iOS Safe Area',
    rowType: 'FRAME',
    parentId: '0:2',
  });
  assert.equal(redoRemove.status, '1 item selected. Zoom 200%.');
  assert.deepEqual(localHistory, {
    entries: [{ label: 'receiver baseline' }],
    index: 0,
  });
  assert.equal(receiverUndo.undoStack.length, 0);
  assert.equal(receiverUndo.redoStack.length, 0);
  assert.equal(receiverOutbox, 0);
  assert.equal(receiverPersistenceWrites, 0);
  assert.deepEqual(liveCommitIds, [
    ['create-grid', safeArea.id],
    ['edit-grid', safeArea.id],
    ['reorder-grids', safeArea.id],
    ['hide-grid', safeArea.id],
    ['remove-grid', safeArea.id],
    ['author-undo-remove', safeArea.id],
    ['author-redo-remove', safeArea.id],
  ]);

  const reloadDoc = new Y.Doc();
  syncPeerUpdate(authorDoc, reloadDoc, 'remote-reload');
  const reloadNodeById = new Map([[safeArea.id, clone(safeArea)]]);
  const reloadRuntime = injectedRealtimeLayoutGuideReceiver({
    nodeById: reloadNodeById,
    initialNodeById,
    rt: { nodes: reloadDoc.getMap('nodes') },
    commitNodeRecord(nodeId, nextNode, applyingRealtimeUpdate) {
      assert.equal(applyingRealtimeUpdate, true);
      if (nextNode) reloadNodeById.set(nodeId, nextNode);
      else reloadNodeById.delete(nodeId);
      return true;
    },
    publish: () => {},
  });
  reloadRuntime.applySnapshot(reloadDoc.getMap('nodes'));
  const reloadSnapshot = receiverSurfaceSnapshot({
    nodeById: reloadNodeById,
    state,
    documentContentRevision: reloadRuntime.documentContentRevision(),
  });
  assert.deepEqual(reloadSnapshot.node.layoutGrids, redoRemove.node.layoutGrids);
  assert.deepEqual(reloadSnapshot.inspector, redoRemove.inspector);
  assert.deepEqual(reloadSnapshot.canvas.guides, redoRemove.canvas.guides);
  assert.deepEqual(reloadSnapshot.layers, redoRemove.layers);
  assert.equal(reloadRuntime.structuralRebuilds(), 1);
  assert.equal(reloadRuntime.structuralSelectionReconciles(), 1);

  receiverUndo.destroy();
  authorUndo.destroy();
  authorDoc.destroy();
  receiverDoc.destroy();
  reloadDoc.destroy();
});

test('layout-guide realtime owner stays incremental, selection-scoped, and recovery-authoritative', () => {
  const predicate = sourceBetween(
    'function realtimeNodeCollectionsNeedRebuild(previousNode, nextNode)',
    'function realtimeAutoLayoutContainerSignature(node)',
  );
  const observer = sourceBetween(
    'rt.nodes.observeDeep((events) => {',
    'rt.meta.observeDeep((events) => {',
  );
  const localCommit = sourceBetween(
    'function updateLayoutGuides(mutator)',
    'function clearPaintMutationRefresh()',
  );
  const localActions = sourceBetween(
    'function addLayoutGuide()',
    'function toggleStrokeSide(side)',
  );
  const canvasEntries = sourceBetween(
    'function layoutGuideEntriesForPage(page = currentPage())',
    'function layoutGuideEntriesForNode(node)',
  );
  const nodeEntries = sourceBetween(
    'function layoutGuideEntriesForNode(node)',
    'function autoLayoutPaddingBandRect(',
  );
  const recovery = sourceBetween(
    'const recoveredDocumentEntries = Array.from(persistedDocumentChangedNodeIds)',
    'const initialFileName = rt.meta.get',
  );

  assert.doesNotMatch(predicate, /layoutGrids/);
  assert.match(
    predicate,
    /if \(previousNode\.styleType \|\| nextNode\.styleType\) \{\s+return true;/,
  );
  assert.match(
    observer,
    /applyRealtimeNodeEntry\(key, rt\.nodes\.get\(key\)\)[\s\S]*clearDerivedNodeCaches[\s\S]*renderSidebarPanel\(\)[\s\S]*renderCanvas\(false/,
  );
  assert.doesNotMatch(
    observer,
    /pushLocalHistorySnapshot|pushDocumentNodeChangesHistorySnapshot|persistLocalScene|mirrorNodeMutationToRealtime/,
  );
  assert.match(
    localCommit,
    /updateLayoutGuidesFast\(mutator, \{[\s\S]*historyLabel: 'layout guides'[\s\S]*source: 'inspector-layout-guide-discrete'[\s\S]*interactionId,[\s\S]*phase: 'commit'/,
  );
  assert.match(localCommit, /persistLocalScene\(\)/);
  assert.doesNotMatch(localCommit, /pushDocumentNodeChangesHistorySnapshot|updateSelectedNode/);
  assert.match(localActions, /updateLayoutGuides\(\(guides\) => \[createDefaultLayoutGuide\(\), \.\.\.guides\]\)/);
  assert.match(localActions, /updateLayoutGuides\(\(guides\) => guides\.filter/);
  assert.match(localActions, /updateLayoutGuide\(index,[\s\S]*visible: guide\.visible === false/);
  assert.match(canvasEntries, /selectedInspectorSelectionModel\(\)\.entries/);
  assert.match(canvasEntries, /node\.pageId !== page\.id/);
  assert.match(canvasEntries, /layoutGuideEntriesForNode\(node\)/);
  assert.doesNotMatch(canvasEntries, /Array\.from\(nodeById\.values\(\)\)/);
  assert.match(nodeEntries, /\.filter\(\(guide\) => guide\.visible !== false\)/);
  assert.match(
    recovery,
    /ordinaryRecoveredEntries\.forEach[\s\S]*if \(!nodeId \|\| rt\.nodes\.has\(nodeId\)\) return;[\s\S]*applyRealtimeNodeEntry\(nodeId, undefined\)/,
  );
});
