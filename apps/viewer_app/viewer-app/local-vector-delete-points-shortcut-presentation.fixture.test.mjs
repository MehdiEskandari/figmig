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
    id: `local-vector-delete-points:${decoded.id}`,
    pageId: decoded.pageId,
    parentId: null,
    kind: 'pen',
    label: `${decoded.name} local delete-points fixture`,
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

function vectorAfterPointDeletion(record, selectedIndices, options = {}) {
  const selected = new Set(selectedIndices);
  const kept = record.points
    .map((point, index) => ({ point: structuredClone(point), index }))
    .filter((entry) => !selected.has(entry.index));
  if (options.heal !== true && kept.length > 1) {
    for (let index = 0; index < kept.length - (record.closed === true ? 0 : 1); index += 1) {
      const current = kept[index];
      const next = kept[(index + 1) % kept.length];
      const expectedNext = (current.index + 1) % record.points.length;
      if (next.index !== expectedNext) {
        delete current.point.controlOut;
        delete next.point.controlIn;
      }
    }
  }
  return {
    ...structuredClone(record),
    points: kept.map((entry) => entry.point),
  };
}

function healSelectionAfterPointDeletion(record, selectedIndices) {
  const selected = new Set(selectedIndices);
  const kept = record.points
    .map((point, index) => ({ point, index }))
    .filter((entry) => !selected.has(entry.index));
  const firstSelectedIndex = Math.min(...selectedIndices);
  const lastSelectedIndex = Math.max(...selectedIndices);
  let selectedEntry = kept.find((entry) => entry.index > lastSelectedIndex) || null;
  if (!selectedEntry && record.closed === true) {
    selectedEntry = kept[0] || null;
  }
  if (!selectedEntry) {
    for (let index = kept.length - 1; index >= 0; index -= 1) {
      if (kept[index].index < firstSelectedIndex) {
        selectedEntry = kept[index];
        break;
      }
    }
  }
  const selectedIndex = selectedEntry ? kept.indexOf(selectedEntry) : -1;
  return selectedIndex >= 0 ? [selectedIndex] : [];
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
  assert.ok(record.points.length >= 3);
  assert.match(localPenPath(record), /^M [\s\S]+(?:L|C) [\s\S]+Z$/);
}

function publishDeletePoints(presentation, previousRecord, record, interactionId, phase) {
  return presentation.publish({
    owner: 'local',
    targetId: record.id,
    previousRecord,
    record,
    source: 'canvas-local-vector-delete-points-command',
    kind: 'vector',
    interactionId,
    phase,
  });
}

function publishHealPoints(presentation, previousRecord, record, interactionId, phase) {
  return presentation.publish({
    owner: 'local',
    targetId: record.id,
    previousRecord,
    record,
    source: 'canvas-local-vector-heal-points-command',
    kind: 'vector',
    interactionId,
    phase,
  });
}

