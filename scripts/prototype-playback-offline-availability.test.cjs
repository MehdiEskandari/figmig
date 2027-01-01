'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const vm = require('node:vm');

const repositoryRoot = path.resolve(__dirname, '..');
const offlineCachePath = path.join(
  repositoryRoot,
  'apps',
  'viewer_app',
  'offline-document-cache.js',
);

function loadCommonJsRuntime(filename) {
  const loaded = new Module(filename);
  loaded.filename = filename;
  loaded.paths = Module._nodeModulePaths(path.dirname(filename));
  loaded._compile(fs.readFileSync(filename, 'utf8'), filename);
  return loaded.exports;
}

const {
  OfflineDocumentCache,
  MemoryOfflineDocumentStorage,
  assetUrlsForPayload,
} = loadCommonJsRuntime(offlineCachePath);

function successfulAssetResponse(url) {
  return new Response(
    new Blob([url], { type: 'application/octet-stream' }),
    {
      status: 200,
      headers: { 'content-type': 'application/octet-stream' },
    },
  );
}

test('PLAY-006 caches the complete Videos prototype asset graph and reuses it', { skip: !fs.existsSync(path.join(repositoryRoot, 'apps/converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json')) && 'Optional local design not imported' }, async () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(
    repositoryRoot,
    'apps',
    'converter_app',
    'jobs',
    '0a7d67ecef3f434ca5aa52f5534e88c8',
    'manifest.json',
  ), 'utf8'));
  const assetUrls = assetUrlsForPayload(manifest);
  assert.equal(Object.keys(manifest.imageMap || {}).length, 161);
  assert.equal(assetUrls.length, 167);
  assert.equal(
    assetUrls.filter((url) => /\.(?:mp4|webm)(?:$|\?)/i.test(url)).length,
    34,
  );

  const storage = new MemoryOfflineDocumentStorage();
  const fetched = [];
  let objectUrlId = 0;
  const cache = new OfflineDocumentCache({
    storage,
    fetchFn: async (url) => {
      fetched.push(url);
      return successfulAssetResponse(url);
    },
    createObjectURL: () => `blob:prototype-offline-${objectUrlId += 1}`,
  });
  const input = {
    documentId: 'videos-prototype',
    doc: { id: 'videos-prototype', name: 'Videos in prototypes playground' },
    payload: manifest,
    manifestUrl: '/jobs/videos/manifest.json',
  };

  const first = await cache.save(input);
  assert.equal(first.assetCount, 167);
  assert.equal(first.cachedAssetCount, 167);
  assert.equal(first.failedAssetCount, 0);
  assert.equal(first.assetsReady, true);
  assert.equal(fetched.length, 167);

  fetched.length = 0;
  const second = await cache.save(input);
  assert.equal(second.assetsReady, true);
  assert.equal(fetched.length, 0);

  const restored = await cache.load('videos-prototype');
  assert.equal(restored.assetsReady, true);
  assert.equal(restored.cachedAssetCount, 167);
  assert.equal(restored.failedAssetCount, 0);
  assert.equal(restored.objectUrls.length, 167);
});

test('PLAY-006 fails closed for a cache miss and succeeds after only the missing asset retries', async () => {
  const storage = new MemoryOfflineDocumentStorage();
  const failedUrl = 'https://assets.example/video.mp4';
  let permitVideo = false;
  const fetched = [];
  const cache = new OfflineDocumentCache({
    storage,
    fetchFn: async (url) => {
      fetched.push(url);
      if (url === failedUrl && !permitVideo) {
        return new Response('', { status: 503 });
      }
      return successfulAssetResponse(url);
    },
    createObjectURL: (blob) => `blob:prototype-${blob.size}`,
  });
  const input = {
    documentId: 'partial-prototype',
    doc: { id: 'partial-prototype' },
    payload: {
      pages: [],
      nodes: [],
      imageMap: {
        poster: 'https://assets.example/poster.png',
        video: failedUrl,
      },
      fontFaceCss: '@font-face{src:url("https://assets.example/font.woff2")}',
    },
  };

  const partial = await cache.save(input);
  assert.equal(partial.assetCount, 3);
  assert.equal(partial.cachedAssetCount, 2);
  assert.equal(partial.failedAssetCount, 1);
  assert.deepEqual(partial.failedAssetUrls, [failedUrl]);
  assert.equal(partial.assetsReady, false);
  const partialRestore = await cache.load('partial-prototype');
  assert.equal(partialRestore.assetsReady, false);
  assert.deepEqual(partialRestore.failedAssetUrls, [failedUrl]);

  permitVideo = true;
  fetched.length = 0;
  const complete = await cache.save(input);
  assert.equal(complete.assetsReady, true);
  assert.equal(complete.failedAssetCount, 0);
  assert.deepEqual(fetched, [failedUrl]);
});

