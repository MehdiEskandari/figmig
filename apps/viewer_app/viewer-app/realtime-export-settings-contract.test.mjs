import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import * as Y from 'yjs';

import { createInspectorExportNativeTestHarness, renderInspectorExportHost } from './inspector-export-react-test-support.mjs';
import {viewerFunctionSource} from './viewer-function-test-support.mjs';
import {
  EXPORT_COLOR_PROFILE_OPTIONS,
  EXPORT_CONSTRAINT_OPTIONS,
  EXPORT_FORMAT_OPTIONS,
  EXPORT_RESAMPLING_OPTIONS,
} from './inspector-options-data.js';
import {
  exportSettingWithFormat,
  resolveExportSettingsOwner,
} from './export-utils.js';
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
const fixtureManifest = JSON.parse(await readFile(
  new URL('../../converter_app/jobs/c31caf952c934ce0b30ef79a06014da0/manifest.json', import.meta.url),
  'utf8',
));

const fixtureEvidence = Object.freeze({
  jobId: 'c31caf952c934ce0b30ef79a06014da0',
  pageId: '1002:6666',
  pageName: '📱 Templates',
  parentId: '36:6685',
  parentName: 'Lockscreen',
  childId: '36:6687',
  childName: '_Component Type',
});
const fixturePage = fixtureManifest.pages.find((page) => page.id === fixtureEvidence.pageId);
const lockscreen = fixtureManifest.nodes.find((node) => node.id === fixtureEvidence.parentId);
const child = fixtureManifest.nodes.find((node) => node.id === fixtureEvidence.childId);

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

const exportSettingRuntime = Function(
  'EXPORT_CONSTRAINT_OPTIONS',
  'EXPORT_FORMAT_OPTIONS',
  'EXPORT_COLOR_PROFILE_OPTIONS',
  'EXPORT_RESAMPLING_OPTIONS',
  `"use strict";
    ${sourceBetween(
      'function normalizeExportSetting(setting = {})',
      'function selectedNodeExportSettings(node)',
    )}
    return { normalizeExportSetting, createDefaultExportSetting };`,
)(
  EXPORT_CONSTRAINT_OPTIONS,
  EXPORT_FORMAT_OPTIONS,
  EXPORT_COLOR_PROFILE_OPTIONS,
  EXPORT_RESAMPLING_OPTIONS,
);
const { normalizeExportSetting, createDefaultExportSetting } = exportSettingRuntime;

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

