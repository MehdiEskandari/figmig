import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createLocalSceneOverflow } from './local-scene-overflow.js';

const key = 'figma-viewer:local-scene:document:current';
const viewer = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const between = (from, to) => viewer.slice(viewer.indexOf('function ' + from), viewer.indexOf('function ' + to));
const nextTurn = () => new Promise(resolve => setImmediate(resolve));
const snapshot = (name, updatedAt) => JSON.stringify({
  version: 4, updatedAt, comments: [],
  localObjects: name ? [{ pageId: 'page', kind: 'rectangle', name }] : [],
});

function storage(limit = Infinity) {
  const values = new Map();
  return {
    get length() { return values.size; },
    getItem: id => values.get(id) ?? null,
    setItem(id, value) {
      if (value.length > limit) throw new DOMException('Full', 'QuotaExceededError');
      values.set(id, value);
    },
    removeItem: id => values.delete(id),
  };
}

// A transaction is not durable until oncomplete. An aborted transaction must
// roll back both the timestamp and snapshot even after request success.
function database() {
  const stores = new Map();
  const idb = {
    opens: 0, writes: 0, abort: false,
    databases: async () => idb.name ? [{ name: idb.name }] : [],
    open(name) {
      idb.opens++;
      const request = { result: db };
      queueMicrotask(() => {
        if (!idb.name) { idb.name = name; request.onupgradeneeded(); }
        request.onsuccess();
      });
      return request;
    },
  };
  const db = {
    createObjectStore(name) { stores.set(name, new Map()); },
    transaction(names, mode) {
      const changes = [];
      const tx = {
        objectStore(name) {
          const values = stores.get(name);
          return {
            get(id) {
              const request = {};
              queueMicrotask(() => {
                request.result = values.get(id);
                request.onsuccess?.();
                if (idb.abort) { tx.error = new Error('transaction aborted'); tx.onabort(); return; }
                for (const apply of changes) apply();
                if (mode === 'readwrite') idb.writes++;
                tx.oncomplete();
              });
              return request;
            },
            put(value, id) { changes.push(() => values.set(id, structuredClone(value))); },
          };
        },
      };
      return tx;
    },
  };
  return idb;
}

async function editor(host) {
  const state = { persistenceKey: key, localObjects: [] };
  const localSceneOverflow = createLocalSceneOverflow(host, key);
  const errors = [];
  const ctx = vm.createContext({
    state, data: {}, window: host, localSceneOverflow, indexedSceneCandidate: await localSceneOverflow.read(),
    quickToolbarPresentationReady: true, toolbarUi: { publish() { state.reported = state.localSceneStatus; } },
    savingToIndexedScene: false, localScenePersistenceError: null,
    localScenePersistenceDisabled: () => false, localDocumentPersistenceEnabled: () => false,
    cancelMotionAuthoringBeforeTransition: () => true, pruneLegacyDocumentPersistenceKeys: () => 0,
    pendingRealtimeMutations: new Map(), pendingRealtimeDocumentNodeIds: new Set(),
    restorePendingRealtimeMutations: () => new Map(), pendingRealtimeNodeIdsForMutations: () => new Set(),
    layerTreeCacheByPageId: new Map(), commentsUi: { retire() {} }, CONST: { SIDEBAR_PAGES_DEFAULT_HEIGHT: 0 },
    normalizeLocalObjectsCollection: items => items, normalizeRulerGuidesCollection: () => [],
    localSceneItemCount: () => state.localObjects.length, restorePersistedLocalHistoryReloadState() {},
    syncSceneMetadata() {}, publishLocalScenePersistenceAuditSnapshot() {},
    recordLocalScenePersistenceFailure(phase, error) { errors.push([phase, error]); },
  });
  vm.runInContext([
    between('localSceneStorageQuotaExceeded', 'pruneLegacyDocumentPersistenceKeys'),
    between('writeLocalSceneStorage', 'buildViewportPersistenceKey'),
    between('restoreLocalScene()', 'replaceLocalObjectsState'),
    'restoreLocalScene();',
  ].join('\n'), ctx);
  return {
    state, errors,
    save(name) {
      const text = snapshot(name, localSceneOverflow.nextTimestamp());
      state.localObjects = JSON.parse(text).localObjects;
      return ctx.writeLocalSceneStorage(text);
    },
  };
}

test('small scenes use synchronous storage without creating any database', async () => {
  const host = { localStorage: storage(), sessionStorage: storage(), indexedDB: database() };
  const app = await editor(host);
  assert.equal(app.save('small'), 'local');
  assert.equal((await editor(host)).state.localObjects[0].name, 'small');
  assert.equal(host.indexedDB.opens, 0);
});

