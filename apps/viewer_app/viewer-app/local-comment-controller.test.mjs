import assert from 'node:assert/strict';
import test from 'node:test';
import {COMMENT_EMOJI_FREQUENT_DEFAULTS,commentEmojiPreferenceStorageKey,commentInverseViewportScale,recordCommentEmojiUsage,resolveCommentComposerPlacement,resolveCommentEmojiOptions} from './local-comment-controller.js';
// Native UI renderer/controller tests moved to the executed typed feature and
// comments-domain-controller suites when the old UI owner was retired.

test('comment composer placement prefers Figma left geometry and clamps at viewport edges', () => {
  assert.deepEqual(resolveCommentComposerPlacement({
    anchorX: 1105,
    anchorY: 500,
    viewportWidth: 1389,
    viewportHeight: 854,
  }), {
    side: 'left',
    left: 793,
    top: 464,
    offsetX: -312,
    offsetY: -4,
  });
  assert.deepEqual(resolveCommentComposerPlacement({
    anchorX: 20,
    anchorY: 30,
    viewportWidth: 1389,
    viewportHeight: 854,
  }), {
    side: 'right',
    left: 68,
    top: 16,
    offsetX: 48,
    offsetY: 18,
  });
  assert.deepEqual(resolveCommentComposerPlacement({
    anchorX: 180,
    anchorY: 400,
    viewportWidth: 300,
    viewportHeight: 36,
  }), {
    side: 'left',
    left: 4,
    top: 0,
    offsetX: -176,
    offsetY: -368,
  });
  assert.deepEqual(resolveCommentComposerPlacement({
    anchorX: 110,
    anchorY: 850,
    viewportWidth: 1389,
    viewportHeight: 854,
  }), {
    side: 'right',
    left: 158,
    top: 798,
    offsetX: 48,
    offsetY: -20,
  });
  assert.equal(resolveCommentComposerPlacement(), null);
});

test('frequently used emoji preferences are session-stable and isolated per account', () => {
  const values = new Map();
  const storage = {
    getItem(key) {
      return values.get(key) ?? null;
    },
    setItem(key, value) {
      values.set(key, value);
    },
  };
  const accountA = { id: 'account-a', email: 'a@example.local' };
  const accountB = { id: 'account-b', email: 'b@example.local' };
  const sessionA = resolveCommentEmojiOptions(storage, accountA);

  assert.deepEqual(sessionA, COMMENT_EMOJI_FREQUENT_DEFAULTS);
  assert.notEqual(
    commentEmojiPreferenceStorageKey(accountA),
    commentEmojiPreferenceStorageKey(accountB),
  );
  assert.equal(recordCommentEmojiUsage(storage, accountA, '🫠', 10), true);
  assert.equal(recordCommentEmojiUsage(storage, accountA, '👍', 20), true);
  assert.equal(recordCommentEmojiUsage(storage, accountA, '👍', 30), true);
  assert.equal(recordCommentEmojiUsage(storage, accountB, '👀', 40), true);

  assert.deepEqual(sessionA, COMMENT_EMOJI_FREQUENT_DEFAULTS);
  assert.deepEqual(resolveCommentEmojiOptions(storage, accountA).slice(0, 3), ['👍', '🫠', '➕']);
  assert.deepEqual(resolveCommentEmojiOptions(storage, accountB).slice(0, 3), ['👀', '➕', '👍']);
  assert.equal(recordCommentEmojiUsage(null, accountA, '🔥', 50), false);
});

test('comment pin counter-scale stays screen-exact at extreme zoom', () => {
  assert.equal(commentInverseViewportScale(33.92), 0.029481);
  assert.ok(Math.abs((commentInverseViewportScale(33.92) * 33.92) - 1) < 0.00001);
  assert.equal(commentInverseViewportScale(2), 0.5);
});
