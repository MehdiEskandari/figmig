import assert from 'node:assert/strict';
import { createHash, webcrypto } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const source = await readFile(new URL('./offline-service-worker.js', import.meta.url), 'utf8');
const base = 'https://app.figmig.test';
const shell = '<html><head></head><body>compiled shell</body></html>';
const script = `/design/app.${'a'.repeat(64)}.js`;
const release = {
  buildId: 'b'.repeat(64), assets: [script], core: ['/design/', script],
  shellHash: createHash('sha256').update(shell).digest('hex'),
};

function harness(options = {}) {
  const listeners = new Map();
  const stores = new Map();
  const requests = [];
  const deleted = [];
  let lookups = 0;
  let skipWaiting = 0;
  let network = options.network || (async (url) => new Response(new URL(url).pathname.endsWith('/') ? shell : 'window.ready=true;', {
    headers: { 'content-type': new URL(url).pathname.endsWith('/') ? 'text/html' : 'text/javascript' },
  }));
  const context = vm.createContext({
    URL, Headers, Response, Blob, MessageChannel, setTimeout, clearTimeout, Uint8Array, crypto: webcrypto,
    FIGMIG_SHELL_RELEASE: Object.hasOwn(options, 'release') ? options.release : release,
    fetch: async (request, init) => {
      const url = typeof request === 'string' ? request : request.url;
      requests.push({ url, init });
      return network(url, init);
    },
    caches: {
      async open(name) {
        if (!stores.has(name)) stores.set(name, new Map());
        const store = stores.get(name);
        return {
          async put(key, response) { store.set(typeof key === 'string' ? key : key.url, response.clone()); },
          async match(key) { return store.get(typeof key === 'string' ? key : key.url)?.clone(); },
        };
      },
      async keys() { return [...stores.keys()]; },
      async delete(key) { deleted.push(key); return stores.delete(key); },
    },
    indexedDB: { open() { throw new Error('Public static resources must not read account databases'); } },
    self: {
      location: new URL(`${base}/design/offline-service-worker.js`),
      clients: { async get() { lookups += 1; return null; }, async claim() {} },
      async skipWaiting() { skipWaiting += 1; },
      addEventListener: (type, listener) => listeners.set(type, listener),
    },
  });
  vm.runInContext(source, context);
  async function emit(type, extra = {}) {
    const pending = [];
    let response;
    listeners.get(type)({
      waitUntil: (promise) => pending.push(promise),
      respondWith: (promise) => { response = promise; },
      ...extra,
    });
    const result = await response;
    await Promise.all(pending);
    return result;
  }
  const fetchPath = (pathname, { mode = 'cors', cache = 'default', headers = {} } = {}) => emit('fetch', {
    request: { url: base + pathname, method: 'GET', mode, cache, headers: new Headers(headers) },
    clientId: 'editor',
  });
  return { context, stores, requests, deleted, emit, fetchPath,
    network: (next) => { network = next; },
    lookups: () => lookups, skipWaiting: () => skipWaiting,
    cacheName: vm.runInContext('CACHE_NAME', context),
  };
}

test('warm immutable code avoids both network and client lookups; explicit reload still revalidates', async () => {
  const worker = harness();
  assert.equal((await worker.fetchPath(script)).status, 200);
  assert.equal((await worker.fetchPath(script)).status, 200);
  assert.equal(worker.requests.length, 1);
  assert.equal(worker.lookups(), 0);
  await worker.fetchPath(script, { cache: 'reload' });
  assert.equal(worker.requests.length, 2);
});

test('navigation caches only the exact static shell and never stores document/capability query keys', async () => {
  const worker = harness();
  await worker.fetchPath('/design/?doc=private-doc&token=capability', { mode: 'navigate' });
  assert.deepEqual([...worker.stores.get(worker.cacheName).keys()], [base + '/design/']);
  worker.network(async () => new Response('<html>account data or newer release</html>', { headers: { 'content-type': 'text/html' } }));
  await worker.fetchPath('/design/?doc=other', { mode: 'navigate' });
  assert.equal(await worker.stores.get(worker.cacheName).get(base + '/design/').clone().text(), shell);
});

test('same-route private data, unknown files and signed query variants never enter or read the shared cache', async () => {
  const worker = harness();
  for (const url of ['/design/protected.json', '/design/export/private.js', script + '?token=private', '/v1/me']) await worker.fetchPath(url);
  assert.equal(worker.stores.size, 0);
  worker.network(async () => { throw new TypeError('offline'); });
  for (const url of ['/design/protected.json', '/design/export/private.js', script + '?token=private', '/v1/me']) {
    await assert.rejects(worker.fetchPath(url), /offline/);
  }
  assert.equal(worker.stores.size, 0);
});

test('login redirects, private responses and HTML masquerading as JS cannot poison code caches', async () => {
  for (const response of [
    new Response(shell, { headers: { 'content-type': 'text/html' } }),
    new Response('private', { headers: { 'content-type': 'text/javascript', 'cache-control': 'private, no-store' } }),
    new Response('missing', { status: 404, headers: { 'content-type': 'text/javascript' } }),
  ]) {
    const worker = harness({ network: async () => response.clone() });
    await worker.fetchPath(script);
    assert.equal(worker.stores.get(worker.cacheName)?.size || 0, 0);
  }
  const redirected = new Response('login', { headers: { 'content-type': 'text/javascript' } });
  Object.defineProperty(redirected, 'redirected', { value: true });
  const worker = harness({ network: async () => redirected });
  await worker.fetchPath(script);
  assert.equal(worker.stores.get(worker.cacheName)?.size || 0, 0);
});

