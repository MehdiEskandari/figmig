(function () {
  const IS_PRODUCTION_BUILD = (
    typeof __FIGMIG_PRODUCTION__ !== 'undefined'
    && __FIGMIG_PRODUCTION__ === true
  );
  const VIEWER_PROTOCOL_VERSION = 3; // v3 adds document revision to SESSION_STATUS
  const PROTOCOL_MISMATCH_RELOAD_DELAY_MS = 10_000;
  const VIEWER_LOADING_REVEAL_DELAY_MS = 240;
  const VIEWER_BOOTSTRAP_TIMEOUT_MS = 30_000;
  const REALTIME_INITIAL_REVEAL_WAIT_MS = 6_000;
  const REALTIME_PREINITIAL_STATE_WAIT_MS = 1_000;
  const VIEWER_LOADING_AUDIT_MODE = (() => {
    if (IS_PRODUCTION_BUILD) return false;
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('audit') === '1') return 'detailed';
      if (params.get('figmigLoadAudit') === '1') return 'milestones';
      return '';
    } catch (_error) {
      return '';
    }
  })();
  const VIEWER_LOADING_AUDIT_ENABLED = !!VIEWER_LOADING_AUDIT_MODE;
  function isLoopbackHostname(value) {
    const hostname = String(value || '').toLowerCase().replace(/^\[|\]$/g, '');
    return hostname === 'localhost' || hostname === '::1' || hostname.startsWith('127.');
  }

  function localNetworkServiceUrl(port) {
    const hostname = window.location.hostname;
    if (!hostname || isLoopbackHostname(hostname)) return '';
    const protocol = window.location.protocol === 'https:' ? 'https:' : 'http:';
    return `${protocol}//${hostname}:${port}`;
  }

  function bridgeLoopbackServiceUrl(value) {
    try {
      const target = new URL(String(value || ''));
      const viewerHostname = window.location.hostname;
      if (viewerHostname && !isLoopbackHostname(viewerHostname) && isLoopbackHostname(target.hostname)) {
        target.hostname = viewerHostname;
      }
      return target.toString();
    } catch (_err) {
      return value;
    }
  }

  const DEFAULT_CONVERTER = localNetworkServiceUrl(window.location.port || 8123)
    || 'http://127.0.0.1:8123';
  // M13.4 wiring (api-backed mode).
  const FIGMA_API_BASE = (
    window.FIGMA_API_BASE
    || localNetworkServiceUrl(8080)
    || 'http://127.0.0.1:8080'
  ).replace(/\/+$/, '');
  const FIGMA_LOGIN_PATH = window.FIGMA_LOGIN_PATH || '/login/';
  const AUTH_STORAGE_KEY = 'figma.auth';
  const ACCOUNTS_STORAGE_KEY = 'figma.accounts';
  const TAB_AUTH_STORAGE_KEY = 'figma.viewer.auth';
  const PUBLIC_SHARE_STORAGE_KEY = 'figma.public-share';
  const DOCUMENT_REVISION_STORAGE_PREFIX = 'figma.realtime.document-revision.';
  const DOCUMENT_REVISION_RELOAD_COUNT_PREFIX = 'figma.realtime.document-revision-reloads.';
  const OFFLINE_BOOTSTRAP_INVALIDATION_PREFIX = 'figma.offline.invalidated.';
  let cursorLimitController = null;
  let realtimeBootstrapStatus = null;
  let mountedCommentsCleanup = null;
  let commentsServiceMountSequence = 0;
  let mountedCommentsService = null;

  function normalizeDocumentRevision(value) {
    if (value === null || value === undefined || value === '') return null;
    let parsed;
    try {
      parsed = Number(value);
    } catch (_err) {
      return null;
    }
    return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
  }

  function documentRevisionStorageKey(documentId) {
    return `${DOCUMENT_REVISION_STORAGE_PREFIX}${String(documentId || '')}`;
  }

  function readDocumentRevisionCursor(documentId) {
    if (!documentId) return null;
    try {
      return normalizeDocumentRevision(
        window.sessionStorage.getItem(documentRevisionStorageKey(documentId)),
      );
    } catch (_err) {
      return null;
    }
  }

  function writeDocumentRevisionCursor(documentId, revision) {
    const normalized = normalizeDocumentRevision(revision);
    if (!documentId || normalized === null) return false;
    try {
      window.sessionStorage.setItem(documentRevisionStorageKey(documentId), String(normalized));
      return true;
    } catch (_err) {
      return false;
    }
  }

  function clearDocumentRevisionCursor(documentId) {
    if (!documentId) return;
    try { window.sessionStorage.removeItem(documentRevisionStorageKey(documentId)); } catch (_err) {}
  }

  function readDocumentRevisionReloadCount(documentId) {
    if (!documentId) return 0;
    try {
      const value = Number(
        window.sessionStorage.getItem(
          `${DOCUMENT_REVISION_RELOAD_COUNT_PREFIX}${String(documentId)}`,
        ),
      );
      return Number.isSafeInteger(value) && value >= 0 ? value : 0;
    } catch (_err) {
      return 0;
    }
  }

  function incrementDocumentRevisionReloadCount(documentId) {
    const next = readDocumentRevisionReloadCount(documentId) + 1;
    try {
      window.sessionStorage.setItem(
        `${DOCUMENT_REVISION_RELOAD_COUNT_PREFIX}${String(documentId)}`,
        String(next),
      );
    } catch (_err) { /* diagnostics only */ }
    return next;
  }

  function offlineBootstrapInvalidationKey(documentId) {
    return `${OFFLINE_BOOTSTRAP_INVALIDATION_PREFIX}${String(documentId || '')}`;
  }

  function offlineBootstrapInvalidated(documentId) {
    if (!documentId) return false;
    try {
      return window.localStorage.getItem(
        offlineBootstrapInvalidationKey(documentId),
      ) !== null;
    } catch (_err) {
      return false;
    }
  }

  function markOfflineBootstrapInvalidated(documentId) {
    if (!documentId) return false;
    try {
      window.localStorage.setItem(
        offlineBootstrapInvalidationKey(documentId),
        String(Date.now()),
      );
      return true;
    } catch (_err) {
      return false;
    }
  }

  function clearOfflineBootstrapInvalidation(documentId) {
    if (!documentId) return;
    try {
      window.localStorage.removeItem(offlineBootstrapInvalidationKey(documentId));
    } catch (_err) { /* storage is optional */ }
  }

  function normalizeDocumentRole(value) {
    const role = String(value || 'viewer').trim().toLowerCase();
    return ['owner', 'editor', 'commenter', 'viewer'].includes(role)
      ? role
      : 'viewer';
  }

  function roleCanEdit(role) {
    return role === 'owner' || role === 'editor';
  }

  function isMobileTouchViewport() {
    return !!(
      window.matchMedia?.('(pointer: coarse)')?.matches
      && Math.min(window.innerWidth || 0, window.innerHeight || 0) <= 760
    );
  }

  function sessionAccessMessage(access) {
    if (access.mode === 'static') {
      return 'This file already has 500 live participants. You’re viewing a static snapshot.';
    }
    if (access.reason === 'mobile_touch') {
      return 'Figmig Design is view-only on phones.';
    }
    if (window.FigmaCursorLimit?.cursorLimitState?.(access)?.hidden) {
      return '';
    }
    if (access.reason === 'editor_limit') {
      return 'This file already has 200 editors. You’re in view-only mode until a slot opens.';
    }
    if (access.mode === 'view') {
      return access.role === 'commenter'
        ? 'You can inspect and comment on this file, but not edit it.'
        : 'You have view-only access to this file.';
    }
    return '';
  }

  function applyViewerSessionAccess(rawAccess) {
    const role = normalizeDocumentRole(rawAccess?.role);
    const requestedMode = String(rawAccess?.mode || '').toLowerCase();
    const admittedMode = ['edit', 'view', 'static'].includes(requestedMode)
      ? requestedMode
      : roleCanEdit(role)
        ? 'edit'
        : 'view';
    const mobileTouchReadOnly = admittedMode === 'edit' && isMobileTouchViewport();
    const mode = mobileTouchReadOnly ? 'view' : admittedMode;
    const access = {
      mode,
      role,
      reason: String(
        mobileTouchReadOnly
          ? 'mobile_touch'
          : rawAccess?.reason || (mode === 'view' && !roleCanEdit(role) ? 'permission' : ''),
      ),
      participants: Math.max(0, Number(rawAccess?.participants) || 0),
      editors: Math.max(0, Number(rawAccess?.editors) || 0),
      cursorVisible: typeof rawAccess?.cursorVisible === 'boolean'
        ? rawAccess.cursorVisible
        : typeof rawAccess?.cursor_visible === 'boolean'
          ? rawAccess.cursor_visible
          : undefined,
      cursorObserved: rawAccess?.cursorObserved === true || rawAccess?.cursor_observed === true,
      cursorReason: String(rawAccess?.cursorReason || rawAccess?.cursor_reason || ''),
      canEdit: mode === 'edit',
    };
    window.FigmaViewerSessionAccess = access;
    document.body.classList.toggle('viewer-mode-readonly', !access.canEdit);
    document.body.classList.toggle('viewer-mode-static', access.mode === 'static');
    document.body.dataset.viewerSessionMode = access.mode;
    document.body.dataset.viewerDocumentRole = access.role;
    if (window.FigmaViewerRealtime) {
      window.FigmaViewerRealtime.sessionAccess = access;
      window.FigmaViewerRealtime.canEdit = () => access.canEdit;
    }

    let banner = document.getElementById('collaboration-access-banner');
    const message = sessionAccessMessage(access);
    if (message && !banner) {
      banner = document.createElement('div');
      banner.id = 'collaboration-access-banner';
      banner.className = 'collaboration-access-banner';
      banner.setAttribute('role', 'status');
      banner.setAttribute('aria-live', 'polite');
      document.body.appendChild(banner);
    }
    if (banner) {
      banner.textContent = message;
      banner.hidden = !message;
      banner.dataset.mode = access.mode;
      banner.dataset.reason = access.reason;
    }
    if (!cursorLimitController && window.FigmaCursorLimit?.createCursorLimitController) {
      cursorLimitController = window.FigmaCursorLimit.createCursorLimitController({
        document,
        documentId: new URLSearchParams(window.location.search).get('doc') || 'unknown',
        onChange: (cursorLimit) => {
          window.FigmaViewerCursorLimit = cursorLimit;
          if (window.FigmaViewerRealtime) {
            window.FigmaViewerRealtime.cursorLimit = cursorLimit;
          }
          try {
            window.dispatchEvent(new CustomEvent('figma:cursor-limit-changed', {
              detail: cursorLimit,
            }));
          } catch (_err) { /* diagnostics only */ }
        },
      });
    }
    const cursorLimit = cursorLimitController?.apply?.(access)
      || window.FigmaCursorLimit?.cursorLimitState?.(access)
      || null;
    if (cursorLimit) {
      window.FigmaViewerCursorLimit = cursorLimit;
      if (window.FigmaViewerRealtime) {
        window.FigmaViewerRealtime.cursorLimit = cursorLimit;
      }
    }
    try {
      window.dispatchEvent(new CustomEvent('figma:session-access-changed', {
        detail: { ...access },
      }));
    } catch (_err) { /* diagnostics only */ }
    return access;
  }

  // M0 — stale-client guard. When POST /v1/documents/{id}/session
  // reports a `protocol_version` higher than ours, the backend has
  // shipped a breaking WS framing change and our cached JS is
  // incompatible. Show a banner + auto-reload after a grace period
  // so users in mid-edit get a chance to save. Once flipped we
  // never re-arm: the page reloads exactly once per session.
  let protocolMismatchHandled = false;
  let protocolMismatchReloadTimer = null;

  function triggerProtocolMismatchReload(reason) {
    if (protocolMismatchReloadTimer) {
      window.clearTimeout(protocolMismatchReloadTimer);
      protocolMismatchReloadTimer = null;
    }
    try {
      console.warn(`viewer-loader: protocol mismatch — reloading (${reason || 'unknown'})`);
    } catch (_err) { /* swallow */ }
    try { window.location.reload(); } catch (_err) { /* swallow */ }
  }

  function handleProtocolVersion(remoteVersion) {
    if (protocolMismatchHandled) return;
    const parsed = Number(remoteVersion);
    if (!Number.isFinite(parsed)) return;
    if (parsed <= VIEWER_PROTOCOL_VERSION) return;
    protocolMismatchHandled = true;
    try {
      console.warn(
        `viewer-loader: protocol version mismatch (server=${parsed}, client=${VIEWER_PROTOCOL_VERSION}); ` +
        'scheduling auto-reload',
      );
    } catch (_err) { /* swallow */ }
    if (protocolMismatchReloadTimer) {
      window.clearTimeout(protocolMismatchReloadTimer);
    }
    protocolMismatchReloadTimer = window.setTimeout(() => {
      protocolMismatchReloadTimer = null;
      triggerProtocolMismatchReload('auto-reload-timeout');
    }, PROTOCOL_MISMATCH_RELOAD_DELAY_MS);
  }

  // If the realtime layer ends up disconnected after we've already
  // detected a version mismatch, the user's edits aren't reaching
  // anyone — skip the 10s grace and reload now.
  window.addEventListener('figma:realtime-state-changed', (event) => {
    try {
      const state = event && event.detail && event.detail.state;
      if (state !== 'disconnected') return;
      if (!protocolMismatchHandled) return;
      triggerProtocolMismatchReload('disconnected-after-mismatch');
    } catch (_err) { /* swallow */ }
  });
  const params = new URLSearchParams(window.location.search);
  const viewerSurface = document.documentElement.dataset.figmigSurface === 'prototype'
    ? 'prototype'
    : 'design';
  const localEditor = document.documentElement.dataset.figmigLocal === 'true'
    && !params.has('doc') && !params.has('public');
  const converterBase = localEditor ? window.location.origin : resolveConverterBase();
  const manifestParam = params.get('manifest');
  const docParam = params.get('doc');
  function readPublicShareMarker() {
    if (params.get('public') !== '1' || !docParam) return null;
    try {
      const raw = window.sessionStorage.getItem(PUBLIC_SHARE_STORAGE_KEY);
      const marker = raw ? JSON.parse(raw) : null;
      if (!marker || typeof marker.token !== 'string' || !marker.token) return null;
      if (String(marker.document_id || '') !== String(docParam)) return null;
      return marker;
    } catch (_err) {
      return null;
    }
  }
  let publicShareMarker = readPublicShareMarker();
  const isPublicShareMode = () => !!publicShareMarker;
  function writePublicShareMarker(patch) {
    if (!publicShareMarker) return false;
    publicShareMarker = { ...publicShareMarker, ...(patch || {}) };
    try {
      window.sessionStorage.setItem(
        PUBLIC_SHARE_STORAGE_KEY,
        JSON.stringify(publicShareMarker),
      );
      return true;
    } catch (_err) {
      return false;
    }
  }
  function clearPublicShareMarker() {
    const previous = publicShareMarker;
    publicShareMarker = null;
    try { window.sessionStorage.removeItem(PUBLIC_SHARE_STORAGE_KEY); } catch (_err) {}
    return previous;
  }
  function publicShareLandingUrl(marker = publicShareMarker) {
    const token = marker && typeof marker.token === 'string' ? marker.token : '';
    return token ? `/share/#share=${encodeURIComponent(token)}` : '/files/';
  }
  function expirePublicShareSession(message = 'This public link is no longer active.') {
    const marker = clearPublicShareMarker();
    let guard = document.getElementById('document-access-revoked-guard');
    if (!guard) {
      guard = document.createElement('div');
      guard.id = 'document-access-revoked-guard';
      guard.setAttribute('role', 'alert');
      guard.setAttribute('aria-live', 'assertive');
      Object.assign(guard.style, {
        position: 'fixed',
        inset: '0',
        zIndex: '2147483647',
        display: 'grid',
        placeItems: 'center',
        background: 'var(--ui-surface, #1e1e1e)',
        color: 'var(--ui-text, #ffffff)',
        font: '500 13px/20px Inter, sans-serif',
      });
      document.body.appendChild(guard);
    }
    guard.textContent = message;
    document.body.dataset.documentAccessRevoked = 'true';
    window.setTimeout(() => {
      window.location.replace(publicShareLandingUrl(marker));
    }, 0);
  }

  const shell = document.getElementById('viewer-shell');
  const form = document.getElementById('viewer-shell-form');
  const fileInput = document.getElementById('viewer-shell-file-input');
  const submitButton = document.getElementById('viewer-shell-submit');
  const statusEl = document.getElementById('viewer-shell-status');
  const converterEl = document.getElementById('viewer-shell-converter');
  const healthLink = document.getElementById('viewer-shell-health-link');
  const loadingSkeleton = document.getElementById('viewer-loading-skeleton');
  const loadingLabel = document.getElementById('viewer-loading-label');
  const loadingError = document.getElementById('viewer-loading-error');
  const loadingProgress = document.getElementById('viewer-loading-progress');
  let offlineHeaderStatus = Object.freeze({ visible: false, message: '' });

  function markViewerLoadingAudit(name, value = performance.now()) {
    if (!VIEWER_LOADING_AUDIT_ENABLED || !loadingSkeleton || !name) return;
    if (Object.prototype.hasOwnProperty.call(loadingSkeleton.dataset, name)) return;
    loadingSkeleton.dataset[name] = typeof value === 'number'
      ? String(Math.round(value * 1000) / 1000)
      : String(value ?? '');
  }

  function incrementViewerLoadingAudit(name) {
    if (!VIEWER_LOADING_AUDIT_ENABLED || !loadingSkeleton || !name) return 0;
    const next = Math.max(Number(loadingSkeleton.dataset[name]) || 0, 0) + 1;
    loadingSkeleton.dataset[name] = String(next);
    return next;
  }

  function appendViewerLoadingAuditReason(name, reason) {
    if (!VIEWER_LOADING_AUDIT_ENABLED || !loadingSkeleton || !name) return;
    const values = String(loadingSkeleton.dataset[name] || '')
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean);
    values.push(String(reason || 'unspecified'));
    loadingSkeleton.dataset[name] = values.join(',');
  }

  if (VIEWER_LOADING_AUDIT_ENABLED) {
    window.FigmaViewerLoadingAuditMark = markViewerLoadingAudit;
    window.FigmaViewerLoadingAuditDetailed = VIEWER_LOADING_AUDIT_MODE === 'detailed';
  }
  const OfflineDocumentCache = window.FigmaOfflineDocumentCache?.OfflineDocumentCache;
  const offlineDocumentCache = OfflineDocumentCache
    ? new OfflineDocumentCache({ indexedDB: window.indexedDB })
    : null;
  let offlineDocumentCacheWriteChain = Promise.resolve();
  let offlineBootstrapInvalidationGeneration = 0;
  let offlineBootstrapSource = null;
  function queueOfflineDocumentCacheWrite(writer) {
    const operation = offlineDocumentCacheWriteChain
      .catch(() => {})
      .then(() => writer());
    offlineDocumentCacheWriteChain = operation.catch(() => {});
    return operation;
  }
  const offlineRuntime = {
    documentId: docParam || null,
    documentName: '',
    cacheReady: false,
    cacheSaving: false,
    assetCount: 0,
    cachedAssetCount: 0,
    failedAssetCount: 0,
    failedAssetUrls: [],
    assetsReady: false,
    assetLimitExceeded: false,
    cacheDurable: false,
    restored: false,
    restoredAt: null,
    cachedAt: null,
    shellReady: false,
    serviceWorkerError: null,
    lastError: null,
    offlineChanges: null,
    syncing: false,
  };

  function applyOfflineAssetReadiness(result) {
    const assetCount = Math.max(0, Number(result?.assetCount) || 0);
    const cachedAssetCount = Math.max(0, Number(result?.cachedAssetCount) || 0);
    const failedAssetCount = Math.max(
      0,
      Number(result?.failedAssetCount) || Math.max(0, assetCount - cachedAssetCount),
    );
    offlineRuntime.assetCount = assetCount;
    offlineRuntime.cachedAssetCount = cachedAssetCount;
    offlineRuntime.failedAssetCount = failedAssetCount;
    offlineRuntime.failedAssetUrls = Array.isArray(result?.failedAssetUrls)
      ? result.failedAssetUrls.slice()
      : [];
    offlineRuntime.assetsReady = result?.assetsReady === true;
    offlineRuntime.assetLimitExceeded = result?.assetLimitExceeded === true;
    offlineRuntime.cacheDurable = result?.durable === true;
  }

  function offlineAssetReadinessError() {
    if (offlineRuntime.assetLimitExceeded) {
      return new Error('This prototype has more assets than this browser cache can store.');
    }
    const count = Math.max(1, Number(offlineRuntime.failedAssetCount) || 0);
    return new Error(
      `Could not cache ${count} prototype ${count === 1 ? 'asset' : 'assets'} for offline use.`,
    );
  }

  function renderOfflineSyncIndicator() {
    const pending = Number(offlineRuntime.offlineChanges?.pendingCount) || 0;
    const online = navigator.onLine !== false;
    const connection = window.FigmaViewerRealtime?.connectionState || 'unavailable';
    if (online && connection === 'connected' && pending === 0) {
      offlineRuntime.restored = false;
    }
    const needsAttention = !!(
      pending > 0
      || !online
      || offlineRuntime.restored
      || (offlineRuntime.lastError && connection !== 'connected')
    );
    const name = offlineRuntime.documentName || 'this file';
    const message = !needsAttention ? '' : offlineRuntime.syncing
      ? `Syncing saved changes to ${name}…`
      : pending > 0
        ? `Changes you made to ${name} haven't synced yet.`
        : offlineRuntime.restored
          ? `Opened a saved copy of ${name}. Changes will sync when the connection returns.`
          : !online
            ? `You're offline. Changes to ${name} are saved on this device.`
            : `Waiting to reconnect. Changes to ${name} are saved on this device.`;
    // The loader owns sync truth; the React file header owns its presentation.
    // Publish only changed immutable status, including transitions to hidden.
    if (offlineHeaderStatus.visible === needsAttention && offlineHeaderStatus.message === message) return;
    offlineHeaderStatus = Object.freeze({ visible: needsAttention, message });
    window.dispatchEvent(new CustomEvent('figma:offline-header-status-changed', { detail: offlineHeaderStatus }));
  }

  async function retryOfflineSync() {
    offlineRuntime.syncing = true;
    renderOfflineSyncIndicator();
    try {
      window.FigmaViewerRealtime?.reconnectNow?.();
      await window.FigmaViewerRealtime?.flushOfflineChanges?.();
      offlineRuntime.lastError = null;
    } catch (error) {
      offlineRuntime.lastError = String(error?.message || error);
    } finally {
      window.setTimeout(() => {
        offlineRuntime.syncing = false;
        renderOfflineSyncIndicator();
      }, 250);
    }
  }

  window.addEventListener('figma:offline-changes-changed', (event) => {
    offlineRuntime.offlineChanges = event?.detail || null;
    renderOfflineSyncIndicator();
  });
  window.addEventListener('figma:realtime-state-changed', renderOfflineSyncIndicator);
  window.addEventListener('online', () => {
    renderOfflineSyncIndicator();
  });
  window.addEventListener('offline', () => {
    renderOfflineSyncIndicator();
  });

  async function persistOfflineBootstrap(doc, me, payload, manifestUrl) {
    if (!offlineDocumentCache || !doc?.id || !payload) return null;
    markViewerLoadingAudit('offlineBootstrapPersistStartedAt');
    offlineBootstrapSource = {
      doc,
      me,
      payload,
      manifestUrl: manifestUrl || null,
    };
    const persistenceGeneration = offlineBootstrapInvalidationGeneration;
    offlineRuntime.cacheSaving = true;
    try {
      const result = await queueOfflineDocumentCacheWrite(() => (
        offlineDocumentCache.save({
          documentId: doc.id,
          doc,
          me,
          payload,
          manifestUrl: manifestUrl || null,
          cacheVersion: [
            String(doc.document_revision ?? ''),
            String(doc.updated_at || ''),
            String(manifestUrl || ''),
          ].join('|'),
        })
      ));
      markViewerLoadingAudit('offlineBootstrapPersistStoredAt');
      if (persistenceGeneration === offlineBootstrapInvalidationGeneration) {
        offlineRuntime.cacheReady = true;
        offlineRuntime.cachedAt = result.cachedAt;
        applyOfflineAssetReadiness(result);
        offlineRuntime.lastError = null;
        clearOfflineBootstrapInvalidation(doc.id);
      }
      return result;
    } catch (error) {
      offlineRuntime.lastError = String(error?.message || error);
      return null;
    } finally {
      offlineRuntime.cacheSaving = false;
      markViewerLoadingAudit('offlineBootstrapPersistReturnedAt');
    }
  }

  function invalidateOfflineBootstrap(documentId) {
    const resolvedDocumentId = String(documentId || '').trim();
    offlineBootstrapInvalidationGeneration += 1;
    markOfflineBootstrapInvalidated(resolvedDocumentId);
    offlineRuntime.cacheReady = false;
    offlineRuntime.restored = false;
    applyOfflineAssetReadiness(null);
    if (
      !offlineBootstrapSource
      || String(offlineBootstrapSource.doc?.id || '') === resolvedDocumentId
    ) {
      offlineBootstrapSource = null;
    }
    if (
      !resolvedDocumentId
      || !offlineDocumentCache
      || typeof offlineDocumentCache.delete !== 'function'
    ) {
      return Promise.resolve(null);
    }
    return queueOfflineDocumentCacheWrite(() => (
      offlineDocumentCache.delete(resolvedDocumentId)
    )).catch((error) => {
      offlineRuntime.lastError = String(error?.message || error);
      return null;
    });
  }

  async function restoreOfflineBootstrap(documentId) {
    if (!offlineDocumentCache) return null;
    const userId = accessTokenSubject(readStoredAuth()?.access_token);
    if (!userId) return null;
    if (offlineBootstrapInvalidated(documentId)) {
      void invalidateOfflineBootstrap(documentId);
      return null;
    }
    try {
      const cached = await offlineDocumentCache.load(documentId, { userId });
      if (!cached) return null;
      offlineRuntime.cacheReady = true;
      offlineRuntime.restored = true;
      offlineRuntime.restoredAt = Date.now();
      offlineRuntime.cachedAt = cached.cachedAt || null;
      offlineRuntime.documentName = cached.doc?.name || '';
      applyOfflineAssetReadiness(cached);
      try {
        window.dispatchEvent(new CustomEvent('figma:offline-cache-restored', {
          detail: {
            documentId,
            cachedAt: cached.cachedAt || null,
            assetCount: cached.objectUrls?.length || 0,
          },
        }));
      } catch (_err) { /* isolated diagnostics */ }
      renderOfflineSyncIndicator();
      return cached;
    } catch (error) {
      offlineRuntime.lastError = String(error?.message || error);
      return null;
    }
  }

  async function makeViewerAvailableOffline() {
    await offlineDocumentCacheWriteChain;
    if (!('serviceWorker' in navigator)) {
      throw new Error('Offline service worker is unavailable');
    }
    const ready = await navigator.serviceWorker.ready;
    if (!offlineRuntime.shellReady) {
      await new Promise((resolve, reject) => {
        let settled = false;
        const finish = (error = null) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timeout);
          navigator.serviceWorker.removeEventListener('message', onMessage);
          if (error) reject(error);
          else resolve();
        };
        const onMessage = (event) => {
          if (event.data?.type !== 'FIGMA_OFFLINE_SHELL_READY') return;
          offlineRuntime.shellReady = event.data.ready === true
            && (!window.FigmigAssets || event.data.buildId === window.FigmigAssets.buildId);
          finish(offlineRuntime.shellReady ? null : new Error('Offline application cache is incomplete or waiting for an update'));
        };
        const timeout = window.setTimeout(() => {
          finish(new Error('Offline shell cache timed out'));
        }, 15000);
        navigator.serviceWorker.addEventListener('message', onMessage);
        requestOfflineShellCache(ready.active || navigator.serviceWorker.controller);
      });
    }
    if (!offlineRuntime.cacheReady && offlineDocumentCache) {
      await offlineDocumentCacheWriteChain;
    }
    if (!offlineRuntime.cacheReady) {
      throw new Error('Offline document cache is not ready');
    }
    if (
      !offlineRuntime.assetsReady
      && offlineBootstrapSource
      && navigator.onLine !== false
    ) {
      await persistOfflineBootstrap(
        offlineBootstrapSource.doc,
        offlineBootstrapSource.me,
        offlineBootstrapSource.payload,
        offlineBootstrapSource.manifestUrl,
      );
    }
    if (!offlineRuntime.assetsReady) {
      throw offlineAssetReadinessError();
    }
    if (!offlineRuntime.cacheDurable) {
      throw new Error('Browser storage could not save this prototype for offline use.');
    }
    return { ...offlineRuntime };
  }

  window.FigmaViewerOffline = {
    headerStatus: () => offlineHeaderStatus,
    retry: retryOfflineSync,
    makeAvailable: makeViewerAvailableOffline,
    diagnostics: () => ({ ...offlineRuntime }),
    get cacheReady() { return offlineRuntime.cacheReady; },
    get assetsReady() { return offlineRuntime.assetsReady; },
    get shellReady() { return offlineRuntime.shellReady; },
    get restored() { return offlineRuntime.restored; },
  };

  function offlineShellUrls() {
    const urls = new Set([
      window.location.href,
      new URL('./', window.location.href).toString(),
      new URL('./vendor/yjs.bundle.mjs', window.location.href).toString(),
    ]);
    try {
      performance.getEntriesByType('resource').forEach((entry) => {
        if (entry?.name) urls.add(entry.name);
      });
    } catch (_error) { /* performance timing is optional */ }
    return Array.from(urls);
  }

  function requestOfflineShellCache(worker) {
    const target = worker || navigator.serviceWorker?.controller;
    target?.postMessage?.({
      type: 'CACHE_URLS',
      buildId: window.FigmigAssets?.buildId || '',
      urls: offlineShellUrls(),
    });
  }

  function replyToOfflineDocumentIdentityRequest(event) {
    if (event?.data?.type !== 'FIGMA_OFFLINE_DOCUMENT_IDENTITY') return false;
    const port = event.ports?.[0];
    if (!port || event.source !== navigator.serviceWorker?.controller
      || (event.origin && event.origin !== window.location.origin)) return true;
    port.postMessage({
      documentId: docParam || '',
      userId: isPublicShareMode() ? '' : accessTokenSubject(readStoredAuth()?.access_token),
    });
    return true;
  }

  async function prepareOfflineShell() {
    if (
      !('serviceWorker' in navigator)
      || !window.location.protocol.startsWith('http')
    ) {
      return null;
    }
    try {
      navigator.serviceWorker.addEventListener('message', (event) => {
        if (replyToOfflineDocumentIdentityRequest(event)) return;
        if (event.data?.type !== 'FIGMA_OFFLINE_SHELL_READY') return;
        offlineRuntime.shellReady = event.data.ready === true
          && (!window.FigmigAssets || event.data.buildId === window.FigmigAssets.buildId);
      });
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        requestOfflineShellCache();
      });
      const registration = await navigator.serviceWorker.register('./offline-service-worker.js', {
        scope: './',
        updateViaCache: 'none',
      });
      const ready = await navigator.serviceWorker.ready;
      requestOfflineShellCache(ready.active || registration.active);
      window.addEventListener('load', () => {
        window.setTimeout(() => {
          requestOfflineShellCache(ready.active || navigator.serviceWorker.controller);
        }, 100);
      }, { once: true });
      return registration;
    } catch (error) {
      offlineRuntime.serviceWorkerError = String(error?.message || error);
      return null;
    }
  }

  void prepareOfflineShell();

  if (converterEl) {
    converterEl.textContent = converterBase;
  }
  if (healthLink) {
    healthLink.href = `${converterBase}/health`;
  }

  function resolveConverterBase() {
    const explicit = params.get('converter');
    if (explicit) {
      return explicit.replace(/\/+$/, '');
    }
    if (window.location.protocol.startsWith('http')) {
      return window.location.origin.replace(/\/+$/, '');
    }
    return DEFAULT_CONVERTER;
  }

  function setStatus(message, isError) {
    if (!statusEl) {
      return;
    }
    statusEl.textContent = message || '';
    statusEl.classList.toggle('is-error', Boolean(isError));
  }

  function setBusy(isBusy) {
    if (!submitButton) {
      return;
    }
    submitButton.disabled = Boolean(isBusy);
    submitButton.textContent = isBusy ? 'Converting…' : 'Import file';
  }

  function setViewerLoadingProgress(percent) {
    if (!loadingSkeleton) return;
    const value = Math.max(0, Math.min(100, Number(percent) || 0));
    const rounded = Math.round(value);
    loadingSkeleton.style.setProperty('--viewer-loading-progress-width', `${value.toFixed(2)}%`);
    loadingSkeleton.dataset.progress = String(rounded);
    if (loadingProgress) {
      loadingProgress.setAttribute('aria-valuenow', String(rounded));
      loadingProgress.setAttribute('aria-valuetext', `${rounded}% loaded`);
    }
  }

  function waitForAnimationFrame() {
    return new Promise((resolve) => {
      const fallback = window.setTimeout(resolve, 50);
      if (typeof window.requestAnimationFrame === 'function') {
        window.requestAnimationFrame(() => {
          window.clearTimeout(fallback);
          resolve();
        });
      } else {
        window.clearTimeout(fallback);
        window.setTimeout(resolve, 16);
      }
    });
  }

  function waitForDelay(ms) {
    return new Promise((resolve) => window.setTimeout(resolve, ms));
  }

  function currentViewerBootstrap(windowLike = window) {
    const viewerApp = windowLike?.FigmaViewerApp;
    return viewerApp && typeof viewerApp.bootstrapViewer === 'function'
      ? viewerApp
      : null;
  }

  async function waitForViewerBootstrap({
    windowLike = window,
    timeoutMs = VIEWER_BOOTSTRAP_TIMEOUT_MS,
    pollMs = 16,
    now = () => Date.now(),
    wait = (ms) => new Promise((resolve) => windowLike.setTimeout(resolve, ms)),
  } = {}) {
    const ready = currentViewerBootstrap(windowLike);
    if (ready) return ready;
    const startedAt = now();
    const deadline = startedAt + Math.max(0, Number(timeoutMs) || 0);
    const interval = Math.max(1, Number(pollMs) || 1);
    while (now() < deadline) {
      await wait(Math.min(interval, Math.max(1, deadline - now())));
      const viewerApp = currentViewerBootstrap(windowLike);
      if (viewerApp) return viewerApp;
    }
    throw new Error('Viewer bootstrap failed to initialize.');
  }

  function markViewerLoadingFinished(reason = 'finish') {
    incrementViewerLoadingAudit('readyAttemptCount');
    appendViewerLoadingAuditReason('readyAttemptReasons', reason);
    if (!currentViewerRealtimeRevealSettled()) {
      return false;
    }
    if (document.body.classList.contains('viewer-ready')) {
      return false;
    }
    incrementViewerLoadingAudit('readyCommitCount');
    markViewerLoadingAudit('readyCommittedAt');
    document.body.classList.remove('viewer-loading-error');
    document.body.classList.add('viewer-content-ready', 'viewer-ready');
    if (!loadingSkeleton) {
      try { window.dispatchEvent(new CustomEvent('figma:viewer-ready')); } catch (_err) { /* swallow */ }
      return true;
    }
    loadingSkeleton.setAttribute('aria-label', 'Design loaded');
    loadingSkeleton.setAttribute('aria-hidden', 'true');
    loadingSkeleton.style.pointerEvents = 'none';
    if (loadingLabel) loadingLabel.textContent = 'Design loaded';
    if (loadingError) loadingError.textContent = '';
    try { window.dispatchEvent(new CustomEvent('figma:viewer-ready')); } catch (_err) { /* swallow */ }
    window.setTimeout(() => {
      if (document.body.classList.contains('viewer-ready')) {
        loadingSkeleton.hidden = true;
        markViewerLoadingAudit('skeletonHiddenAt');
      }
    }, 220);
    return true;
  }

  function currentViewerDocumentReady() {
    if (!window.FigmaViewerApp) {
      return false;
    }
    if (typeof window.FigmaViewerApp.isDocumentRevealReady === 'function') {
      try {
        return window.FigmaViewerApp.isDocumentRevealReady() === true;
      } catch (_err) {
        return false;
      }
    }
    return false;
  }

  function currentViewerRealtimeRevealSettled() {
    if (!docParam) {
      return true;
    }
    return realtimeBootstrapStatus?.initialRevealSettled === true;
  }

  function scheduleViewerLoadingFallbackReveal() {
    if (!loadingSkeleton) {
      return;
    }
    const startedAt = Date.now();
    const tick = () => {
      if (document.body.classList.contains('viewer-ready') || loadingSkeleton.hidden) {
        return;
      }
      if (currentViewerRealtimeRevealSettled() && currentViewerDocumentReady()) {
        markViewerLoadingFinished('fallback');
        return;
      }
      window.setTimeout(tick, 250);
    };
    window.setTimeout(tick, 250);
  }

  function withLoadingWaitTimeout(promise, timeoutMs) {
    return Promise.race([
      Promise.resolve(promise).catch(() => false),
      waitForDelay(timeoutMs).then(() => false),
    ]);
  }

  async function waitForScenePaintBehindLoader() {
    markViewerLoadingAudit('revealWaitStartedAt');
    // Keep the app hidden behind the skeleton until the viewer reports that
    // its current document raster has actually been drawn and held stable.
    // Revealing on the first fallback paint exposes font/raster swaps as a
    // visible transform.
    if (typeof window.FigmaViewerApp?.waitForDocumentRevealReady === 'function') {
      await withLoadingWaitTimeout(
        window.FigmaViewerApp.waitForDocumentRevealReady(15000, {
          stableFrames: 8,
          stableMs: 260,
          requireIdle: true,
        }),
        15500,
      );
    } else if (typeof window.FigmaViewerApp?.waitForInitialRenderSettled === 'function') {
      await withLoadingWaitTimeout(
        window.FigmaViewerApp.waitForInitialRenderSettled({
          timeoutMs: 15000,
          progressiveAssets: true,
        }),
        15500,
      );
    } else if (typeof window.FigmaViewerApp?.waitForFirstDocumentCanvasPaint === 'function') {
      await withLoadingWaitTimeout(
        window.FigmaViewerApp.waitForFirstDocumentCanvasPaint(1200),
        1400,
      );
    }
    markViewerLoadingAudit('revealFirstWaitEndedAt');
    if (document.body.classList.contains('viewer-ready')) {
      markViewerLoadingAudit('revealShortCircuitedAt');
      return currentViewerDocumentReady();
    }
    document.body.classList.add('viewer-content-ready');
    if (typeof window.FigmaViewerApp?.waitForDocumentRevealReady === 'function') {
      await withLoadingWaitTimeout(
        window.FigmaViewerApp.waitForDocumentRevealReady(2400, {
          stableFrames: 8,
          stableMs: 520,
          requireIdle: true,
        }),
        2600,
      );
    } else {
      await waitForAnimationFrame();
      await waitForAnimationFrame();
    }
    markViewerLoadingAudit('revealSecondWaitEndedAt');
    await waitForDelay(VIEWER_LOADING_REVEAL_DELAY_MS);
    markViewerLoadingAudit('revealDelayEndedAt');
    return currentViewerDocumentReady();
  }

  function showViewerLoading(message) {
    if (!loadingSkeleton) return;
    const label = message || 'Loading design';
    loadingSkeleton.hidden = false;
    loadingSkeleton.setAttribute('aria-label', label);
    loadingSkeleton.setAttribute('aria-hidden', 'false');
    loadingSkeleton.style.pointerEvents = '';
    if (loadingLabel) loadingLabel.textContent = label;
    if (loadingError) loadingError.textContent = '';
    setViewerLoadingProgress(0);
    document.body.classList.remove('viewer-ready', 'viewer-content-ready', 'viewer-loading-error');
    markViewerLoadingAudit('loadingShownAt');
    scheduleViewerLoadingFallbackReveal();
  }

  async function finishViewerLoading() {
    markViewerLoadingAudit('finishStartedAt');
    document.body.classList.remove('viewer-loading-error');
    setViewerLoadingProgress(100);
    if (!loadingSkeleton) {
      markViewerLoadingFinished();
      return;
    }
    loadingSkeleton.setAttribute('aria-label', 'Rendering design');
    loadingSkeleton.setAttribute('aria-hidden', 'false');
    loadingSkeleton.style.pointerEvents = 'none';
    if (loadingLabel) loadingLabel.textContent = 'Rendering design';
    scheduleViewerLoadingFallbackReveal();
    const sceneReady = await withLoadingWaitTimeout(waitForScenePaintBehindLoader(), 9000);
    markViewerLoadingAudit('finishSceneWaitEndedAt');
    if (!sceneReady && !currentViewerDocumentReady()) {
      return;
    }
    markViewerLoadingFinished();
  }

  function failViewerLoading(message) {
    if (!loadingSkeleton) return;
    const label = message || 'Could not load the design.';
    loadingSkeleton.hidden = false;
    loadingSkeleton.setAttribute('aria-label', label);
    loadingSkeleton.setAttribute('aria-hidden', 'false');
    if (loadingLabel) loadingLabel.textContent = label;
    if (loadingError) loadingError.textContent = label;
    document.body.classList.remove('viewer-ready', 'viewer-content-ready');
    document.body.classList.add('viewer-loading-error');
  }


  function showViewerConfirmModal(message, { title = 'Confirm action', confirmText = 'Confirm' } = {}) {
    return new Promise((resolve) => {
      const root = document.createElement('div');
      root.className = 'viewer-app-dialog-root';
      root.innerHTML = `
        <div class="viewer-app-dialog-card" role="dialog" aria-modal="true">
          <div class="viewer-app-dialog-header">
            <h2 class="viewer-app-dialog-title"></h2>
          </div>
          <div class="viewer-app-dialog-body">
            <div class="viewer-app-dialog-message"></div>
          </div>
          <div class="viewer-app-dialog-actions">
            <button class="viewer-app-dialog-button" type="button" data-viewer-dialog-cancel>Cancel</button>
            <button class="viewer-app-dialog-button viewer-app-dialog-button--primary" type="button" data-viewer-dialog-confirm></button>
          </div>
        </div>`;
      root.querySelector('.viewer-app-dialog-title').textContent = title;
      root.querySelector('.viewer-app-dialog-message').textContent = message;
      root.querySelector('[data-viewer-dialog-confirm]').textContent = confirmText;
      let settled = false;
      const cleanup = (result) => {
        if (settled) return;
        settled = true;
        document.removeEventListener('keydown', onKeyDown, true);
        root.remove();
        resolve(result);
      };
      const onKeyDown = (event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          cleanup(false);
        }
      };
      root.addEventListener('pointerdown', (event) => {
        if (event.target === root) cleanup(false);
      });
      root.querySelector('[data-viewer-dialog-cancel]').addEventListener('click', () => cleanup(false));
      root.querySelector('[data-viewer-dialog-confirm]').addEventListener('click', () => cleanup(true));
      document.addEventListener('keydown', onKeyDown, true);
      document.body.appendChild(root);
      window.setTimeout(() => root.querySelector('[data-viewer-dialog-confirm]')?.focus(), 0);
    });
  }

  function runtimeFontStyle() {
    let styleEl = document.getElementById('runtime-font-faces');
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'runtime-font-faces';
      document.head.appendChild(styleEl);
    }
    return styleEl;
  }

  async function readJson(response, progressRange = null) {
    const progressStart = progressRange && Number.isFinite(progressRange.start) ? progressRange.start : null;
    const progressEnd = progressRange && Number.isFinite(progressRange.end) ? progressRange.end : null;
    const hasProgressRange = progressStart !== null && progressEnd !== null && progressEnd >= progressStart;
    const mapProgress = (ratio) => {
      if (!hasProgressRange) return;
      const clamped = Math.max(0, Math.min(1, ratio));
      setViewerLoadingProgress(progressStart + ((progressEnd - progressStart) * clamped));
    };
    const parsePayload = (text) => {
      try {
        return text ? JSON.parse(text) : {};
      } catch (_err) {
        return {};
      }
    };

    let payload = {};
    const totalHeader = response.headers && response.headers.get('Content-Length');
    const totalBytes = Number(totalHeader || 0);
    const canStream = response.body && typeof response.body.getReader === 'function' && Number.isFinite(totalBytes) && totalBytes > 0;
    if (canStream) {
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let loadedBytes = 0;
      let text = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          loadedBytes += value.byteLength || value.length || 0;
          text += decoder.decode(value, { stream: true });
          mapProgress(loadedBytes / totalBytes);
        }
      }
      text += decoder.decode();
      payload = parsePayload(text);
    } else {
      payload = await response.json().catch(() => ({}));
      mapProgress(1);
    }
    if (hasProgressRange) {
      setViewerLoadingProgress(progressEnd);
    }
    if (!response.ok) {
      throw new Error(payload.error || `Request failed with ${response.status}`);
    }
    return payload;
  }

  async function uploadSelectedFile(event) {
    event.preventDefault();
    const file = fileInput && fileInput.files ? fileInput.files[0] : null;
    if (!file) {
      setStatus('Choose a .fig or .figmig file first.', true);
      return;
    }

    setBusy(true);
    setStatus(`Uploading ${file.name} to the converter app…`, false);

    try {
      const formData = new FormData();
      formData.append('file', file, file.name);

      const uploadUrl = `${converterBase}/api/convert`;
      const response = await (IS_PRODUCTION_BUILD ? apiFetch : fetch)(uploadUrl, {
        method: 'POST',
        body: formData,
      });
      const payload = await readJson(response);
      if (IS_PRODUCTION_BUILD && payload.jobId) {
        const claim = await apiFetch('/v1/auth/job-assets/claim', {
          method: 'POST',
          body: JSON.stringify({ job_id: payload.jobId }),
        });
        if (!claim.ok) throw new Error(`job asset claim ${claim.status}`);
        await ensureJobAssetSession();
      }
      window.location.href = payload.viewerUrl || buildViewerUrl(payload.manifestUrl);
    } catch (error) {
      setBusy(false);
      setStatus(error instanceof Error ? error.message : 'Conversion failed.', true);
    }
  }

  function buildViewerUrl(manifestUrl) {
    const next = new URL(window.location.href);
    next.searchParams.set('converter', converterBase);
    next.searchParams.set('manifest', manifestUrl);
    return next.toString();
  }

  function currentAssetsBaseUrl(manifestUrl) {
    try {
      return new URL('./assets/', manifestUrl).toString().replace(/\/+$/, '');
    } catch (error) {
      return '';
    }
  }

  function normalizeManifestAssetUrl(rawUrl, manifestUrl, declaredAssetsBase) {
    const value = typeof rawUrl === 'string' ? rawUrl.trim() : '';
    if (!value || value.startsWith('data:') || value.startsWith('blob:')) {
      return rawUrl;
    }

    let manifest;
    try {
      manifest = new URL(manifestUrl);
    } catch (error) {
      return rawUrl;
    }

    const nextAssetsBase = currentAssetsBaseUrl(manifestUrl);
    const previousAssetsBase = typeof declaredAssetsBase === 'string'
      ? declaredAssetsBase.replace(/\/+$/, '')
      : '';

    let absoluteUrl = value;
    try {
      absoluteUrl = new URL(value, manifest).toString();
    } catch (error) {
      return rawUrl;
    }

    if (previousAssetsBase && absoluteUrl.startsWith(previousAssetsBase) && nextAssetsBase) {
      return `${nextAssetsBase}${absoluteUrl.slice(previousAssetsBase.length)}`;
    }

    try {
      const parsed = new URL(absoluteUrl);
      const assetPathMatch = parsed.pathname.match(/(\/jobs\/[^/]+\/assets\/.*)$/);
      if (assetPathMatch) {
        return `${manifest.origin}${assetPathMatch[1]}${parsed.search}${parsed.hash}`;
      }
    } catch (error) {
      return absoluteUrl;
    }

    return absoluteUrl;
  }

  function normalizeCssAssetUrls(cssText, manifestUrl, declaredAssetsBase) {
    if (!cssText) {
      return cssText;
    }
    return String(cssText).replace(/url\((['"]?)([^'")]+)\1\)/g, (match, quote, rawUrl) => {
      const normalizedUrl = normalizeManifestAssetUrl(rawUrl, manifestUrl, declaredAssetsBase);
      return `url(${quote}${normalizedUrl}${quote})`;
    });
  }

  const MISSING_ASSET_TRANSPARENT_PIXEL = 'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=';

  function manifestMissingImageAssets(payload) {
    const missing = Array.isArray(payload?.importIntegrity?.missingAssets)
      ? payload.importIntegrity.missingAssets
      : [];
    return missing.filter((asset) => (
      asset
      && asset.assetType === 'image'
      && typeof asset.assetRef === 'string'
      && /^[A-Za-z0-9._-]{8,128}$/.test(asset.assetRef)
      && !['__proto__', 'prototype', 'constructor'].includes(asset.assetRef)
    ));
  }

  function applyManifestIntegrityFallbacks(payload) {
    if (!payload || typeof payload !== 'object') return payload;
    const missingImages = manifestMissingImageAssets(payload);
    if (!missingImages.length) return payload;
    if (!payload.imageMap || typeof payload.imageMap !== 'object' || Array.isArray(payload.imageMap)) {
      payload.imageMap = {};
    }
    for (const asset of missingImages) {
      // The converter already proved this ref absent. A transparent owner
      // keeps the renderer's layout stable without issuing the legacy guessed
      // `/assets/images/<ref>.png` request on every visit to the page.
      payload.imageMap[asset.assetRef] = MISSING_ASSET_TRANSPARENT_PIXEL;
    }
    return payload;
  }

  function mountManifestIntegrityWarning(payload) {
    const missingImages = manifestMissingImageAssets(payload);
    if (!missingImages.length) return;
    const sourceMissingCount = missingImages.filter((asset) => asset.reason === 'source_missing').length;
    const converterMissingCount = missingImages.length - sourceMissingCount;
    const message = sourceMissingCount && !converterMissingCount
      ? `This import is incomplete: ${sourceMissingCount} source ${sourceMissingCount === 1 ? 'image was' : 'images were'} missing. Re-export the original file with linked images included, then import it again.`
      : `This import is incomplete: ${missingImages.length} ${missingImages.length === 1 ? 'image asset is' : 'image assets are'} unavailable. Retry the import; if the warning remains, re-export the source with linked images included.`;

    let root = document.getElementById('viewer-import-integrity-warning');
    if (!root) {
      root = document.createElement('section');
      root.id = 'viewer-import-integrity-warning';
      root.className = 'viewer-import-integrity-warning';
      root.setAttribute('role', 'alert');
      root.setAttribute('aria-live', 'assertive');
      document.body.appendChild(root);
    }
    root.replaceChildren();
    root.dataset.missingAssetCount = String(missingImages.length);

    const content = document.createElement('div');
    content.className = 'viewer-import-integrity-warning__content';
    const title = document.createElement('strong');
    title.textContent = 'Incomplete import';
    const copy = document.createElement('span');
    copy.textContent = message;
    content.append(title, copy);

    const visibleRefs = missingImages.slice(0, 100).map((asset) => asset.assetRef);
    if (visibleRefs.length) {
      const details = document.createElement('details');
      details.className = 'viewer-import-integrity-warning__details';
      const summary = document.createElement('summary');
      summary.textContent = `View ${missingImages.length} missing asset ${missingImages.length === 1 ? 'reference' : 'references'}`;
      const list = document.createElement('ul');
      for (const assetRef of visibleRefs) {
        const item = document.createElement('li');
        const code = document.createElement('code');
        code.textContent = assetRef;
        item.appendChild(code);
        list.appendChild(item);
      }
      if (visibleRefs.length < missingImages.length) {
        const item = document.createElement('li');
        item.textContent = `${missingImages.length - visibleRefs.length} additional references omitted.`;
        list.appendChild(item);
      }
      details.append(summary, list);
      content.appendChild(details);
    }

    const dismiss = document.createElement('button');
    dismiss.type = 'button';
    dismiss.className = 'viewer-import-integrity-warning__dismiss';
    dismiss.setAttribute('aria-label', 'Dismiss incomplete import warning');
    dismiss.textContent = '×';
    dismiss.addEventListener('click', () => root.remove(), { once: true });
    root.append(content, dismiss);
    document.body.dataset.importIntegrity = 'degraded';
  }

  function showManifestIntegrityWarning(payload) {
    if (!manifestMissingImageAssets(payload).length) return;
    if (document.body.classList.contains('viewer-ready')) {
      mountManifestIntegrityWarning(payload);
      return;
    }
    window.addEventListener('figma:viewer-ready', () => {
      mountManifestIntegrityWarning(payload);
    }, { once: true });
  }

  function normalizeManifestPayload(payload, manifestUrl) {
    if (!payload || typeof payload !== 'object' || !manifestUrl) {
      return payload;
    }

    const declaredAssetsBase = typeof payload.assetsBaseUrl === 'string'
      ? payload.assetsBaseUrl
      : '';
    const nextAssetsBase = currentAssetsBaseUrl(manifestUrl);

    if (payload.imageMap && typeof payload.imageMap === 'object') {
      payload.imageMap = Object.fromEntries(
        Object.entries(payload.imageMap).map(([key, value]) => [
          key,
          normalizeManifestAssetUrl(value, manifestUrl, declaredAssetsBase),
        ]),
      );
    }

    if (payload.preview && typeof payload.preview === 'object' && typeof payload.preview.thumbnailDataUrl === 'string') {
      payload.preview.thumbnailDataUrl = normalizeManifestAssetUrl(
        payload.preview.thumbnailDataUrl,
        manifestUrl,
        declaredAssetsBase,
      );
    }

    if (typeof payload.fontFaceCss === 'string') {
      payload.fontFaceCss = normalizeCssAssetUrls(payload.fontFaceCss, manifestUrl, declaredAssetsBase);
    }

    if (nextAssetsBase) {
      payload.assetsBaseUrl = nextAssetsBase;
    }

    return applyManifestIntegrityFallbacks(payload);
  }

  async function loadManifestPayload(manifestUrl, progressRange = { start: 28, end: 88 }) {
    const browserTransport = window.FigmaBrowserManifestTransport;
    if (browserTransport && typeof browserTransport.load === 'function') {
      const transported = await browserTransport.load(fetch, manifestUrl, {
        onProgress(current, total) {
          const fraction = total > 0 ? current / total : 1;
          setViewerLoadingProgress(
            progressRange.start + ((progressRange.end - progressRange.start) * fraction),
          );
        },
      });
      if (transported) {
        if (!IS_PRODUCTION_BUILD) {
          window.__figmaViewerManifestTransport = {
            kind: browserTransport.TRANSPORT_VERSION,
            indexUrl: transported.indexUrl,
            shardCount: transported.shardCount,
            manifestRequests: 0,
          };
        }
        return normalizeManifestPayload(transported.payload, manifestUrl);
      }
    }

    const response = await fetch(manifestUrl);
    if (!response.ok) throw new Error(`manifest ${response.status}`);
    if (!IS_PRODUCTION_BUILD) {
      window.__figmaViewerManifestTransport = {
        kind: 'legacy-monolith',
        indexUrl: null,
        shardCount: 0,
        manifestRequests: 1,
      };
    }
    return normalizeManifestPayload(
      await readJson(response, progressRange),
      manifestUrl,
    );
  }

  let manifestLoadRequest = null;
  function manifestLoadRequestCurrent(request) {
    return manifestLoadRequest === request && request.active === true
      && window === request.window && document === request.document
      && window.document === request.document && request.document.defaultView === window
      && window.parent === request.parentWindow
      // After handoff native bootstrap owns selection/Player URL updates. This
      // cannot renew the retired reporter; keep only its original loader URL exact.
      && (request.phase === 'native' || window.location.href === request.href);
  }
  function retireManifestLoadRequest() {
    if (manifestLoadRequest) {
      manifestLoadRequest.active = false;
      manifestLoadRequest.reporter?.retire();
      manifestLoadRequest = null;
    }
  }
  window.addEventListener('pagehide', retireManifestLoadRequest);

  async function createManifestPreviewLoaderErrorReporter(request,
    loadModule = () => import('./viewer-app/prototype-inline-preview-loader-error.js')) {
    try {
      if (request.parentWindow === request.window
        || new URL(request.href).searchParams.get('prototype-flow-session-mode')?.trim() !== 'preview') return null;
      const helper = await loadModule();
      if (!manifestLoadRequestCurrent(request) || request.phase !== 'loader') return null;
      const reporter = helper.createPrototypeInlinePreviewLoaderErrorReporter({
        windowRef: request.window, documentRef: request.document, parentWindow: request.parentWindow, href: request.href,
        isCurrent: () => manifestLoadRequestCurrent(request) && request.phase === 'loader',
      });
      if (!manifestLoadRequestCurrent(request) || request.phase !== 'loader') { reporter?.retire(); return null; }
      request.reporter = reporter;
      return reporter;
    } catch { return null; } // Helper availability must not replace the original loading failure.
  }

  function createBlankDocument() {
    return {
      schemaVersion: 1,
      pages: [{ id: 'page-1', name: 'Page 1', nodeCount: 0,
        bounds: { x: 0, y: 0, w: 1440, h: 1024 }, topLevelIds: [] }],
      nodes: [], tree: null, imageMap: {}, assetsBaseUrl: '', fontFaceCss: '',
    };
  }

  async function loadManifest() {
    retireManifestLoadRequest();
    const localDraft = localEditor && !manifestParam && params.get('draft') === 'local';
    if (!manifestParam && !localDraft) {
      setBusy(false);
      setStatus('', false);
      return;
    }
    const request = { window, document, parentWindow: window.parent, href: window.location.href,
      active: true, phase: 'loader', reporter: null };
    manifestLoadRequest = request;
    // Parallel with transport; production bundles this literal import in the classic loader.
    const previewErrorReporter = createManifestPreviewLoaderErrorReporter(request);

    showViewerLoading('Loading converted manifest…');
    setBusy(true);
    setStatus('Loading converted manifest…', false);

    try {
      const manifestUrl = localDraft ? null : new URL(manifestParam, `${converterBase}/`).toString();
      if (localEditor && manifestUrl && (new URL(manifestUrl).origin !== window.location.origin
          || !/^\/jobs\/(?:[a-f0-9]{12}|[a-f0-9]{32})\/manifest\.json$/.test(new URL(manifestUrl).pathname))) {
        throw new Error('Open a local file from the Figmig start page.');
      }
      setViewerLoadingProgress(2);
      const payload = localDraft
        ? { ...createBlankDocument(), sourceFile: 'Local draft' }
        : await loadManifestPayload(manifestUrl, { start: 2, end: 88 });
      if (!manifestLoadRequestCurrent(request)) return;
      markViewerLoadingAudit('manifestLoadedAt');

      setViewerLoadingProgress(92);
      runtimeFontStyle().textContent = payload.fontFaceCss || '';
      document.title = payload.sourceFile
        ? `${payload.sourceFile} - Figmig Viewer`
        : 'Figmig Viewer App';

      setViewerLoadingProgress(96);
      const viewerApp = await waitForViewerBootstrap();
      if (!manifestLoadRequestCurrent(request)) return;
      markViewerLoadingAudit('viewerBootstrapAvailableAt');
      markViewerLoadingAudit('bootstrapStartedAt');
      request.phase = 'native';
      request.reporter?.handoff(); // Native Preview bootstrap now owns its own error/ready messages.
      await viewerApp.bootstrapViewer(payload, { manifestUrl, surface: viewerSurface });
      if (!manifestLoadRequestCurrent(request)) return;
      markViewerLoadingAudit('bootstrapReturnedAt');
      await waitForAnimationFrame();
      if (!manifestLoadRequestCurrent(request)) return;
      markViewerLoadingAudit('bootstrapReturnPaintedAt');
      await finishViewerLoading();
      if (!manifestLoadRequestCurrent(request)) return;
      showManifestIntegrityWarning(payload);
      if (shell) {
        shell.hidden = true;
      }
      setStatus('', false);
    } catch (error) {
      if (!manifestLoadRequestCurrent(request)) return;
      const message = error instanceof Error ? error.message : 'Could not load the manifest.';
      setStatus(message, true);
      failViewerLoading(message);
      if (request.phase === 'loader') {
        const reporter = await previewErrorReporter;
        if (manifestLoadRequestCurrent(request)) reporter?.report(message);
      }
    } finally {
      if (manifestLoadRequest === request) {
        request.active = false; request.reporter?.retire(); manifestLoadRequest = null;
        setBusy(false);
      }
    }
  }

  if (form) {
    form.addEventListener('submit', uploadSelectedFile);
  }

  // ── M13.4: realtime-backed mode ─────────────────────────────
  //
  // When the URL carries `?doc=<uuid>`, the viewer is being
  // opened from /files. Auth + manifest + realtime session
  // come from the API; the converter is bypassed entirely.
  //
  // Flow:
  //   1. Read tab-scoped auth from sessionStorage. Redirect
  //      to /login/?return=... if missing.
  //   2. GET /v1/documents/<uuid> → effective role + manifest_url.
  //   3. Fetch the manifest_url (still served by converter_app
  //      for now; M14 moves storage into API-managed S3).
  //   4. bootstrapViewer(payload) — exactly the same render path
  //      the manifest-mode uses, so the visual output is
  //      identical.
  //   5. POST /v1/documents/<uuid>/session → realtime token.
  //   6. Open the realtime WS, AUTH → OPEN_DOC → OPEN_SUBDOC.
  //   7. Wire awareness frames for the presence overlay.

  function usableStoredAuth(parsed) {
    return !!(
      parsed
      && typeof parsed.access_token === 'string'
      && parsed.access_token
      // An expired access JWT may still rotate through the HttpOnly refresh
      // cookie after the first 401.
    );
  }

  function writeTabAuth(auth) {
    try {
      if (!usableStoredAuth(auth)) {
        window.sessionStorage.removeItem(TAB_AUTH_STORAGE_KEY);
        return;
      }
      window.sessionStorage.setItem(TAB_AUTH_STORAGE_KEY, JSON.stringify({
        access_token: auth.access_token,
        expires_at: auth.expires_at,
      }));
    } catch (_err) { /* storage unavailable */ }
  }

  function readStoredAuth() {
    try {
      const tabRaw = window.sessionStorage.getItem(TAB_AUTH_STORAGE_KEY);
      const tabAuth = tabRaw ? JSON.parse(tabRaw) : null;
      if (usableStoredAuth(tabAuth)) return tabAuth;
      const raw = window.sessionStorage.getItem(AUTH_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!usableStoredAuth(parsed)) return null;
      writeTabAuth(parsed);
      return parsed;
    } catch (_err) {
      return null;
    }
  }

  function clearStoredAuth(authToClear = null) {
    const failedAuth = authToClear || readStoredAuth();
    try { window.sessionStorage.removeItem(TAB_AUTH_STORAGE_KEY); } catch (_err) { /* swallow */ }
    // Do not sign another account out merely because this tab's session
    // expired after a different /files/ tab switched the global account.
    try {
      const raw = window.sessionStorage.getItem(AUTH_STORAGE_KEY);
      const globalAuth = raw ? JSON.parse(raw) : null;
      if (!failedAuth || globalAuth?.access_token === failedAuth.access_token) {
        window.sessionStorage.removeItem(AUTH_STORAGE_KEY);
      }
    } catch (_err) { /* swallow */ }
    try { window.localStorage.removeItem(AUTH_STORAGE_KEY); } catch (_err) { /* legacy */ }
    try { window.localStorage.removeItem(ACCOUNTS_STORAGE_KEY); } catch (_err) { /* legacy */ }
  }

  // One-shot guard so cascading 401s from concurrent fetches
  // don't trigger multiple redirects (caused page hangs in dev).
  let redirectingToLogin = false;
  function redirectToLogin() {
    if (redirectingToLogin) return;
    redirectingToLogin = true;
    const here = window.location.pathname + window.location.search + window.location.hash;
    window.location.replace(`${FIGMA_LOGIN_PATH}?return=${encodeURIComponent(here)}`);
  }

  const refreshInFlight = new Map();
  function persistRefreshedTabAuth(previousAuth, nextAuth) {
    writeTabAuth(nextAuth);
    try {
      const raw = window.sessionStorage.getItem(ACCOUNTS_STORAGE_KEY);
      const accounts = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(accounts)) return;
      let matched = false;
      const updated = accounts.map((account) => {
        const isMatch = account && account.access_token === previousAuth?.access_token;
        if (!isMatch) return account;
        matched = true;
        return {
          ...account,
          access_token: nextAuth.access_token,
          expires_at: nextAuth.expires_at,
        };
      });
      if (!matched) return;
      window.sessionStorage.setItem(ACCOUNTS_STORAGE_KEY, JSON.stringify(updated));
      const active = updated.find((account) => account?.active);
      if (active?.access_token === nextAuth.access_token) {
        window.sessionStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(nextAuth));
      }
    } catch (_err) { /* best-effort account metadata refresh */ }
  }

  function accessTokenSubject(token) {
    // This only compares identity; API authorization still verifies signatures.
    // The refresh cookie is origin-scoped and may belong to another tab's user.
    try {
      const parts = String(token || '').split('.');
      if (parts.length !== 3) return '';
      const claims = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')));
      return typeof claims?.sub === 'string' ? claims.sub : '';
    } catch (_) { return ''; }
  }

  async function refreshAccessToken(authSnapshot = null) {
    const previousAuth = authSnapshot || readStoredAuth();
    if (!previousAuth?.access_token) return null;
    const key = previousAuth.access_token;
    if (refreshInFlight.has(key)) return refreshInFlight.get(key);
    const operation = Promise.resolve().then(async () => {
      try {
        if (readStoredAuth()?.access_token !== key) return null;
        const resp = await fetch(`${FIGMA_API_BASE}/v1/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        });
        if (!resp.ok) return null;
        const tok = await resp.json();
        const previousSubject = accessTokenSubject(previousAuth.access_token);
        if (!previousSubject || accessTokenSubject(tok.access_token) !== previousSubject) return null;
        if (readStoredAuth()?.access_token !== previousAuth.access_token) return null;
        const expiresMs = Math.max(0, (Number(tok.expires_in) || 0) * 1000 - 30_000);
        const nextAuth = {
          access_token: tok.access_token,
          expires_at: Date.now() + expiresMs,
        };
        persistRefreshedTabAuth(previousAuth, nextAuth);
        return tok.access_token;
      } catch (_err) {
        return null;
      } finally {
        if (refreshInFlight.get(key) === operation) refreshInFlight.delete(key);
      }
    });
    refreshInFlight.set(key, operation);
    return operation;
  }

  async function apiFetch(path, init = {}) {
    const auth = readStoredAuth();
    if (!auth) { redirectToLogin(); throw new Error('not authenticated'); }
    const requestSubject = accessTokenSubject(auth.access_token);
    const currentRequestAuth = () => {
      const current = readStoredAuth();
      if (!current?.access_token || (current.access_token !== auth.access_token
        && (!requestSubject || accessTokenSubject(current.access_token) !== requestSubject))) {
        throw new Error('session changed');
      }
      return current;
    };
    let requestAccessToken = currentRequestAuth().access_token;
    const url = path.startsWith('http') ? path : `${FIGMA_API_BASE}${path}`;
    const buildHeaders = (accessToken) => {
      const h = new Headers(init.headers || {});
      h.set('Authorization', `Bearer ${accessToken}`);
      if (
        init.body
        && !(typeof FormData !== 'undefined' && init.body instanceof FormData)
        && !h.has('Content-Type')
      ) {
        h.set('Content-Type', 'application/json');
      }
      return h;
    };
    let response = await fetch(url, { ...init, headers: buildHeaders(requestAccessToken) });
    if (response.status === 401) {
      // Rotate through the HttpOnly refresh cookie before bouncing to login.
      const current = currentRequestAuth();
      const fresh = current.access_token !== requestAccessToken
        ? current.access_token
        : await refreshAccessToken(auth);
      if (fresh) {
        if (readStoredAuth()?.access_token !== fresh) throw new Error('session changed');
        requestAccessToken = fresh;
        response = await fetch(url, { ...init, headers: buildHeaders(fresh) });
      }
      if (response.status === 401) {
        if (readStoredAuth()?.access_token !== requestAccessToken) throw new Error('session changed');
        clearStoredAuth({ access_token: requestAccessToken });
        redirectToLogin();
        throw new Error('session expired');
      }
    }
    // M14.10: plan-limit cap. Viewer doesn't host the upgrade
    // modal (lives in files_app), so we surface a status banner +
    // emit a window event so the share modal can show inline.
    if (response.status === 402) {
      let message = 'Upgrade your plan to continue.';
      try {
        const body = await response.clone().json();
        if (body && typeof body.message === 'string' && body.message) {
          message = body.message;
        }
      } catch (_err) { /* swallow */ }
      try { setStatus(message, true); } catch (_err) { /* not mounted */ }
      try { window.dispatchEvent(new CustomEvent('figma:plan-limit', { detail: { message } })); } catch (_err) { /* swallow */ }
    }
    return response;
  }

  let jobAssetSessionInFlight = null;
  let jobAssetSessionRefreshTimer = 0;

  async function ensureJobAssetSession() {
    if (jobAssetSessionInFlight) return jobAssetSessionInFlight;
    jobAssetSessionInFlight = (async () => {
      const response = await apiFetch('/v1/auth/job-assets/session', { method: 'POST' });
      if (!response.ok) throw new Error(`job asset session ${response.status}`);
      if (jobAssetSessionRefreshTimer) window.clearTimeout(jobAssetSessionRefreshTimer);
      jobAssetSessionRefreshTimer = window.setTimeout(() => {
        jobAssetSessionRefreshTimer = 0;
        void ensureJobAssetSession().catch((error) => {
          console.warn('viewer-loader: job asset session refresh failed', error);
        });
      }, 5 * 60 * 1000);
      return true;
    })();
    try {
      return await jobAssetSessionInFlight;
    } finally {
      jobAssetSessionInFlight = null;
    }
  }

  function markDocumentViewed(documentId) {
    void apiFetch(`/v1/documents/${encodeURIComponent(documentId)}/viewed`, { method: 'POST' })
      .catch((err) => {
        console.warn('viewer-loader: mark viewed failed', err);
      });
  }

  function mountDocumentComments(doc) {
    // Account-backed comments require a durable user row for ownership,
    // notifications, mentions, and reactions. Anonymous public sessions keep
    // realtime document sync/presence but do not impersonate a database user.
    const sequence = ++commentsServiceMountSequence;
    mountedCommentsCleanup?.();
    if (isPublicShareMode()) return;
    const actor = accessTokenSubject(readStoredAuth()?.access_token || '');
    void Promise.all([
      import('./viewer-app/comments-account-service.js'),
      import('./viewer-app/clipboard-text-controller.js'),
    ]).then(([{ createCommentsAccountService }, { createClipboardTextController }]) => {
      if (sequence !== commentsServiceMountSequence || isPublicShareMode()
        || accessTokenSubject(readStoredAuth()?.access_token || '') !== actor
        || new URLSearchParams(window.location.search).get('doc') !== String(doc.id)) return;
      mountCommentsPanel(doc, createCommentsAccountService, createClipboardTextController);
    }).catch(error => console.warn('viewer-loader: comments service could not load', error));
  }

  function startDocumentCollaboration(doc, me, options = {}) {
    let initialStateReported = false;
    const reportInitialStateReady = (detail = {}) => {
      if (initialStateReported) return false;
      initialStateReported = true;
      try {
        options.onInitialStateReady?.(detail);
      } catch (error) {
        console.warn('viewer-loader: initial collaboration state callback failed', error);
      }
      return true;
    };
    const realtimeReady = wireRealtimePresence(doc, me, {
      onInitialStateReady: reportInitialStateReady,
    }).catch((error) => {
      reportInitialStateReady({ available: false, reason: 'failed' });
      const message = error instanceof Error ? error.message : String(error);
      if (realtimeBootstrapStatus) {
        Object.assign(realtimeBootstrapStatus, {
          stage: 'failed',
          error: message,
          initialRevealSettled: true,
          initialRevealReady: false,
          initialRevealReason: 'failed',
          updatedAt: Date.now(),
        });
      }
      console.error('viewer-loader: realtime bootstrap failed', error);
      return null;
    });
    if (options.mountComments !== false) mountDocumentComments(doc);
    return realtimeReady;
  }

  function beginDocumentCollaborationBeforeBootstrap(doc, me) {
    markViewerLoadingAudit('realtimeInitialStateGateStartedAt');
    let gateSettled = false;
    let gateTimer = 0;
    let resolveGate = null;
    const initialStateReady = new Promise((resolve) => {
      resolveGate = resolve;
    });
    const settleGate = (detail = {}) => {
      if (gateSettled) return false;
      gateSettled = true;
      if (gateTimer) {
        window.clearTimeout(gateTimer);
        gateTimer = 0;
      }
      const reason = String(detail.reason || 'available');
      if (reason === 'deadline') {
        markViewerLoadingAudit('realtimeInitialStateGateTimedOutAt');
      } else if (detail.available === false) {
        markViewerLoadingAudit('realtimeInitialStateGateUnavailableAt');
      } else {
        markViewerLoadingAudit('realtimeInitialStateGateReadyAt');
      }
      markViewerLoadingAudit('realtimeInitialStateGateEndedAt');
      resolveGate?.({ ...detail, reason });
      return true;
    };
    gateTimer = window.setTimeout(() => {
      settleGate({ available: false, reason: 'deadline' });
    }, REALTIME_PREINITIAL_STATE_WAIT_MS);
    const collaborationReady = startDocumentCollaboration(doc, me, {
      mountComments: false,
      onInitialStateReady: settleGate,
    });
    return {
      collaborationReady,
      initialStateReady,
      mountComments: () => mountDocumentComments(doc),
    };
  }

  async function loadDocMode() {
    showViewerLoading('Loading document…');
    setBusy(true);
    setStatus('Loading document…', false);
    setViewerLoadingProgress(4);

    // (1)+(2) — auth check + doc metadata + caller identity.
    // /v1/me is fetched in parallel so the share modal's "(you)"
    // row can use the real display_name + avatar instead of the
    // neutral first-paint placeholder.
    let doc;
    let me = null;
    let cachedBootstrap = null;
    let docLoadedFromCache = false;
    if (isPublicShareMode()) {
      try {
        const previewResp = await fetch(`${FIGMA_API_BASE}/v1/share/inspect`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: publicShareMarker.token }),
        });
        if (previewResp.status === 401 || previewResp.status === 404) {
          expirePublicShareSession();
          return;
        }
        if (!previewResp.ok) throw new Error(`public preview ${previewResp.status}`);
        const preview = await readJson(previewResp, { start: 8, end: 24 });
        if (String(preview.document_id || '') !== String(docParam)) {
          expirePublicShareSession('This public link does not open this file.');
          return;
        }
        const role = normalizeDocumentRole(preview.role);
        writePublicShareMarker({ role });
        doc = {
          id: preview.document_id,
          workspace_id: preview.workspace_id,
          project_id: preview.project_id || null,
          name: preview.document_name || 'Untitled',
          owner_user_id: preview.owner_user_id,
          schema_version: Number(preview.schema_version) || 1,
          created_at: preview.created_at || null,
          updated_at: preview.updated_at || null,
          document_revision: normalizeDocumentRevision(preview.document_revision),
          manifest_url: preview.manifest_url || null,
          thumbnail_url: preview.document_thumbnail_url || null,
          kind: preview.kind || 'design',
          your_role: role,
        };
        const guestId = String(publicShareMarker.guest_id || '');
        me = {
          id: guestId,
          display_name: guestId ? `Guest ${guestId.slice(-4)}` : 'Guest',
          email: null,
          anonymous: true,
        };
      } catch (err) {
        const message = navigator.onLine === false
          ? 'Reconnect to verify this public link.'
          : (err instanceof Error ? err.message : 'Failed to open public link.');
        setStatus(message, true);
        failViewerLoading(message);
        setBusy(false);
        return;
      }
    } else {
      try {
        const [docResp, meResp] = await Promise.all([
          // Permission-bearing bootstrap metadata must never be satisfied by
          // Firefox's ordinary HTTP cache. Besides making revocation checks
          // stale, a cached 200 masks a real network blackout and bypasses the
          // explicit IndexedDB recovery path below.
          apiFetch(`/v1/documents/${encodeURIComponent(docParam)}`, { cache: 'no-store' }),
          apiFetch('/v1/me', { cache: 'no-store' }).catch(() => null),
        ]);
        if (docResp.status === 404) {
          const message = 'Document not found or not accessible.';
          setStatus(message, true);
          failViewerLoading(message);
          setBusy(false);
          return;
        }
        if (!docResp.ok) throw new Error(`/v1/documents/${docParam} → ${docResp.status}`);
        doc = await readJson(docResp, { start: 8, end: 24 });
        if (meResp && meResp.ok) {
          me = await meResp.json().catch(() => null);
        }
        markDocumentViewed(doc.id);
      } catch (err) {
        const networkUnavailable = (
          navigator.onLine === false
          || err instanceof TypeError
          || /failed to fetch|network|load failed/i.test(String(err?.message || err))
        );
        cachedBootstrap = networkUnavailable
          ? await restoreOfflineBootstrap(docParam)
          : null;
        if (!cachedBootstrap) {
          const message = err instanceof Error ? err.message : 'Failed to load document.';
          setStatus(message, true);
          failViewerLoading(message);
          setBusy(false);
          return;
        }
        doc = cachedBootstrap.doc;
        me = cachedBootstrap.me || null;
        docLoadedFromCache = true;
      }
    }
    offlineRuntime.documentId = doc.id;
    offlineRuntime.documentName = doc.name || 'Untitled';
    applyViewerSessionAccess({
      role: doc.your_role || 'viewer',
      mode: roleCanEdit(normalizeDocumentRole(doc.your_role)) ? 'edit' : 'view',
    });

    // (3)+(4) — fetch manifest the API pointed us at and bootstrap.
    // Empty-doc fast path: when the doc was created fresh from
    // the Drafts pill (no .fig import + no manifest), bootstrap
    // an in-memory empty canvas. Edits flow through Y.Doc and
    // get persisted via the realtime/worker snapshot loop, so the
    // doc grows content lazily instead of needing a synthetic
    // manifest written to S3 up-front.
    if (!doc.manifest_url) {
      try {
        const blankPayload = cachedBootstrap?.payload || createBlankDocument();
        setViewerLoadingProgress(92);
        document.title = `${doc.name || 'Untitled'} - Figmig Viewer`;
        const viewerAppPromise = waitForViewerBootstrap();
        const collaborationBootstrap = beginDocumentCollaborationBeforeBootstrap(doc, me);
        const viewerApp = await viewerAppPromise;
        await collaborationBootstrap.initialStateReady;
        markViewerLoadingAudit('bootstrapStartedAt');
        await viewerApp.bootstrapViewer(
          blankPayload,
          {
            manifestUrl: null,
            documentId: doc.id,
            workspaceId: doc.workspace_id || null,
            projectId: doc.project_id || null,
            yourRole: doc.your_role || null,
            me,
            surface: viewerSurface,
          },
        );
        markViewerLoadingAudit('bootstrapReturnedAt');
        await waitForAnimationFrame();
        markViewerLoadingAudit('bootstrapReturnPaintedAt');
        collaborationBootstrap.mountComments();
        // Collaboration is independent of the expensive visual
        // reveal/stability gate. Start session minting, Yjs restore,
        // presence, and comments immediately so a slow first raster
        // never leaves the visible editor disconnected.
        const collaborationReady = collaborationBootstrap.collaborationReady;
        if (!docLoadedFromCache && !isPublicShareMode()) {
          void persistOfflineBootstrap(doc, me, blankPayload, null);
        }
        // An offline bootstrap's static payload is only the baseline. Keep the
        // loading cover until the durable Yjs checkpoint has been applied so
        // WebKit/Safari never reveal a one-page flash before the acknowledged
        // collaborative state materializes.
        await collaborationReady;
        await finishViewerLoading();
        if (shell) shell.hidden = true;
        setStatus('', false);
        renderOfflineSyncIndicator();
        setBusy(false);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to open blank doc.';
        setStatus(message, true);
        failViewerLoading(message);
        setBusy(false);
        return;
      }
      return;
    }
    try {
      const manifestUrl = doc.manifest_url;
      let payload = cachedBootstrap?.payload || null;
      let manifestLoadedFromCache = !!payload;
      if (!isPublicShareMode()) {
        try {
          // Mint even when the manifest itself came from the offline cache:
          // its lazy shards, fonts, images, and videos can still live under
          // the protected `/jobs` path.
          await ensureJobAssetSession();
        } catch (assetSessionError) {
          // A complete cached payload remains a valid offline baseline. Any
          // missing protected subresource still fails closed at the edge.
          if (!payload) throw assetSessionError;
        }
      }
      if (!payload) {
        try {
          setViewerLoadingProgress(28);
          payload = await loadManifestPayload(manifestUrl, { start: 28, end: 88 });
        } catch (manifestError) {
          if (isPublicShareMode()) throw manifestError;
          cachedBootstrap = await restoreOfflineBootstrap(doc.id);
          if (!cachedBootstrap?.payload) throw manifestError;
          payload = cachedBootstrap.payload;
          manifestLoadedFromCache = true;
        }
      }
      payload = applyManifestIntegrityFallbacks(payload);
      setViewerLoadingProgress(92);
      runtimeFontStyle().textContent = payload.fontFaceCss || '';
      document.title = `${doc.name || 'Untitled'} - Figmig Viewer`;
      setViewerLoadingProgress(96);
      const viewerAppPromise = waitForViewerBootstrap();
      const collaborationBootstrap = beginDocumentCollaborationBeforeBootstrap(doc, me);
      const viewerApp = await viewerAppPromise;
      await collaborationBootstrap.initialStateReady;
      markViewerLoadingAudit('bootstrapStartedAt');
      await viewerApp.bootstrapViewer(payload, {
        manifestUrl,
        documentId: doc.id,
        workspaceId: doc.workspace_id || null,
        projectId: doc.project_id || null,
        yourRole: doc.your_role || null,
        me,
        surface: viewerSurface,
      });
      markViewerLoadingAudit('bootstrapReturnedAt');
      await waitForAnimationFrame();
      markViewerLoadingAudit('bootstrapReturnPaintedAt');
      collaborationBootstrap.mountComments();
      const collaborationReady = collaborationBootstrap.collaborationReady;
      if (!manifestLoadedFromCache && !isPublicShareMode()) {
        void persistOfflineBootstrap(doc, me, payload, manifestUrl);
      }
      await collaborationReady;
      await finishViewerLoading();
      showManifestIntegrityWarning(payload);
      if (shell) shell.hidden = true;
      setStatus('', false);
      renderOfflineSyncIndicator();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not load the manifest.';
      setStatus(message, true);
      failViewerLoading(message);
      setBusy(false);
      return;
    }
    setBusy(false);

  }

  // ── M14.5: comments side-panel ──────────────────────────────
  function mountCommentsPanel(doc, createCommentsAccountService, createClipboardTextController) {
    mountedCommentsCleanup?.();
    const docId = String(doc.id);
    const host = document.getElementById('viewer-comments-shell');
    const listeners = [];
    let disposed = false, refreshTimer = null, focusSequence = 0, panelRouteDepth = 0;
    let comments = [];
    let metadata = { me: null, mentionCandidates: [], notificationMode: doc.your_role === 'owner' ? 'everything' : 'mentions', notificationModeExplicit: false };
    const clipboard = createClipboardTextController({ navigatorApi: navigator, ownerDocument: document });
    const listen = (target, name, callback) => {
      target.addEventListener(name, callback);
      listeners.push(() => target.removeEventListener(name, callback));
    };
    const isMounted = () => !disposed && mountedCommentsService === commentService
      && !!host && document.getElementById('viewer-comments-shell') === host
      && new URLSearchParams(window.location.search).get('doc') === docId;
    function render(options = {}) {
      if (!isMounted()) return;
      window.FigmigEditorUI?.publishCommentsPanel?.(options);
      window.FigmigEditorUI?.publishCommentsCanvas?.();
    }
    function publishCommentsSnapshot() {
      if (!isMounted()) return;
      window.dispatchEvent(new CustomEvent('figma:comments-snapshot-changed', {
        detail: { documentId: docId, comments: comments.map(comment => ({ ...comment })) },
      }));
    }
    function commentOperationScope({ includePage = true } = {}) {
      const params = new URLSearchParams(window.location.search);
      const token = readStoredAuth()?.access_token || '';
      return JSON.stringify([
        params.get('doc') || docId,
        params.get('branch-id') || '',
        params.get('version-id') || '',
        includePage ? window.FigmaViewerRuntime?.getStateSnapshot?.().pageId || '' : '',
        accessTokenSubject(token) || token,
        window.FigmaViewerSessionAccess?.role || doc.your_role || '',
        window.FigmaViewerSessionAccess?.mode || '',
      ]);
    }
    function refresh(options = {}) { return commentService.refresh(options); }
    const commentService = createCommentsAccountService({
      documentId: docId, workspaceId: doc.workspace_id, role: doc.your_role, apiFetch,
      getScope: commentOperationScope, isMounted,
      getRecords: () => comments, setRecords: value => { comments = value; },
      getMetadata: () => metadata, setMetadata: value => { metadata = { ...metadata, ...value }; },
      render, renderMenus: render, publish: publishCommentsSnapshot,
      subscribeScope(observe) {
        let lastPage = window.FigmaViewerRuntime?.getStateSnapshot?.().pageId || '';
        const camera = event => { const pageId = String(event?.detail?.pageId || ''); if (pageId !== lastPage) { lastPage = pageId; observe(); } };
        const authStorage = event => {
          if (!isMounted() || (event.key !== null && event.key !== AUTH_STORAGE_KEY && event.key !== TAB_AUTH_STORAGE_KEY)) return;
          // Auth is tab-scoped. Another tab's legacy localStorage account must
          // not retire this tab's draft or upload. Read the live auth value;
          // event payloads are notifications, never the source of identity.
          if (event.storageArea && event.storageArea !== window.sessionStorage) return;
          observe();
          render();
        };
        const events = ['hashchange', 'figma:session-access-changed', 'figma:document-location-changed'];
        for (const name of events) window.addEventListener(name, observe);
        window.addEventListener('figma:viewer-camera-changed', camera);
        window.addEventListener('storage', authStorage);
        return () => {
          for (const name of events) window.removeEventListener(name, observe);
          window.removeEventListener('figma:viewer-camera-changed', camera);
          window.removeEventListener('storage', authStorage);
        };
      },
    });
    mountedCommentsService = commentService;
    function rootCommentId(commentId) {
      const byId = new Map(comments.map(comment => [comment.id, comment]));
      let current = byId.get(String(commentId || ''));
      const seen = new Set();
      while (current?.parent_id && !seen.has(current.id)) {
        seen.add(current.id);
        current = byId.get(current.parent_id) || current;
      }
      return current?.id || String(commentId || '');
    }
    function openPanel(options = {}) {
      if (!isMounted()) return false;
      const refreshRequested = options.refresh !== false && panelRouteDepth === 0;
      if (options.syncInspector !== false) {
        panelRouteDepth++;
        try { window.FigmaViewerInspector?.openCommentsPanel?.(options); }
        finally { panelRouteDepth--; }
      }
      render({ focusSearch: options.focusSearch === true });
      if (refreshRequested) void refresh();
      return true;
    }
    function closePanel(options = {}) {
      if (!isMounted()) return false;
      focusSequence++;
      window.FigmigEditorUI?.closeCommentsMenus?.();
      if (options.syncInspector !== false) window.FigmaViewerInspector?.closeCommentsPanel?.();
      render();
      return true;
    }
    async function setThreadResolved(commentId, resolved, options = {}) {
      const operation = commentService.captureOperation(options), rootId = rootCommentId(commentId);
      if (!operation.isCurrent()) return false;
      const result = await commentService.update(rootId, { resolved: resolved === true }, operation);
      if (result === false || !operation.isCurrent()) return false;
      if (resolved) window.dispatchEvent(new CustomEvent('figma:comment-thread-selection-changed', {
        detail: { commentId: null, resolvedCommentId: rootId },
      }));
      return true;
    }
    async function copyThreadLink(commentId, options = {}) {
      const operation = commentService.captureOperation(options), rootId = rootCommentId(commentId);
      if (!rootId || !operation.isCurrent()) return false;
      const url = new URL(window.location.href);
      url.searchParams.set('doc', docId);
      url.hash = `comment=${encodeURIComponent(rootId)}`;
      const copied = await clipboard.copyTextToClipboard(url.href, operation);
      return copied && operation.isCurrent() ? url.href : false;
    }
    const api = {
      open: openPanel, close: closePanel, refresh,
      service: commentService,
      getComments: () => comments.map(comment => ({ ...comment })),
      getCanonicalRecords: commentService.getRecords,
      getRecordsVersion: commentService.getRevision,
      getCurrentUser: commentService.getCurrentUser,
      getMentionCandidates: commentService.getMentionCandidates,
      getNotificationMode: commentService.getNotificationMode,
      create: commentService.create, update: commentService.update, remove: commentService.remove,
      uploadAttachment: commentService.uploadAttachment, setReaction: commentService.setReaction,
      markThreadRead: commentService.markThreadRead, markThreadUnread: commentService.markThreadUnread,
      setResolved: setThreadResolved, copyThreadLink,
      async focus(commentId, options = {}) {
        const sequence = ++focusSequence;
        const operation = commentService.captureOperation({ ...options, isCurrent: () => sequence === focusSequence
          && (typeof options.isCurrent !== 'function' || options.isCurrent() === true) });
        if (!operation.isCurrent()) return false;
        const requestedId = String(commentId || '');
        openPanel({ refresh: false });
        const refreshed = await refresh(operation);
        if (refreshed === false || !operation.isCurrent()) return false;
        const rootId = rootCommentId(requestedId);
        if (!comments.some(comment => comment.id === rootId)) return false;
        const read = await commentService.markThreadRead(rootId, operation);
        if (read === false || !operation.isCurrent()) return false;
        const root = comments.find(comment => comment.id === rootId);
        if (!root) return false;
        // One domain event owns native page/camera/selection navigation. The
        // receiver never calls this public method again or focuses React DOM.
        window.dispatchEvent(new CustomEvent('figma:server-comment-focus-request', {
          detail: { documentId: docId, comment: { ...root } },
        }));
        return true;
      },
    };
    window.FigmaViewerComments = api;
    const cleanup = () => {
      if (disposed) return;
      disposed = true; focusSequence++;
      commentService.dispose();
      for (const remove of listeners.splice(0)) remove();
      if (refreshTimer !== null) window.clearInterval(refreshTimer);
      if (mountedCommentsService === commentService) mountedCommentsService = null;
      if (window.FigmaViewerComments === api) delete window.FigmaViewerComments;
      if (mountedCommentsCleanup === cleanup) mountedCommentsCleanup = null;
    };
    mountedCommentsCleanup = cleanup;
    // A persisted page is frozen for BFCache; its same mount resumes on return.
    listen(window, 'pagehide', event => { if (!event.persisted) cleanup(); });
    listen(window, 'figma:open-comments-panel', () => openPanel({ syncInspector: false }));
    listen(window, 'figma:close-comments-panel', () => closePanel({ syncInspector: false }));
    listen(window, 'figma:comments-visibility-changed', () => render());
    listen(window, 'figma:session-access-changed', () => render());
    listen(window, 'figma:comment-thread-selection-changed', () => { if (!panelRouteDepth) focusSequence++; render(); });
    listen(window, 'figma:comment-event', event => {
      if (event?.detail?.documentId && String(event.detail.documentId) !== docId) return;
      if (isMounted()) void refresh();
    });
    const focusLinkedComment = () => {
      if (!isMounted()) return;
      const commentId = new URLSearchParams(window.location.hash.replace(/^#/, '')).get('comment');
      if (commentId) void api.focus(commentId).catch(error => {
        if (isMounted()) console.warn('viewer-loader: linked comment focus failed', error);
      });
    };
    listen(window, 'hashchange', focusLinkedComment);
    const refreshVisible = () => {
      if (isMounted() && !host.hidden && document.visibilityState !== 'hidden') void refresh();
    };
    refreshTimer = window.setInterval(refreshVisible, 15_000);
    listen(document, 'visibilitychange', refreshVisible);
    render();
    const initial = commentService.captureOperation({}, { includePage: false });
    void Promise.all([commentService.loadMe(), commentService.loadMentionCandidates(), commentService.loadNotificationMode()])
      .then(() => {
        if (!initial.isCurrent()) return false;
        render();
        return refresh();
      }).then(result => {
        if (result !== false && initial.isCurrent()) focusLinkedComment();
      }).catch(error => {
        if (initial.isCurrent()) console.warn('viewer-loader: comments initialization failed', error);
      });
  }
  // ── /M14.5 ──────────────────────────────────────────────────

  // ── M14.8: realtime connection-state machine ───────────────
  //
  // `connectionState` reflects what the local viewer thinks the
  // realtime link looks like. We surface it on
  // window.FigmaViewerRealtime.connectionState and fire a
  // `figma:realtime-state-changed` window event on transition so
  // UI chrome (e.g. presence dot) can subscribe without polling.
  //
  //   connecting    — first attempt in flight
  //   connected     — handshake complete; sync READY
  //   reconnecting  — link dropped, retry scheduled or in flight
  //   disconnected  — gave up after too many failures, or user nav
  //
  // The actual transport-level retry lives inside RealtimeClient,
  // but viewer-loader owns the session-token lifetime: a token can
  // age out, so we re-mint on every reconnect rather than reusing
  // the original one forever.
  const REALTIME_STATES = Object.freeze({
    CONNECTING: 'connecting',
    CONNECTED: 'connected',
    RECONNECTING: 'reconnecting',
    DISCONNECTED: 'disconnected',
  });
  // Keep retrying for as long as the file remains open. A backend outage can
  // outlast a short exponential retry window even while the browser continues
  // to report `navigator.onLine === true`; stopping permanently in that state
  // strands durable offline edits until the user manually intervenes.
  const RECONNECT_MAX_BACKOFF_MS = 30_000;
  // Firefox can leave a fetch that began during a fully-offline reload
  // pending even after navigator.onLine flips back to true. Session minting
  // gates the entire collaboration bootstrap, so it must always settle and
  // hand control to the reconnect state machine.
  const REALTIME_SESSION_MINT_TIMEOUT_MS = 10_000;
  // Heartbeat every 30s; if we haven't heard *anything* from the
  // server in 60s, treat the link as dead.
  const HEARTBEAT_INTERVAL_MS = 30_000;
  const INBOUND_TIMEOUT_MS = 60_000;
  // One committed ACL transition is intentionally published through a precise
  // document event and a durable generic authorization fallback. Coalesce the
  // pair so the first fresh session cannot briefly report READY before the
  // fallback tears it down again and opens a gap for the next transition.
  const PERMISSION_REFRESH_DEBOUNCE_MS = 350;
  // Mutation queue cap — beyond this we drop the oldest entry so
  // the replay buffer can't grow unbounded during a long outage.
  const MUTATION_QUEUE_CAP = 100;

  // Map session-mint HTTP status codes to user-readable messages.
  // 401/402 are routed through the broader auth/plan flow that the
  // app already supports; 403/404/5xx surface as toasts only.
  function describeSessionError(status) {
    if (status === 401) return { message: 'Session expired — log in again.', action: 'login' };
    if (status === 402) return { message: 'This file requires a plan upgrade to view.', action: 'plan' };
    if (status === 403) return { message: "You don't have access to this file.", action: 'none' };
    if (status === 404) return { message: 'This file no longer exists.', action: 'none' };
    if (status >= 500) return { message: 'Server error — try again in a moment.', action: 'retry' };
    return { message: `Could not start realtime session (${status}).`, action: 'retry' };
  }

  async function mintRealtimeSession(doc) {
    let resp;
    const publicMode = isPublicShareMode();
    const retryableFailure = (error) => {
      const info = {
        message: 'Offline — changes will sync when the connection is restored.',
        action: 'retry',
      };
      try { setStatus(info.message, false); } catch (_err) { /* not mounted */ }
      return { ok: false, status: 0, info, error };
    };
    // Do not start a request that the browser already knows cannot complete.
    // Besides avoiding needless work, this lets cached/offline bootstraps
    // publish their Y.Doc and install lifecycle listeners immediately.
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return retryableFailure(new Error('realtime session mint skipped while offline'));
    }
    const controller = new AbortController();
    let timeoutId = null;
    const timeout = new Promise((_, reject) => {
      timeoutId = window.setTimeout(() => {
        controller.abort();
        const error = new Error('realtime session mint timed out');
        error.name = 'TimeoutError';
        reject(error);
      }, REALTIME_SESSION_MINT_TIMEOUT_MS);
    });
    try {
      let request;
      if (publicMode) {
        request = fetch(`${FIGMA_API_BASE}/v1/share/session`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            token: publicShareMarker.token,
            guest_id: publicShareMarker.guest_id || null,
          }),
          signal: controller.signal,
        });
      } else {
        request = apiFetch(
          `/v1/documents/${encodeURIComponent(doc.id)}/session`,
          { method: 'POST', signal: controller.signal },
        );
      }
      resp = await Promise.race([request, timeout]);
    } catch (error) {
      return retryableFailure(error);
    } finally {
      if (timeoutId !== null) window.clearTimeout(timeoutId);
    }
    if (resp.ok) {
      const session = await resp.json();
      if (session?.ws_url) {
        session.ws_url = bridgeLoopbackServiceUrl(session.ws_url);
      }
      if (String(session?.doc_id || session?.document_id || '') !== String(doc.id)) {
        return {
          ok: false,
          status: 409,
          info: { message: 'Realtime session document mismatch.', action: 'none' },
        };
      }
      if (publicMode) {
        writePublicShareMarker({
          guest_id: String(session.guest_id || publicShareMarker.guest_id || ''),
          authorization_id: String(session.authorization_id || ''),
          role: normalizeDocumentRole(session.role),
        });
      }
      // M0 — server may advertise the WS framing version it
      // expects clients to speak. If our build is older, this
      // session is incompatible: show the stale-client banner.
      // If the field is missing (current backend) it's a no-op.
      if (session && Object.prototype.hasOwnProperty.call(session, 'protocol_version')) {
        handleProtocolVersion(session.protocol_version);
      }
      return { ok: true, session };
    }
    const info = publicMode && [401, 403, 404].includes(resp.status)
      ? { message: 'This public link is no longer active.', action: 'access' }
      : describeSessionError(resp.status);
    try { setStatus(info.message, true); } catch (_err) { /* not mounted */ }
    if (info.action === 'login' && !publicMode) {
      // apiFetch already handled the redirect; just bail.
      clearStoredAuth();
      redirectToLogin();
    } else if (info.action === 'plan') {
      try {
        window.dispatchEvent(new CustomEvent('figma:plan-limit-exceeded', {
          detail: { documentId: doc.id, source: 'realtime-session' },
        }));
      } catch (_err) { /* swallow */ }
    }
    return { ok: false, status: resp.status, info };
  }

  async function wireRealtimePresence(doc, me, options = {}) {
    const realtimeBootstrap = {
      documentId: doc?.id || null,
      stage: 'starting',
      startedAt: Date.now(),
      updatedAt: Date.now(),
      error: null,
      initialRevealSettled: false,
      initialRevealReady: false,
      initialRevealReason: '',
    };
    realtimeBootstrapStatus = realtimeBootstrap;
    const markRealtimeBootstrap = (stage, extra = {}) => {
      Object.assign(realtimeBootstrap, extra, {
        stage,
        updatedAt: Date.now(),
      });
      document.body.dataset.realtimeBootstrapStage = stage;
    };
    let initialRealtimeRevealSettled = false;
    let initialRealtimeRevealTimer = 0;
    let resolveInitialRealtimeReveal = null;
    const initialRealtimeRevealPromise = new Promise((resolve) => {
      resolveInitialRealtimeReveal = resolve;
    });
    const settleInitialRealtimeReveal = (ready, reason) => {
      if (initialRealtimeRevealSettled) {
        return false;
      }
      initialRealtimeRevealSettled = true;
      if (initialRealtimeRevealTimer) {
        window.clearTimeout(initialRealtimeRevealTimer);
        initialRealtimeRevealTimer = 0;
      }
      Object.assign(realtimeBootstrap, {
        initialRevealSettled: true,
        initialRevealReady: ready === true,
        initialRevealReason: reason || (ready ? 'ready' : 'unavailable'),
        updatedAt: Date.now(),
      });
      markViewerLoadingAudit(ready ? 'realtimeRevealReadyAt' : 'realtimeRevealTimedOutAt');
      resolveInitialRealtimeReveal?.(ready === true);
      return true;
    };
    markViewerLoadingAudit('realtimeRevealWaitStartedAt');
    initialRealtimeRevealTimer = window.setTimeout(() => {
      settleInitialRealtimeReveal(false, 'timeout');
    }, REALTIME_INITIAL_REVEAL_WAIT_MS);
    // The protocol globals are populated by the realtime-*.js
    // scripts loaded after viewer-loader. If any is missing
    // (e.g. operator unbundled them), silently skip — the
    // static viewer still works, the user just doesn't see
    // peer cursors.
    const RealtimeClient = window.FigmaRealtime?.RealtimeClient;
    const RealtimeSync = window.FigmaRealtimeSync?.RealtimeSync;
    if (!RealtimeClient || !RealtimeSync) {
      markRealtimeBootstrap('stack-missing', {
        error: 'realtime client or sync global missing',
      });
      settleInitialRealtimeReveal(false, 'stack-missing');
      options.onInitialStateReady?.({ available: false, reason: 'stack-missing' });
      console.warn('viewer-loader: realtime stack not loaded; skipping presence');
      return initialRealtimeRevealPromise;
    }
    markRealtimeBootstrap('stack-ready');
    let sessionAccess = window.FigmaViewerSessionAccess || applyViewerSessionAccess({
      role: doc.your_role || 'viewer',
    });
    let sessionCanEdit = sessionAccess.canEdit === true;

    // ── Connection-state machine (shared across reconnects). ──
    let connectionState = REALTIME_STATES.CONNECTING;
    // ── Diagnostic counters (exposed via _debug()). ───────────
    // All counters are best-effort / approximate and purely
    // additive — they never gate behavior, just expose health
    // signal for future ops dashboards.
    let reconnectAttemptsTotal = 0;
    let pongTimeoutsTotal = 0;
    let bytesSent = 0;
    let bytesReceived = 0;
    let framesSent = 0;
    let framesReceived = 0;
    let connectStartedAt = null;
    let connectReadyAt = null;
    let firstConnectReadyAt = null;
    let lastMemberEvent = null;
    let lastDocAccessEvent = null;
    let permissionRefreshesTotal = 0;
    let duplicateRealtimeEventsDroppedTotal = 0;
    let accessRevocationClosing = false;
    const RealtimeEventDeduper = window.FigmaRealtimeEventDedupe?.RealtimeEventDeduper;
    const realtimeEventDeduper = RealtimeEventDeduper
      ? new RealtimeEventDeduper()
      : null;
    const shouldProcessRealtimeEvent = (payload) => {
      if (!realtimeEventDeduper || realtimeEventDeduper.shouldProcess(payload)) return true;
      duplicateRealtimeEventsDroppedTotal += 1;
      return false;
    };
    // ── Awareness-frame diagnostics ───────────────────────────
    // Module-local counters + 10s ring buffers feeding
    // awarenessSendRatePerSec / awarenessReceiveRatePerSec on
    // `_debug()`. Purely additive — no behavior change.
    let awarenessSentTotal = 0;
    let awarenessReceivedTotal = 0;
    const AWARENESS_RATE_WINDOW_MS = 10_000;
    const awarenessSentTimestamps = [];
    const awarenessReceivedTimestamps = [];
    const pruneAwarenessBuffer = (buf, now) => {
      const cutoff = now - AWARENESS_RATE_WINDOW_MS;
      while (buf.length > 0 && buf[0] < cutoff) buf.shift();
    };
    const recordAwarenessSent = () => {
      awarenessSentTotal += 1;
      const now = Date.now();
      awarenessSentTimestamps.push(now);
      pruneAwarenessBuffer(awarenessSentTimestamps, now);
    };
    const recordAwarenessReceived = () => {
      awarenessReceivedTotal += 1;
      const now = Date.now();
      awarenessReceivedTimestamps.push(now);
      pruneAwarenessBuffer(awarenessReceivedTimestamps, now);
    };
    const setConnectionState = (next) => {
      if (next === connectionState) return;
      const prev = connectionState;
      connectionState = next;
      document.body.dataset.realtimeConnectionState = next;
      if (next === REALTIME_STATES.CONNECTED) {
        connectReadyAt = Date.now();
        if (firstConnectReadyAt === null) firstConnectReadyAt = connectReadyAt;
      }
      if (window.FigmaViewerRealtime) {
        window.FigmaViewerRealtime.connectionState = next;
      }
      try {
        window.dispatchEvent(new CustomEvent('figma:realtime-state-changed', {
          detail: { documentId: doc.id, state: next, previous: prev },
        }));
      } catch (_err) { /* swallow */ }
    };
    document.body.dataset.realtimeConnectionState = connectionState;

    // Outbound/inbound counter helpers. Outbound is invoked by
    // wrapping `client.send`; inbound is invoked by each callback
    // boundary where the server's frames materialize.
    const recordOutbound = (bytes) => {
      framesSent += 1;
      const len = bytes && typeof bytes.byteLength === 'number'
        ? bytes.byteLength
        : (bytes && bytes.length) || 0;
      bytesSent += len;
    };
    const recordInbound = (bytes) => {
      framesReceived += 1;
      const len = bytes && typeof bytes.byteLength === 'number'
        ? bytes.byteLength
        : (bytes && bytes.length) || 0;
      bytesReceived += len;
    };

    // ── Pre-edit mutation queue ───────────────────────────────
    // Local edits fired while the link is down get parked here.
    // On reconnect we replay them through the same writer the
    // caller would have used. Bounded so a long outage doesn't
    // pin memory.
    const mutationQueue = [];
    const queueMutation = (entry) => {
      if (mutationQueue.length >= MUTATION_QUEUE_CAP) {
        // Ring buffer: drop the oldest so the newest still lands.
        mutationQueue.shift();
      }
      mutationQueue.push(entry);
    };
    const drainMutationQueue = () => {
      if (mutationQueue.length === 0) return;
      console.info(`viewer-loader: replaying ${mutationQueue.length} queued mutation(s) after reconnect`);
      while (mutationQueue.length > 0) {
        const entry = mutationQueue.shift();
        try {
          entry.writer();
        } catch (err) {
          console.warn('viewer-loader: queued mutation replay failed', err);
        }
      }
    };

    markRealtimeBootstrap('minting-session');
    const sessionResult = await mintRealtimeSession(doc);
    markRealtimeBootstrap('session-resolved', {
      sessionOk: sessionResult.ok === true,
      sessionStatus: sessionResult.status || 200,
    });
    const initialSessionRetryable = !sessionResult.ok
      && (!sessionResult.info || sessionResult.info.action === 'retry');
    let session = sessionResult.ok ? sessionResult.session : null;
    // Three independent observations fence the decoded baseline:
    //  1. the per-tab cursor retained from the last safe admission,
    //  2. document metadata sampled before the manifest was fetched, and
    //  3. the API session sampled after the manifest was decoded.
    // OPEN_DOC contributes a fourth observation below, after the realtime pod
    // has subscribed this socket to lifecycle events. Any disagreement means
    // a restore/merge crossed one of those boundaries and the current heap
    // must never reach live sync.
    let documentRevision = readDocumentRevisionCursor(doc.id);
    let documentRevisionReloadCount = readDocumentRevisionReloadCount(doc.id);
    let pendingInitialDocumentRevision = null;
    const loadedDocumentRevision = normalizeDocumentRevision(doc.document_revision);
    const rememberInitialDocumentRevision = (candidate) => {
      const normalized = normalizeDocumentRevision(candidate);
      if (normalized === null) return;
      if (documentRevision === null) {
        documentRevision = normalized;
        writeDocumentRevisionCursor(doc.id, normalized);
      } else if (documentRevision !== normalized) {
        pendingInitialDocumentRevision = normalized;
      }
    };
    rememberInitialDocumentRevision(loadedDocumentRevision);
    rememberInitialDocumentRevision(session?.document_revision);
    if (session?.role) {
      sessionAccess = applyViewerSessionAccess({
        ...sessionAccess,
        role: session.role,
      });
      sessionCanEdit = sessionAccess.canEdit === true;
    }
    let reconnectAllowed = !!session || initialSessionRetryable;
    if (!sessionResult.ok) {
      setConnectionState(
        initialSessionRetryable
          ? REALTIME_STATES.RECONNECTING
          : REALTIME_STATES.DISCONNECTED,
      );
    }

    // M14.6: optional Y.Doc binding on top of the existing
    // realtime relay. When yjs loaded, the viewer becomes a
    // genuine CRDT peer — applyUpdate/getStateVector talk to a
    // real Y.Doc and edits round-trip through the realtime pod
    // to all other peers connected to the same doc. When yjs
    // didn't load (offline / module fetch failed) we fall back
    // to the M13 presence-only behavior. yjs is loaded via an
    // <script type="module"> which is async, so wait for the
    // ready signal — viewer-loader (classic script) typically
    // wins the parse race.
    if (window.FigmaYjsLoader?.state?.() == null) {
      markRealtimeBootstrap('waiting-for-yjs');
      await new Promise((resolve) => {
        const onReady = () => { window.removeEventListener('yjs:ready', onReady); resolve(); };
        window.addEventListener('yjs:ready', onReady);
        // Hard cap so a stuck import doesn't block presence.
        setTimeout(resolve, 3000);
      });
    }
    let Y = window.Y;
    let hasYjs = !!(Y && Y.Doc && Y.encodeStateAsUpdateV2 && Y.applyUpdateV2);
    markRealtimeBootstrap('yjs-resolved', {
      hasYjs,
      yjsReady: window.FigmaYjsLoader?.state?.() ?? hasYjs,
    });
    let ydoc = null;
    let ytext = null;
    // M14.7 — Y.Map containers for document mutations.
    //   ynodes: id → JSON-cloneable node record (null = tombstone/deleted).
    //   ymeta:  doc-level scalars (file_name, future: cover, etc.).
    //   ypages: id → JSON-cloneable page record (null = deleted). Encodes
    //           sort_index so peers can rebuild ordering deterministically.
    //   yvariableCollections / yvariables: writable definition records. These
    //           stay separate from runtime provider catalogs and use nested
    //           Y.Maps so edits to distinct fields or definitions converge.
    // These are deltas over the static manifest baseline: a fresh
    // peer fetches the same manifest, then replays whatever lives in
    // these maps. The server snapshots the Y.Doc, so on reconnect a
    // single peer rejoins a doc that already has all prior edits.
    let ynodes = null;
    let ymeta = null;
    let ypages = null;
    let yvariableCollections = null;
    let yvariables = null;
    // M14.x — Yjs UndoManager. Scoped to the shared maps used by
    // local mutators and gated by trackedOrigins so
    // peers' edits never end up on this client's undo stack. Tags must
    // match the origin strings task 206 + 210 pass to ydoc.transact()
    // ('viewer-node', 'viewer-meta', 'viewer-page', 'viewer-variables').
    // The 500 ms
    // captureTimeout collapses a burst of edits (drag, slider scrub,
    // typing into a property field) into one undo step.
    let undoManager = null;
    const initializeYjsDocumentRuntime = () => {
      if (hasYjs && ydoc) return true;
      Y = window.Y;
      hasYjs = !!(Y && Y.Doc && Y.encodeStateAsUpdateV2 && Y.applyUpdateV2);
      if (!hasYjs) return false;
      ydoc = new Y.Doc();
      ytext = ydoc.getText('viewer-notes');
      ynodes = ydoc.getMap('nodes');
      ymeta = ydoc.getMap('meta');
      ypages = ydoc.getMap('pages');
      yvariableCollections = ydoc.getMap('variable-collections');
      yvariables = ydoc.getMap('variables');
      try {
        undoManager = new Y.UndoManager(
          [ynodes, ymeta, ypages, yvariableCollections, yvariables],
          {
            trackedOrigins: new Set([
              'viewer-node',
              'viewer-meta',
              'viewer-page',
              'viewer-variables',
            ]),
            captureTimeout: 500,
          },
        );
      } catch (err) {
        console.warn('viewer-loader: Y.UndoManager init failed', err);
        undoManager = null;
      }
      return true;
    };
    initializeYjsDocumentRuntime();

    // The outbox is intentionally an unacknowledged-intent log: once ACK_SEQ
    // arrives its entry is removed. Keep a separate, revision-bound full Yjs
    // checkpoint so a later total-network-loss reload can still materialize
    // edits that were already accepted by the server.
    const OFFLINE_CHECKPOINT_RESTORE_ORIGIN = 'offline-checkpoint';
    const OFFLINE_CHECKPOINT_DEBOUNCE_MS = 150;
    let offlineCheckpointRestored = false;
    let offlineCheckpointRestoredAt = null;
    let offlineCheckpointByteLength = 0;
    let offlineCheckpointPersistenceWrites = 0;
    let offlineCheckpointLastError = null;
    let offlineCheckpointTimer = null;
    let offlineCheckpointPersistenceInvalidated = false;
    const invalidateOfflineRealtimeCheckpointPersistence = () => {
      offlineCheckpointPersistenceInvalidated = true;
      if (offlineCheckpointTimer) {
        window.clearTimeout(offlineCheckpointTimer);
        offlineCheckpointTimer = null;
      }
    };
    const checkpointDocumentRevision = () => (
      normalizeDocumentRevision(documentRevision)
      ?? normalizeDocumentRevision(session?.document_revision)
      ?? normalizeDocumentRevision(doc?.document_revision)
    );
    const checkpointRevisionMatches = (savedRevision) => {
      const saved = normalizeDocumentRevision(savedRevision);
      const current = checkpointDocumentRevision();
      return current === null ? saved === null : saved !== null && saved === current;
    };
    const persistOfflineRealtimeCheckpoint = async () => {
      if (offlineCheckpointTimer) {
        window.clearTimeout(offlineCheckpointTimer);
        offlineCheckpointTimer = null;
      }
      if (
        offlineCheckpointPersistenceInvalidated
        ||
        !hasYjs
        || !ydoc
        || !offlineDocumentCache
        || typeof offlineDocumentCache.saveRealtimeState !== 'function'
      ) {
        return null;
      }
      const checkpointRevision = checkpointDocumentRevision();
      let realtimeState;
      try {
        realtimeState = Y.encodeStateAsUpdateV2(ydoc);
      } catch (error) {
        offlineCheckpointLastError = error instanceof Error ? error : new Error(String(error));
        return null;
      }
      offlineCheckpointPersistenceWrites += 1;
      try {
        const result = await queueOfflineDocumentCacheWrite(() => {
          if (offlineCheckpointPersistenceInvalidated) return null;
          return offlineDocumentCache.saveRealtimeState({
            documentId: doc.id,
            realtimeState,
            documentRevision: checkpointRevision,
          });
        });
        if (!result) return null;
        offlineCheckpointByteLength = Number(result?.byteLength) || realtimeState.byteLength;
        offlineCheckpointLastError = null;
        return result;
      } catch (error) {
        offlineCheckpointLastError = error instanceof Error ? error : new Error(String(error));
        console.warn('viewer-loader: realtime checkpoint save failed', offlineCheckpointLastError);
        return null;
      } finally {
        offlineCheckpointPersistenceWrites = Math.max(
          0,
          offlineCheckpointPersistenceWrites - 1,
        );
      }
    };
    const scheduleOfflineRealtimeCheckpoint = (delayMs = OFFLINE_CHECKPOINT_DEBOUNCE_MS) => {
      if (
        offlineCheckpointPersistenceInvalidated
        || !hasYjs
        || !ydoc
        || !offlineDocumentCache
      ) return;
      if (offlineCheckpointTimer) window.clearTimeout(offlineCheckpointTimer);
      offlineCheckpointTimer = window.setTimeout(() => {
        offlineCheckpointTimer = null;
        void persistOfflineRealtimeCheckpoint();
      }, Math.max(0, Number(delayMs) || 0));
    };
    const flushOfflineRealtimeCheckpointOnHide = () => {
      if (offlineCheckpointTimer) void persistOfflineRealtimeCheckpoint();
    };
    window.addEventListener('pagehide', flushOfflineRealtimeCheckpointOnHide, { once: true });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flushOfflineRealtimeCheckpointOnHide();
    });
    if (
      hasYjs
      && ydoc
      && offlineDocumentCache
      && typeof offlineDocumentCache.loadRealtimeState === 'function'
    ) {
      try {
        const checkpoint = await offlineDocumentCache.loadRealtimeState(doc.id);
        if (checkpoint && checkpointRevisionMatches(checkpoint.documentRevision)) {
          Y.applyUpdateV2(
            ydoc,
            checkpoint.realtimeState,
            OFFLINE_CHECKPOINT_RESTORE_ORIGIN,
          );
          offlineCheckpointRestored = true;
          offlineCheckpointRestoredAt = checkpoint.realtimeStateAt || Date.now();
          offlineCheckpointByteLength = checkpoint.realtimeState.byteLength;
          markRealtimeBootstrap('checkpoint-restored', {
            offlineCheckpointByteLength,
            offlineCheckpointRestoredAt,
          });
        } else if (checkpoint) {
          markRealtimeBootstrap('checkpoint-revision-mismatch', {
            checkpointRevision: normalizeDocumentRevision(checkpoint.documentRevision),
            currentRevision: checkpointDocumentRevision(),
          });
        }
      } catch (error) {
        offlineCheckpointLastError = error instanceof Error ? error : new Error(String(error));
        console.warn('viewer-loader: realtime checkpoint restore failed', offlineCheckpointLastError);
      }
    }

    // Figma-style offline recovery: every local Yjs update is durably
    // written before it reaches the socket and is deleted only after
    // ACK_SEQ. On reload, pending updates are restored into this Y.Doc
    // before OPEN_SUBDOC computes its state vector.
    const OUTBOX_PAGE_ID = 'page-1';
    const OUTBOX_RESTORE_ORIGIN = 'offline-recovery';
    const Outbox = window.FigmaRealtimeOutbox;
    let realtimeOutbox = null;
    let outboxRestoredCount = 0;
    let outboxAckedCount = 0;
    let outboxLastError = null;
    let outboxPersistenceWrites = 0;
    let outboxSnapshot = {
      documentId: doc.id,
      pageId: OUTBOX_PAGE_ID,
      pendingCount: 0,
      state: 'idle',
      durable: false,
      storageError: null,
      lastError: null,
    };
    const publishOfflineChanges = (snapshot = outboxSnapshot) => {
      outboxSnapshot = {
        ...outboxSnapshot,
        ...(snapshot || {}),
        online: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
        connectionState,
      };
      if (window.FigmaViewerRealtime) {
        window.FigmaViewerRealtime.offlineChanges = outboxSnapshot;
      }
      try {
        window.dispatchEvent(new CustomEvent('figma:offline-changes-changed', {
          detail: { ...outboxSnapshot },
        }));
      } catch (_err) { /* swallow */ }
    };
    const publishAcknowledgedRealtimeMutations = (entries = []) => {
      const acknowledgedEntries = (Array.isArray(entries) ? entries : []).map((entry) => ({
        id: String(entry?.id || ''),
        origin: entry?.origin == null ? null : String(entry.origin),
        mutationToken: entry?.mutationToken == null ? null : String(entry.mutationToken),
      }));
      const mutationTokens = [...new Set(acknowledgedEntries
        .map((entry) => String(entry.mutationToken || '').trim())
        .filter(Boolean))];
      if (!mutationTokens.length) return;
      try {
        window.dispatchEvent(new CustomEvent('figma:realtime-mutations-acknowledged', {
          detail: { mutationTokens, entries: acknowledgedEntries },
        }));
      } catch (_err) { /* swallow */ }
    };
    const initializeRealtimeOutbox = async () => {
      if (realtimeOutbox) return realtimeOutbox;
      if (!hasYjs || !ydoc || !Outbox?.DurableRealtimeOutbox) return null;
      try {
        markRealtimeBootstrap('restoring-outbox');
        realtimeOutbox = new Outbox.DurableRealtimeOutbox({
          documentId: doc.id,
          pageId: OUTBOX_PAGE_ID,
          storage: Outbox.createBrowserRealtimeOutboxStorage?.({
            indexedDB: window.indexedDB,
          }),
          maxUpdateBytes: window.FigmaRealtimeCodec?.MAX_UPDATE_BYTES,
          mergeUpdates: (updates) => Y.mergeUpdatesV2(updates),
          onStateChange: publishOfflineChanges,
          onEntriesAcknowledged: publishAcknowledgedRealtimeMutations,
        });
        markViewerLoadingAudit('realtimeOutboxRestoreStartedAt');
        const restored = await realtimeOutbox.restore((update) => {
          Y.applyUpdateV2(ydoc, update, OUTBOX_RESTORE_ORIGIN);
        });
        markViewerLoadingAudit('realtimeOutboxRestoreReturnedAt');
        markViewerLoadingAudit('realtimeOutboxRestoredCount', restored.restored || 0);
        markViewerLoadingAudit('realtimeOutboxRestoredByteLength', restored.restoredByteLength || 0);
        markViewerLoadingAudit('realtimeOutboxRestoreBatchCount', restored.batchCount || 0);
        markViewerLoadingAudit('realtimeOutboxRestoreStorageListDuration', restored.storageListMs || 0);
        markViewerLoadingAudit('realtimeOutboxRestoreMergeDuration', restored.mergeMs || 0);
        markViewerLoadingAudit('realtimeOutboxRestoreApplyDuration', restored.applyMs || 0);
        markViewerLoadingAudit('realtimeOutboxRestoreTotalDuration', restored.totalMs || 0);
        outboxRestoredCount = restored.restored;
        outboxSnapshot = realtimeOutbox.snapshot();
        publishOfflineChanges(outboxSnapshot);
        markRealtimeBootstrap('outbox-restored', {
          outboxRestoredCount,
          outboxPendingCount: outboxSnapshot.pendingCount,
        });
      } catch (error) {
        outboxLastError = error instanceof Error ? error : new Error(String(error));
        console.warn('viewer-loader: realtime outbox restore failed', outboxLastError);
        publishOfflineChanges({
          state: 'error',
          lastError: outboxLastError.message,
        });
        markRealtimeBootstrap('outbox-fallback', {
          error: outboxLastError.message,
        });
      }
      return realtimeOutbox;
    };
    await initializeRealtimeOutbox();
    if (hasYjs && ydoc && (offlineCheckpointRestored || outboxRestoredCount > 0)) {
      // Collapse a restored checkpoint plus any still-pending outbox entries
      // into one fresh checkpoint. Applying the same Yjs update twice is safe,
      // but the next offline boot should not need two stores to reconstruct it.
      scheduleOfflineRealtimeCheckpoint(0);
    }

    const overlay = ensurePresenceOverlay();
    syncPresenceOverlayBounds(overlay);
    const cursors = new Map(); // userId → { el, label, lastUpdate }
    const publishRemoteSelections = (selections) => {
      if (window.FigmaViewerRealtime) {
        window.FigmaViewerRealtime.remoteSelections = selections;
      }
      try {
        window.dispatchEvent(new CustomEvent('figma:remote-selections-changed', {
          detail: { documentId: doc.id, selections },
        }));
      } catch (_err) { /* optional diagnostics only */ }
    };
    const remoteSelectionOverlay = window.FigmaRemoteSelection?.createRemoteSelectionOverlay?.({
      document,
      overlay,
      getDebug: () => window.FigmaViewerRuntime,
      getOverlayRect: () => syncPresenceOverlayBounds(overlay),
      colorForUserId,
      onChange: publishRemoteSelections,
    }) || null;
    const handleViewerDocumentGeometryChanged = () => {
      remoteSelectionOverlay?.repaintAll?.();
    };
    window.addEventListener(
      'figma:viewer-document-geometry-changed',
      handleViewerDocumentGeometryChanged,
    );
    // Prefer the real user id for deterministic cursor colors
    // across reconnects; fall back to a per-tab random seed if
    // /v1/me failed (offline / not auth).
    const myUserId = String(session?.guest_id || (me && me.id) || randomColorTag());
    const myAuthorizationId = String(
      session?.authorization_id || publicShareMarker?.authorization_id || myUserId,
    );
    // A participant identity survives reloads, but each transport generation
    // needs its own id. Otherwise the old socket's best-effort leaving frame
    // can race past the new socket's initial awareness frame and erase the
    // freshly reconnected participant on peers.
    const presenceSessionId = String(
      globalThis.crypto?.randomUUID?.()
      || `${Date.now().toString(36)}-${randomColorTag()}`,
    );
    const myDisplayName = (me && (me.display_name || me.email)) || 'Guest';
    const cursorVisibilityByUser = new Map();
    let localCursorVisibility = {
      visible: window.FigmaViewerCursorLimit?.hidden !== true,
      observed: false,
      reason: window.FigmaViewerCursorLimit?.hidden === true ? 'cursor_limit' : '',
    };
    // Assigned after cursor-chat setup. Keeping a no-op here lets early
    // room-control frames update admission safely before the first local
    // awareness publisher is mounted.
    let sendAwarenessFrame = () => {};
    let awarenessFrameLastAudit = null;
    const awarenessPerformanceAuditEnabled = (() => {
      try {
        const params = new URLSearchParams(window.location.search);
        return params.get('audit') === '1' || params.get('figmigPerfAudit') === '1';
      } catch (_error) {
        return false;
      }
    })();
    const removePeerCursor = (userId) => {
      const key = String(userId || '');
      const entry = cursors.get(key);
      if (!entry) return false;
      entry.el.remove();
      cursors.delete(key);
      return true;
    };
    const applyCursorVisibilityControl = (payload) => {
      const userId = String(payload?.user_id || '').trim();
      if (!userId) return false;
      if (payload.present === false) {
        cursorVisibilityByUser.delete(userId);
        removePeerCursor(userId);
        remoteSelectionOverlay?.remove?.(userId);
        return true;
      }
      const status = {
        visible: payload.visible !== false,
        observed: payload.observed === true,
        reason: String(payload.reason || ''),
      };
      cursorVisibilityByUser.set(userId, status);
      if (!status.visible) {
        removePeerCursor(userId);
      }
      if (userId === myUserId) {
        localCursorVisibility = status;
        sessionAccess = applyViewerSessionAccess({
          ...sessionAccess,
          cursorVisible: status.visible,
          cursorObserved: status.observed,
          cursorReason: status.reason,
        });
        sessionCanEdit = sessionAccess.canEdit === true;
        if (window.FigmaViewerRealtime) {
          window.FigmaViewerRealtime.sessionAccess = sessionAccess;
          window.FigmaViewerRealtime.cursorVisibility = { ...status };
        }
        sendAwarenessFrame();
      }
      return true;
    };
    let spotlightActive = false;
    const spotlightFollowers = new Map();
    let followingSpotlightUserId = null;
    let incomingSpotlightRequest = null;
    let incomingSpotlightRequestTimer = null;
    let awarenessHeartbeatTimer = null;
    const SpotlightInviteController = window.FigmaSpotlight?.SpotlightInviteController;
    let spotlightInviteController = null;

    const publishSpotlightInvite = (invite) => {
      const value = invite ? { ...invite } : null;
      if (window.FigmaViewerRealtime) {
        window.FigmaViewerRealtime.spotlightInvite = value;
      }
      try {
        window.dispatchEvent(new CustomEvent('figma:spotlight-invite-changed', {
          detail: { invite: value },
        }));
      } catch (_err) { /* swallow */ }
    };

    const publishSpotlightRequest = () => {
      const value = incomingSpotlightRequest ? { ...incomingSpotlightRequest } : null;
      if (window.FigmaViewerRealtime) {
        window.FigmaViewerRealtime.spotlightRequest = value;
      }
      try {
        window.dispatchEvent(new CustomEvent('figma:spotlight-request-changed', {
          detail: { request: value },
        }));
      } catch (_err) { /* swallow */ }
    };

    const clearIncomingSpotlightRequest = () => {
      if (incomingSpotlightRequestTimer) {
        window.clearTimeout(incomingSpotlightRequestTimer);
        incomingSpotlightRequestTimer = null;
      }
      incomingSpotlightRequest = null;
      publishSpotlightRequest();
    };

    const setIncomingSpotlightRequest = (payload) => {
      const from = String(payload?.from || '').trim();
      if (!from || from === myUserId) return;
      if (incomingSpotlightRequestTimer) {
        window.clearTimeout(incomingSpotlightRequestTimer);
      }
      incomingSpotlightRequest = {
        user_id: from,
        display_name: String(payload?.name || 'Guest').trim() || 'Guest',
        color: payload?.color || colorForUserId(from),
        receivedAt: Date.now(),
      };
      // Requests are session-scoped prompts, not durable inbox items.
      incomingSpotlightRequestTimer = window.setTimeout(
        clearIncomingSpotlightRequest,
        15_000,
      );
      publishSpotlightRequest();
    };

    spotlightInviteController = SpotlightInviteController
      ? new SpotlightInviteController({
        delayMs: 5000,
        onChange: (invite) => publishSpotlightInvite(invite),
        onAccept: (presenter) => acceptSpotlightPresenter(presenter),
      })
      : null;

    // ── M14.x: comment-composer "typing…" indicator ───────────
    //
    // Awareness payload gains a `typing` field. The data pipe is
    // owned here; rendering happens in index.html. Local users
    // signal via `window.FigmaViewerRealtime.setTyping({ comment_id })`
    // when they focus the comment composer + emit input; the field
    // is auto-cleared after LOCAL_TYPING_IDLE_MS without an input
    // event. Peer entries auto-expire after PEER_TYPING_EXPIRY_MS
    // so a peer that crashed mid-compose doesn't ghost-type forever.
    //
    // In public-viewer mode we skip broadcasting our own typing
    // field entirely (read-only viewers can't comment), but we
    // still receive + display peers' indicators.
    const LOCAL_TYPING_IDLE_MS = 5000;
    const PEER_TYPING_EXPIRY_MS = 7000;
    const isPublicViewerMode = () => {
      try {
        return document.body.classList.contains('viewer-mode-public-role-viewer');
      } catch (_err) {
        return false;
      }
    };
    let localTyping = null; // { document_id, comment_id?, started_at, lastBeat }
    const peerTyping = new Map(); // userId → { name, document_id, comment_id, started_at, receivedAt }

    const publishTypingPeers = () => {
      const now = Date.now();
      const list = [];
      for (const [uid, entry] of peerTyping.entries()) {
        if (now - entry.receivedAt > PEER_TYPING_EXPIRY_MS) continue;
        list.push({
          user_id: uid,
          display_name: entry.name || '',
          document_id: entry.document_id,
          comment_id: entry.comment_id || null,
          started_at: entry.started_at,
        });
      }
      if (window.FigmaViewerRealtime) {
        window.FigmaViewerRealtime.typingPeers = list;
      }
      try {
        window.dispatchEvent(new CustomEvent('figma:typing-changed', {
          detail: { documentId: doc.id, peers: list },
        }));
      } catch (_err) { /* swallow */ }
    };

    // Periodic sweep: expire stale peer entries + auto-clear
    // local typing after LOCAL_TYPING_IDLE_MS of silence. We
    // re-broadcast on clear so peers see us stop typing within
    // their own expiry window (rather than waiting for it to
    // age out passively).
    window.setInterval(() => {
      const now = Date.now();
      let peersChanged = false;
      for (const [uid, entry] of peerTyping.entries()) {
        if (now - entry.receivedAt > PEER_TYPING_EXPIRY_MS) {
          peerTyping.delete(uid);
          peersChanged = true;
        }
      }
      if (peersChanged) publishTypingPeers();

      if (localTyping && now - localTyping.lastBeat > LOCAL_TYPING_IDLE_MS) {
        localTyping = null;
        // Send one final awareness frame so peers learn we stopped.
        sendAwarenessFrame();
      }
    }, 1000);

    // ── Presence-avatars pill (toolbar) ────────────────────────
    // `viewersList` mirrors the server's GET .../viewers response
    // augmented with awareness-derived `active` flags. We expose
    // the merged shape on window.FigmaViewerRealtime.viewers and
    // fire `figma:viewers-changed` on transition so the pill
    // renderer in index.html can rebuild without polling.
    //
    // The server's viewers endpoint is authoritative for *who*
    // has presence (anyone with a session minted in the last few
    // minutes). Awareness frames give us live "currently moving
    // cursor" hits; we mark a viewer `active: true` for ~5s after
    // their last cursor frame so the pill can highlight them.
    let viewersList = [];
    const awarenessActivity = new Map(); // userId → { name, color, lastUpdate }
    const lastAwarenessPayloadByUser = new Map();
    const peerSpotlightActivity = new Map(); // userId → { name, color, lastUpdate }
    let observedUserId = null;
    const ACTIVE_WINDOW_MS = 5000;
    const AWARENESS_ROSTER_EXPIRY_MS = ACTIVE_WINDOW_MS + 1500;
    const VIEWERS_POLL_MS = 30_000;
    const pruneExpiredAwarenessActivity =
      window.FigmaPresenceRoster?.pruneExpiredAwarenessActivity
      || ((activityByUser, now, maxAgeMs) => {
        const removed = [];
        for (const [userId, entry] of activityByUser.entries()) {
          const lastUpdate = Number(entry?.lastUpdate);
          if (!Number.isFinite(lastUpdate) || now - lastUpdate > maxAgeMs) {
            activityByUser.delete(userId);
            removed.push(String(userId));
          }
        }
        return removed;
      });
    const collapsePresenceSessions =
      window.FigmaPresenceRoster?.collapsePresenceSessions
      || ((viewers, options = {}) => {
        const excludedUserId = String(options.excludeUserId || '').trim();
        const firstByUser = new Map();
        for (const viewer of Array.isArray(viewers) ? viewers : []) {
          const userId = String(viewer?.user_id || viewer?.id || '').trim();
          if (!userId || userId === excludedUserId || firstByUser.has(userId)) continue;
          firstByUser.set(userId, viewer);
        }
        return Array.from(firstByUser.values());
      });

    const buildMergedViewers = () => {
      const now = Date.now();
      const merged = [];
      const indexByUserId = new Map();
      const indexViewer = (viewer) => {
        const uid = String(viewer?.user_id || '');
        if (!uid) return;
        const bucket = indexByUserId.get(uid) || [];
        bucket.push(viewer);
        indexByUserId.set(uid, bucket);
      };
      const makeViewer = (v, index) => {
        const uid = String(v?.user_id || '');
        return {
          user_id: uid,
          session_id: v.session_id || `${uid}:${v.last_active || index}`,
          display_name: v.display_name || '',
          avatar_url: v.avatar_url || null,
          last_active: v.last_active || null,
          active: false,
          spotlight: false,
          observed: observedUserId === uid,
        };
      };
      // Seed from the REST list (authoritative roster).
      viewersList.forEach((v, index) => {
        if (!v || !v.user_id) return;
        if (v.user_id === myUserId) return;
        const viewer = makeViewer(v, index);
        merged.push(viewer);
        indexViewer(viewer);
      });
      // Overlay awareness-derived activity. A peer that's pushing
      // cursor frames but hasn't shown up in the REST list yet
      // (race between mint + first poll) still surfaces here.
      for (const [uid, entry] of awarenessActivity.entries()) {
        if (uid === myUserId) continue;
        const isActive = now - entry.lastUpdate < ACTIVE_WINDOW_MS;
        const existingRows = indexByUserId.get(uid);
        if (existingRows && existingRows.length) {
          for (const existing of existingRows) {
            existing.active = isActive;
            if (!existing.display_name && entry.name) existing.display_name = entry.name;
            if (entry.color) existing.color = entry.color;
          }
        } else {
          const viewer = {
            user_id: uid,
            session_id: `awareness:${uid}`,
            display_name: entry.name || '',
            avatar_url: null,
            last_active: null,
            active: isActive,
            color: entry.color || null,
            spotlight: false,
            observed: observedUserId === uid,
          };
          merged.push(viewer);
          indexViewer(viewer);
        }
      }
      for (const [uid, entry] of peerSpotlightActivity.entries()) {
        if (uid === myUserId) continue;
        const isSpotlighting = now - entry.lastUpdate < ACTIVE_WINDOW_MS + 5000;
        if (!isSpotlighting) continue;
        const existingRows = indexByUserId.get(uid);
        if (existingRows && existingRows.length) {
          for (const existing of existingRows) {
            existing.spotlight = true;
            existing.active = true;
            if (!existing.display_name && entry.name) existing.display_name = entry.name;
            if (entry.color) existing.color = entry.color;
          }
        } else {
          const viewer = {
            user_id: uid,
            session_id: `spotlight:${uid}`,
            display_name: entry.name || '',
            avatar_url: null,
            last_active: null,
            active: true,
            color: entry.color || null,
            spotlight: true,
            observed: observedUserId === uid,
          };
          merged.push(viewer);
          indexViewer(viewer);
        }
      }
      for (const viewer of merged) {
        viewer.observed = observedUserId === viewer.user_id;
      }
      return collapsePresenceSessions(merged, { excludeUserId: myUserId });
    };

    const publishViewers = () => {
      const merged = buildMergedViewers();
      if (window.FigmaViewerRealtime) {
        window.FigmaViewerRealtime.viewers = merged;
        window.FigmaViewerRealtime.observedUserId = observedUserId;
        window.FigmaViewerRealtime.followingSpotlightUserId = followingSpotlightUserId;
      }
      try {
        window.dispatchEvent(new CustomEvent('figma:viewers-changed', {
          detail: { documentId: doc.id, viewers: merged },
        }));
      } catch (_err) { /* swallow */ }
    };

    function sendSpotlightControl(fields) {
      if (!currentSync || currentSync.state !== 'ready') return false;
      try {
        currentSync.sendAwareness(new TextEncoder().encode(JSON.stringify({
          from: myUserId,
          name: myDisplayName,
          color: colorForUserId(myUserId),
          presence_session_id: presenceSessionId,
          ts: Date.now(),
          ...fields,
        })));
        recordAwarenessSent();
        return true;
      } catch (_err) {
        return false;
      }
    }

    function sendSpotlightFollowState(targetUserId, active) {
      const target = String(targetUserId || '').trim();
      if (!target || target === myUserId) return false;
      return sendSpotlightControl({
        spotlightAck: { target, active: active !== false },
      });
    }

    function setObservedUserInternal(targetUserId, options = {}) {
      const target = String(targetUserId || '').trim();
      const previousObservedUserId = observedUserId;
      const previousSpotlightUserId = followingSpotlightUserId;
      const followAsSpotlight = !!target && (
        options.spotlight === true || peerSpotlightActivity.has(target)
      );
      if (
        previousSpotlightUserId
        && (previousSpotlightUserId !== target || !followAsSpotlight)
        && options.silentSpotlightAck !== true
      ) {
        sendSpotlightFollowState(previousSpotlightUserId, false);
      }
      followingSpotlightUserId = followAsSpotlight ? target : null;
      observedUserId = target && target !== myUserId ? target : null;
      if (observedUserId) {
        spotlightInviteController?.clear('following');
      }
      if (window.FigmaViewerRealtime) {
        window.FigmaViewerRealtime.observedUserId = observedUserId;
        window.FigmaViewerRealtime.followingSpotlightUserId = followingSpotlightUserId;
      }
      publishViewers();
      try {
        window.dispatchEvent(new CustomEvent('figma:observed-user-changed', {
          detail: {
            userId: observedUserId,
            spotlight: !!followingSpotlightUserId,
            user: window.FigmaViewerRealtime?.getObservedUser?.() || null,
          },
        }));
      } catch (_err) { /* swallow */ }
      // Observation is ephemeral room-control state. Publishing it through
      // awareness lets the authoritative room exempt the followed cursor from
      // the ordinary 200-cursor budget and restore the target's own banner.
      if (observedUserId) {
        sendAwarenessFrame();
      } else if (previousObservedUserId) {
        sendSpotlightControl({ observed_user_id: null });
      }
      if (followingSpotlightUserId && options.announce !== false) {
        sendSpotlightFollowState(followingSpotlightUserId, true);
      }
      return observedUserId;
    }

    function acceptSpotlightPresenter(presenter) {
      const target = String(presenter?.user_id || '').trim();
      if (!target) return null;
      const observed = setObservedUserInternal(target, {
        spotlight: true,
        announce: true,
      });
      const latest = peerSpotlightActivity.get(target)?.payload;
      if (latest) {
        maybeFollowPeerView(latest);
      }
      return observed;
    }

    function handlePeerSpotlightStopped(targetUserId) {
      const target = String(targetUserId || '').trim();
      if (!target) return;
      spotlightInviteController?.presenterStopped(target);
      if (followingSpotlightUserId === target) {
        setObservedUserInternal(null, {
          silentSpotlightAck: true,
          announce: false,
        });
      }
    }

    const refreshViewersFromApi = async () => {
      if (isPublicShareMode()) return;
      try {
        const resp = await apiFetch(`/v1/documents/${encodeURIComponent(doc.id)}/viewers`);
        if (!resp.ok) return;
        const payload = await resp.json().catch(() => null);
        viewersList = Array.isArray(payload?.viewers) ? payload.viewers : [];
        publishViewers();
      } catch (_err) { /* swallow — pill stays on last-known list */ }
    };

    // Initial fetch + 30s poll. The poll cheaply catches users who
    // mint a session and start viewing without ever moving their
    // cursor (so awareness never reports them).
    if (!isPublicShareMode()) {
      void refreshViewersFromApi();
      window.setInterval(refreshViewersFromApi, VIEWERS_POLL_MS);
    }

    // Activity decay tick — every second we republish so the
    // "active" outline glow turns off ~5s after a peer goes idle.
    window.setInterval(() => {
      const now = Date.now();
      let needs = false;
      const expiredAwarenessUsers = pruneExpiredAwarenessActivity(
        awarenessActivity,
        now,
        AWARENESS_ROSTER_EXPIRY_MS,
      );
      if (expiredAwarenessUsers.length) {
        // A final `leaving` frame is best-effort during unload/revocation.
        // Reconcile immediately with the authoritative Redis-backed roster so
        // a lost final frame cannot leave a ghost participant until the next
        // 30-second poll (or, previously, forever through this cache).
        needs = true;
        void refreshViewersFromApi();
      }
      for (const entry of awarenessActivity.values()) {
        if (now - entry.lastUpdate <= AWARENESS_ROSTER_EXPIRY_MS) {
          needs = true;
          break;
        }
      }
      for (const [userId, entry] of peerSpotlightActivity.entries()) {
        if (now - entry.lastUpdate > ACTIVE_WINDOW_MS + 6500) {
          peerSpotlightActivity.delete(userId);
          handlePeerSpotlightStopped(userId);
          needs = true;
        } else {
          needs = true;
        }
      }
      if (needs) publishViewers();
    }, 1000);

    // Ensure FigmaViewerRealtime exists with a `viewers` field even
    // when the Y.Doc branch below didn't take (e.g. yjs failed to
    // load). The presence pill only needs viewers + apiFetch, so we
    // populate a minimal surface here. If the Yjs branch later
    // installs its richer object, it preserves the viewers field
    // we publish via `publishViewers()`.
    if (!window.FigmaViewerRealtime) {
      window.FigmaViewerRealtime = {
        documentId: doc.id,
        documentRevision,
        documentRevisionReloadCount,
        isReady: () => !!currentSync && currentSync.state === 'ready',
        connectionState,
        sessionAccess,
        presenceSessionId,
        canEdit: () => sessionCanEdit,
        viewers: buildMergedViewers(),
        offlineChanges: outboxSnapshot,
        // Typing-indicator data pipe. setTyping/clearTyping are
        // installed for real after wireRealtimePresence finishes
        // its setup; the no-op stubs here let early callers bind
        // without a null check.
        typingPeers: [],
        spotlightFollowers: [],
        cursorVisibilityByUser,
        cursorVisibility: { ...localCursorVisibility },
        setTyping: () => {},
        clearTyping: () => {},
        ackSpotlightFollow: () => {},
        // Shared deterministic palette so the presence-avatar
        // renderer in index.html paints chips in the same color
        // the cursor uses.
        colorForUserId,
        apiFetch,
        // No Yjs → no UndoManager. Provide no-op stubs so callers can
        // bind shortcuts unconditionally without null-checking.
        undo: () => {},
        redo: () => {},
        canUndo: () => false,
        canRedo: () => false,
      };
    }
    markRealtimeBootstrap('runtime-published');

    // `currentSync` is the only live RealtimeSync at a time. Each
    // reconnect tears the previous one down and assigns a new
    // instance here. The Yjs `updateV2` listener and the awareness
    // mousemove handler read this indirection so they always talk
    // to the active sync, never a stale one.
    let currentSync = null;
    let currentClient = null;
    let reconnectAttempt = 0;
    let reconnectTimer = null;
    let reconnectMintInFlight = false;
    let reconnectAfterMintReason = '';
    let reconnectAfterMintImmediate = false;
    let permissionRefreshTimer = null;
    let pendingPermissionRefreshReason = '';
    let heartbeatTimer = null;
    let watchdogTimer = null;
    let lastInboundAt = Date.now();
    let yjsRetryLoopActive = false;
    // `userClosed` flips to true when the page is being unloaded so
    // the close handler below skips the auto-reconnect schedule.
    let userClosed = false;
    // Set during teardownPipeline so the about-to-fire `onClose`
    // from the client we're disposing doesn't recursively re-enter
    // scheduleReconnect (the next attempt is already in flight).
    let tearingDown = false;

    const flushRealtimeOutbox = async () => {
      const sync = currentSync;
      if (!sessionCanEdit || !realtimeOutbox || !sync || sync.state !== 'ready') return null;
      try {
        const result = await realtimeOutbox.flush((update) => {
          const activeSync = currentSync;
          if (!activeSync || activeSync.state !== 'ready') {
            throw new Error('realtime disconnected before offline changes could sync');
          }
          return activeSync.sendUpdate(update);
        });
        outboxAckedCount += Number(result?.sent) || 0;
        outboxSnapshot = realtimeOutbox.snapshot();
        publishOfflineChanges(outboxSnapshot);
        return result;
      } catch (error) {
        outboxLastError = error instanceof Error ? error : new Error(String(error));
        console.warn('viewer-loader: offline update replay paused', outboxLastError);
        publishOfflineChanges({
          ...realtimeOutbox.snapshot(),
          state: 'pending',
          lastError: outboxLastError.message,
        });
        return null;
      }
    };

    const clearTimers = () => {
      if (heartbeatTimer) { window.clearInterval(heartbeatTimer); heartbeatTimer = null; }
      if (watchdogTimer) { window.clearInterval(watchdogTimer); watchdogTimer = null; }
      if (reconnectTimer) { window.clearTimeout(reconnectTimer); reconnectTimer = null; }
      if (permissionRefreshTimer) {
        window.clearTimeout(permissionRefreshTimer);
        permissionRefreshTimer = null;
        pendingPermissionRefreshReason = '';
      }
    };

    const startHeartbeat = () => {
      if (heartbeatTimer) window.clearInterval(heartbeatTimer);
      if (watchdogTimer) window.clearInterval(watchdogTimer);
      lastInboundAt = Date.now();

      // Heartbeat: ping every 30s. Most servers (and the Rust pod)
      // answer the browser's native ping at the protocol level, but
      // we also send an application-level ping frame so the codec
      // sees activity. The codec swallows ping/pong as a no-op, so
      // even if the server doesn't reply we still rely on
      // `lastInboundAt` to detect a dead link.
      heartbeatTimer = window.setInterval(() => {
        const sync = currentSync;
        if (!sync || sync.state !== 'ready') return;
        try {
          // The realtime codec exports a ping frame; encoding it
          // inline keeps us decoupled from the codec module.
          if (window.FigmaRealtimeCodec && typeof window.FigmaRealtimeCodec.encodeFrame === 'function') {
            sync._client.send(window.FigmaRealtimeCodec.encodeFrame({ type: 'ping' }));
          }
        } catch (_err) { /* drop — watchdog will catch a real outage */ }
      }, HEARTBEAT_INTERVAL_MS);

      // Watchdog: if nothing has come back from the server in
      // >60s, treat the link as dead and force a reconnect. The
      // RealtimeClient's own retry loop only triggers on `close`,
      // not on a silent hung socket.
      watchdogTimer = window.setInterval(() => {
        if (!currentSync || currentSync.state !== 'ready') return;
        const idle = Date.now() - lastInboundAt;
        if (idle > INBOUND_TIMEOUT_MS) {
          console.warn(`viewer-loader: realtime idle ${idle}ms — forcing reconnect`);
          pongTimeoutsTotal += 1;
          scheduleReconnect('watchdog');
        }
      }, 10_000);
    };

    const teardownPipeline = () => {
      tearingDown = true;
      clearTimers();
      if (currentSync) {
        try { currentSync.stop(); } catch (_err) { /* swallow */ }
        currentSync = null;
      }
      if (currentClient) {
        try { currentClient.disconnect(); } catch (_err) { /* swallow */ }
        currentClient = null;
      }
      tearingDown = false;
    };

    let documentRevisionReloadStarted = false;
    const publishDocumentRevision = () => {
      if (window.FigmaViewerRealtime) {
        window.FigmaViewerRealtime.documentRevision = documentRevision;
        window.FigmaViewerRealtime.documentRevisionReloadCount = documentRevisionReloadCount;
      }
      realtimeBootstrap.documentRevision = documentRevision;
      realtimeBootstrap.documentRevisionReloadCount = documentRevisionReloadCount;
      document.body.dataset.documentRevision = documentRevision === null
        ? ''
        : String(documentRevision);
      document.body.dataset.documentRevisionReloadCount = String(documentRevisionReloadCount);
    };
    const reloadForDocumentRevision = (nextRevision, source, options = {}) => {
      if (documentRevisionReloadStarted) return true;
      const normalized = normalizeDocumentRevision(nextRevision);
      const clearCursor = options.clearCursor === true;
      if (!clearCursor && normalized === null) return false;
      documentRevisionReloadStarted = true;
      invalidateOfflineRealtimeCheckpointPersistence();
      const offlineBootstrapInvalidation = invalidateOfflineBootstrap(doc.id);
      const reportedRevision = normalizeDocumentRevision(options.reportedRevision) ?? normalized;
      if (clearCursor) {
        clearDocumentRevisionCursor(doc.id);
        documentRevision = null;
      } else {
        documentRevision = normalized;
        writeDocumentRevisionCursor(doc.id, normalized);
      }
      documentRevisionReloadCount = incrementDocumentRevisionReloadCount(doc.id);
      publishDocumentRevision();
      userClosed = true;
      reconnectAllowed = false;
      sessionCanEdit = false;
      mutationQueue.length = 0;
      teardownPipeline();
      setConnectionState(REALTIME_STATES.DISCONNECTED);
      markRealtimeBootstrap('document-revision-changed', {
        documentRevision,
        revisionSource: String(source || 'unknown'),
      });
      try {
        window.dispatchEvent(new CustomEvent('figma:document-revision-invalidated', {
          detail: {
            documentId: doc.id,
            reason: 'document-revision-changed',
            revision: reportedRevision,
            source: String(source || 'unknown'),
          },
        }));
      } catch (_err) { /* viewer recovery cleanup is best effort */ }

      let reloadScheduled = false;
      const reload = () => {
        if (reloadScheduled) return;
        reloadScheduled = true;
        window.setTimeout(() => window.location.reload(), 0);
      };
      let quarantine = Promise.resolve({ quarantined: 0 });
      if (realtimeOutbox?.pendingCount > 0) {
        quarantine = realtimeOutbox.quarantine({
          reason: 'document-revision-changed',
          revision: reportedRevision,
          source: String(source || 'unknown'),
        }).then((result) => {
          outboxSnapshot = realtimeOutbox.snapshot();
          publishOfflineChanges(outboxSnapshot);
          return result;
        });
      }
      void Promise.all([quarantine, offlineBootstrapInvalidation]).then(([result]) => {
        window.dispatchEvent(new CustomEvent('figma:offline-conflict', {
          detail: {
            documentId: doc.id,
            reason: 'document-revision-changed',
            revision: reportedRevision,
            source: String(source || 'unknown'),
            quarantined: Number(result?.quarantined) || 0,
          },
        }));
      }).catch((error) => {
        console.warn('viewer-loader: offline revision quarantine failed', error);
        try {
          window.dispatchEvent(new CustomEvent('figma:offline-conflict', {
            detail: {
              documentId: doc.id,
              reason: 'document-revision-changed',
              revision: reportedRevision,
              source: String(source || 'unknown'),
              quarantineFailed: true,
              message: String(error?.message || error),
            },
          }));
        } catch (_err) { /* diagnostics only */ }
      }).finally(reload);
      // A broken IndexedDB implementation must not keep a stale Y.Doc visible
      // indefinitely. The quarantine remains best-effort after this deadline.
      window.setTimeout(reload, 1500);
      return true;
    };
    const observeDocumentRevision = (candidate, source) => {
      const normalized = normalizeDocumentRevision(candidate);
      if (normalized === null) return false;
      if (documentRevision === null) {
        documentRevision = normalized;
        writeDocumentRevisionCursor(doc.id, normalized);
        publishDocumentRevision();
        return false;
      }
      if (documentRevision === normalized) return false;
      return reloadForDocumentRevision(normalized, source);
    };
    publishDocumentRevision();

    const hardCloseRevokedDocument = (mint) => {
      if (accessRevocationClosing) return;
      accessRevocationClosing = true;
      invalidateOfflineRealtimeCheckpointPersistence();
      const offlineBootstrapInvalidation = invalidateOfflineBootstrap(doc.id);
      userClosed = true;
      reconnectAllowed = false;
      sessionCanEdit = false;
      mutationQueue.length = 0;
      teardownPipeline();
      sessionAccess = applyViewerSessionAccess({
        ...sessionAccess,
        mode: 'view',
        role: 'viewer',
        reason: 'access_revoked',
      });
      setConnectionState(REALTIME_STATES.DISCONNECTED);

      // Cover the decoded document immediately. Reloading below destroys the
      // old JS heap and canvas resources; this guard prevents even a single
      // stale frame from remaining visible while IndexedDB quarantine settles.
      let guard = document.getElementById('document-access-revoked-guard');
      if (!guard) {
        guard = document.createElement('div');
        guard.id = 'document-access-revoked-guard';
        guard.setAttribute('role', 'alert');
        guard.setAttribute('aria-live', 'assertive');
        guard.textContent = isPublicShareMode()
          ? 'This public link is no longer active.'
          : 'You no longer have access to this file.';
        Object.assign(guard.style, {
          position: 'fixed',
          inset: '0',
          zIndex: '2147483647',
          display: 'grid',
          placeItems: 'center',
          background: 'var(--ui-surface, #1e1e1e)',
          color: 'var(--ui-text, #ffffff)',
          font: '500 13px/20px Inter, sans-serif',
        });
        document.body.appendChild(guard);
      }
      document.body.dataset.documentAccessRevoked = 'true';
      try {
        window.dispatchEvent(new CustomEvent('figma:document-access-revoked', {
          detail: {
            documentId: doc.id,
            status: Number(mint?.status) || 0,
          },
        }));
      } catch (_err) { /* diagnostics only */ }

      let reloadStarted = false;
      const reloadWithoutStaleDocument = () => {
        if (reloadStarted) return;
        reloadStarted = true;
        if (isPublicShareMode()) {
          expirePublicShareSession();
        } else {
          window.location.reload();
        }
      };
      let quarantine = Promise.resolve(null);
      if (realtimeOutbox?.pendingCount > 0) {
        quarantine = realtimeOutbox.quarantine({
          reason: 'access-revoked',
          memberEvent: lastMemberEvent,
          docAccessEvent: lastDocAccessEvent,
        }).then((result) => {
          outboxSnapshot = realtimeOutbox.snapshot();
          publishOfflineChanges(outboxSnapshot);
          window.dispatchEvent(new CustomEvent('figma:offline-conflict', {
            detail: {
              documentId: doc.id,
              reason: 'access-revoked',
              quarantined: Number(result?.quarantined) || 0,
            },
          }));
          return result;
        }).catch((error) => {
          console.warn('viewer-loader: revoked-access quarantine failed', error);
          return null;
        });
      }
      void Promise.allSettled([
        quarantine,
        offlineBootstrapInvalidation,
      ]).finally(reloadWithoutStaleDocument);
      // IndexedDB should settle promptly, but access revocation must never be
      // held open indefinitely by a broken storage implementation.
      window.setTimeout(reloadWithoutStaleDocument, 1500);
    };

    // Access can disappear in the narrow interval between the document
    // metadata fetch and the first realtime-session mint. Treat that race the
    // same as a later live revocation instead of leaving a static decoded copy.
    const isAccessLossStatus = (mint) => (
      mint?.status === 403
      || mint?.status === 404
      || (isPublicShareMode() && mint?.status === 401)
    );
    if (!sessionResult.ok && isAccessLossStatus(sessionResult)) {
      hardCloseRevokedDocument(sessionResult);
      return false;
    }

    const scheduleReconnect = (reason, options = {}) => {
      if (userClosed) return;
      if (!reconnectAllowed) return;
      if (reconnectTimer) return; // already scheduled
      if (reconnectMintInFlight) {
        reconnectAfterMintReason = String(reason || 'reconnect-requested');
        reconnectAfterMintImmediate = reconnectAfterMintImmediate
          || options.immediate === true;
        return;
      }
      teardownPipeline();
      reconnectAttempt += 1;
      reconnectAttemptsTotal += 1;
      const delay = options.immediate === true
        ? 0
        : Math.min(
            Math.pow(2, Math.min(reconnectAttempt, 15)) * 1000,
            RECONNECT_MAX_BACKOFF_MS,
          );
      console.info(`viewer-loader: realtime reconnect #${reconnectAttempt} in ${delay}ms (${reason})`);
      setConnectionState(REALTIME_STATES.RECONNECTING);
      reconnectTimer = window.setTimeout(async () => {
        reconnectTimer = null;
        reconnectMintInFlight = true;
        let mint;
        try {
          mint = await mintRealtimeSession(doc);
        } catch (error) {
          mint = {
            ok: false,
            status: 0,
            info: { action: 'retry' },
            error,
          };
        } finally {
          reconnectMintInFlight = false;
        }
        if (reconnectAfterMintReason) {
          const queuedReason = reconnectAfterMintReason;
          const queuedImmediate = reconnectAfterMintImmediate;
          reconnectAfterMintReason = '';
          reconnectAfterMintImmediate = false;
          // The request may have crossed an authorization epoch. Discard its
          // result and mint once more instead of ever building two pipelines.
          scheduleReconnect(queuedReason, { immediate: queuedImmediate });
          return;
        }
        if (!mint.ok) {
          if (isAccessLossStatus(mint)) {
            hardCloseRevokedDocument(mint);
            return;
          }
          // Authentication/plan failures are terminal — don't keep hammering.
          if (mint.info && (mint.info.action === 'login' || mint.info.action === 'plan')) {
            reconnectAllowed = false;
            sessionCanEdit = false;
            mutationQueue.length = 0;
            sessionAccess = applyViewerSessionAccess({
              ...sessionAccess,
              mode: 'view',
              role: 'viewer',
              reason: mint.status === 403 ? 'permission' : 'session_unavailable',
            });
            setConnectionState(REALTIME_STATES.DISCONNECTED);
            return;
          }
          // 5xx / network — schedule the next attempt.
          scheduleReconnect('mint-failed');
          return;
        }
        if (observeDocumentRevision(mint.session?.document_revision, 'session-reconnect')) {
          return;
        }
        session = mint.session;
        reconnectAllowed = true;
        if (session?.role) {
          sessionAccess = applyViewerSessionAccess({
            ...sessionAccess,
            role: session.role,
            mode: roleCanEdit(normalizeDocumentRole(session.role)) ? 'edit' : 'view',
            reason: '',
          });
          sessionCanEdit = sessionAccess.canEdit === true;
        }
        buildPipeline();
      }, delay);
    };

    const failClosedPermissionRefresh = (reason) => {
      permissionRefreshesTotal += 1;
      sessionCanEdit = false;
      mutationQueue.length = 0;
      sessionAccess = applyViewerSessionAccess({
        ...sessionAccess,
        mode: 'view',
        reason: 'permission_refresh',
      });
      reconnectAllowed = true;
      setConnectionState(REALTIME_STATES.RECONNECTING);
      pendingPermissionRefreshReason = String(reason || 'permission-change');
      if (permissionRefreshTimer) window.clearTimeout(permissionRefreshTimer);
      permissionRefreshTimer = window.setTimeout(() => {
        permissionRefreshTimer = null;
        const refreshReason = pendingPermissionRefreshReason;
        pendingPermissionRefreshReason = '';
        scheduleReconnect(refreshReason, { immediate: true });
      }, PERMISSION_REFRESH_DEBOUNCE_MS);
    };

    const resumeRealtimeAfterOnline = (upgradedYjs = false) => {
      if (userClosed) return;
      if (!reconnectAllowed) return;
      if (upgradedYjs) {
        reconnectAttempt = 0;
        scheduleReconnect('yjs-online-upgrade', { immediate: true });
        return;
      }
      if (currentSync?.state === 'ready') {
        void flushRealtimeOutbox();
        return;
      }
      reconnectAttempt = 0;
      if (!reconnectTimer) scheduleReconnect('browser-online');
    };
    const startYjsRetryLoop = () => {
      if (yjsRetryLoopActive || hasYjs || userClosed || navigator.onLine === false) return;
      yjsRetryLoopActive = true;
      let attempt = 0;
      const retry = async () => {
        if (hasYjs || userClosed || navigator.onLine === false) {
          yjsRetryLoopActive = false;
          return;
        }
        attempt += 1;
        const upgraded = await ensureYjsRuntime(`online-retry-${attempt}`);
        if (upgraded || hasYjs) {
          yjsRetryLoopActive = false;
          resumeRealtimeAfterOnline(upgraded);
          return;
        }
        window.setTimeout(retry, Math.min(500 * (2 ** Math.min(attempt, 5)), 10_000));
      };
      window.setTimeout(retry, 500);
    };
    const handleBrowserOnline = () => {
      publishOfflineChanges();
      if (!hasYjs) {
        void ensureYjsRuntime('browser-online').then((upgraded) => {
          resumeRealtimeAfterOnline(upgraded);
          if (!upgraded && !hasYjs) startYjsRetryLoop();
        });
        return;
      }
      resumeRealtimeAfterOnline(false);
    };
    const handleBrowserOffline = () => {
      if (!userClosed) {
        // navigator.offline can arrive before the browser emits a WebSocket
        // close. Do not leave a nominally "ready" sync holding an outbox
        // flush open on an ACK that can never arrive; tear it down now so the
        // next online event always mints a fresh session and replays safely.
        teardownPipeline();
        setConnectionState(REALTIME_STATES.RECONNECTING);
      }
      publishOfflineChanges();
    };
    window.addEventListener('online', handleBrowserOnline);
    window.addEventListener('offline', handleBrowserOffline);
    // An offline reload can come back online while this collaboration
    // bootstrap is still waiting on its initial (doomed) module import. In
    // that ordering the browser's `online` event fires before these handlers
    // exist. Reconcile the current state immediately so the tab cannot settle
    // into a presence-only connection until another network transition.
    if (!hasYjs && navigator.onLine !== false) startYjsRetryLoop();

    function buildPipeline() {
      connectStartedAt = Date.now();
      const client = new RealtimeClient({
        fetchAuth: async () => ({
          wsUrl: session.ws_url,
          token: session.token,
        }),
        // The viewer owns session re-minting + backoff in
        // scheduleReconnect(). Disable RealtimeClient's transport-only
        // retry loop so a closed socket cannot leave a stale client
        // reconnecting beside the freshly minted pipeline.
        autoReconnect: false,
        // Forward close events into our outer reconnect logic.
        // Unexpected closes schedule a reconnect; user-initiated
        // closes (page unload) skip it via `userClosed`.
        onClose: (info) => {
          if (tearingDown) return;
          if (info && info.reason === 'client_disconnect') return;
          console.warn(
            'viewer-loader: realtime socket closed',
            `code=${Number(info?.code) || 0}`,
            `reason=${String(info?.reason || '') || 'none'}`,
            `clean=${info?.wasClean === true}`,
          );
          if (currentSync && currentSync.state === 'ready') {
            // Was healthy a moment ago — reset to connecting before
            // we kick the reconnect schedule.
            setConnectionState(REALTIME_STATES.RECONNECTING);
          }
          scheduleReconnect('ws-close');
        },
      });
      // Instrument `client.send` so every outbound WS frame
      // (AUTH, OPEN_DOC, ping, sync-update, awareness) is counted
      // toward bytesSent/framesSent. We wrap the bound method so
      // we don't disturb the original prototype contract.
      const originalSend = client.send.bind(client);
      client.send = (bytes) => {
        recordOutbound(bytes);
        return originalSend(bytes);
      };
      currentClient = client;

      const sync = new RealtimeSync({
        client,
        docId: doc.id,
        page: 'page-1',
        onFrame: (_frame, bytes) => {
          lastInboundAt = Date.now();
          recordInbound(bytes);
        },
        applyUpdate: (bytes) => {
          if (!hasYjs) return;
          try {
            Y.applyUpdateV2(ydoc, bytes, 'remote');
          } catch (err) {
            console.warn('viewer-loader: applyUpdateV2 failed', err);
          }
        },
        getStateVector: () => {
          if (!hasYjs) return new Uint8Array(0);
          try {
            return Y.encodeStateVectorV2 ? Y.encodeStateVectorV2(ydoc) : Y.encodeStateVector(ydoc);
          } catch (err) {
            console.warn('viewer-loader: encodeStateVector failed', err);
            return new Uint8Array(0);
          }
        },
        onSessionStatus: (status) => {
          if (observeDocumentRevision(status.documentRevision, 'open-doc')) {
            return;
          }
          sessionAccess = applyViewerSessionAccess({ ...sessionAccess, ...status });
          sessionCanEdit = sessionAccess.canEdit === true;
          if (window.FigmaViewerRealtime) {
            window.FigmaViewerRealtime.sessionAccess = sessionAccess;
            window.FigmaViewerRealtime.canEdit = () => sessionCanEdit;
          }
          if (!sessionCanEdit) {
            mutationQueue.length = 0;
          }
          if (sessionAccess.mode === 'static') {
            reconnectAllowed = false;
            clearTimers();
            setConnectionState(REALTIME_STATES.DISCONNECTED);
          }
        },
        onReady: () => {
          console.info('viewer-loader: realtime ready' + (hasYjs ? ' (with Y.Doc)' : ' (presence-only)'));
          reconnectAttempt = 0;
          lastInboundAt = Date.now();
          setConnectionState(REALTIME_STATES.CONNECTED);
          startHeartbeat();
          if (sessionCanEdit) {
            drainMutationQueue();
            void flushRealtimeOutbox();
          }
          window.setTimeout(() => {
            if (tearingDown || currentSync !== sync || sync.state !== 'ready') return;
            sendAwarenessFrame();
            // Comment events are transient. Refresh after every successful
            // reconnect so edits/reactions made while this tab was offline
            // cannot leave the sidebar or canvas pins stale.
            void window.FigmaViewerComments?.refresh?.();
          }, 0);
          // M14.7 — broadcast a one-shot "realtime is ready" signal so
          // the viewer (loaded synchronously, while realtime is still
          // negotiating) can flip its mutation chokepoints from
          // local-only to Y.Map-mirroring once we know peers can hear
          // us. Late listeners can also poll `window.FigmaViewerRealtime.isReady()`.
          try {
            window.dispatchEvent(new CustomEvent('figma:realtime-ready', {
              detail: { documentId: doc.id },
            }));
          } catch (_err) { /* swallow */ }
          settleInitialRealtimeReveal(true, 'ready');
        },
        onError: (err) => console.warn('viewer-loader: realtime error', err),
        onAwareness: (bytes) => {
          recordAwarenessReceived();
          try {
            const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
            const parsed = JSON.parse(text);
            if (parsed && parsed.from && parsed.from !== myUserId) {
              lastAwarenessPayloadByUser.set(String(parsed.from), {
                receivedAt: Date.now(),
                presenceSessionId: String(parsed.presence_session_id || ''),
                inCanvas: parsed.inCanvas === true,
                leaving: parsed.leaving === true,
                pageId: parsed.pageId || null,
                worldX: Number.isFinite(Number(parsed.worldX)) ? Number(parsed.worldX) : null,
                worldY: Number.isFinite(Number(parsed.worldY)) ? Number(parsed.worldY) : null,
                cursorVisible: parsed.cursor_visible !== false,
                cursorChat: parsed.cursor_chat || null,
              });
              if (parsed.spotlightAck && parsed.spotlightAck.target === myUserId) {
                if (spotlightActive) {
                  if (parsed.spotlightAck.active === false) {
                    spotlightFollowers.delete(parsed.from);
                  } else {
                    spotlightFollowers.set(parsed.from, {
                      name: parsed.name || '',
                      receivedAt: Date.now(),
                    });
                  }
                  if (window.FigmaViewerRealtime) {
                    window.FigmaViewerRealtime.spotlightFollowers = Array.from(spotlightFollowers.values());
                  }
                  window.dispatchEvent(new CustomEvent('figma:spotlight-followers-changed', {
                    detail: {
                      followers: Array.from(spotlightFollowers.entries()).map(([userId, entry]) => ({
                        user_id: userId,
                        display_name: entry.name || '',
                      })),
                    },
                  }));
                }
                return;
              }
              if (parsed.spotlightRequest && parsed.spotlightRequest.target === myUserId) {
                setIncomingSpotlightRequest(parsed);
                return;
              }
              if (parsed.spotlightRequestResponse && parsed.spotlightRequestResponse.target === myUserId) {
                try {
                  window.dispatchEvent(new CustomEvent('figma:spotlight-request-response', {
                    detail: {
                      userId: parsed.from,
                      displayName: parsed.name || '',
                      accepted: parsed.spotlightRequestResponse.accepted === true,
                    },
                  }));
                } catch (_err) { /* swallow */ }
                return;
              }
              if (parsed.leaving === true) {
                const acceptLeave = window.FigmaPresenceRoster?.shouldAcceptPresenceLeave
                  ? window.FigmaPresenceRoster.shouldAcceptPresenceLeave(awarenessActivity, parsed)
                  : true;
                if (!acceptLeave) {
                  // A newer connection generation for this participant has
                  // already announced itself. Ignore the old socket's late
                  // unload frame instead of flickering the peer out of view.
                  return;
                }
                awarenessActivity.delete(parsed.from);
                peerSpotlightActivity.delete(parsed.from);
                if (peerTyping.delete(parsed.from)) {
                  publishTypingPeers();
                }
                if (spotlightFollowers.delete(parsed.from)) {
                  if (window.FigmaViewerRealtime) {
                    window.FigmaViewerRealtime.spotlightFollowers = Array.from(spotlightFollowers.values());
                  }
                  window.dispatchEvent(new CustomEvent('figma:spotlight-followers-changed', {
                    detail: {
                      followers: Array.from(spotlightFollowers.entries()).map(([userId, entry]) => ({
                        user_id: userId,
                        display_name: entry.name || '',
                      })),
                    },
                  }));
                }
                handlePeerSpotlightStopped(parsed.from);
                if (observedUserId === parsed.from && followingSpotlightUserId !== parsed.from) {
                  setObservedUserInternal(null, { announce: false });
                } else {
                  publishViewers();
                }
                remoteSelectionOverlay?.remove?.(parsed.from);
                paintCursor(overlay, cursors, parsed);
                return;
              }
              const wasSpotlighting = peerSpotlightActivity.has(parsed.from);
              if (parsed.spotlight === true) {
                peerSpotlightActivity.set(parsed.from, {
                  name: parsed.name || '',
                  color: parsed.color || null,
                  lastUpdate: Date.now(),
                  payload: parsed,
                });
                if (!wasSpotlighting) {
                  const presenter = {
                    user_id: parsed.from,
                    display_name: parsed.name || 'Guest',
                    color: parsed.color || colorForUserId(parsed.from),
                  };
                  if (observedUserId === parsed.from) {
                    acceptSpotlightPresenter(presenter);
                  } else if (spotlightInviteController) {
                    spotlightInviteController.start(presenter);
                  } else {
                    window.setTimeout(() => acceptSpotlightPresenter(presenter), 5000);
                  }
                }
              } else {
                peerSpotlightActivity.delete(parsed.from);
                if (wasSpotlighting) {
                  handlePeerSpotlightStopped(parsed.from);
                }
              }
              remoteSelectionOverlay?.paint?.(parsed);
              paintCursor(overlay, cursors, parsed);
              // Mark the peer as "currently active" for the
              // presence-avatars pill. Activity decays after
              // ACTIVE_WINDOW_MS via the merge step.
              awarenessActivity.set(parsed.from, {
                name: parsed.name || '',
                color: parsed.color || null,
                presenceSessionId: String(parsed.presence_session_id || ''),
                lastUpdate: Date.now(),
              });
              publishViewers();

              // ── Typing indicator: capture/clear peer state ──
              // Presence of `typing` (truthy) = peer is composing;
              // absence = peer is not (or just cleared). We treat
              // missing/null/falsy as "stop typing" so the same
              // pipe both starts and stops a peer's indicator.
              const peerTypingChangedBefore = peerTyping.has(parsed.from);
              if (parsed.typing && parsed.typing.document_id) {
                peerTyping.set(parsed.from, {
                  name: parsed.name || '',
                  document_id: parsed.typing.document_id,
                  comment_id: parsed.typing.comment_id || null,
                  started_at: parsed.typing.started_at || Date.now(),
                  receivedAt: Date.now(),
                });
                publishTypingPeers();
              } else if (peerTypingChangedBefore) {
                peerTyping.delete(parsed.from);
                publishTypingPeers();
              }
            }
          } catch (_err) { /* malformed peer payload; drop */ }
        },
        // M14.x — server pushes a CommentEvent frame whenever a peer
        // creates/updates/deletes a comment. We decode the JSON
        // payload and fire a window event so the comments panel
        // (mounted separately) can refresh.
        onCommentEvent: (bytes) => {
          try {
            const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
            const payload = JSON.parse(text);
            if (String(payload?.document_id || '') !== String(doc.id)) return;
            if (!shouldProcessRealtimeEvent(payload)) return;
            window.dispatchEvent(
              new CustomEvent('figma:comment-event', { detail: payload }),
            );
          } catch (_err) { /* malformed; drop */ }
        },
        // Workspace membership changes are authorization invalidations, not
        // merely member-list refresh hints. Fail closed synchronously, then
        // re-mint through the API so an explicit per-document ACL can be
        // resolved correctly instead of guessing from the workspace role.
        onMemberEvent: (bytes, frameWorkspaceId) => {
          try {
            const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
            const payload = JSON.parse(text);
            const payloadWorkspaceId = String(payload?.workspace_id || '');
            const expectedWorkspaceId = String(session?.workspace_id || doc.workspace_id || '');
            if (!payloadWorkspaceId
              || payloadWorkspaceId !== String(frameWorkspaceId || '')
              || payloadWorkspaceId !== expectedWorkspaceId) {
              return;
            }
            if (!shouldProcessRealtimeEvent(payload)) return;
            lastMemberEvent = { ...payload, received_at: new Date().toISOString() };
            if (window.FigmaViewerRealtime) {
              window.FigmaViewerRealtime.lastMemberEvent = lastMemberEvent;
            }
            window.dispatchEvent(
              new CustomEvent('figma:member-event', { detail: payload }),
            );
            if (String(payload.user_id || '') !== myAuthorizationId) return;

            failClosedPermissionRefresh('member-permission-change');
          } catch (_err) { /* malformed; drop */ }
        },
        // RealtimeSync cannot safely reconnect with its current JWT after a
        // MIGRATE. Route every migration through the viewer's session mint.
        onMigrate: () => {
          window.setTimeout(() => {
            // Access invalidations enqueue MIGRATE immediately after their
            // typed event. That event already fail-closed local writes and
            // owns the coalesced refresh; bypassing it here would recreate a
            // transient ready state between precise and fallback events.
            if (permissionRefreshTimer) return;
            scheduleReconnect('server-migrate', { immediate: true });
          }, 0);
        },
        // Document history/lifecycle events need no explicit subscription;
        // OPEN_DOC registers this connection with the room. Revision-changing
        // events fence the old Y.Doc before a reload so stale peer state can
        // never be merged back over a restore/update/merge.
        onDocEvent: (bytes) => {
          try {
            const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
            const payload = JSON.parse(text);
            const payloadDocId = String(payload?.document_id || '');
            if (!payloadDocId || payloadDocId !== String(doc.id)) return;
            if (payload?.kind === 'cursor_visibility') {
              applyCursorVisibilityControl(payload);
              return;
            }
            const isAccessEvent = payload
              && (payload.kind === 'access_changed' || payload.kind === 'access_removed');
            if (isAccessEvent) {
              const payloadWorkspaceId = String(payload.workspace_id || '');
              const expectedWorkspaceId = String(session?.workspace_id || doc.workspace_id || '');
              if (!payloadWorkspaceId
                || payloadWorkspaceId !== expectedWorkspaceId) {
                return;
              }
            }
            if (!shouldProcessRealtimeEvent(payload)) return;
            window.dispatchEvent(
              new CustomEvent('figma:doc-event', { detail: payload }),
            );
            if (isAccessEvent) {
              lastDocAccessEvent = { ...payload, received_at: new Date().toISOString() };
              if (window.FigmaViewerRealtime) {
                window.FigmaViewerRealtime.lastDocAccessEvent = lastDocAccessEvent;
              }
              if (String(payload.user_id || '') === myAuthorizationId) {
                failClosedPermissionRefresh('document-permission-change');
              }
              return;
            }
            if (payload && payload.reload_required === true) {
              // `payload.revision` is the content/snapshot revision, not the
              // collaboration cursor. Clear the cursor so the reloaded page
              // seeds from fresh metadata; a missed event is instead caught
              // by the monotonic session/OPEN_DOC observations.
              reloadForDocumentRevision(null, 'doc-event', {
                clearCursor: true,
                reportedRevision: payload.revision,
              });
            }
          } catch (_err) { /* malformed; drop */ }
        },
      });
      currentSync = sync;
      sync.start();
    }

    // M14.6: forward local Y.Doc edits to the realtime sync. The
    // `update` event fires with v2 bytes; `origin === 'remote'`
    // tags updates we received from peers (set in applyUpdate
    // above) so we don't echo them back out.
    //
    // M14.7 — install the public realtime surface BEFORE
    // `buildPipeline()` so any synchronous-ish `onReady` callback
    // observes a populated `window.FigmaViewerRealtime`.
    let yjsUpdateForwarderAttached = false;
    let activeYjsMutationMetadata = null;
    const publishYjsRealtimeSurface = () => {
      if (!hasYjs || !ydoc) return false;
      if (!yjsUpdateForwarderAttached) {
        ydoc.on('updateV2', (update, origin) => {
        // Persist the materialized CRDT state for both local and remote
        // updates. The outbox below remains responsible only for transport
        // intent and may delete its entry as soon as the server ACKs it.
        scheduleOfflineRealtimeCheckpoint();
        if (
          origin === 'remote'
          || origin === OUTBOX_RESTORE_ORIGIN
          || origin === OFFLINE_CHECKPOINT_RESTORE_ORIGIN
        ) return;
        if (!sessionCanEdit) return;
        const mutationToken = activeYjsMutationMetadata?.mutationToken == null
          ? null
          : String(activeYjsMutationMetadata.mutationToken);
        if (realtimeOutbox) {
          outboxPersistenceWrites += 1;
          void realtimeOutbox.enqueue(update, {
            origin: origin == null ? null : String(origin),
            mutationToken,
          }).then(() => {
            outboxSnapshot = realtimeOutbox.snapshot();
            publishOfflineChanges(outboxSnapshot);
            return flushRealtimeOutbox();
          }).catch((error) => {
            outboxLastError = error instanceof Error ? error : new Error(String(error));
            console.warn('viewer-loader: could not preserve local realtime update', outboxLastError);
            publishOfflineChanges({
              state: 'error',
              lastError: outboxLastError.message,
            });
          }).finally(() => {
            outboxPersistenceWrites = Math.max(0, outboxPersistenceWrites - 1);
          });
          return;
        }
        const sync = currentSync;
        if (!sync || sync.state !== 'ready') {
          console.warn(
            `viewer-loader: realtime not ready (state=${sync ? sync.state : 'none'}, connection=${connectionState}); ` +
            'durable outbox unavailable; update remains local only',
          );
          return;
        }
        try {
          sync.sendUpdate(update).catch((error) => {
            console.warn('viewer-loader: sendUpdate ACK failed', error);
          });
        } catch (err) {
          console.warn('viewer-loader: sendUpdate failed', err);
        }
        });
        yjsUpdateForwarderAttached = true;
      }
      // Keep raw CRDT internals available to local audit tooling only.
      if (typeof __FIGMIG_PRODUCTION__ === 'undefined' || __FIGMIG_PRODUCTION__ !== true) {
        window.__viewerYDoc = ydoc;
        window.__viewerYText = ytext;
        window.__viewerYNodes = ynodes;
        window.__viewerYMeta = ymeta;
        window.__viewerYPages = ypages;
        window.__viewerYVariableCollections = yvariableCollections;
        window.__viewerYVariables = yvariables;
      }

      // M14.7 — public realtime surface for the in-page viewer
      // (index.html). The viewer routes its `syncNodeRecord` /
      // `commitFileTitleRename` chokepoints through these helpers
      // so every local mutation produces a Y.Map op, and a
      // observeDeep listener mirrors peer ops back into the local
      // node arrays. apiFetch is included so the viewer can PATCH
      // /v1/documents/{id} for filename persistence without
      // re-implementing the auth/refresh dance.
      //
      // M14.8 — connectionState + a non-Yjs queueMutation() escape
      // hatch are exposed here so plain (non-Y.Doc) callers can
      // park imperative side-effects (toolbar commands, etc.)
      // until the link is back. queueMutation is documented as
      // best-effort: the caller's writer should be idempotent.
      const existingRuntime = window.FigmaViewerRealtime || {};
      window.FigmaViewerRealtime = {
        ...existingRuntime,
        documentId: doc.id,
        documentRevision,
        documentRevisionReloadCount,
        isReady: () => !!currentSync && currentSync.state === 'ready',
        connectionState,
        sessionAccess,
        canEdit: () => sessionCanEdit,
        viewers: buildMergedViewers(),
        offlineChanges: outboxSnapshot,
        offlineStateRestored: offlineCheckpointRestored || outboxRestoredCount > 0,
        offlineCheckpointRestored,
        offlineCheckpointRestoredAt,
        spotlightFollowers: Array.isArray(existingRuntime.spotlightFollowers)
          ? existingRuntime.spotlightFollowers
          : [],
        // Typing-indicator data pipe — real setters are bolted on
        // after the cursor/awareness wiring below finishes.
        typingPeers: Array.isArray(existingRuntime.typingPeers)
          ? existingRuntime.typingPeers
          : [],
        remoteSelections: Array.isArray(existingRuntime.remoteSelections)
          ? existingRuntime.remoteSelections
          : [],
        cursorVisibilityByUser,
        cursorVisibility: { ...localCursorVisibility },
        cursorLimit: window.FigmaViewerCursorLimit || existingRuntime.cursorLimit || null,
        cursorChat: existingRuntime.cursorChat || null,
        ackSpotlightFollow: existingRuntime.ackSpotlightFollow || (() => {}),
        setTyping: existingRuntime.setTyping || (() => {}),
        clearTyping: existingRuntime.clearTyping || (() => {}),
        openCursorChat: existingRuntime.openCursorChat || (() => false),
        closeCursorChat: existingRuntime.closeCursorChat || (() => false),
        // Shared deterministic palette so the presence-avatar
        // renderer in index.html paints chips in the same color
        // the cursor uses.
        colorForUserId,
        nodes: ynodes,
        meta: ymeta,
        pages: ypages,
        variableCollections: yvariableCollections,
        variables: yvariables,
        doc: ydoc,
        // Wrap a writer in a Yjs transaction tagged 'local' so the
        // updateV2 listener above forwards it to peers. Callers
        // pass the mutator + an origin tag (default 'viewer') that
        // the observeDeep listener uses to skip self-echoes.
        transact(writer, originTag = 'viewer', mutationMetadata = null) {
          if (typeof writer !== 'function') return;
          if (!sessionCanEdit) return false;
          const previousMutationMetadata = activeYjsMutationMetadata;
          activeYjsMutationMetadata = mutationMetadata && typeof mutationMetadata === 'object'
            ? { ...mutationMetadata }
            : null;
          try {
            ydoc.transact(writer, originTag);
          } finally {
            activeYjsMutationMetadata = previousMutationMetadata;
          }
          return true;
        },
        // Pre-edit guard surface for callers that aren't already
        // routing through the updateV2 path (e.g. legacy mutators
        // that just patch local DOM + fire fetch). They check
        // `connectionState` and call `queueMutation` when it isn't
        // `connected`; the queue replays on the next CONNECTED
        // transition.
        queueMutation(writer, label = 'unnamed') {
          if (typeof writer !== 'function') return;
          if (!sessionCanEdit) return;
          console.warn(`viewer-loader: queueing mutation "${label}" (connection=${connectionState})`);
          queueMutation({ writer, label, queuedAt: Date.now() });
        },
        // M14.x — undo/redo, scoped to this client's edits via the
        // UndoManager built over nodes, metadata, pages, and variable
        // definitions. Returns
        // boolean so the keyboard handler can flash a "Nothing to
        // undo" hint when the stack is empty.
        undo: () => {
          if (!sessionCanEdit || !undoManager) return false;
          return !!undoManager.undo();
        },
        redo: () => {
          if (!sessionCanEdit || !undoManager) return false;
          return !!undoManager.redo();
        },
        canUndo: () => sessionCanEdit && !!undoManager && undoManager.undoStack.length > 0,
        canRedo: () => sessionCanEdit && !!undoManager && undoManager.redoStack.length > 0,
        flushOfflineChanges: () => flushRealtimeOutbox(),
        listOfflineConflicts: () => (
          realtimeOutbox ? realtimeOutbox.listConflicts() : Promise.resolve([])
        ),
        // Narrow production health surface used to prevent canonical export
        // jobs from racing writes that have not reached durable storage yet.
        syncHealth: () => ({
          offlinePendingCount: realtimeOutbox?.pendingCount || 0,
          offlinePersistenceWrites: outboxPersistenceWrites,
        }),
        // Diagnostics — handy in dev consoles and the agent harness.
        // The shape is intentionally additive: existing callers keep
        // every field they already inspected (connectionState,
        // reconnectAttempt, queueDepth, syncState, lastInboundAt,
        // undo/redoStackDepth). The newer fields surface health
        // signals (latency, throughput, watchdog hits) that future
        // ops dashboards can chart without re-instrumenting.
        ...(IS_PRODUCTION_BUILD ? {} : { _debug() {
          const now = Date.now();
          // Prune ring buffers at read time so a quiet period
          // is reflected immediately (otherwise the last value
          // would linger until the next send/receive event).
          pruneAwarenessBuffer(awarenessSentTimestamps, now);
          pruneAwarenessBuffer(awarenessReceivedTimestamps, now);
          const windowSec = AWARENESS_RATE_WINDOW_MS / 1000;
          const typingPeersList = (window.FigmaViewerRealtime
            && Array.isArray(window.FigmaViewerRealtime.typingPeers))
            ? window.FigmaViewerRealtime.typingPeers
            : [];
          return {
            // ── existing fields (do not remove) ───────────────
            connectionState,
            reconnectAttempt,
            queueDepth: mutationQueue.length,
            syncState: currentSync ? currentSync.state : null,
            lastInboundAt,
            undoStackDepth: undoManager ? undoManager.undoStack.length : 0,
            redoStackDepth: undoManager ? undoManager.redoStack.length : 0,
            // ── new diagnostic fields (M0 ops surface) ────────
            documentId: doc.id,
            documentRevision,
            documentRevisionReloadStarted,
            documentRevisionReloadCount,
            sessionMode: sessionAccess.mode,
            sessionRole: sessionAccess.role,
            sessionReason: sessionAccess.reason,
            sessionCanEdit,
            sessionParticipants: sessionAccess.participants,
            sessionEditors: sessionAccess.editors,
            queueLength: mutationQueue.length,
            offlinePendingCount: realtimeOutbox?.pendingCount || 0,
            offlineRestoredCount: outboxRestoredCount,
            offlineAckedCount: outboxAckedCount,
            offlinePersistenceWrites: outboxPersistenceWrites,
            offlineCheckpointRestored,
            offlineCheckpointRestoredAt,
            offlineCheckpointByteLength,
            offlineCheckpointPersistenceWrites,
            offlineCheckpointLastError: offlineCheckpointLastError?.message || null,
            offlineState: outboxSnapshot.state,
            offlineDurable: outboxSnapshot.durable === true,
            offlineLastError: outboxLastError
              ? outboxLastError.message
              : outboxSnapshot.lastError,
            reconnectAttemptsTotal,
            pongTimeoutsTotal,
            bytesSent,
            bytesReceived,
            framesSent,
            framesReceived,
            connectStartedAt,
            connectReadyAt,
            connectLatencyMs: (connectStartedAt && connectReadyAt)
              ? Math.max(0, connectReadyAt - connectStartedAt)
              : null,
            uptimeMs: firstConnectReadyAt
              ? Math.max(0, now - firstConnectReadyAt)
              : 0,
            // ── awareness-frame diagnostics ───────────────────
            awarenessSentTotal,
            awarenessReceivedTotal,
            awarenessSendRatePerSec: awarenessSentTimestamps.length / windowSec,
            awarenessReceiveRatePerSec: awarenessReceivedTimestamps.length / windowSec,
            presenceSessionId,
            lastCursor: { ...lastCursor },
            localCursorVisibility: { ...localCursorVisibility },
            lastAwarenessByUser: Object.fromEntries(lastAwarenessPayloadByUser),
            peerCount: Array.isArray(viewersList) ? viewersList.length : 0,
            typingPeerCount: typingPeersList.length,
            lastMemberEvent,
            lastDocAccessEvent,
            permissionRefreshesTotal,
            duplicateRealtimeEventsDroppedTotal,
            recentRealtimeEventIds: realtimeEventDeduper?.size || 0,
            accessRevocationClosing,
          };
        } }),
        apiFetch,
      };
      try {
        window.dispatchEvent(new CustomEvent('figma:realtime-available', {
          detail: { documentId: doc.id },
        }));
      } catch (_err) { /* swallow */ }
      publishOfflineChanges(outboxSnapshot);
      return true;
    };

    let yjsUpgradePromise = null;
    async function ensureYjsRuntime(reason = 'retry') {
      if (hasYjs && ydoc) return false;
      if (yjsUpgradePromise) return yjsUpgradePromise;

      yjsUpgradePromise = (async () => {
        markRealtimeBootstrap('retrying-yjs', { yjsRetryReason: reason });
        let loaded = null;
        const loader = window.FigmaYjsLoader;
        if (loader && typeof loader.ensureLoaded === 'function') {
          loaded = await loader.ensureLoaded({ reason });
        } else {
          try {
            loaded = await import('yjs');
            window.Y = loaded;
          } catch (error) {
            console.warn('viewer-loader: Yjs retry failed', error);
          }
        }
        if (!loaded || !initializeYjsDocumentRuntime()) {
          markRealtimeBootstrap('yjs-retry-failed', { hasYjs: false });
          return false;
        }

        await initializeRealtimeOutbox();
        publishYjsRealtimeSurface();
        markRealtimeBootstrap('yjs-upgraded', {
          hasYjs: true,
          yjsRetryReason: reason,
          outboxRestoredCount,
          outboxPendingCount: realtimeOutbox?.pendingCount || 0,
        });
        try {
          window.dispatchEvent(new CustomEvent('figma:yjs-upgraded', {
            detail: { documentId: doc.id, reason },
          }));
        } catch (_err) { /* swallow */ }
        return true;
      })().finally(() => {
        yjsUpgradePromise = null;
      });
      return yjsUpgradePromise;
    }

    const initialStateSurfacePublished = publishYjsRealtimeSurface();
    options.onInitialStateReady?.({
      available: initialStateSurfacePublished === true,
      reason: initialStateSurfacePublished ? 'available' : 'yjs-unavailable',
      offlineStateRestored: offlineCheckpointRestored || outboxRestoredCount > 0,
      offlineCheckpointRestored,
      outboxRestoredCount,
    });

    const initialRevisionReload = pendingInitialDocumentRevision !== null
      && reloadForDocumentRevision(
        pendingInitialDocumentRevision,
        'initial-session',
      );
    if (initialRevisionReload) {
      // Quarantine/reload is already in flight. Never let this stale baseline
      // open a subdocument or schedule a competing reconnect.
    } else if (session) {
      buildPipeline();
    } else if (initialSessionRetryable) {
      scheduleReconnect('initial-session-unavailable');
    } else {
      settleInitialRealtimeReveal(false, 'session-unavailable');
    }
    markRealtimeBootstrap('pipeline-started', {
      hasSession: !!session,
      initialRevisionReload,
      connectionState,
    });

    // Push our cursor on every mousemove. Prefer document/world
    // coordinates so peers see the pointer anchored to the same
    // canvas content even when their camera, zoom, rulers, or
    // browser size differ. Keep nx/ny for older peers during
    // rolling deploys.
    let lastSendAt = 0;
    let lastCursor = {
      clientX: null,
      clientY: null,
      nx: null,
      ny: null,
      worldX: null,
      worldY: null,
      pageId: null,
      inCanvas: false,
      leaving: false,
    };
    const CursorChatController = window.FigmaCursorChat?.CursorChatController;
    const localCursorChatView = window.FigmaCursorChat?.createLocalCursorChatView?.({
      document,
      overlay,
      color: colorForUserId(myUserId),
    }) || null;
    let localCursorChat = null;
    const localCursorChatController = CursorChatController
      ? new CursorChatController({
        messageIdleMs: window.FigmaCursorChat.CURSOR_CHAT_MESSAGE_IDLE_MS,
        modeIdleMs: window.FigmaCursorChat.CURSOR_CHAT_MODE_IDLE_MS,
        maxLength: window.FigmaCursorChat.CURSOR_CHAT_MAX_LENGTH,
        onChange: (snapshotValue, reason) => {
          localCursorChat = snapshotValue;
          if (
            snapshotValue
            && lastCursor.inCanvas === true
            && Number.isFinite(Number(lastCursor.clientX))
            && Number.isFinite(Number(lastCursor.clientY))
          ) {
            localCursorChatView?.setPosition(
              lastCursor.clientX,
              lastCursor.clientY,
              syncPresenceOverlayBounds(overlay),
              true,
            );
          }
          localCursorChatView?.render(snapshotValue, {
            focus: reason === 'opened' || reason === 'reopened',
            visible: lastCursor.inCanvas === true,
          });
          if (window.FigmaViewerRealtime) {
            window.FigmaViewerRealtime.cursorChat = snapshotValue;
          }
          try {
            window.dispatchEvent(new CustomEvent('figma:cursor-chat-changed', {
              detail: { cursorChat: snapshotValue, reason },
            }));
          } catch (_error) { /* optional diagnostics only */ }
          sendAwarenessFrame();
        },
      })
      : null;
    // Build + ship the awareness frame. Used by both the mousemove
    // throttle path and the typing setter (which needs to broadcast
    // a fresh frame even without a cursor move so peers see the
    // typing flag light up promptly).
    sendAwarenessFrame = () => {
      const frameStartedAt = performance.now();
      const sync = currentSync;
      if (!sync || sync.state !== 'ready') return;
      const now = Date.now();
      const payload = {
        from: myUserId,
        name: myDisplayName,
        nx: lastCursor.nx,
        ny: lastCursor.ny,
        worldX: Number.isFinite(lastCursor.worldX) ? lastCursor.worldX : null,
        worldY: Number.isFinite(lastCursor.worldY) ? lastCursor.worldY : null,
        pageId: lastCursor.pageId || null,
        // Deterministic per-user color — same value every session
        // so peers see a stable identity even after reload.
        color: colorForUserId(myUserId),
        role: sessionCanEdit ? normalizeDocumentRole(doc.your_role) : 'viewer',
        presence_session_id: presenceSessionId,
        spotlight: spotlightActive === true,
        cursor_visible: localCursorVisibility.visible !== false,
        cursor_observed: localCursorVisibility.observed === true,
        inCanvas: lastCursor.inCanvas === true,
        leaving: lastCursor.leaving === true,
        ts: now,
      };
      if (observedUserId) {
        payload.observed_user_id = observedUserId;
      }
      const payloadMs = performance.now() - frameStartedAt;
      const viewStartedAt = performance.now();
      const debug = window.FigmaViewerRuntime;
      const canvasRect = debug && typeof debug.getCanvasClientRect === 'function'
        ? debug.getCanvasClientRect()
        : null;
      const snapshot = debug && typeof debug.getStateSnapshot === 'function'
        ? debug.getStateSnapshot()
        : null;
      const viewCenter = canvasRect && debug && typeof debug.scenePointFromClient === 'function'
        ? debug.scenePointFromClient(
          canvasRect.left + (canvasRect.width * 0.5),
          canvasRect.top + (canvasRect.height * 0.5),
        )
        : null;
      if (
        Number.isFinite(Number(snapshot?.viewport?.scale))
        && Number.isFinite(Number(viewCenter?.worldX))
        && Number.isFinite(Number(viewCenter?.worldY))
      ) {
        payload.view = {
          pageId: snapshot?.pageId || null,
          scale: Number(snapshot.viewport.scale),
          centerWorldX: Number(viewCenter.worldX),
          centerWorldY: Number(viewCenter.worldY),
        };
      }
      const viewMs = performance.now() - viewStartedAt;
      const selectionStartedAt = performance.now();
      const selectionSnapshot = debug
        && typeof debug.getCollaborationSelectionSnapshot === 'function'
        ? debug.getCollaborationSelectionSnapshot()
        : null;
      const normalizedSelection = window.FigmaRemoteSelection?.normalizeRemoteSelection
        ? window.FigmaRemoteSelection.normalizeRemoteSelection(selectionSnapshot)
        : selectionSnapshot;
      if (normalizedSelection?.nodes?.length) {
        payload.selection = normalizedSelection;
      }
      const selectionMs = performance.now() - selectionStartedAt;
      // Public viewers (read-only) never broadcast their own typing
      // field — they can't comment, so there's nothing to signal.
      if (localTyping && !isPublicViewerMode()) {
        payload.typing = {
          document_id: localTyping.document_id,
          started_at: localTyping.started_at,
        };
        if (localTyping.comment_id) {
          payload.typing.comment_id = localTyping.comment_id;
        }
      }
      if (localCursorChat) {
        payload.cursor_chat = localCursorChat;
      }
      try {
        const encodeStartedAt = performance.now();
        const encodedPayload = new TextEncoder().encode(JSON.stringify(payload));
        const encodeMs = performance.now() - encodeStartedAt;
        const sendStartedAt = performance.now();
        sync.sendAwareness(encodedPayload);
        recordAwarenessSent();
        const sendMs = performance.now() - sendStartedAt;
        awarenessFrameLastAudit = {
          payloadBytes: encodedPayload.byteLength,
          payloadMs,
          viewMs,
          selectionMs,
          encodeMs,
          sendMs,
          totalMs: performance.now() - frameStartedAt,
          at: Date.now(),
        };
        if (awarenessPerformanceAuditEnabled) {
          document.documentElement.dataset.viewerAwarenessFrameAudit = JSON.stringify(awarenessFrameLastAudit);
        }
      } catch (_err) { /* not ready / disconnected — drop */ }
    };
    const send = (event) => {
      const now = Date.now();
      // ~30 Hz cap — server's coalescer enforces this server-side
      // too, but client-side throttling saves WS frames.
      if (now - lastSendAt < 33) return;
      lastSendAt = now;
      const debug = window.FigmaViewerRuntime;
      const canvasRect = debug && typeof debug.getCanvasClientRect === 'function'
        ? debug.getCanvasClientRect()
        : null;
      const insideCanvas = canvasRect
        ? event.clientX >= canvasRect.left
          && event.clientX <= canvasRect.right
          && event.clientY >= canvasRect.top
          && event.clientY <= canvasRect.bottom
        : true;
      const scenePoint = insideCanvas && debug && typeof debug.scenePointFromClient === 'function'
        ? debug.scenePointFromClient(event.clientX, event.clientY)
        : null;
      const snapshot = debug && typeof debug.getStateSnapshot === 'function'
        ? debug.getStateSnapshot()
        : null;
      lastCursor = {
        clientX: event.clientX,
        clientY: event.clientY,
        nx: event.clientX / Math.max(1, window.innerWidth),
        ny: event.clientY / Math.max(1, window.innerHeight),
        worldX: insideCanvas && Number.isFinite(scenePoint?.worldX) ? scenePoint.worldX : null,
        worldY: insideCanvas && Number.isFinite(scenePoint?.worldY) ? scenePoint.worldY : null,
        pageId: insideCanvas ? snapshot?.pageId || null : null,
        inCanvas: insideCanvas,
        leaving: false,
      };
      if (localCursorChatView && localCursorChatController?.isActive()) {
        const overlayRect = syncPresenceOverlayBounds(overlay);
        localCursorChatView.setPosition(
          event.clientX,
          event.clientY,
          overlayRect,
          insideCanvas,
        );
        localCursorChatView.render(localCursorChat, { visible: insideCanvas });
      }
      sendAwarenessFrame();
    };
    window.addEventListener('mousemove', send, { passive: true });
    const handleViewerSelectionChanged = () => sendAwarenessFrame();
    window.addEventListener('figma:viewer-selection-changed', handleViewerSelectionChanged);

    const cursorChatEditableTarget = (target) => {
      if (!target || typeof target.closest !== 'function') return false;
      return !!target.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]');
    };
    const handleCursorChatKeydown = (event) => {
      if (!localCursorChatController || event.defaultPrevented) return;
      if (localCursorChatController.isActive()) {
        if (event.target !== localCursorChatView?.input) return;
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopImmediatePropagation();
          localCursorChatController.close('escape');
          return;
        }
        if (event.key === 'Enter') {
          event.preventDefault();
          event.stopImmediatePropagation();
          localCursorChatController.clear();
        }
        return;
      }
      const isSlash = event.key === '/' || (event.code === 'Slash' && !event.shiftKey);
      if (
        !isSlash
        || event.repeat
        || event.metaKey
        || event.ctrlKey
        || event.altKey
        || event.shiftKey
        || cursorChatEditableTarget(event.target)
        || lastCursor.inCanvas !== true
      ) {
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      localCursorChatController.open();
    };
    const handleCursorChatInput = () => {
      if (!localCursorChatController || !localCursorChatView) return;
      localCursorChatController.input(localCursorChatView.input.value);
    };
    const closeCursorChatForPointer = () => {
      localCursorChatController?.close('pointerdown');
    };
    const closeCursorChatForBlur = () => {
      localCursorChatController?.close('window-blur');
    };
    const closeCursorChatForVisibility = () => {
      if (document.visibilityState === 'hidden') {
        localCursorChatController?.close('document-hidden');
      }
    };
    const closeCursorChatForFocusChange = (event) => {
      if (
        localCursorChatController?.isActive()
        && event.target !== localCursorChatView?.input
      ) {
        localCursorChatController.close('focus-changed');
      }
    };
    localCursorChatView?.input.addEventListener('input', handleCursorChatInput);
    document.addEventListener('keydown', handleCursorChatKeydown, true);
    document.addEventListener('pointerdown', closeCursorChatForPointer, true);
    document.addEventListener('focusin', closeCursorChatForFocusChange, true);
    document.addEventListener('visibilitychange', closeCursorChatForVisibility);
    window.addEventListener('blur', closeCursorChatForBlur);

    // Local typing setters. The API-backed comments-list composer
    // calls these on input/focus/blur/submit. The separate local-only
    // canvas composer intentionally stays out of peer awareness until
    // its comments are backed by the server comment model too.
    const setLocalTyping = (info) => {
      if (isPublicViewerMode()) return; // read-only — never broadcast
      const now = Date.now();
      const next = {
        document_id: doc.id,
        comment_id: (info && info.comment_id) || null,
        started_at: localTyping ? localTyping.started_at : now,
        lastBeat: now,
      };
      const fieldChanged = !localTyping
        || localTyping.comment_id !== next.comment_id
        || localTyping.document_id !== next.document_id;
      localTyping = next;
      // Only push an extra awareness frame on a real transition
      // (started typing, switched comment thread). Continued
      // input events just refresh `lastBeat` so the idle sweep
      // doesn't clear us; the next cursor move carries the
      // typing flag.
      if (fieldChanged) sendAwarenessFrame();
    };
    const clearLocalTyping = () => {
      if (!localTyping) return;
      localTyping = null;
      sendAwarenessFrame();
    };
    let lastCameraAwarenessAt = 0;
    const handleViewerCameraChanged = () => {
      syncPresenceOverlayBounds(overlay);
      for (const entry of cursors.values()) {
        if (entry?.payload) {
          paintCursor(overlay, cursors, entry.payload);
        }
      }
      remoteSelectionOverlay?.repaintAll?.();
      const now = Date.now();
      if (now - lastCameraAwarenessAt >= 80) {
        lastCameraAwarenessAt = now;
        sendAwarenessFrame();
      }
    };

    // ── Page-unload handler ───────────────────────────────────
    //
    // Goal: when the tab is being torn down, send a final clean
    // awareness frame (telling peers we left) and close the WS with
    // code 1000 so the server frees the slot immediately instead of
    // waiting for the cursor/typing idle sweeps (~5–7s) or TCP
    // half-close to detect the dead socket.
    //
    // Both `beforeunload` and `pagehide` are wired — desktop browsers
    // fire `beforeunload` reliably; iOS Safari often skips it in
    // favor of `pagehide` when the tab is backgrounded. A clean
    // desktop reload closes immediately in `beforeunload`; when
    // unsaved work needs a browser confirmation we defer teardown to
    // `pagehide`, so cancelling the prompt leaves the live session
    // intact. The `hasFiredUnload` re-entrancy guard makes the second
    // event a no-op when both fire.
    //
    // Every step is wrapped in try/catch — unload must NEVER throw,
    // or the browser holds the connection open while it logs the
    // error, defeating the whole point.
    let hasFiredUnload = false;
    const hasPendingUnloadWork = () => (
      (realtimeOutbox?.pendingCount || 0) > 0 || outboxPersistenceWrites > 0
    );
    const warnUnsavedBeforeUnload = (event) => {
      if (!event || !hasPendingUnloadWork()) return false;
      event.preventDefault();
      event.returnValue = '';
      return true;
    };
    const handleUnload = () => {
      if (hasFiredUnload) return;
      hasFiredUnload = true;
      // Stop the reconnect schedule from firing while we're tearing
      // the pipeline down.
      userClosed = true;
      try {
        localCursorChatController?.close('page-unload');
        // Final "I'm gone" awareness frame. Existing peer handlers
        // treat absence of `typing` as "stopped typing" and the
        // 5s cursor-idle sweep removes our cursor element shortly
        // after — but sending null coords + a `leaving: true` hint
        // means the next peer paint already drops us, instead of
        // letting our last cursor pose linger for ~5s.
        lastCursor = {
          clientX: null,
          clientY: null,
          nx: null,
          ny: null,
          worldX: null,
          worldY: null,
          pageId: null,
          inCanvas: false,
          leaving: true,
        };
        localTyping = null;
        sendAwarenessFrame();
      } catch (_err) { /* swallow — unload must not throw */ }
      try {
        // Kill heartbeat / watchdog / pending reconnect timers so
        // nothing tries to schedule work after we close.
        clearTimers();
      } catch (_err) { /* swallow */ }
      try {
        // Application-level close with code 1000 + reason. The
        // RealtimeClient owns the live WS; we reach for `_ws`
        // directly so the close frame goes out *before*
        // `teardownPipeline()` triggers the client's own
        // disconnect path (which also sends 1000 but with a
        // different reason). This is the visible signal the
        // server uses to drop the session slot.
        const client = currentClient;
        const rawWs = client && client._ws;
        if (rawWs && rawWs.readyState === WebSocket.OPEN) {
          rawWs.close(1000, 'page_unload');
        }
      } catch (_err) { /* swallow */ }
      try {
        teardownPipeline();
      } catch (_err) { /* swallow */ }
      try {
        spotlightInviteController?.destroy();
        clearIncomingSpotlightRequest();
        if (awarenessHeartbeatTimer) {
          window.clearInterval(awarenessHeartbeatTimer);
          awarenessHeartbeatTimer = null;
        }
      } catch (_err) { /* swallow */ }
    };
    const handleBeforeUnload = (event) => {
      // If a confirmation prompt is required, wait for `pagehide` so a
      // user who chooses "Stay" keeps the current socket and presence.
      if (warnUnsavedBeforeUnload(event)) return;
      handleUnload();
    };
    const handlePageShow = (event) => {
      // A page restored from the back/forward cache retains its JS heap, but
      // the socket was intentionally closed on pagehide. Re-mint a session
      // and restart the roster heartbeat instead of reviving a stale token.
      if (!event?.persisted || !hasFiredUnload) return;
      hasFiredUnload = false;
      userClosed = false;
      reconnectAllowed = sessionAccess.mode !== 'static'
        && (!!session || initialSessionRetryable);
      startAwarenessHeartbeat();
      reconnectAttempt = 0;
      if (reconnectAllowed) {
        scheduleReconnect('bfcache-pageshow', { immediate: true });
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pagehide', handleUnload);
    window.addEventListener('pageshow', handlePageShow);
    window.addEventListener('figma:viewer-camera-changed', handleViewerCameraChanged);
    window.addEventListener('resize', () => {
      syncPresenceOverlayBounds(overlay);
    });
    window.addEventListener('figma:viewer-ready', () => {
      syncPresenceOverlayBounds(overlay);
    });

    // Bolt the typing surface onto whichever FigmaViewerRealtime
    // object the upstream branches installed (Yjs-rich or the
    // minimal non-Yjs stub). Done after both branches have run.
    if (window.FigmaViewerRealtime) {
      window.FigmaViewerRealtime.setTyping = (info) => setLocalTyping(info || {});
      window.FigmaViewerRealtime.clearTyping = clearLocalTyping;
      window.FigmaViewerRealtime.cursorChat = localCursorChat;
      window.FigmaViewerRealtime.openCursorChat = () => {
        if (!localCursorChatController || lastCursor.inCanvas !== true) return false;
        localCursorChatController.open();
        return true;
      };
      window.FigmaViewerRealtime.closeCursorChat = (reason = 'api') => (
        localCursorChatController?.close(reason) || false
      );
      window.FigmaViewerRealtime.reconnectNow = () => {
        if (userClosed) return false;
        reconnectAttempt = 0;
        if (currentSync?.state === 'ready') {
          void flushRealtimeOutbox();
          return true;
        }
        if (!reconnectTimer) scheduleReconnect('manual-retry');
        return true;
      };
      window.FigmaViewerRealtime.ackSpotlightFollow = (targetUserId, active = true) => (
        sendSpotlightFollowState(targetUserId, active)
      );
      window.FigmaViewerRealtime.setObservedUser = (targetUserId, options = {}) => (
        setObservedUserInternal(targetUserId, options)
      );
      window.FigmaViewerRealtime.toggleObservedUser = (targetUserId) => {
        const target = String(targetUserId || '').trim();
        return setObservedUserInternal(observedUserId === target ? null : target);
      };
      window.FigmaViewerRealtime.getObservedUser = () => {
        const viewers = Array.isArray(window.FigmaViewerRealtime.viewers)
          ? window.FigmaViewerRealtime.viewers
          : [];
        return viewers.find((viewer) => viewer && viewer.user_id === observedUserId) || null;
      };
      window.FigmaViewerRealtime.setSpotlight = (active) => {
        if (active === true && followingSpotlightUserId) {
          setObservedUserInternal(null);
        }
        spotlightInviteController?.clear(active === true ? 'presenting' : 'cleared');
        clearIncomingSpotlightRequest();
        spotlightActive = active === true;
        spotlightFollowers.clear();
        window.FigmaViewerRealtime.spotlightFollowers = [];
        sendAwarenessFrame();
        try {
          window.dispatchEvent(new CustomEvent('figma:spotlight-state-changed', {
            detail: { active: spotlightActive },
          }));
          window.dispatchEvent(new CustomEvent('figma:spotlight-followers-changed', {
            detail: { followers: [] },
          }));
        } catch (_err) { /* swallow */ }
      };
      window.FigmaViewerRealtime.toggleSpotlight = () => {
        window.FigmaViewerRealtime.setSpotlight(!spotlightActive);
        return spotlightActive;
      };
      window.FigmaViewerRealtime.isSpotlightActive = () => spotlightActive === true;
      window.FigmaViewerRealtime.getSpotlightInvite = () => (
        spotlightInviteController?.snapshot() || null
      );
      window.FigmaViewerRealtime.acceptSpotlightInvite = (targetUserId) => (
        spotlightInviteController?.accept(targetUserId, 'manual') || null
      );
      window.FigmaViewerRealtime.declineSpotlightInvite = (targetUserId) => (
        spotlightInviteController?.decline(targetUserId) || null
      );
      window.FigmaViewerRealtime.getSpotlightRequest = () => (
        incomingSpotlightRequest ? { ...incomingSpotlightRequest } : null
      );
      window.FigmaViewerRealtime.requestSpotlight = (targetUserId) => {
        const target = String(targetUserId || '').trim();
        if (!target || target === myUserId) return false;
        return sendSpotlightControl({
          spotlightRequest: { target },
        });
      };
      window.FigmaViewerRealtime.acceptSpotlightRequest = () => {
        const request = incomingSpotlightRequest ? { ...incomingSpotlightRequest } : null;
        if (!request) return false;
        clearIncomingSpotlightRequest();
        window.FigmaViewerRealtime.setSpotlight(true);
        sendSpotlightControl({
          spotlightRequestResponse: {
            target: request.user_id,
            accepted: true,
          },
        });
        return true;
      };
      window.FigmaViewerRealtime.declineSpotlightRequest = () => {
        const request = incomingSpotlightRequest ? { ...incomingSpotlightRequest } : null;
        if (!request) return false;
        clearIncomingSpotlightRequest();
        sendSpotlightControl({
          spotlightRequestResponse: {
            target: request.user_id,
            accepted: false,
          },
        });
        return true;
      };
      window.FigmaViewerRealtime.observedUserId = observedUserId;
      window.FigmaViewerRealtime.followingSpotlightUserId = followingSpotlightUserId;
      window.FigmaViewerRealtime.spotlightInvite = spotlightInviteController?.snapshot() || null;
      window.FigmaViewerRealtime.spotlightRequest = incomingSpotlightRequest;
      window.FigmaViewerRealtime.typingPeers = [];
      // Defensive: ensure the shared palette is always reachable
      // even if an earlier branch overwrote the realtime object
      // without copying it across.
      if (!window.FigmaViewerRealtime.colorForUserId) {
        window.FigmaViewerRealtime.colorForUserId = colorForUserId;
      }
    }

    // Connected users remain in the multiplayer roster even while their
    // cursors are idle. This is also the recovery path for a rare lost initial
    // awareness frame after reconnect; cursor paint still expires separately.
    function startAwarenessHeartbeat() {
      if (awarenessHeartbeatTimer) {
        window.clearInterval(awarenessHeartbeatTimer);
      }
      awarenessHeartbeatTimer = window.setInterval(() => {
        const heartbeatStartedAt = performance.now();
        const now = Date.now();
        let followersChanged = false;
        for (const [userId, entry] of spotlightFollowers.entries()) {
          if (now - entry.receivedAt > 6500) {
            spotlightFollowers.delete(userId);
            followersChanged = true;
          }
        }
        if (followersChanged) {
          if (window.FigmaViewerRealtime) {
            window.FigmaViewerRealtime.spotlightFollowers = Array.from(spotlightFollowers.values());
          }
          try {
            window.dispatchEvent(new CustomEvent('figma:spotlight-followers-changed', {
              detail: {
                followers: Array.from(spotlightFollowers.entries()).map(([userId, entry]) => ({
                  user_id: userId,
                  display_name: entry.name || '',
                })),
              },
            }));
          } catch (_err) { /* swallow */ }
        }
        const preSendMs = performance.now() - heartbeatStartedAt;
        sendAwarenessFrame();
        if (awarenessPerformanceAuditEnabled) {
          document.documentElement.dataset.viewerAwarenessHeartbeatAudit = JSON.stringify({
            ...(awarenessFrameLastAudit || {}),
            preSendMs,
            heartbeatTotalMs: performance.now() - heartbeatStartedAt,
          });
        }
      }, 2000);
    }
    startAwarenessHeartbeat();

    // Idle cleanup: peer cursors that haven't moved in >5s fade out.
    window.setInterval(() => {
      const now = Date.now();
      remoteSelectionOverlay?.prune?.(now);
      for (const [id, entry] of cursors.entries()) {
        if (now - entry.lastUpdate > 5000) {
          entry.el.remove();
          cursors.delete(id);
        }
      }
    }, 1000);
    return initialRealtimeRevealPromise;
  }

  function ensurePresenceOverlay() {
    let el = document.getElementById('viewer-presence-overlay');
    if (el) {
      syncPresenceOverlayBounds(el);
      return el;
    }
    el = document.createElement('div');
    el.id = 'viewer-presence-overlay';
    Object.assign(el.style, {
      position: 'fixed',
      pointerEvents: 'none',
      zIndex: '99999',
      overflow: 'hidden',
    });
    document.body.appendChild(el);
    syncPresenceOverlayBounds(el);
    return el;
  }

  function syncPresenceOverlayBounds(overlay) {
    if (!overlay) return null;
    const debug = window.FigmaViewerRuntime;
    const rect = debug && typeof debug.getCanvasClientRect === 'function'
      ? debug.getCanvasClientRect()
      : null;
    if (!rect
      || !Number.isFinite(Number(rect.width))
      || !Number.isFinite(Number(rect.height))
      || Number(rect.width) <= 0
      || Number(rect.height) <= 0) {
      Object.assign(overlay.style, {
        left: '0px',
        top: '0px',
        width: '0px',
        height: '0px',
      });
      return {
        left: 0,
        top: 0,
        right: 0,
        bottom: 0,
        width: 0,
        height: 0,
      };
    }
    Object.assign(overlay.style, {
      left: `${rect.left}px`,
      top: `${rect.top}px`,
      width: `${Math.max(rect.width, 0)}px`,
      height: `${Math.max(rect.height, 0)}px`,
    });
    return rect;
  }

  function escapeCursorSvgId(value) {
    return String(value || 'peer').replace(/[^a-zA-Z0-9_-]/g, '-');
  }

  function escapeCursorSvgColor(value) {
    const color = String(value || '').trim();
    return /^#[0-9a-f]{3,8}$/i.test(color) ? color : '#0d99ff';
  }

  function cursorSvgForColor(color, id) {
    const fill = escapeCursorSvgColor(color);
    const safeId = escapeCursorSvgId(id);
    return `
      <svg width="36" height="36" viewBox="0 0 36 36" fill="none" aria-hidden="true">
        <g filter="url(#peer-cursor-shadow-${safeId})" transform="translate(3 3) scale(1.25)">
          <path fill-rule="evenodd" clip-rule="evenodd" d="M2.93935 2.93937C3.35528 2.52344 3.97593 2.389 4.5267 2.59553L15.5267 6.72053C16.1415 6.9511 16.5349 7.55475 16.4976 8.21032C16.4602 8.8659 16.0008 9.42098 15.3638 9.58024L10.7369 10.737L9.58023 15.3638C9.42097 16.0009 8.86589 16.4603 8.21031 16.4976C7.55474 16.5349 6.95108 16.1415 6.72052 15.5267L2.59552 4.52671C2.38898 3.97595 2.52342 3.3553 2.93935 2.93937Z" fill="white"></path>
          <path fill-rule="evenodd" clip-rule="evenodd" d="M4.17558 3.53187C3.99199 3.46302 3.7851 3.50783 3.64646 3.64648C3.50782 3.78512 3.463 3.992 3.53185 4.17559L7.65685 15.1756C7.7337 15.3805 7.93492 15.5117 8.15345 15.4992C8.37197 15.4868 8.557 15.3336 8.61009 15.1213L9.91232 9.91234L15.1213 8.6101C15.3336 8.55701 15.4868 8.37199 15.4992 8.15346C15.5117 7.93494 15.3805 7.73372 15.1756 7.65687L4.17558 3.53187Z" fill="${fill}"></path>
        </g>
        <defs>
          <filter id="peer-cursor-shadow-${safeId}" x="0" y="0" width="36" height="36" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB">
            <feDropShadow dx="0" dy="1" stdDeviation="1" flood-color="black" flood-opacity="0.35"></feDropShadow>
          </filter>
        </defs>
      </svg>
    `;
  }

  let lastSpotlightFollowAt = 0;
  const MAX_VISIBLE_MULTIPLAYER_CURSORS = 200;
  const spotlightAckSentAt = new Map();
  function cursorIsFollowExempt(payload) {
    const presenterId = String(payload?.from || '');
    const realtime = window.FigmaViewerRealtime;
    const roomVisibility = realtime?.cursorVisibilityByUser?.get?.(presenterId);
    return !!presenterId && (
      realtime?.followingSpotlightUserId === presenterId
      || realtime?.observedUserId === presenterId
      || roomVisibility?.observed === true
      || payload?.cursor_observed === true
    );
  }

  function cursorHasEditPriority(payload) {
    return ['owner', 'editor'].includes(String(payload?.role || '').toLowerCase());
  }

  function admitNewCursor(cursors, payload) {
    const exempt = cursorIsFollowExempt(payload);
    const priority = cursorHasEditPriority(payload);
    const ordinary = Array.from(cursors.values()).filter((entry) => entry.exempt !== true);
    if (exempt || ordinary.length < MAX_VISIBLE_MULTIPLAYER_CURSORS) {
      return { admitted: true, exempt, priority };
    }
    if (!priority) {
      return { admitted: false, exempt, priority };
    }
    const replaceable = ordinary
      .filter((entry) => entry.priority !== true)
      .sort((a, b) => Number(a.lastUpdate || 0) - Number(b.lastUpdate || 0))[0];
    if (!replaceable) {
      return { admitted: false, exempt, priority };
    }
    replaceable.el.remove();
    cursors.delete(replaceable.userId);
    return { admitted: true, exempt, priority };
  }

  function maybeFollowPeerView(payload, clientX = null, clientY = null) {
    const presenterId = String(payload?.from || '');
    const realtime = window.FigmaViewerRealtime;
    const spotlightFollowing = payload?.spotlight === true
      && !!presenterId
      && realtime?.followingSpotlightUserId === presenterId;
    const avatarFollowing = !!presenterId && realtime?.observedUserId === presenterId;
    if (!spotlightFollowing && !avatarFollowing) return;
    const debug = window.FigmaViewerRuntime;
    if (!debug) return false;
    const now = Date.now();
    if (now - lastSpotlightFollowAt < 80) return false;
    const view = payload?.view;
    const hasSharedView = view
      && Number.isFinite(Number(view.scale))
      && Number.isFinite(Number(view.centerWorldX))
      && Number.isFinite(Number(view.centerWorldY))
      && typeof debug.followViewportState === 'function';
    const hasCursorFallback = Number.isFinite(Number(clientX))
      && Number.isFinite(Number(clientY))
      && typeof debug.followClientPoint === 'function';
    if (!hasSharedView && !hasCursorFallback) return false;
    lastSpotlightFollowAt = now;
    try {
      const followOptions = {
        source: spotlightFollowing ? 'spotlight' : 'avatar-follow',
        userId: presenterId,
        name: payload.name || '',
      };
      if (hasSharedView) {
        debug.followViewportState(view, followOptions);
      } else {
        debug.followClientPoint(clientX, clientY, followOptions);
      }
      const lastAckAt = spotlightAckSentAt.get(presenterId) || 0;
      if (spotlightFollowing && presenterId && now - lastAckAt > 2000) {
        spotlightAckSentAt.set(presenterId, now);
        window.FigmaViewerRealtime?.ackSpotlightFollow?.(presenterId);
      }
      return true;
    } catch (_err) {
      return false;
    }
  }

  function paintCursor(overlay, cursors, payload) {
    const debug = window.FigmaViewerRuntime;
    const overlayRect = syncPresenceOverlayBounds(overlay);
    const snapshot = debug && typeof debug.getStateSnapshot === 'function'
      ? debug.getStateSnapshot()
      : null;
    const cursorsVisible = snapshot?.showMultiplayerCursors !== false;
    let entry = cursors.get(payload.from);
    const roomVisibility = window.FigmaViewerRealtime?.cursorVisibilityByUser?.get?.(
      String(payload.from || ''),
    );
    const admittedByRoom = typeof roomVisibility?.visible === 'boolean'
      ? roomVisibility.visible
      : payload.cursor_visible !== false;
    if (payload.leaving === true) {
      if (entry) {
        entry.el.remove();
        cursors.delete(payload.from);
      }
      return;
    }
    if (!admittedByRoom) {
      if (entry) {
        entry.el.remove();
        cursors.delete(payload.from);
      }
      return;
    }
    const followedSharedView = maybeFollowPeerView(payload);
    if (cursorsVisible === false) {
      if (entry) {
        entry.el.remove();
        cursors.delete(payload.from);
      }
      return;
    }
    const hasWorldPoint = Number.isFinite(Number(payload.worldX)) && Number.isFinite(Number(payload.worldY));
    let projectedPoint = null;
    if (hasWorldPoint && debug && typeof debug.clientPointFromWorld === 'function') {
      const samePage = !payload.pageId || !snapshot?.pageId || payload.pageId === snapshot.pageId;
      if (!samePage) {
        if (entry) {
          entry.el.remove();
          cursors.delete(payload.from);
        }
        return;
      }
      projectedPoint = debug.clientPointFromWorld(Number(payload.worldX), Number(payload.worldY));
    }
    if (payload.inCanvas === false || !hasWorldPoint) {
      if (entry) {
        entry.el.remove();
        cursors.delete(payload.from);
      }
      return;
    }
    const clientX = Number.isFinite(projectedPoint?.clientX)
      ? projectedPoint.clientX
      : (Number(payload.nx) || 0) * window.innerWidth;
    const clientY = Number.isFinite(projectedPoint?.clientY)
      ? projectedPoint.clientY
      : (Number(payload.ny) || 0) * window.innerHeight;
    if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) {
      if (entry) {
        entry.el.remove();
        cursors.delete(payload.from);
      }
      return;
    }
    if (
      overlayRect &&
      (clientX < overlayRect.left || clientX > overlayRect.right || clientY < overlayRect.top || clientY > overlayRect.bottom)
    ) {
      if (entry) {
        entry.el.remove();
        cursors.delete(payload.from);
      }
      return;
    }
    if (!followedSharedView) {
      maybeFollowPeerView(payload, clientX, clientY);
    }
    if (!entry) {
      const admission = admitNewCursor(cursors, payload);
      if (!admission.admitted) return;
      // Honor peer-supplied color when present (handles peers on
      // both the new deterministic scheme and the old random one
      // during a rolling deploy); otherwise derive from their
      // user id so the color is still stable across their sessions.
      const color = payload.color || colorForUserId(payload.from);
      // Outer container holds both the dot and the name pill so
      // they move together as one element under the same
      // `left/top` transition.
      const el = document.createElement('div');
      Object.assign(el.style, {
        position: 'absolute',
        width: '400px',
        height: '36px',
        zIndex: '2',
        transition: 'left 60ms linear, top 60ms linear',
        pointerEvents: 'none',
        willChange: 'left, top',
      });
      el.dataset.peerCursorUserId = String(payload.from || '');
      el.setAttribute('aria-label', `${payload.name || 'Collaborator'} cursor`);

      const cursorImage = document.createElement('div');
      Object.assign(cursorImage.style, {
        position: 'absolute',
        width: '36px',
        height: '36px',
        top: '-15px',
        left: '-17px',
      });
      cursorImage.innerHTML = cursorSvgForColor(color, payload.from);
      el.appendChild(cursorImage);

      // Name pill — small badge offset down+right of the cursor.
      const label = document.createElement('div');
      Object.assign(label.style, {
        position: 'absolute',
        left: '14px',
        top: '18px',
        padding: '7px 16px 8px 12px',
        border: '1px solid rgba(0, 0, 0, 0.2)',
        borderRadius: '2px 20px 20px',
        background: color,
        color: '#fff',
        font: '500 14px Inter, system-ui, sans-serif',
        lineHeight: '16px',
        whiteSpace: 'nowrap',
        boxShadow: 'rgba(0, 0, 0, 0.05) 1px 1px 2px 2px',
        overflow: 'hidden',
      });
      el.appendChild(label);
      overlay.appendChild(el);
      entry = {
        el,
        label,
        lastUpdate: 0,
        payload: null,
        userId: String(payload.from || ''),
        exempt: admission.exempt,
        priority: admission.priority,
      };
      cursors.set(payload.from, entry);
    }
    entry.exempt = cursorIsFollowExempt(payload);
    entry.priority = cursorHasEditPriority(payload);
    // Refresh the label text every frame so a peer's name change
    // (e.g. they edited their profile) shows up without us having
    // to recreate the element.
    const text = (payload.name || '').toString().trim() || payload.from.slice(0, 6);
    if (entry.label && entry.label.textContent !== text) {
      entry.label.textContent = text;
    }
    window.FigmaCursorChat?.syncPeerCursorChatBubble?.(entry, payload);
    entry.el.style.left = `${clientX - (overlayRect?.left || 0)}px`;
    entry.el.style.top = `${clientY - (overlayRect?.top || 0)}px`;
    entry.payload = payload;
    entry.lastUpdate = Date.now();
  }

  function randomColorTag() {
    // 8 hex chars — enough collision space for a few dozen users
    // in a session.
    return Math.random().toString(16).slice(2, 10);
  }

  // Deterministic peer-cursor palette. Same `user_id` → same color
  // across every session, every reload, every collaborator's screen.
  // Keep this list in sync with the presence-avatar code in
  // index.html (it consumes `window.FigmaViewerRealtime.colorForUserId`).
  const PEER_COLOR_PALETTE = [
    '#FF6B6B', '#4ECDC4', '#FFD93D', '#6BCF7F',
    '#9F7AEA', '#F687B3', '#4299E1', '#ED8936',
    '#48BB78', '#38B2AC', '#9F7AEA', '#ED64A6',
  ];

  function colorForUserId(userId) {
    if (!userId) return PEER_COLOR_PALETTE[0];
    const key = String(userId);
    let h = 0;
    for (let i = 0; i < key.length; i += 1) {
      h = (h * 31 + key.charCodeAt(i)) | 0;
    }
    return PEER_COLOR_PALETTE[Math.abs(h) % PEER_COLOR_PALETTE.length];
  }

  // Back-compat alias: older call sites used `cursorColor(seed)`.
  // Keep it pointing at the new deterministic picker so nothing
  // out there silently regresses to random hues.
  const cursorColor = colorForUserId;

  // M13.18: expose apiFetch so the share modal (lives inside the
  // big bundled HTML, outside this IIFE) can call /v1/documents/*
  // with the same auth + 401-refresh behavior as document-load.
  window.FigmaViewerApi = isPublicShareMode()
    ? { publicShare: true }
    : { apiFetch };

  // Dispatch on URL shape. `?doc=…` wins; falling through to
  // `?manifest=…` keeps the converter-driven dev workflow alive.
  // Only the standalone converter has a local landing page. In the full stack,
  // use the Files page for bare requests. The loader sits at the end of <body>, after
  // every DOM owner it reads, so start hydration immediately.
  // Waiting for DOMContentLoaded serializes the document/manifest
  // fetch behind the multi-megabyte viewer module graph and makes
  // cold direct-entry and embedded Preview look blank while a
  // Files-warmed navigation happens to be fast.
  function startViewerRouteLoad() {
    if (docParam) {
      void loadDocMode();
    } else if (manifestParam || (localEditor && params.get('draft') === 'local')) {
      void loadManifest();
    } else if (localEditor && shell) {
      if (loadingSkeleton) loadingSkeleton.hidden = true;
      shell.hidden = false;
      document.title = 'Figmig · Local editor';
    } else {
      window.location.replace('/files/');
    }
  }

  startViewerRouteLoad();
})();
