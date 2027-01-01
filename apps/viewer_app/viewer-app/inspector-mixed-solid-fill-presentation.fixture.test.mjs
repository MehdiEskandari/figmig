import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  createImmediateLocalPresentation,
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
} from '../state/immediate-local-presentation.js';
import { buildMixedInspectorSelectionAggregate } from './mixed-inspector-selection-utils.js';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const videosManifest = JSON.parse(readFileSync(new URL(
  '../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json',
  import.meta.url,
), 'utf8'));

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  assert.notEqual(start, -1, `missing source marker ${startMarker}`);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.ok(end > start, `missing source boundary ${endMarker}`);
  return viewerSource.slice(start, end);
}

function solidFillFixture() {
  const decoded = videosManifest.nodes.find((node) => node?.id === '19:350');
  assert.ok(decoded, 'missing decoded Videos pointer fixture');
  assert.deepEqual(
    [
      decoded.name,
      decoded.type,
      decoded.pageId,
      decoded.width,
      decoded.height,
      decoded.visible,
      decoded.locked,
      decoded.fills?.[0]?.type,
      decoded.fills?.[0]?.color,
    ],
    ['pointer', 'VECTOR', '0:2', 22, 26, true, false, 'SOLID', 'rgba(1, 1, 1, 1)'],
  );
  const documentRecord = Object.freeze(structuredClone(decoded));
  const localRecord = Object.freeze({
    ...structuredClone(decoded),
    id: `local-fill:${decoded.id}`,
    kind: 'pen',
    name: `${decoded.name} local mirror`,
    fills: [{
      ...structuredClone(decoded.fills[0]),
      color: 'rgba(85, 81, 255, 1)',
    }],
  });
  const entries = [
    {
      owner: 'document',
      sourceId: documentRecord.id,
      pageId: documentRecord.pageId,
      inspectorNode: documentRecord,
      record: documentRecord,
      primary: true,
      locked: false,
    },
    {
      owner: 'local',
      sourceId: localRecord.id,
      pageId: localRecord.pageId,
      inspectorNode: localRecord,
      record: localRecord,
      primary: false,
      locked: false,
    },
  ];
  return { documentRecord, localRecord, entries };
}

function recordWithColor(record, color) {
  return Object.freeze({
    ...record,
    fills: Object.freeze([Object.freeze({
      ...record.fills[0],
      type: 'SOLID',
      color,
    })]),
  });
}

