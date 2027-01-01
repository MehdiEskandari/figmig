import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  connectorEndpointForWorldPoint,
  connectorNodeWithEndpoint,
  connectorRouteBounds,
  connectorRoutePoints,
} from './connector-geometry-utils.js';
import {
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
  createImmediateLocalPresentation,
} from '../state/immediate-local-presentation.js';

const manifest = JSON.parse(await readFile(
  new URL(
    '../../converter_app/jobs/333ff5678878/manifest.json',
    import.meta.url,
  ),
  'utf8',
));
const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const nodeById = new Map(manifest.nodes.map((node) => [node.id, node]));
const connector = nodeById.get('3169:1357');
const originalTarget = nodeById.get('3169:1350');
const alternateTarget = nodeById.get('3169:1348');

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0, `missing source marker: ${startMarker}`);
  assert.ok(end > start, `missing source marker after ${startMarker}: ${endMarker}`);
  return viewerSource.slice(start, end);
}

function targetPoint(node, xRatio, yRatio) {
  return {
    x: node.x + (node.width * xRatio),
    y: node.y + (node.height * yRatio),
  };
}

test('decoded Variables fixture locks an attached connector and both target records', () => {
  assert.deepEqual(
    [
      connector.id,
      connector.name,
      connector.type,
      connector.pageId,
      connector.connectorStart.nodeId,
      connector.connectorStart.magnet,
      connector.connectorEnd.nodeId,
      connector.connectorEnd.magnet,
      connector.connectorLineStyle,
      connector.cornerRadius,
      connector.strokeWeight,
    ],
    [
      '3169:1357',
      'Connector line',
      'CONNECTOR',
      '3153:1223',
      '3169:1343',
      'BOTTOM',
      '3169:1350',
      'TOP',
      'ELBOWED',
      24,
      3,
    ],
  );
  assert.deepEqual(
    [originalTarget.id, originalTarget.name, originalTarget.type, originalTarget.width, originalTarget.height],
    ['3169:1350', 'Frame 6', 'FRAME', 999, 278],
  );
  assert.deepEqual(
    [alternateTarget.id, alternateTarget.name, alternateTarget.type, alternateTarget.width, alternateTarget.height],
    ['3169:1348', 'Frame 3', 'FRAME', 999, 278],
  );
});

test('target changes, modifier-free attachment, detach, cancel, commit, undo, and redo fan out atomically', () => {
  const snapped = connectorNodeWithEndpoint(
    connector,
    'end',
    connectorEndpointForWorldPoint(targetPoint(alternateTarget, 0.5, 0), alternateTarget),
    nodeById,
  );
  const free = connectorNodeWithEndpoint(
    connector,
    'end',
    connectorEndpointForWorldPoint(targetPoint(alternateTarget, 0.75, 0.4), alternateTarget, {
      freePosition: true,
    }),
    nodeById,
  );
  const detached = connectorNodeWithEndpoint(
    connector,
    'end',
    connectorEndpointForWorldPoint({ x: 3400.25, y: 1280.5 }),
    nodeById,
  );

  assert.deepEqual(snapped.connectorEnd, {
    nodeId: alternateTarget.id,
    magnet: 'TOP',
    position: { x: 0, y: 0 },
  });
  assert.equal(free.connectorEnd.nodeId, alternateTarget.id);
  assert.equal(free.connectorEnd.magnet, 'NONE');
  assert.deepEqual(detached.connectorEnd, {
    magnet: 'NONE',
    position: { x: 3400.25, y: 1280.5 },
  });

  const deliveries = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  const presentation = createImmediateLocalPresentation();
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES.forEach((surface) => {
    presentation.subscribe(surface, (snapshot) => {
      const routeBounds = connectorRouteBounds(connectorRoutePoints(snapshot.record, nodeById), 6);
      deliveries.get(surface).push({
        interactionId: snapshot.interactionId,
        phase: snapshot.phase,
        revision: snapshot.revision,
        endpoint: snapshot.record.connectorEnd,
        routeBounds,
      });
      return routeBounds.width > 0 && routeBounds.height > 0;
    });
  });

  for (const edit of [
    [connector, connector, 'connector-cancel', 'start'],
    [connector, snapped, 'connector-cancel', 'update'],
    [snapped, free, 'connector-cancel', 'update'],
    [free, detached, 'connector-cancel', 'update'],
    [detached, connector, 'connector-cancel', 'cancel'],
    [connector, connector, 'connector-commit', 'start'],
    [connector, snapped, 'connector-commit', 'update'],
    [snapped, snapped, 'connector-commit', 'commit'],
    [snapped, connector, 'connector-commit', 'undo'],
    [connector, snapped, 'connector-commit', 'redo'],
  ]) {
    presentation.publish({
      owner: 'document',
      targetId: connector.id,
      previousRecord: edit[0],
      record: edit[1],
      source: 'canvas-connector-endpoint',
      kind: 'geometry',
      interactionId: edit[2],
      phase: edit[3],
    });
  }

  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    const frames = deliveries.get(surface);
    assert.deepEqual(
      frames.map(({ revision, phase }) => [revision, phase]),
      [
        [1, 'start'],
        [2, 'update'],
        [3, 'update'],
        [4, 'update'],
        [5, 'cancel'],
        [6, 'start'],
        [7, 'update'],
        [8, 'commit'],
        [9, 'undo'],
        [10, 'redo'],
      ],
    );
    assert.ok(frames.every(({ routeBounds }) => routeBounds.width > 0 && routeBounds.height > 0));
    assert.equal(frames[4].endpoint.nodeId, originalTarget.id);
    assert.equal(frames[7].endpoint.nodeId, alternateTarget.id);
    assert.equal(frames[8].endpoint.nodeId, originalTarget.id);
    assert.equal(frames[9].endpoint.nodeId, alternateTarget.id);
  }
});

