import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createNamedServerVersion,
  ServerVersionMutationError,
  updateNamedServerVersion,
} from './server-version-mutations.js';

test('creates a revision-fenced idempotent server named version', async () => {
  const calls = [];
  const result = await createNamedServerVersion({
    apiFetch: async (path, init) => {
      calls.push({ path, init });
      return Response.json({ id: 'version-id', snapshot_seq: 12 }, { status: 201 });
    },
    documentId: 'doc/id',
    title: ' Release candidate ',
    description: ' Ready for review ',
    expectedHeadSeq: 11,
    operationId: 'operation-id',
  });

  assert.deepEqual(result, { id: 'version-id', snapshot_seq: 12 });
  assert.equal(calls[0].path, '/v1/documents/doc%2Fid/versions');
  assert.equal(calls[0].init.method, 'POST');
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    title: 'Release candidate',
    description: 'Ready for review',
    expected_head_seq: 11,
    operation_id: 'operation-id',
  });
});

test('updates server-owned version metadata and explicitly clears a blank description', async () => {
  const calls = [];
  await updateNamedServerVersion({
    apiFetch: async (path, init) => {
      calls.push({ path, init });
      return Response.json({ id: 'version-id', snapshot_seq: 12 });
    },
    documentId: 'document-id',
    snapshotSeq: 12,
    title: 'Renamed',
    description: '   ',
  });

  assert.equal(calls[0].path, '/v1/documents/document-id/versions/12');
  assert.equal(calls[0].init.method, 'PATCH');
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    title: 'Renamed',
    description: null,
  });
});

test('surfaces conflict status so the viewer can refresh stale history', async () => {
  await assert.rejects(
    createNamedServerVersion({
      apiFetch: async () => new Response('', { status: 409 }),
      documentId: 'document-id',
      title: 'Stale version',
      expectedHeadSeq: 4,
    }),
    (error) => error instanceof ServerVersionMutationError && error.status === 409,
  );
});