function mutateAuthorNode(authorDoc, authorNodes, nodeId, mutator) {
  authorDoc.transact(() => {
    const previous = sharedRecordToPlain(authorNodes.get(nodeId));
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

function nodeSupportsExportSettings(node) {
  return !!(node && (
    Array.isArray(node.exportSettings)
    || node.sourceLocalObjectId
    || (Number(node.width) > 0 && Number(node.height) > 0)
    || node.type === 'FRAME'
    || node.type === 'SECTION'
    || node.type === 'CANVAS'
    || node.type === 'INSTANCE'
    || node.type === 'SYMBOL'
    || node.kind === 'frame'
    || node.kind === 'section'
    || node.kind === 'slice'
  ));
}

function selectedNodeExportSettings(node) {
  return Array.isArray(node?.exportSettings)
    ? node.exportSettings.map((entry) => createDefaultExportSetting(entry))
    : [];
}

function exportSettingsOwnerForSource(node, nodeById) {
  return resolveExportSettingsOwner(node, {
    getNodeById: (nodeId) => nodeById.get(nodeId) || null,
    supportsExportSettings: nodeSupportsExportSettings,
  }) || node;
}

function inspectorRowsFromMarkup(markup) {
  const constraints = Array.from(markup.matchAll(/<strong>([^<]+)<\/strong>/g), (match) => match[1]);
  const formats = Array.from(
    markup.matchAll(/class="design-export-format-button-label">([^<]+)<\/span>/g),
    (match) => match[1],
  );
  const indices = Array.from(
    markup.matchAll(/data-design-export-remove="(\d+)"/g),
    (match) => Number(match[1]),
  );
  return indices.map((index, rowIndex) => ({
    index,
    constraint: constraints[rowIndex] || '',
    format: formats[rowIndex] || '',
  }));
}

function exportInspectorSnapshot(node,nodeById,state) {
  const owner=exportSettingsOwnerForSource(node,nodeById);
  const h=createInspectorExportNativeTestHarness({documents:[...nodeById.values()],locals:[],selectedIds:[node.id]});
  const markup=renderInspectorExportHost(h.store);
  return {ownerId:owner?.id||'',empty:markup.includes('design-export-section--empty'),rows:inspectorRowsFromMarkup(markup),settings:selectedNodeExportSettings(owner)};
}

function receiverSurfaceSnapshot({
  nodeById,
  state,
  childrenById,
  documentContentRevision,
}) {
  const selected = nodeById.get(state.selectedId);
  const parent = nodeById.get(selected.parentId);
  return {
    canvas: {
      geometry: normalizedRect(selected),
      parentGeometry: normalizedRect(parent),
      documentContentRevision,
    },
    inspector: exportInspectorSnapshot(selected, nodeById, state),
    layers: {
      selectedId: state.selectedId,
      selectedLayerTreeId: state.selectedLayerTreeId,
      selectedLayerTreeIds: clone(state.selectedLayerTreeIds),
      rowName: selected.name,
      rowType: selected.type,
      parentId: selected.parentId,
      parentName: parent.name,
      siblingOrder: clone(childrenById.get(parent.id)),
    },
    parentExportSettings: selectedNodeExportSettings(parent),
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

function injectedRealtimeExportReceiver({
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
      let documentContentRevision = 110;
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
        throw new Error("export-only edits must not build an Auto Layout draft");
      }
      function autoLayoutReflowEntriesForDraft() {
        throw new Error("export-only edits must not derive node writes");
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

test('iOS child export rows converge remotely without inheriting Lockscreen settings', () => {
  assert.deepEqual(fixtureEvidence, {
    jobId: 'c31caf952c934ce0b30ef79a06014da0',
    pageId: '1002:6666',
    pageName: '📱 Templates',
    parentId: '36:6685',
    parentName: 'Lockscreen',
    childId: '36:6687',
    childName: '_Component Type',
  });
  assert.equal(fixturePage.name, fixtureEvidence.pageName);
  assert.equal(lockscreen.name, fixtureEvidence.parentName);
  assert.deepEqual(
    selectedNodeExportSettings(lockscreen).map((setting) => [
      setting.constraintMode,
      setting.constraintValue,
      setting.format,
    ]),
    [['scale', 3, 'PNG']],
  );
  assert.equal(child.name, fixtureEvidence.childName);
  assert.equal(child.parentId, lockscreen.id);
  assert.equal(child.exportSettings, undefined);

  const records = [lockscreen, child];
  const authorDoc = new Y.Doc();
  const authorNodes = authorDoc.getMap('nodes');
  authorDoc.transact(
    () => records.forEach((node) => writeNode(authorNodes, node)),
    'viewer-node-baseline',
  );
  const receiverDoc = new Y.Doc();
  connectDocs(authorDoc, receiverDoc);
  const receiverNodes = receiverDoc.getMap('nodes');
  const nodeById = new Map(records.map((node) => [node.id, clone(node)]));
  const initialNodeById = new Map(records.map((node) => [node.id, clone(node)]));
  const childrenById = new Map([
    [fixtureEvidence.pageId, [lockscreen.id]],
    [lockscreen.id, [child.id]],
    [child.id, []],
  ]);
  const state = {
    pageId: fixtureEvidence.pageId,
    selectedId: child.id,
    selectedLayerTreeId: child.id,
    selectedLayerTreeIds: [child.id],
    activeDesignMenu: null,
    activeColorEditor: null,
    viewport: { scale: 1.5, panX: 18, panY: -24 },
    url: '#page=1002-6666&node=36-6687',
  };
  const baselineChildInspector = exportInspectorSnapshot(child, nodeById, state);
  const baselineParentInspector = exportInspectorSnapshot(lockscreen, nodeById, state);
  assert.deepEqual(baselineChildInspector, {
    ownerId: child.id,
    empty: true,
    rows: [],
    settings: [],
  });
  assert.deepEqual(baselineParentInspector.rows, [{
    index: 0,
    constraint: '3x',
    format: 'PNG',
  }]);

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
  runtime = injectedRealtimeExportReceiver({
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
  receiverDoc.on('updateV2', (_update, origin) => {
    if (origin === 'viewer-node') receiverOutbox += 1;
  });

  const applyStep = (step, mutation) => {
    const stateBefore = invariantState();
    const parentBefore = clone(nodeById.get(lockscreen.id));
    const childGeometryBefore = normalizedRect(nodeById.get(child.id));
    const childrenBefore = clone(childrenById.get(lockscreen.id));
    activeStep = step;
    mutation();
    authorUndo.stopCapturing();
    syncPeerUpdate(authorDoc, receiverDoc);
    assert.deepEqual(invariantState(), stateBefore);
    assert.deepEqual(nodeById.get(lockscreen.id), parentBefore);
    assert.deepEqual(normalizedRect(nodeById.get(child.id)), childGeometryBefore);
    assert.deepEqual(childrenById.get(lockscreen.id), childrenBefore);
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

  const addedFirst = applyStep('add-first-export', () => {
    mutateAuthorNode(authorDoc, authorNodes, child.id, (node) => ({
      ...node,
      exportSettings: [createDefaultExportSetting()],
    }));
  });
  assert.deepEqual(addedFirst.inspector, {
    ownerId: child.id,
    empty: false,
    rows: [{ index: 0, constraint: '1x', format: 'PNG' }],
    settings: [createDefaultExportSetting()],
  });

  const editedFirst = applyStep('edit-first-export', () => {
    mutateAuthorNode(authorDoc, authorNodes, child.id, (node) => ({
      ...node,
      exportSettings: node.exportSettings.map((setting, index) => index === 0
        ? createDefaultExportSetting({
            ...setting,
            constraintMode: 'width',
            constraintValue: 512,
            format: 'JPG',
            suffix: '@wide',
            colorProfile: 'Display P3',
            imageResampling: 'Basic',
            ignoreOverlappingLayers: true,
            includeBoundingBox: true,
          })
        : setting),
    }));
  });
  assert.deepEqual(editedFirst.inspector.rows, [{
    index: 0,
    constraint: '512w',
    format: 'JPG',
  }]);
  assert.deepEqual(editedFirst.inspector.settings[0], createDefaultExportSetting({
    constraintMode: 'width',
    constraintValue: 512,
    format: 'JPG',
    suffix: '@wide',
    colorProfile: 'Display P3',
    imageResampling: 'Basic',
    ignoreOverlappingLayers: true,
    includeBoundingBox: true,
  }));

  const addedSecond = applyStep('add-second-export', () => {
    mutateAuthorNode(authorDoc, authorNodes, child.id, (node) => ({
      ...node,
      exportSettings: [...node.exportSettings, createDefaultExportSetting()],
    }));
  });
  assert.deepEqual(addedSecond.inspector.rows, [
    { index: 0, constraint: '512w', format: 'JPG' },
    { index: 1, constraint: '1x', format: 'PNG' },
  ]);

  const editedSecond = applyStep('edit-second-export', () => {
    mutateAuthorNode(authorDoc, authorNodes, child.id, (node) => ({
      ...node,
      exportSettings: node.exportSettings.map((setting, index) => index === 1
        ? createDefaultExportSetting(exportSettingWithFormat({
            ...setting,
            suffix: '@pdf',
          }, 'PDF'))
        : setting),
    }));
  });
  assert.deepEqual(editedSecond.inspector.rows, [
    { index: 0, constraint: '512w', format: 'JPG' },
    { index: 1, constraint: '1x', format: 'PDF' },
  ]);
  assert.equal(editedSecond.inspector.settings[1].suffix, '@pdf');

  const reordered = applyStep('reorder-exports', () => {
    mutateAuthorNode(authorDoc, authorNodes, child.id, (node) => ({
      ...node,
      exportSettings: [node.exportSettings[1], node.exportSettings[0]],
    }));
  });
  assert.deepEqual(reordered.inspector.rows, [
    { index: 0, constraint: '1x', format: 'PDF' },
    { index: 1, constraint: '512w', format: 'JPG' },
  ]);
  assert.deepEqual(
    reordered.inspector.settings.map((setting) => setting.suffix),
    ['@pdf', '@wide'],
  );

  const removed = applyStep('remove-export', () => {
    mutateAuthorNode(authorDoc, authorNodes, child.id, (node) => ({
      ...node,
      exportSettings: node.exportSettings.filter((_, index) => index !== 1),
    }));
  });
  assert.deepEqual(removed.inspector.rows, [{
    index: 0,
    constraint: '1x',
    format: 'PDF',
  }]);

  const undoRemove = applyStep('author-undo-remove', () => authorUndo.undo());
  assert.deepEqual(undoRemove.inspector.rows, reordered.inspector.rows);

  const redoRemove = applyStep('author-redo-remove', () => authorUndo.redo());
  assert.deepEqual(redoRemove.inspector.rows, removed.inspector.rows);
  assert.deepEqual(redoRemove.parentExportSettings, baselineParentInspector.settings);
  assert.deepEqual(redoRemove.layers, {
    selectedId: child.id,
    selectedLayerTreeId: child.id,
    selectedLayerTreeIds: [child.id],
    rowName: '_Component Type',
    rowType: 'INSTANCE',
    parentId: lockscreen.id,
    parentName: 'Lockscreen',
    siblingOrder: [child.id],
  });
  assert.equal(redoRemove.status, '1 item selected. Zoom 150%.');
  assert.deepEqual(localHistory, {
    entries: [{ label: 'receiver baseline' }],
    index: 0,
  });
  assert.equal(receiverUndo.undoStack.length, 0);
  assert.equal(receiverUndo.redoStack.length, 0);
  assert.equal(receiverOutbox, 0);
  assert.equal(receiverPersistenceWrites, 0);
  assert.deepEqual(liveCommitIds, [
    ['add-first-export', child.id],
    ['edit-first-export', child.id],
    ['add-second-export', child.id],
    ['edit-second-export', child.id],
    ['reorder-exports', child.id],
    ['remove-export', child.id],
    ['author-undo-remove', child.id],
    ['author-redo-remove', child.id],
  ]);

  const reloadDoc = new Y.Doc();
  syncPeerUpdate(authorDoc, reloadDoc, 'remote-reload');
  const reloadNodeById = new Map(records.map((node) => [node.id, clone(node)]));
  const reloadRuntime = injectedRealtimeExportReceiver({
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
  assert.deepEqual(reloadSnapshot.inspector, redoRemove.inspector);
  assert.deepEqual(reloadSnapshot.canvas.geometry, redoRemove.canvas.geometry);
  assert.deepEqual(reloadSnapshot.layers, redoRemove.layers);
  assert.deepEqual(reloadSnapshot.parentExportSettings, baselineParentInspector.settings);
  assert.equal(reloadRuntime.structuralRebuilds(), 0);
  assert.equal(reloadRuntime.structuralSelectionReconciles(), 0);

  receiverUndo.destroy();
  authorUndo.destroy();
  authorDoc.destroy();
  receiverDoc.destroy();
  reloadDoc.destroy();
});

test('export realtime owner stays child-scoped, incremental, and recovery-authoritative', async () => {
  const predicate = sourceBetween(
    'function realtimeNodeCollectionsNeedRebuild(previousNode, nextNode)',
    'function realtimeAutoLayoutContainerSignature(node)',
  );
  const observer = sourceBetween(
    'rt.nodes.observeDeep((events) => {',
    'rt.meta.observeDeep((events) => {',
  );
  const supportsOwner=viewerFunctionSource(viewerSource,'nodeSupportsExportSettings');
  const selectedRows=viewerFunctionSource(viewerSource,'selectedNodeExportSettings');
  const capture=viewerFunctionSource(viewerSource,'createNativeInspectorExport');
  const commandPlan=await readFile(new URL('./inspector-export-command-plan.js',import.meta.url),'utf8');
  const recovery = sourceBetween(
    'const recoveredDocumentEntries = Array.from(persistedDocumentChangedNodeIds)',
    'const initialFileName = rt.meta.get',
  );

  assert.doesNotMatch(predicate, /exportSettings/);
  assert.match(
    observer,
    /applyRealtimeNodeEntry\(key, rt\.nodes\.get\(key\)\)[\s\S]*clearDerivedNodeCaches[\s\S]*renderSidebarPanel\(\)[\s\S]*renderCanvas\(false/,
  );
  assert.doesNotMatch(
    observer,
    /pushLocalHistorySnapshot|pushDocumentNodeChangesHistorySnapshot|persistLocalScene|mirrorNodeMutationToRealtime/,
  );
  assert.match(supportsOwner, /Number\(node\.width\) > 0 && Number\(node\.height\) > 0/);
  assert.match(supportsOwner, /node\.type === 'INSTANCE'/);
  assert.match(selectedRows,/Array\.isArray\(node\?\.exportSettings\)/);assert.match(selectedRows,/return \[\];/);
  assert.match(capture,/exportSettingsOwnerForSource\(entry.inspectorNode\)/);assert.match(capture,/prepareInspectorRecordPlan\(/);
  assert.match(capture,/installInspectorExportRecords\(/);assert.match(capture,/install: installInspectorRecordPlan/);
  assert.match(capture,/createLocalHistorySnapshot\('export settings'\)/);assert.match(capture,/persistLocalScene\(\)/);
  assert.doesNotMatch(capture,/clearDerivedNodeCaches|renderCanvas|reflowLocalAutoLayout/);
  assert.match(commandPlan,/nextExportSettings\(authored.map\(normalize\), normalize, \{ mixed: source.mixed \}\)/);
  assert.match(commandPlan,/authored.filter\(\(_, index\) => index !== command.index\)/);
  assert.match(
    recovery,
    /ordinaryRecoveredEntries\.forEach[\s\S]*if \(!nodeId \|\| rt\.nodes\.has\(nodeId\)\) return;[\s\S]*applyRealtimeNodeEntry\(nodeId, undefined\)/,
  );
});
