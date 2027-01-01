import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  assembleSceneDocumentBlobInChunks,
  groupSceneDocumentBlobParts,
  SCENE_DOCUMENT_CHUNKED_BLOB_MIN_BYTES,
  SCENE_DOCUMENT_INITIAL_SYNC_BLOB_MAX_BYTES,
  shouldAssembleSceneDocumentBlobInChunks,
} from './scene-document-async-blob.js';

test('groups ordered parts without changing their identity or order', () => {
  const bytes = new Uint8Array([1, 2, 3]);
  const parts = ['ab', bytes, 'cdef', 'g'];
  const result = groupSceneDocumentBlobParts(parts, { targetBytes: 5 });

  assert.deepEqual(result.groups, [['ab', bytes], ['cdef', 'g']]);
  assert.equal(result.targetBytes, 5);
  assert.equal(result.maxGroupApproximateBytes, 5);
});

test('assembles byte-identical Blob-of-Blobs while yielding between chunks', async () => {
  const parts = ['ab', new Uint8Array([99, 100]), 'efgh'];
  let yields = 0;
  const result = await assembleSceneDocumentBlobInChunks(parts, {
    targetBytes: 4,
    type: 'image/svg+xml;charset=utf-8',
    yieldTask: async () => {
      yields += 1;
    },
  });

  assert.equal(result.cancelled, false);
  assert.equal(result.chunkCount, 2);
  assert.equal(result.yields, 1);
  assert.equal(yields, 1);
  assert.equal(result.blob.type, 'image/svg+xml;charset=utf-8');
  assert.equal(Buffer.from(await result.blob.arrayBuffer()).toString('utf8'), 'abcdefgh');
});

test('cancels after a yielded chunk without composing a publishable Blob', async () => {
  let cancelled = false;
  const result = await assembleSceneDocumentBlobInChunks(['abcd', 'efgh'], {
    targetBytes: 4,
    shouldCancel: () => cancelled,
    yieldTask: async () => {
      cancelled = true;
    },
  });

  assert.equal(result.cancelled, true);
  assert.equal(result.blob, null);
  assert.equal(result.chunkCount, 1);
  assert.equal(result.yields, 1);
});

test('auto-selects chunked assembly only for expanded rasters at the size threshold', () => {
  assert.equal(
    shouldAssembleSceneDocumentBlobInChunks(SCENE_DOCUMENT_CHUNKED_BLOB_MIN_BYTES - 1),
    false,
  );
  assert.equal(
    shouldAssembleSceneDocumentBlobInChunks(SCENE_DOCUMENT_CHUNKED_BLOB_MIN_BYTES),
    true,
  );
  assert.equal(shouldAssembleSceneDocumentBlobInChunks(1, { override: 'chunked' }), true);
  assert.equal(
    shouldAssembleSceneDocumentBlobInChunks(Number.MAX_SAFE_INTEGER, { override: 'sync' }),
    false,
  );
});

test('keeps a bounded covered bootstrap raster synchronous and later large rasters chunked', () => {
  const applePayExpandedBytes = 78_435_846;
  assert.equal(
    shouldAssembleSceneDocumentBlobInChunks(applePayExpandedBytes, {
      initialCoveredRaster: true,
    }),
    false,
  );
  assert.equal(shouldAssembleSceneDocumentBlobInChunks(applePayExpandedBytes), true);
  assert.equal(
    shouldAssembleSceneDocumentBlobInChunks(
      SCENE_DOCUMENT_INITIAL_SYNC_BLOB_MAX_BYTES + 1,
      { initialCoveredRaster: true },
    ),
    true,
  );
  assert.equal(
    shouldAssembleSceneDocumentBlobInChunks(applePayExpandedBytes, {
      initialCoveredRaster: true,
      override: 'chunked',
    }),
    true,
  );
});

test('viewer audit path claims pending ownership before chunked assembly and cancels stale work', async () => {
  const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
  const pendingOwnershipIndex = viewerSource.indexOf(
    'sceneDocumentRasterState.pendingMarkup = rawMarkup;',
  );
  const assemblyIndex = viewerSource.indexOf(
    'assembleSceneDocumentBlobInChunks(blobPlan.parts',
  );

  assert.match(
    viewerSource,
    /performanceAuditBeaconEnabled[\s\S]*rasterBlobAssembly/,
  );
  assert.ok(pendingOwnershipIndex >= 0);
  assert.ok(assemblyIndex > pendingOwnershipIndex);
  assert.match(
    viewerSource.slice(assemblyIndex, assemblyIndex + 700),
    /shouldCancel: \(\) => sceneDocumentRasterState\.loadToken !== token/,
  );
  assert.match(
    viewerSource.slice(pendingOwnershipIndex, assemblyIndex),
    /const beginRasterImageLoad = \(blob, assemblyMetrics = \{\}\) =>/,
  );
  assert.match(
    viewerSource.slice(pendingOwnershipIndex, assemblyIndex),
    /shouldAssembleSceneDocumentBlobInChunks\([\s\S]*blobPlan\.expandedMarkupLength[\s\S]*initialCoveredRaster/,
  );
  assert.match(
    viewerSource.slice(assemblyIndex, assemblyIndex + 900),
    /recordBlobAssemblyMetrics\(\{[\s\S]*mode: 'chunked'[\s\S]*blob-assembly-cancelled/,
  );
});
