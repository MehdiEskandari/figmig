'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  CURSOR_LIMIT_BANNER,
  CURSOR_LIMIT_BODY,
  CURSOR_LIMIT_HELP_URL,
  CURSOR_LIMIT_TITLE,
  MAX_VISIBLE_MULTIPLAYER_CURSORS,
  cursorLimitState,
} = require('./cursor-limit-controller.js');

test('editor overflow matches Figma’s view-only hidden-cursor state', () => {
  const state = cursorLimitState({
    mode: 'view',
    reason: 'editor_limit',
    participants: 201,
    editors: 200,
  });
  assert.equal(state.hidden, true);
  assert.equal(state.visibleLimit, 200);
  assert.equal(state.title, 'About cursor limit');
  assert.equal(state.banner, 'Your cursor has been hidden from other users.');
  assert.match(state.body, /regain your cursor when someone observes you/i);
});

test('only overflow view sessions receive cursor-limit chrome', () => {
  assert.equal(cursorLimitState({ mode: 'view', reason: 'permission', participants: 200 }).hidden, false);
  assert.equal(cursorLimitState({ mode: 'view', reason: 'permission', participants: 201 }).hidden, true);
  assert.equal(cursorLimitState({ mode: 'edit', participants: 350 }).hidden, false);
  assert.equal(cursorLimitState({ mode: 'static', reason: 'participant_limit', participants: 500 }).hidden, false);
  assert.equal(MAX_VISIBLE_MULTIPLAYER_CURSORS, 200);
});

test('authoritative room visibility drives observed and capacity recovery', () => {
  const hidden = cursorLimitState({
    mode: 'edit',
    participants: 201,
    cursorVisible: false,
    cursorReason: 'cursor_limit',
  });
  assert.equal(hidden.hidden, true);
  assert.equal(hidden.visible, false);

  const observed = cursorLimitState({
    mode: 'view',
    reason: 'editor_limit',
    participants: 201,
    cursorVisible: true,
    cursorObserved: true,
  });
  assert.equal(observed.hidden, false);
  assert.equal(observed.visible, true);
  assert.equal(observed.observed, true);

  const capacityRecovered = cursorLimitState({
    mode: 'view',
    reason: 'editor_limit',
    participants: 201,
    cursorVisible: true,
    cursorObserved: false,
  });
  assert.equal(capacityRecovered.hidden, false);
});

test('cursor-limit copy, help link, script order, and session bridge stay wired', () => {
  const root = __dirname;
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const loader = fs.readFileSync(path.join(root, 'viewer-loader.js'), 'utf8');
  const styles = fs.readFileSync(path.join(root, 'viewer.css'), 'utf8');
  const serviceWorker = fs.readFileSync(path.join(root, 'offline-service-worker.js'), 'utf8');
  assert.equal(CURSOR_LIMIT_TITLE, 'About cursor limit');
  assert.equal(CURSOR_LIMIT_BANNER, 'Your cursor has been hidden from other users.');
  assert.match(CURSOR_LIMIT_BODY, /maximum number of cursors/);
  assert.equal(CURSOR_LIMIT_HELP_URL, '/design/assets/help.html#cursors');
  const loaderIndex = index.search(/<script src="\.\/viewer-loader\.js(?:\?[^"]*)?"><\/script>/);
  assert.ok(
    index.indexOf('<script src="./cursor-limit-controller.js"></script>')
      < loaderIndex,
  );
  assert.match(loader, /cursorLimitController\?\.apply\?\.\(access\)/);
  assert.match(loader, /figma:cursor-limit-changed/);
  assert.match(loader, /payload\.observed_user_id = observedUserId/);
  assert.match(loader, /kind === 'cursor_visibility'/);
  assert.match(loader, /cursor_visible: localCursorVisibility\.visible !== false/);
  assert.match(styles, /\.cursor-limit-dialog-backdrop/);
  assert.match(styles, /\.cursor-limit-banner/);
  assert.match(serviceWorker, /cursor-limit-controller\.js/);
});
