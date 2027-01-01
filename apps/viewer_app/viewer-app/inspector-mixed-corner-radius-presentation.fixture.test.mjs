import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  createImmediateLocalPresentation,
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
} from '../state/immediate-local-presentation.js';
import { buildMixedInspectorSelectionAggregate } from './mixed-inspector-selection-utils.js';

import { createInstalledAppearanceHarness } from './inspector-appearance-native-test-support.mjs';
import { createAppearanceTestPresentation, renderAppearanceSnapshot } from '../inspector/inspector-appearance-react-test-support.mjs';
const iosManifest = JSON.parse(readFileSync(new URL(
  '../../converter_app/jobs/30e2eb6936be4fc99413837db6a934d2/manifest.json',
  import.meta.url,
), 'utf8'));


function uniformRadii(value) {
  return {
    topLeft: value,
    topRight: value,
    bottomRight: value,
    bottomLeft: value,
  };
}

function mixedRadiusFixture() {
  const decodedFrame = iosManifest.nodes.find((node) => node?.id === '1:20245');
  assert.ok(decodedFrame, 'missing decoded iOS Metric item fixture');
  assert.deepEqual(
    [
      decodedFrame.name,
      decodedFrame.type,
      decodedFrame.layoutMode,
      decodedFrame.cornerRadius,
      decodedFrame.width,
      decodedFrame.height,
      decodedFrame.locked,
    ],
    ['Metric item', 'FRAME', 'HORIZONTAL', 4, 346.67, 90, false],
  );
  const documentRecord = Object.freeze(structuredClone(decodedFrame));
  const localRecord = Object.freeze({
    ...structuredClone(decodedFrame),
    id: `local-mixed-radius:${decodedFrame.id}`,
    kind: 'rectangle',
    name: `${decodedFrame.name} local mirror`,
    cornerRadius: 12,
    cornerRadii: uniformRadii(12),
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

function recordWithRadius(record, value) {
  return Object.freeze({
    ...record,
    cornerRadius: value,
    cornerRadii: uniformRadii(value),
  });
}

function assertRenderableRadiusRecord(record) {
  assert.ok(record?.id);
  assert.ok(Number(record.width) > 0);
  assert.ok(Number(record.height) > 0);
  assert.ok(Number(record.cornerRadius) >= 0);
  assert.deepEqual(record.cornerRadii, uniformRadii(record.cornerRadius));
}

test('decoded Auto Layout frame and its local mirror expose a compatible mixed radius value', () => {
  const fixture = mixedRadiusFixture();
  const aggregate = buildMixedInspectorSelectionAggregate(fixture.entries);
  assert.equal(aggregate.__mixedSelection, true);
  assert.equal(aggregate.__mixedSelectionCount, 2);
  assert.deepEqual(aggregate.__mixedSelectionValues.cornerRadius, { kind: 'mixed' });
  assert.equal(aggregate.type, 'FRAME');
  assert.equal(fixture.documentRecord.layoutMode, 'HORIZONTAL');

  const view = createAppearanceTestPresentation().read({ active: true, route: 'mixed', node: aggregate, editable: true }, {});
  const field = view.fields.find(field => field.target === 'cornerRadius');
  assert.equal(field.mixed, true);
  assert.equal(field.display, 'Mixed');
  assert.equal(field.editorValue, 'Mixed');
  assert.equal(field.placeholder, '');
  assert.equal(field.scrubbable, false);
  assert.equal(field.editable, true);
  assert.match(renderAppearanceSnapshot(view), /Mixed/);
});

test('installed mixed cornerRadius captures full owners, rolls back previews, and rejects locked batches', () => {
  const fixture = mixedRadiusFixture(), h = createInstalledAppearanceHarness({ fixtureEntries: fixture.entries });
  const before = structuredClone({ nodes: [...h.documents.values()], locals: h.state.localObjects });
  const operation = h.operation(), token = h.owner.begin('cornerRadius', 'input', operation);
  assert.ok(token);
  assert.equal(h.owner.preview(token, { kind: 'value', value: 8 }, operation), true);
  const capture = h.events.find(event => event[0] === 'prepare-records');
  assert.deepEqual(capture.slice(1), [before.nodes.map(node => [node.id, node]), before.locals.map(node => [node.id, node])]);
  assert.ok(h.events.indexOf(capture) < h.events.findIndex(event => event[0] === 'install'));
  assert.equal(h.localHistory.undo.length, 1);
  assert.deepEqual(h.localHistory.undo[0].nodes, before.nodes);
  assert.deepEqual(h.localHistory.undo[0].localObjects, before.locals);
  assert.equal(h.owner.finish(token, 'cancel', operation), true);
  assert.deepEqual([...h.documents.values()], before.nodes);
  assert.deepEqual(h.state.localObjects, before.locals);
  assert.deepEqual(h.localHistory.undo, []);
  fixture.entries[1].locked = true;
  const locked = createInstalledAppearanceHarness({ fixtureEntries: fixture.entries });
  assert.equal(locked.owner.begin('cornerRadius', 'input', locked.operation()), null);
  assert.deepEqual(locked.events, []);
  assert.deepEqual(locked.localHistory.undo, []);
});

test('mixed radius record transport publishes one five-surface snapshot with serialized before/after values', () => {
  const fixture = mixedRadiusFixture();
  const nextDocument = recordWithRadius(fixture.documentRecord, 8);
  const nextLocal = recordWithRadius(fixture.localRecord, 8);
  const presenter = createImmediateLocalPresentation();
  const snapshots = new Map();
  const deliveries = [];
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presenter.subscribe(surface, (snapshot) => {
      const existing = snapshots.get(snapshot.revision);
      if (existing) {
        assert.equal(snapshot, existing, `${surface} must receive the identical radius snapshot`);
      } else {
        snapshots.set(snapshot.revision, snapshot);
      }
      snapshot.recordChanges.forEach((change) => assertRenderableRadiusRecord(change.record));
      deliveries.push([surface, snapshot.revision, snapshot.phase]);
      return true;
    });
  }

  const interactionId = 'inspector-corner-radius:document-1:20245+local-1:20245';
  const publish = (documentRecord, localRecord, phase) => presenter.publish({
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
    source: 'inspector-corner-radius',
    kind: 'appearance',
    interactionId,
    phase,
  });

  for (const phase of ['start', 'update', 'commit']) {
    assert.equal(publish(nextDocument, nextLocal, phase).atomic, true);
  }
  for (const snapshot of snapshots.values()) {
    assert.deepEqual(
      snapshot.recordChanges.map((change) => `${change.owner}:${change.targetId}`),
      [`document:${fixture.documentRecord.id}`, `local:${fixture.localRecord.id}`],
    );
  }
  for (const revision of [1, 2, 3]) {
    assert.deepEqual(
      deliveries.filter((entry) => entry[1] === revision).map((entry) => entry[0]),
      IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
    );
  }

  const cancel = publish(fixture.documentRecord, fixture.localRecord, 'cancel');
  assert.equal(cancel.atomic, true);
  assert.deepEqual(cancel.snapshot.recordChanges.map((change) => change.record.cornerRadius), [4, 12]);

  const historyEntry = [fixture.documentRecord, fixture.localRecord];
  const committed = [nextDocument, nextLocal];
  const persisted = JSON.stringify(committed);
  assert.deepEqual(historyEntry.map((record) => record.cornerRadius), [4, 12]);
  assert.deepEqual(committed.map((record) => record.cornerRadius), [8, 8]);
  assert.deepEqual(JSON.parse(persisted).map((record) => record.cornerRadius), [8, 8]);
});

test('untouched mixed cornerRadius releases its exact records without history or persistence', () => {
  const fixture = mixedRadiusFixture(), h = createInstalledAppearanceHarness({ fixtureEntries: fixture.entries });
  const before = structuredClone({ nodes: [...h.documents.values()], locals: h.state.localObjects });
  const op = h.operation(), token = h.owner.begin('cornerRadius', 'input', op);
  assert.ok(token);
  assert.equal(h.owner.finish(token, 'commit', op), false, 'Unchanged release is not a successful record mutation');
  assert.equal(h.owner.result(token).status, 'unchanged');
  assert.deepEqual([...h.documents.values()], before.nodes);
  assert.deepEqual(h.state.localObjects, before.locals);
  assert.deepEqual(h.localHistory.undo, []);
  assert.deepEqual(h.events, []);
});
