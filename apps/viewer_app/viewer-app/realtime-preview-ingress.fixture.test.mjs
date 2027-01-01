import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import test from 'node:test';
import * as Y from 'yjs';

import { createRealtimePreviewCoordinator } from './realtime-preview-coordinator.js';
import {
  sharedRecordToPlain,
  writeSharedRecord,
} from './realtime-record-map.js';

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

function presentation(revision, interactionId, phase, previousRecord, record) {
  return {
    revision,
    interactionId,
    phase,
    recordChanges: [{
      owner: 'document',
      targetId: record.id,
      previousRecord,
      record,
    }],
  };
}

function writeNode(doc, node) {
  doc.transact(() => {
    writeSharedRecord(doc.getMap('nodes'), node.id, node);
  });
}

test('real iOS fixture locks a nonblank selected record for realtime preview sequencing', () => {
  const node = iosManifest.nodes.find((candidate) => candidate.id === '8:1981');
  assert.deepEqual(
    [iosManifest.sourceFile, node?.id, node?.name, node?.type, node?.pageId, node?.width, node?.height],
    ['iOS 16 UI Kit for Figma (Community).fig', '8:1981', '_TabBar-tab', 'INSTANCE', '5:54', 75, 50],
  );
});

test('two clients defer stale inbound during preview, commit local, cancel to remote, and reload coherently', () => {
  const baseline = structuredClone(
    iosManifest.nodes.find((candidate) => candidate.id === '8:1981'),
  );
  const localDoc = new Y.Doc();
  const peerDoc = new Y.Doc();
  writeNode(localDoc, baseline);
  Y.applyUpdateV2(peerDoc, Y.encodeStateAsUpdateV2(localDoc));
  const coordinator = createRealtimePreviewCoordinator();
  let canonical = baseline;

  const localPreview = { ...baseline, x: baseline.x + 40 };
  coordinator.observePresentation(presentation(1, 'ios-canvas-move', 'update', baseline, localPreview));
  canonical = localPreview;
  writeNode(localDoc, localPreview);
  Y.applyUpdateV2(peerDoc, Y.encodeStateAsUpdateV2(localDoc));

  const stalePeerRecord = { ...baseline, x: baseline.x + 8 };
  writeNode(peerDoc, stalePeerRecord);
  Y.applyUpdateV2(localDoc, Y.encodeStateAsUpdateV2(peerDoc));
  const inboundDuringPreview = sharedRecordToPlain(localDoc.getMap('nodes').get(baseline.id));
  assert.equal(coordinator.deferInbound(baseline.id, inboundDuringPreview), true);
  assert.equal(canonical.x, localPreview.x);

  const commit = coordinator.observePresentation(
    presentation(2, 'ios-canvas-move', 'commit', baseline, localPreview),
  );
  assert.deepEqual(commit.map((entry) => [entry.action, entry.nodeId, entry.localRecord.x]), [
    ['commit-local', baseline.id, localPreview.x],
  ]);
  writeNode(localDoc, commit[0].localRecord);
  Y.applyUpdateV2(peerDoc, Y.encodeStateAsUpdateV2(localDoc));
  assert.equal(sharedRecordToPlain(peerDoc.getMap('nodes').get(baseline.id)).x, localPreview.x);

  const secondPreview = { ...localPreview, x: baseline.x + 72 };
  coordinator.observePresentation(
    presentation(3, 'ios-inspector-x', 'update', localPreview, secondPreview),
  );
  canonical = secondPreview;
  writeNode(localDoc, secondPreview);
  Y.applyUpdateV2(peerDoc, Y.encodeStateAsUpdateV2(localDoc));
  const newestPeerRecord = { ...localPreview, x: baseline.x + 24 };
  writeNode(peerDoc, newestPeerRecord);
  Y.applyUpdateV2(localDoc, Y.encodeStateAsUpdateV2(peerDoc));
  assert.equal(
    coordinator.deferInbound(
      baseline.id,
      sharedRecordToPlain(localDoc.getMap('nodes').get(baseline.id)),
    ),
    true,
  );
  assert.equal(canonical.x, secondPreview.x);

  const cancel = coordinator.observePresentation(
    presentation(4, 'ios-inspector-x', 'cancel', localPreview, localPreview),
  );
  assert.deepEqual(cancel.map((entry) => [entry.action, entry.nodeId, entry.remoteRecord.x]), [
    ['apply-remote', baseline.id, newestPeerRecord.x],
  ]);
  canonical = cancel[0].remoteRecord;
  writeNode(localDoc, canonical);
  Y.applyUpdateV2(peerDoc, Y.encodeStateAsUpdateV2(localDoc));

  const reloadDoc = new Y.Doc();
  Y.applyUpdateV2(reloadDoc, Y.encodeStateAsUpdateV2(localDoc));
  assert.equal(canonical.x, newestPeerRecord.x);
  assert.equal(sharedRecordToPlain(peerDoc.getMap('nodes').get(baseline.id)).x, newestPeerRecord.x);
  assert.equal(sharedRecordToPlain(reloadDoc.getMap('nodes').get(baseline.id)).x, newestPeerRecord.x);
  assert.equal(coordinator.deferredCount(), 0);
});

