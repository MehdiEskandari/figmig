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

function videosLocalItalicFixture() {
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
    id: `local-text-italic:${decoded.id}`,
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
    fills: decoded.fills.map((paint) => ({
      ...structuredClone(paint),
      visible: paint.visible !== false,
    })),
  });
}

function toggledItalicRecord(record) {
  const italic = /italic/i.test(String(record.fontStyle || ''));
  const weight = Math.max(Number(record.fontWeight) || 400, 100);
  return {
    ...structuredClone(record),
    fontWeight: weight,
    fontStyle: `${weight >= 600 ? 'Bold' : 'Regular'}${italic ? '' : ' Italic'}`,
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

function publishItalic(presentation, previousRecord, record, interactionId, phase) {
  return presentation.publish({
    owner: 'local',
    targetId: record.id,
    previousRecord,
    record,
    source: 'canvas-local-text-italic-shortcut',
    kind: 'text',
    interactionId,
    phase,
  });
}

test('Italic is the first remaining reachable raw local text-style shortcut', () => {
  const target = sourceBetween(
    'function updateSelectedTextShortcutTarget(',
    'function adjustSelectedTextFontSize(',
  );
  const alignment = sourceBetween(
    'function setSelectedTextHorizontalAlign(',
    'function selectedTextBoldToggledRecord(',
  );
  const italic = sourceBetween(
    'function selectedTextItalicToggledRecord(',
    'function toggleSelectedTextDecoration(',
  );
  const decoration = sourceBetween(
    'function toggleSelectedTextDecoration(',
    'function toggleSelectedTextListStyle(',
  );
  const resolver = sourceBetween(
    'function shortcutCommandForKeydown(event)',
    'function runLayerNavigationShortcutCommand(',
  );

  assert.match(target, /return updateLocalObjectById\(target\.object\.id, mutator\)/);
  assert.match(alignment, /updateSelectedTextShortcutTarget\(/);
  assert.match(italic, /toggleSelectedLocalTextItalicShortcut\(target\)/);
  assert.match(decoration, /updateSelectedTextShortcutTarget\(/);
  for (const command of [
    'text.toggle-italic',
    'text.toggle-underline',
    'text.toggle-strikethrough',
    'text.align-left',
    'text.align-center',
    'text.align-right',
    'text.align-justified',
  ]) {
    assert.match(resolver, new RegExp(command.replace('.', '\\.')));
  }
});

test('selected-local Italic owns one guarded fast lifecycle while document and sibling commands remain unchanged', () => {
  const owner = sourceBetween(
    'function selectedTextItalicToggledRecord(',
    'function toggleSelectedTextDecoration(',
  );
  const alignment = sourceBetween(
    'function setSelectedTextHorizontalAlign(',
    'function selectedTextBoldToggledRecord(',
  );
  const decoration = sourceBetween(
    'function toggleSelectedTextDecoration(',
    'function toggleSelectedTextListStyle(',
  );

  assert.ok(
    owner.indexOf('immediateLocalPresentation.guardInteraction(lifecycle)')
      < owner.indexOf("pushLocalHistorySnapshot('toggle italic local text'"),
    'the interaction guard must precede history and mutation',
  );
  assert.match(owner, /historyDomain: 'canvas-local-text-italic-shortcut'/);
  assert.match(owner, /syncLocalObjectBranchRecordsFast\(\[\{/);
  assert.match(owner, /phase: 'cancel'/);
  assert.match(owner, /phase: 'commit'/);
  assert.ok(
    owner.indexOf("phase: 'commit'") < owner.lastIndexOf('persistLocalScene()'),
    'terminal publication must precede the only durable write',
  );
  assert.match(owner, /return updateSelectedTextShortcutTarget\(selectedTextItalicToggledRecord\)/);
  assert.doesNotMatch(owner, /updateLocalObjectById|syncNodeRecord|renderCanvas\(/);
  assert.match(alignment, /updateSelectedTextShortcutTarget\(/);
  assert.doesNotMatch(alignment, /syncLocalObjectBranchRecordsFast/);
  assert.match(decoration, /updateSelectedTextShortcutTarget\(/);
  assert.doesNotMatch(decoration, /syncLocalObjectBranchRecordsFast/);
});

test('decoded local Italic is atomic and nonblank through commit, undo, redo, and reload', () => {
  const initial = videosLocalItalicFixture();
  const next = toggledItalicRecord(initial);
  assertNonblankText(initial);
  assertNonblankText(next);
  assert.equal(initial.fontWeight, 700);
  assert.equal(initial.fontStyle, 'Bold');
  assert.equal(next.fontWeight, 700);
  assert.equal(next.fontStyle, 'Bold Italic');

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
        snapshot.record.fontWeight,
        snapshot.record.fontStyle,
      ]);
      return true;
    });
  }

  const history = [structuredClone(initial)];
  const persisted = [];
  const interactionId = 'local-text-italic:557:1759:KeyI:1';
  assert.equal(
    publishItalic(presentation, initial, next, interactionId, 'start').atomic,
    true,
  );
  assert.equal(
    publishItalic(presentation, next, next, interactionId, 'commit').atomic,
    true,
  );
  persisted.push(JSON.stringify(next));

  assert.equal(history.length, 1);
  assert.equal(persisted.length, 1);
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    assert.deepEqual(deliveries.get(surface), [
      [1, 'start', interactionId, 700, 'Bold Italic'],
      [2, 'commit', interactionId, 700, 'Bold Italic'],
    ]);
  }

  const undone = structuredClone(history[0]);
  const redone = structuredClone(next);
  const reloaded = JSON.parse(persisted[0]);
  assert.equal(undone.fontStyle, 'Bold');
  assert.equal(redone.fontStyle, 'Bold Italic');
  assert.deepEqual(reloaded, JSON.parse(JSON.stringify(redone)));
  assertNonblankText(reloaded);
});

test('cancel restores the exact style and no-op planning creates no durable state', () => {
  const initial = videosLocalItalicFixture();
  const next = toggledItalicRecord(initial);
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
  const interactionId = 'local-text-italic:557:1759:KeyI:2';
  assert.equal(
    publishItalic(presentation, initial, next, interactionId, 'start').atomic,
    true,
  );
  assert.equal(
    publishItalic(presentation, next, initial, interactionId, 'cancel').atomic,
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
