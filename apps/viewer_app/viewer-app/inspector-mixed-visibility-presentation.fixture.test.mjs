import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  createImmediateLocalPresentation,
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
} from '../state/immediate-local-presentation.js';
import { buildMixedInspectorSelectionAggregate } from './mixed-inspector-selection-utils.js';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
import { createInstalledAppearanceHarness } from './inspector-appearance-native-test-support.mjs';
import { createAppearanceTestPresentation, renderAppearanceSnapshot } from '../inspector/inspector-appearance-react-test-support.mjs';
const iosManifest = JSON.parse(readFileSync(new URL(
  '../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json',
  import.meta.url,
), 'utf8'));

function sourceBetween(startMarker, endMarker, source = viewerSource) {
  const start = source.indexOf(startMarker);
  assert.notEqual(start, -1, `missing source marker ${startMarker}`);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.ok(end > start, `missing source boundary ${endMarker}`);
  return source.slice(start, end);
}

function mixedVisibilityFixture() {
  const decoded = iosManifest.nodes.find((node) => node?.id === '5:1914');
  assert.ok(decoded, 'decoded iOS header fixture must exist');
  assert.deepEqual(
    [decoded.name, decoded.type, decoded.width, decoded.height, decoded.visible, decoded.locked],
    ['_Header', 'INSTANCE', 730, 120, true, false],
  );
  const documentRecord = Object.freeze(structuredClone(decoded));
  const localRecord = Object.freeze({
    ...structuredClone(decoded),
    id: 'local-mixed-visibility:5:1914',
    kind: 'rectangle',
    label: 'Local _Header mirror',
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
      locked: true,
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
  return { documentRecord, entries, localRecord };
}

test('mixed visibility stays indeterminate without rewriting effective inherited lock state', () => {
  const fixture = mixedVisibilityFixture();
  const aggregate = buildMixedInspectorSelectionAggregate(fixture.entries);
  assert.deepEqual(aggregate.__mixedSelectionValues.visible, { kind: 'mixed' });
  assert.equal(aggregate.visible, undefined);
  assert.equal(fixture.entries[0].locked, true);
  assert.equal(
    fixture.entries[0].inspectorNode.locked,
    false,
    'effective inherited lock comes from the resolved selection entry, not the authored record',
  );
  const selectionModel = sourceBetween(
    'function selectedInspectorSelectionModel()',
    'function inspectorSelectionPreviewRecords(',
  );
  assert.match(selectionModel, /locked: localObjectEffectivelyLocked\(record\)/);
  assert.match(selectionModel, /locked: nodeEffectivelyLocked\(record\)/);

  const snapshot = createAppearanceTestPresentation().read({ active: true, route: 'mixed', node: aggregate, editable: true }, {});
  assert.equal(snapshot.visibility.checked, 'mixed');
  assert.match(renderAppearanceSnapshot(snapshot), /role="checkbox" aria-checked="mixed"/);
  assert.match(renderAppearanceSnapshot(snapshot), /Toggle visibility for selected layers/);
});

test('installed mixed visibility preserves the inherited-lock exception and one complete atomic history snapshot', () => {
  const fixture = mixedVisibilityFixture();
  const h = createInstalledAppearanceHarness({ fixtureEntries: fixture.entries });
  const before = structuredClone({ nodes: [...h.documents.values()], localObjects: h.state.localObjects });
  assert.equal(h.env.selectedInspectorSelectionModel().entries[0].locked, true);
  assert.equal(h.documents.get(fixture.documentRecord.id).locked, false, 'Inherited lock is not authored into the record');
  assert.equal(h.execute({ kind: 'toggle-visibility' }), true, 'Locked real layers retain the native Inspector visibility exception');
  assert.equal(h.documents.get(fixture.documentRecord.id).visible, false);
  assert.equal(h.state.localObjects[0].visible, false);
  assert.equal(h.localHistory.undo.length, 1);
  assert.deepEqual(h.localHistory.undo[0].changes.map(change => change.before), before.nodes);
  assert.deepEqual(h.localHistory.undo[0].changes.map(change => change.after), [...h.documents.values()]);
  assert.deepEqual(h.documents.get(fixture.documentRecord.id), { ...before.nodes[0], visible: false });
  assert.deepEqual(h.state.localObjects, before.localObjects);
  assert.equal(h.events.filter(event => event[0] === 'persist').length, 1);
});

test('locked all-visible document/local selection changes both owners with one complete mixed history entry', () => {
  const fixture = mixedVisibilityFixture();
  fixture.entries[1] = { ...fixture.entries[1], record: { ...fixture.localRecord, visible: true } };
  const h = createInstalledAppearanceHarness({ fixtureEntries: fixture.entries });
  const before = structuredClone({ nodes: [...h.documents.values()], locals: h.state.localObjects });
  assert.equal(h.execute({ kind: 'toggle-visibility' }), true);
  assert.deepEqual([...h.documents.values()], before.nodes.map(node => ({ ...node, visible: false })));
  assert.deepEqual(h.state.localObjects, before.locals.map(node => ({ ...node, visible: false })));
  assert.equal(h.localHistory.undo.length, 1);
  assert.deepEqual(h.localHistory.undo[0].nodes, before.nodes);
  assert.deepEqual(h.localHistory.undo[0].localObjects, before.locals);
  assert.equal(h.events.filter(event => event[0] === 'persist').length, 1);
});

test('visibility exception cannot bypass document permission or virtual selection', () => {
  for (const forbidden of ['permission', 'virtual']) {
    const fixture = mixedVisibilityFixture();
    if (forbidden === 'virtual') fixture.entries[1].layerVirtual = true;
    const h = createInstalledAppearanceHarness({ fixtureEntries: fixture.entries });
    if (forbidden === 'permission') h.editable(false);
    const before = structuredClone({ nodes: [...h.documents], locals: h.state.localObjects });
    assert.equal(h.execute({ kind: 'toggle-visibility' }), false);
    assert.deepEqual({ nodes: [...h.documents], locals: h.state.localObjects }, before);
    assert.deepEqual(h.localHistory.undo, []);
    assert.deepEqual(h.events, []);
  }
});

test('mixed visibility record transport reaches five surfaces and retains serialized before/after records', () => {
  const fixture = mixedVisibilityFixture();
  const presenter = createImmediateLocalPresentation();
  const snapshots = new Map();
  const deliveries = [];
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presenter.subscribe(surface, (snapshot) => {
      const existing = snapshots.get(snapshot.revision);
      if (existing) {
        assert.equal(snapshot, existing, `${surface} must receive the identical snapshot`);
      } else {
        snapshots.set(snapshot.revision, snapshot);
      }
      deliveries.push([surface, snapshot.revision, snapshot.phase]);
      return true;
    });
  }
  const nextDocument = Object.freeze({ ...fixture.documentRecord, visible: false });
  const nextLocal = Object.freeze({ ...fixture.localRecord, visible: false });
  const publish = (phase, documentRecord, localRecord, interactionId) => presenter.publish({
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
    source: 'inspector-mixed-visibility',
    kind: 'appearance',
    interactionId,
    phase,
  });

  const interactionId = 'inspector-mixed-visibility:5:1914:1';
  for (const phase of ['start', 'update', 'commit']) {
    assert.equal(publish(phase, nextDocument, nextLocal, interactionId).atomic, true);
  }
  assert.equal(
    publish(
      'cancel',
      fixture.documentRecord,
      fixture.localRecord,
      'inspector-mixed-visibility:5:1914:cancel',
    ).atomic,
    true,
  );
  for (const revision of [1, 2, 3, 4]) {
    assert.deepEqual(
      deliveries.filter((entry) => entry[1] === revision).map((entry) => entry[0]),
      IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
    );
    assert.deepEqual(
      snapshots.get(revision).recordChanges.map((change) => `${change.owner}:${change.targetId}`),
      [`document:${fixture.documentRecord.id}`, `local:${fixture.localRecord.id}`],
    );
  }

  const persisted = JSON.stringify([nextDocument, nextLocal]);
  const undoRecords = [fixture.documentRecord, fixture.localRecord];
  const redoRecords = [nextDocument, nextLocal];
  assert.deepEqual(undoRecords.map((record) => record.visible), [true, false]);
  assert.deepEqual(redoRecords.map((record) => record.visible), [false, false]);
  assert.deepEqual(JSON.parse(persisted).map((record) => record.visible), [false, false]);
  assert.deepEqual(
    undoRecords.map((record) => record.visible),
    [true, false],
    'the cancellation payload retains exact pre-interaction records',
  );
});

test('Appearance does not invent a lock command', () => {
  const fixture = mixedVisibilityFixture();
  const snapshot = createAppearanceTestPresentation().read({ active: true, route: 'mixed',
    node: buildMixedInspectorSelectionAggregate(fixture.entries), editable: true }, {});
  const markup = renderAppearanceSnapshot(snapshot);
  assert.doesNotMatch(markup, /toggle-appearance-lock|aria-label="Lock/);
});
