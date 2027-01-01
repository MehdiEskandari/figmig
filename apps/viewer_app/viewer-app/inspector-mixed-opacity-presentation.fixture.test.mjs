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
  '../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json',
  import.meta.url,
), 'utf8'));


function decodedNode(nodeId) {
  const node = iosManifest.nodes.find((entry) => entry?.id === nodeId);
  assert.ok(node, `missing decoded iOS node ${nodeId}`);
  return node;
}

function mixedOpacityFixture() {
  const decodedInstance = decodedNode('5:1914');
  const decodedEllipse = decodedNode('5:1251');
  assert.deepEqual(
    [
      decodedInstance.name,
      decodedInstance.type,
      decodedInstance.width,
      decodedInstance.height,
      decodedInstance.opacity,
      decodedInstance.visible,
      decodedInstance.locked,
    ],
    ['_Header', 'INSTANCE', 730, 120, 1, true, false],
  );
  assert.deepEqual(
    [
      decodedEllipse.name,
      decodedEllipse.type,
      decodedEllipse.width,
      decodedEllipse.height,
      decodedEllipse.opacity,
      decodedEllipse.visible,
      decodedEllipse.locked,
    ],
    ['Background', 'ELLIPSE', 90, 90, 1, true, false],
  );
  const documentRecord = Object.freeze({
    ...structuredClone(decodedInstance),
    opacity: 1,
  });
  const localRecord = Object.freeze({
    ...structuredClone(decodedEllipse),
    id: `local-mixed-opacity:${decodedEllipse.id}`,
    kind: 'ellipse',
    label: decodedEllipse.name,
    opacity: 0.35,
    visible: false,
    locked: false,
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
      pageId: documentRecord.pageId,
      inspectorNode: localRecord,
      record: localRecord,
      primary: false,
      locked: false,
    },
  ];
  return { documentRecord, entries, localRecord };
}

function assertRenderable(record) {
  assert.ok(record?.id);
  assert.ok(Number(record.width) > 0);
  assert.ok(Number(record.height) > 0);
  assert.ok(Number(record.opacity) >= 0 && Number(record.opacity) <= 1);
}

test('mixed document and local opacity UI is indeterminate without losing instance or hidden state', () => {
  const fixture = mixedOpacityFixture();
  const aggregate = buildMixedInspectorSelectionAggregate(fixture.entries);
  assert.equal(aggregate.__mixedSelection, true);
  assert.equal(aggregate.__mixedSelectionCount, 2);
  assert.deepEqual(aggregate.__mixedSelectionValues.opacity, { kind: 'mixed' });
  assert.deepEqual(aggregate.__mixedSelectionValues.visible, { kind: 'mixed' });
  assert.equal(aggregate.opacity, undefined);
  assert.equal(aggregate.type, 'INSTANCE', 'the primary decoded instance remains the Inspector carrier');
  assert.equal(fixture.localRecord.visible, false, 'hidden local state remains independent from opacity');

  const view = createAppearanceTestPresentation().read({ active: true, route: 'mixed', node: aggregate, editable: true }, {});
  const field = view.fields.find(field => field.target === 'opacity');
  assert.equal(field.mixed, true);
  assert.equal(field.display, 'Mixed');
  assert.equal(field.editorValue, '');
  assert.equal(field.placeholder, 'Mixed');
  assert.equal(field.scrubbable, false);
  assert.equal(field.editable, true);
  assert.match(renderAppearanceSnapshot(view), /Mixed/);
});

test('installed mixed opacity captures full owners, rolls back previews, and rejects locked batches', () => {
  const fixture = mixedOpacityFixture(), h = createInstalledAppearanceHarness({ fixtureEntries: fixture.entries });
  const before = structuredClone({ nodes: [...h.documents.values()], locals: h.state.localObjects });
  const operation = h.operation(), token = h.owner.begin('opacity', 'input', operation);
  assert.ok(token);
  assert.equal(h.owner.preview(token, { kind: 'value', value: 60 }, operation), true);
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
  assert.equal(locked.owner.begin('opacity', 'input', locked.operation()), null);
  assert.deepEqual(locked.events, []);
  assert.deepEqual(locked.localHistory.undo, []);
});

