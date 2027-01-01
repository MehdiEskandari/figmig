'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  OfflineDocumentCache,
  MemoryOfflineDocumentStorage,
  ResilientOfflineDocumentStorage,
} = require('./offline-document-cache.js');

test('document metadata and manifest payload reopen from the durable cache', async () => {
  const storage = new MemoryOfflineDocumentStorage();
  const cache = new OfflineDocumentCache({ storage, fetchFn: null });
  await cache.save({
    documentId: 'doc-1',
    doc: { id: 'doc-1', name: 'Offline doc' },
    me: { id: 'user-1', display_name: 'Fran' },
    manifestUrl: 'https://assets.example/manifest.json',
    payload: { pages: [{ id: 'page-1' }], nodes: [] },
  });

  const restored = await cache.load('doc-1');
  assert.equal(restored.doc.name, 'Offline doc');
  assert.equal(restored.me.display_name, 'Fran');
  assert.deepEqual(restored.payload.pages, [{ id: 'page-1' }]);
});

test('account-scoped recovery rejects another account before materializing cached assets', async () => {
  const storage = new MemoryOfflineDocumentStorage();
  let materializedAssets = 0;
  const cache = new OfflineDocumentCache({ storage, createObjectURL: () => { materializedAssets += 1; return 'blob:cached'; } });
  await cache.save({ documentId: 'doc-private', doc: { id: 'doc-private', your_role: 'owner' }, me: { id: 'account-a' }, payload: { nodes: [] } });
  assert.equal(await cache.load('doc-private', { userId: 'account-b' }), null);
  assert.equal(await cache.load('doc-private', { userId: '' }), null);
  assert.equal(materializedAssets, 0);
  assert.equal((await cache.load('doc-private', { userId: 'account-a' })).doc.your_role, 'owner');
  assert.ok(await storage.getDocument('doc-private'), 'identity rejection must preserve the original cache');
});

test('account-scoped recovery fails closed for legacy records without an owner identity', async () => {
  const storage = new MemoryOfflineDocumentStorage();
  const cache = new OfflineDocumentCache({ storage });
  await cache.save({ documentId: 'legacy', doc: { id: 'legacy' }, payload: { nodes: [] } });
  assert.equal(await cache.load('legacy', { userId: 'account-a' }), null);
});

test('cache versions flow to storage so unchanged giant payloads can be reused', async () => {
  class VersionAwareStorage extends MemoryOfflineDocumentStorage {
    constructor() {
      super();
      this.options = null;
    }

    async putDocument(record, options = {}) {
      this.options = options;
      return super.putDocument(record, options);
    }
  }

  const storage = new VersionAwareStorage();
  const cache = new OfflineDocumentCache({ storage, fetchFn: null });
  await cache.save({
    documentId: 'doc-versioned',
    doc: { id: 'doc-versioned' },
    cacheVersion: '4|2026-08-13T00:00:00Z|manifest-a',
    payload: { pages: [{ id: 'page-1' }], nodes: [{ id: 'node-1' }] },
  });
  assert.equal(storage.options?.cacheVersion, '4|2026-08-13T00:00:00Z|manifest-a');
});

test('asset existence can be batched without deserializing every cached blob', async () => {
  class BatchedAssetStorage extends MemoryOfflineDocumentStorage {
    constructor() {
      super();
      this.getAssetCount = 0;
    }

    async getAsset(url) {
      this.getAssetCount += 1;
      return super.getAsset(url);
    }
  }

  const storage = new BatchedAssetStorage();
  await storage.putAsset({ url: 'https://assets.example/a.png', blob: new Blob(['a']) });
  await storage.putAsset({ url: 'https://assets.example/b.png', blob: new Blob(['b']) });
  const cache = new OfflineDocumentCache({ storage, fetchFn: null });
  const saved = await cache.save({
    documentId: 'doc-batched-assets',
    doc: { id: 'doc-batched-assets' },
    payload: {
      pages: [],
      nodes: [],
      imageMap: {
        a: 'https://assets.example/a.png',
        b: 'https://assets.example/b.png',
      },
    },
  });
  assert.equal(saved.assetsReady, true);
  assert.equal(storage.getAssetCount, 0);
});

