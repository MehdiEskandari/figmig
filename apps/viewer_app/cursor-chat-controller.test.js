'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  CURSOR_CHAT_IDLE_MS,
  CURSOR_CHAT_MAX_LENGTH,
  CURSOR_CHAT_MODE_IDLE_MS,
  CursorChatController,
  colorWithAlpha,
  normalizeCursorChat,
  truncateCursorChatText,
} = require('./cursor-chat-controller.js');

function fakeTimers() {
  let now = 1000;
  let nextHandle = 1;
  const scheduled = new Map();
  return {
    now: () => now,
    setTimeoutFn(callback, delay) {
      const handle = nextHandle;
      nextHandle += 1;
      scheduled.set(handle, { callback, deadline: now + delay });
      return handle;
    },
    clearTimeoutFn(handle) {
      scheduled.delete(handle);
    },
    advance(ms) {
      now += ms;
      const due = [...scheduled.entries()]
        .filter(([, timer]) => timer.deadline <= now)
        .sort((a, b) => a[1].deadline - b[1].deadline);
      for (const [handle, timer] of due) {
        if (!scheduled.delete(handle)) continue;
        timer.callback();
      }
    },
    pendingCount() {
      return scheduled.size;
    },
  };
}

test('cursor chat clears message paint at five seconds and exits mode at eight seconds', () => {
  const timers = fakeTimers();
  const changes = [];
  const controller = new CursorChatController({
    ...timers,
    onChange: (value, reason) => changes.push({ value, reason }),
  });

  controller.open();
  assert.deepEqual(controller.snapshot(), {
    active: true,
    text: '',
    started_at: 1000,
    updated_at: 1000,
  });
  assert.equal(changes.at(-1).reason, 'opened');
  timers.advance(CURSOR_CHAT_IDLE_MS);
  assert.equal(controller.isActive(), true, 'an untouched empty mode must outlive message paint');

  timers.advance(200);
  controller.input('hello live collaborators');
  assert.equal(controller.snapshot().text, 'hello live collaborators');
  assert.equal(controller.snapshot().updated_at, 6200);
  assert.equal(timers.pendingCount(), 2, 'message paint and mode own separate deadlines');

  timers.advance(CURSOR_CHAT_IDLE_MS - 1);
  assert.equal(controller.snapshot().text, 'hello live collaborators');
  timers.advance(1);
  assert.equal(controller.isActive(), true);
  assert.equal(controller.snapshot().text, '');
  assert.equal(changes.at(-1).reason, 'message-idle');
  assert.equal(timers.pendingCount(), 1);

  timers.advance(CURSOR_CHAT_MODE_IDLE_MS - CURSOR_CHAT_IDLE_MS - 1);
  assert.equal(controller.isActive(), true);
  timers.advance(1);
  assert.equal(controller.snapshot(), null);
  assert.equal(changes.at(-1).reason, 'mode-idle');
});

test('Enter-style clear keeps cursor chat active while Escape-style close broadcasts null', () => {
  const timers = fakeTimers();
  const changes = [];
  const controller = new CursorChatController({
    ...timers,
    onChange: (value, reason) => changes.push({ value, reason }),
  });

  controller.open();
  controller.input('first message');
  const startedAt = controller.snapshot().started_at;
  controller.clear();
  assert.equal(controller.isActive(), true);
  assert.equal(controller.snapshot().text, '');
  assert.equal(controller.snapshot().started_at, startedAt);
  assert.equal(changes.at(-1).reason, 'cleared');

  controller.input('replacement');
  assert.equal(controller.close('escape'), true);
  assert.equal(controller.snapshot(), null);
  assert.deepEqual(changes.at(-1), { value: null, reason: 'escape' });
  assert.equal(timers.pendingCount(), 0);
});

test('cursor chat enforces Figma’s 50-code-unit input cap and normalizes peer payloads', () => {
  const overlong = `${'a'.repeat(CURSOR_CHAT_MAX_LENGTH)}tail`;
  assert.equal(truncateCursorChatText(overlong).length, CURSOR_CHAT_MAX_LENGTH);
  assert.deepEqual(normalizeCursorChat({
    active: true,
    text: overlong,
    started_at: 10,
    updated_at: 20,
  }), {
    active: true,
    text: 'a'.repeat(CURSOR_CHAT_MAX_LENGTH),
    started_at: 10,
    updated_at: 20,
  });
  assert.equal(normalizeCursorChat({ active: false, text: 'hidden' }), null);
  assert.equal(normalizeCursorChat(null), null);
});

test('cursor-colored chat shadows preserve the live 25% tint', () => {
  assert.equal(colorWithAlpha('#667799', 0.25), 'rgba(102, 119, 153, 0.25)');
  assert.equal(colorWithAlpha('#abc', 0.25), 'rgba(170, 187, 204, 0.25)');
});

test('viewer wiring keeps cursor chat in awareness and out of persistent CRDT state', () => {
  const root = __dirname;
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const loader = fs.readFileSync(path.join(root, 'viewer-loader.js'), 'utf8');
  const loaderIndex = index.search(/<script src="\.\/viewer-loader\.js(?:\?[^"]*)?"><\/script>/);
  assert.ok(
    index.indexOf('<script src="./cursor-chat-controller.js"></script>')
      < loaderIndex,
  );
  assert.match(loader, /payload\.cursor_chat = localCursorChat;/);
  assert.match(loader, /syncPeerCursorChatBubble\?\.\(entry, payload\)/);
  assert.match(index, /cursor-chat-controller\.js/);
  assert.match(
    fs.readFileSync(path.join(root, 'cursor-chat-controller.js'), 'utf8'),
    /if \(!chat\?\.text\)/,
  );
  assert.match(loader, /localCursorChatView\?\.input\.addEventListener\('input'/);
  assert.doesNotMatch(loader, /ynodes\.set\([^\n]*cursor[_-]?chat/i);
  assert.doesNotMatch(loader, /ymeta\.set\([^\n]*cursor[_-]?chat/i);
});
