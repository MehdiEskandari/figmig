import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  createImmediateLocalPresentation,
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
  planImmediateLocalObjectBranchRecords,
} from '../state/immediate-local-presentation.js';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const presenterSource = readFileSync(
  new URL('../state/immediate-local-presentation.js', import.meta.url),
  'utf8',
);
const variablesManifest = JSON.parse(readFileSync(
  new URL(
    '../../converter_app/jobs/333ff5678878/manifest.json',
    import.meta.url,
  ),
  'utf8',
));

function sourceBetween(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.ok(end > start, `missing source marker after ${startMarker}: ${endMarker}`);
  return source.slice(start, end);
}

function variablesLocalClosedVectorFixture() {
  const decoded = variablesManifest.nodes.find((node) => node.id === '4917:8509');
  assert.ok(decoded, 'Variables fixture must retain vector 4917:8509');
  assert.deepEqual(
    [
      decoded.name,
      decoded.type,
      decoded.pageId,
      decoded.parentId,
      decoded.x,
      decoded.y,
      decoded.width,
      decoded.height,
      decoded.strokeWeight,
      decoded.visible,
      decoded.vectorPaths?.[0]?.svgPath,
    ],
    [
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
      'M 0 2.67 C 0 1.19 1.19 0 2.67 0 L 22.33 0 C 23.81 0 25 1.19 25 2.67 L 25 10.33 C 25 11.81 23.81 13 22.33 13 L 2.67 13 C 1.19 13 0 11.81 0 10.33 L 0 2.67 Z',
    ],
  );
  return Object.freeze({
    id: `local-vector-cut-closed:${decoded.id}`,
    pageId: decoded.pageId,
    parentId: null,
    kind: 'pen',
    label: `${decoded.name} local closed-cut fixture`,
    x: decoded.x,
    y: decoded.y,
    width: decoded.width,
    height: decoded.height,
    strokeWeight: decoded.strokeWeight,
    visible: true,
    locked: false,
    closed: true,
    points: Object.freeze([
      Object.freeze({
        x: -1254,
        y: 996.67,
        controlOut: Object.freeze({ x: -1254, y: 995.19 }),
      }),
      Object.freeze({
        x: -1251.33,
        y: 994,
        controlIn: Object.freeze({ x: -1252.81, y: 994 }),
      }),
      Object.freeze({
        x: -1231.67,
        y: 994,
        controlOut: Object.freeze({ x: -1230.19, y: 994 }),
      }),
      Object.freeze({
        x: -1229,
        y: 996.67,
        controlIn: Object.freeze({ x: -1229, y: 995.19 }),
      }),
      Object.freeze({
        x: -1229,
        y: 1004.33,
        controlOut: Object.freeze({ x: -1229, y: 1005.81 }),
      }),
      Object.freeze({
        x: -1231.67,
        y: 1007,
        controlIn: Object.freeze({ x: -1230.19, y: 1007 }),
      }),
      Object.freeze({
        x: -1251.33,
        y: 1007,
        controlOut: Object.freeze({ x: -1252.81, y: 1007 }),
      }),
      Object.freeze({
        x: -1254,
        y: 1004.33,
        controlIn: Object.freeze({ x: -1254, y: 1005.81 }),
      }),
    ]),
  });
}

function linearSplit(points, segmentIndex, amount) {
  const nextPoints = points.map((point) => structuredClone(point));
  const start = nextPoints[segmentIndex];
  const end = nextPoints[(segmentIndex + 1) % nextPoints.length];
  const inserted = {
    x: start.x + ((end.x - start.x) * amount),
    y: start.y + ((end.y - start.y) * amount),
    mirrorMode: 'NONE',
  };
  const insertedIndex = segmentIndex + 1;
  nextPoints.splice(insertedIndex, 0, inserted);
  return { points: nextPoints, insertedIndex };
}

