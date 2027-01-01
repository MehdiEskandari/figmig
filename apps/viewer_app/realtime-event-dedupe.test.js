'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  RealtimeEventDeduper,
  normalizeEventId,
} = require('./realtime-event-dedupe.js');

test('one event id is processed once across every realtime event family', () => {
  const deduper = new RealtimeEventDeduper();
  const eventId = '019f7d7a-3af0-7000-8000-000000000001';
  assert.equal(deduper.shouldProcess({ event_id: eventId, kind: 'created' }, 100), true);
  assert.equal(deduper.shouldProcess({ event_id: eventId, kind: 'authorization_changed' }, 101), false);
  assert.equal(deduper.shouldProcess({ event_id: eventId, kind: 'restored' }, 102), false);
  assert.equal(deduper.size, 1);
});

test('legacy or malformed event ids remain processable during rolling deploys', () => {
  const deduper = new RealtimeEventDeduper();
  assert.equal(deduper.shouldProcess({ kind: 'created' }, 100), true);
  assert.equal(deduper.shouldProcess({ kind: 'created' }, 101), true);
  assert.equal(deduper.shouldProcess({ event_id: null }, 102), true);
  assert.equal(deduper.shouldProcess({ event_id: 42 }, 103), true);
  assert.equal(deduper.size, 0);
});

test('ids are normalized and expire after the bounded window', () => {
  const deduper = new RealtimeEventDeduper({ ttlMs: 10, capacity: 8 });
  const upper = ' 019F7D7A-3AF0-7000-8000-000000000002 ';
  const lower = upper.trim().toLowerCase();
  assert.equal(normalizeEventId({ event_id: upper }), lower);
  assert.equal(deduper.shouldProcess({ event_id: upper }, 100), true);
  assert.equal(deduper.shouldProcess({ event_id: lower }, 110), false);
  assert.equal(deduper.shouldProcess({ event_id: lower }, 111), true);
});

test('oldest IDs are evicted at the configured capacity', () => {
  const deduper = new RealtimeEventDeduper({ ttlMs: 10_000, capacity: 2 });
  assert.equal(deduper.shouldProcess({ event_id: 'a' }, 1), true);
  assert.equal(deduper.shouldProcess({ event_id: 'b' }, 2), true);
  assert.equal(deduper.shouldProcess({ event_id: 'c' }, 3), true);
  assert.equal(deduper.size, 2);
  assert.equal(deduper.shouldProcess({ event_id: 'a' }, 4), true);
  assert.equal(deduper.shouldProcess({ event_id: 'c' }, 5), false);
});
