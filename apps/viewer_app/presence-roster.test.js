'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  collapsePresenceSessions,
  pruneExpiredAwarenessActivity,
  shouldAcceptPresenceLeave,
} = require('./presence-roster.js');

test('visible roster collapses multiple transport sessions per user', () => {
  const viewers = [
    {
      user_id: 'self',
      session_id: 'self:new',
      display_name: 'Me',
      last_active: '2026-07-18T03:00:00Z',
      active: true,
    },
    {
      user_id: 'peer',
      session_id: 'peer:older-active',
      display_name: 'Peer',
      avatar_url: '/peer.png',
      last_active: '2026-07-18T02:59:00Z',
      active: true,
      observed: true,
    },
    {
      user_id: 'peer',
      session_id: 'peer:newer-idle',
      display_name: 'Peer',
      role: 'editor',
      last_active: '2026-07-18T03:01:00Z',
      active: false,
      spotlight: true,
    },
    {
      user_id: 'self',
      session_id: 'self:older',
      display_name: 'Me',
      last_active: '2026-07-18T02:58:00Z',
    },
  ];

  assert.deepEqual(collapsePresenceSessions(viewers, { excludeUserId: 'self' }), [{
    user_id: 'peer',
    session_id: 'peer:older-active',
    display_name: 'Peer',
    avatar_url: '/peer.png',
    last_active: '2026-07-18T02:59:00Z',
    active: true,
    observed: true,
    role: 'editor',
    spotlight: true,
  }]);
});

test('newest session represents a user when activity state is tied', () => {
  const viewers = [
    {
      user_id: 'peer',
      session_id: 'peer:older',
      display_name: 'Old label',
      last_active: '2026-07-18T02:59:00Z',
      active: true,
    },
    {
      user_id: 'peer',
      session_id: 'peer:newer',
      display_name: 'Current label',
      last_active: '2026-07-18T03:01:00Z',
      active: true,
    },
  ];

  const [peer] = collapsePresenceSessions(viewers);
  assert.equal(peer.session_id, 'peer:newer');
  assert.equal(peer.display_name, 'Current label');
  assert.equal(peer.active, true);
});

test('anonymous sessions remain distinct without a stable user id', () => {
  const viewers = [
    { session_id: 'guest:one', display_name: 'Guest' },
    { session_id: 'guest:two', display_name: 'Guest' },
  ];
  assert.equal(collapsePresenceSessions(viewers).length, 2);
});

test('expired awareness-only peers are removed while fresh peers remain', () => {
  const activity = new Map([
    ['fresh', { lastUpdate: 9_500 }],
    ['boundary', { lastUpdate: 3_500 }],
    ['revoked', { lastUpdate: 3_499 }],
  ]);

  assert.deepEqual(
    pruneExpiredAwarenessActivity(activity, 10_000, 6_500),
    ['revoked'],
  );
  assert.deepEqual([...activity.keys()], ['fresh', 'boundary']);
});

test('malformed awareness timestamps fail closed instead of ghosting', () => {
  const activity = new Map([
    ['missing'],
    ['invalid', { lastUpdate: 'not-a-time' }],
  ]);

  assert.deepEqual(
    pruneExpiredAwarenessActivity(activity, 10_000, 6_500),
    ['missing', 'invalid'],
  );
  assert.equal(activity.size, 0);
});

test('awareness pruning is idempotent after a disconnected peer is removed', () => {
  const activity = new Map([['revoked', { lastUpdate: 1 }]]);
  assert.deepEqual(pruneExpiredAwarenessActivity(activity, 10_000, 6_500), ['revoked']);
  assert.deepEqual(pruneExpiredAwarenessActivity(activity, 10_000, 6_500), []);
});

test('a stale leaving frame cannot erase a newer reconnect generation', () => {
  const activity = new Map([
    ['guest-1', { presenceSessionId: 'new-socket', lastUpdate: 10_000 }],
  ]);

  assert.equal(shouldAcceptPresenceLeave(activity, {
    from: 'guest-1',
    leaving: true,
    presence_session_id: 'old-socket',
  }), false);
  assert.equal(shouldAcceptPresenceLeave(activity, {
    from: 'guest-1',
    leaving: true,
    presence_session_id: 'new-socket',
  }), true);
});

test('legacy leaving frames remain compatible during rolling deploys', () => {
  const activity = new Map([
    ['guest-1', { presenceSessionId: 'new-socket', lastUpdate: 10_000 }],
  ]);

  assert.equal(shouldAcceptPresenceLeave(activity, {
    from: 'guest-1',
    leaving: true,
  }), true);
});
