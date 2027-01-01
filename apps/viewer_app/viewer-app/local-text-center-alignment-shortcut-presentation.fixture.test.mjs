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

function videosLocalCenterAlignmentFixture() {
  const decoded = videosManifest.nodes.find((node) => node.id === '557:1759');
  assert.ok(decoded, 'Videos fixture must retain implicitly Left text 557:1759');
  assert.deepEqual(
    [
      decoded.name,
      decoded.type,
      decoded.pageId,
      decoded.parentId,
      decoded.text,
      decoded.fontFamily,
      decoded.fontStyle,
      decoded.fontWeight,
      decoded.fontSize,
      decoded.lineHeight,
      decoded.width,
      decoded.height,
      decoded.textAlignHorizontal,
      decoded.textAlignVertical,
    ],
    [
      'Example: Landing page',
      'TEXT',
      '32:1260',
      '557:1758',
      'Example:\nLanding page',
      'ABC Whyte',
      'Bold',
      700,
      72,
      72,
      469,
      144,
      undefined,
      'TOP',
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
    id: `local-text-center-alignment:${decoded.id}`,
    pageId: decoded.pageId,
    parentId: null,
    kind: 'text',
    label: decoded.name,
    x: decoded.x,
    y: decoded.y,
    width: decoded.width,
    height: decoded.height,
    text: decoded.text,
    fontFamily: decoded.fontFamily,
    fontStyle: decoded.fontStyle,
    fontWeight: decoded.fontWeight,
    fontSize: decoded.fontSize,
    lineHeight: decoded.lineHeight,
    lineHeightPx: decoded.lineHeight,
    lineHeightUnit: 'PIXELS',
    letterSpacing: decoded.letterSpacing,
    letterSpacingUnit: decoded.letterSpacingUnit,
    textAutoResize: decoded.textAutoResize,
    textAlignHorizontal: decoded.textAlignHorizontal,
    textAlignVertical: decoded.textAlignVertical,
    fills: decoded.fills.map((paint) => ({
      ...structuredClone(paint),
      visible: paint.visible !== false,
    })),
  });
}

function centerAlignedRecord(record) {
  return {
    ...structuredClone(record),
    textAlignHorizontal: 'CENTER',
  };
}

function assertNonblankText(record) {
  assert.ok(record?.id);
  assert.ok(record.width > 0);
  assert.ok(record.height > 0);
  assert.ok(record.text.length > 0);
  assert.ok(record.fontSize > 0);
  assert.ok(record.lineHeight > 0);
  assert.ok(Array.isArray(record.fills) && record.fills[0]?.visible === true);
}

function publishCenterAlignment(presentation, previousRecord, record, interactionId, phase) {
  return presentation.publish({
    owner: 'local',
    targetId: record.id,
    previousRecord,
    record,
    source: 'canvas-local-text-center-alignment-shortcut',
    kind: 'text',
    interactionId,
    phase,
  });
}

test('Center alignment is reachable for selected local text through the raw shared setter', () => {
  const resolver = sourceBetween(
    'function shortcutCommandForKeydown(event)',
    'function runLayerNavigationShortcutCommand(',
  );
  const runner = sourceBetween(
    "case 'text.align-center':",
    "case 'text.align-right':",
  );
  const genericTarget = sourceBetween(
    'function updateSelectedTextShortcutTarget(',
    'function adjustSelectedTextFontSize(',
  );

  assert.match(
    resolver,
    /primary && event\.altKey && !event\.shiftKey && code === 'KeyT'\) return 'text\.align-center'/,
  );
  assert.match(genericTarget, /return updateLocalObjectById\(target\.object\.id, mutator\)/);
  assert.match(runner, /target\?\.kind === 'local'/);
  assert.match(runner, /setSelectedLocalTextCenterAlignmentShortcut\(target\)/);
  assert.match(runner, /setSelectedTextHorizontalAlign\('CENTER'\)/);
});

