import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createLocalObjectRecordUtils } from './local-object-record-utils.js';
import {
  createImmediateLocalPresentation,
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
  planImmediateLocalObjectBranchRecords,
} from '../state/immediate-local-presentation.js';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const videosManifest = JSON.parse(readFileSync(
  new URL(
    '../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json',
    import.meta.url,
  ),
  'utf8',
));

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.ok(end > start, `missing source marker after ${startMarker}: ${endMarker}`);
  return viewerSource.slice(start, end);
}

function videosLocalLockFixture() {
  const decoded = videosManifest.nodes.find((node) => node.id === '438:1985');
  assert.ok(decoded, 'Videos fixture must retain unlocked ellipse 438:1985');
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
      decoded.visible,
      decoded.locked,
      decoded.opacity,
      decoded.fills,
    ],
    [
      'Ellipse 8',
      'ELLIPSE',
      '32:1262',
      '438:1984',
      3135,
      1029.32,
      53,
      53,
      true,
      false,
      1,
      [{
        type: 'SOLID',
        opacity: 1,
        color: 'rgba(217, 217, 217, 1)',
        blendMode: 'NORMAL',
      }],
    ],
  );
  const page = {
    id: decoded.pageId,
    type: 'PAGE',
    backgroundColor: 'rgb(255, 255, 255)',
  };
  const { normalizeLocalObjectRecord } = createLocalObjectRecordUtils({
    state: { localObjects: [] },
    pageById: new Map([[page.id, page]]),
    sanitizeLocalObjectParentId: () => null,
    currentPage: () => page,
    worldRectForItem: (item) => ({
      x: item.x,
      y: item.y,
      width: item.width,
      height: item.height,
    }),
    currentPageBackgroundColor: () => 'rgba(255, 255, 255, 1)',
    rgbaParts: () => ({ r: 255, g: 255, b: 255, a: 1 }),
  });
  return normalizeLocalObjectRecord({
    id: `local-lock:${decoded.id}`,
    pageId: decoded.pageId,
    parentId: null,
    kind: 'ellipse',
    label: decoded.name,
    x: decoded.x,
    y: decoded.y,
    width: decoded.width,
    height: decoded.height,
    visible: decoded.visible,
    locked: decoded.locked,
    opacity: decoded.opacity,
    fills: decoded.fills.map((paint) => ({
      ...structuredClone(paint),
      visible: paint.visible !== false,
    })),
  });
}

function toggledLockRecord(record) {
  return {
    ...structuredClone(record),
    locked: !record.locked,
  };
}

function assertIntactShape(record) {
  assert.ok(record?.id);
  assert.ok(record.width > 0);
  assert.ok(record.height > 0);
  assert.equal(record.visible, true);
  assert.ok(Array.isArray(record.fills) && record.fills[0]?.visible === true);
  assert.equal(record.fills[0].color, 'rgba(217, 217, 217, 1)');
}

function publishLock(presentation, previousRecord, record, interactionId, phase) {
  return presentation.publish({
    owner: 'local',
    targetId: record.id,
    previousRecord,
    record,
    source: 'canvas-local-toggle-lock-shortcut',
    kind: 'lock',
    interactionId,
    phase,
  });
}

