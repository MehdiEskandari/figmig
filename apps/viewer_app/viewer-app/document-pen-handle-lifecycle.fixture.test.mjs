import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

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
const fixtureNode = manifest.nodes.find((node) => node.id === '7:353');

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0, `missing source marker: ${startMarker}`);
  assert.ok(end > start, `missing source marker after ${startMarker}: ${endMarker}`);
  return viewerSource.slice(start, end);
}

function nodeWithFirstControl(node, x, y) {
  const originalPath = node.vectorPaths[0].svgPath;
  const nextPath = originalPath.replace(
    'M 19 9.5 C 19 14.75',
    `M 19 9.5 C ${x} ${y}`,
  );
  assert.notEqual(nextPath, originalPath);
  return {
    ...node,
    vectorPaths: node.vectorPaths.map((entry, index) => (
      index === 0 ? { ...entry, svgPath: nextPath } : entry
    )),
  };
}

test('decoded Variables fixture locks one editable document cubic control handle', () => {
  assert.ok(fixtureNode);
  assert.deepEqual(
    [
      fixtureNode.id,
      fixtureNode.name,
      fixtureNode.type,
      fixtureNode.pageId,
      fixtureNode.parentId,
      fixtureNode.x,
      fixtureNode.y,
      fixtureNode.width,
      fixtureNode.height,
      fixtureNode.rotation,
      fixtureNode.locked,
      fixtureNode.visible,
    ],
    [
      '7:353',
      'Ellipse 14',
      'ELLIPSE',
      '0:2',
      '7:355',
      1574,
      -224,
      19,
      19,
      0,
      false,
      true,
    ],
  );
  assert.equal(
    fixtureNode.vectorPaths[0].svgPath,
    'M 19 9.5 C 19 14.75 14.75 19 9.5 19 C 4.25 19 0 14.75 0 9.5 C 0 4.25 4.25 0 9.5 0 C 14.75 0 19 4.25 19 9.5 Z',
  );
});

test('document cubic control-handle lifecycle reaches every canonical sink in one nonblank revision', () => {
  const cancelledDraft = nodeWithFirstControl(fixtureNode, 18.25, 15.5);
  const committed = nodeWithFirstControl(fixtureNode, 17.5, 16.25);
  const deliveries = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  const presentation = createImmediateLocalPresentation();
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES.forEach((surface) => {
    presentation.subscribe(surface, (snapshot) => {
      deliveries.get(surface).push({
        interactionId: snapshot.interactionId,
        path: snapshot.record.vectorPaths[0].svgPath,
        phase: snapshot.phase,
        revision: snapshot.revision,
        width: snapshot.record.width,
        height: snapshot.record.height,
      });
      return !!(
        snapshot.record.width > 0
        && snapshot.record.height > 0
        && snapshot.record.vectorPaths[0].svgPath
      );
    });
  });

  for (const edit of [
    [fixtureNode, fixtureNode, 'document-pen-handle-cancel', 'start'],
    [fixtureNode, cancelledDraft, 'document-pen-handle-cancel', 'update'],
    [cancelledDraft, fixtureNode, 'document-pen-handle-cancel', 'cancel'],
    [fixtureNode, fixtureNode, 'document-pen-handle-commit', 'start'],
    [fixtureNode, committed, 'document-pen-handle-commit', 'update'],
    [committed, committed, 'document-pen-handle-commit', 'commit'],
    [committed, fixtureNode, 'document-pen-handle-commit', 'undo'],
    [fixtureNode, committed, 'document-pen-handle-commit', 'redo'],
  ]) {
    presentation.publish({
      owner: 'document',
      targetId: fixtureNode.id,
      previousRecord: edit[0],
      record: edit[1],
      source: 'canvas-vector-point',
      kind: 'vector',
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
        [3, 'cancel'],
        [4, 'start'],
        [5, 'update'],
        [6, 'commit'],
        [7, 'undo'],
        [8, 'redo'],
      ],
    );
    assert.ok(frames.every(({ width, height, path }) => width > 0 && height > 0 && path));
    assert.equal(frames[2].path, fixtureNode.vectorPaths[0].svgPath);
    assert.equal(frames[5].path, committed.vectorPaths[0].svgPath);
    assert.equal(frames[6].path, fixtureNode.vectorPaths[0].svgPath);
    assert.equal(frames[7].path, committed.vectorPaths[0].svgPath);
  }
});

