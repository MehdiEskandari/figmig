export function pageFirstVisitVisualReady(options = {}) {
  const pageId = String(options.pageId || '');
  const activePageId = String(options.activePageId || '');
  if (!pageId || pageId !== activePageId) {
    return false;
  }
  if (options.resourcesReady === false) {
    return false;
  }
  return !!(
    options.rasterCanvasPainted === true
    || options.tileCanvasPainted === true
    || options.gpuFramePresented === true
    || options.emptyPageRendered === true
  );
}

export function pageFirstVisitMinimumVisibleDelay(options = {}) {
  const startedAt = Number(options.startedAt);
  const now = Number(options.now);
  const minimumVisibleMs = Math.max(Number(options.minimumVisibleMs) || 0, 0);
  if (!Number.isFinite(startedAt) || !Number.isFinite(now) || startedAt <= 0 || minimumVisibleMs <= 0) {
    return 0;
  }
  return Math.max(Math.ceil(minimumVisibleMs - Math.max(now - startedAt, 0)), 0);
}

export function createPageFirstVisitReadiness(initialReadyPageIds = []) {
  const readyPageIds = new Set(
    Array.from(initialReadyPageIds || [], (pageId) => String(pageId || '')).filter(Boolean),
  );
  let generation = 0;
  let pending = null;

  function begin(pageId) {
    const normalizedPageId = String(pageId || '');
    generation += 1;
    const showSkeleton = !!normalizedPageId && !readyPageIds.has(normalizedPageId);
    pending = showSkeleton
      ? { token: generation, pageId: normalizedPageId }
      : null;
    return {
      token: generation,
      pageId: normalizedPageId,
      showSkeleton,
    };
  }

  function markReady(pageId, options = {}) {
    const normalizedPageId = String(pageId || '');
    if (!normalizedPageId) {
      return { changed: false, releasedPending: false };
    }
    if (
      Object.prototype.hasOwnProperty.call(options, 'activePageId')
      && normalizedPageId !== String(options.activePageId || '')
    ) {
      return { changed: false, releasedPending: false };
    }
    const changed = !readyPageIds.has(normalizedPageId);
    readyPageIds.add(normalizedPageId);
    const releasedPending = pending?.pageId === normalizedPageId;
    if (releasedPending) {
      pending = null;
    }
    return { changed, releasedPending };
  }

  function finish(token, pageId, options = {}) {
    const normalizedPageId = String(pageId || '');
    if (
      !pending
      || Number(token) !== pending.token
      || normalizedPageId !== pending.pageId
    ) {
      return false;
    }
    if (options.ready === true) {
      readyPageIds.add(normalizedPageId);
    }
    pending = null;
    return true;
  }

  function invalidate(pageId) {
    const normalizedPageId = String(pageId || '');
    if (!normalizedPageId) {
      return false;
    }
    const changed = readyPageIds.delete(normalizedPageId);
    if (pending?.pageId === normalizedPageId) {
      generation += 1;
      pending = null;
      return true;
    }
    return changed;
  }

  function prune(validPageIds) {
    const valid = new Set(
      Array.from(validPageIds || [], (pageId) => String(pageId || '')).filter(Boolean),
    );
    let changed = false;
    for (const pageId of readyPageIds) {
      if (!valid.has(pageId)) {
        readyPageIds.delete(pageId);
        changed = true;
      }
    }
    const releasedPending = !!pending && !valid.has(pending.pageId);
    if (releasedPending) {
      generation += 1;
      pending = null;
      changed = true;
    }
    return { changed, releasedPending };
  }

  function snapshot() {
    return {
      readyPageIds: [...readyPageIds],
      pending: pending ? { ...pending } : null,
      generation,
    };
  }

  return {
    begin,
    finish,
    invalidate,
    isReady: (pageId) => readyPageIds.has(String(pageId || '')),
    markReady,
    prune,
    snapshot,
  };
}
