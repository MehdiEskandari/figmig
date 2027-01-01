import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildDevModeHandoffLink,
  devModeHandoffRevisionInfo,
} from './dev-mode-handoff.js';

test('handoff links restore page, selection, mode, revision, and immutable version', () => {
  const link = buildDevModeHandoffLink({
    href: 'http://127.0.0.1:8123/design/?doc=document-1#page=old',
    pageId: '0:1',
    nodeId: '41:2',
    documentRevision: 73,
    versionId: 'server-version-73',
  });
  const url = new URL(link);
  assert.equal(url.searchParams.get('doc'), 'document-1');
  assert.equal(url.searchParams.get('handoff-revision'), '73');
  assert.equal(url.searchParams.get('version-id'), 'server-version-73');
  assert.equal(url.hash, '#page=0-1&selection=41-2&mode=handoff');
  assert.doesNotMatch(link, /#node=/);
});

test('handoff revision state distinguishes current, stale, and local links', () => {
  const current = 'http://localhost/design/?handoff-revision=8&version-id=v8#mode=handoff';
  assert.deepEqual(devModeHandoffRevisionInfo(current, 8), {
    requestedRevision: 8,
    currentRevision: 8,
    versionId: 'v8',
    status: 'current',
    pinned: true,
  });
  assert.equal(devModeHandoffRevisionInfo(current, 9).status, 'stale');
  assert.equal(devModeHandoffRevisionInfo('http://localhost/design/#mode=handoff', null).status, 'unpinned');
  assert.equal(devModeHandoffRevisionInfo('http://localhost/design/?handoff-revision=#mode=handoff', '').status, 'unpinned');
});
