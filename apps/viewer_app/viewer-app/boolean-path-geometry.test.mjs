import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

import { materializeBooleanPath } from './boolean-path-geometry.js';

const require = createRequire(import.meta.url);
const paper = require('paper');

function rectangle(x, y, width, height, matrix = [1, 0, 0, 1, 0, 0]) {
  return {
    matrix,
    vectorPaths: [{
      svgPath: `M ${x} ${y} L ${x + width} ${y} L ${x + width} ${y + height} L ${x} ${y + height} Z`,
      windingRule: 'NONZERO',
    }],
  };
}

function result(operation, operands) {
  return materializeBooleanPath(paper, { operation, operands, precision: 6 });
}

test('materializes all four Figma Boolean operations into real editable paths', () => {
  const operands = [rectangle(0, 0, 100, 100), rectangle(60, 0, 100, 100)];
  const union = result('UNION', operands);
  const subtract = result('SUBTRACT', operands);
  const intersect = result('INTERSECT', operands);
  const exclude = result('EXCLUDE', operands);

  assert.deepEqual([union.x, union.y, union.width, union.height], [0, 0, 160, 100]);
  assert.deepEqual([subtract.x, subtract.y, subtract.width, subtract.height], [100, 0, 60, 100]);
  assert.deepEqual([intersect.x, intersect.y, intersect.width, intersect.height], [60, 0, 40, 100]);
  assert.deepEqual([exclude.x, exclude.y, exclude.width, exclude.height], [0, 0, 160, 100]);
  assert.equal(exclude.contourCount, 2);
  for (const geometry of [union, subtract, intersect, exclude]) {
    assert.equal(geometry.vectorPaths.length, 1);
    assert.match(geometry.vectorPaths[0].svgPath, /^M /);
    assert.doesNotMatch(geometry.vectorPaths[0].svgPath, /[ahvst][ -]/i);
    assert.match(geometry.vectorPaths[0].svgPath, / Z(?: M |$)/);
  }
});

test('preserves cubic curves, holes, and full affine operand transforms', () => {
  const circle = {
    matrix: [1, 0.2, 0.35, 1, 10.125678, -4.875432],
    vectorPaths: [{
      svgPath: 'M 50 0 C 77.614237 0 100 22.385763 100 50 C 100 77.614237 77.614237 100 50 100 C 22.385763 100 0 77.614237 0 50 C 0 22.385763 22.385763 0 50 0 Z',
      windingRule: 'NONZERO',
    }],
  };
  const cutout = rectangle(35, 35, 30, 30, [1, 0.2, 0.35, 1, 10.125678, -4.875432]);
  const hole = result('SUBTRACT', [cutout, circle]);

  assert.ok(hole);
  assert.equal(hole.contourCount, 2);
  assert.match(hole.vectorPaths[0].svgPath, / C /);
  assert.match(hole.vectorPaths[0].svgPath, /\d+\.\d{5,6}/);
  assert.equal((hole.vectorPaths[0].svgPath.match(/ M /g) || []).length + Number(hole.vectorPaths[0].svgPath.startsWith('M ')), 2);
});

test('nested Boolean results remain reusable as operands without hidden source snapshots', () => {
  const first = result('UNION', [rectangle(0, 0, 40, 40), rectangle(30, 0, 40, 40)]);
  assert.ok(first);
  const nested = result('INTERSECT', [
    { matrix: [1, 0, 0, 1, first.x, first.y], vectorPaths: first.vectorPaths },
    rectangle(20, 10, 30, 20),
  ]);

  assert.deepEqual([nested.x, nested.y, nested.width, nested.height], [20, 10, 30, 20]);
  assert.equal(Object.hasOwn(nested, 'flattenedBooleanOperands'), false);
  assert.deepEqual(JSON.parse(JSON.stringify(nested)), nested);
});
