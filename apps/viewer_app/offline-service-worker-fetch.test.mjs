import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const workerSource = await readFile(
  new URL('./offline-service-worker.js', import.meta.url),
  'utf8',
);

function deferred() {
  let resolve;
  const promise = new Promise((next) => {
    resolve = next;
  });
  return { promise, resolve };
}

test('ordinary cross-origin traffic bypasses the worker fetch pipeline', () => {
  const listeners = new Map();
  let clientLookups = 0;
  let fetchCalls = 0;

  vm.runInNewContext(workerSource, {
    URL,
    fetch() {
      fetchCalls += 1;
      throw new Error('cross-origin pass-through belongs to the browser');
    },
    caches: {
      async keys() {
        return [];
      },
      async delete() {
        return true;
      },
    },
    indexedDB: {
      open() {
        throw new Error('IndexedDB should not be read for pass-through traffic');
      },
    },
    self: {
      location: new URL('http://127.0.0.1:8123/design/offline-service-worker.js'),
      clients: {
        async get() {
          clientLookups += 1;
          return null;
        },
      },
      addEventListener(type, listener) {
        listeners.set(type, listener);
      },
    },
  });

  let responded = false;
  let backgroundTaskCount = 0;
  listeners.get('fetch')({
    request: {
      method: 'GET',
      mode: 'cors',
      url: 'http://127.0.0.1:8130/api/agents/commands/next',
      headers: { get: () => '' },
    },
    clientId: 'viewer',
    resultingClientId: '',
    respondWith() {
      responded = true;
    },
    waitUntil() {
      backgroundTaskCount += 1;
    },
  });

  assert.equal(responded, false);
  assert.equal(backgroundTaskCount, 0);
  assert.equal(clientLookups, 0);
  assert.equal(fetchCalls, 0);
});

test('live navigation resolves before its offline cache write', async () => {
  const listeners = new Map();
  const cacheReady = deferred();
  const cachePuts = [];
  const response = new Response('<html>static shell</html>', { headers: { 'content-type': 'text/html' } });
  let fetchCalls = 0;
  let cacheOpenCalls = 0;
  let clientLookups = 0;

  vm.runInNewContext(workerSource, {
    URL,
    fetch: async () => {
      fetchCalls += 1;
      return response;
    },
    caches: {
      async keys() {
        return [];
      },
      async delete() {
        return true;
      },
      open() {
        cacheOpenCalls += 1;
        return cacheReady.promise;
      },
    },
    indexedDB: {
      open() {
        throw new Error('IndexedDB should not be read for a live response');
      },
    },
    self: {
      location: new URL('http://127.0.0.1:8123/design/offline-service-worker.js'),
      clients: {
        async get() {
          clientLookups += 1;
          return null;
        },
      },
      addEventListener(type, listener) {
        listeners.set(type, listener);
      },
    },
  });

  const request = {
    method: 'GET',
    mode: 'navigate',
    url: 'http://127.0.0.1:8123/design/?doc=preview',
    headers: {
      get() {
        return '';
      },
    },
  };
  let responsePromise = null;
  const backgroundTasks = [];
  let eventActive = true;
  listeners.get('fetch')({
    request,
    clientId: '',
    resultingClientId: 'future-navigation-client',
    respondWith(promise) {
      responsePromise = promise;
    },
    waitUntil(promise) {
      assert.equal(
        eventActive,
        true,
        'waitUntil must be registered during the fetch event callback',
      );
      backgroundTasks.push(promise);
    },
  });
  eventActive = false;

  assert.ok(responsePromise);
  assert.equal(
    await Promise.race([
      responsePromise,
      new Promise((resolve) => setImmediate(() => resolve('blocked'))),
    ]),
    response,
    'the network response must not wait for CacheStorage',
  );
  assert.equal(fetchCalls, 1);
  assert.equal(cacheOpenCalls, 1);
  assert.equal(
    clientLookups,
    0,
    'navigation must not wait for its uncommitted resulting client',
  );
  assert.equal(backgroundTasks.length, 1);
  assert.equal(await response.text(), '<html>static shell</html>', 'the browser can consume the live body while storage is pending');

  cacheReady.resolve({
    async put(key, value) {
      cachePuts.push([key, value]);
    },
  });
  await Promise.all(backgroundTasks);
  assert.equal(cachePuts.length, 1, 'query-bearing document navigation must have only one account-neutral cache key');
  assert.equal(await cachePuts[0][1].text(), '<html>static shell</html>');
  assert.equal(
    cachePuts[0][0],
    'http://127.0.0.1:8123/design/',
  );
});

