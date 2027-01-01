import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

import {
  normalizedVectorSimplifyThreshold,
  simplifyEditableVectorPath,
  vectorSimplifyTolerance,
} from './vector-path-simplify.js';

const require = createRequire(import.meta.url);
const paper = require('paper');

const NOISY_CLOSED_PATH = [
  'M 0 0',
  'L 1 0.1',
  'L 2 -0.1',
  'L 3 0.15',
  'L 4 0',
  'L 4 4',
  'L 0 4',
  'Z',
].join(' ');

test('threshold normalization mirrors Figma’s -2…3 detail scale', () => {
  assert.equal(normalizedVectorSimplifyThreshold(-20), -2);
  assert.equal(normalizedVectorSimplifyThreshold(20), 3);
  assert.equal(normalizedVectorSimplifyThreshold(1.74), 1.7);
  assert.ok(vectorSimplifyTolerance(-2) > vectorSimplifyTolerance(3));
});

test('detail-preserving preview returns an editable absolute path and point counts', () => {
  const result = simplifyEditableVectorPath(paper, NOISY_CLOSED_PATH, { threshold: 3 });
  assert.ok(result);
  assert.match(result.path, /^M /);
  assert.match(result.path, / Z$/);
  assert.equal(result.beforePointCount, 7);
  assert.ok(result.afterPointCount >= 3);
  assert.ok(result.afterPointCount <= result.beforePointCount);
  assert.equal(result.contourCount, 1);
});

test('moving toward the simple end never increases the point count', () => {
  const detailed = simplifyEditableVectorPath(paper, NOISY_CLOSED_PATH, { threshold: 3 });
  const simple = simplifyEditableVectorPath(paper, NOISY_CLOSED_PATH, { threshold: -2 });
  assert.ok(simple);
  assert.ok(simple.afterPointCount <= detailed.afterPointCount);
  assert.ok(simple.tolerance >= detailed.tolerance);
});

test('compound contours and open paths preserve their topology', () => {
  const compound = simplifyEditableVectorPath(
    paper,
    'M 0 0 L 5 0 L 5 5 L 0 5 Z M 1 1 L 1 4 L 4 4 L 4 1 Z',
    { threshold: 3 },
  );
  assert.ok(compound);
  assert.equal(compound.contourCount, 2);
  assert.equal((compound.path.match(/\bM\b/g) || []).length, 2);
  assert.equal((compound.path.match(/\bZ\b/g) || []).length, 2);

  const open = simplifyEditableVectorPath(
    paper,
    'M 0 0 L 1 0.2 L 2 -0.2 L 3 0.1 L 4 0',
    { threshold: 3 },
  );
  assert.ok(open);
  assert.doesNotMatch(open.path, /\bZ\b/);
});

test('missing Paper.js and unusable paths fail closed', () => {
  assert.throws(() => simplifyEditableVectorPath(null, NOISY_CLOSED_PATH), /requires Paper\.js/);
  assert.equal(simplifyEditableVectorPath(paper, ''), null);
});
