function normalizedPageId(value) {
  return String(value || '').trim();
}

export function reorderVisiblePagesInDocumentOrder({
  pages = [],
  visiblePageIds = [],
  pageId,
  targetIndex,
} = {}) {
  const orderedPages = Array.isArray(pages) ? pages.filter((page) => page?.id) : [];
  const pageById = new Map(orderedPages.map((page) => [page.id, page]));
  const normalizedVisibleIds = [];
  const seenVisibleIds = new Set();
  for (const candidateId of visiblePageIds || []) {
    const candidate = normalizedPageId(candidateId);
    if (!candidate || seenVisibleIds.has(candidate) || !pageById.has(candidate)) {
      continue;
    }
    seenVisibleIds.add(candidate);
    normalizedVisibleIds.push(candidate);
  }
  const sourceId = normalizedPageId(pageId);
  const sourceIndex = normalizedVisibleIds.indexOf(sourceId);
  if (sourceIndex === -1 || normalizedVisibleIds.length < 2) {
    return {
      changed: false,
      pages: orderedPages.slice(),
      sourceIndex,
      targetIndex: sourceIndex,
      visiblePageIds: normalizedVisibleIds,
    };
  }
  const clampedTargetIndex = Math.max(
    0,
    Math.min(
      Math.trunc(Number(targetIndex) || 0),
      normalizedVisibleIds.length - 1,
    ),
  );
  if (clampedTargetIndex === sourceIndex) {
    return {
      changed: false,
      pages: orderedPages.slice(),
      sourceIndex,
      targetIndex: clampedTargetIndex,
      visiblePageIds: normalizedVisibleIds,
    };
  }

  const reorderedVisibleIds = normalizedVisibleIds.slice();
  reorderedVisibleIds.splice(sourceIndex, 1);
  reorderedVisibleIds.splice(clampedTargetIndex, 0, sourceId);
  let visibleCursor = 0;
  const reorderedPages = orderedPages.map((page) => (
    seenVisibleIds.has(page.id)
      ? pageById.get(reorderedVisibleIds[visibleCursor++])
      : page
  ));
  return {
    changed: true,
    pages: reorderedPages,
    sourceIndex,
    targetIndex: clampedTargetIndex,
    visiblePageIds: reorderedVisibleIds,
  };
}

export function pageReorderTargetIndex(rows = [], sourcePageId, clientY) {
  const sourceId = normalizedPageId(sourcePageId);
  const pointerY = Number(clientY);
  if (!sourceId || !Number.isFinite(pointerY)) {
    return -1;
  }
  const candidates = [];
  let sourceFound = false;
  for (const row of rows || []) {
    const pageId = normalizedPageId(row?.pageId);
    const top = Number(row?.top);
    const bottom = Number(row?.bottom);
    if (!pageId || !Number.isFinite(top) || !Number.isFinite(bottom) || bottom < top) {
      continue;
    }
    if (pageId === sourceId) {
      sourceFound = true;
      continue;
    }
    candidates.push({ pageId, top, bottom });
  }
  if (!sourceFound) {
    return -1;
  }
  const firstLaterRow = candidates.findIndex((row) => (
    pointerY < row.top + ((row.bottom - row.top) / 2)
  ));
  return firstLaterRow === -1 ? candidates.length : firstLaterRow;
}
