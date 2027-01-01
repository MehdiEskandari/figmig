import assert from 'node:assert/strict';
import test from 'node:test';

import { createTouchViewportGestureController } from './touch-viewport-gesture-controller.js';

function touchEvent(type, pointerId, x, y, overrides = {}) {
  return {
    type,
    pointerType: 'touch',
    pointerId,
    button: 0,
    clientX: x,
    clientY: y,
    prevented: false,
    stopped: false,
    preventDefault() {
      this.prevented = true;
    },
    stopImmediatePropagation() {
      this.stopped = true;
    },
    ...overrides,
  };
}

function harness(overrides = {}) {
  const captures = new Set();
  const viewport = {
    addEventListener() {},
    removeEventListener() {},
    setPointerCapture(pointerId) {
      captures.add(pointerId);
    },
    releasePointerCapture(pointerId) {
      captures.delete(pointerId);
    },
  };
  const pans = [];
  const pinches = [];
  const longPresses = [];
  const ends = [];
  const timers = [];
  const controller = createTouchViewportGestureController({
    viewport,
    onPan: (value) => pans.push(value),
    onPinch: (value) => pinches.push(value),
    onLongPress: (value) => longPresses.push(value),
    onGestureEnd: (value) => ends.push(value),
    setTimeoutFn: (callback) => {
      timers.push(callback);
      return timers.length;
    },
    clearTimeoutFn: () => {},
    ...overrides,
  });
  return {
    controller,
    captures,
    pans,
    pinches,
    longPresses,
    ends,
    timers,
  };
}

test('one-finger touch pans after the movement threshold', () => {
  const test = harness();
  test.controller.handlePointerDown(touchEvent('pointerdown', 1, 100, 100));
  test.controller.handlePointerMove(touchEvent('pointermove', 1, 104, 103));
  assert.equal(test.pans.length, 0);
  test.controller.handlePointerMove(touchEvent('pointermove', 1, 116, 112));
  assert.deepEqual(
    { x: test.pans[0].panX, y: test.pans[0].panY },
    { x: 16, y: 12 },
  );
  test.controller.handlePointerMove(touchEvent('pointermove', 1, 121, 114));
  assert.deepEqual(
    { x: test.pans[1].panX, y: test.pans[1].panY },
    { x: 5, y: 2 },
  );
  test.controller.handlePointerUp(touchEvent('pointerup', 1, 121, 114));
  assert.equal(test.ends[0].moved, true);
  assert.equal(test.captures.size, 0);
});

test('two-finger touch emits centroid pan and pinch scale', () => {
  const test = harness();
  test.controller.handlePointerDown(touchEvent('pointerdown', 1, 100, 100));
  test.controller.handlePointerDown(touchEvent('pointerdown', 2, 200, 100));
  test.controller.handlePointerMove(touchEvent('pointermove', 2, 220, 110));
  assert.equal(test.pinches.length, 1);
  assert.ok(test.pinches[0].factor > 1.19 && test.pinches[0].factor < 1.21);
  assert.deepEqual(
    { x: test.pinches[0].panX, y: test.pinches[0].panY },
    { x: 10, y: 5 },
  );
  test.controller.handlePointerUp(touchEvent('pointerup', 2, 220, 110));
  test.controller.handlePointerUp(touchEvent('pointerup', 1, 100, 100));
  assert.equal(test.ends[0].pinched, true);
});