test('mixed opacity record transport uses one five-surface snapshot and preserves serialized before/after values', () => {
  const fixture = mixedOpacityFixture();
  const nextDocument = Object.freeze({ ...fixture.documentRecord, opacity: 0.6 });
  const nextLocal = Object.freeze({ ...fixture.localRecord, opacity: 0.6 });
  const presenter = createImmediateLocalPresentation();
  const snapshots = new Map();
  const deliveries = [];
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presenter.subscribe(surface, (snapshot) => {
      const existing = snapshots.get(snapshot.revision);
      if (existing) {
        assert.equal(snapshot, existing, `${surface} must receive the identical mixed snapshot`);
      } else {
        snapshots.set(snapshot.revision, snapshot);
      }
      snapshot.recordChanges.forEach((change) => assertRenderable(change.record));
      deliveries.push([surface, snapshot.revision, snapshot.phase, snapshot.interactionId]);
      return true;
    });
  }

  const interactionId = 'mixed-opacity:5:1914+local-5:1251:1';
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
    source: 'inspector-appearance-continuous',
    kind: 'appearance',
    interactionId,
    phase,
  });

  assert.equal(publish(nextDocument, nextLocal, 'start').atomic, true);
  assert.equal(publish(nextDocument, nextLocal, 'update').atomic, true);
  assert.equal(publish(nextDocument, nextLocal, 'commit').atomic, true);
  assert.deepEqual(
    [...snapshots.values()].map((snapshot) => snapshot.recordChanges.map((change) => (
      `${change.owner}:${change.targetId}`
    ))),
    [
      [`document:${fixture.documentRecord.id}`, `local:${fixture.localRecord.id}`],
      [`document:${fixture.documentRecord.id}`, `local:${fixture.localRecord.id}`],
      [`document:${fixture.documentRecord.id}`, `local:${fixture.localRecord.id}`],
    ],
  );
  for (const revision of [1, 2, 3]) {
    assert.deepEqual(
      deliveries.filter((entry) => entry[1] === revision).map((entry) => entry[0]),
      IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
    );
  }

  const history = [fixture.documentRecord, fixture.localRecord];
  const committed = [nextDocument, nextLocal];
  const persisted = JSON.stringify(committed);
  assert.deepEqual(history.map((record) => record.opacity), [1, 0.35], 'serialized before records retain both owners');
  assert.deepEqual(committed.map((record) => record.opacity), [0.6, 0.6], 'serialized after records retain both owners');
  assert.deepEqual(JSON.parse(persisted).map((record) => record.opacity), [0.6, 0.6]);
  assert.equal(JSON.parse(persisted)[1].visible, false, 'opacity does not reveal a hidden local layer');

  const cancelId = 'mixed-opacity:5:1914+local-5:1251:cancel';
  const cancel = presenter.publish({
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
    source: 'inspector-appearance-continuous',
    kind: 'appearance',
    interactionId: cancelId,
    phase: 'cancel',
  });
  assert.equal(cancel.atomic, true);
  assert.equal(cancel.snapshot.phase, 'cancel');
  assert.deepEqual(
    cancel.snapshot.recordChanges.map((change) => change.record.opacity),
    [1, 0.35],
  );
});

test('untouched mixed opacity releases its exact records without history or persistence', () => {
  const fixture = mixedOpacityFixture(), h = createInstalledAppearanceHarness({ fixtureEntries: fixture.entries });
  const before = structuredClone({ nodes: [...h.documents.values()], locals: h.state.localObjects });
  const op = h.operation(), token = h.owner.begin('opacity', 'input', op);
  assert.ok(token);
  assert.equal(h.owner.finish(token, 'commit', op), false, 'Unchanged release is not a successful record mutation');
  assert.equal(h.owner.result(token).status, 'unchanged');
  assert.deepEqual([...h.documents.values()], before.nodes);
  assert.deepEqual(h.state.localObjects, before.locals);
  assert.deepEqual(h.localHistory.undo, []);
  assert.deepEqual(h.events, []);
});
