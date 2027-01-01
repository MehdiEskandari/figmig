import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { createVisibilityLockUtils } from '../core/visibility-lock-utils.js';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');

function sourceBetween(startText, endText) {
  const start = viewerSource.indexOf(startText);
  const end = viewerSource.indexOf(endText, start + startText.length);
  assert.notEqual(start, -1, `${startText} must exist`);
  assert.notEqual(end, -1, `${endText} must exist`);
  return viewerSource.slice(start, end);
}

const IOS_OUTER_RING_CHAIN = [
  { id: '1324:17995', name: 'Outer Ring', type: 'ELLIPSE', parentId: '1324:18007', pageId: '1002:6666', visible: true, locked: false },
  { id: '1324:18007', name: 'Type=Activity', type: 'SYMBOL', parentId: '1324:17960', pageId: '1002:6666', visible: true, locked: false },
  { id: '1324:17960', name: '_LockScreen-widget', type: 'FRAME', parentId: '1324:17955', pageId: '1002:6666', visible: true, locked: false },
  { id: '1324:17955', name: 'Component + Labels', type: 'GROUP', parentId: '1324:17953', pageId: '1002:6666', visible: true, locked: false },
  { id: '1324:17953', name: 'LockScreen-widget', type: 'FRAME', parentId: '36:6685', pageId: '1002:6666', visible: true, locked: false },
  { id: '36:6685', name: 'Lockscreen', type: 'FRAME', parentId: '1002:6666', pageId: '1002:6666', visible: true, locked: false },
  { id: '1002:6666', name: '📱 Templates', type: 'CANVAS', parentId: '0:0', visible: true, locked: false },
  { id: '0:0', name: 'Document', type: 'DOCUMENT', parentId: null, visible: true, locked: false },
];

function visibilityHarness(overrides = {}) {
  const records = new Map(IOS_OUTER_RING_CHAIN.map((node) => [
    node.id,
    { ...node, ...(overrides[node.id] || {}) },
  ]));
  return {
    records,
    utils: createVisibilityLockUtils({
      getNodeById: (nodeId) => records.get(nodeId) || null,
    }),
  };
}

test('the real iOS Outer Ring ancestry inherits hidden and locked state without changing its direct row state', () => {
  const hidden = visibilityHarness({
    '1324:17953': { visible: false },
  });
  const hiddenState = hidden.utils.nodeVisibilityState(hidden.records.get('1324:17995'));
  assert.deepEqual(hiddenState, {
    directVisible: true,
    inheritedVisible: false,
    effectiveVisible: false,
    hiddenAncestorId: '1324:17953',
  });

  const locked = visibilityHarness({
    '1324:17960': { locked: true },
  });
  const lockedState = locked.utils.nodeLockState(locked.records.get('1324:17995'));
  assert.deepEqual(lockedState, {
    directLocked: false,
    inheritedLocked: true,
    effectiveLocked: true,
    lockedAncestorId: '1324:17960',
  });
});

test('row rename, visibility, and lock snapshots are explicitly owned by Layers history', () => {
  const virtualRename = sourceBetween(
    'function renameVirtualLayer(',
    'function applyLayerRename(',
  );
  const concreteRename = sourceBetween(
    'function applyLayerRename(',
    'function commitInspectorLayerNameInput(',
  );
  const inspectorRename = sourceBetween(
    'function commitInspectorLayerNameInput(',
    'function toggleNodeVisibility(',
  );
  const visibility = sourceBetween(
    'function toggleLayerTreeVisibilitySelection(',
    'function toggleLayerTreeLockSelection(',
  );
  const lock = sourceBetween(
    'function toggleLayerTreeLockSelection(',
    'function toggleNodeAutoLayout(',
  );
  const historyOwnership = sourceBetween(
    'function localHistorySnapshotOwnsLocalScene(',
    'function shouldPreferLocalHistoryUndo(',
  );

  assert.match(virtualRename, /historyOptions: \{ historyDomain: 'layers-metadata' \}/);
  assert.match(concreteRename, /historyOptions: \{ historyDomain: 'layers-metadata' \}/);
  assert.match(inspectorRename, /historyOptions: \{ historyDomain: 'layers-metadata' \}/);
  assert.match(inspectorRename, /historyDomain: 'layers-metadata'/);
  assert.match(visibility, /pushLocalHistorySnapshot\('toggle layer visibility', \{ historyDomain: 'layers-visibility' \}\)/);
  assert.match(lock, /pushLocalHistorySnapshot\('toggle layer lock', \{ historyDomain: 'layers-lock' \}\)/);
  assert.match(historyOwnership, /String\(snapshot\.historyDomain \|\| ''\)\.startsWith\('layers-'\)/);
});

test('layer batch mutations publish selection, inspector, Layers, and canvas from one post-mutation snapshot', () => {
  const selection = sourceBetween(
    'function selectLayerBatchMutationTarget(',
    'function refreshAfterLayerBatchMutation(',
  );
  const refresh = sourceBetween(
    'function refreshAfterLayerBatchMutation(',
    'function toggleLayerTreeVisibilitySelection(',
  );

  assert.match(selection, /pendingCenterNodeId: null/);
  assert.match(refresh, /syncSceneMetadata\(\)[\s\S]*clearDerivedNodeCaches\(\)[\s\S]*persistLocalScene\(\)[\s\S]*syncSelectionSurfaces\(\{/);
  assert.match(refresh, /renderSidebar: true/);
  assert.match(refresh, /forceInspector: true/);
  assert.match(refresh, /fullCanvas: true/);
  assert.doesNotMatch(refresh, /renderInspector\(\)|renderCanvas\(|centerNodeInViewport|pendingCenterNodeId\s*=/);
});

test('Layers history and reload preserve page, selection, camera, and complete imported node records', () => {
  const historySnapshot = sourceBetween(
    'function createLocalHistorySnapshot(',
    'function createDocumentVectorPointHistorySnapshot(',
  );
  const historyRestore = sourceBetween(
    'function restoreLocalHistorySnapshot(',
    'function undoLocalHistory(',
  );
  const persistedDocument = sourceBetween(
    'function buildTrackedPersistedDocumentState(',
    'function rebuildPersistedDocumentChangeTracker(',
  );
  const persistedRestore = sourceBetween(
    'function applyPersistedDocumentState(',
    'function applyPersistedPageState(',
  );

  assert.match(historySnapshot, /selectedId: state\.selectedId/);
  assert.match(historySnapshot, /selectedLayerTreeId: state\.selectedLayerTreeId/);
  assert.match(historySnapshot, /pageId: state\.pageId/);
  assert.match(historySnapshot, /viewportCamera: pageViewportCameraSnapshot\(state\.pageId, state\.viewport\)/);
  assert.match(historyRestore, /rememberCurrentPageCameraForSwitch\(\)/);
  assert.match(historyRestore, /applyPageViewportCameraSnapshot\([\s\S]*restorePageViewportCamera\(/);
  assert.match(historyRestore, /state\.selectedId = \(/);
  assert.match(persistedDocument, /const snapshot = cloneNodeRecord\(current\)/);
  assert.match(persistedRestore, /updatedNodes\.get\(node\.id\) \|\| cloneNodeRecord\(node\)/);
});
