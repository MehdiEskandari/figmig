import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  prototypeMoveInTransitionGeometry,
} from './prototype-playback-move-in-transition.js';
import {
  prototypeTransitionCss,
} from './prototype-playback-utils.js';

const fixtureUrl = new URL(
  './prototype-playback-move-in.fixture.json',
  import.meta.url,
);

test('decoded Move in Up keeps Figma timing and moves only the destination from below', async () => {
  const fixture = JSON.parse(await readFile(fixtureUrl, 'utf8'));
  const up = fixture.directions.find((entry) => entry.label === 'Up');
  const figmaMoveInAction = {
    sourceId: fixture.sourceId,
    destinationId: fixture.destinationId,
    ...fixture.action,
    transitionType: up.transitionType,
  };
  assert.deepEqual(prototypeTransitionCss(figmaMoveInAction), {
    durationMs: 1200,
    easing: 'cubic-bezier(0.42,0,0.58,1)',
    type: 'MOVE_FROM_BOTTOM',
  });
  assert.deepEqual(
    prototypeMoveInTransitionGeometry(figmaMoveInAction, {
      x: 400,
      y: 80,
      width: 311,
      height: 584,
    }),
    {
      type: 'MOVE_FROM_BOTTOM',
      clip: { x: 400, y: 80, width: 311, height: 584 },
      source: { fromX: 0, fromY: 0, toX: 0, toY: 0 },
      destination: { fromX: 0, fromY: 584, toX: 0, toY: 0 },
    },
  );
});

test('all four real Figma archives retain label, enum, and immutable source metadata', async () => {
  const fixture = JSON.parse(await readFile(fixtureUrl, 'utf8'));
  assert.deepEqual(
    fixture.directions.map(({ label, transitionType }) => [label, transitionType]),
    [
      ['Left', 'MOVE_FROM_RIGHT'],
      ['Right', 'MOVE_FROM_LEFT'],
      ['Down', 'MOVE_FROM_TOP'],
      ['Up', 'MOVE_FROM_BOTTOM'],
    ],
  );
  for (const direction of fixture.directions) {
    assert.equal(direction.byteLength, 85734977);
    assert.match(direction.sha256, /^[0-9a-f]{64}$/);
  }
});

test('all decoded Move-in directions translate the destination while the source stays still', async () => {
  const fixture = JSON.parse(await readFile(fixtureUrl, 'utf8'));
  const frameRect = { x: 12, y: 24, width: 320, height: 640 };
  const expectedOffsets = {
    MOVE_FROM_LEFT: { x: -320, y: 0 },
    MOVE_FROM_RIGHT: { x: 320, y: 0 },
    MOVE_FROM_TOP: { x: 0, y: -640 },
    MOVE_FROM_BOTTOM: { x: 0, y: 640 },
  };

  for (const { transitionType } of fixture.directions) {
    const offset = expectedOffsets[transitionType];
    const geometry = prototypeMoveInTransitionGeometry(
      { transitionType },
      frameRect,
    );
    assert.deepEqual(geometry?.source, {
      fromX: 0,
      fromY: 0,
      toX: 0,
      toY: 0,
    });
    assert.deepEqual(geometry?.destination, {
      fromX: offset.x,
      fromY: offset.y,
      toX: 0,
      toY: 0,
    });
  }
});

test('Slide in, Move out, inherited keys, and invalid carriers fail closed', () => {
  for (const transitionType of [
    'SLIDE_FROM_BOTTOM',
    'MOVE_OUT_TO_BOTTOM',
    'constructor',
  ]) {
    assert.equal(
      prototypeMoveInTransitionGeometry(
        { transitionType },
        { x: 0, y: 0, width: 320, height: 640 },
      ),
      null,
    );
  }
  assert.equal(
    prototypeMoveInTransitionGeometry(
      { transitionType: 'MOVE_FROM_BOTTOM' },
      { x: 0, y: 0, width: 0, height: 640 },
    ),
    null,
  );
});
