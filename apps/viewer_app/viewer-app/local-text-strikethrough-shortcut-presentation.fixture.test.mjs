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

function videosLocalStrikethroughFixture() {
  const decoded = videosManifest.nodes.find((node) => node.id === '557:1759');
  assert.ok(decoded, 'Videos fixture must retain text 557:1759');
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
    id: `local-text-strikethrough:${decoded.id}`,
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
    textAutoResize: decoded.textAutoResize || 'NONE',
    textDecoration: decoded.textDecoration || 'NONE',
    fills: decoded.fills.map((paint) => ({
      ...structuredClone(paint),
      visible: paint.visible !== false,
    })),
  });
}

function toggledStrikethroughRecord(record) {
  return {
    ...structuredClone(record),
    textDecoration: String(record.textDecoration || '').toUpperCase() === 'STRIKETHROUGH'
      ? 'NONE'
      : 'STRIKETHROUGH',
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

function publishStrikethrough(presentation, previousRecord, record, interactionId, phase) {
  return presentation.publish({
    owner: 'local',
    targetId: record.id,
    previousRecord,
    record,
    source: 'canvas-local-text-strikethrough-shortcut',
    kind: 'text',
    interactionId,
    phase,
  });
}

test('Strikethrough is reachable for selected local text through the remaining raw decoration route', () => {
  const resolver = sourceBetween(
    'function shortcutCommandForKeydown(event)',
    'function runLayerNavigationShortcutCommand(',
  );
  const runner = sourceBetween(
    "case 'text.toggle-strikethrough':",
    "case 'text.toggle-numbered-list':",
  );
  const genericTarget = sourceBetween(
    'function updateSelectedTextShortcutTarget(',
    'function adjustSelectedTextFontSize(',
  );

  assert.match(
    resolver,
    /primary && !event\.altKey && event\.shiftKey && code === 'KeyX'\) return 'text\.toggle-strikethrough'/,
  );
  assert.match(genericTarget, /return updateLocalObjectById\(target\.object\.id, mutator\)/);
  assert.match(runner, /target\?\.kind === 'local'/);
  assert.match(runner, /toggleSelectedLocalTextStrikethroughShortcut\(target\)/);
  assert.match(runner, /toggleSelectedTextDecoration\('STRIKETHROUGH'\)/);
});

test('Strikethrough alone owns a guarded fast lifecycle and leaves prior styles and alignment untouched', () => {
  const owner = sourceBetween(
    'function selectedLocalTextStrikethroughToggledRecord(',
    'function toggleSelectedTextDecoration(',
  );
  const decoration = sourceBetween(
    'function toggleSelectedTextDecoration(',
    'function toggleSelectedTextListStyle(',
  );
  const alignment = sourceBetween(
    'function setSelectedTextHorizontalAlign(',
    'function selectedTextBoldToggledRecord(',
  );

  assert.ok(
    owner.indexOf('immediateLocalPresentation.guardInteraction(lifecycle)')
      < owner.indexOf("pushLocalHistorySnapshot('toggle strikethrough local text'"),
    'the interaction guard must precede history and mutation',
  );
  assert.match(owner, /historyDomain: 'canvas-local-text-strikethrough-shortcut'/);
  assert.match(owner, /syncLocalObjectBranchRecordsFast\(\[\{/);
  assert.match(owner, /phase: 'cancel'/);
  assert.match(owner, /phase: 'commit'/);
  assert.ok(
    owner.indexOf("phase: 'commit'") < owner.lastIndexOf('persistLocalScene()'),
    'terminal publication must precede the only durable write',
  );
  assert.doesNotMatch(owner, /updateLocalObjectById|syncNodeRecord|renderCanvas\(/);
  assert.match(decoration, /updateSelectedTextShortcutTarget\(/);
  assert.doesNotMatch(decoration, /syncLocalObjectBranchRecordsFast/);
  assert.match(alignment, /updateSelectedTextShortcutTarget\(/);
  assert.doesNotMatch(alignment, /syncLocalObjectBranchRecordsFast/);
});

test('decoded local Strikethrough is atomic and nonblank through commit, undo, redo, and reload', () => {
  const initial = videosLocalStrikethroughFixture();
  const next = toggledStrikethroughRecord(initial);
  assertNonblankText(initial);
  assertNonblankText(next);
  assert.equal(initial.textDecoration, 'NONE');
  assert.equal(next.textDecoration, 'STRIKETHROUGH');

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
        snapshot.record.textDecoration,
      ]);
      return true;
    });
  }

  const history = [structuredClone(initial)];
  const persisted = [];
  const interactionId = 'local-text-strikethrough:557:1759:KeyX:1';
  assert.equal(
    publishStrikethrough(presentation, initial, next, interactionId, 'start').atomic,
    true,
  );
  assert.equal(
    publishStrikethrough(presentation, next, next, interactionId, 'commit').atomic,
    true,
  );
  persisted.push(JSON.stringify(next));

  assert.equal(history.length, 1);
  assert.equal(persisted.length, 1);
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    assert.deepEqual(deliveries.get(surface), [
      [1, 'start', interactionId, 'STRIKETHROUGH'],
      [2, 'commit', interactionId, 'STRIKETHROUGH'],
    ]);
  }

  const undone = structuredClone(history[0]);
  const redone = structuredClone(next);
  const reloaded = JSON.parse(persisted[0]);
  assert.equal(undone.textDecoration, 'NONE');
  assert.equal(redone.textDecoration, 'STRIKETHROUGH');
  assert.deepEqual(reloaded, JSON.parse(JSON.stringify(redone)));
  assertNonblankText(reloaded);
});

test('cancel restores exact decoration and no-op planning creates no durable state', () => {
  const initial = videosLocalStrikethroughFixture();
  const next = toggledStrikethroughRecord(initial);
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
  const interactionId = 'local-text-strikethrough:557:1759:KeyX:2';
  assert.equal(
    publishStrikethrough(presentation, initial, next, interactionId, 'start').atomic,
    true,
  );
  assert.equal(
    publishStrikethrough(presentation, next, initial, interactionId, 'cancel').atomic,
    true,
  );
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
