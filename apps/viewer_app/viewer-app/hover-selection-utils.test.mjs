import assert from 'node:assert/strict';
import test from 'node:test';

import {
  directHoveredChildIdForSelectedChain,
  hoverStructureWorldRectHasArea,
  shouldUpdateOverlayForChromeTransition,
} from './hover-selection-utils.js';

test('returns the direct child of the selected ancestor in a deepest-first hit chain', () => {
  assert.equal(
    directHoveredChildIdForSelectedChain(
      [{ id: 'leaf' }, { id: 'direct-child' }, { id: 'selected' }],
      'selected',
    ),
    'direct-child',
  );
});

test('returns the immediate child when the chain has one level below selection', () => {
  assert.equal(
    directHoveredChildIdForSelectedChain([{ id: 'child' }, { id: 'selected' }], 'selected'),
    'child',
  );
});

test('does not redirect hover when the selection is the lead or is outside the hit chain', () => {
  assert.equal(
    directHoveredChildIdForSelectedChain([{ id: 'selected' }, { id: 'parent' }], 'selected'),
    null,
  );
  assert.equal(
    directHoveredChildIdForSelectedChain([{ id: 'leaf' }, { id: 'parent' }], 'selected'),
    null,
  );
});

test('updates the overlay when hover enters or leaves under DOM-owned selection chrome', () => {
  assert.equal(shouldUpdateOverlayForChromeTransition({ nextHover: true }), true);
  assert.equal(shouldUpdateOverlayForChromeTransition({ previousHover: true }), true);
});

test('does not update an overlay with no selection or hover chrome transition', () => {
  assert.equal(shouldUpdateOverlayForChromeTransition(), false);
});

test('accepts render rectangles that use w and h fields', () => {
  assert.equal(hoverStructureWorldRectHasArea({ x: 10, y: 20, w: 464, h: 360 }), true);
});

test('accepts interaction rectangles and rejects empty rectangles', () => {
  assert.equal(hoverStructureWorldRectHasArea({ width: 452, height: 360 }), true);
  assert.equal(hoverStructureWorldRectHasArea({ w: 0, h: 360 }), false);
  assert.equal(hoverStructureWorldRectHasArea(null), false);
});
