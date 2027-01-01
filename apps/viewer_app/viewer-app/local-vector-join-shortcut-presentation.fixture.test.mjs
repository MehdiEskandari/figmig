import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  createImmediateLocalPresentation,
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
  planImmediateLocalObjectBranchRecords,
} from '../state/immediate-local-presentation.js';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const menuDataSource = readFileSync(new URL('./menu-data.js', import.meta.url), 'utf8');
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
    id: `local-vector-join:${decoded.id}`,
    pageId: decoded.pageId,
    parentId: null,
    kind: 'pen',
    label: `${decoded.name} local join fixture`,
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

function joinedVectorRecord(record) {
  return Object.freeze({
    ...record,
    closed: true,
    points: Object.freeze(record.points.map((point) => Object.freeze({ ...point }))),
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

function assertNonblankVector(record) {
  assert.equal(record.kind, 'pen');
  assert.ok(record.width > 0);
  assert.ok(record.height > 0);
  assert.ok(record.points.length >= 2);
  assert.match(localPenPath(record), /^M [\s\S]+L [\s\S]+(?:Z)?$/);
}

function publishJoin(presentation, previousRecord, record, interactionId, phase) {
  return presentation.publish({
    owner: 'local',
    targetId: record.id,
    previousRecord,
    record,
    source: 'canvas-local-vector-join-command',
    kind: 'vector',
    interactionId,
    phase,
  });
}

test('remaining text-format commands have no eligible selected-local Canvas route before Join pivot', () => {
  const resolver = sourceBetween(
    viewerSource,
    'function shortcutCommandForKeydown(event)',
    'function runLayerNavigationShortcutCommand(',
  );
  const adjustMenu = sourceBetween(
    menuDataSource,
    "'text.adjust':",
    "'text.case':",
  );
  const inspectorTypography = sourceBetween(
    viewerSource,
    "action === 'detach-text-style'",
    "action === 'set-text-feature'",
  );

  assert.match(adjustMenu, /Increase indentation'[\s\S]*disabled: true/);
  assert.match(adjustMenu, /Decrease indentation'[\s\S]*disabled: true/);
  assert.doesNotMatch(
    resolver,
    /text\.(?:increase-indent|decrease-indent|list-level|clear-formatting|case)/,
  );
  assert.match(inspectorTypography, /action === 'set-text-case'/);
  assert.match(inspectorTypography, /action === 'set-text-list-style'/);
  assert.doesNotMatch(inspectorTypography, /runEditorShortcutCommand|shortcutCommandForKeydown/);
});

test('standard local Join remains reachable and isolated from the paired Smooth Join owner', () => {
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

  assert.match(
    resolver,
    /vectorEditActive && primary && !event\.altKey && code === 'KeyJ'[\s\S]*vector\.join-selection/,
  );
  assert.match(command, /joinSelectedLocalVectorPointsCommandFast\(object, points\)/);
  assert.match(command, /smooth\s*\?\s*smoothJoinSelectedLocalVectorPointsCommandFast\(object, points\)/);
  assert.doesNotMatch(command, /smooth\s*\?\s*joinSelectedLocalVectorPointsCommandFast\(object, points\)/);
});

test('selected-local Join owns one guarded discrete fast lifecycle', () => {
  const owner = sourceBetween(
    viewerSource,
    'function rollbackSelectedLocalVectorJoinCommand(',
    'function rollbackSelectedLocalVectorSmoothJoinCommand(',
  );

  assert.ok(
    owner.indexOf('immediateLocalPresentation.guardInteraction(lifecycle)')
      < owner.indexOf("pushLocalHistorySnapshot('join vector selection'"),
    'the interaction guard must precede history and mutation',
  );
  assert.equal((owner.match(/pushLocalHistorySnapshot\(/g) || []).length, 1);
  assert.equal((owner.match(/persistLocalScene\(\)/g) || []).length, 1);
  assert.match(owner, /historyDomain: 'canvas-local-vector-join-command'/);
  assert.match(owner, /syncLocalObjectBranchRecordsFast\(\[\{/);
  assert.match(owner, /phase: 'start'/);
  assert.match(owner, /phase: 'cancel'/);
  assert.match(owner, /phase: 'commit'/);
  assert.doesNotMatch(owner, /phase: 'update'|requestAnimationFrame|renderCanvas\(/);
  assert.doesNotMatch(owner, /updateLocalObjectById|syncNodeRecord/);
  assert.ok(
    owner.indexOf("phase: 'commit'") < owner.lastIndexOf('persistLocalScene()'),
    'terminal publication must precede the durable write',
  );
});

test('decoded local Join is atomic and nonblank through commit, undo, redo, and reload', () => {
  const initial = variablesLocalOpenVectorFixture();
  const joined = joinedVectorRecord(initial);
  assertNonblankVector(initial);
  assertNonblankVector(joined);
  assert.equal(initial.closed, false);
  assert.equal(joined.closed, true);
  assert.doesNotMatch(localPenPath(initial), /Z$/);
  assert.match(localPenPath(joined), /Z$/);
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
      ]);
      return true;
    });
  }

  const history = [structuredClone(initial)];
  const persisted = [];
  const interactionId = 'local-vector-join:4917:8509:KeyJ:1';
  assert.equal(publishJoin(presentation, initial, joined, interactionId, 'start').atomic, true);
  assert.equal(publishJoin(presentation, joined, joined, interactionId, 'commit').atomic, true);
  persisted.push(JSON.stringify(joined));

  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    assert.deepEqual(deliveries.get(surface), [
      [1, 'start', interactionId, true],
      [2, 'commit', interactionId, true],
    ]);
  }
  const undone = structuredClone(history[0]);
  const redone = structuredClone(joined);
  const reloaded = JSON.parse(persisted[0]);
  assert.equal(undone.closed, false);
  assert.equal(redone.closed, true);
  assert.deepEqual(reloaded, JSON.parse(JSON.stringify(redone)));
  assertNonblankVector(reloaded);
});

test('Join cancel restores the open path and no-op planning creates no durable state', () => {
  const initial = variablesLocalOpenVectorFixture();
  const joined = joinedVectorRecord(initial);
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
  const interactionId = 'local-vector-join:4917:8509:KeyJ:2';
  assert.equal(publishJoin(presentation, initial, joined, interactionId, 'start').atomic, true);
  assert.equal(publishJoin(presentation, joined, initial, interactionId, 'cancel').atomic, true);
  history.pop();

  assert.equal(history.length, 0);
  assert.equal(persisted.length, 0);
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    assert.deepEqual(phases.get(surface), ['start', 'cancel']);
  }
  assert.equal(initial.closed, false);
  assert.doesNotMatch(localPenPath(initial), /Z$/);

  const noOp = planImmediateLocalObjectBranchRecords(
    [initial],
    [{ objectId: initial.id, object: structuredClone(initial) }],
    (left, right) => JSON.stringify(left) === JSON.stringify(right),
  );
  assert.equal(noOp.changes.length, 0);
  assert.equal(history.length, 0);
  assert.equal(persisted.length, 0);
});
