import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildBranchReviewRequest,
  fetchBranchReviewerCandidates,
  normalizeBranchReviewerCandidates,
  selectedBranchReviewerIds,
  updateBranchReviewerSelection,
} from './branch-reviewers.js';

test('normalizes real workspace and document collaborators, dedupes, and excludes self', () => {
  const candidates = normalizeBranchReviewerCandidates({
    selfUserId: 'self-id',
    members: [
      { user_id: 'self-id', display_name: 'Me', email: 'me@example.test', role: 'owner' },
      { user_id: 'member-id', display_name: 'Workspace Member', email: 'member@example.test', role: 'viewer' },
    ],
    shares: [
      { principal_type: 'user', principal_id: 'member-id', display_name: 'Document Member', email: 'member@example.test', role: 'editor' },
      { principal_type: 'user', principal_id: 'external-id', display_name: 'External Reviewer', email: 'external@example.test', role: 'viewer' },
      { principal_type: 'group', principal_id: 'group-id', display_name: 'Design group', role: 'viewer' },
    ],
  });

  assert.deepEqual(candidates, [
    {
      id: 'member-id',
      displayName: 'Document Member',
      email: 'member@example.test',
      role: 'editor',
      source: 'workspace+document',
    },
    {
      id: 'external-id',
      displayName: 'External Reviewer',
      email: 'external@example.test',
      role: 'viewer',
      source: 'document',
    },
  ]);
});

test('loads paged workspace members and direct document shares from authoritative APIs', async () => {
  const calls = [];
  const apiFetch = async (path) => {
    calls.push(path);
    if (path === '/v1/documents/main-doc') {
      return Response.json({ id: 'main-doc', workspace_id: 'workspace-id' });
    }
    if (path === '/v1/workspaces/workspace-id/members?limit=200') {
      return Response.json({
        members: [{ user_id: 'member-a', display_name: 'Alice', email: 'alice@example.test', role: 'editor' }],
        next_cursor: 'cursor/value',
      });
    }
    if (path === '/v1/workspaces/workspace-id/members?limit=200&cursor=cursor%2Fvalue') {
      return Response.json({
        members: [{ user_id: 'member-b', display_name: 'Bob', email: 'bob@example.test', role: 'viewer' }],
      });
    }
    if (path === '/v1/documents/main-doc/share') {
      return Response.json({
        shares: [{ principal_type: 'user', principal_id: 'external', display_name: 'External', role: 'viewer' }],
      });
    }
    return new Response('', { status: 404 });
  };

  const candidates = await fetchBranchReviewerCandidates({
    apiFetch,
    documentId: 'main-doc',
    selfUserId: 'member-b',
  });

  assert.deepEqual(calls, [
    '/v1/documents/main-doc',
    '/v1/workspaces/workspace-id/members?limit=200',
    '/v1/documents/main-doc/share',
    '/v1/workspaces/workspace-id/members?limit=200&cursor=cursor%2Fvalue',
  ]);
  assert.deepEqual(candidates.map((candidate) => candidate.id), ['member-a', 'external']);
});

test('keeps a usable source when one collaborator API is unavailable', async () => {
  const candidates = await fetchBranchReviewerCandidates({
    documentId: 'main-doc',
    selfUserId: 'self',
    apiFetch: async (path) => {
      if (path === '/v1/documents/main-doc') {
        return Response.json({ workspace_id: 'workspace-id' });
      }
      if (path.startsWith('/v1/workspaces/')) {
        return new Response('', { status: 403 });
      }
      return Response.json({
        shares: [{ principal_type: 'user', principal_id: 'shared-user', display_name: 'Shared User', role: 'viewer' }],
      });
    },
  });

  assert.deepEqual(candidates.map((candidate) => candidate.id), ['shared-user']);
});

test('builds review requests from selected eligible users and refuses empty or stale ids', () => {
  const candidates = [
    { id: 'reviewer-a' },
    { id: 'reviewer-b' },
  ];
  assert.deepEqual(
    selectedBranchReviewerIds(['reviewer-b', 'stale', 'reviewer-b'], candidates),
    ['reviewer-b'],
  );
  assert.deepEqual(
    buildBranchReviewRequest(new Set(['reviewer-a', 'stale']), candidates, ' Please review '),
    { reviewer_ids: ['reviewer-a'], description: 'Please review' },
  );
  assert.equal(buildBranchReviewRequest(new Set(['stale']), candidates), null);
  assert.deepEqual(
    Array.from(updateBranchReviewerSelection(new Set(['reviewer-a']), candidates, 'reviewer-b', true)),
    ['reviewer-a', 'reviewer-b'],
  );
  assert.deepEqual(
    Array.from(updateBranchReviewerSelection(new Set(['reviewer-a']), candidates, 'stale', true)),
    ['reviewer-a'],
  );
});
