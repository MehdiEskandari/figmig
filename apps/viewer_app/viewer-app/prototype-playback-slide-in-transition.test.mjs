import assert from 'node:assert/strict';
import test from 'node:test';

import {
  prototypeSlideInTransitionGeometry,
} from './prototype-playback-slide-in-transition.js';
import {
  prototypeTransitionCss,
} from './prototype-playback-utils.js';

// Extracted from the real Figma archive recorded in
// trash/figma-live-inspection/anim-007-slide-in-2026-07-29/evidence.json.
const figmaSlideInAction = {
  sourceId: '20:528',
  destinationId: '20:576',
  navigationType: 'NAVIGATE',
  connectionType: 'INTERNAL_NODE',
  transitionType: 'SLIDE_FROM_BOTTOM',
  transitionDuration: 1.2,
  easingType: 'INOUT_CUBIC',
  easingFunction: [0.42, 0, 0.58, 1],
  transitionShouldSmartAnimate: true,
  preserveScroll: false,
};

test('decoded Slide in Up keeps Figma timing and moves only the destination from below', () => {
  assert.deepEqual(prototypeTransitionCss(figmaSlideInAction), {
    durationMs: 1200,
    easing: 'cubic-bezier(0.42,0,0.58,1)',
    type: 'SLIDE_FROM_BOTTOM',
  });
  assert.deepEqual(
    prototypeSlideInTransitionGeometry(figmaSlideInAction, {
      x: 400,
      y: 80,
      width: 311,
      height: 584,
    }),
    {
      type: 'SLIDE_FROM_BOTTOM',
      clip: { x: 400, y: 80, width: 311, height: 584 },
      source: { fromX: 0, fromY: 0, toX: 0, toY: 0 },
      destination: { fromX: 0, fromY: 584, toX: 0, toY: 0 },
    },
  );
});

test('all decoded Slide-in directions translate the destination while the source stays still', () => {
  const frameRect = { x: 12, y: 24, width: 320, height: 640 };
  const expectedOffsets = {
    SLIDE_FROM_LEFT: { x: -320, y: 0 },
    SLIDE_FROM_RIGHT: { x: 320, y: 0 },
    SLIDE_FROM_TOP: { x: 0, y: -640 },
    SLIDE_FROM_BOTTOM: { x: 0, y: 640 },
  };

  for (const [transitionType, offset] of Object.entries(expectedOffsets)) {
    const geometry = prototypeSlideInTransitionGeometry(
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

test('Slide out, unrelated families, inherited keys, and invalid carriers fail closed', () => {
  for (const transitionType of [
    'SLIDE_OUT_TO_BOTTOM',
    'MOVE_OUT_TO_BOTTOM',
    'constructor',
  ]) {
    assert.equal(
      prototypeSlideInTransitionGeometry(
        { transitionType },
        { x: 0, y: 0, width: 320, height: 640 },
      ),
      null,
    );
  }
  assert.equal(
    prototypeSlideInTransitionGeometry(
      { transitionType: 'SLIDE_FROM_BOTTOM' },
      { x: 0, y: 0, width: 0, height: 640 },
    ),
    null,
  );
});