test('high-frequency iOS peer changes coalesce behind the active preview and resolve the newest revision once', () => {
  const baseline = structuredClone(
    iosManifest.nodes.find((candidate) => candidate.id === '8:1981'),
  );
  const coordinator = createRealtimePreviewCoordinator();
  const localPreview = { ...baseline, x: baseline.x + 40 };
  coordinator.observePresentation(
    presentation(1, 'ios-canvas-move-stress', 'start', baseline, localPreview),
  );

  const startedAt = performance.now();
  const inboundCount = 2000;
  for (let index = 1; index <= inboundCount; index += 1) {
    assert.equal(
      coordinator.deferInbound(baseline.id, {
        ...baseline,
        x: baseline.x + index,
      }),
      true,
    );
  }
  const elapsedMs = performance.now() - startedAt;

  assert.equal(coordinator.deferredCount(), 1);
  const resolutions = coordinator.observePresentation(
    presentation(2, 'ios-canvas-move-stress', 'cancel', baseline, baseline),
  );
  assert.deepEqual(
    resolutions.map((entry) => ({
      action: entry.action,
      ingressRevision: entry.ingressRevision,
      nodeId: entry.nodeId,
      remoteX: entry.remoteRecord.x,
    })),
    [{
      action: 'apply-remote',
      ingressRevision: inboundCount,
      nodeId: baseline.id,
      remoteX: baseline.x + inboundCount,
    }],
  );
  assert.equal(coordinator.deferredCount(), 0);
  assert.deepEqual(
    coordinator.observePresentation(
      presentation(2, 'ios-canvas-move-stress', 'cancel', baseline, baseline),
    ),
    [],
  );
  assert.ok(
    elapsedMs < 1000,
    `2,000 deferred peer records exceeded 1s (${elapsedMs.toFixed(1)}ms)`,
  );
});

test('viewer ingress defers preview-owned records and terminal resolution republishes atomically', () => {
  const snapshotApply = sourceBetween(
    'function applyRealtimeNodeSnapshot(nodesMap)',
    'function applyRealtimeNodeEntry(nodeId, value)',
  );
  const binding = sourceBetween(
    'function bindRealtimeMutationMirror()',
    'function renderAfterRealtimePageMutation(previousPageId)',
  );
  const publication = sourceBetween(
    'function publishImmediateDocumentPresentation(edit = {})',
    'function publishImmediateLocalObjectPresentation(',
  );
  const resolution = sourceBetween(
    'function reconcileRealtimePreviewPublication(publication)',
    'function publishImmediateDocumentPresentation(edit = {})',
  );
  const fallback = sourceBetween(
    'function renderRealtimePreviewCancellationFallback()',
    'function handleRealtimeDocumentRevisionInvalidated(event)',
  );

  assert.match(snapshotApply, /realtimePreviewCoordinator\.deferInbound/);
  assert.match(binding, /realtimePreviewCoordinator\.deferInbound/);
  assert.match(binding, /event\.transaction\?\.origin === 'viewer-node-preview-reconcile'/);
  assert.match(publication, /reconcileRealtimePreviewPublication\(publication\)/);
  assert.match(resolution, /mirrorNodeMutationBatchToRealtime/);
  assert.match(resolution, /removePendingRealtimeNodes/);
  assert.match(resolution, /publishImmediateDocumentPresentation/);
  assert.match(resolution, /renderRealtimePreviewCancellationFallback/);
  assert.match(fallback, /preserveCurrentCanvasOnPendingRaster: true/);
});

test('terminal remote reconciliation repaints Canvas once while preserving the last complete raster', () => {
  const canvasPublication = sourceBetween(
    "immediateLocalPresentation.subscribe('canvas', (snapshot) => {",
    "immediateLocalPresentation.subscribe('selection', (snapshot) => {",
  );

  assert.match(
    canvasPublication,
    /snapshot\.source === 'realtime-preview-cancel'[\s\S]*renderCanvas\(false,\s*\{[\s\S]*preserveCurrentCanvasOnPendingRaster:\s*true/,
  );
});
