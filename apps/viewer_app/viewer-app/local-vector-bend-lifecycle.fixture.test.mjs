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
    id: `local-vector-bend:${decodedFixture.id}`,
    pageId: decodedFixture.pageId,
    kind: 'pen',
    name: `${decodedFixture.name} local bend fixture`,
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
  });
}

function rounded(value) {
  return Math.round(value * 100) / 100;
}

function bentRecord(record, deltaY) {
  const points = record.points.map((point) => ({ ...point }));
  const start = points[0];
  const end = points[1];
  const controlWeight = 0.75;
  start.controlOut = Object.freeze({
    x: rounded(start.x + ((end.x - start.x) / 3)),
    y: rounded(start.y + (deltaY / controlWeight)),
  });
  end.controlIn = Object.freeze({
    x: rounded(start.x + ((end.x - start.x) * 2 / 3)),
    y: rounded(end.y + (deltaY / controlWeight)),
  });
  return Object.freeze({
    ...record,
    points: Object.freeze(points.map((point) => Object.freeze(point))),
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

function assertNonblankBendRecord(record) {
  assert.equal(record.kind, 'pen');
  assert.ok(record.width > 0);
  assert.ok(record.height > 0);
  assert.ok(record.points.length >= 2);
  assert.match(localPenPath(record), /^M [\s\S]+(?:L|C) [\s\S]+Z$/);
}

test('decoded Variables vector locks the local bend fixture geometry', () => {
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
    ['local-vector-bend:4917:8509', '4917:8493', 25, 13],
  );
  assertNonblankBendRecord(localRecord);
});

test('local bend lifecycle uses the fast sink before any deferred or duplicate repaint', () => {
  const start = sourceBetween(
    'function startVectorBend(event)',
    'function updateVectorBend(event)',
  );
  const update = sourceBetween(
    'function updateVectorBend(event)',
    'function finishVectorBend(event = null)',
  );
  const finish = sourceBetween(
    'function finishVectorBend(event = null)',
    'function cancelVectorBend(event = null)',
  );
  const cancel = sourceBetween(
    'function cancelVectorBend(event = null)',
    'function splitVectorSegmentAt(',
  );
  const localFinish = finish.slice(finish.lastIndexOf('if (!drag.active)'));
  const localCancel = cancel.slice(cancel.indexOf('const previousObject'));

  assert.match(start, /nextImmediatePointerInteractionId\(\s*'local-vector-bend'/);
  assert.match(start, /historyCursor: captureLocalHistoryCursor\(\)/);
  const selectedIndex = start.indexOf('state.vectorBendSelectedSegmentIndex = hit.index');
  const previewIndex = start.indexOf('beginLocalScenePaintPreview([object.id])');
  const publishIndex = start.indexOf('publishImmediateLocalObjectPresentation(');
  assert.ok(selectedIndex >= 0 && selectedIndex < previewIndex && previewIndex < publishIndex);
  assert.match(start, /interactionId: state\.vectorBendDrag\.interactionId/);
  assert.match(start, /phase: 'start'/);

  assert.match(update, /pushLocalObjectsHistorySnapshot\('bend vector segment'\)/);
  assert.match(update, /syncLocalObjectBranchRecordsFast\(/);
  assert.match(update, /interactionId: drag\.interactionId/);
  assert.match(update, /phase: 'update'/);
  assert.doesNotMatch(update, /state\.localObjects\s*=|syncLocalObjectsDom\(|renderCanvas\(/);

  assert.match(localFinish, /publishImmediateLocalObjectPresentation\(/);
  assert.match(localFinish, /interactionId: drag\.interactionId/);
  assert.match(localFinish, /phase: 'commit'/);
  assert.ok(
    localFinish.lastIndexOf("phase: 'commit'") < localFinish.indexOf('persistLocalScene()'),
    'canonical commit must precede local persistence',
  );
  assert.doesNotMatch(
    localFinish,
    /state\.localObjects\s*=|syncLocalObjectsDom\(|requestAnimationFrame|renderCanvas\(/,
  );

  assert.match(localCancel, /syncLocalObjectBranchRecordsFast\(/);
  assert.match(localCancel, /interactionId: drag\.interactionId/);
  assert.match(localCancel, /phase: 'cancel'/);
  assert.match(localCancel, /restoreLocalHistoryCursor\(drag\.historyCursor\)/);
  assert.doesNotMatch(
    localCancel,
    /state\.localObjects\s*=|syncLocalObjectsDom\(|requestAnimationFrame|renderCanvas\(/,
  );
});

test('local bend lifecycle is five-surface nonblank through cancel, commit, undo, redo, and reload', () => {
  const original = localFixtureRecord();
  const cancelledDraft = bentRecord(original, -5);
  const committed = bentRecord(original, 6);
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
      assertNonblankBendRecord(snapshot.record);
      const accessibilityHint = immediateLocalPresentationAccessibilityHint(snapshot);
      deliveries.get(surface).push({
        snapshot,
        revision: snapshot.revision,
        interactionId: snapshot.interactionId,
        phase: snapshot.phase,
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
      source: 'canvas-vector-bend',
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
  publish(original, original, 'local-vector-bend-cancel', 'start');
  publish(original, cancelledDraft, 'local-vector-bend-cancel', 'update');
  publish(cancelledDraft, original, 'local-vector-bend-cancel', 'cancel');

  historyCaptures += 1;
  publish(original, original, 'local-vector-bend-commit', 'start');
  publish(original, committed, 'local-vector-bend-commit', 'update');
  publish(committed, committed, 'local-vector-bend-commit', 'commit', true);
  publish(committed, original, 'local-vector-bend-commit', 'undo');
  publish(original, committed, 'local-vector-bend-commit', 'redo', true);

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
    assert.doesNotMatch(frames[0].path, / C /);
    assert.match(frames[1].path, / C /);
    assert.doesNotMatch(frames[2].path, / C /);
    assert.match(frames[5].path, / C /);
    assert.doesNotMatch(frames[6].path, / C /);
    assert.match(frames[7].path, / C /);
  }

  const reloaded = JSON.parse(persisted.get(original.id));
  assert.deepEqual(reloaded.points[0].controlOut, { x: -1245.67, y: 1002 });
  assert.deepEqual(reloaded.points[1].controlIn, { x: -1237.33, y: 1002 });
  assertNonblankBendRecord(reloaded);
  assert.equal(presentation.getInstrumentation().publicationCount, 8);
  assert.equal(presentation.getInstrumentation().budgetBreachCount, 0);
});