test('endpoint owner publishes preview-first lifecycle, cancels through the fast sink, and commits one record', () => {
  const lifecycle = sourceBetween(
    'function connectorEndpointImmediatePreviewMarkup(node, sceneBounds)',
    'function startDocumentVectorPointDrag(nodeId, pointIndex, event)',
  );
  const update = sourceBetween(
    'function updateConnectorEndpointDrag(event)',
    'function cancelConnectorEndpointDrag(event = null)',
  );
  const cancel = sourceBetween(
    'function cancelConnectorEndpointDrag(event = null)',
    'function finishConnectorEndpointDrag(event)',
  );
  const finish = sourceBetween(
    'function finishConnectorEndpointDrag(event)',
    'function startDocumentVectorPointDrag(nodeId, pointIndex, event)',
  );
  const restore = sourceBetween(
    'function restoreDocumentNodeChangesHistorySnapshot(snapshot, options = {})',
    'function restoreLocalHistorySnapshot(snapshot)',
  );
  const persistedBuild = sourceBetween(
    'function buildTrackedPersistedDocumentState()',
    'function rebuildPersistedDocumentChangeTracker()',
  );
  const persistedApply = sourceBetween(
    'function applyPersistedDocumentState(documentState)',
    'function applyPersistedPageState(pageState)',
  );

  assert.match(lifecycle, /nextImmediatePointerInteractionId\(\s*'document-connector-endpoint'/);
  assert.match(lifecycle, /historyCursor: captureLocalHistoryCursor\(\)/);
  assert.match(lifecycle, /beginInspectorMutationPreview\('geometry'\)/);
  assert.match(lifecycle, /prepareConnectorEndpointImmediatePreview\(state\.connectorEndpointDrag, connector\)[\s\S]*phase: 'start'/);
  assert.match(lifecycle, /renderPreviewBranchSourceCover\(/);
  assert.match(lifecycle, /vector-overlay-node--interactive-inspector/);

  const previewIndex = update.indexOf('prepareConnectorEndpointImmediatePreview(dragState, nextNode)');
  const sinkIndex = update.indexOf('syncNodeBranchRecordsFast(');
  assert.ok(previewIndex >= 0 && previewIndex < sinkIndex);
  assert.match(update, /source: 'canvas-connector-endpoint'/);
  assert.match(update, /interactionId: dragState\.interactionId/);
  assert.match(update, /phase: 'update'/);
  assert.doesNotMatch(update, /renderCanvas\(|requestAnimationFrame|setTimeout|queueMicrotask/);

  assert.match(cancel, /syncNodeBranchRecordsFast\(/);
  assert.match(cancel, /phase: 'cancel'/);
  assert.match(cancel, /restoreLocalHistoryCursor\(dragState\.historyCursor\)/);
  assert.doesNotMatch(cancel, /syncNodeRecord\(/);

  assert.equal(
    (finish.match(/pushDocumentNodeChangesHistorySnapshot\('move connector endpoint'/g) || []).length,
    1,
  );
  assert.match(finish, /phase: 'commit'/);
  assert.match(finish, /persistLocalScene\(\)/);
  assert.match(finish, /scheduleInspectorMutationPreviewRelease\(\)/);

  assert.match(restore, /syncNodeBranchRecordsFast\(nextEntries/);
  assert.match(persistedBuild, /updatedNodes\.push\(snapshot\)/);
  assert.match(
    persistedApply,
    /nextNodes\.push\(updatedNodes\.get\(node\.id\) \|\| cloneNodeRecord\(node\)\)/,
  );
});
