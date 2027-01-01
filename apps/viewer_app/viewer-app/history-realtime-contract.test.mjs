import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  createPendingRealtimeNodePatch,
  pendingRealtimeNodeIdsForMutations,
  registerPendingRealtimeMutation,
  replacePendingRealtimeMutation,
  serializePendingRealtimeMutations,
} from './realtime-pending-mutations.js';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const iosFixtureManifest = JSON.parse(await readFile(
  new URL(
    '../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json',
    import.meta.url,
  ),
  'utf8',
));

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  assert.notEqual(end, -1, `missing source marker: ${endMarker}`);
  return viewerSource.slice(start, end);
}

function createHistoryMutationTokenHarness() {
  const source = sourceBetween(
    'function syncPendingRealtimeDocumentNodeIds()',
    'function mirrorNodeMutationToRealtime(nodeId, nextNode, previousNode = null)',
  );
  const pendingRealtimeMutations = new Map();
  const pendingRealtimeDocumentNodeIds = new Set();
  const localHistory = { applying: false };
  const markPendingRealtimeDocumentNodes = Function(
    'pendingRealtimeMutations',
    'pendingRealtimeDocumentNodeIds',
    'pendingRealtimeNodeIdsForMutations',
    'registerPendingRealtimeMutation',
    'replacePendingRealtimeMutation',
    'localHistory',
    `"use strict";
      ${source}
      return markPendingRealtimeDocumentNodes;`,
  )(
    pendingRealtimeMutations,
    pendingRealtimeDocumentNodeIds,
    pendingRealtimeNodeIdsForMutations,
    registerPendingRealtimeMutation,
    replacePendingRealtimeMutation,
    localHistory,
  );
  return {
    localHistory,
    markPendingRealtimeDocumentNodes,
    pendingRealtimeDocumentNodeIds,
    pendingRealtimeMutations,
  };
}

test('durable full-history restores converge node and page replacements into realtime', () => {
  const restore = sourceBetween(
    'function restoreLocalHistorySnapshot(snapshot)',
    'function undoLocalHistory()',
  );

  assert.match(restore, /const mirrorPersistedRestoreToRealtime = options\.persist !== false/);
  assert.match(restore, /realtimeRestorePreviousNodesById = mirrorPersistedRestoreToRealtime/);
  assert.match(restore, /realtimeRestorePreviousPages = mirrorPersistedRestoreToRealtime/);
  assert.match(restore, /const restoredNodeIds = new Set\(\[/);
  assert.match(restore, /\.\.\.realtimeRestorePreviousNodesById\.keys\(\)/);
  assert.match(restore, /\.\.\.nodeById\.keys\(\)/);
  assert.match(restore, /mirrorNodeMutationBatchToRealtime\(realtimeEntries, realtimeRestorePreviousNodesById\)/);
  assert.match(restore, /persistenceSignature\(realtimeRestorePreviousPages\) !== persistenceSignature\(data\.pages\)/);
  assert.match(restore, /mirrorAllPagesToRealtime\(\)/);

  const durableBlock = restore.slice(restore.lastIndexOf('if (options.persist !== false)'));
  const nodeMirrorIndex = durableBlock.indexOf('mirrorNodeMutationBatchToRealtime');
  const pageMirrorIndex = durableBlock.indexOf('mirrorAllPagesToRealtime');
  const persistIndex = durableBlock.indexOf('persistLocalScene()');
  assert.ok(nodeMirrorIndex >= 0 && nodeMirrorIndex < persistIndex);
  assert.ok(pageMirrorIndex >= 0 && pageMirrorIndex < persistIndex);
});

test('ordinary document recovery restores the manifest baseline while only pending edits replay', () => {
  const recovery = sourceBetween(
    'function bindRealtimeMutationMirror()',
    'function renderAfterRealtimePageMutation(previousPageId)',
  );

  assert.match(recovery, /const restoredBaselineNodeIds = \[\]/);
  assert.match(recovery, /ordinaryRecoveredEntries\.forEach\(\(\[nodeId\]\) => \{/);
  assert.match(recovery, /if \(!nodeId \|\| rt\.nodes\.has\(nodeId\)\) return/);
  assert.match(recovery, /applyRealtimeNodeEntry\(nodeId, undefined\)/);
  assert.doesNotMatch(recovery, /seedMissingSharedRecords\(rt\.nodes, ordinaryRecoveredEntries/);
  assert.match(recovery, /replayPendingSharedRecords\([\s\S]*?pendingRecoveredEntries/);
  assert.match(recovery, /if \(restoredBaselineNodeIds\.length \|\| replayedNodeIds\.length\)/);
  assert.match(recovery, /renderCanvas\(false, \{ preserveCurrentCanvasOnPendingRaster: true \}\)/);
});

test('offline iOS undo and redo retain one causal pending mutation token for reconnect', () => {
  const fixtureNode = iosFixtureManifest.nodes.find((node) => node.id === '9:1606');
  assert.deepEqual(
    {
      id: fixtureNode?.id,
      name: fixtureNode?.name,
      type: fixtureNode?.type,
      pageId: fixtureNode?.pageId,
      parentId: fixtureNode?.parentId,
      x: fixtureNode?.x,
      y: fixtureNode?.y,
      width: fixtureNode?.width,
      height: fixtureNode?.height,
    },
    {
      id: '9:1606',
      name: 'Content',
      type: 'FRAME',
      pageId: '5:54',
      parentId: '9:1605',
      x: 13806,
      y: 1124,
      width: 273,
      height: 92,
    },
  );

  const editedNode = { ...fixtureNode, x: fixtureNode.x + 16 };
  const harness = createHistoryMutationTokenHarness();
  const editToken = harness.markPendingRealtimeDocumentNodes(
    [fixtureNode.id],
    new Map([[
      fixtureNode.id,
      createPendingRealtimeNodePatch(fixtureNode, editedNode),
    ]]),
  );

  harness.localHistory.applying = true;
  const undoToken = harness.markPendingRealtimeDocumentNodes(
    [fixtureNode.id],
    new Map([[
      fixtureNode.id,
      createPendingRealtimeNodePatch(editedNode, fixtureNode),
    ]]),
  );
  const redoToken = harness.markPendingRealtimeDocumentNodes(
    [fixtureNode.id],
    new Map([[
      fixtureNode.id,
      createPendingRealtimeNodePatch(fixtureNode, editedNode),
    ]]),
  );

  assert.equal(undoToken, editToken);
  assert.equal(redoToken, editToken);
  assert.deepEqual(
    serializePendingRealtimeMutations(harness.pendingRealtimeMutations)
      .map(({ token, nodeIds }) => ({ token, nodeIds })),
    [{ token: editToken, nodeIds: [fixtureNode.id] }],
  );
  assert.deepEqual(
    [...harness.pendingRealtimeDocumentNodeIds],
    [fixtureNode.id],
  );
});
