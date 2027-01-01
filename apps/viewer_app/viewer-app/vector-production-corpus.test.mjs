import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { performance } from 'node:perf_hooks';
import test from 'node:test';

import { materializeBooleanPath } from './boolean-path-geometry.js';
import { offsetEditableVectorPath } from './vector-path-offset.js';
import { simplifyEditableVectorPath } from './vector-path-simplify.js';

const require = createRequire(import.meta.url);
const paper = require('paper');
const { PaperOffset } = require('paperjs-offset');

function rectanglePath(x, y, width, height) {
  return `M ${x} ${y} L ${x + width} ${y} L ${x + width} ${y + height} L ${x} ${y + height} Z`;
}

function noisyContour(x, y, size = 8) {
  return [
    `M ${x} ${y}`,
    `L ${x + size * 0.25} ${y + 0.08}`,
    `L ${x + size * 0.5} ${y - 0.06}`,
    `L ${x + size * 0.75} ${y + 0.05}`,
    `L ${x + size} ${y}`,
    `L ${x + size} ${y + size}`,
    `L ${x} ${y + size}`,
    'Z',
  ].join(' ');
}

function compoundGrid(count, contourBuilder = rectanglePath) {
  const columns = Math.ceil(Math.sqrt(count));
  return Array.from({ length: count }, (_value, index) => {
    const x = (index % columns) * 14;
    const y = Math.floor(index / columns) * 14;
    return contourBuilder(x, y, 8, 8);
  }).join(' ');
}

test('high-contour simplify preserves editable topology within the release bound', () => {
  const contourCount = 512;
  const source = compoundGrid(contourCount, noisyContour);
  const startedAt = performance.now();
  const result = simplifyEditableVectorPath(paper, source, { threshold: 1.5 });
  const elapsedMs = performance.now() - startedAt;

  assert.ok(result);
  assert.equal(result.contourCount, contourCount);
  assert.equal((result.path.match(/\bM\b/g) || []).length, contourCount);
  assert.equal((result.path.match(/\bZ\b/g) || []).length, contourCount);
  assert.ok(result.afterPointCount <= result.beforePointCount);
  assert.doesNotMatch(result.path, /NaN|Infinity|undefined/);
  assert.ok(
    elapsedMs < 5_000,
    `512-contour simplify exceeded 5s (${elapsedMs.toFixed(1)}ms)`,
  );
});

test('compound offset stays finite and editable across a representative contour grid', () => {
  const contourCount = 128;
  const source = compoundGrid(contourCount);
  const startedAt = performance.now();
  const result = offsetEditableVectorPath(paper, PaperOffset, source, {
    amount: 1.25,
    join: 'round',
  });
  const elapsedMs = performance.now() - startedAt;

  assert.ok(result);
  assert.equal(result.contourCount, contourCount);
  assert.equal((result.path.match(/\bM\b/g) || []).length, contourCount);
  assert.ok(result.afterPointCount >= contourCount * 4);
  assert.ok(Object.values(result.bounds).every(Number.isFinite));
  assert.doesNotMatch(result.path, /NaN|Infinity|undefined/);
  assert.ok(
    elapsedMs < 5_000,
    `128-contour offset exceeded 5s (${elapsedMs.toFixed(1)}ms)`,
  );
});

test('boolean materialization preserves many disjoint editable contours and exportable bounds', () => {
  const contourCount = 96;
  const operands = Array.from({ length: contourCount }, (_value, index) => {
    const x = (index % 16) * 20;
    const y = Math.floor(index / 16) * 20;
    return {
      matrix: [1, 0, 0, 1, 0, 0],
      vectorPaths: [{
        svgPath: rectanglePath(x, y, 10, 10),
        windingRule: 'NONZERO',
      }],
    };
  });
  const startedAt = performance.now();
  const result = materializeBooleanPath(paper, {
    operation: 'UNION',
    operands,
    precision: 6,
  });
  const elapsedMs = performance.now() - startedAt;

  assert.ok(result);
  assert.equal(result.contourCount, contourCount);
  assert.equal(result.vectorPaths.length, 1);
  assert.equal((result.vectorPaths[0].svgPath.match(/\bM\b/g) || []).length, contourCount);
  assert.deepEqual(
    [result.x, result.y, result.width, result.height],
    [0, 0, 310, 110],
  );
  assert.doesNotMatch(result.vectorPaths[0].svgPath, /NaN|Infinity|undefined/);
  assert.ok(
    elapsedMs < 5_000,
    `96-operand Boolean union exceeded 5s (${elapsedMs.toFixed(1)}ms)`,
  );
});
