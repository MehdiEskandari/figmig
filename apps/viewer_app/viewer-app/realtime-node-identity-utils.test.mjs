import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const viewerSource = fs.readFileSync(
  fileURLToPath(new URL('../viewer-app.js', import.meta.url)),
  'utf8',
);

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0, `Missing source marker: ${startMarker}`);
  assert.ok(end > start, `Missing source marker: ${endMarker}`);
  return viewerSource.slice(start, end);
}

test('realtime ingress applies and republishes records under the Yjs map key', () => {
  const applySource = sourceBetween(
    'function applyRealtimeNodeEntry(nodeId, value)',
    'function renderRealtimePreviewCancellationFallback()',
  );
  const repairSource = sourceBetween(
    'function flushRealtimeNodeIdentityRepairs()',
    'function withRealtimeNodeMirrorSuppressed(callback)',
  );

  assert.match(applySource, /const canonicalNodeId = String\(nodeId\);/);
  assert.match(applySource, /incomingId !== canonicalNodeId/);
  assert.match(applySource, /const canonicalRecordSource = usedBaseline \? cloneNodeRecord\(initialNode\) : incomingRecord;/);
  assert.match(applySource, /scheduleRealtimeNodeIdentityRepair\(/);
  assert.match(applySource, /nextNode = \{ \.\.\.nextNode, id: canonicalNodeId \};/);
  assert.match(applySource, /syncNodeRecord\(nextNode\.id, nextNode\)/);
  assert.match(repairSource, /mirrorNodeMutationBatchToRealtime\(entries, previousNodesById\)/);
  assert.match(repairSource, /persistPendingRealtimeDocumentFallbackIfNeeded\(\)/);
});

test('a mismatched imported record fails closed to its keyed baseline and schedules repair', () => {
  const applySource = sourceBetween(
    'function applyRealtimeNodeEntry(nodeId, value)',
    'function renderRealtimePreviewCancellationFallback()',
  );
  const synced = [];
  const repairs = [];
  const nodeById = new Map([
    ['10:20', { id: '10:20', type: 'FRAME', width: 1280 }],
  ]);
  const initialNodeById = new Map([
    ['10:20', { id: '10:20', type: 'FRAME', width: 1280 }],
  ]);
  let applyingRealtimeUpdate = false;
  const runtime = Function(
    'nodeById',
    'initialNodeById',
    'cloneNodeRecord',
    'applyNodeStyleRefs',
    'syncNodeRecord',
    'sharedRecordToPlain',
    'repairLegacyEmptyDetachedInstance',
    'scheduleRealtimeNodeIdentityRepair',
    'syncActiveDocumentTextEditorFromRealtime',
    'reconcileActiveGradientEditorAfterRealtimeNode',
    'textContentForNode',
    'realtimeNodeCollectionsNeedRebuild',
    'getApplyingRealtimeUpdate',
    'setApplyingRealtimeUpdate',
    `"use strict";
      let applyingRealtimeUpdate = getApplyingRealtimeUpdate();
      ${applySource}
      return applyRealtimeNodeEntry;`,
  )(
    nodeById,
    initialNodeById,
    (record) => JSON.parse(JSON.stringify(record)),
    (record) => record,
    (nodeId, record) => synced.push([nodeId, record]),
    (record) => record,
    (record) => record,
    (repair) => repairs.push(repair),
    () => {},
    () => {},
    (node) => String(node?.text || ''),
    () => false,
    () => applyingRealtimeUpdate,
    (value) => { applyingRealtimeUpdate = value; },
  );

  runtime('10:20', { id: '90:99', type: 'INSTANCE', parentId: '10:20' });
  assert.equal(synced.length, 1);
  assert.deepEqual(synced[0], ['10:20', { id: '10:20', type: 'FRAME', width: 1280 }]);
  assert.equal(repairs.length, 1);
  assert.equal(repairs[0].nodeId, '10:20');
  assert.equal(repairs[0].incomingId, '90:99');
  assert.equal(repairs[0].usedBaseline, true);
});

test('branch collection terminates on a malformed cyclic hierarchy', () => {
  const functionSource = sourceBetween(
    'function collectBranchNodeIds(nodeId, collected = [], visited = null)',
    'function moveNodeToPage(nodeId, targetPageId, options = {})',
  );
  const nodeById = new Map([
    ['a', { id: 'a' }],
    ['b', { id: 'b' }],
  ]);
  const childrenById = new Map([
    ['a', ['b']],
    ['b', ['a']],
  ]);
  const collectBranchNodeIds = Function(
    'nodeById',
    'childrenById',
    `"use strict"; ${functionSource}; return collectBranchNodeIds;`,
  )(nodeById, childrenById);

  assert.deepEqual(collectBranchNodeIds('a'), ['a', 'b']);
});
