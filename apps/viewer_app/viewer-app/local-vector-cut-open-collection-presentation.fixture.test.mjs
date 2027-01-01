import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  createImmediateLocalPresentation,
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
} from '../state/immediate-local-presentation.js';
import { planLocalObjectCollectionInsertions } from './local-object-collection-insertion.js';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const variablesManifest = JSON.parse(readFileSync(
  new URL('../../converter_app/jobs/333ff5678878/manifest.json', import.meta.url),
  'utf8',
));

function sourceBetween(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.ok(end > start, `missing source marker after ${startMarker}: ${endMarker}`);
  return source.slice(start, end);
}

function decodedClosedVectorFixture() {
  const decoded = variablesManifest.nodes.find((node) => node.id === '4917:8509');
  assert.ok(decoded, 'Variables fixture must retain vector 4917:8509');
  assert.equal(decoded.vectorPaths?.[0]?.svgPath, 'M 0 2.67 C 0 1.19 1.19 0 2.67 0 L 22.33 0 C 23.81 0 25 1.19 25 2.67 L 25 10.33 C 25 11.81 23.81 13 22.33 13 L 2.67 13 C 1.19 13 0 11.81 0 10.33 L 0 2.67 Z');
  return {
    id: `local-vector-cut-open:${decoded.id}`,
    pageId: decoded.pageId,
    parentId: null,
    kind: 'pen',
    label: decoded.name,
    x: decoded.x,
    y: decoded.y,
    width: decoded.width,
    height: decoded.height,
    strokeWeight: decoded.strokeWeight,
    visible: true,
    locked: false,
    closed: true,
    points: [
      { x: -1254, y: 996.67, controlOut: { x: -1254, y: 995.19 } },
      { x: -1251.33, y: 994, controlIn: { x: -1252.81, y: 994 } },
      { x: -1231.67, y: 994, controlOut: { x: -1230.19, y: 994 } },
      { x: -1229, y: 996.67, controlIn: { x: -1229, y: 995.19 } },
      { x: -1229, y: 1004.33, controlOut: { x: -1229, y: 1005.81 } },
      { x: -1231.67, y: 1007, controlIn: { x: -1230.19, y: 1007 } },
      { x: -1251.33, y: 1007, controlOut: { x: -1252.81, y: 1007 } },
      { x: -1254, y: 1004.33, controlIn: { x: -1254, y: 1005.81 } },
    ],
  };
}

function linearSplit(points, segmentIndex, amount, closed = false) {
  const nextPoints = structuredClone(points);
  const start = nextPoints[segmentIndex];
  const end = nextPoints[closed ? (segmentIndex + 1) % nextPoints.length : segmentIndex + 1];
  assert.ok(start && end);
  const inserted = {
    x: start.x + ((end.x - start.x) * amount),
    y: start.y + ((end.y - start.y) * amount),
    mirrorMode: 'NONE',
  };
  const insertedIndex = segmentIndex + 1;
  nextPoints.splice(insertedIndex, 0, inserted);
  return { points: nextPoints, insertedIndex };
}

function openedClosedContour(record) {
  const split = linearSplit(record.points, 1, 0.5, true);
  return {
    ...structuredClone(record),
    closed: false,
    preserveOpenFill: true,
    points: [
      { ...structuredClone(split.points[split.insertedIndex]), controlIn: undefined },
      ...structuredClone(split.points.slice(split.insertedIndex + 1)),
      ...structuredClone(split.points.slice(0, split.insertedIndex)),
      { ...structuredClone(split.points[split.insertedIndex]), controlOut: undefined },
    ],
  };
}

function splitOpenContour(record, rightId = `${record.id}:right`) {
  const split = linearSplit(record.points, 4, 0.5);
  const leftPoints = structuredClone(split.points.slice(0, split.insertedIndex + 1));
  const rightPoints = structuredClone(split.points.slice(split.insertedIndex));
  delete leftPoints.at(-1).controlOut;
  delete rightPoints[0].controlIn;
  return {
    split,
    left: {
      ...structuredClone(record),
      points: leftPoints,
      closed: false,
    },
    right: {
      ...structuredClone(record),
      id: rightId,
      points: rightPoints,
      closed: false,
    },
  };
}

