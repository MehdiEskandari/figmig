import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
  createImmediateLocalPresentation,
  immediateLocalPresentationAccessibilityHint,
} from '../state/immediate-local-presentation.js';

const manifest = JSON.parse(await readFile(
  new URL(
    '../../converter_app/jobs/333ff5678878/manifest.json',
    import.meta.url,
  ),
  'utf8',
));
const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const decodedFixture = manifest.nodes.find((node) => node.id === '4917:8509');

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0, `missing source marker: ${startMarker}`);
  assert.ok(end > start, `missing source marker after ${startMarker}: ${endMarker}`);
  return viewerSource.slice(start, end);
}

function localFixtureRecord() {
  assert.ok(decodedFixture);
  return Object.freeze({
    id: `local-vector-point:${decodedFixture.id}`,
    pageId: decodedFixture.pageId,
    kind: 'pen',
    name: `${decodedFixture.name} local point fixture`,
    x: decodedFixture.x,
    y: decodedFixture.y,
    width: decodedFixture.width,
    height: decodedFixture.height,
    strokeWeight: decodedFixture.strokeWeight,
    closed: true,
    points: Object.freeze([
      Object.freeze({
        x: decodedFixture.x,
        y: decodedFixture.y,
        mirrorMode: 'ANGLE_AND_LENGTH',
        controlIn: Object.freeze({ x: decodedFixture.x - 4, y: decodedFixture.y }),
        controlOut: Object.freeze({ x: decodedFixture.x + 4, y: decodedFixture.y }),
      }),
      Object.freeze({ x: decodedFixture.x + decodedFixture.width, y: decodedFixture.y }),
      Object.freeze({
        x: decodedFixture.x + decodedFixture.width,
        y: decodedFixture.y + decodedFixture.height,
      }),
      Object.freeze({ x: decodedFixture.x, y: decodedFixture.y + decodedFixture.height }),
    ]),
  });
}

function movedPointRecord(record, x, y) {
  return Object.freeze({
    ...record,
    points: Object.freeze(record.points.map((point, index) => Object.freeze(
      index === 0
        ? {
            ...point,
            x,
            y,
          }
        : { ...point },
    ))),
  });
}

function localPenPath(record) {
  const points = record.points || [];
  if (points.length < 2) return '';
  const commands = [`M ${points[0].x} ${points[0].y}`];
  const segmentCount = record.closed ? points.length : points.length - 1;
  for (let index = 0; index < segmentCount; index += 1) {
    const start = points[index];
    const end = points[(index + 1) % points.length];
    if (start.controlOut || end.controlIn) {
      const control1 = start.controlOut || start;
      const control2 = end.controlIn || end;
      commands.push(
        `C ${control1.x} ${control1.y} ${control2.x} ${control2.y} ${end.x} ${end.y}`,
      );
    } else {
      commands.push(`L ${end.x} ${end.y}`);
    }
  }
  if (record.closed) commands.push('Z');
  return commands.join(' ');
}

function assertNonblankPointRecord(record) {
  assert.equal(record.kind, 'pen');
  assert.ok(record.width > 0);
  assert.ok(record.height > 0);
  assert.ok(record.points.length >= 2);
  assert.match(localPenPath(record), /^M [\s\S]+(?:L|C) [\s\S]+Z$/);
}

test('decoded Variables vector locks the local point fixture and mirrored anchor metadata', () => {
  const localRecord = localFixtureRecord();
  assert.deepEqual(
    [
      decodedFixture.id,
      decodedFixture.name,
      decodedFixture.type,
      decodedFixture.pageId,
      decodedFixture.parentId,
      decodedFixture.x,
      decodedFixture.y,
      decodedFixture.width,
      decodedFixture.height,
      decodedFixture.strokeWeight,
      decodedFixture.visible,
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
      true,
    ],
  );
  assert.equal(
    decodedFixture.vectorPaths[0].svgPath,
    'M 0 2.67 C 0 1.19 1.19 0 2.67 0 L 22.33 0 C 23.81 0 25 1.19 25 2.67 L 25 10.33 C 25 11.81 23.81 13 22.33 13 L 2.67 13 C 1.19 13 0 11.81 0 10.33 L 0 2.67 Z',
  );
  assert.deepEqual(
    [
      localRecord.id,
      localRecord.pageId,
      localRecord.width,
      localRecord.height,
      localRecord.points[0].mirrorMode,
      localRecord.points[0].controlIn,
      localRecord.points[0].controlOut,
    ],
    [
      'local-vector-point:4917:8509',
      '4917:8493',
      25,
      13,
      'ANGLE_AND_LENGTH',
      { x: -1258, y: 994 },
      { x: -1250, y: 994 },
    ],
  );
  assertNonblankPointRecord(localRecord);
});

