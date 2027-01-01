import assert from 'node:assert/strict';
import test from 'node:test';

import { LazyJsonRecordMap } from './lazy-json-record-map.js';

function observedEntries(count, observed) {
  return Array.from({ length: count }, (_, index) => [String(index), {
    toJSON() {
      observed.push(index);
      return { id: String(index), nested: { index } };
    },
  }]);
}

test('async construction keeps an immutable JSON baseline with lazy stable materialization', async () => {
  const source = { id: 'one', nested: { x: 4 }, optional: undefined };
  const records = await LazyJsonRecordMap.fromEntries([[source.id, source]], {
    yieldToBrowser: () => assert.fail('one record needs no scheduling boundary'),
  });
  assert.equal(records.materializedById.size, 0);
  source.nested.x = 99;
  const baseline = records.get('one');
  assert.deepEqual(baseline, { id: 'one', nested: { x: 4 } });
  assert.equal(records.get('one'), baseline);
});

test('async construction preserves skipped entries, duplicate keys, get, has, delete and clear', async () => {
  const records = await LazyJsonRecordMap.fromEntries([
    [null, { ignored: true }], ['missing-value', null],
    ['one', { value: 1 }], ['one', { value: 2 }], ['two', { value: 3 }],
  ], { batchSize: 2, yieldToBrowser() {} });
  assert.equal(records.size, 2);
  assert.equal(records.has('missing-value'), false);
  assert.equal(records.get('absent'), undefined);
  assert.deepEqual(records.get('one'), { value: 2 });
  assert.equal(records.delete('absent'), false);
  assert.equal(records.delete('one'), true);
  assert.equal(records.has('one'), false);
  assert.equal(records.get('one'), undefined);
  records.get('two');
  records.clear();
  assert.equal(records.size, 0);
  assert.equal(records.materializedById.size, 0);
});

test('serialization stops at each batch until the browser scheduling boundary completes', async () => {
  const observed = [];
  const resumes = [];
  const pending = LazyJsonRecordMap.fromEntries(observedEntries(5, observed), {
    batchSize: 2,
    timeBudgetMs: 0,
    yieldToBrowser: () => new Promise((resolve) => resumes.push(resolve)),
  });
  assert.deepEqual(observed, [0, 1]);
  assert.equal(resumes.length, 1);
  resumes[0]();
  await Promise.resolve();
  assert.deepEqual(observed, [0, 1, 2, 3]);
  assert.equal(resumes.length, 2);
  resumes[1]();
  const records = await pending;
  assert.deepEqual(observed, [0, 1, 2, 3, 4]);
  assert.equal(resumes.length, 2);
  assert.equal(records.size, 5);
});

test('the default 256-entry check cadence includes a final partial batch without a trailing yield', async () => {
  const observed = [];
  const yields = [];
  const records = await LazyJsonRecordMap.fromEntries(observedEntries(513, observed), {
    timeBudgetMs: 0,
    yieldToBrowser: () => yields.push(observed.length),
  });
  assert.deepEqual(yields, [256, 512]);
  assert.equal(observed.length, 513);
  assert.equal(records.get('512').nested.index, 512);
});

test('empty input and an exact final batch need no extra scheduling boundary', async () => {
  const empty = await LazyJsonRecordMap.fromEntries([], {
    yieldToBrowser: () => assert.fail('empty input must not yield'),
  });
  assert.equal(empty.size, 0);
  const observed = [];
  const yields = [];
  const records = await LazyJsonRecordMap.fromEntries(observedEntries(4, observed), {
    batchSize: 2,
    timeBudgetMs: 0,
    yieldToBrowser: () => yields.push(observed.length),
  });
  assert.deepEqual(yields, [2]);
  assert.equal(records.size, 4);
});

test('a serialization failure rejects without returning a partial baseline or visiting later records', async () => {
  const observed = [];
  const circular = {};
  circular.self = circular;
  const entries = observedEntries(4, observed);
  entries[2] = ['circular', circular];
  let yields = 0;
  await assert.rejects(LazyJsonRecordMap.fromEntries(entries, {
    batchSize: 2,
    timeBudgetMs: 0,
    yieldToBrowser() { yields += 1; },
  }), TypeError);
  assert.deepEqual(observed, [0, 1]);
  assert.equal(yields, 1);
});

test('a failed scheduling boundary rejects and stops serialization', async () => {
  const observed = [];
  const failure = new Error('scheduler stopped');
  await assert.rejects(LazyJsonRecordMap.fromEntries(observedEntries(5, observed), {
    batchSize: 2,
    timeBudgetMs: 0,
    yieldToBrowser() { throw failure; },
  }), (error) => error === failure);
  assert.deepEqual(observed, [0, 1]);
});

test('invalid batch sizes and scheduling callbacks fail before serializing input', async () => {
  for (const batchSize of [0, -1, 1.5, NaN, Infinity]) {
    const observed = [];
    await assert.rejects(LazyJsonRecordMap.fromEntries(observedEntries(1, observed), {
      batchSize, yieldToBrowser() {},
    }), RangeError);
    assert.deepEqual(observed, []);
  }
  await assert.rejects(LazyJsonRecordMap.fromEntries([], { yieldToBrowser: null }), TypeError);
});

test('fast batches remain synchronous within the elapsed time budget', async () => {
  const observed = [];
  const records = await LazyJsonRecordMap.fromEntries(observedEntries(1025, observed), {
    now: () => 0,
    yieldToBrowser: () => assert.fail('fast serialization must not queue timer turns'),
  });
  assert.equal(records.size, 1025);
  assert.equal(observed.length, 1025);
});

test('slow batches yield after cumulative budget exhaustion and reset the elapsed clock', async () => {
  let clock = 0;
  let serialized = 0;
  const yields = [];
  const entries = Array.from({ length: 9 }, (_, index) => [String(index), {
    toJSON() {
      clock += 3;
      serialized += 1;
      return { index };
    },
  }]);
  const records = await LazyJsonRecordMap.fromEntries(entries, {
    batchSize: 2,
    now: () => clock,
    yieldToBrowser() {
      yields.push(serialized);
      clock += 1000; // Time spent waiting must not consume the next work slice.
    },
  });
  assert.deepEqual(yields, [4, 8]);
  assert.equal(records.size, 9);
  assert.deepEqual(records.get('8'), { index: 8 });
});
