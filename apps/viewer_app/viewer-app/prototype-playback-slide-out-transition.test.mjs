import assert from 'node:assert/strict';
import test from 'node:test';

import {
  prototypeSlideOutTransitionGeometry,
} from './prototype-playback-slide-out-transition.js';
import {
  prototypeTransitionCss,
} from './prototype-playback-utils.js';

// Extracted from the real Figma archive recorded in
// trash/figma-live-inspection/anim-008-slide-out-2026-07-29/evidence.json.
const figmaSlideOutAction = {
  sourceId: '20:528',
  destinationId: '20:576',
  navigationType: 'NAVIGATE',
  connectionType: 'INTERNAL_NODE',
  transitionType: 'SLIDE_OUT_TO_BOTTOM',
  transitionDuration: 1.2,
  easingType: 'INOUT_CUBIC',
  easingFunction: [0.42, 0, 0.58, 1],
  transitionShouldSmartAnimate: true,
  preserveScroll: false,
};

test('decoded Slide out Up keeps Figma timing and moves the dissolving source toward the bottom', () => {
  assert.deepEqual(prototypeTransitionCss(figmaSlideOutAction), {
    durationMs: 1200,
    easing: 'cubic-bezier(0.42,0,0.58,1)',
    type: 'SLIDE_OUT_TO_BOTTOM',
  });
  assert.deepEqual(
    prototypeSlideOutTransitionGeometry(figmaSlideOutAction, {
      x: 400,
      y: 80,
      width: 311,
      height: 584,
    }),
    {
      type: 'SLIDE_OUT_TO_BOTTOM',
      clip: { x: 400, y: 80, width: 311, height: 584 },
      source: { fromX: 0, fromY: 0, toX: 0, toY: 584 },
      destination: { fromX: 0, fromY: 0, toX: 0, toY: 0 },
    },
  );
});

test('all decoded Slide-out directions translate the source while the destination stays still', () => {
  const frameRect = { x: 12, y: 24, width: 320, height: 640 };
  const expectedOffsets = {
    SLIDE_OUT_TO_LEFT: { x: -320, y: 0 },
    SLIDE_OUT_TO_RIGHT: { x: 320, y: 0 },
    SLIDE_OUT_TO_TOP: { x: 0, y: -640 },
    SLIDE_OUT_TO_BOTTOM: { x: 0, y: 640 },
  };

  for (const [transitionType, offset] of Object.entries(expectedOffsets)) {
    const geometry = prototypeSlideOutTransitionGeometry(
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

test('Slide in, Move out, unrelated families, inherited keys, and invalid carriers fail closed', () => {
  for (const transitionType of [
    'SLIDE_FROM_BOTTOM',
    'MOVE_OUT_TO_BOTTOM',
    'PUSH_FROM_BOTTOM',
    'constructor',
  ]) {
    assert.equal(
      prototypeSlideOutTransitionGeometry(
        { transitionType },
        { x: 0, y: 0, width: 320, height: 640 },
      ),
      null,
    );
  }
  assert.equal(
    prototypeSlideOutTransitionGeometry(
      { transitionType: 'SLIDE_OUT_TO_BOTTOM' },
      { x: 0, y: 0, width: 320, height: 0 },
    ),
    null,
  );
});