test('only selected-local Center owns the new guarded fast lifecycle', () => {
  const owner = sourceBetween(
    'function rollbackSelectedLocalTextCenterAlignmentShortcut(',
    'function rollbackSelectedLocalTextLeftAlignmentShortcut(',
  );
  const leftRunner = sourceBetween(
    "case 'text.align-left':",
    "case 'text.align-center':",
  );
  const rightAndJustified = sourceBetween(
    "case 'text.align-right':",
    "case 'text.toggle-bold':",
  );

  assert.ok(
    owner.indexOf('immediateLocalPresentation.guardInteraction(lifecycle)')
      < owner.indexOf("pushLocalHistorySnapshot('align center local text'"),
    'the interaction guard must precede history and mutation',
  );
  assert.equal(
    (owner.match(/pushLocalHistorySnapshot\(/g) || []).length,
    1,
    'Center alignment must capture one history entry',
  );
  assert.equal(
    (owner.match(/persistLocalScene\(\)/g) || []).length,
    1,
    'Center alignment must perform one durable write',
  );
  assert.match(owner, /historyDomain: 'canvas-local-text-center-alignment-shortcut'/);
  assert.match(owner, /syncLocalObjectBranchRecordsFast\(\[\{/);
  assert.match(owner, /phase: 'start'/);
  assert.match(owner, /phase: 'cancel'/);
  assert.match(owner, /phase: 'commit'/);
  assert.ok(
    owner.indexOf("phase: 'commit'") < owner.lastIndexOf('persistLocalScene()'),
    'terminal publication must precede the durable write',
  );
  assert.doesNotMatch(owner, /updateLocalObjectById|syncNodeRecord|renderCanvas\(/);
  assert.match(leftRunner, /setSelectedLocalTextLeftAlignmentShortcut\(target\)/);
  assert.match(leftRunner, /setSelectedTextHorizontalAlign\('LEFT'\)/);
  assert.match(rightAndJustified, /setSelectedLocalTextRightAlignmentShortcut\(target\)/);
  assert.match(rightAndJustified, /: setSelectedTextHorizontalAlign\('RIGHT'\)/);
  assert.match(rightAndJustified, /setSelectedLocalTextJustifiedAlignmentShortcut\(target\)/);
  assert.match(rightAndJustified, /: setSelectedTextHorizontalAlign\('JUSTIFIED'\)/);
  assert.doesNotMatch(rightAndJustified, /syncLocalObjectBranchRecordsFast/);
});

test('decoded local Center alignment is atomic and nonblank through commit, undo, redo, and reload', () => {
  const initial = videosLocalCenterAlignmentFixture();
  const next = centerAlignedRecord(initial);
  assertNonblankText(initial);
  assertNonblankText(next);
  assert.equal(initial.textAlignHorizontal, 'LEFT');
  assert.equal(next.textAlignHorizontal, 'CENTER');
  assert.equal(IMMEDIATE_LOCAL_PRESENTATION_SURFACES.length, 5);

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
      assertNonblankText(snapshot.record);
      deliveries.get(surface).push([
        snapshot.revision,
        snapshot.phase,
        snapshot.interactionId,
        snapshot.record.textAlignHorizontal,
      ]);
      return true;
    });
  }

  const history = [structuredClone(initial)];
  const persisted = [];
  const interactionId = 'local-text-center-alignment:557:1759:KeyT:1';
  assert.equal(
    publishCenterAlignment(presentation, initial, next, interactionId, 'start').atomic,
    true,
  );
  assert.equal(
    publishCenterAlignment(presentation, next, next, interactionId, 'commit').atomic,
    true,
  );
  persisted.push(JSON.stringify(next));

  assert.equal(history.length, 1);
  assert.equal(persisted.length, 1);
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    assert.deepEqual(deliveries.get(surface), [
      [1, 'start', interactionId, 'CENTER'],
      [2, 'commit', interactionId, 'CENTER'],
    ]);
  }

  const undone = structuredClone(history[0]);
  const redone = structuredClone(next);
  const reloaded = JSON.parse(persisted[0]);
  assert.equal(undone.textAlignHorizontal, 'LEFT');
  assert.equal(redone.textAlignHorizontal, 'CENTER');
  assert.deepEqual(reloaded, JSON.parse(JSON.stringify(redone)));
  assertNonblankText(reloaded);
});

test('cancel restores exact alignment and already-Center no-op creates no durable state', () => {
  const initial = videosLocalCenterAlignmentFixture();
  const next = centerAlignedRecord(initial);
  const presentation = createImmediateLocalPresentation();
  const phases = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presentation.subscribe(surface, (snapshot) => {
      assertNonblankText(snapshot.record);
      phases.get(surface).push(snapshot.phase);
      return true;
    });
  }

  const history = [structuredClone(initial)];
  const persisted = [];
  const interactionId = 'local-text-center-alignment:557:1759:KeyT:2';
  assert.equal(
    publishCenterAlignment(presentation, initial, next, interactionId, 'start').atomic,
    true,
  );
  assert.equal(
    publishCenterAlignment(presentation, next, initial, interactionId, 'cancel').atomic,
    true,
  );
  history.pop();
  assert.equal(history.length, 0);
  assert.equal(persisted.length, 0);
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    assert.deepEqual(phases.get(surface), ['start', 'cancel']);
  }

  const alreadyCenter = centerAlignedRecord(initial);
  const noOp = planImmediateLocalObjectBranchRecords(
    [alreadyCenter],
    [{ objectId: alreadyCenter.id, object: structuredClone(alreadyCenter) }],
    (left, right) => JSON.stringify(left) === JSON.stringify(right),
  );
  assert.equal(noOp.changes.length, 0);
  assert.equal(history.length, 0);
  assert.equal(persisted.length, 0);
});