test('pinch reversal hands off to one-finger pan without replaying prior movement', () => {
  const test = harness();
  test.controller.handlePointerDown(touchEvent('pointerdown', 1, 100, 100));
  test.controller.handlePointerDown(touchEvent('pointerdown', 2, 200, 100));
  test.controller.handlePointerMove(touchEvent('pointermove', 2, 220, 100));
  test.controller.handlePointerMove(touchEvent('pointermove', 2, 200, 100));

  assert.equal(test.pinches.length, 2);
  assert.equal(test.pinches[0].factor, 1.2);
  assert.ok(Math.abs(test.pinches[1].factor - (1 / 1.2)) < 1e-12);
  assert.deepEqual(
    test.pinches.map(({ panX, panY }) => ({ panX, panY })),
    [{ panX: 10, panY: 0 }, { panX: -10, panY: 0 }],
  );

  test.controller.handlePointerUp(touchEvent('pointerup', 2, 200, 100));
  test.controller.handlePointerMove(touchEvent('pointermove', 1, 106, 104));
  assert.deepEqual(
    test.pans.map(({ panX, panY }) => ({ panX, panY })),
    [{ panX: 6, panY: 4 }],
  );
  test.controller.handlePointerCancel(touchEvent('pointercancel', 1, 106, 104));
  assert.deepEqual(test.ends[0], {
    moved: true,
    pinched: true,
    longPressed: false,
    cancelled: true,
    totalPanX: 6,
    totalPanY: 4,
  });
});

test('stationary touch opens the long-press action and movement cancels it', () => {
  const first = harness();
  first.controller.handlePointerDown(touchEvent('pointerdown', 1, 80, 90));
  first.timers[0]();
  assert.deepEqual(first.longPresses, [{ clientX: 80, clientY: 90, pointerId: 1 }]);
  first.controller.handlePointerUp(touchEvent('pointerup', 1, 80, 90));
  assert.equal(first.ends[0].longPressed, true);

  const second = harness();
  second.controller.handlePointerDown(touchEvent('pointerdown', 2, 40, 50));
  second.controller.handlePointerMove(touchEvent('pointermove', 2, 60, 50));
  second.timers[0]();
  assert.equal(second.longPresses.length, 0);
});

test('non-touch and excluded targets remain available to existing controls', () => {
  const test = harness({
    isEligibleTarget: (event) => event.allowed === true,
  });
  const mouse = touchEvent('pointerdown', 1, 0, 0, { pointerType: 'mouse', allowed: true });
  const excluded = touchEvent('pointerdown', 2, 0, 0, { allowed: false });
  assert.equal(test.controller.handlePointerDown(mouse), false);
  assert.equal(test.controller.handlePointerDown(excluded), false);
  assert.equal(mouse.prevented, false);
  assert.equal(excluded.prevented, false);
});

test('touch consumes the final release displacement exactly once, ignoring duplicate and cancelled samples', () => {
  const { controller, pans, ends } = harness();
  controller.handlePointerDown(touchEvent('pointerdown', 1, 40, 50));
  controller.handlePointerMove(touchEvent('pointermove', 1, 52, 50));
  controller.handlePointerMove(touchEvent('pointermove', 1, 52, 50));
  controller.handlePointerUp(touchEvent('pointerup', 1, 54, 51));
  assert.deepEqual(pans.map(p => [p.panX, p.panY]), [[12, 0], [2, 1]]);
  assert.equal(ends[0].totalPanX, 14);
  controller.handlePointerDown(touchEvent('pointerdown', 2, 40, 50));
  controller.handlePointerCancel(touchEvent('pointercancel', 2, 0, 0));
  assert.equal(ends[1].totalPanX, 0);
});

test('page changes release touches and retire pending long presses before the next gesture', () => {
  const { controller, captures, longPresses, timers, ends } = harness();
  controller.handlePointerDown(touchEvent('pointerdown', 1, 25, 30));
  controller.cancel();
  timers[0]();
  assert.equal(controller.snapshot().active, false);
  assert.equal(captures.size, 0);
  assert.equal(longPresses.length, 0);
  assert.equal(controller.handlePointerUp(touchEvent('pointerup', 1, 60, 30)), false);
  assert.equal(ends.length, 0);
  controller.handlePointerDown(touchEvent('pointerdown', 2, 45, 50));
  timers[1]();
  assert.deepEqual(longPresses, [{ clientX: 45, clientY: 50, pointerId: 2 }]);
});
