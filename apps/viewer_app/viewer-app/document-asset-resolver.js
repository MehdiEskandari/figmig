const DEFAULT_BATCH_SIZE = 100;
const DEFAULT_REFRESH_AFTER_MS = 50 * 60 * 1000;
const DEFAULT_EXPIRES_AFTER_MS = 60 * 60 * 1000;
const DEFAULT_EXPIRY_SAFETY_MS = 5 * 60 * 1000;
const DEFAULT_RETRY_BASE_MS = 1000;
const DEFAULT_RETRY_MAX_MS = 30 * 1000;
const DOCUMENT_ASSET_NAME_RE = /^[a-f0-9]{64}\.(?:png|jpg|webp|gif|svg|mp4|mov|webm)$/;

function normalizedDocumentId(documentId) {
  return String(documentId || '').trim();
}

export function canonicalDocumentAssetUrl(documentId, rawUrl) {
  const docId = normalizedDocumentId(documentId);
  const input = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!docId || !input) return '';

  let parsed;
  try {
    parsed = new URL(input);
  } catch {
    return '';
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';

  const marker = `/assets/${encodeURIComponent(docId)}/`;
  const markerIndex = parsed.pathname.lastIndexOf(marker);
  if (markerIndex < 0) return '';
  const objectName = parsed.pathname.slice(markerIndex + marker.length);
  if (!DOCUMENT_ASSET_NAME_RE.test(objectName)) return '';

  parsed.search = '';
  parsed.hash = '';
  return parsed.toString();
}

function awsSignedExpiry(downloadUrl) {
  try {
    const parsed = new URL(downloadUrl);
    const rawDate = parsed.searchParams.get('X-Amz-Date')
      || parsed.searchParams.get('x-amz-date');
    const rawSeconds = parsed.searchParams.get('X-Amz-Expires')
      || parsed.searchParams.get('x-amz-expires');
    if (!/^\d{8}T\d{6}Z$/.test(rawDate || '')) return 0;
    const seconds = Number(rawSeconds);
    if (!Number.isFinite(seconds) || seconds <= 0) return 0;
    const iso = `${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}-${rawDate.slice(6, 8)}T`
      + `${rawDate.slice(9, 11)}:${rawDate.slice(11, 13)}:${rawDate.slice(13, 15)}Z`;
    const signedAt = Date.parse(iso);
    return Number.isFinite(signedAt) ? signedAt + seconds * 1000 : 0;
  } catch {
    return 0;
  }
}

export function collectDocumentAssetBindings(documentId, node) {
  const bindings = new Map();
  const visited = new Set();

  function visit(value) {
    if (!value || typeof value !== 'object' || visited.has(value)) return;
    visited.add(value);
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }

    const candidates = [
      [value.imageRef || value.imageHash, value.imageUrl],
      [value.posterRef, value.posterUrl],
      [value.videoRef || value.assetRef, value.videoUrl || value.assetUrl],
    ];
    candidates.forEach(([rawRef, rawUrl]) => {
      const assetRef = typeof rawRef === 'string' ? rawRef : '';
      const assetUrl = canonicalDocumentAssetUrl(documentId, rawUrl);
      if (assetRef && assetUrl) {
        bindings.set(assetRef, assetUrl);
      }
    });
    Object.values(value).forEach(visit);
  }

  visit(node);
  return bindings;
}