test('acknowledged realtime state survives beside the static bootstrap payload', async () => {
  const storage = new MemoryOfflineDocumentStorage();
  const cache = new OfflineDocumentCache({ storage, fetchFn: null });
  await cache.save({
    documentId: 'doc-realtime',
    doc: { id: 'doc-realtime', name: 'Realtime doc' },
    payload: { pages: [{ id: 'page-1' }], nodes: [] },
  });
  await cache.saveRealtimeState({
    documentId: 'doc-realtime',
    realtimeState: new Uint8Array([1, 2, 3, 4]),
    documentRevision: 7,
  });

  const restored = await cache.loadRealtimeState('doc-realtime');
  assert.deepEqual(Array.from(restored.realtimeState), [1, 2, 3, 4]);
  assert.equal(restored.documentRevision, 7);
  assert.equal(restored.byteLength, undefined);

  const bootstrap = await cache.load('doc-realtime');
  assert.deepEqual(Array.from(bootstrap.realtimeState), [1, 2, 3, 4]);
  assert.deepEqual(bootstrap.payload.pages, [{ id: 'page-1' }]);
});

test('a bootstrap refresh preserves a realtime checkpoint that won the write race', async () => {
  const storage = new MemoryOfflineDocumentStorage();
  const cache = new OfflineDocumentCache({ storage, fetchFn: null });
  await cache.saveRealtimeState({
    documentId: 'doc-race',
    realtimeState: new Uint8Array([9, 8, 7]),
    documentRevision: 'revision-a',
  });
  await cache.save({
    documentId: 'doc-race',
    doc: { id: 'doc-race', name: 'Race-safe doc' },
    payload: { pages: [{ id: 'page-1' }], nodes: [] },
  });

  const restored = await cache.loadRealtimeState('doc-race');
  assert.deepEqual(Array.from(restored.realtimeState), [9, 8, 7]);
  assert.equal(restored.documentRevision, 'revision-a');
});

test('concurrent viewer tabs keep bootstrap and realtime checkpoint stores independent', async () => {
  const storage = new MemoryOfflineDocumentStorage();
  const bootstrapTab = new OfflineDocumentCache({ storage, fetchFn: null });
  const realtimeTab = new OfflineDocumentCache({ storage, fetchFn: null });
  await Promise.all([
    bootstrapTab.save({
      documentId: 'doc-two-tabs',
      doc: { id: 'doc-two-tabs', name: 'Two-tab document' },
      payload: {
        pages: [{ id: 'page-1' }],
        nodes: [{ id: '9:1606', name: 'Content' }],
      },
    }),
    realtimeTab.saveRealtimeState({
      documentId: 'doc-two-tabs',
      realtimeState: new Uint8Array([9, 16, 6]),
      documentRevision: 'revision-two-tabs',
    }),
  ]);

  const record = await storage.getDocument('doc-two-tabs');
  const checkpoint = await storage.getRealtimeState('doc-two-tabs');
  assert.equal(record.doc?.name, 'Two-tab document');
  assert.deepEqual(record.payload?.nodes, [{ id: '9:1606', name: 'Content' }]);
  assert.equal(record.realtimeState, undefined);
  assert.deepEqual(Array.from(checkpoint.realtimeState || []), [9, 16, 6]);
  assert.equal(checkpoint.realtimeDocumentRevision, 'revision-two-tabs');
});

