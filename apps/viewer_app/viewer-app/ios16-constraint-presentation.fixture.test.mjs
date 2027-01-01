import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  createImmediateLocalPresentation,
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
} from '../state/immediate-local-presentation.js';

const manifest = JSON.parse(await readFile(
  new URL('../../converter_app/jobs/c31caf952c934ce0b30ef79a06014d9e/manifest.json', import.meta.url),
  'utf8',
));
const nodeById = new Map(manifest.nodes.map((node) => [node.id, node]));
const icon = nodeById.get('839:9835');

function withConstraints(horizontal, vertical) {
  return Object.freeze({
    ...icon,
    constraints: { horizontal, vertical },
    horizontalConstraint: horizontal,
    verticalConstraint: vertical,
  });
}

test('iOS Homescreen absolute icon constraint lifecycle is atomic on all five surfaces', () => {
  assert.equal(icon?.parentId, '839:9833');
  assert.equal(icon?.layoutPositioning, 'ABSOLUTE');
  assert.deepEqual(icon?.constraints, { vertical: 'CENTER' });

  const initial = withConstraints('MIN', 'CENTER');
  const committed = withConstraints('MAX', 'CENTER');
  const interactionId = 'inspector-constraint:839:9835:horizontal-right:1';
  const deliveries = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  const identities = new Map();
  const presentation = createImmediateLocalPresentation();

  IMMEDIATE_LOCAL_PRESENTATION_SURFACES.forEach((surface) => {
    presentation.subscribe(surface, (snapshot) => {
      deliveries.get(surface).push([
        snapshot.revision,
        snapshot.phase,
        snapshot.record.constraints.horizontal,
        snapshot.interactionId,
      ]);
      if (!identities.has(snapshot.revision)) {
        identities.set(snapshot.revision, snapshot);
      }
      assert.equal(identities.get(snapshot.revision), snapshot);
      assert.ok(snapshot.record.width > 0 && snapshot.record.height > 0);
      return true;
    });
  });

  for (const edit of [
    {
      previousRecord: initial,
      record: initial,
      source: 'inspector-constraint',
      phase: 'start',
    },
    {
      previousRecord: initial,
      record: committed,
      source: 'inspector-constraint',
      phase: 'commit',
    },
    {
      previousRecord: committed,
      record: initial,
      source: 'history-inspector-constraint',
      phase: 'undo',
    },
    {
      previousRecord: initial,
      record: committed,
      source: 'history-inspector-constraint',
      phase: 'redo',
    },
  ]) {
    const publication = presentation.publish({
      owner: 'document',
      targetId: icon.id,
      kind: 'layout',
      interactionId,
      ...edit,
    });
    assert.equal(publication.atomic, true);
  }

  const expected = [
    [1, 'start', 'MIN', interactionId],
    [2, 'commit', 'MAX', interactionId],
    [3, 'undo', 'MIN', interactionId],
    [4, 'redo', 'MAX', interactionId],
  ];
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    assert.deepEqual(deliveries.get(surface), expected);
  }
  assert.equal(identities.size, expected.length);

  const reloaded = JSON.parse(JSON.stringify(committed));
  assert.deepEqual(reloaded.constraints, { horizontal: 'MAX', vertical: 'CENTER' });
  assert.equal(reloaded.horizontalConstraint, 'MAX');
  assert.deepEqual(initial.constraints, { horizontal: 'MIN', vertical: 'CENTER' });
});

test('constraint no-op closes as cancel without changing its decoded record', () => {
  const baseline = withConstraints('MIN', 'CENTER');
  const interactionId = 'inspector-constraint:839:9835:horizontal-left:2';
  const phases = [];
  const presentation = createImmediateLocalPresentation();
  presentation.subscribe('canvas', (snapshot) => {
    phases.push([snapshot.phase, snapshot.record.constraints.horizontal]);
    return true;
  });
  presentation.publish({
    owner: 'document',
    targetId: icon.id,
    previousRecord: baseline,
    record: baseline,
    source: 'inspector-constraint',
    kind: 'layout',
    interactionId,
    phase: 'start',
  });
  presentation.publish({
    owner: 'document',
    targetId: icon.id,
    previousRecord: baseline,
    record: baseline,
    source: 'inspector-constraint',
    kind: 'layout',
    interactionId,
    phase: 'cancel',
  });
  assert.deepEqual(phases, [['start', 'MIN'], ['cancel', 'MIN']]);
  assert.deepEqual(baseline.constraints, { horizontal: 'MIN', vertical: 'CENTER' });
  assert.deepEqual(icon.constraints, { vertical: 'CENTER' });
});