export function createDocumentAssetResolver({
  documentId,
  imageMap,
  getApiFetch,
  onResolved,
  now = () => Date.now(),
  queueMicrotaskFn = (callback) => queueMicrotask(callback),
  setTimeoutFn = (callback, delay) => setTimeout(callback, delay),
  clearTimeoutFn = (timer) => clearTimeout(timer),
  batchSize = DEFAULT_BATCH_SIZE,
  refreshAfterMs = DEFAULT_REFRESH_AFTER_MS,
  expiresAfterMs = DEFAULT_EXPIRES_AFTER_MS,
  expirySafetyMs = DEFAULT_EXPIRY_SAFETY_MS,
  retryBaseMs = DEFAULT_RETRY_BASE_MS,
  retryMaxMs = DEFAULT_RETRY_MAX_MS,
  eventTarget = typeof window !== 'undefined' ? window : null,
  visibilityTarget = typeof document !== 'undefined' ? document : null,
} = {}) {
  const docId = normalizedDocumentId(documentId);
  const runtimeImageMap = imageMap && typeof imageMap === 'object' ? imageMap : {};
  const nodeBindings = new Map();
  const nodeIdsByCanonical = new Map();
  const bindingCounts = new Map();
  const refsByCanonical = new Map();
  const refCanonical = new Map();
  const cache = new Map();
  const renderUrlCanonical = new Map();
  const renderFailureCounts = new Map();
  const failedRenderUrls = new Set();
  const pending = new Set();
  let inFlight = null;
  let flushScheduled = false;
  let retryTimer = null;
  let refreshTimer = null;
  let retryAttempt = 0;
  let destroyed = false;
  let requestCount = 0;
  let lastError = '';

  function countKey(imageRef, canonicalUrl) {
    return `${imageRef}\u0000${canonicalUrl}`;
  }

  function addRef(imageRef, canonicalUrl) {
    if (!imageRef || !canonicalUrl) return;
    const key = countKey(imageRef, canonicalUrl);
    bindingCounts.set(key, (bindingCounts.get(key) || 0) + 1);
    if (!refsByCanonical.has(canonicalUrl)) {
      refsByCanonical.set(canonicalUrl, new Set());
    }
    refsByCanonical.get(canonicalUrl).add(imageRef);
    refCanonical.set(imageRef, canonicalUrl);
  }

  function removeRef(imageRef, canonicalUrl) {
    const key = countKey(imageRef, canonicalUrl);
    const nextCount = Math.max((bindingCounts.get(key) || 0) - 1, 0);
    if (nextCount > 0) {
      bindingCounts.set(key, nextCount);
      return;
    }
    bindingCounts.delete(key);
    const refs = refsByCanonical.get(canonicalUrl);
    refs?.delete(imageRef);
    if (refs && refs.size === 0) refsByCanonical.delete(canonicalUrl);
    if (refCanonical.get(imageRef) === canonicalUrl) {
      refCanonical.delete(imageRef);
    }
  }

  function addNodeCanonicalBinding(nodeId, canonicalUrl) {
    if (!nodeId || !canonicalUrl) return;
    if (!nodeIdsByCanonical.has(canonicalUrl)) {
      nodeIdsByCanonical.set(canonicalUrl, new Set());
    }
    nodeIdsByCanonical.get(canonicalUrl).add(nodeId);
  }

  function removeNodeCanonicalBinding(nodeId, canonicalUrl) {
    const nodeIds = nodeIdsByCanonical.get(canonicalUrl);
    if (!nodeIds) return;
    nodeIds.delete(nodeId);
    if (nodeIds.size === 0) {
      nodeIdsByCanonical.delete(canonicalUrl);
    }
  }

  function cacheTiming(downloadUrl, resolvedAt) {
    const signedExpiry = awsSignedExpiry(downloadUrl);
    const expiresAt = signedExpiry > 0
      ? signedExpiry
      : resolvedAt + Math.max(expiresAfterMs, 1000);
    const preferredRefreshAt = resolvedAt + Math.max(refreshAfterMs, 1000);
    const safeRefreshAt = Math.max(expiresAt - Math.max(expirySafetyMs, 0), resolvedAt);
    return {
      expiresAt,
      refreshAt: Math.min(preferredRefreshAt, safeRefreshAt),
    };
  }

  function setRuntimeMappings(canonicalUrl, downloadUrl) {
    for (const imageRef of refsByCanonical.get(canonicalUrl) || []) {
      if (refCanonical.get(imageRef) === canonicalUrl) {
        runtimeImageMap[imageRef] = downloadUrl;
      }
    }
  }

  function clearRuntimeMappings(canonicalUrl, downloadUrl) {
    for (const imageRef of refsByCanonical.get(canonicalUrl) || []) {
      if (
        refCanonical.get(imageRef) === canonicalUrl
        && (!downloadUrl || runtimeImageMap[imageRef] === downloadUrl)
      ) {
        delete runtimeImageMap[imageRef];
      }
    }
  }

  function rememberResolved(canonicalUrl, downloadUrl, options = {}) {
    if (!canonicalUrl || typeof downloadUrl !== 'string' || !downloadUrl) return false;
    const resolvedAt = Number(options.resolvedAt) || now();
    const timing = cacheTiming(downloadUrl, resolvedAt);
    const previous = cache.get(canonicalUrl);
    if (previous?.downloadUrl) {
      renderUrlCanonical.delete(previous.downloadUrl);
    }
    cache.set(canonicalUrl, {
      canonicalUrl,
      downloadUrl,
      resolvedAt,
      refreshAt: timing.refreshAt,
      expiresAt: timing.expiresAt,
    });
    renderUrlCanonical.set(downloadUrl, canonicalUrl);
    setRuntimeMappings(canonicalUrl, downloadUrl);
    scheduleRefreshTimer();
    return previous?.downloadUrl !== downloadUrl;
  }

  function seedFromRuntime(imageRef, canonicalUrl) {
    const mapped = typeof runtimeImageMap[imageRef] === 'string'
      ? runtimeImageMap[imageRef]
      : '';
    if (!mapped || mapped === canonicalUrl) return false;
    if (canonicalDocumentAssetUrl(docId, mapped) !== canonicalUrl) return false;
    const existing = cache.get(canonicalUrl);
    if (existing?.downloadUrl === mapped) {
      if (now() >= existing.refreshAt) enqueue(canonicalUrl);
      return true;
    }
    rememberResolved(canonicalUrl, mapped);
    return true;
  }

  function enqueue(canonicalUrl) {
    if (destroyed || !docId || !canonicalUrl) return;
    pending.add(canonicalUrl);
    if (flushScheduled || inFlight) return;
    flushScheduled = true;
    queueMicrotaskFn(() => {
      flushScheduled = false;
      void flush();
    });
  }

  function clearRetryTimer() {
    if (retryTimer !== null) {
      clearTimeoutFn(retryTimer);
      retryTimer = null;
    }
  }

  function scheduleRetry() {
    if (destroyed || retryTimer !== null || pending.size === 0) return;
    const delay = Math.min(
      Math.max(retryBaseMs, 1) * (2 ** Math.min(retryAttempt, 8)),
      Math.max(retryMaxMs, retryBaseMs, 1),
    );
    retryAttempt += 1;
    retryTimer = setTimeoutFn(() => {
      retryTimer = null;
      void flush();
    }, delay);
  }

  function scheduleRefreshTimer() {
    if (refreshTimer !== null) {
      clearTimeoutFn(refreshTimer);
      refreshTimer = null;
    }
    if (destroyed || cache.size === 0) return;
    let earliest = Infinity;
    for (const [canonicalUrl, record] of cache) {
      if (!refsByCanonical.has(canonicalUrl)) continue;
      earliest = Math.min(earliest, record.refreshAt);
    }
    if (!Number.isFinite(earliest)) return;
    const delay = Math.max(earliest - now(), 1);
    refreshTimer = setTimeoutFn(() => {
      refreshTimer = null;
      refreshExpired();
    }, delay);
  }

  function refreshExpired() {
    const currentTime = now();
    for (const [canonicalUrl, record] of cache) {
      if (refsByCanonical.has(canonicalUrl) && currentTime >= record.refreshAt) {
        enqueue(canonicalUrl);
      }
    }
    scheduleRefreshTimer();
  }

  async function flush() {
    if (destroyed || inFlight) return inFlight;
    if (pending.size === 0) return null;
    const apiFetch = typeof getApiFetch === 'function' ? getApiFetch() : null;
    if (typeof apiFetch !== 'function') {
      lastError = 'API fetch bridge is unavailable';
      scheduleRetry();
      return null;
    }

    const batch = Array.from(pending).slice(0, Math.max(1, Math.min(batchSize, DEFAULT_BATCH_SIZE)));
    batch.forEach((canonicalUrl) => pending.delete(canonicalUrl));
    requestCount += 1;
    inFlight = (async () => {
      try {
        const response = await apiFetch(
          `/v1/documents/${encodeURIComponent(docId)}/assets/resolve`,
          {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ asset_urls: batch }),
          },
        );
        if (!response?.ok) {
          throw new Error(`asset resolver HTTP ${response?.status || 0}`);
        }
        const body = await response.json();
        const returned = new Set();
        const changed = [];
        const changes = [];
        for (const asset of Array.isArray(body?.assets) ? body.assets : []) {
          const canonicalUrl = canonicalDocumentAssetUrl(docId, asset?.asset_url);
          const downloadUrl = typeof asset?.download_url === 'string'
            ? asset.download_url
            : '';
          if (!canonicalUrl || !batch.includes(canonicalUrl) || !downloadUrl) continue;
          returned.add(canonicalUrl);
          const previousDownloadUrl = cache.get(canonicalUrl)?.downloadUrl || '';
          if (rememberResolved(canonicalUrl, downloadUrl)) {
            changed.push(canonicalUrl);
            changes.push({
              canonicalUrl,
              previousDownloadUrl,
              downloadUrl,
            });
          }
        }
        retryAttempt = 0;
        lastError = '';
        clearRetryTimer();
        if (changed.length && typeof onResolved === 'function') {
          const affectedNodeIds = new Set();
          changed.forEach((canonicalUrl) => {
            (nodeIdsByCanonical.get(canonicalUrl) || []).forEach((nodeId) => {
              affectedNodeIds.add(nodeId);
            });
          });
          onResolved(changed, {
            nodeIds: Array.from(affectedNodeIds),
            changes,
          });
        }
        return { requested: batch, returned: Array.from(returned), changed };
      } catch (error) {
        batch.forEach((canonicalUrl) => pending.add(canonicalUrl));
        lastError = error instanceof Error ? error.message : String(error);
        scheduleRetry();
        return null;
      } finally {
        inFlight = null;
        if (pending.size > 0 && retryTimer === null) {
          enqueue(Array.from(pending)[0]);
        }
      }
    })();
    return inFlight;
  }

  function registerNode(node) {
    const nodeId = typeof node?.id === 'string' ? node.id : '';
    if (!nodeId) return 0;
    const previous = nodeBindings.get(nodeId);
    if (previous) {
      for (const [imageRef, canonicalUrl] of previous) {
        removeRef(imageRef, canonicalUrl);
      }
      new Set(previous.values()).forEach((canonicalUrl) => {
        removeNodeCanonicalBinding(nodeId, canonicalUrl);
      });
    }
    const next = collectDocumentAssetBindings(docId, node);
    nodeBindings.set(nodeId, next);
    for (const [imageRef, canonicalUrl] of next) {
      addRef(imageRef, canonicalUrl);
      if (!seedFromRuntime(imageRef, canonicalUrl)) {
        const record = cache.get(canonicalUrl);
        if (record?.downloadUrl && now() < record.expiresAt) {
          runtimeImageMap[imageRef] = record.downloadUrl;
          if (now() >= record.refreshAt) enqueue(canonicalUrl);
        } else {
          enqueue(canonicalUrl);
        }
      }
    }
    new Set(next.values()).forEach((canonicalUrl) => {
      addNodeCanonicalBinding(nodeId, canonicalUrl);
    });
    scheduleRefreshTimer();
    return next.size;
  }

  function unregisterNode(nodeId) {
    const key = String(nodeId || '');
    const previous = nodeBindings.get(key);
    if (!previous) return false;
    for (const [imageRef, canonicalUrl] of previous) {
      removeRef(imageRef, canonicalUrl);
    }
    new Set(previous.values()).forEach((canonicalUrl) => {
      removeNodeCanonicalBinding(key, canonicalUrl);
    });
    nodeBindings.delete(key);
    scheduleRefreshTimer();
    return true;
  }

  function registerNodes(nodes = []) {
    let count = 0;
    for (const node of nodes) {
      count += registerNode(node);
    }
    return count;
  }

  function renderUrlForAsset(rawRef, rawUrl) {
    const imageRef = typeof rawRef === 'string' ? rawRef : '';
    const canonicalUrl = canonicalDocumentAssetUrl(docId, rawUrl);
    if (!imageRef || !canonicalUrl) return null;

    if (!refsByCanonical.has(canonicalUrl)) {
      refsByCanonical.set(canonicalUrl, new Set());
    }
    refsByCanonical.get(canonicalUrl).add(imageRef);
    refCanonical.set(imageRef, canonicalUrl);
    seedFromRuntime(imageRef, canonicalUrl);

    const record = cache.get(canonicalUrl);
    const currentTime = now();
    if (!record?.downloadUrl || currentTime >= record.expiresAt) {
      if (record?.downloadUrl) {
        clearRuntimeMappings(canonicalUrl, record.downloadUrl);
      }
      enqueue(canonicalUrl);
      return '';
    }
    if (currentTime >= record.refreshAt) {
      enqueue(canonicalUrl);
    }
    runtimeImageMap[imageRef] = record.downloadUrl;
    return record.downloadUrl;
  }

  function renderUrlForPaint(paint) {
    const imageRef = typeof paint?.imageRef === 'string' && paint.imageRef
      ? paint.imageRef
      : (typeof paint?.imageHash === 'string' ? paint.imageHash : '');
    return renderUrlForAsset(imageRef, paint?.imageUrl);
  }

  function invalidate(assetOrRenderUrl) {
    const canonicalUrl = canonicalDocumentAssetUrl(docId, assetOrRenderUrl)
      || renderUrlCanonical.get(String(assetOrRenderUrl || ''))
      || '';
    if (!canonicalUrl) return false;
    const previous = cache.get(canonicalUrl);
    if (previous?.downloadUrl) {
      renderUrlCanonical.delete(previous.downloadUrl);
      clearRuntimeMappings(canonicalUrl, previous.downloadUrl);
    }
    cache.delete(canonicalUrl);
    enqueue(canonicalUrl);
    scheduleRefreshTimer();
    return true;
  }

  function handleRenderSuccess(renderUrl) {
    const raw = String(renderUrl || '');
    const canonicalUrl = renderUrlCanonical.get(raw)
      || canonicalDocumentAssetUrl(docId, raw)
      || '';
    if (!canonicalUrl) return false;
    failedRenderUrls.delete(raw);
    for (const failedUrl of failedRenderUrls) {
      if (canonicalDocumentAssetUrl(docId, failedUrl) === canonicalUrl) {
        failedRenderUrls.delete(failedUrl);
      }
    }
    renderFailureCounts.delete(canonicalUrl);
    return true;
  }

  function handleRenderFailure(renderUrl) {
    const raw = String(renderUrl || '');
    const canonicalUrl = renderUrlCanonical.get(raw)
      || canonicalDocumentAssetUrl(docId, raw)
      || '';
    if (!canonicalUrl) return false;
    const previous = cache.get(canonicalUrl);
    const repeatedFailure = failedRenderUrls.has(raw);
    const cacheOwnsFailedUrl = previous?.downloadUrl === raw;
    if (repeatedFailure && !cacheOwnsFailedUrl) {
      return true;
    }
    failedRenderUrls.add(raw);
    if (failedRenderUrls.size > 256) {
      failedRenderUrls.delete(failedRenderUrls.values().next().value);
    }
    if (previous?.downloadUrl) {
      renderUrlCanonical.delete(previous.downloadUrl);
      clearRuntimeMappings(canonicalUrl, previous.downloadUrl);
    }
    cache.delete(canonicalUrl);
    pending.add(canonicalUrl);
    const failureCount = repeatedFailure
      ? (renderFailureCounts.get(canonicalUrl) || 1)
      : (renderFailureCounts.get(canonicalUrl) || 0) + 1;
    renderFailureCounts.set(canonicalUrl, failureCount);
    retryAttempt = Math.max(retryAttempt, Math.min(failureCount - 1, 8));
    scheduleRetry();
    scheduleRefreshTimer();
    return true;
  }

  async function forceRefresh(assetUrl) {
    const canonicalUrl = canonicalDocumentAssetUrl(docId, assetUrl);
    if (!canonicalUrl) return false;
    const previous = cache.get(canonicalUrl);
    if (previous?.downloadUrl) {
      renderUrlCanonical.delete(previous.downloadUrl);
      clearRuntimeMappings(canonicalUrl, previous.downloadUrl);
    }
    cache.delete(canonicalUrl);
    pending.add(canonicalUrl);
    clearRetryTimer();
    await flush();
    return cache.has(canonicalUrl);
  }

  async function whenIdle() {
    while (inFlight || flushScheduled) {
      if (inFlight) {
        await inFlight;
      } else {
        await Promise.resolve();
      }
    }
  }

  function snapshot() {
    return {
      documentId: docId,
      nodeCount: nodeBindings.size,
      bindingCount: bindingCounts.size,
      cachedCount: cache.size,
      pendingCount: pending.size,
      inFlight: !!inFlight,
      requestCount,
      lastError,
      assets: Array.from(cache.values()).map((record) => ({ ...record })),
      renderFailureCount: Array.from(renderFailureCounts.values())
        .reduce((total, count) => total + count, 0),
      failedRenderUrlCount: failedRenderUrls.size,
    };
  }

  function handleOnline() {
    clearRetryTimer();
    refreshExpired();
    if (pending.size > 0) void flush();
  }

  function handleVisibilityChange() {
    if (!visibilityTarget || visibilityTarget.visibilityState === 'visible') {
      handleOnline();
    }
  }

  eventTarget?.addEventListener?.('online', handleOnline);
  eventTarget?.addEventListener?.('pageshow', handleOnline);
  visibilityTarget?.addEventListener?.('visibilitychange', handleVisibilityChange);

  function destroy() {
    destroyed = true;
    clearRetryTimer();
    if (refreshTimer !== null) clearTimeoutFn(refreshTimer);
    refreshTimer = null;
    eventTarget?.removeEventListener?.('online', handleOnline);
    eventTarget?.removeEventListener?.('pageshow', handleOnline);
    visibilityTarget?.removeEventListener?.('visibilitychange', handleVisibilityChange);
  }

  return {
    registerNode,
    unregisterNode,
    registerNodes,
    renderUrlForPaint,
    renderUrlForAsset,
    invalidate,
    handleRenderSuccess,
    handleRenderFailure,
    forceRefresh,
    flush,
    whenIdle,
    refreshExpired,
    snapshot,
    destroy,
  };
}
