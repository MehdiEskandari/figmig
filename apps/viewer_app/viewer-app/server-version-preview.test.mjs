import assert from 'node:assert/strict';
import test from 'node:test';
import * as Y from 'yjs';

import {
  decodeServerVersionPreview,
  decodeServerVersionPreviewPages,
  fetchServerVersionPreview,
  projectServerVersionPreview,
} from './server-version-preview.js';

function encodedPreviewUpdate() {
  const document = new Y.Doc();
  document.getMap('nodes').set('kept', { id: 'kept', name: 'Historical name' });
  document.getMap('nodes').set('removed', null);
  document.getMap('nodes').set('added', { id: 'added', name: 'Historical addition' });
  document.getMap('pages').set('page-a', { id: 'page-a', name: 'Historical page', sort_index: 1 });
  document.getMap('pages').set('page-b', { id: 'page-b', name: 'Earlier page', sort_index: 0 });
  document.getMap('meta').set('file_name', 'Historical file');
  const update = Y.encodeStateAsUpdateV2(document);
  document.destroy();
  return update;
}

test('decodes a checkpoint in an isolated Y.Doc and detaches its records', () => {
  const update = encodedPreviewUpdate();
  let decompressed = false;
  const preview = decodeServerVersionPreview(update, Y, {
    decompress(bytes) {
      decompressed = true;
      assert.deepEqual(bytes, update);
      return bytes;
    },
  });

  assert.equal(decompressed, true);
  assert.deepEqual(new Map(preview.nodes).get('kept'), {
    id: 'kept',
    name: 'Historical name',
  });
  assert.equal(new Map(preview.nodes).get('removed'), null);
  assert.equal(preview.meta.file_name, 'Historical file');
});

test('projects checkpoint deltas over the immutable manifest baseline', () => {
  const projection = projectServerVersionPreview({
    baselineNodes: [
      { id: 'kept', name: 'Manifest name', width: 100 },
      { id: 'removed', name: 'Delete me' },
      { id: 'untouched', name: 'Manifest only' },
    ],
    baselinePages: [
      { id: 'page-a', name: 'Manifest page', background: '#fff' },
      { id: 'page-b', name: 'Second page' },
    ],
    preview: decodeServerVersionPreview(encodedPreviewUpdate(), Y, { decompress: (bytes) => bytes }),
  });

  assert.deepEqual(projection.nodes, [
    { id: 'kept', name: 'Historical name' },
    { id: 'untouched', name: 'Manifest only' },
    { id: 'added', name: 'Historical addition' },
  ]);
  assert.deepEqual(projection.pages, [
    { id: 'page-b', name: 'Earlier page', sort_index: 0 },
    { id: 'page-a', name: 'Historical page', background: '#fff', sort_index: 1 },
  ]);
  assert.equal(projection.fileName, 'Historical file');
});

test('fetches the exact preview endpoint and returns renderable historical state', async () => {
  const firstDocument = new Y.Doc();
  firstDocument.getMap('nodes').set('page-a-node', { id: 'page-a-node', pageId: 'page-a' });
  const firstUpdate = Y.encodeStateAsUpdateV2(firstDocument);
  firstDocument.destroy();
  const secondDocument = new Y.Doc();
  secondDocument.getMap('nodes').set('page-b-node', { id: 'page-b-node', pageId: 'page-b' });
  const secondUpdate = Y.encodeStateAsUpdateV2(secondDocument);
  secondDocument.destroy();
  const calls = [];
  const projection = await fetchServerVersionPreview({
    apiFetch: async (path) => {
      calls.push(path);
      return Response.json({
        document_id: 'doc/with space',
        snapshot_seq: 42,
        pages: [
          { page_id: 'page-a', source_snapshot_seq: 40, update_base64: Buffer.from(firstUpdate).toString('base64') },
          { page_id: 'page-b', source_snapshot_seq: 42, update_base64: Buffer.from(secondUpdate).toString('base64') },
        ],
      });
    },
    documentId: 'doc/with space',
    snapshotSeq: 42,
    Y,
    baselineNodes: [{ id: 'kept', name: 'Current name' }],
    baselinePages: [{ id: 'page-a', name: 'Current page' }],
    decompress: (bytes) => bytes,
  });

  assert.deepEqual(calls, ['/v1/documents/doc%2Fwith%20space/versions/42/preview']);
  assert.deepEqual(projection.nodes.map((node) => node.id).sort(), ['kept', 'page-a-node', 'page-b-node']);
});

test('uses the runtime zstd decoder for a real compressed Yjs checkpoint', async () => {
  const compressed = Buffer.from(
    'KLUv/QBYoQIAAAAFitvesAMAAAEoEg9ub2Rlc2NvbXByZXNzZWQFCgEBAAEBAQEAdgICaWR3CmNvbXByZXNzZWQEbmFtZXcUUmVhbCB6c3RkIGNoZWNrcG9pbnQA',
    'base64',
  );
  const projection = await fetchServerVersionPreview({
    apiFetch: async () => Response.json({
      document_id: 'document-id',
      snapshot_seq: 7,
      pages: [{
        page_id: 'page-a',
        source_snapshot_seq: 7,
        update_base64: compressed.toString('base64'),
      }],
    }),
    documentId: 'document-id',
    snapshotSeq: 7,
    Y,
    baselineNodes: [],
    baselinePages: [],
  });

  assert.deepEqual(projection.nodes, [{
    id: 'compressed',
    name: 'Real zstd checkpoint',
  }]);
});

test('merges decoded page checkpoints without mutating a live Y.Doc', () => {
  const first = encodedPreviewUpdate();
  const secondDoc = new Y.Doc();
  secondDoc.getMap('nodes').set('second-page', { id: 'second-page' });
  const second = Y.encodeStateAsUpdateV2(secondDoc);
  secondDoc.destroy();
  const preview = decodeServerVersionPreviewPages([
    { update_base64: Buffer.from(first).toString('base64') },
    { update_base64: Buffer.from(second).toString('base64') },
  ], Y, { decompress: (bytes) => bytes });

  assert.deepEqual(Array.from(new Map(preview.nodes).keys()).sort(), [
    'added',
    'kept',
    'removed',
    'second-page',
  ]);
});

test('rejects failed preview responses without constructing local state', async () => {
  await assert.rejects(
    fetchServerVersionPreview({
      apiFetch: async () => new Response('', { status: 404 }),
      documentId: 'doc-id',
      snapshotSeq: 8,
      Y,
      baselineNodes: [],
      baselinePages: [],
      decompress: (bytes) => bytes,
    }),
    /version preview 404/,
  );
});
