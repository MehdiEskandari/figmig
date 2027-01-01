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


function mixedBlendFixture() {
  const decoded = iosManifest.nodes.find((node) => node?.id === '1324:20950');
  assert.ok(decoded, 'missing decoded iOS blend-mode fixture');
  assert.deepEqual(
    [
      decoded.name,
      decoded.type,
      decoded.pageId,
      decoded.width,
      decoded.height,
      decoded.blendMode,
      decoded.locked,
      decoded.visible,
    ],
    ['✏️ Date', 'TEXT', '0:2', 155, 24, 'SOFT_LIGHT', false, true],
  );
  const documentRecord = Object.freeze(structuredClone(decoded));
  const localRecord = Object.freeze({
    ...structuredClone(decoded),
    id: `local-blend:${decoded.id}`,
    kind: 'text',
    label: `${decoded.name} local mirror`,
    blendMode: 'NORMAL',
  });
  const entries = [
    {
      owner: 'document',
      sourceId: documentRecord.id,
      pageId: documentRecord.pageId,
      record: documentRecord,
      inspectorNode: documentRecord,
      primary: true,
      locked: false,
    },
    {
      owner: 'local',
      sourceId: localRecord.id,
      pageId: localRecord.pageId,
      record: localRecord,
      inspectorNode: localRecord,
      primary: false,
      locked: false,
    },
  ];
  return { documentRecord, entries, localRecord };
}

test('decoded iOS and local mirror expose a truthful mixed Appearance blend state', () => {
  const fixture = mixedBlendFixture();
  const aggregate = buildMixedInspectorSelectionAggregate(fixture.entries);
  assert.equal(aggregate.__mixedSelection, true);
  assert.deepEqual(aggregate.__mixedSelectionValues.blendMode, { kind: 'mixed' });
  assert.equal(aggregate.blendMode, undefined);

  const view = createAppearanceTestPresentation().read({ active: true, route: 'mixed-text', node: aggregate, editable: true }, {});
  assert.equal(view.blend.mixed, true);
  assert.equal(view.blend.label, 'Mixed');
  assert.match(renderAppearanceSnapshot(view), /Mixed/);
});

test('installed mixed Blend captures complete records before writing, cancels untouched menus, and commits one history entry', () => {
  const fixture = mixedBlendFixture(), h = createInstalledAppearanceHarness({ fixtureEntries: fixture.entries });
  const before = structuredClone({ nodes: [...h.documents.values()], locals: h.state.localObjects });
  const operation = h.operation(), token = h.owner.beginBlend(operation);
  assert.ok(token);
  assert.equal(h.owner.cancelBlend(token, operation), false, 'Untouched menu release is not a committed mutation');
  assert.equal(h.owner.result(token).status, 'unchanged');
  assert.deepEqual([...h.documents.values()], before.nodes);
  assert.deepEqual(h.state.localObjects, before.locals);
  assert.equal(h.localHistory.undo.length, 0);
  const next = h.owner.beginBlend(h.operation());
  assert.equal(h.owner.chooseBlend(next, 'MULTIPLY', h.operation()), true);
  const capture = h.events.find(event => event[0] === 'prepare-records');
  assert.deepEqual(capture.slice(1), [before.nodes.map(node => [node.id, node]), before.locals.map(node => [node.id, node])]);
  assert.ok(h.events.indexOf(capture) < h.events.findIndex(event => event[0] === 'install'));
  assert.equal(h.localHistory.undo.length, 1);
  assert.deepEqual(h.localHistory.undo[0].nodes, before.nodes);
  assert.deepEqual(h.localHistory.undo[0].localObjects, before.locals);
  assert.deepEqual([...h.documents.values()], before.nodes.map(node => ({ ...node, blendMode: 'MULTIPLY', blendModeApplied: true })));
  assert.deepEqual(h.state.localObjects, before.locals.map(node => ({ ...node, blendMode: 'MULTIPLY', blendModeApplied: true })));
});

test('mixed Blend record transport is atomic across five surfaces and preserves serialized before/after values', () => {
  const fixture = mixedBlendFixture();
  const nextDocument = Object.freeze({
    ...fixture.documentRecord,
    blendMode: 'MULTIPLY',
    blendModeApplied: true,
  });
  const nextLocal = Object.freeze({
    ...fixture.localRecord,
    blendMode: 'MULTIPLY',
    blendModeApplied: true,
  });
  const presenter = createImmediateLocalPresentation();
  const snapshots = new Map();
  const deliveries = [];
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presenter.subscribe(surface, (snapshot) => {
      const existing = snapshots.get(snapshot.revision);
      if (existing) {
        assert.equal(snapshot, existing, `${surface} must consume the identical blend snapshot`);
      } else {
        snapshots.set(snapshot.revision, snapshot);
      }
      deliveries.push([surface, snapshot.revision, snapshot.phase]);
      return true;
    });
  }

  const interactionId = 'inspector-mixed-blend-mode:1324:20950:1';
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
    source: 'inspector-mixed-blend-mode',
    kind: 'appearance',
    interactionId,
    phase,
  });

  assert.equal(publish(fixture.documentRecord, fixture.localRecord, 'start').atomic, true);
  assert.equal(publish(nextDocument, nextLocal, 'update').atomic, true);
  assert.equal(publish(nextDocument, nextLocal, 'commit').atomic, true);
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

  const cancel = publish(fixture.documentRecord, fixture.localRecord, 'cancel');
  assert.equal(cancel.atomic, true);
  assert.deepEqual(
    cancel.snapshot.recordChanges.map((change) => change.record.blendMode),
    ['SOFT_LIGHT', 'NORMAL'],
  );

  const history = [[fixture.documentRecord, fixture.localRecord]];
  const committed = [nextDocument, nextLocal];
  const persisted = JSON.stringify(committed);
  assert.equal(history.length, 1);
  assert.deepEqual(committed.map((record) => record.blendMode), ['MULTIPLY', 'MULTIPLY']);
  assert.deepEqual(JSON.parse(persisted).map((record) => record.blendMode), ['MULTIPLY', 'MULTIPLY']);
  assert.deepEqual(history[0].map((record) => record.blendMode), ['SOFT_LIGHT', 'NORMAL']);
});
