function normalizedPageId(pageId) {
  return String(pageId || '').trim();
}

export function markPageResourceRequest(record, pageId) {
  if (!record || typeof record !== 'object') {
    return record || null;
  }
  const normalized = normalizedPageId(pageId);
  if (!normalized) {
    return record;
  }
  if (!(record.requestedPageIds instanceof Set)) {
    record.requestedPageIds = new Set();
  }
  record.requestedPageIds.add(normalized);
  return record;
}

export function pageResourceCompletionOwnsActivePage(record, activePageId) {
  const requestedPageIds = record?.requestedPageIds;
  if (!(requestedPageIds instanceof Set) || requestedPageIds.size === 0) {
    return true;
  }
  const normalized = normalizedPageId(activePageId);
  return !!(normalized && requestedPageIds.has(normalized));
}

export function pageResourceWasRequestedByPage(record, pageId) {
  const requestedPageIds = record?.requestedPageIds;
  if (!(requestedPageIds instanceof Set) || requestedPageIds.size === 0) {
    return false;
  }
  const normalized = normalizedPageId(pageId);
  return !!(normalized && requestedPageIds.has(normalized));
}

export function incrementRequestedPageResourceRevisions(revisionsByPageId, record) {
  if (!(revisionsByPageId instanceof Map)) {
    return 0;
  }
  const requestedPageIds = record?.requestedPageIds;
  if (!(requestedPageIds instanceof Set) || requestedPageIds.size === 0) {
    return 0;
  }
  let incremented = 0;
  for (const pageId of requestedPageIds) {
    const normalized = normalizedPageId(pageId);
    if (!normalized) {
      continue;
    }
    revisionsByPageId.set(
      normalized,
      Math.max(Number(revisionsByPageId.get(normalized)) || 0, 0) + 1,
    );
    incremented += 1;
  }
  return incremented;
}

export function pageResourceRevision(globalRevision, revisionsByPageId, pageId) {
  const normalized = normalizedPageId(pageId);
  const pageRevision = (
    normalized
    && revisionsByPageId instanceof Map
  )
    ? Math.max(Number(revisionsByPageId.get(normalized)) || 0, 0)
    : 0;
  return Math.max(Number(globalRevision) || 0, 0) + pageRevision;
}
