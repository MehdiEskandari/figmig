import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import * as Y from 'yjs';

import { createPositionTestPresentation, renderPositionSnapshot } from '../inspector/inspector-position-react-test-support.mjs';

// Typed UI state is independent from canonical realtime document state.
const positionMenus = new WeakMap();
import {
  autoLayoutStrokesIncluded,
  autoLayoutTextBaselineEnabled,
} from './auto-layout-advanced-utils.js';
import { resolveAutoLayoutSpec } from './auto-layout-reflow-utils.js';
import { canvasSelectionAccessibilitySemantics } from './canvas-accessibility-utils.js';
import {
  sharedRecordKeysFromEvents,
  sharedRecordToPlain,
  writeSharedRecord,
} from './realtime-record-map.js';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');

const fixtureEvidence = Object.freeze({
  jobId: 'c31caf952c934ce0b30ef79a06014d9e',
  pageId: '1002:6666',
  pageName: '📱 Templates',
  parentId: '839:9833',
  nodeId: '839:9835',
});

const homescreen = {
  id: '839:9832',
  pageId: fixtureEvidence.pageId,
  parentId: fixtureEvidence.pageId,
  parentPosition: '>VV\\MMdMMMMMA',
  index: 3645,
  type: 'FRAME',
  kind: 'FRAME',
  name: 'Homescreen',
  visible: true,
  x: 2370,
  y: 0,
  width: 3389,
  height: 3349,
  layoutMode: 'VERTICAL',
};

const parent = {
  id: fixtureEvidence.parentId,
  pageId: fixtureEvidence.pageId,
  parentId: homescreen.id,
  parentPosition: '!OOQP',
  index: 3646,
  type: 'FRAME',
  kind: 'FRAME',
  name: 'Header + Icon',
  visible: true,
  locked: false,
  x: 2434,
  y: 64,
  width: 3150,
  height: 120,
  localWidth: 3150,
  localHeight: 120,
  layoutMode: 'HORIZONTAL',
  counterAxisAlignItems: 'CENTER',
  primaryAxisSizingMode: 'FIXED',
  counterAxisSizingMode: 'RESIZE_TO_FIT_WITH_IMPLICIT_SIZE',
  absoluteTransform: {
    m00: 1, m01: 0, m02: 2434,
    m10: 0, m11: 1, m12: 64,
  },
};

const sibling = {
  id: '839:9834',
  pageId: fixtureEvidence.pageId,
  parentId: parent.id,
  parentPosition: '#',
  index: 3647,
  type: 'INSTANCE',
  kind: 'INSTANCE',
  name: '_Header',
  visible: true,
  x: 2434,
  y: 64,
  width: 3150,
  height: 120,
  layoutMode: 'VERTICAL',
  constraints: { horizontal: 'STRETCH' },
};

const icon = {
  id: fixtureEvidence.nodeId,
  pageId: fixtureEvidence.pageId,
  parentId: parent.id,
  parentPosition: '$',
  index: 3648,
  type: 'FRAME',
  kind: 'FRAME',
  name: '_Icon',
  visible: true,
  locked: false,
  x: 2466,
  y: 96,
  width: 56,
  height: 56,
  localWidth: 56,
  localHeight: 56,
  layoutPositioning: 'ABSOLUTE',
  constraints: { vertical: 'CENTER' },
  verticalConstraint: 'CENTER',
  absoluteTransform: {
    m00: 1, m01: 0, m02: 2466,
    m10: 0, m11: 1, m12: 96,
  },
};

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
    const previous = sharedRecordToPlain(authorNodes.get(icon.id));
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

function constraintsForNode(node) {
  const raw = node?.constraints || {};
  return {
    horizontal: String(raw.horizontal || 'LEFT').toUpperCase(),
    vertical: String(raw.vertical || 'TOP').toUpperCase(),
  };
}

function injectedConstraintGuides(nodeById, state) {
  const guideSource = sourceBetween(
    'function selectedConstraintGuidesForNode(node, selectedWorldRect)',
    'function refreshGradientChromeForPicker()',
  );
  return Function(
    'nodeById',
    'state',
    'currentPage',
    'nodeSupportsPositionConstraints',
    'resolveAutoLayoutChildContext',
    'normalizedRenderRect',
    'displayRectForNode',
    'clipRectFromNode',
    'resolveConstraints',
    'roundMetric',
    'inspectorPositionUi',
    `"use strict";
      ${guideSource}
      return selectedConstraintGuidesForNode;`,
  )(
    nodeById,
    state,
    () => ({ id: fixtureEvidence.pageId }),
    () => true,
    (node, parentNode) => ({
      isAutoLayoutChild: parentNode?.layoutMode === 'HORIZONTAL',
      isAbsolute: node?.layoutPositioning === 'ABSOLUTE',
    }),
    normalizedRect,
    (node) => normalizedRect(node),
    (node) => normalizedRect(node),
    constraintsForNode,
    (value) => Math.round(Number(value) * 100) / 100,
    { readUi: () => ({ menu: positionMenus.get(state), constraintsPreviewOpen: false }) },
  );
}

