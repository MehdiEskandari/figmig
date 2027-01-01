// Durable at-least-once outbox for browser Yjs updates.
//
// Local edits are written to IndexedDB before they are handed to
// RealtimeSync. Entries are removed only after sendUpdate resolves
// from ACK_SEQ. Re-sending after an ACK-loss is safe because Yjs
// updates are idempotent.

(function (root, factory) {
  const exported = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = exported;
  } else {
    root.FigmaRealtimeOutbox = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const DEFAULT_DB_NAME = 'figma-viewer-realtime';
  const DB_VERSION = 1;
  const UPDATE_STORE = 'pending-yjs-updates';
  const CONFLICT_STORE = 'quarantined-yjs-updates';
  const DEFAULT_BATCH_SIZE = 128;
  const QUARANTINE_FENCE_PREFIX = 'figma.realtime.outbox-quarantine.';

  function scopeKey(documentId, pageId) {
    const doc = String(documentId || '').trim();
    const page = String(pageId || '').trim();
    if (!doc || !page) {
      throw new TypeError('Realtime outbox requires documentId and pageId');
    }
    return `${doc}\u0000${page}`;
  }

  function copyBytes(value) {
    if (!(value instanceof Uint8Array)) {
      throw new TypeError('Realtime outbox updates must be Uint8Array values');
    }
    return value.slice();
  }

  function bytesToBuffer(value) {
    const bytes = copyBytes(value);
    return bytes.buffer;
  }

  function storedBytesView(value) {
    if (value instanceof Uint8Array) return value;
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    if (ArrayBuffer.isView(value)) {
      return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    }
    throw new TypeError('Stored realtime outbox update is not binary');
  }

  function storedBytes(value) {
    return storedBytesView(value).slice();
  }

  function randomId() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  }

  function cloneEntry(entry, options = {}) {
    return {
      ...entry,
      update: options.copyUpdate === false
        ? storedBytesView(entry.update)
        : storedBytes(entry.update),
    };
  }

  function sortEntries(entries) {
    return entries.sort((left, right) => (
      Number(left.createdAt || 0) - Number(right.createdAt || 0)
      || String(left.id || '').localeCompare(String(right.id || ''))
    ));
  }

  function quarantineEntryIds(metadata) {
    const ids = Array.isArray(metadata?.entryIds)
      ? metadata.entryIds.map((id) => String(id || '')).filter(Boolean)
      : [];
    return ids.length > 0 ? new Set(ids) : null;
  }

  class MemoryRealtimeOutboxStorage {
    constructor() {
      this._entries = new Map();
      this._conflicts = new Map();
      this.durable = false;
      this.lastError = null;
    }

    async put(entry, options = {}) {
      this._entries.set(entry.id, cloneEntry(entry, options));
    }

    async list(key, options = {}) {
      return sortEntries(
        Array.from(this._entries.values())
          .filter((entry) => entry.scopeKey === key)
          .map((entry) => cloneEntry(entry, options)),
      );
    }

    async deleteMany(ids) {
      for (const id of ids || []) this._entries.delete(id);
    }

    async count(key) {
      let count = 0;
      for (const entry of this._entries.values()) {
        if (entry.scopeKey === key) count += 1;
      }
      return count;
    }

    async quarantine(key, metadata = {}) {
      const entryIds = quarantineEntryIds(metadata);
      const entries = (await this.list(key, { copyUpdate: false }))
        .filter((entry) => !entryIds || entryIds.has(entry.id));
      for (const entry of entries) {
        this._conflicts.set(entry.id, {
          ...cloneEntry(entry),
          quarantinedAt: Number(metadata.quarantinedAt) || Date.now(),
          reason: String(metadata.reason || 'revision-changed'),
          revision: metadata.revision ?? null,
        });
        this._entries.delete(entry.id);
      }
      return entries.length;
    }

    async listConflicts(key, options = {}) {
      return sortEntries(
        Array.from(this._conflicts.values())
          .filter((entry) => entry.scopeKey === key)
          .map((entry) => cloneEntry(entry, options)),
      );
    }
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

  class IndexedDbRealtimeOutboxStorage {
    constructor(options = {}) {
      this._indexedDB = options.indexedDB
        || (typeof indexedDB !== 'undefined' ? indexedDB : null);
      this._dbName = options.dbName || DEFAULT_DB_NAME;
      this._databasePromise = null;
      this.durable = true;
      this.lastError = null;
      if (!this._indexedDB || typeof this._indexedDB.open !== 'function') {
        throw new Error('IndexedDB is unavailable');
      }
    }

    async _database() {
      if (!this._databasePromise) {
        this._databasePromise = new Promise((resolve, reject) => {
          const request = this._indexedDB.open(this._dbName, DB_VERSION);
          request.onupgradeneeded = () => {
            const database = request.result;
            if (!database.objectStoreNames.contains(UPDATE_STORE)) {
              const store = database.createObjectStore(UPDATE_STORE, { keyPath: 'id' });
              store.createIndex('scopeKey', 'scopeKey', { unique: false });
            }
            if (!database.objectStoreNames.contains(CONFLICT_STORE)) {
              const store = database.createObjectStore(CONFLICT_STORE, { keyPath: 'id' });
              store.createIndex('scopeKey', 'scopeKey', { unique: false });
            }
          };
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error || new Error('Could not open realtime outbox'));
          request.onblocked = () => reject(new Error('Realtime outbox upgrade is blocked'));
        }).catch((error) => {
          this.lastError = error;
          this._databasePromise = null;
          throw error;
        });
      }
      return this._databasePromise;
    }

    async put(entry) {
      const database = await this._database();
      const transaction = database.transaction(UPDATE_STORE, 'readwrite');
      transaction.objectStore(UPDATE_STORE).put({
        ...entry,
        update: bytesToBuffer(entry.update),
      });
      await transactionDone(transaction);
    }

    async list(key, options = {}) {
      const database = await this._database();
      const transaction = database.transaction(UPDATE_STORE, 'readonly');
      const rows = await requestResult(
        transaction.objectStore(UPDATE_STORE).index('scopeKey').getAll(key),
      );
      await transactionDone(transaction);
      return sortEntries((rows || []).map((entry) => cloneEntry(entry, options)));
    }

    async deleteMany(ids) {
      if (!ids || ids.length === 0) return;
      const database = await this._database();
      const transaction = database.transaction(UPDATE_STORE, 'readwrite');
      const store = transaction.objectStore(UPDATE_STORE);
      for (const id of ids) store.delete(id);
      await transactionDone(transaction);
    }

    async count(key) {
      const database = await this._database();
      const transaction = database.transaction(UPDATE_STORE, 'readonly');
      const count = await requestResult(
        transaction.objectStore(UPDATE_STORE).index('scopeKey').count(key),
      );
      await transactionDone(transaction);
      return Number(count) || 0;
    }

    async quarantine(key, metadata = {}) {
      const entryIds = quarantineEntryIds(metadata);
      const entries = (await this.list(key))
        .filter((entry) => !entryIds || entryIds.has(entry.id));
      if (entries.length === 0) return 0;
      const database = await this._database();
      const transaction = database.transaction([UPDATE_STORE, CONFLICT_STORE], 'readwrite');
      const pending = transaction.objectStore(UPDATE_STORE);
      const conflicts = transaction.objectStore(CONFLICT_STORE);
      for (const entry of entries) {
        conflicts.put({
          ...entry,
          update: bytesToBuffer(entry.update),
          quarantinedAt: Number(metadata.quarantinedAt) || Date.now(),
          reason: String(metadata.reason || 'revision-changed'),
          revision: metadata.revision ?? null,
        });
        pending.delete(entry.id);
      }
      await transactionDone(transaction);
      return entries.length;
    }

    async listConflicts(key, options = {}) {
      const database = await this._database();
      const transaction = database.transaction(CONFLICT_STORE, 'readonly');
      const rows = await requestResult(
        transaction.objectStore(CONFLICT_STORE).index('scopeKey').getAll(key),
      );
      await transactionDone(transaction);
      return sortEntries((rows || []).map((entry) => cloneEntry(entry, options)));
    }
  }

  class ResilientRealtimeOutboxStorage {
    constructor(primary, fallback = new MemoryRealtimeOutboxStorage(), options = {}) {
      this._primary = primary || null;
      this._fallback = fallback;
      this._durableEntryScopes = new Map();
      this._volatileEntryScopes = new Map();
      this._quarantineFenceStorage = options.quarantineFenceStorage || null;
      this.durable = !!primary;
      this.lastError = null;
    }

    _quarantineFenceKey(key) {
      return `${QUARANTINE_FENCE_PREFIX}${encodeURIComponent(String(key || ''))}`;
    }

    _readQuarantineFence(key) {
      if (!this._quarantineFenceStorage) return null;
      const fenceKey = this._quarantineFenceKey(key);
      try {
        const raw = this._quarantineFenceStorage.getItem(fenceKey);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        const entryIds = Array.isArray(parsed?.entryIds)
          ? parsed.entryIds.map((id) => String(id || '')).filter(Boolean)
          : [];
        if (entryIds.length === 0) {
          this._quarantineFenceStorage.removeItem(fenceKey);
          return null;
        }
        return {
          entryIds,
          metadata: {
            reason: String(parsed?.metadata?.reason || 'revision-changed'),
            revision: parsed?.metadata?.revision ?? null,
            source: parsed?.metadata?.source == null
              ? null
              : String(parsed.metadata.source),
            quarantinedAt: Number(parsed?.metadata?.quarantinedAt) || Date.now(),
          },
        };
      } catch (_error) {
        return null;
      }
    }

    _writeQuarantineFence(key, entryIds, metadata = {}) {
      if (!this._quarantineFenceStorage || entryIds.length === 0) return false;
      try {
        this._quarantineFenceStorage.setItem(this._quarantineFenceKey(key), JSON.stringify({
          entryIds: entryIds.map((id) => String(id)),
          metadata: {
            reason: String(metadata.reason || 'revision-changed'),
            revision: metadata.revision ?? null,
            source: metadata.source == null ? null : String(metadata.source),
            quarantinedAt: Number(metadata.quarantinedAt) || Date.now(),
          },
        }));
        return true;
      } catch (_error) {
        return false;
      }
    }

    _clearQuarantineFence(key) {
      if (!this._quarantineFenceStorage) return;
      try {
        this._quarantineFenceStorage.removeItem(this._quarantineFenceKey(key));
      } catch (_error) {
        // A failed cleanup leaves the conservative stale-entry fence in place.
      }
    }

    async _primaryCall(method, ...args) {
      if (!this._primary || typeof this._primary[method] !== 'function') {
        throw new Error('Durable realtime storage is unavailable');
      }
      try {
        return await this._primary[method](...args);
      } catch (error) {
        this.durable = false;
        this.lastError = error instanceof Error ? error : new Error(String(error));
        throw this.lastError;
      }
    }

    async put(entry) {
      try {
        await this._primaryCall('put', entry);
      } catch (_error) {
        this._durableEntryScopes.delete(entry.id);
        this._volatileEntryScopes.set(entry.id, entry.scopeKey);
        await this._fallback.put(entry, { copyUpdate: false });
        return;
      }
      await this._fallback.put(entry, { copyUpdate: false });
      this._durableEntryScopes.set(entry.id, entry.scopeKey);
      this._volatileEntryScopes.delete(entry.id);
    }

    async list(key, options = {}) {
      const quarantineFence = this._readQuarantineFence(key);
      const fencedIds = new Set(quarantineFence?.entryIds || []);
      let durableEntries = [];
      let durableListSucceeded = false;
      try {
        durableEntries = await this._primaryCall('list', key, { copyUpdate: false });
        durableListSucceeded = true;
      } catch (_error) {
        durableEntries = [];
      }
      if (quarantineFence && durableListSucceeded) {
        let durableQuarantineSucceeded = false;
        try {
          await this._primaryCall('quarantine', key, {
            ...quarantineFence.metadata,
            entryIds: quarantineFence.entryIds,
          });
          durableQuarantineSucceeded = true;
        } catch (_error) {
          // The persisted fence continues to suppress only these stale rows.
        }
        try {
          await this._fallback.quarantine(key, {
            ...quarantineFence.metadata,
            entryIds: quarantineFence.entryIds,
          });
          if (durableQuarantineSucceeded) this._clearQuarantineFence(key);
        } catch (_error) {
          // Keep the fence until both stores have moved the stale rows.
        }
        durableEntries = durableEntries.filter((entry) => !fencedIds.has(entry.id));
      }
      let volatileEntries = await this._fallback.list(key, { copyUpdate: false });
      if (fencedIds.size > 0) {
        volatileEntries = volatileEntries.filter((entry) => !fencedIds.has(entry.id));
      }
      if (durableListSucceeded) {
        const durableIds = new Set(durableEntries.map((entry) => entry.id));
        const acknowledgedMirrorIds = volatileEntries
          .filter((entry) => (
            this._durableEntryScopes.get(entry.id) === key
            && !durableIds.has(entry.id)
          ))
          .map((entry) => entry.id);
        if (acknowledgedMirrorIds.length > 0) {
          await this._fallback.deleteMany(acknowledgedMirrorIds);
          for (const id of acknowledgedMirrorIds) {
            this._durableEntryScopes.delete(id);
            this._volatileEntryScopes.delete(id);
          }
        }
        for (const entry of durableEntries) {
          await this._fallback.put(entry, { copyUpdate: false });
          this._durableEntryScopes.set(entry.id, entry.scopeKey);
        }
        volatileEntries = await this._fallback.list(key, { copyUpdate: false });
      }
      const merged = new Map();
      for (const entry of [...durableEntries, ...volatileEntries]) {
        merged.set(entry.id, entry);
      }
      return sortEntries(Array.from(merged.values()).map((entry) => cloneEntry(entry, options)));
    }

    async deleteMany(ids) {
      const entryIds = Array.from(ids || []);
      const forgetEntries = () => {
        for (const id of entryIds) {
          this._durableEntryScopes.delete(id);
          this._volatileEntryScopes.delete(id);
        }
      };
      if (!this._primary) {
        await this._fallback.deleteMany(entryIds);
        forgetEntries();
        return;
      }
      try {
        await this._primaryCall('deleteMany', entryIds);
      } catch (error) {
        const hasDurableMirror = entryIds.some((id) => this._durableEntryScopes.has(id));
        if (hasDurableMirror) throw error;
        await this._fallback.deleteMany(entryIds);
        forgetEntries();
        return;
      }
      await this._fallback.deleteMany(entryIds);
      forgetEntries();
    }

    async count(key) {
      const quarantineFence = this._readQuarantineFence(key);
      if (quarantineFence) {
        return (await this.list(key, { copyUpdate: false })).length;
      }
      try {
        const durableCount = Number(await this._primaryCall('count', key)) || 0;
        let volatileCount = 0;
        for (const scope of this._volatileEntryScopes.values()) {
          if (scope === key) volatileCount += 1;
        }
        return durableCount + volatileCount;
      } catch (_error) {
        return this._fallback.count(key);
      }
    }

    async quarantine(key, metadata = {}) {
      const before = await this.list(key);
      const entryIds = before.map((entry) => entry.id);
      const quarantineMetadata = {
        ...metadata,
        entryIds,
      };
      let primaryError = null;
      try {
        await this._primaryCall('quarantine', key, quarantineMetadata);
      } catch (error) {
        // Volatile entries are still quarantined below.
        if (this._primary) primaryError = error;
      }
      const fencePersisted = primaryError
        ? this._writeQuarantineFence(key, entryIds, metadata)
        : false;
      await this._fallback.quarantine(key, quarantineMetadata);
      for (const entry of before) {
        this._durableEntryScopes.delete(entry.id);
        this._volatileEntryScopes.delete(entry.id);
      }
      if (!primaryError) this._clearQuarantineFence(key);
      if (primaryError && !fencePersisted) throw primaryError;
      return before.length;
    }

    async listConflicts(key, options = {}) {
      let durableEntries = [];
      try {
        durableEntries = await this._primaryCall('listConflicts', key, { copyUpdate: false });
      } catch (_error) {
        durableEntries = [];
      }
      const volatileEntries = await this._fallback.listConflicts(key, { copyUpdate: false });
      const merged = new Map();
      for (const entry of [...durableEntries, ...volatileEntries]) {
        merged.set(entry.id, entry);
      }
      return sortEntries(Array.from(merged.values()).map((entry) => cloneEntry(entry, options)));
    }
  }

  function createBrowserRealtimeOutboxStorage(options = {}) {
    let primary = null;
    let quarantineFenceStorage = options.quarantineFenceStorage
      || options.localStorage
      || null;
    try {
      primary = new IndexedDbRealtimeOutboxStorage(options);
    } catch (_error) {
      primary = null;
    }
    if (!quarantineFenceStorage && typeof localStorage !== 'undefined') {
      try {
        quarantineFenceStorage = localStorage;
      } catch (_error) {
        quarantineFenceStorage = null;
      }
    }
    return new ResilientRealtimeOutboxStorage(
      primary,
      new MemoryRealtimeOutboxStorage(),
      { quarantineFenceStorage },
    );
  }

  class DurableRealtimeOutbox {
    constructor(options = {}) {
      this.documentId = String(options.documentId || '').trim();
      this.pageId = String(options.pageId || '').trim();
      this.scopeKey = scopeKey(this.documentId, this.pageId);
      this._storage = options.storage || createBrowserRealtimeOutboxStorage();
      this._mergeUpdates = typeof options.mergeUpdates === 'function'
        ? options.mergeUpdates
        : null;
      this._onStateChange = typeof options.onStateChange === 'function'
        ? options.onStateChange
        : null;
      this._onEntriesAcknowledged = typeof options.onEntriesAcknowledged === 'function'
        ? options.onEntriesAcknowledged
        : null;
      this._now = typeof options.now === 'function' ? options.now : Date.now;
      this._idFactory = typeof options.idFactory === 'function' ? options.idFactory : randomId;
      this._batchSize = Number.isFinite(options.batchSize) && options.batchSize > 0
        ? Math.floor(options.batchSize)
        : DEFAULT_BATCH_SIZE;
      this._maxUpdateBytes = Number.isFinite(options.maxUpdateBytes) && options.maxUpdateBytes > 0
        ? Math.floor(options.maxUpdateBytes)
        : Infinity;
      this._pendingCount = 0;
      this._state = 'idle';
      this._lastError = null;
      this._flushPromise = null;
      this._suspended = false;
    }

    get pendingCount() {
      return this._pendingCount;
    }

    get state() {
      return this._state;
    }

    snapshot() {
      return {
        documentId: this.documentId,
        pageId: this.pageId,
        pendingCount: this._pendingCount,
        state: this._state,
        durable: this._storage.durable !== false,
        storageError: this._storage.lastError
          ? String(this._storage.lastError.message || this._storage.lastError)
          : null,
        lastError: this._lastError ? String(this._lastError.message || this._lastError) : null,
      };
    }

    async refresh() {
      this._pendingCount = await this._storage.count(this.scopeKey);
      this._emit(this._pendingCount > 0 ? 'pending' : 'synced');
      return this.snapshot();
    }

    async enqueue(update, metadata = {}) {
      const bytes = copyBytes(update);
      if (bytes.length === 0) return null;
      const entry = {
        id: String(this._idFactory()),
        scopeKey: this.scopeKey,
        documentId: this.documentId,
        pageId: this.pageId,
        update: bytes,
        createdAt: Number(this._now()) || Date.now(),
        origin: metadata.origin == null ? null : String(metadata.origin),
        mutationToken: metadata.mutationToken == null
          ? null
          : String(metadata.mutationToken),
      };
      await this._storage.put(entry);
      this._pendingCount = await this._storage.count(this.scopeKey);
      this._emit('pending');
      return cloneEntry(entry);
    }

    async restore(applyUpdate) {
      if (typeof applyUpdate !== 'function') {
        throw new TypeError('restore() requires an applyUpdate callback');
      }
      const restoreStartedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const entries = await this._storage.list(this.scopeKey, { copyUpdate: false });
      const listedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
      let mergeMs = 0;
      let applyMs = 0;
      let restoredByteLength = 0;
      let batchCount = 0;
      for (let index = 0; index < entries.length; index += this._batchSize) {
        const batch = entries.slice(index, index + this._batchSize);
        restoredByteLength += batch.reduce(
          (total, entry) => total + storedBytesView(entry.update).byteLength,
          0,
        );
        const mergeStartedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
        const update = this._mergedUpdate(batch);
        const mergedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
        mergeMs += mergedAt - mergeStartedAt;
        if (update.length > 0) {
          applyUpdate(update, batch.map((entry) => entry.id));
          const appliedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
          applyMs += appliedAt - mergedAt;
        }
        batchCount += 1;
      }
      this._pendingCount = entries.length;
      this._emit(entries.length > 0 ? 'pending' : 'synced');
      const returnedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
      return {
        restored: entries.length,
        pendingCount: entries.length,
        restoredByteLength,
        batchCount,
        storageListMs: listedAt - restoreStartedAt,
        mergeMs,
        applyMs,
        totalMs: returnedAt - restoreStartedAt,
      };
    }

    flush(sendUpdate) {
      if (typeof sendUpdate !== 'function') {
        return Promise.reject(new TypeError('flush() requires a sendUpdate callback'));
      }
      if (this._suspended) {
        return Promise.resolve({ sent: 0, pendingCount: this._pendingCount, suspended: true });
      }
      if (this._flushPromise) return this._flushPromise;
      this._flushPromise = this._flush(sendUpdate).finally(() => {
        this._flushPromise = null;
      });
      return this._flushPromise;
    }

    async _flush(sendUpdate) {
      let sent = 0;
      this._emit('syncing');
      while (!this._suspended) {
        const entries = await this._storage.list(this.scopeKey, { copyUpdate: false });
        if (entries.length === 0) break;
        let batch;
        try {
          const prepared = this._transportBatch(entries);
          batch = prepared.entries;
          await sendUpdate(prepared.update, batch.map(cloneEntry));
        } catch (error) {
          this._pendingCount = await this._storage.count(this.scopeKey);
          this._lastError = error instanceof Error ? error : new Error(String(error));
          this._emit('pending');
          throw this._lastError;
        }
        try {
          await this._storage.deleteMany(batch.map((entry) => entry.id));
        } catch (error) {
          this._pendingCount = await this._storage.count(this.scopeKey);
          this._lastError = error instanceof Error ? error : new Error(String(error));
          this._emit('pending');
          throw this._lastError;
        }
        sent += batch.length;
        const remainingEntries = await this._storage.list(this.scopeKey, { copyUpdate: false });
        this._emitEntriesAcknowledged(batch, remainingEntries);
        this._pendingCount = remainingEntries.length;
        this._lastError = null;
        this._emit(this._pendingCount > 0 ? 'syncing' : 'synced');
      }
      this._pendingCount = await this._storage.count(this.scopeKey);
      this._emit(this._pendingCount > 0 ? 'pending' : 'synced');
      return { sent, pendingCount: this._pendingCount, suspended: this._suspended };
    }

    async quarantine(metadata = {}) {
      this._suspended = true;
      const count = await this._storage.quarantine(this.scopeKey, {
        ...metadata,
        quarantinedAt: Number(this._now()) || Date.now(),
      });
      this._pendingCount = 0;
      this._emit('conflict');
      return { quarantined: count, pendingCount: 0 };
    }

    async listConflicts() {
      return this._storage.listConflicts(this.scopeKey);
    }

    _transportBatch(entries) {
      const batch = [];
      let inputBytes = 0;
      for (const entry of entries.slice(0, this._mergeUpdates ? this._batchSize : 1)) {
        const size = storedBytesView(entry.update).byteLength;
        if (inputBytes + size > this._maxUpdateBytes) {
          if (batch.length) break;
          // Retain the original durable record and pending/error status. A
          // known oversized update cannot be sent by this transport; merging
          // it again on every keystroke only stalls the editor and allocates
          // another full payload. Local restore remains unrestricted.
          throw new RangeError(`Realtime outbox update exceeds transport limit (${size} > ${this._maxUpdateBytes} bytes); changes remain pending`);
        }
        batch.push(entry);
        inputBytes += size;
      }
      let update = this._mergedUpdate(batch);
      // Yjs merge encoding is not guaranteed to be smaller than its inputs.
      // Reduce complete entries, never cut an encoded update into byte chunks.
      while (update.byteLength > this._maxUpdateBytes && batch.length > 1) {
        batch.splice(Math.ceil(batch.length / 2));
        update = this._mergedUpdate(batch);
      }
      if (update.byteLength > this._maxUpdateBytes) {
        throw new RangeError(`Realtime outbox update exceeds transport limit (${update.byteLength} > ${this._maxUpdateBytes} bytes); changes remain pending`);
      }
      return { entries: batch, update };
    }

    _mergedUpdate(entries) {
      const updates = entries.map((entry) => storedBytesView(entry.update));
      if (updates.length === 0) return new Uint8Array(0);
      if (updates.length === 1 || !this._mergeUpdates) return updates[0];
      return storedBytesView(this._mergeUpdates(updates));
    }

    _emit(state) {
      this._state = state;
      if (!this._onStateChange) return;
      try {
        this._onStateChange(this.snapshot());
      } catch (_error) {
        // Status observers must never interfere with persistence.
      }
    }

    _emitEntriesAcknowledged(entries, pendingEntries = []) {
      if (!this._onEntriesAcknowledged) return;
      const pendingTokens = new Set(
        (pendingEntries || [])
          .map((entry) => String(entry?.mutationToken || '').trim())
          .filter(Boolean),
      );
      const acknowledgedEntries = [];
      const acknowledgedTokenIndexes = new Map();
      for (const entry of entries || []) {
        const token = String(entry?.mutationToken || '').trim();
        if (!token) {
          acknowledgedEntries.push(cloneEntry(entry));
          continue;
        }
        if (pendingTokens.has(token)) continue;
        const priorIndex = acknowledgedTokenIndexes.get(token);
        if (priorIndex == null) {
          acknowledgedTokenIndexes.set(token, acknowledgedEntries.length);
          acknowledgedEntries.push(cloneEntry(entry));
        } else {
          acknowledgedEntries[priorIndex] = cloneEntry(entry);
        }
      }
      if (acknowledgedEntries.length === 0) return;
      try {
        this._onEntriesAcknowledged(acknowledgedEntries);
      } catch (_error) {
        // ACK observers must never interfere with durable outbox deletion.
      }
    }
  }

  return {
    DurableRealtimeOutbox,
    IndexedDbRealtimeOutboxStorage,
    MemoryRealtimeOutboxStorage,
    ResilientRealtimeOutboxStorage,
    createBrowserRealtimeOutboxStorage,
  };
});
