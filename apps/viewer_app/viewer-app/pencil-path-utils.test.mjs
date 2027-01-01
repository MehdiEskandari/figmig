import assert from 'node:assert/strict';
import test from 'node:test';

import { smoothPencilPathData } from './pencil-path-utils.js';

const round = (value) => Math.round(Number(value) * 100) / 100;

test('smooth Pencil paths use continuous cubic segments through every sampled point', () => {
  const path = smoothPencilPathData([
    { x: 0, y: 0 },
    { x: 12, y: 8 },
    { x: 24, y: 0 },
    { x: 36, y: 8 },
  ], round);

  assert.match(path, /^M 0 0 C /);
  assert.equal((path.match(/ C /g) || []).length, 3);
  assert.match(path, /24 0 C /);
  assert.match(path, /36 8$/);
  assert.doesNotMatch(path, / L /);
});

test('smooth Pencil paths ignore invalid samples and preserve the short-path cases', () => {
  assert.equal(smoothPencilPathData([], round), '');
  assert.equal(smoothPencilPathData([{ x: 3, y: 4 }, { x: NaN, y: 8 }], round), 'M 3 4');
  assert.equal(smoothPencilPathData([{ x: 0, y: 0 }, { x: 6, y: 3 }], round), 'M 0 0 C 1 0.5 5 2.5 6 3');
});
