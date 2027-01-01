import assert from 'node:assert/strict';
import test from 'node:test';

import { selectionDistributionTranslations } from './selection-distribution-utils.js';

const roundMetric = (value) => Math.round(value * 1000) / 1000;

test('horizontal distribution anchors the outer visual bounds and equalizes gaps', () => {
  const translations = selectionDistributionTranslations([
    { key: 'last', rect: { x: 180, y: 20, width: 40, height: 30 } },
    { key: 'first', rect: { x: 0, y: 0, width: 20, height: 20 } },
    { key: 'middle', rect: { x: 50, y: 10, width: 30, height: 25 } },
  ], 'horizontal', { roundMetric });

  assert.deepEqual(translations, [{ key: 'middle', dx: 35, dy: 0 }]);
});

test('vertical distribution consumes projected world rectangles for rotated or mixed owners', () => {
  const translations = selectionDistributionTranslations([
    { key: 'document:a', rect: { x: 0, y: 10, w: 42, h: 30 } },
    { key: 'local:b', rect: { x: 30, y: 70, w: 50, h: 20 } },
    { key: 'document:c', rect: { x: 10, y: 170, w: 35, h: 40 } },
  ], 'vertical', { roundMetric });

  assert.deepEqual(translations, [{ key: 'local:b', dx: 0, dy: 25 }]);
});

test('distribution requires at least three valid visible rectangles', () => {
  assert.deepEqual(selectionDistributionTranslations([
    { key: 'a', rect: { x: 0, y: 0, width: 10, height: 10 } },
    { key: 'b', rect: { x: 20, y: 0, width: 10, height: 10 } },
  ]), []);
});