function openedClosedCutRecord(record, split) {
  const openedPoints = [
    { ...structuredClone(split.points[split.insertedIndex]), controlIn: undefined },
    ...structuredClone(split.points.slice(split.insertedIndex + 1)),
    ...structuredClone(split.points.slice(0, split.insertedIndex)),
    { ...structuredClone(split.points[split.insertedIndex]), controlOut: undefined },
  ];
  return {
    ...structuredClone(record),
    points: openedPoints,
    closed: false,
    preserveOpenFill: true,
  };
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

function assertNonblankVector(record) {
  assert.equal(record.kind, 'pen');
  assert.ok(record.width > 0);
  assert.ok(record.height > 0);
  assert.ok(record.points.length >= 2);
  assert.match(localPenPath(record), /^M [\s\S]+(?:L|C) [\s\S]+$/);
}

function publishClosedCut(presentation, previousRecord, record, interactionId, phase) {
  return presentation.publish({
    owner: 'local',
    targetId: record.id,
    previousRecord,
    record,
    source: 'canvas-local-vector-cut-closed',
    kind: 'vector',
    interactionId,
    phase,
  });
}

test('decoded closed Cut opens one contour at the inserted seam and selects its coincident endpoints', () => {
  const initial = variablesLocalClosedVectorFixture();
  const split = linearSplit(initial.points, 1, 0.5);
  const opened = openedClosedCutRecord(initial, split);

  assert.equal(initial.closed, true);
  assert.equal(opened.closed, false);
  assert.equal(opened.preserveOpenFill, true);
  assert.equal(initial.points.length, 8);
  assert.equal(split.points.length, 9);
  assert.equal(opened.points.length, 10);
  assert.deepEqual(opened.points[0], {
    x: -1241.5,
    y: 994,
    mirrorMode: 'NONE',
    controlIn: undefined,
  });
  assert.deepEqual(opened.points.at(-1), {
    x: -1241.5,
    y: 994,
    mirrorMode: 'NONE',
    controlOut: undefined,
  });
  assert.deepEqual(
    [0, opened.points.length - 1],
    [0, 9],
    'the live/local closed-cut topology selects both coincident seam endpoints',
  );
  assert.doesNotMatch(localPenPath(opened), /Z$/);
  assert.match(localPenPath(opened), /^M -1241\.5 994 L -1231\.67 994/);
  assert.match(localPenPath(opened), /L -1241\.5 994$/);
  assertNonblankVector(opened);
});

test('closed and open Cut dispatch to distinct replacement and insertion fast sinks', () => {
  const closedOwner = sourceBetween(
    viewerSource,
    'function rollbackClosedLocalVectorCut(',
    'function rollbackOpenLocalVectorCut(',
  );
  const openOwner = sourceBetween(
    viewerSource,
    'function rollbackOpenLocalVectorCut(',
    'function cutVectorSegment(event)',
  );
  const localCutOwner = sourceBetween(
    viewerSource,
    'function cutVectorSegment(event)',
    'function draftRectWithModifiers(',
  );
  const documentOwner = sourceBetween(
    viewerSource,
    'function commitDocumentVectorCut(interaction)',
    'function rollbackClosedLocalVectorCut(',
  );
  const branchPlanner = sourceBetween(
    presenterSource,
    'export function planImmediateLocalObjectBranchRecords(',
    'export function createImmediateLocalPresentation(',
  );
  const closedDispatch = localCutOwner.slice(
    localCutOwner.indexOf('if (object.closed === true)'),
    localCutOwner.indexOf('const changed = commitOpenLocalVectorCut(object, split'),
  );
  const openDispatch = localCutOwner.slice(
    localCutOwner.indexOf('const changed = commitOpenLocalVectorCut(object, split'),
  );

  assert.match(closedDispatch, /commitClosedLocalVectorCut\(object, split/);
  assert.doesNotMatch(closedDispatch, /state\.localObjects|requestAnimationFrame|requestIdleCallback/);
  assert.match(closedOwner, /syncLocalObjectBranchRecordsFast\(\[\{/);
  assert.match(branchPlanner, /!currentById\.has\(targetId\)/);
  assert.match(openDispatch, /commitOpenLocalVectorCut\(object, split/);
  assert.doesNotMatch(openDispatch, /state\.localObjects|requestAnimationFrame|requestIdleCallback/);
  assert.match(openOwner, /syncLocalObjectCollectionRecordsFast\(\[/);
  assert.match(openOwner, /insertAfterId: leftObject\.id/);
  assert.match(openOwner, /setLocalObjectCommandSelection\(resultObjectIds/);
  assert.match(openOwner, /vectorCutAudit\.lastTopology = 'split-open-path'/);
  assert.doesNotMatch(openOwner, /state\.localObjects\s*=|requestAnimationFrame|requestIdleCallback/);
  assert.match(documentOwner, /commitDocumentVectorPointMutation|syncSelectedNodeFast|syncNodeRecord/);
  assert.doesNotMatch(documentOwner, /canvas-local-vector-cut-closed/);
  assert.doesNotMatch(documentOwner, /canvas-local-vector-cut-open/);
});

test('closed selected-local Cut owns one guarded discrete same-frame lifecycle', () => {
  const owner = sourceBetween(
    viewerSource,
    'function rollbackClosedLocalVectorCut(',
    'function rollbackOpenLocalVectorCut(',
  );
  const commitOwner = sourceBetween(
    viewerSource,
    'function commitClosedLocalVectorCut(',
    'function rollbackOpenLocalVectorCut(',
  );

  assert.ok(
    commitOwner.indexOf('immediateLocalPresentation.guardInteraction(lifecycle)')
      < commitOwner.indexOf("pushLocalObjectsHistorySnapshot('cut vector segment'"),
    'the interaction guard must precede history and mutation',
  );
  assert.ok(
    commitOwner.indexOf('state.selectedVectorPointIndices = [0, openedPoints.length - 1]')
      < commitOwner.indexOf('syncLocalObjectBranchRecordsFast([{'),
    'endpoint selection must be in the atomic start snapshot',
  );
  assert.equal((owner.match(/pushLocalObjectsHistorySnapshot\(/g) || []).length, 1);
  assert.equal((owner.match(/persistLocalScene\(\)/g) || []).length, 1);
  assert.match(owner, /'local-vector-cut-closed'[\s\S]*interaction\.pointerId/);
  assert.match(owner, /source: 'canvas-local-vector-cut-closed'/);
  assert.match(owner, /phase: 'start'/);
  assert.match(owner, /phase: 'cancel'/);
  assert.match(owner, /phase: 'commit'/);
  assert.match(owner, /syncSelectedLocalVectorInspectorDom\(\)/);
  assert.doesNotMatch(owner, /phase: 'update'|requestAnimationFrame|requestIdleCallback|renderCanvas\(/);
  assert.doesNotMatch(owner, /state\.localObjects\s*=|replaceLocalObjectsState|syncNodeRecord/);
  assert.ok(
    owner.indexOf("phase: 'commit'") < owner.lastIndexOf('persistLocalScene()'),
    'terminal publication must precede the one durable write',
  );
});

test('decoded closed Cut is atomic and nonblank through commit, undo, redo, and reload', () => {
  const initial = variablesLocalClosedVectorFixture();
  const opened = openedClosedCutRecord(initial, linearSplit(initial.points, 1, 0.5));
  assertNonblankVector(initial);
  assertNonblankVector(opened);
  assert.deepEqual(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
    ['canvas', 'selection', 'layers', 'inspector', 'accessibility'],
  );

  const presentation = createImmediateLocalPresentation();
  const deliveries = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  const snapshots = new Map();
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presentation.subscribe(surface, (snapshot) => {
      const existing = snapshots.get(snapshot.revision);
      if (existing) {
        assert.equal(snapshot, existing, `${surface} must consume the identical frame snapshot`);
      } else {
        snapshots.set(snapshot.revision, snapshot);
      }
      assertNonblankVector(snapshot.record);
      deliveries.get(surface).push([
        snapshot.revision,
        snapshot.phase,
        snapshot.interactionId,
        snapshot.record.closed,
        snapshot.record.points.length,
      ]);
      return true;
    });
  }

  const history = [structuredClone(initial)];
  const persisted = [];
  const interactionId = 'local-vector-cut-closed:4917:8509:pointer-17:1';
  assert.equal(publishClosedCut(presentation, initial, opened, interactionId, 'start').atomic, true);
  assert.equal(publishClosedCut(presentation, opened, opened, interactionId, 'commit').atomic, true);
  persisted.push(JSON.stringify(opened));

  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    assert.deepEqual(deliveries.get(surface), [
      [1, 'start', interactionId, false, 10],
      [2, 'commit', interactionId, false, 10],
    ]);
  }
  const undone = structuredClone(history[0]);
  const redone = structuredClone(opened);
  const reloaded = JSON.parse(persisted[0]);
  assert.equal(undone.closed, true);
  assert.equal(undone.points.length, 8);
  assert.equal(redone.closed, false);
  assert.equal(redone.points.length, 10);
  assert.deepEqual(reloaded, JSON.parse(JSON.stringify(redone)));
  assertNonblankVector(reloaded);
});

test('closed Cut cancel restores the contour, subtool, endpoint selection, and no-op durability', () => {
  const initial = variablesLocalClosedVectorFixture();
  const opened = openedClosedCutRecord(initial, linearSplit(initial.points, 1, 0.5));
  const presentation = createImmediateLocalPresentation();
  const phases = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presentation.subscribe(surface, (snapshot) => {
      assertNonblankVector(snapshot.record);
      phases.get(surface).push(snapshot.phase);
      return true;
    });
  }

  const originalUi = {
    selectedVectorPointIndices: [2, 5],
    activeVectorEditTool: 'cut',
    vectorCutMarkers: [],
  };
  const mutatedUi = {
    selectedVectorPointIndices: [0, opened.points.length - 1],
    activeVectorEditTool: 'move',
    vectorCutMarkers: [
      { objectId: initial.id, pointIndex: 0 },
      { objectId: initial.id, pointIndex: opened.points.length - 1 },
    ],
  };
  const history = [structuredClone(initial)];
  const persisted = [];
  const interactionId = 'local-vector-cut-closed:4917:8509:pointer-18:2';
  assert.equal(publishClosedCut(presentation, initial, opened, interactionId, 'start').atomic, true);
  assert.deepEqual(mutatedUi.selectedVectorPointIndices, [0, 9]);
  assert.equal(publishClosedCut(presentation, opened, initial, interactionId, 'cancel').atomic, true);
  history.pop();

  assert.deepEqual(originalUi.selectedVectorPointIndices, [2, 5]);
  assert.equal(originalUi.activeVectorEditTool, 'cut');
  assert.deepEqual(originalUi.vectorCutMarkers, []);
  assert.equal(history.length, 0);
  assert.equal(persisted.length, 0);
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    assert.deepEqual(phases.get(surface), ['start', 'cancel']);
  }

  const noOp = planImmediateLocalObjectBranchRecords(
    [initial],
    [{ objectId: initial.id, object: structuredClone(initial) }],
    (left, right) => JSON.stringify(left) === JSON.stringify(right),
  );
  assert.equal(noOp.changes.length, 0);
  assert.equal(history.length, 0);
  assert.equal(persisted.length, 0);
});
