import test from 'node:test';
import assert from 'node:assert/strict';

import {
  prototypeInteractionDestinationLabel,
  prototypeVariantPropertyParts,
} from './prototype-interaction-labels.js';

test('normal destinations keep their complete authored name', () => {
  const destination = { id: 'frame', name: 'Example: Frame interactions' };
  assert.equal(
    prototypeInteractionDestinationLabel(destination, 'NAVIGATE'),
    'Example: Frame interactions',
  );
  assert.deepEqual(destination, { id: 'frame', name: 'Example: Frame interactions' });
});

test('variant assignment destinations expose the human-visible value only', () => {
  const destination = { id: 'paused', name: 'Play-Pause=Paused' };
  assert.deepEqual(
    prototypeVariantPropertyParts(destination),
    { property: 'Play-Pause', value: 'Paused' },
  );
  assert.equal(
    prototypeInteractionDestinationLabel(destination, 'SWAP_STATE'),
    'Paused',
  );
  assert.deepEqual(destination, { id: 'paused', name: 'Play-Pause=Paused' });
});