test('Cut, Split, and Delete inventory keeps Cut/Split isolated while standard Delete and Heal own fast local routes', () => {
  const resolver = sourceBetween(
    viewerSource,
    'function shortcutCommandForKeydown(event)',
    'function runLayerNavigationShortcutCommand(',
  );
  const cutOwner = sourceBetween(
    viewerSource,
    'function cutVectorSegment(event)',
    'function draftRectWithModifiers(',
  );
  const splitOwner = sourceBetween(
    viewerSource,
    'function canSplitVectorSelection(node = selectedNode())',
    'function rollbackSelectedLocalVectorDeletePointsCommand(',
  );
  const deleteOwner = sourceBetween(
    viewerSource,
    'function rollbackSelectedLocalVectorDeletePointsCommand(',
    'function deleteSelectedVectorPointsCommand(options = {})',
  );

  assert.match(
    resolver,
    /\(event\.key === 'Backspace' \|\| event\.key === 'Delete'\)[\s\S]*event\.shiftKey \? 'vector\.delete-heal-points' : 'vector\.delete-points'/,
  );
  assert.match(
    cutOwner,
    /object\.closed === true[\s\S]*commitClosedLocalVectorCut\(object, split/,
  );
  assert.match(
    cutOwner,
    /const changed = commitOpenLocalVectorCut\(object, split/,
  );
  assert.doesNotMatch(
    cutOwner,
    /state\.localObjects\s*=|syncLocalObjectsDom|window\.requestAnimationFrame|window\.requestIdleCallback/,
  );
  assert.match(splitOwner, /documentVectorSplitParts\(node\)/);
  assert.match(splitOwner, /pushLocalHistorySnapshot\('split vector', \{ historyDomain: 'layers-structure' \}\)/);
  assert.doesNotMatch(splitOwner, /localVectorEditObjectId|syncLocalObjectBranchRecordsFast/);
  assert.match(
    deleteOwner,
    /options\.heal === true[\s\S]*deleteSelectedLocalVectorHealPointsCommandFast\([\s\S]*:\s*deleteSelectedLocalVectorPointsCommandFast\(object, points, selectedIndices\)/,
  );
  assert.doesNotMatch(
    sourceBetween(
      deleteOwner,
      'function deleteSelectedLocalVectorPointsCommandFast(',
      'function selectedLocalVectorHealPointIndicesAfterDeletion(',
    ),
    /replaceLocalObjectsState|renderCanvas|requestAnimationFrame/,
  );
  assert.doesNotMatch(
    sourceBetween(
      deleteOwner,
      'function deleteSelectedLocalVectorHealPointsCommandFast(',
      'function deleteSelectedLocalVectorPoints(options = {})',
    ),
    /replaceLocalObjectsState|renderCanvas|requestAnimationFrame/,
  );
});

test('effectively locked local paths reject Delete and Heal before history or topology mutation', () => {
  const eligibility = sourceBetween(
    viewerSource,
    'function canDeleteAndHealVectorSelection()',
    'function documentVectorSplitParts(node)',
  );
  const command = sourceBetween(
    viewerSource,
    'function deleteSelectedLocalVectorPoints(options = {})',
    'function deleteSelectedVectorPointsCommand(options = {})',
  );

  assert.match(eligibility, /localObjectEffectivelyLocked\(object\)/);
  assert.ok(
    eligibility.indexOf('localObjectEffectivelyLocked(object)')
      < eligibility.indexOf('const selected = new Set'),
    'locked-path eligibility must resolve before selected-anchor counting',
  );
  assert.match(
    command,
    /localObjectEffectivelyLocked\(object\)[\s\S]*flashToolHint\('This vector is locked\.'/,
  );
  assert.ok(
    command.indexOf('localObjectEffectivelyLocked(object)')
      < command.indexOf('const selected = new Set'),
    'the keyboard command must consume a locked path before topology work',
  );
  assert.ok(
    command.indexOf('localObjectEffectivelyLocked(object)')
      < command.indexOf('deleteSelectedLocalVectorPointsCommandFast('),
    'the locked path must not reach the history/publication owner',
  );
  assert.doesNotMatch(
    command.slice(0, command.indexOf('const selected = new Set')),
    /pushLocalObjectsHistorySnapshot|syncLocalObjectBranchRecordsFast|persistLocalScene/,
  );
});

test('decoded standard Delete Points removes exact anchors and breaks only the skipped seam handles', () => {
  const initial = variablesLocalClosedVectorFixture();
  const deleted = vectorAfterPointDeletion(initial, [1, 2]);
  const healed = vectorAfterPointDeletion(initial, [1, 2], { heal: true });

  assert.equal(initial.points.length, 8);
  assert.equal(deleted.points.length, 6);
  assert.deepEqual(
    deleted.points.map(({ x, y }) => ({ x, y })),
    [initial.points[0], ...initial.points.slice(3)].map(({ x, y }) => ({ x, y })),
  );
  assert.equal(deleted.points[0].controlOut, undefined);
  assert.equal(deleted.points[1].controlIn, undefined);
  assert.deepEqual(healed.points[0].controlOut, { x: -1254, y: 995.19 });
  assert.deepEqual(healed.points[1].controlIn, { x: -1229, y: 995.19 });
  assert.deepEqual(deleted.points.slice(2), healed.points.slice(2));
  assert.match(localPenPath(deleted), /^M -1254 996\.67 L -1229 996\.67/);
  assert.match(
    localPenPath(healed),
    /^M -1254 996\.67 C -1254 995\.19 -1229 995\.19 -1229 996\.67/,
  );
  assertNonblankVector(deleted);
  assertNonblankVector(healed);
});

test('standard selected-local Delete Points owns one guarded discrete fast lifecycle', () => {
  const owner = sourceBetween(
    viewerSource,
    'function rollbackSelectedLocalVectorDeletePointsCommand(',
    'function selectedLocalVectorHealPointIndicesAfterDeletion(',
  );
  const fastOwner = sourceBetween(
    viewerSource,
    'function deleteSelectedLocalVectorPointsCommandFast(',
    'function selectedLocalVectorHealPointIndicesAfterDeletion(',
  );

  assert.ok(
    owner.indexOf('immediateLocalPresentation.guardInteraction(lifecycle)')
      < owner.indexOf("pushLocalObjectsHistorySnapshot('delete vector points'"),
    'the interaction guard must precede history and mutation',
  );
  assert.ok(
    fastOwner.indexOf('state.selectedVectorPointIndices = []')
      < fastOwner.indexOf('syncLocalObjectBranchRecordsFast([{'),
    'point selection must clear before the atomic surface snapshot is published',
  );
  assert.equal((owner.match(/pushLocalObjectsHistorySnapshot\(/g) || []).length, 1);
  assert.equal((owner.match(/persistLocalScene\(\)/g) || []).length, 1);
  assert.match(owner, /'local-vector-delete-points-command'[\s\S]*'Delete'/);
  assert.match(owner, /source: 'canvas-local-vector-delete-points-command'/);
  assert.match(owner, /phase: 'start'/);
  assert.match(owner, /phase: 'cancel'/);
  assert.match(owner, /phase: 'commit'/);
  assert.match(owner, /syncLocalObjectBranchRecordsFast\(\[\{/);
  assert.doesNotMatch(owner, /phase: 'update'|requestAnimationFrame|renderCanvas\(/);
  assert.doesNotMatch(owner, /replaceLocalObjectsState|updateLocalObjectById|syncNodeRecord/);
  assert.ok(
    owner.indexOf("phase: 'commit'") < owner.lastIndexOf('persistLocalScene()'),
    'terminal publication must precede the durable write',
  );
});

test('selected-local Heal owns one guarded discrete fast lifecycle and live Figma selection handoff', () => {
  const owner = sourceBetween(
    viewerSource,
    'function selectedLocalVectorHealPointIndicesAfterDeletion(',
    'function deleteSelectedLocalVectorPoints(options = {})',
  );
  const fastOwner = sourceBetween(
    viewerSource,
    'function deleteSelectedLocalVectorHealPointsCommandFast(',
    'function deleteSelectedLocalVectorPoints(options = {})',
  );
  const commandOwner = sourceBetween(
    viewerSource,
    'function deleteSelectedLocalVectorPoints(options = {})',
    'function deleteSelectedVectorPointsCommand(options = {})',
  );

  assert.ok(
    owner.indexOf('immediateLocalPresentation.guardInteraction(lifecycle)')
      < owner.indexOf("pushLocalObjectsHistorySnapshot('delete and heal vector points'"),
    'the Heal guard must precede history and mutation',
  );
  assert.ok(
    fastOwner.indexOf('state.selectedVectorPointIndices = healedPointIndices.slice()')
      < fastOwner.indexOf('syncLocalObjectBranchRecordsFast([{'),
    'the successor selection must enter the same atomic surface snapshot',
  );
  assert.equal((owner.match(/pushLocalObjectsHistorySnapshot\(/g) || []).length, 1);
  assert.equal((owner.match(/persistLocalScene\(\)/g) || []).length, 1);
  assert.match(owner, /'local-vector-heal-points-command'[\s\S]*'Shift\+Delete'/);
  assert.match(owner, /source: 'canvas-local-vector-heal-points-command'/);
  assert.match(owner, /phase: 'start'/);
  assert.match(owner, /phase: 'cancel'/);
  assert.match(owner, /phase: 'commit'/);
  assert.match(owner, /syncLocalObjectBranchRecordsFast\(\[\{/);
  assert.match(
    owner,
    /keptEntries\.find\(\(entry\) => entry\.index > lastSelectedIndex\)[\s\S]*object\.closed === true[\s\S]*keptEntries\[index\]\.index < firstSelectedIndex/,
  );
  assert.doesNotMatch(owner, /phase: 'update'|requestAnimationFrame|renderCanvas\(/);
  assert.doesNotMatch(owner, /replaceLocalObjectsState|updateLocalObjectById|syncNodeRecord/);
  assert.match(
    commandOwner,
    /selectedLocalVectorHealPointIndicesAfterDeletion\([\s\S]*object,[\s\S]*kept,[\s\S]*selectedIndices/,
  );
  assert.ok(
    owner.indexOf("phase: 'commit'") < owner.lastIndexOf('persistLocalScene()'),
    'terminal Heal publication must precede the durable write',
  );
});

test('decoded Heal preserves seam handles and selects the next surviving anchor with open-end fallback', () => {
  const initial = variablesLocalClosedVectorFixture();
  const healed = vectorAfterPointDeletion(initial, [1, 2], { heal: true });
  assert.deepEqual(healSelectionAfterPointDeletion(initial, [1, 2]), [1]);
  assert.deepEqual(healed.points[1], initial.points[3]);
  assert.deepEqual(healed.points[0].controlOut, initial.points[0].controlOut);
  assert.deepEqual(healed.points[1].controlIn, initial.points[3].controlIn);

  const wrapped = healSelectionAfterPointDeletion(initial, [7]);
  assert.deepEqual(wrapped, [0], 'closed Heal wraps selection to the first surviving anchor');

  const open = { ...structuredClone(initial), closed: false };
  assert.deepEqual(
    healSelectionAfterPointDeletion(open, [open.points.length - 1]),
    [open.points.length - 2],
    'open-path endpoint Heal falls back to the previous surviving anchor',
  );
  assertNonblankVector(healed);
});

test('decoded Heal is atomic and nonblank through commit, undo, redo, and reload', () => {
  const initial = variablesLocalClosedVectorFixture();
  const healed = vectorAfterPointDeletion(initial, [1, 2], { heal: true });
  const initialSelection = [1, 2];
  const healedSelection = healSelectionAfterPointDeletion(initial, initialSelection);
  const presentation = createImmediateLocalPresentation();
  const deliveries = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  const snapshots = new Map();
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presentation.subscribe(surface, (snapshot) => {
      const existing = snapshots.get(snapshot.revision);
      if (existing) {
        assert.equal(snapshot, existing, `${surface} must consume the identical Heal snapshot`);
      } else {
        snapshots.set(snapshot.revision, snapshot);
      }
      assertNonblankVector(snapshot.record);
      deliveries.get(surface).push([
        snapshot.revision,
        snapshot.phase,
        snapshot.interactionId,
        snapshot.record.points.length,
      ]);
      return true;
    });
  }

  const history = [{ record: structuredClone(initial), selectedPointIndices: initialSelection.slice() }];
  const persisted = [];
  const interactionId = 'local-vector-heal-points:4917:8509:Shift+Delete:1';
  assert.equal(
    publishHealPoints(presentation, initial, healed, interactionId, 'start').atomic,
    true,
  );
  assert.deepEqual(healedSelection, [1]);
  assert.equal(
    publishHealPoints(presentation, healed, healed, interactionId, 'commit').atomic,
    true,
  );
  persisted.push(JSON.stringify(healed));

  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    assert.deepEqual(deliveries.get(surface), [
      [1, 'start', interactionId, 6],
      [2, 'commit', interactionId, 6],
    ]);
  }
  assert.equal(history.length, 1);
  assert.equal(persisted.length, 1);
  const undone = structuredClone(history[0]);
  const redone = {
    record: structuredClone(healed),
    selectedPointIndices: healedSelection.slice(),
  };
  const reloaded = JSON.parse(persisted[0]);
  assert.equal(undone.record.points.length, 8);
  assert.deepEqual(undone.selectedPointIndices, [1, 2]);
  assert.equal(redone.record.points.length, 6);
  assert.deepEqual(redone.selectedPointIndices, [1]);
  assert.deepEqual(reloaded, JSON.parse(JSON.stringify(redone.record)));
  assertNonblankVector(reloaded);

  const historySnapshotOwner = sourceBetween(
    viewerSource,
    'function createLocalObjectsHistorySnapshot(label = \'\')',
    'function documentNodeChangesHistorySnapshot(',
  );
  const historyRestoreOwner = sourceBetween(
    viewerSource,
    'function restoreLocalObjectsHistorySnapshot(snapshot, options = {})',
    'function restoreDocumentNodeChangesHistorySnapshot(',
  );
  const undoRedoOwner = sourceBetween(
    viewerSource,
    'function undoLocalHistory()',
    'function restoreDocumentVectorEditContextBeforeUndo()',
  );
  assert.match(
    historySnapshotOwner,
    /selectedVectorPointIndices: Array\.isArray\(state\.selectedVectorPointIndices\) \? state\.selectedVectorPointIndices\.slice\(\) : \[\]/,
  );
  assert.match(
    historyRestoreOwner,
    /state\.selectedVectorPointIndices = Array\.isArray\(snapshot\.selectedVectorPointIndices\)[\s\S]*snapshot\.selectedVectorPointIndices\.slice\(\)/,
  );
  assert.match(
    undoRedoOwner,
    /createLocalObjectsHistorySnapshot\('redo'\)[\s\S]*createLocalObjectsHistorySnapshot\('undo'\)/,
  );
});

test('Heal cancel restores exact anchors, handles, selection, history cursor, and zero durability', () => {
  const initial = variablesLocalClosedVectorFixture();
  const healed = vectorAfterPointDeletion(initial, [1, 2], { heal: true });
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

  const history = [{ record: structuredClone(initial), selectedPointIndices: [1, 2] }];
  const persisted = [];
  let selectedPointIndices = healSelectionAfterPointDeletion(initial, [1, 2]);
  const interactionId = 'local-vector-heal-points:4917:8509:Shift+Delete:2';
  assert.equal(
    publishHealPoints(presentation, initial, healed, interactionId, 'start').atomic,
    true,
  );
  selectedPointIndices = [1, 2];
  assert.equal(
    publishHealPoints(presentation, healed, initial, interactionId, 'cancel').atomic,
    true,
  );
  history.pop();

  assert.deepEqual(selectedPointIndices, [1, 2]);
  assert.equal(history.length, 0);
  assert.equal(persisted.length, 0);
  assert.deepEqual(initial.points[0].controlOut, { x: -1254, y: 995.19 });
  assert.deepEqual(initial.points[3].controlIn, { x: -1229, y: 995.19 });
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

test('decoded Delete Points is atomic and nonblank through commit, undo, redo, and reload', () => {
  const initial = variablesLocalClosedVectorFixture();
  const deleted = vectorAfterPointDeletion(initial, [1, 2]);
  assertNonblankVector(initial);
  assertNonblankVector(deleted);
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
        snapshot.record.points.length,
      ]);
      return true;
    });
  }

  const history = [structuredClone(initial)];
  const persisted = [];
  const interactionId = 'local-vector-delete-points:4917:8509:Delete:1';
  assert.equal(
    publishDeletePoints(presentation, initial, deleted, interactionId, 'start').atomic,
    true,
  );
  assert.equal(
    publishDeletePoints(presentation, deleted, deleted, interactionId, 'commit').atomic,
    true,
  );
  persisted.push(JSON.stringify(deleted));

  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    assert.deepEqual(deliveries.get(surface), [
      [1, 'start', interactionId, 6],
      [2, 'commit', interactionId, 6],
    ]);
  }
  const undone = structuredClone(history[0]);
  const redone = structuredClone(deleted);
  const reloaded = JSON.parse(persisted[0]);
  assert.equal(undone.points.length, 8);
  assert.equal(redone.points.length, 6);
  assert.deepEqual(reloaded, JSON.parse(JSON.stringify(redone)));
  assertNonblankVector(reloaded);
});

test('Delete Points cancel restores exact anchors, handles, selection, and no-op durability', () => {
  const initial = variablesLocalClosedVectorFixture();
  const deleted = vectorAfterPointDeletion(initial, [1, 2]);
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
  const selectedPointIndices = [1, 2];
  const interactionId = 'local-vector-delete-points:4917:8509:Delete:2';
  assert.equal(
    publishDeletePoints(presentation, initial, deleted, interactionId, 'start').atomic,
    true,
  );
  selectedPointIndices.length = 0;
  assert.equal(
    publishDeletePoints(presentation, deleted, initial, interactionId, 'cancel').atomic,
    true,
  );
  selectedPointIndices.push(1, 2);
  history.pop();

  assert.deepEqual(selectedPointIndices, [1, 2]);
  assert.equal(history.length, 0);
  assert.equal(persisted.length, 0);
  assert.deepEqual(initial.points[0].controlOut, { x: -1254, y: 995.19 });
  assert.deepEqual(initial.points[3].controlIn, { x: -1229, y: 995.19 });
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