function positionInspectorSnapshot(node, nodeById, state) {
  const parentNode = nodeById.get(node.parentId) || null;
  const presentation = createPositionTestPresentation({
    nodeById,
    positionValues: entry => ({ x: entry.x - parentNode.x, y: entry.y - parentNode.y, relative: true }),
    parentForInspector: () => parentNode,
    childContext: (entry, parent) => ({
      isAutoLayoutChild: parent?.layoutMode === 'HORIZONTAL',
      isAbsolute: entry?.layoutPositioning === 'ABSOLUTE',
    }),
  });
  const markup = renderPositionSnapshot(presentation.read({ node }), { menu: positionMenus.get(state) });
  return {
    horizontal: /data-horizontal="([^"]+)"/.exec(markup)?.[1] || '',
    vertical: /data-vertical="([^"]+)"/.exec(markup)?.[1] || '',
    horizontalOpen: /aria-label="Horizontal constraints"[^>]*aria-expanded="true"/.test(markup),
    verticalOpen: /aria-label="Vertical constraints"[^>]*aria-expanded="true"/.test(markup),
    ignoreAutoLayout: /aria-label="Ignore auto layout"[^>]*aria-checked="true"/.test(markup),
    constraintsVisible: /class="design-position-constraints-row">/.test(markup),
  };
}

