import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  prototypeMoveOutTransitionGeometry,
} from './prototype-playback-move-out-transition.js';
import {
  prototypeTransitionCss,
} from './prototype-playback-utils.js';

const fixtureUrl = new URL(
  './prototype-playback-move-out.fixture.json',
  import.meta.url,
);

test('decoded Move out Up keeps Figma timing and moves the source down over a stationary destination', async () => {
  const fixture = JSON.parse(await readFile(fixtureUrl, 'utf8'));
  const figmaMoveOutAction = {
    sourceId: fixture.sourceId,
    destinationId: fixture.destinationId,
    ...fixture.decodedAction,
  };
  assert.deepEqual(prototypeTransitionCss(figmaMoveOutAction), {
    durationMs: 1200,
    easing: 'cubic-bezier(0.42,0,0.58,1)',
    type: 'MOVE_OUT_TO_BOTTOM',
  });
  assert.deepEqual(
    prototypeMoveOutTransitionGeometry(figmaMoveOutAction, {
      x: 400,
      y: 80,
      width: 311,
      height: 584,
    }),
    {
      type: 'MOVE_OUT_TO_BOTTOM',
      clip: { x: 400, y: 80, width: 311, height: 584 },
      source: { fromX: 0, fromY: 0, toX: 0, toY: 584 },
      destination: { fromX: 0, fromY: 0, toX: 0, toY: 0 },
    },
  );
});

test('the positive archive and fresh live authoring state remain exact and immutable', async () => {
  const fixture = JSON.parse(await readFile(fixtureUrl, 'utf8'));
  assert.deepEqual({
    byteLength: fixture.archiveByteLength,
    sha256: fixture.archiveSha256,
    sourceId: fixture.sourceId,
    destinationId: fixture.destinationId,
    interactionId: fixture.interactionId,
    trigger: fixture.event.interactionType,
    transitionType: fixture.decodedAction.transitionType,
    directions: fixture.liveAuthoring.availableDirections,
    restored: fixture.referenceRestored,
  }, {
    byteLength: 85734976,
    sha256: '848042774bf25002fe2e371eedbf56cc01620b3d55ff5ba708317b55c6461f57',
    sourceId: '20:528',
    destinationId: '20:576',
    interactionId: '20:1040',
    trigger: 'DRAG',
    transitionType: 'MOVE_OUT_TO_BOTTOM',
    directions: ['Left', 'Right', 'Down', 'Up'],
    restored: {
      animation: 'Slide in',
      direction: 'Up',
      durationMs: 1200,
    },
  });
});

test('all decoded Move out directions translate only the source frame', () => {
  const frameRect = { x: 12, y: 24, width: 320, height: 640 };
  const expectedOffsets = {
    MOVE_OUT_TO_LEFT: { x: -320, y: 0 },
    MOVE_OUT_TO_RIGHT: { x: 320, y: 0 },
    MOVE_OUT_TO_TOP: { x: 0, y: -640 },
    MOVE_OUT_TO_BOTTOM: { x: 0, y: 640 },
  };

  for (const [transitionType, offset] of Object.entries(expectedOffsets)) {
    const geometry = prototypeMoveOutTransitionGeometry(
      { transitionType },
      frameRect,
    );
    assert.deepEqual(geometry?.source, {
      fromX: 0,
      fromY: 0,
      toX: offset.x,
      toY: offset.y,
    });
    assert.deepEqual(geometry?.destination, {
      fromX: 0,
      fromY: 0,
      toX: 0,
      toY: 0,
    });
  }
});

test('unimplemented families and invalid carriers fail closed', () => {
  assert.equal(
    prototypeMoveOutTransitionGeometry(
      { transitionType: 'SLIDE_OUT_TO_BOTTOM' },
      { x: 0, y: 0, width: 320, height: 640 },
    ),
    null,
  );
  assert.equal(
    prototypeMoveOutTransitionGeometry(
      { transitionType: 'MOVE_OUT' },
      { x: 0, y: 0, width: 320, height: 640 },
    ),
    null,
  );
  assert.equal(
    prototypeMoveOutTransitionGeometry(
      { transitionType: 'constructor' },
      { x: 0, y: 0, width: 320, height: 640 },
    ),
    null,
  );
  assert.equal(
    prototypeMoveOutTransitionGeometry(
      { transitionType: 'MOVE_OUT_TO_BOTTOM' },
      { x: 0, y: 0, width: 320, height: 0 },
    ),
    null,
  );
});