test('burst saves coalesce and a fresh tab restores the newest edit without session storage', async () => {
  const host = { localStorage: storage(4), sessionStorage: storage(), indexedDB: database() };
  const app = await editor(host);
  for (let i = 0; i < 100; i++) assert.equal(app.save('edit ' + i), 'saving');
  assert.equal(JSON.parse(host.sessionStorage.getItem(key)).localObjects[0].name, 'edit 99');
  await nextTurn();
  assert.equal(host.indexedDB.writes, 2);
  assert.equal(app.state.localSceneStatus, 'saved');
  assert.equal(app.state.reported, 'saved');
  assert.equal(host.sessionStorage.getItem(key), null);
  const fresh = await editor({ ...host, sessionStorage: storage() });
  assert.equal(fresh.state.localObjects[0].name, 'edit 99');
  assert.deepEqual(fresh.errors, []);
  assert.equal(await createLocalSceneOverflow(host, 'unrelated').read(), null);
  fresh.save('');
  await nextTurn();
  assert.equal((await editor(host)).state.localObjects.length, 0);
});

test('a later session copy interrupted by reload is promoted with its timestamp unchanged', async () => {
  const host = { localStorage: storage(4), sessionStorage: storage(), indexedDB: database() };
  const app = await editor(host);
  app.save('old');
  await nextTurn();
  const future = Date.now() + 60_000;
  host.sessionStorage.setItem(key, snapshot('recovered', future));
  const resumed = await editor(host);
  assert.equal(resumed.state.localObjects[0].name, 'recovered');
  await nextTurn();
  assert.equal((await createLocalSceneOverflow(host, key).read()).updatedAt, future);
  resumed.save('after reload');
  await nextTurn();
  assert.equal((await createLocalSceneOverflow(host, key).read()).updatedAt, future + 1);
});

test('concurrent tabs cannot overwrite a later saved snapshot with a stale one', async () => {
  const host = { localStorage: storage(4), indexedDB: database() };
  const newer = createLocalSceneOverflow(host, key), older = createLocalSceneOverflow(host, key);
  newer.observe(200);
  older.observe(100);
  await new Promise(resolve => newer.save(snapshot('new', 200), resolve));
  const error = await new Promise(resolve => older.save(snapshot('old', 100), resolve));
  assert.match(error.message, /newer edit/);
  assert.equal((await older.read()).parsed.localObjects[0].name, 'new');
});

test('clearing a document key retires its previous overflow snapshot', async () => {
  const host = { localStorage: storage(4), sessionStorage: storage(), indexedDB: database() };
  const app = await editor(host);
  app.save('private');
  await nextTurn();
  host.localStorage.removeItem(key);
  assert.equal(await createLocalSceneOverflow(host, key).read(), null);
});

test('IndexedDB works when both Web Storage quotas are completely full', async () => {
  const host = { localStorage: storage(0), sessionStorage: storage(0), indexedDB: database() };
  const app = await editor(host);
  app.save('large');
  await nextTurn();
  assert.equal(app.state.localSceneStatus, 'saved');
  assert.equal(app.state.reported, 'saved');
  assert.equal((await editor(host)).state.localObjects[0].name, 'large');
});

test('an aborted write keeps session recovery and reports failure if every tier is full', async () => {
  const host = { localStorage: storage(0), sessionStorage: storage(), indexedDB: database() };
  host.indexedDB.abort = true;
  const app = await editor(host);
  app.save('recoverable');
  await nextTurn();
  assert.equal(app.state.localSceneStatus, 'session');
  assert.equal(JSON.parse(host.sessionStorage.getItem(key)).localObjects[0].name, 'recoverable');
  host.sessionStorage = storage(0);
  app.save('not saved');
  await nextTurn();
  assert.equal(app.state.localSceneStatus, 'error');
  assert.equal(app.errors.length, 2);
});


test('origin-wide clearing retires snapshots when the existing origin was too full for a marker', async () => {
  const localStorage = storage(1);
  localStorage.setItem('other', 'x');
  const host = { localStorage, sessionStorage: storage(), indexedDB: database() };
  const app = await editor(host);
  app.save('unmarked');
  await nextTurn();
  assert.equal((await editor(host)).state.localObjects[0].name, 'unmarked');
  localStorage.removeItem('other');
  assert.equal((await editor(host)).state.localObjects.length, 0);
});

test('indexed restore discards an older recovery copy before explicit reset', async () => {
  const host = { localStorage: storage(4), sessionStorage: storage(), indexedDB: database() };
  const app = await editor(host);
  app.save('durable');
  await nextTurn();
  host.sessionStorage.setItem(key, snapshot('old draft', 1));
  assert.equal((await editor(host)).state.localObjects[0].name, 'durable');
  assert.equal(host.sessionStorage.getItem(key), null);
  host.localStorage.removeItem(key);
  assert.equal((await editor(host)).state.localObjects.length, 0);
});
