// Durable offline bootstrap cache for API-backed viewer documents.
//
// The realtime outbox preserves local Yjs updates. This companion cache
// preserves the document metadata + baseline manifest required to reopen the
// editor while the API or manifest host is unreachable. Known image/font
// assets are stored as Blobs and rewritten to object URLs during restore.

(function (root, factory) {
  const exported = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = exported;
  } else {
    root.FigmaOfflineDocumentCache = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const DEFAULT_DB_NAME = 'figma-viewer-offline-documents';
  const DB_VERSION = 3;
  const DOCUMENT_STORE = 'documents';
  const REALTIME_STORE = 'realtime-checkpoints';
  const ASSET_STORE = 'assets';
  const PAYLOAD_SHARD_STORE = 'document-payload-shards';
  const PAYLOAD_SHARD_SIZE = 256;
  const PAYLOAD_STORAGE_KIND = 'node-shards-v1';
  const MAX_ASSETS_PER_DOCUMENT = 256;

  function auditLoadingMark(name, value) {
    const mark = typeof globalThis !== 'undefined'
      ? globalThis.FigmaViewerLoadingAuditMark
      : null;
    if (typeof mark !== 'function') return;
    mark(name, value);
  }

  function cloneValue(value) {
    if (typeof structuredClone === 'function') {
      return structuredClone(value);
    }
    return JSON.parse(JSON.stringify(value));
  }

  function requestResult(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('IndexedDB request failed'));
    });
  }

  function transactionDone(transaction) {
    return new Promise((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error || new Error('IndexedDB transaction aborted'));
      transaction.onerror = () => reject(transaction.error || new Error('IndexedDB transaction failed'));
    });
  }

  class MemoryOfflineDocumentStorage {
    constructor() {
      this.documents = new Map();
      this.realtimeStates = new Map();
      this.assets = new Map();
      this.durable = false;
      this.lastError = null;
    }

    async putDocument(record, options = {}) {
      const existing = this.documents.get(record.documentId) || {};
      const next = {
        ...existing,
        ...record,
      };
      // Records read from IndexedDB are already isolated snapshots. Keeping
      // that object by reference avoids cloning a 100MB manifest merely to
      // maintain the same-session emergency fallback. Direct callers retain
      // the defensive-copy default.
      this.documents.set(
        record.documentId,
        options.copy === false ? next : cloneValue(next),
      );
    }

    async getDocument(documentId) {
      const record = this.documents.get(documentId);
      return record ? cloneValue(record) : null;
    }

    async deleteDocument(documentId) {
      this.documents.delete(documentId);
      this.realtimeStates.delete(documentId);
    }

    async putRealtimeState(record, options = {}) {
      this.realtimeStates.set(
        record.documentId,
        options.copy === false ? record : cloneValue(record),
      );
    }

    async getRealtimeState(documentId) {
      const record = this.realtimeStates.get(documentId);
      return record ? cloneValue(record) : null;
    }

    async putAsset(record) {
      this.assets.set(record.url, cloneValue(record));
    }

    async existingAssetUrls(urls) {
      return new Set((urls || []).filter((url) => this.assets.has(url)));
    }

    async getAsset(url) {
      const record = this.assets.get(url);
      return record ? cloneValue(record) : null;
    }
  }

  class IndexedDbOfflineDocumentStorage {
    constructor(options = {}) {
      this.indexedDB = options.indexedDB
        || (typeof indexedDB !== 'undefined' ? indexedDB : null);
      this.dbName = options.dbName || DEFAULT_DB_NAME;
      this.databasePromise = null;
      this.databaseUpgradedFromVersion = null;
      this.shardedDocumentIds = new Set();
      this.durable = true;
      this.lastError = null;
      if (!this.indexedDB || typeof this.indexedDB.open !== 'function') {
        throw new Error('IndexedDB is unavailable');
      }
    }

    async database() {
      if (!this.databasePromise) {
        this.databasePromise = new Promise((resolve, reject) => {
          const request = this.indexedDB.open(this.dbName, DB_VERSION);
          request.onupgradeneeded = (event) => {
            this.databaseUpgradedFromVersion = Number(event?.oldVersion) || 0;
            const database = request.result;
            if (!database.objectStoreNames.contains(DOCUMENT_STORE)) {
              database.createObjectStore(DOCUMENT_STORE, { keyPath: 'documentId' });
            }
            if (!database.objectStoreNames.contains(REALTIME_STORE)) {
              database.createObjectStore(REALTIME_STORE, { keyPath: 'documentId' });
            }
            if (!database.objectStoreNames.contains(ASSET_STORE)) {
              database.createObjectStore(ASSET_STORE, { keyPath: 'url' });
            }
            if (!database.objectStoreNames.contains(PAYLOAD_SHARD_STORE)) {
              const shardStore = database.createObjectStore(PAYLOAD_SHARD_STORE, { keyPath: 'key' });
              shardStore.createIndex('documentId', 'documentId', { unique: false });
            }
          };
          request.onsuccess = () => {
            const database = request.result;
            database.onversionchange = () => database.close();
            resolve(database);
          };
          request.onerror = () => reject(request.error || new Error('Could not open offline document cache'));
          request.onblocked = () => reject(new Error('Offline document cache upgrade is blocked'));
        }).catch((error) => {
          this.lastError = error;
          this.databasePromise = null;
          throw error;
        });
      }
      return this.databasePromise;
    }

    async putDocument(record, options = {}) {
      const database = await this.database();
      const nodes = Array.isArray(record?.payload?.nodes) ? record.payload.nodes : [];
      let existing = null;
      const mayHaveShardedRecord = (
        this.databaseUpgradedFromVersion === null
        || this.databaseUpgradedFromVersion >= 3
        || this.shardedDocumentIds.has(record.documentId)
      );
      const cacheVersion = options.cacheVersion || record.cacheVersion || null;
      if (mayHaveShardedRecord && cacheVersion) {
        const readTransaction = database.transaction(DOCUMENT_STORE, 'readonly');
        existing = await requestResult(
          readTransaction.objectStore(DOCUMENT_STORE).get(record.documentId),
        );
        await transactionDone(readTransaction);
      }
      if (
        existing?.payloadStorage === PAYLOAD_STORAGE_KIND
        && existing.cacheVersion === cacheVersion
      ) {
        const transaction = database.transaction(DOCUMENT_STORE, 'readwrite');
        transaction.objectStore(DOCUMENT_STORE).put({
          ...existing,
          doc: record.doc,
          me: record.me,
          manifestUrl: record.manifestUrl,
          assetUrls: record.assetUrls,
          cachedAt: record.cachedAt,
        });
        await transactionDone(transaction);
        this.shardedDocumentIds.add(record.documentId);
        auditLoadingMark('offlineCachePayloadReused', 1);
        return;
      }
      const generation = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
      const shardCount = Math.ceil(nodes.length / PAYLOAD_SHARD_SIZE);
      let maxShardPutDuration = 0;
      for (let shardIndex = 0; shardIndex < shardCount; shardIndex += 1) {
        const shardStartedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
        const transaction = database.transaction(PAYLOAD_SHARD_STORE, 'readwrite');
        transaction.objectStore(PAYLOAD_SHARD_STORE).put({
          key: `${record.documentId}:${generation}:${shardIndex}`,
          documentId: record.documentId,
          generation,
          index: shardIndex,
          nodes: nodes.slice(
            shardIndex * PAYLOAD_SHARD_SIZE,
            (shardIndex + 1) * PAYLOAD_SHARD_SIZE,
          ),
        });
        await transactionDone(transaction);
        const shardEndedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
        maxShardPutDuration = Math.max(maxShardPutDuration, shardEndedAt - shardStartedAt);
      }
      const transaction = database.transaction(DOCUMENT_STORE, 'readwrite');
      // Realtime state has its own small store. Static bootstrap refreshes no
      // longer need to deserialize the previous giant manifest before every
      // write merely to preserve an unrelated checkpoint.
      transaction.objectStore(DOCUMENT_STORE).put({
        ...record,
        payload: {
          ...record.payload,
          nodes: [],
        },
        payloadStorage: PAYLOAD_STORAGE_KIND,
        payloadShardGeneration: generation,
        payloadShardCount: shardCount,
        payloadNodeCount: nodes.length,
      });
      await transactionDone(transaction);
      this.shardedDocumentIds.add(record.documentId);
      const cleanupTransaction = database.transaction(PAYLOAD_SHARD_STORE, 'readwrite');
      const shardIndex = cleanupTransaction.objectStore(PAYLOAD_SHARD_STORE).index('documentId');
      const shardCursor = shardIndex.openCursor(record.documentId);
      shardCursor.onsuccess = () => {
        const cursor = shardCursor.result;
        if (!cursor) return;
        if (cursor.value?.generation !== generation) {
          cursor.delete();
        }
        cursor.continue();
      };
      await transactionDone(cleanupTransaction).catch(() => {});
      auditLoadingMark('offlineCachePayloadShardCount', shardCount);
      auditLoadingMark('offlineCachePayloadShardMaxPutDuration', maxShardPutDuration);
    }

    async getDocument(documentId) {
      const database = await this.database();
      const transaction = database.transaction(DOCUMENT_STORE, 'readonly');
      const record = await requestResult(
        transaction.objectStore(DOCUMENT_STORE).get(documentId),
      );
      await transactionDone(transaction);
      if (
        !record
        || record.payloadStorage !== PAYLOAD_STORAGE_KIND
        || !record.payloadShardGeneration
      ) {
        return record || null;
      }
      const shardTransaction = database.transaction(PAYLOAD_SHARD_STORE, 'readonly');
      const shardStore = shardTransaction.objectStore(PAYLOAD_SHARD_STORE);
      const shardRequests = [];
      for (let index = 0; index < Number(record.payloadShardCount || 0); index += 1) {
        shardRequests.push(requestResult(shardStore.get(
          `${documentId}:${record.payloadShardGeneration}:${index}`,
        )));
      }
      const shards = await Promise.all(shardRequests);
      await transactionDone(shardTransaction);
      const nodes = shards
        .sort((left, right) => Number(left?.index) - Number(right?.index))
        .flatMap((shard) => Array.isArray(shard?.nodes) ? shard.nodes : []);
      if (nodes.length !== Number(record.payloadNodeCount || 0)) {
        throw new Error('Offline document payload shards are incomplete');
      }
      return {
        ...record,
        payload: {
          ...(record.payload || {}),
          nodes,
        },
      };
    }

    async deleteDocument(documentId) {
      const database = await this.database();
      const transaction = database.transaction(
        [DOCUMENT_STORE, REALTIME_STORE, PAYLOAD_SHARD_STORE],
        'readwrite',
      );
      transaction.objectStore(DOCUMENT_STORE).delete(documentId);
      transaction.objectStore(REALTIME_STORE).delete(documentId);
      const shardIndex = transaction.objectStore(PAYLOAD_SHARD_STORE).index('documentId');
      const shardCursor = shardIndex.openCursor(documentId);
      shardCursor.onsuccess = () => {
        const cursor = shardCursor.result;
        if (!cursor) return;
        cursor.delete();
        cursor.continue();
      };
      await transactionDone(transaction);
      this.shardedDocumentIds.delete(documentId);
    }

    async putRealtimeState(record) {
      const database = await this.database();
      const transaction = database.transaction(REALTIME_STORE, 'readwrite');
      transaction.objectStore(REALTIME_STORE).put(record);
      await transactionDone(transaction);
    }

    async getRealtimeState(documentId) {
      const database = await this.database();
      const transaction = database.transaction(REALTIME_STORE, 'readonly');
      const record = await requestResult(
        transaction.objectStore(REALTIME_STORE).get(documentId),
      );
      await transactionDone(transaction);
      return record || null;
    }

    async putAsset(record) {
      const database = await this.database();
      const transaction = database.transaction(ASSET_STORE, 'readwrite');
      transaction.objectStore(ASSET_STORE).put(record);
      await transactionDone(transaction);
    }

    async existingAssetUrls(urls) {
      const database = await this.database();
      const transaction = database.transaction(ASSET_STORE, 'readonly');
      const keys = await requestResult(transaction.objectStore(ASSET_STORE).getAllKeys());
      await transactionDone(transaction);
      const known = new Set(keys.map(String));
      return new Set((urls || []).filter((url) => known.has(String(url))));
    }

    async getAsset(url) {
      const database = await this.database();
      const transaction = database.transaction(ASSET_STORE, 'readonly');
      const record = await requestResult(transaction.objectStore(ASSET_STORE).get(url));
      await transactionDone(transaction);
      return record || null;
    }
  }

  class ResilientOfflineDocumentStorage {
    constructor(primary, fallback = new MemoryOfflineDocumentStorage()) {
      this.primary = primary || null;
      this.fallback = fallback;
      this.durable = !!primary;
      this.lastError = null;
    }

    async call(method, ...args) {
      if (!this.primary || typeof this.primary[method] !== 'function') {
        throw new Error('Durable offline document storage is unavailable');
      }
      try {
        return await this.primary[method](...args);
      } catch (error) {
        this.durable = false;
        this.lastError = error instanceof Error ? error : new Error(String(error));
        throw this.lastError;
      }
    }

    async putDocument(record, options = {}) {
      try {
        await this.call('putDocument', record, options);
      } catch (_error) {
        await this.fallback.putDocument(record);
        return;
      }
      // Keep the volatile store hot even while IndexedDB is healthy so a
      // later Safari/Quota read failure can recover records written earlier
      // in this session rather than only records written after degradation.
      await this.fallback.putDocument(record, { copy: false }).catch(() => {});
    }

    async getDocument(documentId) {
      try {
        const record = await this.call('getDocument', documentId);
        if (record) {
          await this.fallback.putDocument(record, { copy: false }).catch(() => {});
          return record;
        }
      } catch (_error) { /* fallback below */ }
      return this.fallback.getDocument(documentId);
    }

    async deleteDocument(documentId) {
      await this.fallback.deleteDocument(documentId);
      if (!this.primary) return;
      try {
        await this.call('deleteDocument', documentId);
      } catch (_error) { /* fallback already cleared */ }
    }

    async putRealtimeState(record) {
      try {
        await this.call('putRealtimeState', record);
      } catch (_error) {
        await this.fallback.putRealtimeState(record);
        return;
      }
      await this.fallback.putRealtimeState(record, { copy: false }).catch(() => {});
    }

    async getRealtimeState(documentId) {
      try {
        const record = await this.call('getRealtimeState', documentId);
        if (record) {
          await this.fallback.putRealtimeState(record, { copy: false }).catch(() => {});
          return record;
        }
      } catch (_error) { /* fallback below */ }
      return this.fallback.getRealtimeState(documentId);
    }

    async putAsset(record) {
      try {
        await this.call('putAsset', record);
      } catch (_error) {
        await this.fallback.putAsset(record);
        return;
      }
      await this.fallback.putAsset(record).catch(() => {});
    }

    async existingAssetUrls(urls) {
      if (!this.primary || typeof this.primary.existingAssetUrls !== 'function') {
        return this.fallback.existingAssetUrls(urls);
      }
      try {
        return await this.call('existingAssetUrls', urls);
      } catch (_error) {
        return this.fallback.existingAssetUrls(urls);
      }
    }

    async getAsset(url) {
      try {
        const record = await this.call('getAsset', url);
        if (record) {
          await this.fallback.putAsset(record).catch(() => {});
          return record;
        }
      } catch (_error) { /* fallback below */ }
      return this.fallback.getAsset(url);
    }
  }

  function createBrowserOfflineDocumentStorage(options = {}) {
    let primary = null;
    try {
      primary = new IndexedDbOfflineDocumentStorage(options);
    } catch (_error) {
      primary = null;
    }
    return new ResilientOfflineDocumentStorage(primary);
  }

  function assetUrlsForPayload(payload) {
    const urls = new Set();
    const add = (value) => {
      const url = String(value || '').trim();
      if (!url || /^(?:data|blob):/i.test(url)) return;
      urls.add(url);
    };
    Object.values(payload?.imageMap || {}).forEach(add);
    add(payload?.preview?.thumbnailDataUrl);
    const css = String(payload?.fontFaceCss || '');
    const pattern = /url\(\s*(['"]?)(.*?)\1\s*\)/g;
    let match;
    while ((match = pattern.exec(css))) add(match[2]);
    return Array.from(urls);
  }

  function rewritePayloadAssets(payload, replacements) {
    const next = cloneValue(payload);
    if (!replacements || replacements.size === 0) return next;
    if (next.imageMap && typeof next.imageMap === 'object') {
      Object.entries(next.imageMap).forEach(([key, value]) => {
        if (replacements.has(value)) next.imageMap[key] = replacements.get(value);
      });
    }
    if (
      next.preview
      && typeof next.preview === 'object'
      && replacements.has(next.preview.thumbnailDataUrl)
    ) {
      next.preview.thumbnailDataUrl = replacements.get(next.preview.thumbnailDataUrl);
    }
    if (typeof next.fontFaceCss === 'string') {
      for (const [source, replacement] of replacements) {
        next.fontFaceCss = next.fontFaceCss.split(source).join(replacement);
      }
    }
    return next;
  }

  class OfflineDocumentCache {
    constructor(options = {}) {
      this.storage = options.storage || createBrowserOfflineDocumentStorage(options);
      this.fetchFn = options.fetchFn
        || (typeof fetch === 'function' ? (...args) => fetch(...args) : null);
      this.createObjectURL = options.createObjectURL
        || (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
          ? (blob) => URL.createObjectURL(blob)
          : null);
    }

    async save(input = {}) {
      auditLoadingMark('offlineCacheSaveStartedAt');
      const documentId = String(input.documentId || input.doc?.id || '').trim();
      if (!documentId || !input.doc || !input.payload) {
        throw new TypeError('Offline document cache requires documentId, doc, and payload');
      }
      const assetUrls = assetUrlsForPayload(input.payload);
      auditLoadingMark('offlineCacheAssetUrlCount', assetUrls.length);
      auditLoadingMark('offlineCacheRecordReadyAt');
      const record = {
        documentId,
        doc: input.doc,
        me: input.me || null,
        manifestUrl: input.manifestUrl || null,
        payload: input.payload,
        assetUrls,
        cachedAt: Date.now(),
        cacheVersion: input.cacheVersion || null,
      };
      await this.storage.putDocument(record, {
        cacheVersion: record.cacheVersion,
      });
      auditLoadingMark('offlineCacheDocumentStoredAt');
      const existingAssetUrls = typeof this.storage.existingAssetUrls === 'function'
        ? await this.storage.existingAssetUrls(assetUrls).catch(() => new Set())
        : new Set();
      const assetResults = await Promise.all(assetUrls.map(async (url, index) => {
        if (existingAssetUrls.has(url)) return { url, ready: true };
        if (typeof this.storage.existingAssetUrls === 'function') {
          if (!this.fetchFn || index >= MAX_ASSETS_PER_DOCUMENT) {
            return { url, ready: false };
          }
          try {
            const response = await this.fetchFn(url, { cache: 'force-cache' });
            if (!response?.ok) throw new Error(`asset ${response?.status || 0}`);
            const blob = await response.blob();
            await this.storage.putAsset({
              url,
              blob,
              contentType: response.headers?.get?.('content-type') || blob.type || '',
              cachedAt: Date.now(),
            });
            return { url, ready: true };
          } catch (_error) {
            return { url, ready: false };
          }
        }
        const existingAsset = await this.storage.getAsset(url).catch(() => null);
        if (existingAsset?.blob) return { url, ready: true };
        if (!this.fetchFn || index >= MAX_ASSETS_PER_DOCUMENT) {
          return { url, ready: false };
        }
        try {
          const response = await this.fetchFn(url, { cache: 'force-cache' });
          if (!response?.ok) throw new Error(`asset ${response?.status || 0}`);
          const blob = await response.blob();
          await this.storage.putAsset({
            url,
            blob,
            contentType: response.headers?.get?.('content-type') || blob.type || '',
            cachedAt: Date.now(),
          });
          return { url, ready: true };
        } catch (_error) {
          return { url, ready: false };
        }
      }));
      auditLoadingMark('offlineCacheAssetsSettledAt');
      const failedAssetUrls = assetResults
        .filter((result) => result.ready !== true)
        .map((result) => result.url);
      const cachedAssetCount = assetUrls.length - failedAssetUrls.length;
      auditLoadingMark('offlineCacheSaveReturnedAt');
      return {
        documentId,
        cachedAt: record.cachedAt,
        assetCount: assetUrls.length,
        cachedAssetCount,
        failedAssetCount: failedAssetUrls.length,
        failedAssetUrls,
        assetsReady: failedAssetUrls.length === 0,
        assetLimitExceeded: assetUrls.length > MAX_ASSETS_PER_DOCUMENT,
        durable: this.storage.durable === true,
      };
    }

    async saveRealtimeState(input = {}) {
      const documentId = String(input.documentId || '').trim();
      const source = input.realtimeState;
      const realtimeState = source instanceof Uint8Array
        ? source
        : (source instanceof ArrayBuffer ? new Uint8Array(source) : null);
      if (!documentId || !realtimeState || realtimeState.byteLength === 0) {
        throw new TypeError('Realtime offline checkpoint requires documentId and non-empty bytes');
      }
      const realtimeStateAt = Date.now();
      const record = {
        documentId,
        realtimeState: cloneValue(realtimeState),
        realtimeStateAt,
        realtimeDocumentRevision: input.documentRevision ?? null,
      };
      if (typeof this.storage.putRealtimeState === 'function') {
        await this.storage.putRealtimeState(record);
      } else {
        // Compatibility for custom third-party storage adapters.
        const existing = await this.storage.getDocument(documentId).catch(() => null);
        await this.storage.putDocument({ ...(existing || {}), ...record });
      }
      return {
        documentId,
        realtimeStateAt,
        byteLength: realtimeState.byteLength,
        durable: this.storage.durable === true,
      };
    }

    async loadRealtimeState(documentId) {
      const id = String(documentId || '').trim();
      if (!id) return null;
      let record = typeof this.storage.getRealtimeState === 'function'
        ? await this.storage.getRealtimeState(id)
        : null;
      if (!record) {
        // Lazy one-time migration from v1, where checkpoints lived inside the
        // giant static manifest record. Future loads use the dedicated store.
        const legacyRecord = await this.storage.getDocument(id).catch(() => null);
        if (legacyRecord?.realtimeState) {
          record = {
            documentId: id,
            realtimeState: legacyRecord.realtimeState,
            realtimeStateAt: legacyRecord.realtimeStateAt,
            realtimeDocumentRevision: legacyRecord.realtimeDocumentRevision,
          };
          if (typeof this.storage.putRealtimeState === 'function') {
            await this.storage.putRealtimeState(record).catch(() => {});
          }
        }
      }
      const source = record?.realtimeState;
      const realtimeState = source instanceof Uint8Array
        ? source
        : (source instanceof ArrayBuffer ? new Uint8Array(source) : null);
      if (!realtimeState || realtimeState.byteLength === 0) return null;
      return {
        documentId: id,
        realtimeState: cloneValue(realtimeState),
        realtimeStateAt: Number(record.realtimeStateAt) || null,
        documentRevision: record.realtimeDocumentRevision ?? null,
        durable: this.storage.durable === true,
      };
    }

    async load(documentId, options = {}) {
      const id = String(documentId || '').trim();
      if (!id) return null;
      const [record, checkpoint] = await Promise.all([
        this.storage.getDocument(id),
        typeof this.storage.getRealtimeState === 'function'
          ? this.storage.getRealtimeState(id).catch(() => null)
          : Promise.resolve(null),
      ]);
      if (!record?.payload || !record?.doc) return null;
      // Document roles and /me metadata belong to the account that cached
      // them. Reject mismatches before loading blobs or creating object URLs.
      if (options.userId !== undefined) {
        const userId = String(options.userId || '').trim();
        if (!userId || String(record.me?.id || '') !== userId) return null;
      }
      const replacements = new Map();
      const objectUrls = [];
      const failedAssetUrls = [];
      if (this.createObjectURL) {
        for (const url of record.assetUrls || []) {
          const asset = await this.storage.getAsset(url);
          if (!asset?.blob) {
            failedAssetUrls.push(url);
            continue;
          }
          try {
            const objectUrl = this.createObjectURL(asset.blob);
            replacements.set(url, objectUrl);
            objectUrls.push(objectUrl);
          } catch (_error) {
            failedAssetUrls.push(url);
          }
        }
      } else {
        failedAssetUrls.push(...(record.assetUrls || []));
      }
      const assetCount = record.assetUrls?.length || 0;
      return {
        ...record,
        ...(checkpoint?.realtimeState ? {
          realtimeState: cloneValue(checkpoint.realtimeState),
          realtimeStateAt: Number(checkpoint.realtimeStateAt) || null,
          realtimeDocumentRevision: checkpoint.realtimeDocumentRevision ?? null,
        } : {}),
        doc: cloneValue(record.doc),
        me: record.me ? cloneValue(record.me) : null,
        payload: rewritePayloadAssets(record.payload, replacements),
        objectUrls,
        assetCount,
        cachedAssetCount: assetCount - failedAssetUrls.length,
        failedAssetCount: failedAssetUrls.length,
        failedAssetUrls,
        assetsReady: failedAssetUrls.length === 0,
        durable: this.storage.durable === true,
      };
    }

    async delete(documentId) {
      await this.storage.deleteDocument(String(documentId || '').trim());
    }
  }

  return {
    OfflineDocumentCache,
    MemoryOfflineDocumentStorage,
    IndexedDbOfflineDocumentStorage,
    ResilientOfflineDocumentStorage,
    createBrowserOfflineDocumentStorage,
    assetUrlsForPayload,
    rewritePayloadAssets,
  };
});
