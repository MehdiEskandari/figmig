import assert from 'node:assert/strict';
import test from 'node:test';

import {
  prototypeTransitionCss,
} from './prototype-playback-utils.js';
import {
  prototypePushTransitionGeometry,
} from './prototype-playback-push-transition.js';

const videosPushActions = [
  { sourceId: '62:3072', destinationId: '62:3100' },
  { sourceId: '62:3101', destinationId: '62:3130' },
  { sourceId: '62:3131', destinationId: '62:3070' },
].map((record) => ({
  ...record,
  transitionType: 'PUSH_FROM_BOTTOM',
  transitionDuration: 0.3,
  easingType: 'CUSTOM_CUBIC',
  easingFunction: [0.8, 0, 0.2, 1],
}));

test('all three decoded Videos pushes preserve authored timing and vertical geometry', () => {
  for (const action of videosPushActions) {
    assert.deepEqual(prototypeTransitionCss(action), {
      durationMs: 300,
      easing: 'cubic-bezier(0.8,0,0.2,1)',
      type: 'PUSH_FROM_BOTTOM',
    });
    assert.deepEqual(
      prototypePushTransitionGeometry(action, {
        x: 400,
        y: 80,
        width: 240,
        height: 519,
      }),
      {
        type: 'PUSH_FROM_BOTTOM',
        clip: { x: 400, y: 80, width: 240, height: 519 },
        source: { fromX: 0, fromY: 0, toX: 0, toY: -519 },
        destination: { fromX: 0, fromY: 519, toX: 0, toY: 0 },
      },
      `${action.sourceId} must push to ${action.destinationId}`,
    );
  }
});

test('all Push directions move the source and destination together in the labeled direction', () => {
  const frameRect = { x: 12, y: 24, width: 320, height: 640 };
  const expectedGeometry = {
    PUSH_FROM_RIGHT: {
      source: { fromX: 0, fromY: 0, toX: -320, toY: 0 },
      destination: { fromX: 320, fromY: 0, toX: 0, toY: 0 },
    },
    PUSH_FROM_LEFT: {
      source: { fromX: 0, fromY: 0, toX: 320, toY: 0 },
      destination: { fromX: -320, fromY: 0, toX: 0, toY: 0 },
    },
    PUSH_FROM_TOP: {
      source: { fromX: 0, fromY: 0, toX: 0, toY: 640 },
      destination: { fromX: 0, fromY: -640, toX: 0, toY: 0 },
    },
    PUSH_FROM_BOTTOM: {
      source: { fromX: 0, fromY: 0, toX: 0, toY: -640 },
      destination: { fromX: 0, fromY: 640, toX: 0, toY: 0 },
    },
  };

  for (const [transitionType, expected] of Object.entries(expectedGeometry)) {
    const geometry = prototypePushTransitionGeometry(
      { transitionType },
      frameRect,
    );
    assert.deepEqual(geometry?.source, expected.source);
    assert.deepEqual(geometry?.destination, expected.destination);
  }
});

test('non-push and invalid carriers fail closed without transition geometry', () => {
  assert.equal(
    prototypePushTransitionGeometry(
      { transitionType: 'DISSOLVE' },
      { x: 0, y: 0, width: 240, height: 519 },
    ),
    null,
  );
  assert.equal(
    prototypePushTransitionGeometry(
      { transitionType: 'PUSH_FROM_BOTTOM' },
      { x: 0, y: 0, width: 0, height: 519 },
    ),
    null,
  );
  assert.equal(
    prototypePushTransitionGeometry(
      { transitionType: 'constructor' },
      { x: 0, y: 0, width: 240, height: 519 },
    ),
    null,
  );
});
