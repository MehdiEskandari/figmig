import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
  createImmediateLocalPresentation,
} from '../state/immediate-local-presentation.js';
import {
  normalizeVectorWidthControls,
  variableWidthOutlineContours,
} from './vector-width-utils.js';

const manifest = JSON.parse(await readFile(
  new URL(
    '../../converter_app/jobs/333ff5678878/manifest.json',
    import.meta.url,
  ),
  'utf8',
));
const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const fixtureNode = manifest.nodes.find((node) => node.id === '4917:8509');

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0, `missing source marker: ${startMarker}`);
  assert.ok(end > start, `missing source marker after ${startMarker}: ${endMarker}`);
  return viewerSource.slice(start, end);
}

function widthRecord(node, width, side = 1) {
  return {
    ...node,
    vectorWidthControls: [{
      segmentIndex: 0,
      t: 0.5,
      width,
      side,
    }],
  };
}

test('decoded Variables fixture locks one eligible stroked document vector', () => {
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
      fixtureNode.strokeWeight,
      fixtureNode.strokeType,
      fixtureNode.dashPattern,
      fixtureNode.locked,
      fixtureNode.visible,
    ],
    [
      '4917:8509',
      'Rectangle',
      'VECTOR',
      '4917:8493',
      '4917:8508',
      -1254,
      994,
      25,
      13,
      1,
      undefined,
      undefined,
      false,
      true,
    ],
  );
  assert.equal(
    fixtureNode.vectorPaths[0].svgPath,
    'M 0 2.67 C 0 1.19 1.19 0 2.67 0 L 22.33 0 C 23.81 0 25 1.19 25 2.67 L 25 10.33 C 25 11.81 23.81 13 22.33 13 L 2.67 13 C 1.19 13 0 11.81 0 10.33 L 0 2.67 Z',
  );
  assert.deepEqual(fixtureNode.strokes, [{
    type: 'SOLID',
    opacity: 1,
    color: 'rgba(0, 0, 0, 1)',
    colorVariableId: '4921:10770',
    blendMode: 'NORMAL',
  }]);

  const controls = normalizeVectorWidthControls(
    [{ segmentIndex: 0, t: 0.5, width: 6, side: 1 }],
    4,
  );
  const contours = variableWidthOutlineContours(
    [
      { x: 0, y: 0 },
      { x: fixtureNode.width, y: 0 },
      { x: fixtureNode.width, y: fixtureNode.height },
      { x: 0, y: fixtureNode.height },
    ],
    true,
    fixtureNode.strokeWeight,
    controls,
  );
  assert.ok(contours.left.length >= 4);
  assert.ok(contours.right.length >= 4);
});