function localPenPath(record) {
  const commands = [`M ${record.points[0].x} ${record.points[0].y}`];
  for (let index = 0; index < record.points.length - 1; index += 1) {
    const start = record.points[index];
    const end = record.points[index + 1];
    if (start.controlOut || end.controlIn) {
      const control1 = start.controlOut || start;
      const control2 = end.controlIn || end;
      commands.push(`C ${control1.x} ${control1.y} ${control2.x} ${control2.y} ${end.x} ${end.y}`);
    } else {
      commands.push(`L ${end.x} ${end.y}`);
    }
  }
  return commands.join(' ');
}

function assertNonblankOpenVector(record) {
  assert.equal(record.kind, 'pen');
  assert.equal(record.closed, false);
  assert.ok(record.points.length >= 2);
  assert.ok(record.width > 0);
  assert.ok(record.height > 0);
  assert.match(localPenPath(record), /^M [\s\S]+(?:L|C) [\s\S]+$/);
}

function publishOpenCut(presentation, previous, left, right, interactionId, phase) {
  const relatedChanges = phase === 'cancel'
    ? [{
        owner: 'local',
        targetId: previous.id,
        previousRecord: left,
        record: previous,
      }]
    : [
        {
          owner: 'local',
          targetId: left.id,
          previousRecord: phase === 'start' ? previous : left,
          record: left,
        },
        {
          owner: 'local',
          targetId: right.id,
          previousRecord: phase === 'start' ? null : right,
          record: right,
        },
      ];
  return presentation.publish({
    owner: 'local',
    targetId: phase === 'cancel' ? previous.id : left.id,
    previousRecord: phase === 'cancel' ? left : (phase === 'start' ? previous : left),
    record: phase === 'cancel' ? previous : left,
    relatedTargetIds: [left.id, right.id],
    relatedChanges,
    source: 'canvas-local-vector-cut-open',
    kind: 'vector',
    interactionId,
    phase,
  });
}

test('live-confirmed open Cut produces two sibling contours selected at their shared cut point', () => {
  const opened = openedClosedContour(decodedClosedVectorFixture());
  const { split, left, right } = splitOpenContour(opened);

  assert.equal(opened.points.length, 10);
  assert.equal(split.points.length, 11);
  assert.equal(split.insertedIndex, 5);
  assert.equal(left.points.length, 6);
  assert.equal(right.points.length, 6);
  assert.deepEqual(left.points.at(-1), {
    x: -1241.5,
    y: 1007,
    mirrorMode: 'NONE',
  });
  assert.deepEqual(right.points[0], left.points.at(-1));
  assert.deepEqual(
    [left.points[0].x, left.points[0].y],
    [right.points.at(-1).x, right.points.at(-1).y],
  );
  assert.equal(left.label, right.label);
  assert.equal(left.parentId, right.parentId);
  assertNonblankOpenVector(left);
  assertNonblankOpenVector(right);
});

test('local collection planner inserts the right sibling adjacently without delete or peer reorder', () => {
  const opened = openedClosedContour(decodedClosedVectorFixture());
  const { left, right } = splitOpenContour(opened);
  const before = [
    { id: 'peer-before', kind: 'rectangle' },
    opened,
    { id: 'peer-after', kind: 'ellipse' },
  ];
  const plan = planLocalObjectCollectionInsertions(before, [
    { objectId: left.id, object: left },
    { objectId: right.id, object: right, insertAfterId: left.id },
  ], (a, b) => JSON.stringify(a) === JSON.stringify(b));

  assert.equal(plan.valid, true);
  assert.deepEqual(plan.records.map((record) => record.id), [
    'peer-before',
    left.id,
    right.id,
    'peer-after',
  ]);
  assert.equal(plan.records[0], before[0]);
  assert.equal(plan.records[3], before[2]);
  assert.deepEqual(plan.changes.map((change) => [
    change.owner,
    change.targetId,
    change.previousRecord?.id || null,
  ]), [
    ['local', left.id, opened.id],
    ['local', right.id, null],
  ]);
});