test('PLAY-006 reports the bounded browser asset ceiling instead of silently truncating', async () => {
  const imageMap = Object.fromEntries(Array.from({ length: 257 }, (_, index) => [
    `asset-${index}`,
    `https://assets.example/${index}.png`,
  ]));
  const cache = new OfflineDocumentCache({
    storage: new MemoryOfflineDocumentStorage(),
    fetchFn: successfulAssetResponse,
  });
  const result = await cache.save({
    documentId: 'large-prototype',
    doc: { id: 'large-prototype' },
    payload: { pages: [], nodes: [], imageMap },
  });

  assert.equal(result.assetCount, 257);
  assert.equal(result.cachedAssetCount, 256);
  assert.equal(result.failedAssetCount, 1);
  assert.equal(result.assetsReady, false);
  assert.equal(result.assetLimitExceeded, true);
});

test('PLAY-006 service worker serves saved video ranges and ordinary font cache misses offline', async () => {
  const handlers = new Map();
  const assets = new Map([
    ['http://127.0.0.1:8123/jobs/videos/video.mp4', {
      url: 'http://127.0.0.1:8123/jobs/videos/video.mp4',
      blob: new Blob(['0123456789'], { type: 'video/mp4' }),
      contentType: 'video/mp4',
    }],
    ['http://127.0.0.1:8123/jobs/videos/font.woff2', {
      url: 'http://127.0.0.1:8123/jobs/videos/font.woff2',
      blob: new Blob(['font-bytes'], { type: 'font/woff2' }),
      contentType: 'font/woff2',
    }],
  ]);
  const documents = new Map([
    ['demo', { me: { id: 'editor' }, assetUrls: [...assets.keys()] }],
  ]);
  const database = {
    onversionchange: null,
    close() {},
    objectStoreNames: { contains: (name) => name === 'assets' || name === 'documents' },
    transaction() {
      return {
        objectStore(name) {
          const records = name === 'documents' ? documents : assets;
          return {
            get(url) {
              const request = {};
              queueMicrotask(() => {
                request.result = records.get(url) || null;
                request.onsuccess?.();
              });
              return request;
            },
          };
        },
      };
    },
  };
  const indexedDB = {
    open() {
      const request = {};
      queueMicrotask(() => {
        request.result = database;
        request.onsuccess?.();
      });
      return request;
    },
  };
  const runtimeCache = {
    async match() { return null; },
    async put() {},
  };
  const self = {
    location: {
      hostname: '127.0.0.1',
      href: 'http://127.0.0.1:8123/design/offline-service-worker.js',
      origin: 'http://127.0.0.1:8123',
    },
    addEventListener(type, handler) {
      handlers.set(type, handler);
    },
    clients: {
      async claim() {},
      async get(id) {
        return {
          id, url: 'http://127.0.0.1:8123/design/?doc=demo',
          postMessage(_message, [port]) {
            port.postMessage({ userId: id, documentId: 'demo' });
          },
        };
      },
    },
    async skipWaiting() {},
  };
  vm.runInNewContext(
    fs.readFileSync(path.join(
      repositoryRoot,
      'apps',
      'viewer_app',
      'offline-service-worker.js',
    ), 'utf8'),
    {
      self,
      indexedDB, MessageChannel, setTimeout, clearTimeout,
      caches: {
        async open() { return runtimeCache; },
        async keys() { return []; },
        async delete() { return true; },
      },
      fetch: async () => {
        throw new TypeError('offline');
      },
      Blob,
      Response,
      Request,
      URL,
      Map,
      Promise,
      TypeError,
      console,
    },
    { filename: 'offline-service-worker.js' },
  );
  const fetchHandler = handlers.get('fetch');
  assert.equal(typeof fetchHandler, 'function');
  let waitUntilCalls = 0;

  async function dispatch(request, clientId = 'editor') {
    let responsePromise;
    const lifetimePromises = [];
    fetchHandler({
      request,
      clientId,
      resultingClientId: '',
      respondWith(value) {
        responsePromise = Promise.resolve(value);
      },
      waitUntil(value) {
        waitUntilCalls += 1;
        lifetimePromises.push(Promise.resolve(value));
      },
    });
    assert.ok(responsePromise, 'fetch handler must claim the request with respondWith');
    const response = await responsePromise;
    await Promise.all(lifetimePromises);
    return response;
  }

  const rangeResponse = await dispatch(new Request(
    'http://127.0.0.1:8123/jobs/videos/video.mp4',
    { headers: { Range: 'bytes=2-5' } },
  ));
  assert.equal(rangeResponse.status, 206);
  assert.equal(rangeResponse.headers.get('content-range'), 'bytes 2-5/10');
  assert.equal(await rangeResponse.text(), '2345');

  const fontResponse = await dispatch(new Request(
    'http://127.0.0.1:8123/jobs/videos/font.woff2',
  ));
  assert.equal(fontResponse.status, 200);
  assert.equal(fontResponse.headers.get('content-type'), 'font/woff2');
  assert.equal(await fontResponse.text(), 'font-bytes');
  assert.equal(waitUntilCalls, 2);
  await assert.rejects(dispatch(new Request(
    'http://127.0.0.1:8123/jobs/videos/font.woff2',
  ), 'different-user'), /offline/);
});

