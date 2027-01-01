function cloneJson(value) {
  if (value === undefined) return undefined;
  return JSON.parse(JSON.stringify(value));
}

function mapEntries(map) {
  const entries = [];
  map?.forEach?.((value, key) => {
    entries.push([String(key), cloneJson(value)]);
  });
  return entries;
}

/**
 * Decode a server-owned, zstd-wrapped Yjs checkpoint without applying it to
 * the live collaborative Y.Doc. The returned values are detached JSON records
 * so a read-only preview cannot mutate the checkpoint document by reference.
 */
export function decodeServerVersionPreview(compressedBytes, Y, options = {}) {
  if (!Y?.Doc || typeof Y.applyUpdateV2 !== 'function') {
    throw new Error('Yjs is unavailable for version preview.');
  }
  const source = compressedBytes instanceof Uint8Array
    ? compressedBytes
    : new Uint8Array(compressedBytes || 0);
  const decompress = options.decompress;
  if (typeof decompress !== 'function') {
    throw new Error('Zstandard decompression is unavailable for version preview.');
  }
  const update = decompress(source);
  const previewDocument = new Y.Doc();
  try {
    Y.applyUpdateV2(previewDocument, update, 'version-preview');
    return {
      nodes: mapEntries(previewDocument.getMap('nodes')),
      pages: mapEntries(previewDocument.getMap('pages')),
      meta: Object.fromEntries(mapEntries(previewDocument.getMap('meta'))),
    };
  } finally {
    previewDocument.destroy?.();
  }
}

function bytesFromBase64(value) {
  const text = String(value || '').trim();
  if (!text) throw new Error('Version preview page is missing its update.');
  const binary = globalThis.atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

export function decodeServerVersionPreviewPages(pages, Y, options = {}) {
  if (!Array.isArray(pages) || !pages.length) {
    throw new Error('Version preview contains no pages.');
  }
  const nodes = new Map();
  const pageRecords = new Map();
  const meta = {};
  for (const page of pages) {
    const preview = decodeServerVersionPreview(bytesFromBase64(page?.update_base64), Y, options);
    for (const [key, value] of preview.nodes) nodes.set(key, value);
    for (const [key, value] of preview.pages) pageRecords.set(key, value);
    Object.assign(meta, preview.meta);
  }
  return {
    nodes: Array.from(nodes.entries()),
    pages: Array.from(pageRecords.entries()),
    meta,
  };
}

/**
 * Rebuild the historical document state from the immutable imported manifest
 * plus the checkpoint's realtime delta maps. This deliberately does not use
 * the current canvas as its baseline, which would leak newer edits into an
 * older preview.
 */
export function projectServerVersionPreview({
  baselineNodes = [],
  baselinePages = [],
  preview,
} = {}) {
  const nodeById = new Map(
    baselineNodes
      .filter((node) => node?.id)
      .map((node) => [String(node.id), cloneJson(node)]),
  );
  for (const [nodeId, value] of preview?.nodes || []) {
    if (value === null || value === undefined) {
      nodeById.delete(String(nodeId));
    } else if (value && typeof value === 'object') {
      nodeById.set(String(nodeId), cloneJson({ ...value, id: value.id || String(nodeId) }));
    }
  }

  const baselinePageOrder = new Map();
  const pageById = new Map(
    baselinePages
      .filter((page) => page?.id)
      .map((page, index) => {
        baselinePageOrder.set(String(page.id), index);
        return [String(page.id), cloneJson(page)];
      }),
  );
  for (const [pageId, value] of preview?.pages || []) {
    const key = String(pageId);
    if (value === null || value === undefined) {
      pageById.delete(key);
    } else if (value && typeof value === 'object') {
      pageById.set(key, cloneJson({ ...(pageById.get(key) || {}), ...value, id: value.id || key }));
    }
  }
  const pages = Array.from(pageById.values()).sort((left, right) => {
    const leftIndex = Number.isFinite(Number(left?.sort_index))
      ? Number(left.sort_index)
      : (baselinePageOrder.get(String(left?.id)) ?? Number.MAX_SAFE_INTEGER);
    const rightIndex = Number.isFinite(Number(right?.sort_index))
      ? Number(right.sort_index)
      : (baselinePageOrder.get(String(right?.id)) ?? Number.MAX_SAFE_INTEGER);
    return leftIndex - rightIndex;
  });

  return {
    nodes: Array.from(nodeById.values()),
    pages,
    fileName: typeof preview?.meta?.file_name === 'string'
      ? preview.meta.file_name.trim()
      : '',
  };
}

export async function fetchServerVersionPreview({
  apiFetch,
  documentId,
  snapshotSeq,
  Y,
  baselineNodes,
  baselinePages,
  decompress,
} = {}) {
  if (typeof apiFetch !== 'function' || !documentId || !Number.isFinite(Number(snapshotSeq))) {
    throw new Error('Version preview request is incomplete.');
  }
  const response = await apiFetch(
    `/v1/documents/${encodeURIComponent(documentId)}/versions/${encodeURIComponent(snapshotSeq)}/preview`,
  );
  if (!response?.ok) {
    throw new Error(`version preview ${response?.status || 'failed'}`);
  }
  const payload = await response.json();
  const decompressSnapshot = decompress || (await import('fzstd')).decompress;
  return projectServerVersionPreview({
    baselineNodes,
    baselinePages,
    preview: decodeServerVersionPreviewPages(payload?.pages, Y, { decompress: decompressSnapshot }),
  });
}