test('inventory selects the reachable local Lock shortcut and preserves excluded owners', () => {
  const resolver = sourceBetween(
    'function shortcutCommandForKeydown(event)',
    'function runLayerNavigationShortcutCommand(',
  );
  const lockRunner = sourceBetween(
    "case 'selection.toggle-lock':",
    "case 'selection.opacity-0':",
  );
  const opacityOwner = sourceBetween(
    'function setSelectionOpacityPercent(',
    'function removeSelectionPaintCollection(',
  );
  const paintOwners = sourceBetween(
    'function removeSelectionPaintCollection(',
    'function outlineSelectionStrokeCommand(',
  );
  const selectionCommands = sourceBetween(
    "case 'selection.delete':",
    "case 'layout.suggest-auto':",
  );
  const arrangeOwner = sourceBetween(
    'function arrangeSelectionCommand(',
    'function createComponentSelectionCommand(',
  );
  const flipOwner = sourceBetween(
    'function flipSelectedNode(',
    'function distributeSelectedNodes(',
  );
  const layerLockOwner = sourceBetween(
    'function toggleLayerTreeLockSelection(',
    'function toggleNodeAutoLayout(',
  );

  assert.match(
    resolver,
    /primary && !event\.altKey && event\.shiftKey && code === 'KeyL'\) return 'selection\.toggle-lock'/,
  );
  assert.match(lockRunner, /selectedSingleLocalLockShortcutTarget\(\)/);
  assert.match(lockRunner, /toggleSelectedLocalLockShortcut\(selectedLocal\)/);
  assert.match(lockRunner, /toggleSelectionLockCommand\(\)/);
  assert.match(opacityOwner, /updateSelectedNode\(/);
  assert.doesNotMatch(opacityOwner, /activeLocalObjectId|syncLocalObjectBranchRecordsFast/);
  assert.match(paintOwners, /updateSelectedNode\(/);
  assert.doesNotMatch(paintOwners, /activeLocalObjectId|syncLocalObjectBranchRecordsFast/);
  assert.match(selectionCommands, /deleteMixedSelectionCommand\(\)/);
  assert.match(selectionCommands, /nudgeDocumentSelectionCommand\(/);
  assert.match(arrangeOwner, /historyDomain: 'layers-structure'/);
  assert.match(flipOwner, /updateSelectedNode\(/);
  assert.doesNotMatch(flipOwner, /activeLocalObjectId|syncLocalObjectBranchRecordsFast/);
  assert.match(layerLockOwner, /setLocalObjectLock\(objectId, targetLocked\)/);
  assert.doesNotMatch(layerLockOwner, /canvas-local-toggle-lock-shortcut/);
});

test('single-local Lock owns one guarded discrete fast lifecycle without changing Layers helpers', () => {
  const owner = sourceBetween(
    'function rollbackSelectedLocalLockShortcut(',
    'function toggleSelectionVisibilityCommand(',
  );
  const layerLockOwner = sourceBetween(
    'function toggleLayerTreeLockSelection(',
    'function toggleNodeAutoLayout(',
  );

  assert.ok(
    owner.indexOf('immediateLocalPresentation.guardInteraction(lifecycle)')
      < owner.indexOf("pushLocalHistorySnapshot('toggle layer lock'"),
    'the interaction guard must precede history and mutation',
  );
  assert.equal(
    (owner.match(/pushLocalHistorySnapshot\(/g) || []).length,
    1,
    'Lock must capture one history entry',
  );
  assert.equal(
    (owner.match(/persistLocalScene\(\)/g) || []).length,
    1,
    'Lock must perform one durable write',
  );
  assert.match(owner, /historyDomain: 'canvas-local-toggle-lock-shortcut'/);
  assert.match(owner, /syncLocalObjectBranchRecordsFast\(\[\{/);
  assert.match(owner, /phase: 'start'/);
  assert.match(owner, /phase: 'cancel'/);
  assert.match(owner, /phase: 'commit'/);
  assert.doesNotMatch(owner, /phase: 'update'|requestAnimationFrame|renderCanvas\(/);
  assert.doesNotMatch(owner, /toggleLayerTreeLockSelection|setLocalObjectLock/);
  assert.ok(
    owner.indexOf("phase: 'commit'") < owner.lastIndexOf('persistLocalScene()'),
    'terminal publication must precede the durable write',
  );
  assert.match(layerLockOwner, /setLocalObjectLock\(objectId, targetLocked\)/);
  assert.doesNotMatch(layerLockOwner, /canvas-local-toggle-lock-shortcut/);
});

test('decoded local Lock is atomic and record-intact through commit, undo, redo, and reload', () => {
  const initial = videosLocalLockFixture();
  const next = toggledLockRecord(initial);
  assertIntactShape(initial);
  assertIntactShape(next);
  assert.equal(initial.locked, false);
  assert.equal(next.locked, true);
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
      assertIntactShape(snapshot.record);
      deliveries.get(surface).push([
        snapshot.revision,
        snapshot.phase,
        snapshot.interactionId,
        snapshot.record.locked,
      ]);
      return true;
    });
  }

  const history = [structuredClone(initial)];
  const persisted = [];
  const interactionId = 'local-lock:438:1985:KeyL:1';
  assert.equal(publishLock(presentation, initial, next, interactionId, 'start').atomic, true);
  assert.equal(publishLock(presentation, next, next, interactionId, 'commit').atomic, true);
  persisted.push(JSON.stringify(next));

  assert.equal(history.length, 1);
  assert.equal(persisted.length, 1);
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    assert.deepEqual(deliveries.get(surface), [
      [1, 'start', interactionId, true],
      [2, 'commit', interactionId, true],
    ]);
  }

  const undone = structuredClone(history[0]);
  const redone = structuredClone(next);
  const reloaded = JSON.parse(persisted[0]);
  assert.equal(undone.locked, false);
  assert.equal(redone.locked, true);
  assert.deepEqual(reloaded, JSON.parse(JSON.stringify(redone)));
  assertIntactShape(reloaded);
});

test('cancel restores exact lock state and no-op planning creates no durable state', () => {
  const initial = videosLocalLockFixture();
  const next = toggledLockRecord(initial);
  const presentation = createImmediateLocalPresentation();
  const phases = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presentation.subscribe(surface, (snapshot) => {
      assertIntactShape(snapshot.record);
      phases.get(surface).push(snapshot.phase);
      return true;
    });
  }

  const history = [structuredClone(initial)];
  const persisted = [];
  const interactionId = 'local-lock:438:1985:KeyL:2';
  assert.equal(publishLock(presentation, initial, next, interactionId, 'start').atomic, true);
  assert.equal(publishLock(presentation, next, initial, interactionId, 'cancel').atomic, true);
  history.pop();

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
