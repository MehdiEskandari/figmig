const DEFAULT_TARGET_BYTES = 8 * 1024 * 1024;
export const SCENE_DOCUMENT_CHUNKED_BLOB_MIN_BYTES = 48 * 1024 * 1024;
export const SCENE_DOCUMENT_INITIAL_SYNC_BLOB_MAX_BYTES = 96 * 1024 * 1024;

function approximateBlobPartBytes(part) {
  if (typeof part === 'string') {
    return part.length;
  }
  if (part && Number.isFinite(Number(part.byteLength))) {
    return Math.max(Number(part.byteLength), 0);
  }
  if (part && Number.isFinite(Number(part.size))) {
    return Math.max(Number(part.size), 0);
  }
  return 0;
}

function defaultNow() {
  return globalThis.performance?.now?.() ?? Date.now();
}

function defaultYieldTask() {
  if (typeof MessageChannel === 'function') {
    return new Promise((resolve) => {
      const channel = new MessageChannel();
      channel.port1.onmessage = () => {
        channel.port1.close();
        channel.port2.close();
        resolve();
      };
      channel.port2.postMessage(0);
    });
  }
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export function groupSceneDocumentBlobParts(parts = [], options = {}) {
  const targetBytes = Math.max(
    Number(options.targetBytes) || DEFAULT_TARGET_BYTES,
    1,
  );
  const groups = [];
  let currentParts = [];
  let currentBytes = 0;
  let maxGroupApproximateBytes = 0;

  (Array.isArray(parts) ? parts : []).forEach((part) => {
    const partBytes = approximateBlobPartBytes(part);
    if (currentParts.length && currentBytes + partBytes > targetBytes) {
      groups.push(currentParts);
      maxGroupApproximateBytes = Math.max(maxGroupApproximateBytes, currentBytes);
      currentParts = [];
      currentBytes = 0;
    }
    currentParts.push(part);
    currentBytes += partBytes;
  });
  if (currentParts.length) {
    groups.push(currentParts);
    maxGroupApproximateBytes = Math.max(maxGroupApproximateBytes, currentBytes);
  }

  return {
    groups,
    targetBytes,
    maxGroupApproximateBytes,
  };
}

export function shouldAssembleSceneDocumentBlobInChunks(expandedByteLength, options = {}) {
  const override = String(options.override || '').toLowerCase();
  if (override === 'chunked') {
    return true;
  }
  if (override === 'sync') {
    return false;
  }
  const expandedBytes = Math.max(Number(expandedByteLength) || 0, 0);
  const requestedInitialSyncMaxBytes = Number(options.initialSyncMaxBytes);
  const initialSyncMaxBytes = Number.isFinite(requestedInitialSyncMaxBytes)
    ? Math.max(requestedInitialSyncMaxBytes, 0)
    : SCENE_DOCUMENT_INITIAL_SYNC_BLOB_MAX_BYTES;
  if (
    options.initialCoveredRaster === true
    && expandedBytes <= initialSyncMaxBytes
  ) {
    return false;
  }
  const minimumBytes = Math.max(
    Number(options.minimumBytes) || SCENE_DOCUMENT_CHUNKED_BLOB_MIN_BYTES,
    1,
  );
  return expandedBytes >= minimumBytes;
}

export async function assembleSceneDocumentBlobInChunks(parts = [], options = {}) {
  const BlobCtor = options.BlobCtor || globalThis.Blob;
  if (typeof BlobCtor !== 'function') {
    throw new TypeError('Blob constructor is unavailable');
  }
  const now = typeof options.now === 'function' ? options.now : defaultNow;
  const yieldTask = typeof options.yieldTask === 'function'
    ? options.yieldTask
    : defaultYieldTask;
  const shouldCancel = typeof options.shouldCancel === 'function'
    ? options.shouldCancel
    : () => false;
  const startedAt = now();
  const grouped = groupSceneDocumentBlobParts(parts, options);
  const chunkBlobs = [];
  let constructorMs = 0;
  let maxChunkMs = 0;
  let yields = 0;

  for (let groupIndex = 0; groupIndex < grouped.groups.length; groupIndex += 1) {
    const group = grouped.groups[groupIndex];
    if (shouldCancel()) {
      return {
        blob: null,
        cancelled: true,
        chunkCount: chunkBlobs.length,
        constructorMs,
        maxChunkMs,
        finalComposeMs: 0,
        wallMs: now() - startedAt,
        yields,
        targetBytes: grouped.targetBytes,
        maxGroupApproximateBytes: grouped.maxGroupApproximateBytes,
      };
    }
    const chunkStartedAt = now();
    chunkBlobs.push(new BlobCtor(group));
    const chunkMs = now() - chunkStartedAt;
    constructorMs += chunkMs;
    maxChunkMs = Math.max(maxChunkMs, chunkMs);
    if (groupIndex < grouped.groups.length - 1) {
      await yieldTask();
      yields += 1;
    }
  }

  if (shouldCancel()) {
    return {
      blob: null,
      cancelled: true,
      chunkCount: chunkBlobs.length,
      constructorMs,
      maxChunkMs,
      finalComposeMs: 0,
      wallMs: now() - startedAt,
      yields,
      targetBytes: grouped.targetBytes,
      maxGroupApproximateBytes: grouped.maxGroupApproximateBytes,
    };
  }
  const finalStartedAt = now();
  const blob = new BlobCtor(chunkBlobs, { type: options.type || '' });
  const finalComposeMs = now() - finalStartedAt;
  constructorMs += finalComposeMs;
  return {
    blob,
    cancelled: false,
    chunkCount: chunkBlobs.length,
    constructorMs,
    maxChunkMs,
    finalComposeMs,
    wallMs: now() - startedAt,
    yields,
    targetBytes: grouped.targetBytes,
    maxGroupApproximateBytes: grouped.maxGroupApproximateBytes,
  };
}
