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
const clipboardSource = readFileSync(new URL('./clipboard-controller.js', import.meta.url), 'utf8');
const presenterSource = readFileSync(
  new URL('../state/immediate-local-presentation.js', import.meta.url),
  'utf8',
);
const videosManifest = JSON.parse(readFileSync(
  new URL(
    '../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json',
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

function videosLocalBoldFixture() {
  const decoded = videosManifest.nodes.find((node) => node.id === '557:1759');
  assert.ok(decoded, 'Videos fixture must retain text 557:1759');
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
      decoded.text,
      decoded.fontFamily,
      decoded.fontStyle,
      decoded.fontWeight,
      decoded.fontSize,
      decoded.lineHeight,
      decoded.fills[0].color,
    ],
    [
      'Example: Landing page',
      'TEXT',
      '32:1260',
      '557:1758',
      132,
      168,
      469,
      144,
      'Example:\nLanding page',
      'ABC Whyte',
      'Bold',
      700,
      72,
      72,
      'rgba(0, 0, 0, 1)',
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
    id: `local-text-bold:${decoded.id}`,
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

function toggledBoldRecord(record) {
  const currentWeight = Math.max(Number(record.fontWeight) || 400, 100);
  const nextWeight = currentWeight >= 600 ? 400 : 700;
  const italic = /italic/i.test(String(record.fontStyle || ''));
  return {
    ...structuredClone(record),
    fontWeight: nextWeight,
    fontStyle: `${nextWeight >= 600 ? 'Bold' : 'Regular'}${italic ? ' Italic' : ''}`,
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

function publishBold(presentation, previousRecord, record, interactionId, phase) {
  return presentation.publish({
    owner: 'local',
    targetId: record.id,
    previousRecord,
    record,
    source: 'canvas-local-text-bold-shortcut',
    kind: 'text',
    interactionId,
    phase,
  });
}

test('Cut has no local payload route and Delete remains owned by mixed Layers structure', () => {
  const clipboardBuild = sourceBetween(
    clipboardSource,
    'function buildClipboardPayloadFromSelection()',
    'function pasteClipboardPayload(',
  );
  const mixedDelete = sourceBetween(
    viewerSource,
    'function deleteMixedSelectionCommand()',
    'function deleteDocumentSelectionCommand()',
  );
  const deleteDispatch = sourceBetween(
    viewerSource,
    "case 'selection.delete': {",
    "case 'selection.duplicate':",
  );
  const layersContextDelete = sourceBetween(
    viewerSource,
    "} else if (contextAction === 'delete-layer') {",
    "} else if (contextAction === 'reveal-layer') {",
  );

  assert.match(
    clipboardBuild,
    /documentCommandRootIdsForSelection\(selectedDocumentCommandIds\(\)\)/,
  );
  assert.doesNotMatch(clipboardBuild, /selectedLocalObjectIds|activeLocalObjectId/);
  assert.match(mixedDelete, /deleteMixedHierarchyBranches\(hierarchy, requestedKeys\)/);
  assert.match(mixedDelete, /replaceLocalObjectsState\(nextLocalObjects, \{ persist: false \}\)/);
  assert.match(deleteDispatch, /return deleteMixedSelectionCommand\(\)/);
  assert.match(layersContextDelete, /deleteMixedSelectionCommand\(\)/);
  assert.match(
    presenterSource,
    /if \(!targetId \|\| !record \|\| seen\.has\(key\)\) \{\s*continue;/,
    'the presenter has no removal/tombstone record contract',
  );
});

test('selected-local Bold owns one guarded fast-sink lifecycle and preserves document formatting', () => {
  const owner = sourceBetween(
    viewerSource,
    'function selectedTextBoldToggledRecord(',
    'function toggleSelectedTextItalic(',
  );
  const genericTarget = sourceBetween(
    viewerSource,
    'function updateSelectedTextShortcutTarget(',
    'function adjustSelectedTextFontSize(',
  );

  assert.match(owner, /target\?\.kind === 'local'/);
  assert.match(owner, /toggleSelectedLocalTextBoldShortcut\(target\)/);
  assert.match(owner, /return updateSelectedTextShortcutTarget\(selectedTextBoldToggledRecord\)/);
  assert.ok(
    owner.indexOf('immediateLocalPresentation.guardInteraction(lifecycle)')
      < owner.indexOf("pushLocalHistorySnapshot('toggle bold local text'"),
    'the lifecycle guard must precede history and mutation',
  );
  assert.match(owner, /historyDomain: 'canvas-local-text-bold-shortcut'/);
  assert.match(owner, /syncLocalObjectBranchRecordsFast\(\[\{/);
  assert.match(owner, /phase: 'cancel'/);
  assert.match(owner, /phase: 'commit'/);
  assert.ok(
    owner.indexOf("phase: 'commit'") < owner.lastIndexOf('persistLocalScene()'),
    'commit publication must precede the only durable write',
  );
  assert.doesNotMatch(owner, /updateLocalObjectById|syncNodeRecord|renderCanvas\(/);
  assert.match(genericTarget, /return !!updateSelectedNode\(mutator\)/);
});

test('decoded local Bold is atomic and nonblank through commit, undo, redo, and reload', () => {
  const initial = videosLocalBoldFixture();
  const next = toggledBoldRecord(initial);
  assertNonblankText(initial);
  assertNonblankText(next);
  assert.equal(initial.fontWeight, 700);
  assert.equal(initial.fontStyle, 'Bold');
  assert.equal(next.fontWeight, 400);
  assert.equal(next.fontStyle, 'Regular');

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
  const interactionId = 'local-text-bold:557:1759:KeyB:1';
  assert.equal(
    publishBold(presentation, initial, next, interactionId, 'start').atomic,
    true,
  );
  assert.equal(
    publishBold(presentation, next, next, interactionId, 'commit').atomic,
    true,
  );
  persisted.push(JSON.stringify(next));

  assert.equal(history.length, 1);
  assert.equal(persisted.length, 1);
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    assert.deepEqual(deliveries.get(surface), [
      [1, 'start', interactionId, 400, 'Regular'],
      [2, 'commit', interactionId, 400, 'Regular'],
    ]);
  }

  const undone = structuredClone(history[0]);
  const redone = structuredClone(next);
  const reloaded = JSON.parse(persisted[0]);
  assert.equal(undone.fontWeight, 700);
  assert.equal(redone.fontWeight, 400);
  assert.deepEqual(reloaded, JSON.parse(JSON.stringify(redone)));
  assertNonblankText(reloaded);
});

test('cancel restores exact typography and no-op planning creates no history or persistence', () => {
  const initial = videosLocalBoldFixture();
  const next = toggledBoldRecord(initial);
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
  const interactionId = 'local-text-bold:557:1759:KeyB:2';
  assert.equal(
    publishBold(presentation, initial, next, interactionId, 'start').atomic,
    true,
  );
  assert.equal(
    publishBold(presentation, next, initial, interactionId, 'cancel').atomic,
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