test('incomplete/mixed release installation fails without forcing activation or deleting another release', async () => {
  const worker = harness({ network: async () => new Response('another build', { headers: { 'content-type': 'text/html' } }) });
  worker.stores.set('figma-viewer-shell--design--previous', new Map());
  await assert.rejects(worker.emit('install'), /Incomplete static release/);
  assert.equal(worker.skipWaiting(), 0);
  assert.equal(worker.stores.has('figma-viewer-shell--design--previous'), true);
  assert.equal(worker.stores.has(worker.cacheName), false);
});

test('activation retires only its own scope and waits for the normal worker lifecycle', async () => {
  const worker = harness();
  await worker.emit('install');
  assert.equal(worker.skipWaiting(), 0);
  worker.stores.set('figma-viewer-shell--design--previous', new Map());
  worker.stores.set('figma-viewer-shell--proto--previous', new Map());
  worker.stores.set('private-document-cache', new Map());
  await worker.emit('activate');
  assert.deepEqual(worker.deleted, ['figma-viewer-shell--design--previous']);
  assert.equal(worker.stores.has('figma-viewer-shell--proto--previous'), true);
  assert.equal(worker.stores.has('private-document-cache'), true);
});

test('prefetches coalesce, cap concurrency, reject malformed URLs and use the browser immutable cache', async () => {
  const assets = Array.from({ length: 24 }, (_, i) => `/design/module-${i}.${'c'.repeat(64)}.js`);
  let active = 0;
  let maximum = 0;
  const worker = harness({ release: { ...release, assets }, network: async () => {
    active += 1;
    maximum = Math.max(maximum, active);
    await new Promise((resolve) => setTimeout(resolve, 5));
    active -= 1;
    return new Response('module', { headers: { 'content-type': 'text/javascript' } });
  } });
  worker.context.urls = [...assets, ...assets, '/design/?doc=secret', 'http://[invalid', null, '/jobs/private/manifest.json'];
  assert.equal(await vm.runInContext('Promise.all([cacheRuntimeUrls(urls), cacheRuntimeUrls(urls)]).then(values => values.every(Boolean))', worker.context), true);
  assert.equal(worker.requests.length, assets.length);
  assert.ok(maximum <= 4);
  assert.ok(maximum > 1);
  assert.ok(worker.requests.every(({ init }) => init.cache === 'force-cache' && init.credentials === 'omit' && init.redirect === 'error'));
  await vm.runInContext('cacheRuntimeUrls(urls)', worker.context);
  assert.equal(worker.requests.length, assets.length, 'already cached resources are not fetched again');
});

test('offline readiness requires the requesting page and worker to belong to the same build and origin', async () => {
  for (const [buildId, url] of [['wrong', base + '/design/'], [release.buildId, 'https://other.test/design/']]) {
    const worker = harness();
    const replies = [];
    await worker.emit('message', {
      data: { type: 'CACHE_URLS', buildId, urls: [] },
      source: { url, postMessage: (value) => replies.push(value) },
    });
    assert.equal(replies[0].ready, false);
    assert.equal(worker.requests.length, 0);
  }
  const worker = harness();
  const replies = [];
  await worker.emit('message', {
    data: { type: 'CACHE_URLS', buildId: release.buildId, urls: [script] },
    source: { url: base + '/design/?doc=private', postMessage: (value) => replies.push(value) },
  });
  assert.equal(replies[0].ready, true);
  assert.equal(worker.requests.length, 2);
});


test('development install no longer fetches the retired Comments renderer and activation retires only its old shell cache',async()=>{
 const worker=harness({release:null,network:async url=>new Response(new URL(url).pathname.endsWith('/')?shell:'runtime',{headers:{'content-type':new URL(url).pathname.endsWith('/')?'text/html':new URL(url).pathname.endsWith('.css')?'text/css':'text/javascript'}})});
 const previous='figma-viewer-shell--design--dev-v8',otherRoute='figma-viewer-shell--proto--dev-v8';
 worker.stores.set(previous,new Map([[base+'/design/comment-rich-text.js',new Response('retired renderer')]]));worker.stores.set(otherRoute,new Map());
 await worker.emit('install');assert.ok(worker.requests.some(({url})=>new URL(url).pathname==='/design/viewer-app.js'));
 assert.equal(worker.requests.some(({url})=>url.includes('comment-rich-text')),false);
 assert.equal(worker.stores.has(previous),true,'Old clients retain their cache until normal activation');
 assert.notEqual(worker.cacheName,previous);assert.equal(worker.skipWaiting(),0);
 await worker.emit('activate');assert.deepEqual(worker.deleted,[previous]);assert.equal(worker.stores.has(otherRoute),true);
 const cached=[...worker.stores.get(worker.cacheName).keys()];assert.equal(cached.some(url=>url.includes('comment-rich-text')),false);
});