function workerHarness({ offline = false, client = null, indexedDB = { open() { throw new Error('unexpected database read'); } } } = {}) {
  const listeners = new Map();
  const requests = [];
  const writes = [];
  const reads = [];
  const context = vm.createContext({
    URL, Response, Blob, indexedDB, MessageChannel, setTimeout, clearTimeout,
    fetch: async (request) => {
      requests.push(typeof request === 'string' ? request : request.url);
      if (offline) throw new TypeError('network unavailable');
      const url = requests.at(-1);
      const type = url.endsWith('/') ? 'text/html' : url.endsWith('.css') ? 'text/css' : 'text/javascript';
      return new Response('network response', { status: 200, headers: { 'content-type': type } });
    },
    caches: {
      async open() {
        return {
          async put(key) { writes.push(typeof key === 'string' ? key : key.url); },
          async match(key) { reads.push(key); return offline ? new Response('cached account A data') : undefined; },
        };
      },
    },
    self: {
      location: new URL('https://app.figmig.test/design/offline-service-worker.js'),
      clients: { async get() { return client; } },
      addEventListener: (type, listener) => listeners.set(type, listener),
    },
  });
  vm.runInContext(workerSource, context);
  async function fetchPath(path, headers = {}) {
    let response;
    const background = [];
    listeners.get('fetch')({
      request: { method: 'GET', mode: 'cors', url: new URL(path, 'https://app.figmig.test').href, headers: new Headers(headers) },
      clientId: client?.id || '',
      respondWith: (promise) => { response = promise; },
      waitUntil: (promise) => background.push(promise),
    });
    try { return await response; }
    finally { await Promise.all(background); }
  }
  return { context, listeners, requests, writes, reads, fetchPath };
}

test('same-origin account and document API responses never enter the shared shell cache', async () => {
  const worker = workerHarness();
  for (const path of ['/v1/me', '/v1/documents/private-doc', '/api/convert/status']) {
    assert.equal((await worker.fetchPath(path)).status, 200);
  }
  assert.deepEqual(worker.writes, []);
});

test('offline API requests cannot read responses left in a legacy shared cache', async () => {
  const worker = workerHarness({ offline: true });
  for (const path of ['/v1/me', '/v1/documents/private-doc', '/api/convert/status']) {
    await assert.rejects(worker.fetchPath(path), /network unavailable/);
  }
  assert.deepEqual(worker.reads, []);
});

test('explicit bearer requests cannot use shell caching even beneath the design route', async () => {
  const online = workerHarness();
  await online.fetchPath('/design/protected.json', { Authorization: 'Bearer account-a' });
  assert.deepEqual(online.writes, []);
  const offline = workerHarness({ offline: true });
  await assert.rejects(offline.fetchPath('/design/protected.json', { Authorization: 'Bearer account-b' }), /network unavailable/);
  assert.deepEqual(offline.reads, []);
});

test('performance-entry prefetch is limited to viewer shell resources', async () => {
  const worker = workerHarness();
  const background = [];
  worker.listeners.get('message')({
    data: { type: 'CACHE_URLS', urls: ['/v1/me', '/v1/documents/private-doc', '/jobs/private/manifest.json', '/design/viewer.css'] },
    waitUntil: (promise) => background.push(promise),
  });
  await Promise.all(background);
  assert.ok(worker.requests.includes('https://app.figmig.test/design/viewer.css'));
  assert.ok(worker.writes.includes('https://app.figmig.test/design/viewer.css'));
  assert.ok(worker.requests.every((url) => url.startsWith('https://app.figmig.test/design/') && !url.endsWith('.json')));
  assert.ok(worker.writes.every((url) => url.startsWith('https://app.figmig.test/design/') && !url.endsWith('.json')));
});