function receiverSurfaceSnapshot({
  nodeById,
  state,
  childrenById,
  documentContentRevision,
}) {
  const selected = nodeById.get(state.selectedId);
  const guidesForNode = injectedConstraintGuides(nodeById, state);
  return {
    canvas: {
      geometry: {
        x: selected.x,
        y: selected.y,
        width: selected.width,
        height: selected.height,
        absoluteTransform: clone(selected.absoluteTransform),
      },
      constraintGuides: guidesForNode(selected, normalizedRect(selected)),
      documentContentRevision,
    },
    inspector: positionInspectorSnapshot(selected, nodeById, state),
    layers: {
      selectedId: state.selectedId,
      selectedLayerTreeId: state.selectedLayerTreeId,
      selectedLayerTreeIds: clone(state.selectedLayerTreeIds),
      parentId: selected.parentId,
      siblingOrder: clone(childrenById.get(selected.parentId)),
      rowName: selected.name,
      parentName: nodeById.get(selected.parentId)?.name || '',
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

function injectedRealtimeConstraintReceiver({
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
      let documentContentRevision = 70;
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
        throw new Error("constraint-only child edit must not build an Auto Layout draft");
      }
      function autoLayoutReflowEntriesForDraft() {
        throw new Error("constraint-only child edit must not reflow siblings");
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

test('iOS absolute Auto Layout constraint edits converge without structural mutation', () => {
  assert.deepEqual(fixtureEvidence, {
    jobId: 'c31caf952c934ce0b30ef79a06014d9e',
    pageId: '1002:6666',
    pageName: '📱 Templates',
    parentId: '839:9833',
    nodeId: '839:9835',
  });
  assert.equal(icon.y - parent.y, (parent.height - icon.height) / 2);

  const records = [homescreen, parent, sibling, icon];
  const authorDoc = new Y.Doc();
  const authorNodes = authorDoc.getMap('nodes');
  authorDoc.transact(() => records.forEach((node) => writeNode(authorNodes, node)), 'viewer-node-baseline');
  const receiverDoc = new Y.Doc();
  connectDocs(authorDoc, receiverDoc);
  const receiverNodes = receiverDoc.getMap('nodes');
  const nodeById = new Map(records.map((node) => [node.id, clone(node)]));
  const initialNodeById = new Map(records.map((node) => [node.id, clone(node)]));
  const childrenById = new Map([
    [fixtureEvidence.pageId, [homescreen.id]],
    [homescreen.id, [parent.id]],
    [parent.id, [sibling.id, icon.id]],
    [sibling.id, []],
    [icon.id, []],
  ]);
  const state = {
    pageId: fixtureEvidence.pageId,
    selectedId: icon.id,
    selectedLayerTreeId: icon.id,
    selectedLayerTreeIds: [icon.id],
    viewport: { scale: 1.25, panX: -2380, panY: 40 },
    url: '#page=1002-6666&node=839-9835',
  };
  positionMenus.set(state, 'horizontal');
  const invariantState = () => ({
    pageId: state.pageId,
    selectedId: state.selectedId,
    selectedLayerTreeId: state.selectedLayerTreeId,
    selectedLayerTreeIds: clone(state.selectedLayerTreeIds),
    positionMenu: positionMenus.get(state),
    viewport: clone(state.viewport),
    url: state.url,
  });
  const localHistory = {
    entries: [{ label: 'receiver baseline' }],
    index: 0,
  };
  const publications = [];
  const liveCommitIds = [];
  let activeStep = '';
  let runtime;
  runtime = injectedRealtimeConstraintReceiver({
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
          childrenById,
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
  let receiverOutbox = 0;
  receiverDoc.on('updateV2', (_update, origin) => {
    if (origin === 'viewer-node') receiverOutbox += 1;
  });

  const applyStep = (step, mutation) => {
    const stateBefore = invariantState();
    const parentBefore = clone(nodeById.get(parent.id));
    const siblingBefore = clone(nodeById.get(sibling.id));
    const childrenBefore = clone(childrenById.get(parent.id));
    activeStep = step;
    mutation();
    authorUndo.stopCapturing();
    syncPeerUpdate(authorDoc, receiverDoc);
    assert.deepEqual(invariantState(), stateBefore);
    assert.deepEqual(nodeById.get(parent.id), parentBefore);
    assert.deepEqual(nodeById.get(sibling.id), siblingBefore);
    assert.deepEqual(childrenById.get(parent.id), childrenBefore);
    const snapshot = receiverSurfaceSnapshot({
      nodeById,
      state,
      childrenById,
      documentContentRevision: runtime.documentContentRevision(),
    });
    assertAtomicPublication(publications, step, snapshot);
    assert.equal(runtime.structuralRebuilds(), 0);
    assert.equal(runtime.structuralSelectionReconciles(), 0);
    assert.equal(runtime.sceneGraphView(), null);
    return snapshot;
  };

  const horizontalRight = applyStep('horizontal-right', () => {
    mutateAuthorNode(authorDoc, authorNodes, (node) => ({
      ...node,
      constraints: {
        ...(node.constraints || {}),
        horizontal: 'RIGHT',
      },
    }));
  });
  assert.deepEqual(horizontalRight.inspector, {
    horizontal: 'RIGHT',
    vertical: 'CENTER',
    horizontalOpen: true,
    verticalOpen: false,
    ignoreAutoLayout: true,
    constraintsVisible: true,
  });
  assert.deepEqual(horizontalRight.canvas.constraintGuides, [{
    nodeId: icon.id,
    parentId: parent.id,
    orientation: 'horizontal',
    edge: 'right',
    x1: 2522,
    y1: 124,
    x2: 5584,
    y2: 124,
  }]);

  const verticalBottom = applyStep('vertical-bottom', () => {
    mutateAuthorNode(authorDoc, authorNodes, (node) => ({
      ...node,
      constraints: {
        ...(node.constraints || {}),
        vertical: 'BOTTOM',
      },
      verticalConstraint: 'BOTTOM',
    }));
  });
  assert.deepEqual(verticalBottom.inspector, {
    horizontal: 'RIGHT',
    vertical: 'BOTTOM',
    horizontalOpen: true,
    verticalOpen: false,
    ignoreAutoLayout: true,
    constraintsVisible: true,
  });
  assert.deepEqual(verticalBottom.canvas.constraintGuides, [
    {
      nodeId: icon.id,
      parentId: parent.id,
      orientation: 'horizontal',
      edge: 'right',
      x1: 2522,
      y1: 124,
      x2: 5584,
      y2: 124,
    },
    {
      nodeId: icon.id,
      parentId: parent.id,
      orientation: 'vertical',
      edge: 'bottom',
      x1: 2494,
      y1: 152,
      x2: 2494,
      y2: 184,
    },
  ]);

  const undoVertical = applyStep('author-undo-vertical', () => authorUndo.undo());
  assert.deepEqual(
    [undoVertical.inspector.horizontal, undoVertical.inspector.vertical],
    ['RIGHT', 'CENTER'],
  );
  assert.deepEqual(
    undoVertical.canvas.constraintGuides.map((guide) => guide.edge),
    ['right'],
  );

  const redoVertical = applyStep('author-redo-vertical', () => authorUndo.redo());
  assert.deepEqual(
    [redoVertical.inspector.horizontal, redoVertical.inspector.vertical],
    ['RIGHT', 'BOTTOM'],
  );
  assert.deepEqual(
    redoVertical.canvas.constraintGuides.map((guide) => guide.edge),
    ['right', 'bottom'],
  );

  assert.deepEqual(
    redoVertical.canvas.geometry,
    {
      x: 2466,
      y: 96,
      width: 56,
      height: 56,
      absoluteTransform: {
        m00: 1, m01: 0, m02: 2466,
        m10: 0, m11: 1, m12: 96,
      },
    },
  );
  assert.deepEqual(redoVertical.layers, {
    selectedId: icon.id,
    selectedLayerTreeId: icon.id,
    selectedLayerTreeIds: [icon.id],
    parentId: parent.id,
    siblingOrder: [sibling.id, icon.id],
    rowName: '_Icon',
    parentName: 'Header + Icon',
  });
  assert.equal(redoVertical.status, '1 item selected. Zoom 125%.');
  assert.deepEqual(localHistory, {
    entries: [{ label: 'receiver baseline' }],
    index: 0,
  });
  assert.equal(receiverUndo.undoStack.length, 0);
  assert.equal(receiverUndo.redoStack.length, 0);
  assert.equal(receiverOutbox, 0);
  assert.deepEqual(liveCommitIds, [
    ['horizontal-right', icon.id],
    ['vertical-bottom', icon.id],
    ['author-undo-vertical', icon.id],
    ['author-redo-vertical', icon.id],
  ]);

  // Reload-shaped recovery begins from a stale locally restored constraint
  // record. The authoritative peer map must win without reflowing the parent
  // or sibling or entering the receiver's local history/outbox.
  const reloadDoc = new Y.Doc();
  syncPeerUpdate(authorDoc, reloadDoc, 'remote-reload');
  const staleIcon = {
    ...clone(icon),
    constraints: { vertical: 'CENTER' },
    verticalConstraint: 'CENTER',
  };
  const reloadNodeById = new Map(records.map((node) => [
    node.id,
    node.id === icon.id ? staleIcon : clone(node),
  ]));
  const reloadRuntime = injectedRealtimeConstraintReceiver({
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
    childrenById,
    documentContentRevision: reloadRuntime.documentContentRevision(),
  });
  assert.deepEqual(
    [reloadSnapshot.inspector.horizontal, reloadSnapshot.inspector.vertical],
    ['RIGHT', 'BOTTOM'],
  );
  assert.deepEqual(reloadSnapshot.canvas.geometry, redoVertical.canvas.geometry);
  assert.deepEqual(
    reloadSnapshot.canvas.constraintGuides.map((guide) => guide.edge),
    ['right', 'bottom'],
  );
  assert.equal(reloadRuntime.structuralRebuilds(), 0);
  assert.equal(reloadRuntime.structuralSelectionReconciles(), 0);

  receiverUndo.destroy();
  authorUndo.destroy();
  authorDoc.destroy();
  receiverDoc.destroy();
  reloadDoc.destroy();
});

test('constraint realtime owner stays incremental and recovery cannot override Yjs', () => {
  const predicate = sourceBetween(
    'function realtimeNodeCollectionsNeedRebuild(previousNode, nextNode)',
    'function realtimeAutoLayoutContainerSignature(node)',
  );
  const observer = sourceBetween(
    'rt.nodes.observeDeep((events) => {',
    'rt.meta.observeDeep((events) => {',
  );
  const localCommit = sourceBetween(
    'function setSelectedNodeConstraint(property, value, options = {})',
    'function selectedStrokeWidthProfileEditTargetId()',
  );
  const recovery = sourceBetween(
    'const recoveredDocumentEntries = Array.from(persistedDocumentChangedNodeIds)',
    'const initialFileName = rt.meta.get',
  );

  assert.doesNotMatch(predicate, /constraints/);
  assert.match(
    observer,
    /applyRealtimeNodeEntry\(key, rt\.nodes\.get\(key\)\)[\s\S]*applyRealtimeAutoLayoutContainerReflows\(previousNodesById, touched\)[\s\S]*clearDerivedNodeCaches[\s\S]*renderSidebarPanel\(\)[\s\S]*renderCanvas\(false/,
  );
  assert.doesNotMatch(
    observer,
    /pushLocalHistorySnapshot|persistLocalScene|mirrorNodeMutationToRealtime/,
  );
  assert.match(
    localCommit,
    /pushDocumentNodeChangesHistorySnapshot\('set constraint'[\s\S]*syncNodeBranchRecordsFast\([\s\S]*source: 'inspector-constraint'[\s\S]*phase: 'commit'[\s\S]*persistLocalScene\(\)/,
  );
  assert.doesNotMatch(localCommit, /syncNodeRecord\(|renderInspector\(|renderCanvas\(/);
  assert.match(
    recovery,
    /ordinaryRecoveredEntries\.forEach[\s\S]*if \(!nodeId \|\| rt\.nodes\.has\(nodeId\)\) return;[\s\S]*applyRealtimeNodeEntry\(nodeId, undefined\)/,
  );
});
