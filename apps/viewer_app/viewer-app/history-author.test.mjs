import assert from 'node:assert/strict';
import test from 'node:test';

import { currentHistoryAuthor, serverHistoryAuthor } from './history-author.js';

test('authenticated profile owns local history attribution', () => {
  assert.equal(currentHistoryAuthor({
    me: { display_name: 'Beta QA' },
    meta: { author: 'Decoded Author' },
  }), 'Beta QA');
  assert.equal(currentHistoryAuthor({
    me: { email: 'qa@example.test' },
  }), 'qa@example.test');
});

test('standalone metadata remains a compatibility fallback', () => {
  assert.equal(currentHistoryAuthor({ meta: { user_name: 'Offline Author' } }), 'Offline Author');
  assert.equal(currentHistoryAuthor(), 'Unknown');
});

test('server rows use backend identity or explicit Unknown', () => {
  assert.equal(serverHistoryAuthor({ created_by_display_name: 'Server User' }), 'Server User');
  assert.equal(serverHistoryAuthor({}), 'Unknown');
});
