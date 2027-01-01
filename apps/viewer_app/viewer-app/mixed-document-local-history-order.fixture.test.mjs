import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  historyReloadStateForStorage,
  readHistoryReloadState,
} from './history-reload-state.js';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const iosManifest = JSON.parse(readFileSync(
  new URL('../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json', import.meta.url),
  'utf8',
));

function sourceBetween(start, end) {
  const startIndex = viewerSource.indexOf(start);
  const endIndex = viewerSource.indexOf(end, startIndex + start.length);
  assert.notEqual(startIndex, -1, `missing source marker: ${start}`);
  assert.notEqual(endIndex, -1, `missing source marker: ${end}`);
  return viewerSource.slice(startIndex, endIndex);
}

test('real iOS document and owner-qualified local rows survive one mixed history selection', () => {
  const documentNode = iosManifest.nodes.find((node) => node.id === '8:1981');
  assert.deepEqual(
    [iosManifest.sourceFile, documentNode?.name, documentNode?.type, documentNode?.pageId],
    ['iOS 16 UI Kit for Figma (Community).fig', '_TabBar-tab', 'INSTANCE', '5:54'],
  );

  const layerTree = {
    byId: new Map([
      [documentNode.id, { id: documentNode.id, layerSelectionKind: 'document' }],
      ['layer-local:history-local', {
        id: 'layer-local:history-local',
        layerSelectionKind: 'local',
        layerLocalObjectId: 'history-local',
      }],
    ]),
  };
  const snapshot = {
    selectedLayerTreeId: 'layer-local:history-local',
    selectedLayerTreeIds: [documentNode.id, 'layer-local:history-local'],
    layerSelectionAnchorId: documentNode.id,
    viewportCamera: { x: 128, y: -64, zoom: 1.25 },
  };
  const restoredIds = snapshot.selectedLayerTreeIds.filter((id) => layerTree.byId.has(id));
  const owners = new Set(restoredIds.map((id) => (
    layerTree.byId.get(id)?.layerSelectionKind === 'local' ? 'local' : 'document'
  )));

  assert.deepEqual(restoredIds, [documentNode.id, 'layer-local:history-local']);
  assert.deepEqual([...owners], ['document', 'local']);
  assert.equal(layerTree.byId.has(snapshot.selectedLayerTreeId), true);
  assert.deepEqual(snapshot.viewportCamera, { x: 128, y: -64, zoom: 1.25 });
});

test('full history restore validates mixed selection and anchor against the rebuilt Layers tree', () => {
  const restore = sourceBetween(
    'function restoreLocalHistorySnapshot(snapshot)',
    'function undoLocalHistory()',
  );

  assert.match(restore, /const restoredHistoryLayerTree = buildLayerTreeForPage\(currentPage\(\)\)/);
  assert.match(restore, /snapshot\.selectedLayerTreeIds\.filter\(\(id\) => restoredHistoryLayerTree\.byId\.has\(id\)\)/);
  assert.match(restore, /restoredHistoryLayerTree\.byId\.has\(snapshot\.selectedLayerTreeId\)/);
  assert.match(restore, /restoredHistoryLayerTree\.byId\.has\(snapshot\.layerSelectionAnchorId\)/);
  assert.doesNotMatch(
    restore,
    /snapshot\.selectedLayerTreeIds\.filter\(\(id\) => nodeById\.get\(id\)\?\.pageId === state\.pageId\)/,
  );
});

