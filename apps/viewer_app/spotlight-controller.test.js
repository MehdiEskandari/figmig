'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { SpotlightInviteController } = require('./spotlight-controller.js');

function fakeTimers() {
  let now = 1000;
  let timeout = null;
  let interval = null;
  return {
    now: () => now,
    setTimeoutFn: (callback) => { timeout = callback; return 1; },
    clearTimeoutFn: () => { timeout = null; },
    setIntervalFn: (callback) => { interval = callback; return 2; },
    clearIntervalFn: () => { interval = null; },
    advance(ms) {
      now += ms;
      interval?.();
    },
    fireTimeout() {
      const callback = timeout;
      timeout = null;
      callback?.();
    },
  };
}

test('spotlight invite publishes a countdown and auto-accepts after the grace period', () => {
  const timers = fakeTimers();
  const changes = [];
  const accepted = [];
  const controller = new SpotlightInviteController({
    ...timers,
    delayMs: 3000,
    onChange: (value) => changes.push(value),
    onAccept: (presenter, reason) => accepted.push({ presenter, reason }),
  });
  controller.start({ user_id: 'presenter', display_name: 'Fran' });
  assert.equal(changes.at(-1).secondsRemaining, 3);
  timers.advance(1100);
  assert.equal(changes.at(-1).secondsRemaining, 2);
  timers.fireTimeout();
  assert.equal(accepted.length, 1);
  assert.equal(accepted[0].presenter.user_id, 'presenter');
  assert.equal(accepted[0].reason, 'automatic');
  assert.equal(controller.snapshot(), null);
});

test('declining suppresses repeat frames until that presenter stops spotlighting', () => {
  const timers = fakeTimers();
  const controller = new SpotlightInviteController({ ...timers });
  controller.start({ user_id: 'presenter', display_name: 'Fran' });
  controller.decline('presenter');
  assert.equal(controller.start({ user_id: 'presenter', display_name: 'Fran' }), null);
  controller.presenterStopped('presenter');
  assert.equal(controller.start({ user_id: 'presenter', display_name: 'Fran' }).user_id, 'presenter');
});

test('a new presenter replaces the previous pending invitation', () => {
  const timers = fakeTimers();
  const controller = new SpotlightInviteController({ ...timers });
  controller.start({ user_id: 'first', display_name: 'First' });
  controller.start({ user_id: 'second', display_name: 'Second' });
  assert.equal(controller.snapshot().user_id, 'second');
});

test('manual acceptance returns the normalized presenter', () => {
  const timers = fakeTimers();
  let accepted = null;
  const controller = new SpotlightInviteController({
    ...timers,
    onAccept: (presenter) => { accepted = presenter; },
  });
  controller.start({ userId: 'presenter', name: 'Fran', color: '#9747ff' });
  controller.accept('presenter');
  assert.deepEqual(accepted, {
    user_id: 'presenter',
    display_name: 'Fran',
    color: '#9747ff',
    startedAt: 1000,
    deadline: 4000,
  });
});

test('viewer spotlight bridge shares camera state and exposes request/follow lifecycle actions', () => {
  const root = __dirname;
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const loader = fs.readFileSync(path.join(root, 'viewer-loader.js'), 'utf8');
  const viewer = fs.readFileSync(path.join(root, 'viewer-app.js'), 'utf8');
  const loaderIndex = index.search(/<script src="\.\/viewer-loader\.js(?:\?[^"]*)?"><\/script>/);
  assert.ok(
    index.indexOf('<script src="./spotlight-controller.js"></script>')
      < loaderIndex,
  );
  assert.match(loader, /payload\.view = \{/);
  assert.match(loader, /followingSpotlightUserId/);
  assert.match(loader, /spotlightAck: \{ target, active: active !== false \}/);
  assert.match(loader, /requestSpotlight = \(targetUserId\)/);
  assert.match(viewer, /followViewportState\(view, options = \{\}\)/);
  assert.match(viewer, /profilePeerStack\?\.addEventListener\('click'/);
  assert.match(viewer, /spotlightStatusBar\?\.addEventListener\('pointerdown'/);
  assert.match(viewer, /figma:spotlight-invite-changed/);
});