test('document variable-width lifecycle fans one nonblank revision to every canonical sink', () => {
  const cancelledDraft = widthRecord(fixtureNode, 8, -1);
  const committed = widthRecord(fixtureNode, 6, 1);
  const deliveries = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  const presentation = createImmediateLocalPresentation();
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES.forEach((surface) => {
    presentation.subscribe(surface, (snapshot) => {
      deliveries.get(surface).push({
        interactionId: snapshot.interactionId,
        phase: snapshot.phase,
        revision: snapshot.revision,
        controls: snapshot.record.vectorWidthControls || [],
        width: snapshot.record.width,
        height: snapshot.record.height,
        path: snapshot.record.vectorPaths[0].svgPath,
      });
      return !!(
        snapshot.record.width > 0
        && snapshot.record.height > 0
        && snapshot.record.vectorPaths[0].svgPath
      );
    });
  });

  for (const edit of [
    [fixtureNode, fixtureNode, 'document-vector-width-cancel', 'start'],
    [fixtureNode, cancelledDraft, 'document-vector-width-cancel', 'update'],
    [cancelledDraft, fixtureNode, 'document-vector-width-cancel', 'cancel'],
    [fixtureNode, fixtureNode, 'document-vector-width-commit', 'start'],
    [fixtureNode, committed, 'document-vector-width-commit', 'update'],
    [committed, committed, 'document-vector-width-commit', 'commit'],
    [committed, fixtureNode, 'document-vector-width-commit', 'undo'],
    [fixtureNode, committed, 'document-vector-width-commit', 'redo'],
  ]) {
    presentation.publish({
      owner: 'document',
      targetId: fixtureNode.id,
      previousRecord: edit[0],
      record: edit[1],
      source: 'canvas-vector-width',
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
    assert.deepEqual(frames[2].controls, []);
    assert.equal(frames[5].controls[0].width, 6);
    assert.deepEqual(frames[6].controls, []);
    assert.equal(frames[7].controls[0].width, 6);
  }
});

test('document variable-width owner prepares preview before start and owns every terminal phase', () => {
  const lifecycle = sourceBetween(
    'function startVectorWidthDrag(event)',
    'function deleteSelectedVectorWidthControl()',
  );
  const start = sourceBetween(
    'function startVectorWidthDrag(event)',
    'function updateVectorWidthDrag(event)',
  );
  const update = sourceBetween(
    'function updateVectorWidthDrag(event)',
    'function finishVectorWidthDrag(event = null)',
  );
  const finish = sourceBetween(
    'function finishVectorWidthDrag(event = null)',
    'function cancelVectorWidthDrag(event = null)',
  );
  const cancel = sourceBetween(
    'function cancelVectorWidthDrag(event = null)',
    'function deleteSelectedVectorWidthControl()',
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

  assert.match(start, /nextImmediatePointerInteractionId\(\s*`\$\{target\.owner\}-vector-width`/);
  const previewIndex = start.indexOf("beginInspectorMutationPreview('appearance')");
  const publishIndex = start.indexOf('publishImmediateDocumentPresentation({');
  assert.ok(previewIndex >= 0 && previewIndex < publishIndex);
  assert.match(start, /source: 'canvas-vector-width'/);
  assert.match(start, /interactionId: state\.vectorWidthDrag\.interactionId/);
  assert.match(start, /phase: 'start'/);

  assert.match(
    update,
    /if \(drag\.owner === 'document'\) \{\s*const nextNode = syncSelectedNodeFast\([\s\S]*source: 'canvas-vector-width'[\s\S]*interactionId: drag\.interactionId[\s\S]*phase: 'update'/,
  );
  assert.doesNotMatch(update, /renderCanvas|requestAnimationFrame|setTimeout/);

  assert.match(cancel, /syncSelectedNodeFast\(/);
  assert.match(cancel, /source: 'canvas-vector-width'/);
  assert.match(cancel, /interactionId: drag\.interactionId/);
  assert.match(cancel, /phase: 'cancel'/);
  assert.match(cancel, /restoreLocalHistoryCursor\(drag\.historyCursor\)/);
  assert.match(cancel, /endInspectorMutationPreview\(\)/);
  assert.doesNotMatch(cancel, /syncNodeRecord\(drag\.nodeId/);

  assert.match(finish, /phase: 'commit'/);
  assert.match(finish, /restoreLocalHistoryCursor\(drag\.historyCursor\)/);
  assert.match(finish, /persistLocalScene\(\)/);
  assert.match(finish, /scheduleInspectorMutationPreviewRelease\(\)/);
  assert.equal(
    (lifecycle.match(/pushDocumentVectorPointHistorySnapshot\('adjust variable width'/g) || []).length,
    1,
  );
  assert.equal(
    (lifecycle.match(/pushDocumentVectorPointHistorySnapshot\('add variable width point'/g) || []).length,
    1,
  );

  assert.match(historySnapshot, /snapshot\.kind = 'document-vector-point'/);
  assert.match(historyRestore, /rebuildNodeCollections\(\)/);
  assert.match(historyRestore, /mirrorNodeMutationBatchToRealtime\(/);
  assert.match(historyRestore, /persistLocalScene\(\)/);
  assert.match(historyRestore, /renderInspector\(\)/);
  assert.match(historyRestore, /renderCanvas\(false,/);
  assert.match(undoRedo, /createDocumentVectorPointHistorySnapshot\('redo'/);
  assert.match(undoRedo, /createDocumentVectorPointHistorySnapshot\('undo'/);
});
