import assert from 'node:assert/strict';
import test from 'node:test';
import { createCapturedExportOperation } from './export-operation.js';

import {
  buildCanonicalExportPayload,
  buildCanonicalThumbnailPayload,
  canonicalExportFormat,
  flushRealtimeBeforeCanonicalJob,
  pollJobUntilDone,
} from './export-job-utils.js';

function createApiFetchFromSequence(responses) {
  let cursor = 0;
  return async (url) => {
    const entry = responses[Math.min(cursor, responses.length - 1)];
    cursor += 1;
    if (typeof entry === 'function') {
      return entry(url, cursor);
    }
    return entry;
  };
}

test('pollJobUntilDone returns job once completed', async () => {
  const apiFetch = createApiFetchFromSequence([
    {
      ok: true,
      json: async () => ({ status: 'in_progress' }),
    },
    {
      ok: true,
      json: async () => ({ status: 'completed', result: { download_url: '/export.png' } }),
    },
  ]);
  const job = await pollJobUntilDone('job-id', { apiFetch, intervalMs: 1, timeoutMs: 100 });
  assert.equal(job.status, 'completed');
  assert.equal(job.result.download_url, '/export.png');
});

test('pollJobUntilDone returns failed job', async () => {
  const apiFetch = createApiFetchFromSequence([
    {
      ok: true,
      json: async () => ({ status: 'failed', error: 'boom' }),
    },
  ]);
  const job = await pollJobUntilDone('job-id', { apiFetch, intervalMs: 1, timeoutMs: 100 });
  assert.equal(job.status, 'failed');
  assert.equal(job.error, 'boom');
});

test('pollJobUntilDone throws on timeout', async () => {
  const apiFetch = createApiFetchFromSequence([
    {
      ok: true,
      json: async () => ({ status: 'in_progress' }),
    },
  ]);
  await assert.rejects(
    () => pollJobUntilDone('job-id', { apiFetch, intervalMs: 1, timeoutMs: 5 }),
    /export polling timed out/,
  );
});

test('pollJobUntilDone throws on fetch failure', async () => {
  const apiFetch = createApiFetchFromSequence([
    {
      ok: false,
      status: 500,
      json: async () => ({}),
      text: async () => 'oops',
    },
  ]);
  await assert.rejects(
    () => pollJobUntilDone('job-id', { apiFetch, intervalMs: 1, timeoutMs: 50 }),
    /job job-id status 500/,
  );
});

test('canonical export payload carries selection and arbitrary safe PNG scale', () => {
  assert.deepEqual(buildCanonicalExportPayload({
    pageId: 'page:1',
    format: 'PNG',
    scale: 3,
    nodeIds: ['node:1', 'node:1', 'node:2'],
    includeBackground: false,
    suffix: '@3x',
  }), {
    page_id: 'page:1',
    format: 'png',
    scale: 3,
    node_ids: ['node:1', 'node:2'],
    include_background: false,
    suffix: '@3x',
  });
});

test('canonical export payload supports PDF and rejects invalid formats or scale', () => {
  assert.equal(canonicalExportFormat('PDF'), 'pdf');
  assert.deepEqual(buildCanonicalExportPayload({ pageId: 'p', format: 'pdf', scale: 9 }), {
    page_id: 'p',
    format: 'pdf',
  });
  assert.equal(buildCanonicalExportPayload({ pageId: 'p', format: 'jpg' }), null);
  assert.equal(buildCanonicalExportPayload({ pageId: 'p', format: 'png', scale: 0 }), null);
});

test('canonical thumbnail payload uses Figma custom-thumbnail dimensions and frame crop', () => {
  assert.deepEqual(buildCanonicalThumbnailPayload({
    pageId: 'page:1',
    nodeId: 'frame:2',
  }), {
    page_id: 'page:1',
    node_id: 'frame:2',
    width: 1920,
    height: 1080,
    fit: 'cover',
  });
  assert.equal(buildCanonicalThumbnailPayload({ pageId: 'p', width: 0 }), null);
});

test('canonical export waits for durable writes and flushes the realtime outbox', async () => {
  let debugCalls = 0;
  let flushCalls = 0;
  const realtime = {
    offlineChanges: { pendingCount: 0 },
    _debug() {
      debugCalls += 1;
      return {
        offlinePersistenceWrites: debugCalls < 2 ? 1 : 0,
        offlinePendingCount: 0,
      };
    },
    async flushOfflineChanges() {
      flushCalls += 1;
    },
  };
  const result = await flushRealtimeBeforeCanonicalJob(realtime, { timeoutMs: 100, intervalMs: 1 });
  assert.equal(flushCalls, 1);
  assert.deepEqual(result, { flushed: true, pendingCount: 0, unavailable: false });
});

test('canonical export rejects a stale server render while edits remain pending', async () => {
  const realtime = {
    offlineChanges: { pendingCount: 1 },
    _debug: () => ({ offlinePersistenceWrites: 0, offlinePendingCount: 1 }),
    flushOfflineChanges: async () => null,
  };
  await assert.rejects(
    () => flushRealtimeBeforeCanonicalJob(realtime, { timeoutMs: 5, intervalMs: 1 }),
    /still waiting to sync/,
  );
});

test('retired polling rejects late response bodies and passes the request cancellation signal', async () => {
  let resolveBody, init;
  const body = new Promise(resolve => { resolveBody = resolve; });
  const operation = createCapturedExportOperation(() => ({ key: 'selection' }));
  const run = pollJobUntilDone('job', { operation, apiFetch: async (_url, options) => {
    init = options;return { ok: true, json: () => body };
  } });
  await new Promise(resolve => setImmediate(resolve));operation.cancel();
  resolveBody({ status: 'completed', result: { download_url: '/late.png' } });
  await assert.rejects(run, { name: 'AbortError' });assert.equal(init.signal, operation.signal);
});

test('retiring a durable-write wait stops export while leaving the shared realtime service intact', async () => {
  let flushes = 0;
  const operation = createCapturedExportOperation(() => ({ key: 'selection' }));
  const run = flushRealtimeBeforeCanonicalJob({ _debug: () => ({ offlinePersistenceWrites: 1 }),
    flushOfflineChanges: async () => { flushes++; } }, { operation, timeoutMs: 60000, intervalMs: 30000 });
  operation.cancel();await assert.rejects(run, { name: 'AbortError' });assert.equal(flushes, 0);
});