test('prior document-vector owner already covers control-handle ingress and its complete lifecycle', () => {
  const markup = sourceBetween(
    'function documentVectorPointMarkup(node)',
    'function renderDocumentVectorEditorMarkup(sceneBounds)',
  );
  const pointerOwner = sourceBetween(
    "el.sceneStage.addEventListener('pointerdown', (event) => {",
    "el.sceneStage.addEventListener('pointermove', (event) => {",
  );
  const handleMove = sourceBetween(
    'function documentVectorNodeWithPointDelta(node, pointIndices, deltaWorldX, deltaWorldY)',
    'function documentVectorNodeWithPointWorldPosition(node, pointIndices, property, worldValue)',
  );
  const start = sourceBetween(
    'function startDocumentVectorPointDrag(nodeId, pointIndex, event)',
    'function updateDocumentVectorPointDrag(event)',
  );
  const update = sourceBetween(
    'function updateDocumentVectorPointDrag(event)',
    'function cancelDocumentVectorPointDrag(event = null)',
  );
  const cancel = sourceBetween(
    'function cancelDocumentVectorPointDrag(event = null)',
    'function finishDocumentVectorPointDrag(event)',
  );
  const finish = sourceBetween(
    'function finishDocumentVectorPointDrag(event)',
    'function startLocalResize(objectId, handle, event)',
  );
  const historySnapshot = sourceBetween(
    "function createDocumentVectorPointHistorySnapshot(label = '', options = {})",
    "function createLocalObjectsHistorySnapshot(label = '')",
  );
  const historyRestore = sourceBetween(
    'function restoreLocalHistorySnapshot(snapshot)',
    'function undoLocalHistory()',
  );
  const undoRedo = sourceBetween(
    'function undoLocalHistory()',
    'function restoreDocumentVectorEditContextBeforeUndo()',
  );

  assert.match(markup, /point\.kind === 'anchor' \|\| !visiblePointIndices\.has\(pointIndex\)/);
  assert.match(markup, /data-local-pen-point=[\s\S]*data-document-vector-point=/);
  assert.match(markup, /data-local-pen-point-index=[\s\S]*data-document-vector-point-index=/);
  assert.match(
    pointerOwner,
    /data-document-vector-point[\s\S]*startDocumentVectorPointDrag\(vectorPointEl\.dataset\.documentVectorPoint, vectorPointEl\.dataset\.documentVectorPointIndex, event\)/,
  );
  assert.match(handleMove, /point && point\.kind !== 'anchor'/);
  assert.match(handleMove, /mirroredEditableVectorHandleMoves\(/);
  assert.match(handleMove, /documentVectorMirrorModeForHandle\(/);

  assert.match(start, /pushDocumentVectorPointHistorySnapshot\('edit vector point'/);
  assert.match(start, /nextImmediatePointerInteractionId\(\s*'document-vector-point'/);
  assert.match(start, /source: 'canvas-vector-point'/);
  assert.match(start, /phase: 'start'/);
  assert.match(start, /beginInspectorMutationPreview\('appearance'\)/);

  assert.match(update, /syncSelectedNodeFast\(/);
  assert.match(update, /interactionId: drag\.interactionId/);
  assert.match(update, /phase: 'update'/);
  assert.doesNotMatch(update, /pushDocumentVectorPointHistorySnapshot|renderCanvas\(/);

  assert.match(cancel, /syncSelectedNodeFast\(/);
  assert.match(cancel, /interactionId: dragState\.interactionId/);
  assert.match(cancel, /phase: 'cancel'/);
  assert.match(cancel, /restoreLocalHistoryCursor\(dragState\.historyCursor\)/);
  assert.doesNotMatch(cancel, /syncNodeRecord\(/);

  assert.match(finish, /interactionId: dragState\.interactionId/);
  assert.match(finish, /phase: 'commit'/);
  assert.match(finish, /persistLocalScene\(\)/);
  assert.match(finish, /scheduleInspectorMutationPreviewRelease\(\)/);
  assert.doesNotMatch(finish, /pushDocumentVectorPointHistorySnapshot/);

  assert.match(historySnapshot, /snapshot\.kind = 'document-vector-point'/);
  assert.match(historySnapshot, /snapshot\.selectedVectorPointIndices/);
  assert.match(historyRestore, /rebuildNodeCollections\(\)/);
  assert.match(historyRestore, /mirrorNodeMutationBatchToRealtime\(/);
  assert.match(historyRestore, /persistLocalScene\(\)/);
  assert.match(historyRestore, /renderInspector\(\)/);
  assert.match(historyRestore, /renderCanvas\(false,/);
  assert.match(undoRedo, /createDocumentVectorPointHistorySnapshot\('redo'/);
  assert.match(undoRedo, /createDocumentVectorPointHistorySnapshot\('undo'/);
});