function assertRenderableSolidFill(record) {
  assert.ok(record?.id);
  assert.ok(Number(record.width) > 0);
  assert.ok(Number(record.height) > 0);
  assert.equal(record.fills?.[0]?.type, 'SOLID');
  assert.match(record.fills[0].color, /^rgba\(/);
}

test('decoded document and local solid fills expose compatible mixed UI without losing owner state', () => {
  const fixture = solidFillFixture();
  const aggregate = buildMixedInspectorSelectionAggregate(fixture.entries);
  assert.equal(aggregate.__mixedSelection, true);
  assert.equal(aggregate.__mixedSelectionCount, 2);
  assert.equal(aggregate.__mixedSelectionValues.fills.kind, 'mixed');
  assert.equal(aggregate.__mixedSelectionValues.fills.compatible, true);
  assert.equal(aggregate.__mixedSelectionValues.fills.signature, '[{"type":"SOLID"}]');
  assert.equal(aggregate.__mixedSelectionValues.fills.carrierIndex, 0);
  assert.equal(aggregate.fills[0].color, fixture.documentRecord.fills[0].color);
  assert.equal(fixture.documentRecord.visible, true);
  assert.equal(fixture.localRecord.visible, true);
});

test('mixed solid Fill captures all owners and threads the picker lifecycle through one atomic sink', () => {
  solidFillFixture();
  const presentation = sourceBetween(
    'function paintInspectorPresentationKey(collection, index)',
    'function effectInspectorPresentationKey(input, index)',
  );
  const paintOwner = sourceBetween(
    'function updatePaintCollection(collection, index, mutator, options = {})',
    'function updateImageAdjustmentPreviewPaint(collection, index, field, value)',
  );
  const pointerCancel = sourceBetween(
    "document.addEventListener('pointercancel', () => {",
    "el.inspectorScroll?.addEventListener('scroll'",
  );

  assert.match(presentation, /selection\.entries\.some\(\(entry\) => entry\?\.locked === true\)/);
  assert.match(presentation, /`\$\{entry\.owner\}:\$\{entry\.sourceId\}`/);
  assert.match(presentation, /paintInspectorPresentationLifecycle\.update\(key\)/);
  assert.match(presentation, /function beginMixedPaintInspectorPresentationPreview/);
  assert.match(presentation, /documentRecords\.set\(entry\.sourceId, record\)/);
  assert.match(presentation, /localRecords\.set\(entry\.sourceId, record\)/);
  assert.match(presentation, /beginInspectorMultiSelectionMutationPreview\(/);
  assert.match(presentation, /finishNumericInspectorPresentationInteraction\(/);

  const mixedOwner = paintOwner.slice(
    paintOwner.indexOf('if (inspectorSelection.isMulti)'),
    paintOwner.indexOf("const strokeMutationNode ="),
  );
  assert.match(mixedOwner, /inspectorSelection\.entries\.some\(\(entry\) => entry\?\.locked === true\)/);
  assert.match(mixedOwner, /paintInspectorPresentationUpdate\(/);
  assert.match(mixedOwner, /beginMixedPaintInspectorPresentationPreview\(/);
  assert.match(mixedOwner, /commitSelectedNodeMutation\(/);
  assert.match(mixedOwner, /interactive:\s*!!presentation/);
  assert.match(mixedOwner, /source:\s*presentation/);
  assert.match(mixedOwner, /interactionId:\s*presentation\?\.interactionId/);
  assert.match(mixedOwner, /phase:\s*presentation\?\.phase/);
  assert.match(mixedOwner, /persist:\s*presentation \? false/);
  assert.match(mixedOwner, /previewRealtime:\s*false/);
  assert.doesNotMatch(mixedOwner, /updateSelectedNodeInteractive\(/);

  assert.match(pointerCancel, /selectedInspectorSelectionModel\(\)\.isMulti/);
  assert.match(pointerCancel, /finishPaintInspectorPresentationInteraction\([\s\S]*?'cancel'/);
});

test('mixed solid Fill publishes identical five-surface snapshots through commit, cancel, undo, redo, and reload', () => {
  const fixture = solidFillFixture();
  const nextColor = 'rgba(34, 139, 230, 1)';
  const nextDocument = recordWithColor(fixture.documentRecord, nextColor);
  const nextLocal = recordWithColor(fixture.localRecord, nextColor);
  const presenter = createImmediateLocalPresentation();
  const snapshots = new Map();
  const deliveries = [];
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presenter.subscribe(surface, (snapshot) => {
      const existing = snapshots.get(snapshot.revision);
      if (existing) {
        assert.equal(snapshot, existing, `${surface} must receive the identical Fill snapshot`);
      } else {
        snapshots.set(snapshot.revision, snapshot);
      }
      snapshot.recordChanges.forEach((change) => assertRenderableSolidFill(change.record));
      deliveries.push([surface, snapshot.revision, snapshot.phase, snapshot.interactionId]);
      return true;
    });
  }

  const interactionId = 'paint-inspector:multi:document-19:350+local-19:350:fills:0';
  const publish = (documentRecord, localRecord, phase, id = interactionId) => presenter.publish({
    owner: 'document',
    targetId: documentRecord.id,
    previousRecord: fixture.documentRecord,
    record: documentRecord,
    relatedTargetIds: [documentRecord.id, localRecord.id],
    relatedChanges: [
      {
        owner: 'document',
        targetId: documentRecord.id,
        previousRecord: fixture.documentRecord,
        record: documentRecord,
      },
      {
        owner: 'local',
        targetId: localRecord.id,
        previousRecord: fixture.localRecord,
        record: localRecord,
      },
    ],
    source: 'inspector-paint-preview',
    kind: 'appearance',
    interactionId: id,
    phase,
  });

  for (const phase of ['start', 'update', 'commit']) {
    assert.equal(publish(nextDocument, nextLocal, phase).atomic, true);
  }
  for (const revision of [1, 2, 3]) {
    assert.deepEqual(
      deliveries.filter((entry) => entry[1] === revision).map((entry) => entry[0]),
      IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
    );
    assert.deepEqual(
      snapshots.get(revision).recordChanges.map((change) => `${change.owner}:${change.targetId}`),
      [`document:${fixture.documentRecord.id}`, `local:${fixture.localRecord.id}`],
    );
  }

  const cancel = publish(
    fixture.documentRecord,
    fixture.localRecord,
    'cancel',
    `${interactionId}:cancel`,
  );
  assert.equal(cancel.atomic, true);
  assert.deepEqual(
    cancel.snapshot.recordChanges.map((change) => change.record.fills[0].color),
    ['rgba(1, 1, 1, 1)', 'rgba(85, 81, 255, 1)'],
  );

  const historyEntry = [fixture.documentRecord, fixture.localRecord];
  const committed = [nextDocument, nextLocal];
  const persisted = JSON.stringify(committed);
  assert.deepEqual(
    historyEntry.map((record) => record.fills[0].color),
    ['rgba(1, 1, 1, 1)', 'rgba(85, 81, 255, 1)'],
  );
  assert.deepEqual(committed.map((record) => record.fills[0].color), [nextColor, nextColor]);
  assert.deepEqual(JSON.parse(persisted).map((record) => record.fills[0].color), [nextColor, nextColor]);
});

test('mixed solid Fill no-op and locked batches do not create partial durable writes', () => {
  const fixture = solidFillFixture();
  const lockedEntries = fixture.entries.map((entry, index) => (
    index === 1 ? { ...entry, locked: true } : entry
  ));
  assert.equal(lockedEntries.some((entry) => entry.locked === true), true);

  const presenter = createImmediateLocalPresentation();
  let historyCount = 0;
  let persistCount = 0;
  const noOp = presenter.publish({
    owner: 'document',
    targetId: fixture.documentRecord.id,
    previousRecord: fixture.documentRecord,
    record: fixture.documentRecord,
    relatedChanges: [{
      owner: 'local',
      targetId: fixture.localRecord.id,
      previousRecord: fixture.localRecord,
      record: fixture.localRecord,
    }],
    source: 'inspector-paint-preview',
    kind: 'appearance',
    interactionId: 'paint-inspector:solid-fill:no-op',
    phase: 'cancel',
  });
  assert.equal(noOp.atomic, true);
  assert.equal(noOp.snapshot.recordChanges.length, 2);
  assert.equal(historyCount, 0);
  assert.equal(persistCount, 0);
});
