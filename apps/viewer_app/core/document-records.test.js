import assert from 'node:assert/strict';
import test from 'node:test';

import {
  cloneNodeRecord,
  clonePageRecord,
  documentRecordsEquivalent,
  normalizedPageBounds,
  persistenceComparableValue,
  persistenceSignature,
} from './document-records.js';

test('node and page clones preserve the existing JSON round-trip behavior', () => {
  const source = {
    id: 'node:1',
    missing: undefined,
    nan: Number.NaN,
    infinity: Number.POSITIVE_INFINITY,
    nested: { value: 4 },
    list: [undefined, Number.NaN, Number.NEGATIVE_INFINITY],
    createdAt: new Date('2026-07-11T00:00:00.000Z'),
  };

  const nodeClone = cloneNodeRecord(source);
  const pageClone = clonePageRecord(source);
  const expected = {
    id: 'node:1',
    nan: null,
    infinity: null,
    nested: { value: 4 },
    list: [null, null, null],
    createdAt: '2026-07-11T00:00:00.000Z',
  };

  assert.deepEqual(nodeClone, expected);
  assert.deepEqual(pageClone, expected);
  assert.notStrictEqual(nodeClone, source);
  assert.notStrictEqual(nodeClone.nested, source.nested);
  assert.notStrictEqual(pageClone, source);
});

test('clone helpers return falsy inputs unchanged', () => {
  for (const value of [null, undefined, false, 0, '']) {
    assert.strictEqual(cloneNodeRecord(value), value);
    assert.strictEqual(clonePageRecord(value), value);
  }
  assert.equal(Number.isNaN(cloneNodeRecord(Number.NaN)), true);
  assert.equal(Number.isNaN(clonePageRecord(Number.NaN)), true);
});

test('comparable values sort object keys recursively without sorting arrays', () => {
  const comparable = persistenceComparableValue({
    z: 2,
    omitted: undefined,
    a: { d: 4, b: undefined, c: 3 },
    list: [{ y: 2, x: 1 }, undefined, Number.NaN],
  });

  assert.deepEqual(comparable, {
    a: { c: 3, d: 4 },
    list: [{ x: 1, y: 2 }, undefined, Number.NaN],
    z: 2,
  });
  assert.deepEqual(Object.keys(comparable), ['a', 'list', 'z']);
  assert.deepEqual(Object.keys(comparable.a), ['c', 'd']);
  assert.deepEqual(Object.keys(comparable.list[0]), ['x', 'y']);
});

test('persistence signatures preserve sorted-key and JSON coercion semantics', () => {
  const value = {
    z: 2,
    omitted: undefined,
    a: { d: 4, c: 3 },
    list: [{ y: 2, x: 1 }, undefined, Number.NaN],
  };

  assert.equal(
    persistenceSignature(value),
    '{"a":{"c":3,"d":4},"list":[{"x":1,"y":2},null,null],"z":2}',
  );
  assert.equal(persistenceSignature(undefined), undefined);
  assert.equal(persistenceSignature(Number.NaN), 'null');
});

test('document equivalence preserves key-order, falsy, NaN, and error behavior', () => {
  assert.equal(documentRecordsEquivalent({ b: 2, a: 1 }, { a: 1, b: 2 }), true);
  assert.equal(documentRecordsEquivalent({ a: 1, missing: undefined }, { a: 1 }), true);
  assert.equal(documentRecordsEquivalent({ value: Number.NaN }, { value: null }), true);
  assert.equal(documentRecordsEquivalent(false, false), true);
  assert.equal(documentRecordsEquivalent(0, 0), true);
  assert.equal(documentRecordsEquivalent('', ''), true);
  assert.equal(documentRecordsEquivalent(0, false), false);
  assert.equal(documentRecordsEquivalent(Number.NaN, Number.NaN), false);

  const sameCycle = {};
  sameCycle.self = sameCycle;
  assert.equal(documentRecordsEquivalent(sameCycle, sameCycle), true);

  const leftCycle = {};
  const rightCycle = {};
  leftCycle.self = leftCycle;
  rightCycle.self = rightCycle;
  assert.equal(documentRecordsEquivalent(leftCycle, rightCycle), false);
  assert.equal(documentRecordsEquivalent({ value: 1n }, { value: 1n }), false);
});

test('page bounds preserve defaults and Number coercion exactly', () => {
  assert.deepEqual(normalizedPageBounds(), { x: 0, y: 0, w: 1440, h: 1024 });
  assert.deepEqual(
    normalizedPageBounds({ x: '12.5', y: '-8', w: '640', h: 0 }),
    { x: 12.5, y: -8, w: 640, h: 0 },
  );
  assert.deepEqual(
    normalizedPageBounds({ x: null, y: false, w: '', h: '  ' }),
    { x: 0, y: 0, w: 0, h: 0 },
  );
  assert.deepEqual(
    normalizedPageBounds({ x: 'invalid', y: Number.POSITIVE_INFINITY, w: Number.NaN }),
    { x: 0, y: 0, w: 1440, h: 1024 },
  );
  assert.deepEqual(
    normalizedPageBounds({ x: -3, y: 4n, w: -20, h: 32.25 }),
    { x: -3, y: 4, w: -20, h: 32.25 },
  );

  const negativeZero = normalizedPageBounds({ x: -0 });
  assert.equal(Object.is(negativeZero.x, -0), true);
  assert.throws(() => normalizedPageBounds({ x: Symbol('x') }), TypeError);
});
