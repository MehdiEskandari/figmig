import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

import {
  normalizedVectorOffsetAmount,
  normalizedVectorOffsetJoin,
  offsetEditableVectorPath,
  vectorOffsetRange,
} from './vector-path-offset.js';

const require = createRequire(import.meta.url);
const paper = require('paper');
const { PaperOffset } = require('paperjs-offset');

const RECTANGLE = 'M 0 0 L 20 0 L 20 10 L 0 10 Z';

test('offset bounds mirror the selected path and clamp numeric input', () => {
  assert.deepEqual(vectorOffsetRange(20, 11.03), { min: -5, max: 11 });
  assert.equal(normalizedVectorOffsetAmount(-20, { min: -5, max: 11 }), -5);
  assert.equal(normalizedVectorOffsetAmount(20, { min: -5, max: 11 }), 11);
  assert.equal(normalizedVectorOffsetAmount(1.236, { min: -5, max: 11 }), 1.24);
  assert.equal(normalizedVectorOffsetJoin('round'), 'round');
  assert.equal(normalizedVectorOffsetJoin('square'), 'miter');
});

test('miter offset expands and contracts a closed rectangle exactly', () => {
  const expanded = offsetEditableVectorPath(paper, PaperOffset, RECTANGLE, { amount: 2, join: 'miter' });
  assert.ok(expanded);
  assert.deepEqual(expanded.bounds, { x: -2, y: -2, width: 24, height: 14 });
  assert.equal(expanded.join, 'miter');
  assert.match(expanded.path, /-2 -2/);

  const contracted = offsetEditableVectorPath(paper, PaperOffset, RECTANGLE, { amount: -2, join: 'miter' });
  assert.ok(contracted);
  assert.deepEqual(contracted.bounds, { x: 2, y: 2, width: 16, height: 6 });
});

test('round joins retain cubic corners and closed topology', () => {
  const rounded = offsetEditableVectorPath(paper, PaperOffset, RECTANGLE, { amount: 2, join: 'round' });
  assert.ok(rounded);
  assert.equal(rounded.join, 'round');
  assert.match(rounded.path, /\bC\b/);
  assert.match(rounded.path, /\bZ$/);
  assert.deepEqual(rounded.bounds, { x: -2, y: -2, width: 24, height: 14 });
});

test('zero and compound offsets stay editable', () => {
  const zero = offsetEditableVectorPath(paper, PaperOffset, RECTANGLE, { amount: 0 });
  assert.ok(zero);
  assert.deepEqual(zero.bounds, { x: 0, y: 0, width: 20, height: 10 });

  const compound = offsetEditableVectorPath(
    paper,
    PaperOffset,
    `${RECTANGLE} M 5 3 L 15 3 L 15 7 L 5 7 Z`,
    { amount: 1, join: 'miter' },
  );
  assert.ok(compound);
  assert.ok(compound.contourCount >= 1);
  assert.match(compound.path, /^M /);
});

test('missing engines and empty paths fail closed', () => {
  assert.throws(() => offsetEditableVectorPath(null, PaperOffset, RECTANGLE), /requires Paper\.js/);
  assert.throws(() => offsetEditableVectorPath(paper, null, RECTANGLE), /requires PaperOffset/);
  assert.equal(offsetEditableVectorPath(paper, PaperOffset, ''), null);
});
