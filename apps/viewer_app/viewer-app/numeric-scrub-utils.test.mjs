import assert from 'node:assert/strict';
import test from 'node:test';

import {
  NUMERIC_SCRUB_SPEED_TIERS,
  NUMERIC_SCRUB_VALUE_PX_PER_UNIT,
  numericScrubSpeedMultiplier,
  numericScrubValueFromDelta,
  scrubStep,
} from './numeric-scrub-utils.js';

test('numeric scrub tiers and constants keep expected behavior', () => {
  assert.equal(NUMERIC_SCRUB_VALUE_PX_PER_UNIT, 2);
  assert.deepEqual(NUMERIC_SCRUB_SPEED_TIERS.map((entry) => entry.threshold), [16, 8, 4, 2]);
});

test('scrubStep shifts and alt-key behavior', () => {
  assert.equal(scrubStep({ shiftKey: true }, 1), 10);
  assert.equal(scrubStep({ altKey: true }, 1), 0.1);
  assert.equal(scrubStep({}, 2), 2);
});

test('numeric scrub speed multiplier chooses highest matching threshold', () => {
  assert.equal(numericScrubSpeedMultiplier(1), 1);
  assert.equal(numericScrubSpeedMultiplier(4), 4);
  assert.equal(numericScrubSpeedMultiplier(13), 8);
  assert.equal(numericScrubSpeedMultiplier(64), 16);
});

test('numeric scrub value handles paint opacity, Layout spacing and dimensions', () => {
  const scrub = { initialValue: 4, step: 2, target: { dataset: { designAction: 'paint-opacity' } } };
  assert.equal(numericScrubValueFromDelta(scrub, { shiftKey: true }, 3), 64);

  const genericScrub = { initialValue: 10, step: 2, target: { dataset: {} } };
  assert.equal(numericScrubValueFromDelta(genericScrub, {}, 6), 16);

  const spacingScrub = { initialValue: 10, step: 1, target: { dataset: { designProperty: 'y', designAction: 'component-set-list-spacing' } } };
  assert.equal(numericScrubValueFromDelta(spacingScrub, { shiftKey: true }, 20), 20);
  assert.equal(numericScrubValueFromDelta(spacingScrub, { altKey: true }, 20), 20);

  const dimensionScrub = { initialValue: 1600, step: 1, target: { dataset: { designProperty: 'width' } } };
  assert.equal(numericScrubValueFromDelta(dimensionScrub, {}, 20), 1608);
  assert.equal(numericScrubValueFromDelta(dimensionScrub, { shiftKey: true }, 20), 1608);
  assert.equal(numericScrubValueFromDelta(dimensionScrub, { altKey: true }, 40), 1618);
});
