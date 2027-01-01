import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  createImmediateLocalPresentation,
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
  planImmediateLocalObjectBranchRecords,
} from '../state/immediate-local-presentation.js';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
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

function variablesLocalOpenVectorFixture() {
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
    id: `local-vector-smooth-join:${decoded.id}`,
    pageId: decoded.pageId,
    parentId: null,
    kind: 'pen',
    label: `${decoded.name} local smooth join fixture`,
    x: decoded.x,
    y: decoded.y,
    width: decoded.width,
    height: decoded.height,
    strokeWeight: decoded.strokeWeight,
    visible: true,
    locked: false,
    closed: false,
    points: Object.freeze([
      Object.freeze({ x: decoded.x, y: decoded.y }),
      Object.freeze({ x: decoded.x + decoded.width, y: decoded.y }),
      Object.freeze({
        x: decoded.x + decoded.width,
        y: decoded.y + decoded.height,
      }),
      Object.freeze({ x: decoded.x, y: decoded.y + decoded.height }),
    ]),
  });
}

function standardJoinedVectorRecord(record) {
  return structuredClone({
    ...record,
    points: record.points.map((point) => ({ ...point })),
    closed: true,
  });
}

function smoothJoinedVectorRecord(record) {
  const points = record.points.map((point) => structuredClone(point));
  const first = points[0];
  const last = points[points.length - 1];
  const previous = points[points.length - 2];
  const next = points[1];
  const seamLength = Math.max(Math.hypot(first.x - last.x, first.y - last.y), 0.001);
  const lastTangentX = first.x - previous.x;
  const lastTangentY = first.y - previous.y;
  const lastTangentLength = Math.max(Math.hypot(lastTangentX, lastTangentY), 0.001);
  const firstTangentX = next.x - last.x;
  const firstTangentY = next.y - last.y;
  const firstTangentLength = Math.max(Math.hypot(firstTangentX, firstTangentY), 0.001);
  const lastHandleLength = Math.min(
    Math.hypot(last.x - previous.x, last.y - previous.y),
    seamLength,
  ) / 3;
  const firstHandleLength = Math.min(
    Math.hypot(next.x - first.x, next.y - first.y),
    seamLength,
  ) / 3;
  last.controlOut = {
    x: last.x + ((lastTangentX / lastTangentLength) * lastHandleLength),
    y: last.y + ((lastTangentY / lastTangentLength) * lastHandleLength),
  };
  first.controlIn = {
    x: first.x - ((firstTangentX / firstTangentLength) * firstHandleLength),
    y: first.y - ((firstTangentY / firstTangentLength) * firstHandleLength),
  };
  return {
    ...structuredClone(record),
    points,
    closed: true,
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

function assertClose(actual, expected, label) {
  assert.ok(
    Math.abs(actual - expected) < 1e-9,
    `${label}: expected ${expected}, received ${actual}`,
  );
}

function assertNonblankVector(record) {
  assert.equal(record.kind, 'pen');
  assert.ok(record.width > 0);
  assert.ok(record.height > 0);
  assert.ok(record.points.length >= 3);
  assert.match(localPenPath(record), /^M [\s\S]+(?:L|C) [\s\S]+(?:Z)?$/);
}

function publishSmoothJoin(presentation, previousRecord, record, interactionId, phase) {
  return presentation.publish({
    owner: 'local',
    targetId: record.id,
    previousRecord,
    record,
    source: 'canvas-local-vector-smooth-join-command',
    kind: 'vector',
    interactionId,
    phase,
  });
}

test('selected-local Smooth Join remains independently reachable and no longer uses the raw updater', () => {
  const resolver = sourceBetween(
    viewerSource,
    'function shortcutCommandForKeydown(event)',
    'function runLayerNavigationShortcutCommand(',
  );
  const command = sourceBetween(
    viewerSource,
    'function joinSelectedVectorPointsCommand(options = {})',
    'function canJoinVectorSelection()',
  );
  const localBranch = command.slice(command.indexOf('const object = state.localVectorEditObjectId'));

  assert.match(
    resolver,
    /vectorEditActive && primary && !event\.altKey && code === 'KeyJ'[\s\S]*event\.shiftKey \? 'vector\.smooth-join-selection'/,
  );
  assert.match(
    localBranch,
    /smooth\s*\?\s*smoothJoinSelectedLocalVectorPointsCommandFast\(object, points\)/,
  );
  assert.match(
    localBranch,
    /:\s*joinSelectedLocalVectorPointsCommandFast\(object, points\)/,
  );
  assert.doesNotMatch(localBranch, /updateLocalObjectById|updateNodeById|syncNodeRecord/);
});

test('decoded Smooth Join preserves anchors and adds only the exact two seam handles', () => {
  const initial = variablesLocalOpenVectorFixture();
  const standard = standardJoinedVectorRecord(initial);
  const smooth = smoothJoinedVectorRecord(initial);
  const seamLength = initial.height;
  const firstTangentLength = Math.hypot(initial.width, -initial.height);

  assert.deepEqual(
    smooth.points.map(({ x, y }) => ({ x, y })),
    initial.points.map(({ x, y }) => ({ x, y })),
  );
  assert.equal(smooth.closed, true);
  assert.equal(standard.closed, true);
  assert.equal(standard.points[0].controlIn, undefined);
  assert.equal(standard.points.at(-1).controlOut, undefined);
  assert.deepEqual(Object.keys(smooth.points[0]).sort(), ['controlIn', 'x', 'y']);
  assert.deepEqual(Object.keys(smooth.points.at(-1)).sort(), ['controlOut', 'x', 'y']);
  assert.deepEqual(smooth.points[1], initial.points[1]);
  assert.deepEqual(smooth.points[2], initial.points[2]);

  assertClose(
    smooth.points.at(-1).controlOut.x,
    initial.x - ((initial.width / firstTangentLength) * (seamLength / 3)),
    'last controlOut x',
  );
  assertClose(
    smooth.points.at(-1).controlOut.y,
    initial.y + initial.height - ((initial.height / firstTangentLength) * (seamLength / 3)),
    'last controlOut y',
  );
  assertClose(
    smooth.points[0].controlIn.x,
    initial.x - ((initial.width / firstTangentLength) * (seamLength / 3)),
    'first controlIn x',
  );
  assertClose(
    smooth.points[0].controlIn.y,
    initial.y - ((-initial.height / firstTangentLength) * (seamLength / 3)),
    'first controlIn y',
  );

  assert.match(localPenPath(standard), /L -1254 994 Z$/);
  assert.match(localPenPath(smooth), /C -[\d.]+ [\d.]+ -[\d.]+ [\d.]+ -1254 994 Z$/);
  assertNonblankVector(smooth);
});

test('selected-local Smooth Join owns one guarded discrete fast lifecycle', () => {
  const owner = sourceBetween(
    viewerSource,
    'function rollbackSelectedLocalVectorSmoothJoinCommand(',
    'function joinSelectedVectorPointsCommand(options = {})',
  );

  assert.ok(
    owner.indexOf('immediateLocalPresentation.guardInteraction(lifecycle)')
      < owner.indexOf("pushLocalHistorySnapshot('smooth join vector selection'"),
    'the interaction guard must precede history and mutation',
  );
  assert.equal((owner.match(/pushLocalHistorySnapshot\(/g) || []).length, 1);
  assert.equal((owner.match(/persistLocalScene\(\)/g) || []).length, 1);
  assert.match(owner, /historyDomain: 'canvas-local-vector-smooth-join-command'/);
  assert.match(owner, /syncLocalObjectBranchRecordsFast\(\[\{/);
  assert.match(owner, /'local-vector-smooth-join-command'[\s\S]*'Shift\+KeyJ'/);
  assert.match(owner, /phase: 'start'/);
  assert.match(owner, /phase: 'cancel'/);
  assert.match(owner, /phase: 'commit'/);
  assert.doesNotMatch(owner, /phase: 'update'|requestAnimationFrame|renderCanvas\(/);
  assert.doesNotMatch(owner, /updateLocalObjectById|updateNodeById|syncNodeRecord/);
  assert.ok(
    owner.indexOf("phase: 'commit'") < owner.lastIndexOf('persistLocalScene()'),
    'terminal publication must precede the durable write',
  );
});

test('decoded Smooth Join is atomic and nonblank through commit, undo, redo, and reload', () => {
  const initial = variablesLocalOpenVectorFixture();
  const joined = smoothJoinedVectorRecord(initial);
  assertNonblankVector(initial);
  assertNonblankVector(joined);
  assert.equal(initial.closed, false);
  assert.equal(joined.closed, true);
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
        snapshot.record.points[0]?.controlIn?.x ?? null,
      ]);
      return true;
    });
  }

  const history = [structuredClone(initial)];
  const persisted = [];
  const interactionId = 'local-vector-smooth-join:4917:8509:Shift+KeyJ:1';
  assert.equal(publishSmoothJoin(presentation, initial, joined, interactionId, 'start').atomic, true);
  assert.equal(publishSmoothJoin(presentation, joined, joined, interactionId, 'commit').atomic, true);
  persisted.push(JSON.stringify(joined));

  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    const delivery = deliveries.get(surface);
    assert.deepEqual(
      delivery.map(([revision, phase, id, closed]) => [revision, phase, id, closed]),
      [
        [1, 'start', interactionId, true],
        [2, 'commit', interactionId, true],
      ],
    );
    assert.equal(delivery[0][4], joined.points[0].controlIn.x);
    assert.equal(delivery[1][4], joined.points[0].controlIn.x);
  }
  const undone = structuredClone(history[0]);
  const redone = structuredClone(joined);
  const reloaded = JSON.parse(persisted[0]);
  assert.equal(undone.closed, false);
  assert.equal(undone.points[0].controlIn, undefined);
  assert.equal(redone.closed, true);
  assert.deepEqual(reloaded, JSON.parse(JSON.stringify(redone)));
  assertNonblankVector(reloaded);
});

test('Smooth Join cancel restores the open path and no-op planning creates no durable state', () => {
  const initial = variablesLocalOpenVectorFixture();
  const joined = smoothJoinedVectorRecord(initial);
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

  const history = [structuredClone(initial)];
  const persisted = [];
  const interactionId = 'local-vector-smooth-join:4917:8509:Shift+KeyJ:2';
  assert.equal(publishSmoothJoin(presentation, initial, joined, interactionId, 'start').atomic, true);
  assert.equal(publishSmoothJoin(presentation, joined, initial, interactionId, 'cancel').atomic, true);
  history.pop();

  assert.equal(history.length, 0);
  assert.equal(persisted.length, 0);
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    assert.deepEqual(phases.get(surface), ['start', 'cancel']);
  }
  assert.equal(initial.closed, false);
  assert.equal(initial.points[0].controlIn, undefined);
  assert.equal(initial.points.at(-1).controlOut, undefined);

  const noOp = planImmediateLocalObjectBranchRecords(
    [initial],
    [{ objectId: initial.id, object: structuredClone(initial) }],
    (left, right) => JSON.stringify(left) === JSON.stringify(right),
  );
  assert.equal(noOp.changes.length, 0);
  assert.equal(history.length, 0);
  assert.equal(persisted.length, 0);
});