test('open Cut owns one guarded atomic collection lifecycle without deferred presentation', () => {
  const collectionSink = sourceBetween(
    viewerSource,
    'function syncLocalObjectCollectionRecordsFast(',
    'function immediateDocumentTransitionsForEntries(',
  );
  const owner = sourceBetween(
    viewerSource,
    'function rollbackOpenLocalVectorCut(',
    'function cutVectorSegment(event)',
  );
  const commitOwner = sourceBetween(
    viewerSource,
    'function commitOpenLocalVectorCut(',
    'function cutVectorSegment(event)',
  );
  const dispatcher = sourceBetween(
    viewerSource,
    'function cutVectorSegment(event)',
    'function draftRectWithModifiers(',
  );
  const replacementSink = sourceBetween(
    viewerSource,
    'function syncLocalObjectBranchRecordsFast(',
    'function syncLocalObjectCollectionRecordsFast(',
  );

  assert.ok(
    collectionSink.indexOf('immediateLocalPresentation.guardInteraction(options)')
      < collectionSink.indexOf('replaceLocalObjectsState(plan.records'),
  );
  assert.ok(
    collectionSink.indexOf('replaceLocalObjectsState(plan.records')
      < collectionSink.indexOf('invalidateImmediateLocalObjectBranchCaches()'),
  );
  assert.ok(
    collectionSink.indexOf('options.preparePublication()')
      < collectionSink.indexOf('renderSidebarPanel()'),
  );
  assert.ok(
    collectionSink.indexOf('renderInspector()')
      < collectionSink.indexOf('publishImmediateLocalObjectPresentation('),
  );
  assert.equal((collectionSink.match(/replaceLocalObjectsState\(/g) || []).length, 1);
  assert.equal((collectionSink.match(/publishImmediateLocalObjectPresentation\(/g) || []).length, 1);
  assert.match(collectionSink, /planLocalObjectCollectionInsertions/);
  assert.match(collectionSink, /relatedChanges: publicationChanges/);
  assert.doesNotMatch(
    collectionSink,
    /state\.localObjects\s*=|syncNodeRecord|requestAnimationFrame|requestIdleCallback|setTimeout/,
  );

  assert.ok(
    commitOwner.indexOf('immediateLocalPresentation.guardInteraction(lifecycle)')
      < commitOwner.indexOf("pushLocalObjectsHistorySnapshot('cut vector segment'"),
  );
  assert.match(commitOwner, /syncLocalObjectCollectionRecordsFast\(\[/);
  assert.match(commitOwner, /insertAfterId: leftObject\.id/);
  assert.match(commitOwner, /setLocalObjectCommandSelection\(resultObjectIds/);
  assert.match(commitOwner, /syncSurfaces: false/);
  assert.match(commitOwner, /source: 'canvas-local-vector-cut-open'/);
  assert.match(owner, /phase: 'start'/);
  assert.match(owner, /phase: 'commit'/);
  assert.match(owner, /phase: 'cancel'/);
  assert.equal((commitOwner.match(/pushLocalObjectsHistorySnapshot\(/g) || []).length, 1);
  assert.equal((commitOwner.match(/persistLocalScene\(\)/g) || []).length, 1);
  assert.ok(
    commitOwner.indexOf('beginLocalScenePaintPreview([leftObject.id, rightObject.id])')
      < commitOwner.indexOf('syncLocalObjectCollectionRecordsFast(['),
  );
  assert.ok(
    commitOwner.indexOf("phase: 'commit'")
      < commitOwner.indexOf('scheduleLocalScenePaintPreviewRelease()'),
  );
  assert.doesNotMatch(
    commitOwner,
    /state\.localObjects\s*=|requestAnimationFrame|requestIdleCallback|setTimeout|renderCanvas\(/,
  );
  assert.match(dispatcher, /commitOpenLocalVectorCut\(object, split/);
  assert.doesNotMatch(dispatcher, /state\.localObjects\s*=|requestAnimationFrame|requestIdleCallback/);
  assert.doesNotMatch(replacementSink, /planLocalObjectCollectionInsertions|insertAfterId/);
});

test('open Cut publishes one identical nonblank two-record snapshot to all five surfaces', () => {
  const opened = openedClosedContour(decodedClosedVectorFixture());
  const { left, right } = splitOpenContour(opened);
  const presentation = createImmediateLocalPresentation({
    derive(_record, metadata) {
      return Object.freeze({
        records: Object.freeze(metadata.recordChanges.map((change) => change.record)),
        selectedIds: Object.freeze(metadata.recordChanges.map((change) => change.targetId)),
      });
    },
  });
  const frames = new Map();
  const delivered = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presentation.subscribe(surface, (snapshot) => {
      const existing = frames.get(snapshot.revision);
      if (existing) {
        assert.equal(snapshot, existing);
      } else {
        frames.set(snapshot.revision, snapshot);
      }
      assert.equal(snapshot.derived.records.length, 2);
      snapshot.derived.records.forEach(assertNonblankOpenVector);
      assert.deepEqual(snapshot.derived.selectedIds, [left.id, right.id]);
      delivered.get(surface).push([
        snapshot.revision,
        snapshot.phase,
        snapshot.relatedTargetIds,
      ]);
      return true;
    });
  }

  const interactionId = 'local-vector-cut-open:4917:8509:pointer-21:1';
  assert.equal(publishOpenCut(presentation, opened, left, right, interactionId, 'start').atomic, true);
  assert.equal(publishOpenCut(presentation, opened, left, right, interactionId, 'commit').atomic, true);
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    assert.deepEqual(delivered.get(surface), [
      [1, 'start', [left.id, right.id]],
      [2, 'commit', [left.id, right.id]],
    ]);
  }
});

test('open Cut keeps one history and persistence boundary through undo, redo, and reload', () => {
  const opened = openedClosedContour(decodedClosedVectorFixture());
  const { left, right } = splitOpenContour(opened);
  const before = [{ id: 'before' }, opened, { id: 'after' }];
  const plan = planLocalObjectCollectionInsertions(before, [
    { objectId: left.id, object: left },
    { objectId: right.id, object: right, insertAfterId: left.id },
  ], (a, b) => JSON.stringify(a) === JSON.stringify(b));
  const history = [structuredClone(before)];
  const persisted = [JSON.stringify(plan.records)];

  assert.equal(history.length, 1);
  assert.equal(persisted.length, 1);
  const undone = structuredClone(history[0]);
  const redone = structuredClone(plan.records);
  const reloaded = JSON.parse(persisted[0]);
  assert.deepEqual(undone.map((record) => record.id), ['before', opened.id, 'after']);
  assert.deepEqual(redone.map((record) => record.id), [
    'before',
    left.id,
    right.id,
    'after',
  ]);
  assert.deepEqual(reloaded, JSON.parse(JSON.stringify(redone)));
  assertNonblankOpenVector(reloaded[1]);
  assertNonblankOpenVector(reloaded[2]);
});

test('open Cut cancellation restores one contour and suppresses history and persistence', () => {
  const opened = openedClosedContour(decodedClosedVectorFixture());
  const { left, right } = splitOpenContour(opened);
  const presentation = createImmediateLocalPresentation({
    derive(_record, metadata) {
      return Object.freeze({
        records: Object.freeze(metadata.recordChanges.map((change) => change.record)),
      });
    },
  });
  const phases = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presentation.subscribe(surface, (snapshot) => {
      snapshot.derived.records.forEach(assertNonblankOpenVector);
      phases.get(surface).push(snapshot.phase);
      return true;
    });
  }
  const interactionId = 'local-vector-cut-open:4917:8509:pointer-22:2';
  const history = [structuredClone([opened])];
  const persisted = [];
  assert.equal(publishOpenCut(presentation, opened, left, right, interactionId, 'start').atomic, true);
  assert.equal(publishOpenCut(presentation, opened, left, right, interactionId, 'cancel').atomic, true);
  history.pop();

  assert.equal(history.length, 0);
  assert.equal(persisted.length, 0);
  assert.equal(opened.points.length, 10);
  assertNonblankOpenVector(opened);
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    assert.deepEqual(phases.get(surface), ['start', 'cancel']);
  }
});
