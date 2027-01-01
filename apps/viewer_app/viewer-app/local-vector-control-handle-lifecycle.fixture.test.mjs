import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
  createImmediateLocalPresentation,
} from '../state/immediate-local-presentation.js';
import { localVectorWithDraggedControlHandle } from './local-vector-control-handle-utils.js';

const manifest = JSON.parse(await readFile(
  new URL('../../converter_app/jobs/333ff5678878/manifest.json', import.meta.url),
  'utf8',
));
const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const viewerCss = await readFile(new URL('../viewer.css', import.meta.url), 'utf8');
const stateSource = await readFile(new URL('../state/create-state.js', import.meta.url), 'utf8');
const decodedFixture = manifest.nodes.find((node) => node.id === '4917:8509');
const roundMetric = (value) => Math.round(Number(value) * 100) / 100;

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0, `missing source marker: ${startMarker}`);
  assert.ok(end > start, `missing source marker after ${startMarker}: ${endMarker}`);
  return viewerSource.slice(start, end);
}

function fixture(mirrorMode = 'ANGLE_AND_LENGTH') {
  assert.ok(decodedFixture, 'expected decoded iOS vector 4917:8509');
  return {
    id: `local-vector-control:${decodedFixture.id}`,
    pageId: decodedFixture.pageId,
    kind: 'pen',
    closed: true,
    points: [
      {
        x: decodedFixture.x,
        y: decodedFixture.y,
        mirrorMode,
        controlIn: { x: decodedFixture.x - 4, y: decodedFixture.y },
        controlOut: { x: decodedFixture.x + 4, y: decodedFixture.y },
      },
      { x: decodedFixture.x + decodedFixture.width, y: decodedFixture.y },
    ],
  };
}

test('committed local control drag applies NONE, ANGLE, and ANGLE_AND_LENGTH reflection semantics', () => {
  const target = { x: decodedFixture.x + 6, y: decodedFixture.y + 8 };
  const none = localVectorWithDraggedControlHandle(
    fixture('NONE'), 0, 'out', target, { roundMetric },
  );
  const angle = localVectorWithDraggedControlHandle(
    fixture('ANGLE'), 0, 'out', target, { roundMetric },
  );
  const exact = localVectorWithDraggedControlHandle(
    fixture('ANGLE_AND_LENGTH'), 0, 'out', target, { roundMetric },
  );

  assert.deepEqual(none.points[0].controlOut, target);
  assert.deepEqual(none.points[0].controlIn, { x: decodedFixture.x - 4, y: decodedFixture.y });
  assert.deepEqual(angle.points[0].controlIn, {
    x: decodedFixture.x - 2.4,
    y: decodedFixture.y - 3.2,
  });
  assert.deepEqual(exact.points[0].controlIn, {
    x: decodedFixture.x - 6,
    y: decodedFixture.y - 8,
  });
  assert.equal(angle.points[0].mirrorMode, 'ANGLE');
  assert.equal(exact.points[0].mirrorMode, 'ANGLE_AND_LENGTH');
});

test('committed control lifecycle owns pointer routing and one atomic terminal publication', () => {
  const start = sourceBetween(
    'function startLocalControlPointDrag(objectId, pointIndex, controlKind, event)',
    'function cancelLocalControlPointDrag(event = null)',
  );
  const cancel = sourceBetween(
    'function cancelLocalControlPointDrag(event = null)',
    'function updateLocalControlPointDrag(event)',
  );
  const update = sourceBetween(
    'function updateLocalControlPointDrag(event)',
    'function finishLocalControlPointDrag(event = null)',
  );
  const finish = sourceBetween(
    'function finishLocalControlPointDrag(event = null)',
    'function connectorEndpointTargetAtWorldPoint(connector, worldPoint)',
  );

  assert.match(stateSource, /localControlPointDrag: null/);
  assert.match(viewerCss, /\.local-pen-control-handle\s*\{[^}]*pointer-events:\s*all[^}]*cursor:\s*move/s);
  assert.match(viewerSource, /data-local-pen-control-object/);
  assert.match(viewerSource, /startLocalControlPointDrag\(/);
  assert.match(viewerSource, /cancelLocalControlPointDrag\(event\)/);
  assert.match(viewerSource, /finishLocalControlPointDrag\(event\)/);
  assert.match(start, /pushLocalMutationHistorySnapshot\('edit pen control handle'\)/);
  assert.match(start, /state\.selectedVectorPointIndices = \[normalizedIndex\]/);
  assert.match(start, /source: 'canvas-pen-control'[\s\S]*phase: 'start'/);
  assert.match(update, /localVectorWithDraggedControlHandle\(/);
  assert.match(update, /syncLocalObjectBranchRecordsFast\(/);
  assert.match(update, /phase: 'update'/);
  assert.doesNotMatch(update, /renderCanvas\(|requestAnimationFrame/);
  assert.match(cancel, /syncLocalObjectBranchRecordsFast\(/);
  assert.match(cancel, /phase: 'cancel'/);
  assert.match(cancel, /restoreLocalHistoryCursor\(dragState\.historyCursor\)/);
  assert.match(finish, /phase: 'commit'/);
  assert.match(finish, /persistLocalScene\(\)/);
  assert.match(finish, /restoreLocalHistoryCursor\(dragState\.historyCursor\)/);
  assert.ok(finish.indexOf("phase: 'commit'") < finish.indexOf('persistLocalScene()'));
});

test('control changes stay nonblank and coherent through cancel, commit, undo, redo, and reload', () => {
  const original = fixture('ANGLE_AND_LENGTH');
  const changed = localVectorWithDraggedControlHandle(
    original,
    0,
    'out',
    { x: decodedFixture.x + 6, y: decodedFixture.y + 8 },
    { roundMetric },
  );
  const deliveries = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  const presentation = createImmediateLocalPresentation({
    derive: (record) => ({
      inspectorNode: record,
      worldRect: {
        x: decodedFixture.x,
        y: decodedFixture.y,
        width: decodedFixture.width,
        height: decodedFixture.height,
      },
    }),
  });
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presentation.subscribe(surface, (snapshot) => {
      assert.ok(snapshot.record.points[0].controlIn);
      assert.ok(snapshot.record.points[0].controlOut);
      deliveries.get(surface).push(snapshot.phase);
      return true;
    });
  }
  const publish = (record, phase) => presentation.publish({
    owner: 'local',
    targetId: record.id,
    record,
    source: 'canvas-pen-control',
    kind: 'vector',
    interactionId: `control-${phase}`,
    phase,
  });

  publish(original, 'start');
  publish(changed, 'update');
  publish(original, 'cancel');
  publish(original, 'start');
  publish(changed, 'update');
  publish(changed, 'commit');
  publish(original, 'undo');
  publish(changed, 'redo');
  const reloaded = JSON.parse(JSON.stringify(changed));
  publish(reloaded, 'reload');

  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    assert.deepEqual(deliveries.get(surface), [
      'start', 'update', 'cancel', 'start', 'update', 'commit', 'undo', 'redo', 'update',
    ]);
  }
  assert.deepEqual(reloaded.points[0], changed.points[0]);
});