test('undo and redo capture the inverse state before restoring the adjacent cursor entry', () => {
  const cursor = sourceBetween(
    'function captureLocalHistoryCursor()',
    'function localHistoryLocalStateSignature(',
  );
  const undoRedo = sourceBetween(
    'function undoLocalHistory()',
    'function restoreDocumentVectorEditContextBeforeUndo()',
  );

  assert.match(cursor, /undoLength: localHistory\.undo\.length/);
  assert.match(cursor, /redo: localHistory\.redo\.slice\(\)/);
  assert.match(cursor, /localHistory\.undo\.splice\(undoLength\)/);
  assert.match(cursor, /localHistory\.redo = Array\.isArray\(cursor\.redo\) \? cursor\.redo\.slice\(\) : \[\]/);
  assert.ok(
    undoRedo.indexOf("createLocalHistorySnapshot('redo'")
      < undoRedo.indexOf('restoreLocalHistorySnapshot(previous)'),
  );
  assert.ok(
    undoRedo.indexOf("createLocalHistorySnapshot('undo'")
      < undoRedo.indexOf('restoreLocalHistorySnapshot(next)'),
  );
});

test('mixed full restore mirrors one document batch, persists once, and republishes every surface atomically', () => {
  const restore = sourceBetween(
    'function restoreLocalHistorySnapshot(snapshot)',
    'function undoLocalHistory()',
  );
  const mirrorCalls = restore.match(/mirrorNodeMutationBatchToRealtime\(/g) || [];

  assert.equal(mirrorCalls.length, 1);
  assert.match(restore, /restoredHistorySelectionOwners\.has\('document'\)/);
  assert.match(restore, /restoredHistorySelectionOwners\.has\('local'\)/);
  assert.match(restore, /syncSelectionSurfaces\(\{[\s\S]*renderSidebar: true,[\s\S]*forceInspector: true,[\s\S]*fullCanvas: true/);
  assert.match(restore, /preserveCurrentCanvasOnPendingRaster: true/);
  assert.ok(
    restore.indexOf('mirrorNodeMutationBatchToRealtime(realtimeEntries, realtimeRestorePreviousNodesById)')
      < restore.indexOf('persistLocalScene();'),
  );
});

test('real iOS mixed history cursor survives reload at the undone state instead of the branch end', () => {
  const baselineNode = structuredClone(
    iosManifest.nodes.find((node) => node.id === '8:1981'),
  );
  const baselinePage = structuredClone(
    iosManifest.pages.find((page) => page.id === baselineNode.pageId),
  );
  assert.ok(baselineNode && baselinePage);

  const localBefore = {
    id: 'history-local',
    pageId: baselineNode.pageId,
    kind: 'rectangle',
    x: 40,
    y: 60,
    width: 120,
    height: 80,
  };
  const firstMutationState = {
    ...baselineNode,
    x: Number(baselineNode.x || 0) + 12,
  };
  const branchEndState = {
    ...firstMutationState,
    y: Number(firstMutationState.y || 0) + 8,
  };
  const undoSnapshot = {
    label: 'before document move',
    nodes: [baselineNode],
    pages: [baselinePage],
    localObjects: [localBefore],
    selectedId: baselineNode.id,
    selectedLayerTreeId: baselineNode.id,
    selectedLayerTreeIds: [baselineNode.id, 'layer-local:history-local'],
    layerSelectionAnchorId: baselineNode.id,
    pageId: baselinePage.id,
  };
  const redoSnapshot = {
    label: 'redo mixed move',
    nodes: [branchEndState],
    pages: [baselinePage],
    localObjects: [{ ...localBefore, x: localBefore.x + 6 }],
    selectedId: baselineNode.id,
    selectedLayerTreeId: 'layer-local:history-local',
    selectedLayerTreeIds: [baselineNode.id, 'layer-local:history-local'],
    layerSelectionAnchorId: baselineNode.id,
    pageId: baselinePage.id,
  };
  const current = {
    targetKind: 'doc',
    selectedId: baselineNode.id,
    activeLocalObjectId: null,
    selectedLayerTreeId: baselineNode.id,
    selectedLayerTreeIds: [baselineNode.id, 'layer-local:history-local'],
    layerSelectionAnchorId: baselineNode.id,
    layerKeyboardNavigationActive: true,
    pageId: baselinePage.id,
  };
  const baseline = {
    nodes: [baselineNode],
    pages: [baselinePage],
  };

  const persisted = historyReloadStateForStorage({
    undo: [undoSnapshot],
    redo: [redoSnapshot],
  }, current, baseline, 80);
  const restored = readHistoryReloadState(persisted, baseline, 80);

  assert.equal(restored.undo.length, 1);
  assert.equal(restored.redo.length, 1);
  assert.equal(restored.undo[0].nodes[0].x, baselineNode.x);
  assert.equal(restored.redo[0].nodes[0].y, branchEndState.y);
  assert.equal(restored.redo[0].localObjects[0].x, localBefore.x + 6);
  assert.deepEqual(restored.current.selectedLayerTreeIds, [
    baselineNode.id,
    'layer-local:history-local',
  ]);
  assert.equal(restored.current.selectedLayerTreeId, baselineNode.id);
  assert.equal(Object.hasOwn(persisted.current, 'expanded'), false);
  assert.equal(Object.hasOwn(persisted.current, 'layerDisclosure'), false);
});

test('history reload owner persists the live cursor and discards redo on a new mutation', () => {
  const push = sourceBetween(
    'function pushLocalHistorySnapshot(label = \'\', options = {})',
    'function pushDocumentVectorPointHistorySnapshot',
  );
  const persist = sourceBetween(
    'function persistLocalScene()',
    'function portableEditorStateForStorage()',
  );
  const restore = sourceBetween(
    'function restoreLocalScene()',
    'function replaceLocalObjectsState',
  );
  const applyReloadSelection = sourceBetween(
    'function applyPendingLocalHistoryReloadSelection()',
    'function setFileName(',
  );
  const bootstrapStart = viewerSource.indexOf('state.persistenceKey = buildPersistenceKey();');
  const bootstrapEnd = viewerSource.indexOf('initialRenderCompleted = true;', bootstrapStart);
  assert.ok(bootstrapStart >= 0 && bootstrapEnd > bootstrapStart);
  const bootstrap = viewerSource.slice(bootstrapStart, bootstrapEnd);

  assert.match(push, /localHistory\.redo = \[\]/);
  assert.match(persist, /historyState: shouldPersistDocumentState \? persistedLocalHistoryReloadState\(\) : null/);
  assert.match(restore, /restorePersistedLocalHistoryReloadState\(/);
  assert.match(applyReloadSelection, /selectedLayerTreeIds\.filter\(\(id\) => layerTree\.byId\.has\(id\)\)/);
  assert.match(applyReloadSelection, /selectionController\.commit\(\{/);
  assert.doesNotMatch(applyReloadSelection, /renderSidebar|renderInspector|renderCanvas/);
  assert.ok(
    bootstrap.indexOf('applyViewerLocationState({')
      < bootstrap.indexOf('applyPendingLocalHistoryReloadSelection()'),
  );
  assert.ok(
    bootstrap.indexOf('applyPendingLocalHistoryReloadSelection()')
      < bootstrap.indexOf('await renderInitialBootstrapFrame({'),
  );
  assert.match(bootstrap, /await renderInitialBootstrapFrame\(\{/);
  assert.match(
    sourceBetween(
      'function renderCanvas(forceFit = false, options = {})',
      'function render(forceFit = false, canvasOptions = {})',
    ),
    /if \(initialRenderCompleted !== true\) \{\s*syncCanvasApplicationAccessibilityTarget\(\{ announce: false \}\)/,
  );
  assert.match(
    bootstrap,
    /const viewportCameraRestored = \(\s*localHistoryReloadSelectionApplied\s*\|\| restoreViewportCamera\(\)\s*\)/,
  );
  assert.doesNotMatch(
    sourceBetween(
      'function localHistoryReloadSelectionSnapshot()',
      'function persistedLocalHistoryReloadState()',
    ),
    /expanded|layerDisclosure/,
  );
});