test('static viewer modules still load from the shell cache while offline', async () => {
  const worker = workerHarness({ offline: true });
  const response = await worker.fetchPath('/design/viewer-app.js');
  assert.equal(response.status, 200);
  assert.equal(worker.reads.length, 1);
});

function cachedMediaDatabase({ ownerId = 'account-a', assetUrl = 'https://app.figmig.test/jobs/cached/assets/video.mp4' } = {}) {
  const openedVersions = [];
  const indexedDB = {
    open(_name, version) {
      openedVersions.push(version);
      const request = {};
      queueMicrotask(() => {
        if (version !== undefined && version < 3) {
          request.error = new Error('VersionError');
          request.onerror();
          return;
        }
        request.result = {
          objectStoreNames: { contains: (name) => ['assets', 'documents'].includes(name) },
          transaction() {
            return { objectStore(store) { return { get() {
              const asset = {};
              queueMicrotask(() => {
                asset.result = store === 'documents'
                  ? { me: { id: ownerId }, assetUrls: [assetUrl] }
                  : { blob: new Blob(['abcdef'], { type: 'video/mp4' }), contentType: 'video/mp4' };
                asset.onsuccess();
              });
              return asset;
            } }; } };
          },
        };
        request.onsuccess();
      });
      return request;
    },
  };
  return { indexedDB, openedVersions };
}

function viewerClient({ userId = 'account-a', documentId = 'doc-a', url = 'https://app.figmig.test/design/?doc=doc-a' } = {}) {
  return { id: 'viewer', url, postMessage(_message, ports) { ports[0].postMessage({ userId, documentId }); } };
}

test('offline media range reads use the current document database without downgrading it', async () => {
  const { indexedDB, openedVersions } = cachedMediaDatabase();
  const worker = workerHarness({ offline: true, indexedDB, client: viewerClient() });
  const response = await worker.fetchPath('/jobs/cached/assets/video.mp4', { Range: 'bytes=1-3' });
  assert.equal(response.status, 206);
  assert.equal(await response.text(), 'bcd');
  assert.deepEqual(openedVersions, [undefined]);
});

test('private cached media fails closed across account, document, or client boundaries', async () => {
  for (const client of [
    null,
    viewerClient({ userId: 'account-b' }),
    viewerClient({ userId: '' }),
    viewerClient({ documentId: 'wrong-doc' }),
    viewerClient({ url: 'https://outside.test/design/?doc=doc-a' }),
    viewerClient({ url: 'https://app.figmig.test/files/?doc=doc-a' }),
    viewerClient({ url: 'https://app.figmig.test/design/?doc=doc-a&public=1' }),
  ]) {
    const { indexedDB } = cachedMediaDatabase();
    const worker = workerHarness({ offline: true, indexedDB, client });
    await assert.rejects(worker.fetchPath('/jobs/cached/assets/video.mp4', { Range: 'bytes=1-3' }), /network unavailable/);
    await assert.rejects(worker.fetchPath('/jobs/cached/assets/video.mp4'), /network unavailable/);
  }
});

test('private asset recovery only serves URLs belonging to the authorized cached document', async () => {
  const { indexedDB } = cachedMediaDatabase({ assetUrl: 'https://app.figmig.test/jobs/other/assets/image.png' });
  const worker = workerHarness({ offline: true, indexedDB, client: viewerClient() });
  await assert.rejects(worker.fetchPath('/jobs/cached/assets/video.mp4', { Range: 'bytes=1-3' }), /network unavailable/);
});

test('offline media asks for current identity again after the client logs out or switches account', async () => {
  let userId = 'account-a';
  const client = viewerClient();
  client.postMessage = (_message, ports) => ports[0].postMessage({ documentId: 'doc-a', userId });
  const { indexedDB } = cachedMediaDatabase();
  const worker = workerHarness({ offline: true, indexedDB, client });
  assert.equal((await worker.fetchPath('/jobs/cached/assets/video.mp4', { Range: 'bytes=1-3' })).status, 206);
  userId = '';
  await assert.rejects(worker.fetchPath('/jobs/cached/assets/video.mp4', { Range: 'bytes=1-3' }), /network unavailable/);
  userId = 'account-b';
  await assert.rejects(worker.fetchPath('/jobs/cached/assets/video.mp4', { Range: 'bytes=1-3' }), /network unavailable/);
});
