import assert from 'node:assert/strict';
import test from 'node:test';

import { LazyJsonRecordMap } from './lazy-json-record-map.js';

test('captures an immutable JSON baseline and materializes each record on first access', () => {
  const source = { id: 'node-1', nested: { x: 4 }, optional: undefined };
  const records = new LazyJsonRecordMap([[source.id, source]]);

  source.nested.x = 99;
  const baseline = records.get('node-1');

  assert.equal(baseline.nested.x, 4);
  assert.equal('optional' in baseline, false);
  assert.equal(records.get('node-1'), baseline);
  assert.equal(records.has('node-1'), true);
  assert.equal(records.size, 1);
});

test('does not materialize missing records and preserves Map-like delete semantics', () => {
  const records = new LazyJsonRecordMap([['node-1', { id: 'node-1' }]]);

  assert.equal(records.get('missing'), undefined);
  assert.equal(records.delete('missing'), false);
  assert.equal(records.delete('node-1'), true);
  assert.equal(records.get('node-1'), undefined);
  assert.equal(records.size, 0);
});