test('PLAY-006 presentation readiness and failure UI are wired to complete asset readiness', async () => {
  const loader = fs.readFileSync(path.join(
    repositoryRoot,
    'apps',
    'viewer_app',
    'viewer-loader.js',
  ), 'utf8');
  const viewer = fs.readFileSync(path.join(
    repositoryRoot,
    'apps',
    'viewer_app',
    'viewer-app.js',
  ), 'utf8');

  assert.match(loader, /applyOfflineAssetReadiness\(result\)/);
  assert.match(loader, /if \(!offlineRuntime\.assetsReady\) \{\s*throw offlineAssetReadinessError\(\)/);
  assert.match(loader, /if \(!offlineRuntime\.cacheDurable\)/);
  assert.match(
    loader,
    /persistenceGeneration === offlineBootstrapInvalidationGeneration[\s\S]*applyOfflineAssetReadiness\(result\)/,
  );
  assert.doesNotMatch(
    loader,
    /if \(!\('serviceWorker' in navigator\)\) \{\s*if \(offlineRuntime\.cacheReady\) return/,
  );
  assert.match(viewer, /prototypePlaybackOfflineStatusOpen = true;\s*state\.prototypePlaybackAvailableOffline = false;\s*state\.prototypePlaybackOfflineError/);
  const { renderPlayer } = await import('../apps/viewer_app/viewer-app/react-chrome-test-support.mjs');
  for (const [phase, role] of [['preparing', 'status'], ['error', 'alert']]) {
    const html = renderPlayer({ offline: { phase } }, { offlineStatusOpen: true });
    assert.ok(html.includes('id="prototype-playback-offline-status-message" role="' + role + '"'));
    assert.match(html, phase === 'error' ? /Could not download prototype/ : /Downloading prototype/);
  }
});
