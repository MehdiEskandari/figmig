import { assertExportOperationCurrent, waitForExportTurn } from './export-operation.js';

export async function pollJobUntilDone(
  jobId,
  {
    intervalMs = 1500,
    timeoutMs = 30000,
    apiFetch,
    operation,
  } = {},
) {
  if (typeof apiFetch !== 'function') {
    throw new Error('viewer auth helper missing');
  }
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    assertExportOperationCurrent(operation);
    const resp = await apiFetch(`/v1/jobs/${encodeURIComponent(jobId)}`, operation ? { signal: operation.signal } : undefined);
    assertExportOperationCurrent(operation);
    if (!resp.ok) {
      throw new Error(`job ${jobId} status ${resp.status}`);
    }
    const job = await resp.json();
    assertExportOperationCurrent(operation);
    if (job && (job.status === 'completed' || job.status === 'failed')) {
      return job;
    }
    await waitForExportTurn(intervalMs, operation);
  }
  throw new Error('export polling timed out');
}

const CANONICAL_EXPORT_FORMATS = new Set(['png', 'svg', 'pdf']);

export function canonicalExportFormat(value) {
  const format = String(value || '').trim().toLowerCase();
  return CANONICAL_EXPORT_FORMATS.has(format) ? format : null;
}

export function buildCanonicalExportPayload({
  pageId,
  format,
  scale = 1,
  nodeIds = [],
  revision = null,
  includeBackground = null,
  suffix = '',
} = {}) {
  const normalizedFormat = canonicalExportFormat(format);
  const normalizedPageId = String(pageId || '').trim();
  if (!normalizedFormat || !normalizedPageId) return null;

  const payload = {
    page_id: normalizedPageId,
    format: normalizedFormat,
  };
  if (normalizedFormat === 'png') {
    const normalizedScale = Number(scale);
    if (!Number.isFinite(normalizedScale) || normalizedScale <= 0 || normalizedScale > 64) {
      return null;
    }
    if (normalizedScale !== 1) payload.scale = normalizedScale;
  }
  const normalizedNodeIds = [...new Set((nodeIds || [])
    .map((nodeId) => String(nodeId || '').trim())
    .filter(Boolean))];
  if (normalizedNodeIds.length) payload.node_ids = normalizedNodeIds;
  const normalizedRevision = revision == null ? null : Number(revision);
  if (normalizedRevision != null && Number.isSafeInteger(normalizedRevision) && normalizedRevision >= 0) {
    payload.revision = normalizedRevision;
  }
  if (typeof includeBackground === 'boolean') {
    payload.include_background = includeBackground;
  }
  const normalizedSuffix = String(suffix || '').trim();
  if (normalizedSuffix) payload.suffix = normalizedSuffix;
  return payload;
}

export function buildCanonicalThumbnailPayload({
  pageId,
  nodeId = '',
  width = 1920,
  height = 1080,
  fit = 'cover',
  revision = null,
} = {}) {
  const normalizedPageId = String(pageId || '').trim();
  const normalizedWidth = Number(width);
  const normalizedHeight = Number(height);
  if (
    !normalizedPageId
    || !Number.isSafeInteger(normalizedWidth)
    || !Number.isSafeInteger(normalizedHeight)
    || normalizedWidth <= 0
    || normalizedHeight <= 0
    || normalizedWidth * normalizedHeight > 268_435_456
  ) {
    return null;
  }
  const payload = {
    page_id: normalizedPageId,
    width: normalizedWidth,
    height: normalizedHeight,
    fit: String(fit || '').toLowerCase() === 'contain' ? 'contain' : 'cover',
  };
  const normalizedNodeId = String(nodeId || '').trim();
  if (normalizedNodeId) payload.node_id = normalizedNodeId;
  const normalizedRevision = revision == null ? null : Number(revision);
  if (normalizedRevision != null && Number.isSafeInteger(normalizedRevision) && normalizedRevision >= 0) {
    payload.revision = normalizedRevision;
  }
  return payload;
}

// A canonical job must not silently race the browser's durable Yjs outbox.
// Wait for the current transaction to reach IndexedDB, flush it through the
// realtime ACK path, and reject when edits are still pending so callers can
// use a truthful local fallback instead of exporting a stale server revision.
export async function flushRealtimeBeforeCanonicalJob(
  realtime,
  { timeoutMs = 2500, intervalMs = 20, operation } = {},
) {
  assertExportOperationCurrent(operation);
  if (!realtime || typeof realtime.flushOfflineChanges !== 'function') {
    return { flushed: false, pendingCount: 0, unavailable: true };
  }
  const deadline = Date.now() + Math.max(Number(timeoutMs) || 0, 0);
  while (Date.now() < deadline) {
    assertExportOperationCurrent(operation);
    const debug = typeof realtime._debug === 'function' ? realtime._debug() : null;
    if ((Number(debug?.offlinePersistenceWrites) || 0) <= 0) break;
    await waitForExportTurn(Math.max(Number(intervalMs) || 1, 1), operation);
  }
  assertExportOperationCurrent(operation);
  await realtime.flushOfflineChanges();
  assertExportOperationCurrent(operation);
  const debug = typeof realtime._debug === 'function' ? realtime._debug() : null;
  const pendingCount = Math.max(
    Number(debug?.offlinePendingCount) || 0,
    Number(realtime.offlineChanges?.pendingCount) || 0,
  );
  const persistenceWrites = Number(debug?.offlinePersistenceWrites) || 0;
  if (pendingCount > 0 || persistenceWrites > 0) {
    throw new Error('document changes are still waiting to sync');
  }
  return { flushed: true, pendingCount: 0, unavailable: false };
}
