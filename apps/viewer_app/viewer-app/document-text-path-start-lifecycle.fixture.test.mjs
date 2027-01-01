import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  createImmediateLocalPresentation,
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
} from '../state/immediate-local-presentation.js';
import {
  textOnPathData,
  textOnPathSourceEligible,
  textOnPathSourceSnapshot,
} from './text-on-path-utils.js';

const manifest = JSON.parse(await readFile(
  new URL(
    '../../converter_app/jobs/c31caf952c934ce0b30ef79a06014d9e/manifest.json',
    import.meta.url,
  ),
  'utf8',
));
const nodeById = new Map(manifest.nodes.map((node) => [node.id, node]));
const pageById = new Map(manifest.pages.map((page) => [page.id, page]));
const decodedPathFixture = nodeById.get('5:1251');

function textPathRecord(startOffset) {
  const pathSnapshot = textOnPathSourceSnapshot(decodedPathFixture, {
    x: decodedPathFixture.x + decodedPathFixture.width,
    y: decodedPathFixture.y + (decodedPathFixture.height * 0.5),
  });
  return Object.freeze({
    ...decodedPathFixture,
    ...pathSnapshot,
    type: 'TEXT',
    kind: 'TEXT',
    shapeType: 'TEXT_ON_PATH',
    textOnPath: true,
    text: 'Text on path',
    characters: 'Text on path',
    textPathStartOffset: startOffset,
  });
}

test('decoded Components ellipse is a real reachable document text-path fixture', () => {
  assert.ok(decodedPathFixture);
  assert.equal(pageById.get(decodedPathFixture.pageId)?.name, '🧱 Components');
  assert.deepEqual(
    [
      decodedPathFixture.id,
      decodedPathFixture.parentId,
      decodedPathFixture.name,
      decodedPathFixture.type,
      decodedPathFixture.x,
      decodedPathFixture.y,
      decodedPathFixture.width,
      decodedPathFixture.height,
      decodedPathFixture.visible,
      decodedPathFixture.locked,
    ],
    ['5:1251', '5:1250', 'Background', 'ELLIPSE', 1864, 6482, 90, 90, true, false],
  );
  assert.equal(textOnPathSourceEligible(decodedPathFixture), true);
  assert.equal(
    decodedPathFixture.vectorPaths[0].svgPath,
    'M 90 45 C 90 69.85 69.85 90 45 90 C 20.15 90 0 69.85 0 45 C 0 20.15 20.15 0 45 0 C 69.85 0 90 20.15 90 45 Z',
  );
});

test('document text-path start lifecycle is one synchronous nonblank snapshot on all five surfaces', () => {
  const initial = textPathRecord(0);
  const cancelledDraft = textPathRecord(18.5);
  const committed = textPathRecord(42.5);
  const deliveries = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  const snapshotIdentities = new Map();
  const presentation = createImmediateLocalPresentation();
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES.forEach((surface) => {
    presentation.subscribe(surface, (snapshot) => {
      deliveries.get(surface).push({
        revision: snapshot.revision,
        interactionId: snapshot.interactionId,
        phase: snapshot.phase,
        offset: snapshot.record.textPathStartOffset,
        source: snapshot.source,
      });
      if (!snapshotIdentities.has(snapshot.revision)) {
        snapshotIdentities.set(snapshot.revision, snapshot);
      }
      assert.equal(snapshotIdentities.get(snapshot.revision), snapshot);
      assert.equal(snapshot.record.textOnPath, true);
      assert.ok(snapshot.record.width > 0 && snapshot.record.height > 0);
      assert.ok(textOnPathData(snapshot.record).startsWith('M '));
      return true;
    });
  });

  for (const edit of [
    {
      previousRecord: initial,
      record: initial,
      interactionId: 'document-text-path-start:5:1251:pointer-7',
      phase: 'start',
      source: 'canvas-text-path-start',
    },
    {
      previousRecord: initial,
      record: cancelledDraft,
      interactionId: 'document-text-path-start:5:1251:pointer-7',
      phase: 'update',
      source: 'canvas-text-path-start',
    },
    {
      previousRecord: cancelledDraft,
      record: initial,
      interactionId: 'document-text-path-start:5:1251:pointer-7',
      phase: 'cancel',
      source: 'canvas-text-path-start',
    },
    {
      previousRecord: initial,
      record: initial,
      interactionId: 'document-text-path-start:5:1251:pointer-8',
      phase: 'start',
      source: 'canvas-text-path-start',
    },
    {
      previousRecord: initial,
      record: committed,
      interactionId: 'document-text-path-start:5:1251:pointer-8',
      phase: 'update',
      source: 'canvas-text-path-start',
    },
    {
      previousRecord: committed,
      record: committed,
      interactionId: 'document-text-path-start:5:1251:pointer-8',
      phase: 'commit',
      source: 'canvas-text-path-start',
    },
    {
      previousRecord: committed,
      record: initial,
      interactionId: 'document-text-path-start:5:1251:pointer-8',
      phase: 'undo',
      source: 'history-text-path-start',
    },
    {
      previousRecord: initial,
      record: committed,
      interactionId: 'document-text-path-start:5:1251:pointer-8',
      phase: 'redo',
      source: 'history-text-path-start',
    },
  ]) {
    const publication = presentation.publish({
      owner: 'document',
      targetId: decodedPathFixture.id,
      kind: 'text',
      ...edit,
    });
    assert.equal(publication.atomic, true);
    assert.equal(publication.timing.withinBudget, true);
  }

  const expected = [
    [1, 'document-text-path-start:5:1251:pointer-7', 'start', 0, 'canvas-text-path-start'],
    [2, 'document-text-path-start:5:1251:pointer-7', 'update', 18.5, 'canvas-text-path-start'],
    [3, 'document-text-path-start:5:1251:pointer-7', 'cancel', 0, 'canvas-text-path-start'],
    [4, 'document-text-path-start:5:1251:pointer-8', 'start', 0, 'canvas-text-path-start'],
    [5, 'document-text-path-start:5:1251:pointer-8', 'update', 42.5, 'canvas-text-path-start'],
    [6, 'document-text-path-start:5:1251:pointer-8', 'commit', 42.5, 'canvas-text-path-start'],
    [7, 'document-text-path-start:5:1251:pointer-8', 'undo', 0, 'history-text-path-start'],
    [8, 'document-text-path-start:5:1251:pointer-8', 'redo', 42.5, 'history-text-path-start'],
  ];
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    assert.deepEqual(
      deliveries.get(surface).map((event) => [
        event.revision,
        event.interactionId,
        event.phase,
        event.offset,
        event.source,
      ]),
      expected,
    );
  }
  assert.equal(snapshotIdentities.size, expected.length);

  const reloaded = JSON.parse(JSON.stringify(committed));
  assert.equal(reloaded.textPathStartOffset, 42.5);
  assert.equal(reloaded.textOnPath, true);
  assert.ok(textOnPathData(reloaded).startsWith('M '));
  assert.equal(initial.textPathStartOffset, 0);
});
