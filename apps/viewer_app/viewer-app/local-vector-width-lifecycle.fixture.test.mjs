import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
  createImmediateLocalPresentation,
  immediateLocalPresentationAccessibilityHint,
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
    id: `local-vector-width:${decodedFixture.id}`,
    pageId: decodedFixture.pageId,
    kind: 'pen',
    name: `${decodedFixture.name} local width fixture`,
    x: decodedFixture.x,
    y: decodedFixture.y,
    width: decodedFixture.width,
    height: decodedFixture.height,
    strokeWeight: decodedFixture.strokeWeight,
    closed: true,
    points: Object.freeze([
      Object.freeze({ x: decodedFixture.x, y: decodedFixture.y }),
      Object.freeze({ x: decodedFixture.x + decodedFixture.width, y: decodedFixture.y }),
      Object.freeze({
        x: decodedFixture.x + decodedFixture.width,
        y: decodedFixture.y + decodedFixture.height,
      }),
      Object.freeze({ x: decodedFixture.x, y: decodedFixture.y + decodedFixture.height }),
    ]),
    vectorWidthControls: Object.freeze([]),
  });
}

function widthRecord(record, width, side = 1) {
  return Object.freeze({
    ...record,
    vectorWidthControls: Object.freeze([Object.freeze({
      segmentIndex: 0,
      t: 0.5,
      width,
      side,
    })]),
  });
}

function assertNonblankLocalWidthRecord(record) {
  assert.equal(record.kind, 'pen');
  assert.ok(record.width > 0);
  assert.ok(record.height > 0);
  assert.ok(record.points.length >= 2);
  const controls = normalizeVectorWidthControls(
    record.vectorWidthControls,
    record.points.length,
  );
  const contours = variableWidthOutlineContours(
    record.points,
    record.closed,
    record.strokeWeight,
    controls,
  );
  if (controls.length) {
    assert.ok(contours.left.length >= record.points.length);
    assert.ok(contours.right.length >= record.points.length);
  } else {
    assert.deepEqual(contours.left, []);
    assert.deepEqual(contours.right, []);
  }
}

test('decoded Variables vector locks the local variable-width fixture geometry', () => {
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
    [localRecord.id, localRecord.pageId, localRecord.width, localRecord.height],
    ['local-vector-width:4917:8509', '4917:8493', 25, 13],
  );
  assertNonblankLocalWidthRecord(localRecord);
});

test('local variable-width owner uses the fast sink without raw array or duplicate DOM mutation', () => {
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

  assert.match(start, /nextImmediatePointerInteractionId\(\s*`\$\{target\.owner\}-vector-width`/);
  const localPreview = start.indexOf('beginLocalScenePaintPreview([target.id])');
  const localStart = start.indexOf('publishImmediateLocalObjectPresentation(');
  assert.ok(localPreview >= 0 && localPreview < localStart);
  assert.match(start, /interactionId: state\.vectorWidthDrag\.interactionId/);
  assert.match(start, /phase: 'start'/);
  assert.doesNotMatch(start, /syncLocalObjectsDom\(/);

  assert.match(update, /syncLocalObjectBranchRecordsFast\(/);
  assert.match(update, /interactionId: drag\.interactionId/);
  assert.match(update, /phase: 'update'/);
  assert.doesNotMatch(update, /state\.localObjects\s*=|syncLocalObjectsDom\(|renderCanvas\(/);

  assert.match(finish, /syncLocalObjectBranchRecordsFast\(/);
  assert.match(finish, /interactionId: drag\.interactionId/);
  assert.match(finish, /phase: 'commit'/);
  assert.ok(
    finish.lastIndexOf('publishImmediateLocalObjectPresentation(')
      < finish.lastIndexOf('const persistStartedAt = performance.now()'),
    'active local commit must publish before persistence',
  );
  assert.ok(
    finish.lastIndexOf("phase: 'commit'")
      < finish.lastIndexOf('scheduleLocalScenePaintPreviewRelease()'),
    'local preview release must follow canonical commit publication',
  );
  assert.doesNotMatch(finish, /state\.localObjects\s*=|syncLocalObjectsDom\(/);

  assert.match(cancel, /syncLocalObjectBranchRecordsFast\(/);
  assert.match(cancel, /interactionId: drag\.interactionId/);
  assert.match(cancel, /phase: 'cancel'/);
  assert.match(cancel, /restoreLocalHistoryCursor\(drag\.historyCursor\)/);
  assert.doesNotMatch(cancel, /state\.localObjects\s*=|syncLocalObjectsDom\(/);
});

test('local variable-width lifecycle fans nonblank records through cancel, commit, undo, redo, and reload', () => {
  const original = localFixtureRecord();
  const cancelledDraft = widthRecord(original, 8, -1);
  const committed = widthRecord(original, 6, 1);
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
      assertNonblankLocalWidthRecord(snapshot.record);
      const accessibilityHint = immediateLocalPresentationAccessibilityHint(snapshot);
      deliveries.get(surface).push({
        snapshot,
        revision: snapshot.revision,
        interactionId: snapshot.interactionId,
        phase: snapshot.phase,
        width: snapshot.record.vectorWidthControls[0]?.width || snapshot.record.strokeWeight,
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
      source: 'canvas-vector-width',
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
  publish(original, original, 'local-vector-width-cancel', 'start');
  publish(original, cancelledDraft, 'local-vector-width-cancel', 'update');
  publish(cancelledDraft, original, 'local-vector-width-cancel', 'cancel');

  historyCaptures += 1;
  publish(original, original, 'local-vector-width-commit', 'start');
  publish(original, committed, 'local-vector-width-commit', 'update');
  publish(committed, committed, 'local-vector-width-commit', 'commit', true);
  publish(committed, original, 'local-vector-width-commit', 'undo');
  publish(original, committed, 'local-vector-width-commit', 'redo', true);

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
    assert.equal(frames[1].width, 8);
    assert.equal(frames[4].width, 6);
    assert.equal(frames[7].width, 6);
  }

  const reloaded = JSON.parse(persisted.get(original.id));
  assert.deepEqual(reloaded.vectorWidthControls, [{
    segmentIndex: 0,
    t: 0.5,
    width: 6,
    side: 1,
  }]);
  assertNonblankLocalWidthRecord(reloaded);
  assert.equal(presentation.getInstrumentation().publicationCount, 8);
  assert.equal(presentation.getInstrumentation().budgetBreachCount, 0);
});
