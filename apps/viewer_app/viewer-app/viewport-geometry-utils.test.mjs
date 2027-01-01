import assert from 'node:assert/strict';
import test from 'node:test';

import { createViewportGeometryUtils } from './viewport-geometry-utils.js';

test('sceneStageRectCached returns shared object inside cache window', () => {
  const calls = { count: 0 };
  const rect = {
    left: 10,
    top: 20,
    right: 310,
    bottom: 220,
    width: 300,
    height: 200,
  };
  let now = 100;
  const utils = createViewportGeometryUtils({
    el: {
      sceneStage: {
        getBoundingClientRect: () => {
          calls.count += 1;
          return rect;
        },
      },
    },
    canvasChromeInsets: () => ({
      left: 8,
      right: 12,
      top: 4,
      bottom: 6,
    }),
    nowProvider: () => {
      now += 10;
      return now;
    },
  });

  const first = utils.sceneStageRectCached(120);
  const second = utils.sceneStageRectCached(120);
  assert.strictEqual(first, second);
  assert.equal(calls.count, 1);
});

test('sceneStageRectCached refreshes after cache window expires', () => {
  const calls = { count: 0 };
  let now = 100;
  const utils = createViewportGeometryUtils({
    el: {
      sceneStage: {
        getBoundingClientRect: () => {
          calls.count += 1;
          return {
            left: 1,
            top: 2,
            right: 11,
            bottom: 12,
            width: 10,
            height: 10,
          };
        },
      },
    },
    canvasChromeInsets: () => ({ left: 0, right: 0, top: 0, bottom: 0 }),
    nowProvider: () => {
      now += 200;
      return now;
    },
  });

  utils.sceneStageRectCached(1);
  utils.sceneStageRectCached(1);
  assert.equal(calls.count, 2);
});

test('invalidateSceneStageRectCache refreshes geometry inside the cache window', () => {
  let left = 10;
  let now = 100;
  const utils = createViewportGeometryUtils({
    el: {
      sceneStage: {
        getBoundingClientRect: () => ({
          left,
          top: 20,
          right: left + 300,
          bottom: 220,
          width: 300,
          height: 200,
        }),
      },
    },
    canvasChromeInsets: () => ({ left: 0, right: 0, top: 0, bottom: 0 }),
    nowProvider: () => {
      now += 1;
      return now;
    },
  });

  assert.equal(utils.sceneStageRectCached(120).left, 10);
  left = 90;
  assert.equal(utils.sceneStageRectCached(120).left, 10);
  utils.invalidateSceneStageRectCache();
  assert.equal(utils.sceneStageRectCached(120).left, 90);
});

test('sceneStageCenter applies insets and half-viewport clamp', () => {
  const utils = createViewportGeometryUtils({
    el: {
      sceneStage: {
        getBoundingClientRect: () => ({
          left: 50,
          top: 60,
          width: 300,
          height: 200,
        }),
      },
    },
    canvasChromeInsets: () => ({
      left: 10,
      right: 4,
      top: 5,
      bottom: 0,
    }),
    nowProvider: () => 300,
  });

  const center = utils.sceneStageCenter();
  assert.equal(center.x, 50 + 10 + ((300 - 10 - 4) / 2));
  assert.equal(center.y, 60 + 5 + ((200 - 5 - 0) / 2));
});