test('known image and font assets are cached as blobs and rewritten on restore', async () => {
  const storage = new MemoryOfflineDocumentStorage();
  const fetched = [];
  const cache = new OfflineDocumentCache({
    storage,
    fetchFn: async (url) => {
      fetched.push(url);
      return new Response(new Blob([url], { type: 'application/octet-stream' }), {
        status: 200,
        headers: { 'content-type': 'application/octet-stream' },
      });
    },
    createObjectURL: (blob) => `blob:test-${blob.size}`,
  });
  const imageUrl = 'https://assets.example/image.png';
  const fontUrl = 'https://assets.example/font.woff2';
  await cache.save({
    documentId: 'doc-assets',
    doc: { id: 'doc-assets' },
    payload: {
      pages: [],
      nodes: [],
      imageMap: { hero: imageUrl },
      fontFaceCss: `@font-face{src:url("${fontUrl}")}`,
    },
  });
  const restored = await cache.load('doc-assets');

  assert.deepEqual(fetched.sort(), [fontUrl, imageUrl].sort());
  assert.match(restored.payload.imageMap.hero, /^blob:test-/);
  assert.match(restored.payload.fontFaceCss, /url\("blob:test-/);
});

test('storage failures fall back to an in-memory document cache', async () => {
  const failure = new Error('quota exceeded');
  const storage = new ResilientOfflineDocumentStorage({
    async putDocument() { throw failure; },
    async getDocument() { throw failure; },
    async deleteDocument() { throw failure; },
    async putAsset() { throw failure; },
    async getAsset() { throw failure; },
  });
  const cache = new OfflineDocumentCache({ storage, fetchFn: null });
  await cache.save({
    documentId: 'doc-fallback',
    doc: { id: 'doc-fallback' },
    payload: { pages: [], nodes: [] },
  });
  const restored = await cache.load('doc-fallback');
  assert.equal(restored.documentId, 'doc-fallback');
  assert.equal(storage.durable, false);
  assert.match(storage.lastError.message, /quota exceeded/);
});

test('a previously healthy primary remains recoverable after later read failure', async () => {
  class FailingReadStorage extends MemoryOfflineDocumentStorage {
    constructor() {
      super();
      this.failReads = false;
      this.durable = true;
    }

    async getDocument(documentId) {
      if (this.failReads) throw new Error('primary read failed');
      return super.getDocument(documentId);
    }

    async getAsset(url) {
      if (this.failReads) throw new Error('primary asset read failed');
      return super.getAsset(url);
    }
  }

  const primary = new FailingReadStorage();
  const fallback = new MemoryOfflineDocumentStorage();
  const storage = new ResilientOfflineDocumentStorage(primary, fallback);
  const cache = new OfflineDocumentCache({
    storage,
    fetchFn: async () => new Response(
      new Blob(['fixture-9:1606'], { type: 'image/png' }),
      { status: 200, headers: { 'content-type': 'image/png' } },
    ),
    createObjectURL: (blob) => `blob:fallback-${blob.size}`,
  });
  await cache.save({
    documentId: 'doc-primary-then-fallback',
    doc: { id: 'doc-primary-then-fallback', name: 'Recovered fallback doc' },
    payload: {
      pages: [{ id: 'page-1' }],
      nodes: [{ id: '9:1606', name: 'Content' }],
      imageMap: { content: 'https://assets.example/9-1606.png' },
    },
  });
  await cache.saveRealtimeState({
    documentId: 'doc-primary-then-fallback',
    realtimeState: new Uint8Array([9, 16, 6]),
    documentRevision: 'revision-fallback',
  });

  primary.failReads = true;
  const restored = await cache.load('doc-primary-then-fallback');
  const checkpoint = await cache.loadRealtimeState('doc-primary-then-fallback');
  assert.equal(restored?.doc?.name, 'Recovered fallback doc');
  assert.deepEqual(restored?.payload?.nodes, [{ id: '9:1606', name: 'Content' }]);
  assert.match(restored?.payload?.imageMap?.content || '', /^blob:fallback-/);
  assert.deepEqual(Array.from(checkpoint?.realtimeState || []), [9, 16, 6]);
  assert.equal(checkpoint?.documentRevision, 'revision-fallback');
  assert.equal(storage.durable, false);
});

test('revision and access invalidation remove stale offline recovery before reload', async () => {
  const storage = new MemoryOfflineDocumentStorage();
  const cache = new OfflineDocumentCache({ storage, fetchFn: null });
  await cache.save({
    documentId: 'doc-invalidated',
    doc: { id: 'doc-invalidated', name: 'Stale iOS fixture' },
    payload: {
      pages: [{ id: '5:54' }],
      nodes: [{ id: '9:1606', name: 'Content' }],
    },
  });
  await cache.saveRealtimeState({
    documentId: 'doc-invalidated',
    realtimeState: new Uint8Array([9, 16, 6]),
    documentRevision: 'revision-old',
  });
  await cache.delete('doc-invalidated');
  assert.equal(await cache.load('doc-invalidated'), null);
  assert.equal(await cache.loadRealtimeState('doc-invalidated'), null);

  const loader = fs.readFileSync(path.join(__dirname, 'viewer-loader.js'), 'utf8');
  assert.match(
    loader,
    /function invalidateOfflineBootstrap\(documentId\)[\s\S]*offlineDocumentCache\.delete\(resolvedDocumentId\)/,
  );
  const revisionFenceStart = loader.indexOf(
    'const reloadForDocumentRevision = (nextRevision, source, options = {}) => {',
  );
  const revisionFenceEnd = loader.indexOf(
    'const observeDocumentRevision = (candidate, source) => {',
    revisionFenceStart,
  );
  const revisionFence = loader.slice(revisionFenceStart, revisionFenceEnd);
  const revisionInvalidationIndex = revisionFence.indexOf(
    'invalidateOfflineBootstrap(doc.id)',
  );
  assert.ok(
    revisionInvalidationIndex >= 0
      && revisionInvalidationIndex
        < revisionFence.indexOf('window.setTimeout(() => window.location.reload(), 0)'),
    'revision replacement must invalidate offline recovery before reload',
  );
  const accessFenceStart = loader.indexOf(
    'const hardCloseRevokedDocument = (mint) => {',
  );
  const accessFenceEnd = loader.indexOf(
    'const isAccessLossStatus = (mint) => (',
    accessFenceStart,
  );
  const accessFence = loader.slice(accessFenceStart, accessFenceEnd);
  const accessInvalidationIndex = accessFence.indexOf(
    'invalidateOfflineBootstrap(doc.id)',
  );
  assert.ok(
    accessInvalidationIndex >= 0
      && accessInvalidationIndex < accessFence.indexOf('window.location.reload()'),
    'access revocation must invalidate offline recovery before reload',
  );
  assert.match(
    loader,
    /OFFLINE_BOOTSTRAP_INVALIDATION_PREFIX = 'figma\.offline\.invalidated\.'/,
  );
  assert.match(
    loader,
    /function offlineBootstrapInvalidated\(documentId\)[\s\S]*localStorage\.getItem/,
  );
  const restoreStart = loader.indexOf('async function restoreOfflineBootstrap(documentId)');
  const restoreEnd = loader.indexOf('async function makeViewerAvailableOffline()', restoreStart);
  const restoreSource = loader.slice(restoreStart, restoreEnd);
  assert.ok(
    restoreSource.indexOf('offlineBootstrapInvalidated(documentId)')
      >= 0
      && restoreSource.indexOf('offlineBootstrapInvalidated(documentId)')
        < restoreSource.indexOf('offlineDocumentCache.load(documentId, { userId })'),
    'restore must reject an invalidated cache before reading stale storage',
  );
  const persistStart = loader.indexOf(
    'async function persistOfflineBootstrap(doc, me, payload, manifestUrl)',
  );
  const persistEnd = loader.indexOf(
    'function invalidateOfflineBootstrap(documentId)',
    persistStart,
  );
  const persistSource = loader.slice(persistStart, persistEnd);
  assert.match(
    persistSource,
    /const persistenceGeneration = offlineBootstrapInvalidationGeneration/,
  );
  assert.match(
    persistSource,
    /persistenceGeneration === offlineBootstrapInvalidationGeneration[\s\S]*clearOfflineBootstrapInvalidation\(doc\.id\)/,
  );
});

test('a failed primary delete can leave stale bytes that require a restore marker', async () => {
  class DeleteFailureStorage extends MemoryOfflineDocumentStorage {
    constructor() {
      super();
      this.failDeletes = false;
      this.durable = true;
    }

    async deleteDocument(documentId) {
      if (this.failDeletes) throw new Error('primary delete failed');
      return super.deleteDocument(documentId);
    }
  }

  const primary = new DeleteFailureStorage();
  const fallback = new MemoryOfflineDocumentStorage();
  const storage = new ResilientOfflineDocumentStorage(primary, fallback);
  const cache = new OfflineDocumentCache({ storage, fetchFn: null });
  await cache.save({
    documentId: 'doc-failed-delete',
    doc: { id: 'doc-failed-delete', name: 'Invalidated fixture' },
    payload: {
      pages: [{ id: '5:54' }],
      nodes: [{ id: '9:1606', name: 'Content' }],
    },
  });
  primary.failDeletes = true;
  await cache.delete('doc-failed-delete');
  primary.failDeletes = false;
  const staleRecord = await cache.load('doc-failed-delete');
  assert.equal(staleRecord?.payload?.nodes?.[0]?.id, '9:1606');
  assert.equal(storage.durable, false);
});

test('viewer loads the offline cache before viewer-loader and exposes compact recovery status', () => {
  const root = __dirname;
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const loader = fs.readFileSync(path.join(root, 'viewer-loader.js'), 'utf8');
  const viewerApp = fs.readFileSync(path.join(root, 'viewer-app.js'), 'utf8');
  const titleRow = fs.readFileSync(path.join(root, 'src/components/molecules/FileTitleRow.tsx'), 'utf8');
  const loaderIndex = index.search(/<script src="\.\/viewer-loader\.js(?:\?[^"]*)?"><\/script>/);
  const offlineCacheIndex = index.search(
    /<script src="\.\/offline-document-cache\.js(?:\?[^\"]*)?"><\/script>/,
  );
  assert.ok(offlineCacheIndex >= 0 && offlineCacheIndex < loaderIndex);
  assert.match(index, /id="editor-file-header-root"/);
  assert.match(titleRow, /id="sidebar-offline-sync-indicator"/);
  assert.doesNotMatch(index, /id="offline-sync-banner"/);
  assert.match(loader, /FigmaOfflineDocumentCache/);
  assert.match(loader, /figma:offline-cache-restored/);
  assert.match(loader, /offlineStateRestored/);
  assert.match(viewerApp, /offlineStateRestored === true/);
  assert.match(viewerApp, /figma:offline-realtime-state-hydrated/);
  assert.match(loader, /serviceWorker\.register\('\.\/offline-service-worker\.js'/);
  assert.match(
    loader,
    /apiFetch\(`\/v1\/documents\/\$\{encodeURIComponent\(docParam\)\}`,[\s\S]*?cache: 'no-store'/,
  );
  assert.match(loader, /apiFetch\('\/v1\/me', \{ cache: 'no-store' \}\)/);
});

test('offline sync stays in the title indicator without recurring canvas chrome', () => {
  const root = __dirname;
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const loader = fs.readFileSync(path.join(root, 'viewer-loader.js'), 'utf8');
  const styles = fs.readFileSync(path.join(root, 'viewer.css'), 'utf8');
  const titleRow = fs.readFileSync(path.join(root, 'src/components/molecules/FileTitleRow.tsx'), 'utf8');
  const headerAdapter = fs.readFileSync(path.join(root, 'viewer-app/file-header-controller.js'), 'utf8');
  assert.match(index, /id="editor-file-header-root"/);
  assert.match(titleRow, /id="sidebar-offline-sync-indicator"[^>]*role="status"[^>]*aria-live="polite"/);
  assert.match(styles, /\.sidebar-offline-sync-indicator/);
  assert.doesNotMatch(index, /offline-sync-(?:banner|now|later)/);
  assert.doesNotMatch(loader, /offlineSyncBanner|bannerDelayTimer|OFFLINE_SYNC_BANNER_DELAY_MS/);
  assert.doesNotMatch(styles, /\.offline-sync-banner/);
  assert.doesNotMatch(loader, /offlineSyncIndicator\./);
  assert.match(loader, /offlineHeaderStatus = Object\.freeze\(\{ visible: needsAttention, message \}\)/);
  assert.match(loader, /new CustomEvent\('figma:offline-header-status-changed', \{ detail: offlineHeaderStatus \}\)/);
  assert.match(loader, /headerStatus: \(\) => offlineHeaderStatus/);
  assert.match(headerAdapter, /win\.FigmaViewerOffline\?\.headerStatus\?\.\(\)/);
  assert.match(headerAdapter, /addEventListener\?\.\(FILE_HEADER_OFFLINE_EVENT, publish\)/);
  assert.match(titleRow, /hidden=\{!snapshot\.offline\.visible\}/);
  assert.match(titleRow, /aria-label=\{snapshot\.offline\.message/);
  assert.match(loader, /retry: retryOfflineSync/);
});

test('offline worker can isolate a native Safari API blackout to one QA tab', () => {
  const worker = fs.readFileSync(
    path.join(__dirname, 'offline-service-worker.js'),
    'utf8',
  );
  assert.match(worker, /FIGMA_QA_SET_API_BLACKOUT/);
  assert.match(worker, /__figma_native_safari_context/);
  assert.match(worker, /\['127\.0\.0\.1', 'localhost', '::1'\]/);
  assert.match(worker, /qaControlAllowed && !!sourceMatches/);
  assert.match(worker, /event\.source\?\.url/);
  assert.match(worker, /contextToken === sourceContextToken/);
  assert.match(worker, /self\.clients\.get\(clientId\)/);
  assert.match(worker, /qaApiBlackouts\.get\(contextToken\)/);
  assert.match(worker, /Native Safari QA API blackout/);
});