test('local point lifecycle uses the fast sink without raw writes, duplicate DOM, or deferred Canvas work', () => {
  const start = sourceBetween(
    'function startLocalPointDrag(objectId, pointIndex, event)',
    'function cancelLocalPointDrag(event = null)',
  );
  const cancel = sourceBetween(
    'function cancelLocalPointDrag(event = null)',
    'function updateLocalPointDrag(event)',
  );
  const update = sourceBetween(
    'function updateLocalPointDrag(event)',
    'function finishLocalPointDrag(event)',
  );
  const finish = sourceBetween(
    'function finishLocalPointDrag(event)',
    'function connectorEndpointTargetAtWorldPoint(connector, worldPoint)',
  );
  const moveMath = sourceBetween(
    'function movePenPoint(item, pointIndex, worldX, worldY)',
    'function localResizeHandlesMarkup(item)',
  );

  assert.match(start, /pushLocalMutationHistorySnapshot\('edit pen path point'\)/);
  assert.match(start, /interactionId: nextImmediatePointerInteractionId\(\s*'local-vector-point'/);
  assert.ok(
    start.indexOf('state.selectedVectorPointIndices =')
      < start.indexOf('publishImmediateLocalObjectPresentation('),
  );
  assert.match(start, /interactionId: state\.localPointDrag\.interactionId/);
  assert.match(start, /phase: 'start'/);
  assert.doesNotMatch(start, /state\.localObjects\s*=|syncLocalSelectionDom\(|requestAnimationFrame/);

  assert.match(update, /movePenPoint\(/);
  assert.match(update, /syncLocalObjectBranchRecordsFast\(/);
  assert.match(update, /interactionId: dragState\.interactionId/);
  assert.match(update, /phase: 'update'/);
  assert.doesNotMatch(
    update,
    /state\.localObjects\s*=|syncLocalSelectionDom\(|renderCanvas\(|requestAnimationFrame/,
  );
  assert.match(moveMath, /\.\.\.\(item\.points\?\.\[index\] \|\| \{\}\)/);
  assert.match(moveMath, /\.\.\.point,\s*x:/);

  assert.match(cancel, /syncLocalObjectBranchRecordsFast\(/);
  assert.match(cancel, /interactionId: dragState\.interactionId/);
  assert.match(cancel, /phase: 'cancel'/);
  assert.match(cancel, /restoreLocalHistoryCursor\(dragState\.historyCursor\)/);
  assert.match(cancel, /releasePointerCaptureSafe\(el\.sceneStage, dragState\.pointerId\)/);
  assert.doesNotMatch(
    cancel,
    /state\.localObjects\s*=|syncLocalSelectionDom\(|renderCanvas\(|requestAnimationFrame/,
  );

  assert.match(finish, /const changed =/);
  assert.match(finish, /publishImmediateLocalObjectPresentation\(/);
  assert.match(finish, /interactionId: dragState\.interactionId/);
  assert.match(finish, /phase: 'commit'/);
  assert.match(finish, /releasePointerCaptureSafe\(el\.sceneStage, dragState\.pointerId\)/);
  assert.match(finish, /if \(changed\) \{\s*persistLocalScene\(\);\s*\} else \{\s*restoreLocalHistoryCursor/);
  assert.ok(finish.indexOf("phase: 'commit'") < finish.indexOf('persistLocalScene()'));
  assert.doesNotMatch(
    finish,
    /state\.localObjects\s*=|syncLocalSelectionDom\(|renderCanvas\(|requestAnimationFrame/,
  );
});

test('local point lifecycle is five-surface nonblank through cancel, commit, undo, redo, and reload', () => {
  const original = localFixtureRecord();
  const cancelledDraft = movedPointRecord(original, -1261, 988);
  const committed = movedPointRecord(original, -1246, 1001);
  const persisted = new Map();
  const deliveries = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  const presentation = createImmediateLocalPresentation({
    derive: (record) => ({
      inspectorNode: record,
      worldRect: {
        x: record.x,
        y: record.y,
        width: record.width,
        height: record.height,
      },
    }),
  });
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presentation.subscribe(surface, (snapshot) => {
      assertNonblankPointRecord(snapshot.record);
      const accessibilityHint = immediateLocalPresentationAccessibilityHint(snapshot);
      deliveries.get(surface).push({
        snapshot,
        revision: snapshot.revision,
        interactionId: snapshot.interactionId,
        phase: snapshot.phase,
        point: snapshot.record.points[0],
        path: localPenPath(snapshot.record),
        accessibilityHint,
      });
      return accessibilityHint.length > 0;
    });
  }
  const publish = (previousRecord, record, interactionId, phase, persist = false) => {
    const publication = presentation.publish({
      owner: 'local',
      targetId: record.id,
      previousRecord,
      record,
      source: 'canvas-pen-point',
      kind: 'vector',
      interactionId,
      phase,
    });
    if (persist) {
      persisted.set(record.id, JSON.stringify(record));
    }
    return publication;
  };

  let historyCaptures = 0;
  historyCaptures += 1;
  publish(original, original, 'local-vector-point-cancel', 'start');
  publish(original, cancelledDraft, 'local-vector-point-cancel', 'update');
  publish(cancelledDraft, original, 'local-vector-point-cancel', 'cancel');

  historyCaptures += 1;
  publish(original, original, 'local-vector-point-commit', 'start');
  publish(original, committed, 'local-vector-point-commit', 'update');
  publish(committed, committed, 'local-vector-point-commit', 'commit', true);
  publish(committed, original, 'local-vector-point-commit', 'undo');
  publish(original, committed, 'local-vector-point-commit', 'redo', true);

  assert.equal(historyCaptures, 2);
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
    for (let index = 0; index < frames.length; index += 1) {
      assert.equal(
        frames[index].snapshot,
        deliveries.get(IMMEDIATE_LOCAL_PRESENTATION_SURFACES[0])[index].snapshot,
      );
      assert.ok(frames[index].accessibilityHint);
    }
    assert.deepEqual([frames[1].point.x, frames[1].point.y], [-1261, 988]);
    assert.deepEqual([frames[2].point.x, frames[2].point.y], [-1254, 994]);
    assert.deepEqual([frames[5].point.x, frames[5].point.y], [-1246, 1001]);
    assert.deepEqual([frames[6].point.x, frames[6].point.y], [-1254, 994]);
    assert.deepEqual([frames[7].point.x, frames[7].point.y], [-1246, 1001]);
    assert.ok(frames.every(({ point }) => (
      point.mirrorMode === 'ANGLE_AND_LENGTH'
      && point.controlIn.x === -1258
      && point.controlOut.x === -1250
    )));
  }

  const reloaded = JSON.parse(persisted.get(original.id));
  assert.deepEqual(
    [
      reloaded.points[0].x,
      reloaded.points[0].y,
      reloaded.points[0].mirrorMode,
      reloaded.points[0].controlIn,
      reloaded.points[0].controlOut,
    ],
    [
      -1246,
      1001,
      'ANGLE_AND_LENGTH',
      { x: -1258, y: 994 },
      { x: -1250, y: 994 },
    ],
  );
  assertNonblankPointRecord(reloaded);
  assert.equal(presentation.getInstrumentation().publicationCount, 8);
  assert.equal(presentation.getInstrumentation().budgetBreachCount, 0);
});
