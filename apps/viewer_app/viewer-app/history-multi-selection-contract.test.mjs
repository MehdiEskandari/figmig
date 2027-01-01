import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

function sourceBetween(start, end) {
  const startIndex = viewerSource.indexOf(start);
  const endIndex = viewerSource.indexOf(end, startIndex + start.length);
  assert.notEqual(startIndex, -1, `missing source marker: ${start}`);
  assert.notEqual(endIndex, -1, `missing source marker: ${end}`);
  return viewerSource.slice(startIndex, endIndex);
}

test('full history snapshots preserve the complete selection and its Layers origin', () => {
  const create = sourceBetween('function createLocalHistorySnapshot(label = \'\', options = {})', 'function createDocumentVectorPointHistorySnapshot');
  const restore = sourceBetween('function restoreLocalHistorySnapshot(snapshot)', 'function undoLocalHistory()');

  assert.match(create, /selectedLayerTreeIds: Array\.isArray\(state\.selectedLayerTreeIds\)/);
  assert.match(create, /layerSelectionAnchorId: state\.layerSelectionAnchorId/);
  assert.match(create, /layerKeyboardNavigationActive: state\.layerKeyboardNavigationActive === true/);
  assert.match(restore, /const restoredSelectedLayerTreeIds = Array\.isArray\(snapshot\.selectedLayerTreeIds\)/);
  assert.match(restore, /const restoredHistoryLayerTree = buildLayerTreeForPage\(currentPage\(\)\)/);
  assert.match(restore, /restoredHistoryLayerTree\.byId\.has\(snapshot\.selectedLayerTreeId\)/);
  assert.match(restore, /state\.selectedLayerTreeIds = restoredSelectedLayerTreeIds\.length/);
  assert.match(restore, /restoredHistoryLayerTree\.byId\.has\(snapshot\.layerSelectionAnchorId\)/);
  assert.match(restore, /state\.layerKeyboardNavigationActive = snapshot\.layerKeyboardNavigationActive === true/);
});

test('same-page Layers history rebuilds after persistence and atomically republishes every selection surface', () => {
  const restore = sourceBetween('function restoreLocalHistorySnapshot(snapshot)', 'function undoLocalHistory()');
  const structuralStart = restore.indexOf('const samePageLayersHistoryRestore =');
  const structuralEnd = restore.indexOf('if (\n          previousHistoryPageId !== state.pageId', structuralStart);
  assert.ok(structuralStart >= 0, 'same-page Layers terminal restore branch is present');
  assert.ok(structuralEnd > structuralStart, 'same-page Layers terminal restore branch is bounded');
  const structuralRestore = restore.slice(structuralStart, structuralEnd);

  assert.match(restore, /const previousSelectionState = captureInspectorSelectionState\(\)/);
  assert.match(structuralRestore, /snapshot\.historyDomain === 'layers-structure'/);
  assert.match(structuralRestore, /previousHistoryPageId === state\.pageId/);
  assert.match(structuralRestore, /previousHistoryPagesSignature === persistenceSignature\(data\.pages \|\| \[\]\)/);
  assert.match(structuralRestore, /layerTreeCacheByPageId\.clear\(\)/);
  assert.match(structuralRestore, /const activeTree = buildLayerTreeForPage\(currentPage\(\)\)/);
  assert.match(structuralRestore, /syncSelectionSurfaces\(\{[\s\S]*previousSelectionState,[\s\S]*layerTree: activeTree/);
  assert.match(structuralRestore, /renderSidebar: true/);
  assert.match(structuralRestore, /forceInspector: true/);
  assert.match(structuralRestore, /fullCanvas: true/);
  assert.match(structuralRestore, /preserveCurrentCanvasOnPendingRaster: true/);
  assert.doesNotMatch(structuralRestore, /\brenderSidebarPanel\(\)|\brenderInspector\(\)|\brenderQuickToolbar\(\)|\brenderCanvas\(/);

  const durableStart = restore.lastIndexOf('if (options.persist !== false)');
  const persistIndex = restore.indexOf('persistLocalScene();', durableStart);
  const terminalClearIndex = restore.indexOf('layerTreeCacheByPageId.clear();', structuralStart);
  const buildTreeIndex = restore.indexOf('buildLayerTreeForPage(currentPage())', terminalClearIndex);
  const publishIndex = restore.indexOf('syncSelectionSurfaces({', buildTreeIndex);
  assert.ok(persistIndex >= 0 && persistIndex < terminalClearIndex);
  assert.ok(terminalClearIndex < buildTreeIndex && buildTreeIndex < publishIndex);
});

test('atomic document history snapshots retain multi-selection lifecycle state', () => {
  const create = sourceBetween('function documentNodeChangesHistorySnapshot(label, changes, applyRecords = \'before\', options = {})', 'function inverseDocumentNodeChangesHistorySnapshot');
  const restore = sourceBetween('function restoreDocumentNodeChangesHistorySnapshot(snapshot, options = {})', 'function restoreLocalHistorySnapshot(snapshot)');

  assert.match(create, /selectedLayerTreeIds: Array\.isArray\(state\.selectedLayerTreeIds\)/);
  assert.match(create, /layerSelectionAnchorId: state\.layerSelectionAnchorId/);
  assert.match(restore, /state\.selectedLayerTreeIds = Array\.isArray\(snapshot\.selectedLayerTreeIds\)/);
  assert.match(restore, /state\.layerKeyboardNavigationActive = snapshot\.layerKeyboardNavigationActive === true/);
});

test('document Text history keeps one-node deltas coalesced and restores editor state before publication', () => {
  const create = sourceBetween(
    'function documentNodeChangesHistorySnapshot(label, changes, applyRecords = \'before\', options = {})',
    'function inverseDocumentNodeChangesHistorySnapshot',
  );
  const refresh = sourceBetween(
    'function refreshDocumentTextEditorHistorySnapshot(',
    'function pushLocalHistorySnapshot',
  );
  const restore = sourceBetween(
    'function restoreDocumentNodeChangesHistorySnapshot(snapshot, options = {})',
    'function restoreLocalHistorySnapshot(snapshot)',
  );

  assert.match(create, /const textEditorHistory = \(/);
  assert.match(create, /before: cloneHistoryValue\(options\.textEditorHistory\.before\)/);
  assert.match(create, /after: cloneHistoryValue\(options\.textEditorHistory\.after\)/);
  assert.match(refresh, /snapshot = localHistory\.undo\[localHistory\.undo\.length - 1\]/);
  assert.match(refresh, /snapshot\.textEditorHistory\?\.interactionId !== normalizedInteractionId/);
  assert.match(refresh, /change\.after = cloneNodeRecord\(nextNode\)/);
  assert.match(refresh, /snapshot\.textEditorHistory\.after = cloneHistoryValue\(nextEditor\)/);
  const editorRestoreIndex = restore.indexOf('state.localTextEditor = restoredTextEditor;');
  const nodeRestoreIndex = restore.indexOf('const didRestore = syncNodeBranchRecordsFast(nextEntries');
  assert.ok(editorRestoreIndex >= 0 && editorRestoreIndex < nodeRestoreIndex);
  assert.match(restore, /if \(!didRestore\)[\s\S]*state\.localTextEditor = previousTextEditorContext\.editor/);
});
