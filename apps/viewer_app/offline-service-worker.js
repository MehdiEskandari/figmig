const STATIC_RELEASE = typeof FIGMIG_SHELL_RELEASE === 'object' ? FIGMIG_SHELL_RELEASE : null;
const SHELL_URL = new URL('./', self.location.href);
const CACHE_SCOPE_PREFIX = `figma-viewer-shell-${SHELL_URL.pathname.replace(/[^a-z0-9]/gi, '-')}-`;
const CACHE_NAME = CACHE_SCOPE_PREFIX + (STATIC_RELEASE?.buildId || 'dev-v9');
const OFFLINE_DOCUMENT_DB_NAME = 'figma-viewer-offline-documents';
const OFFLINE_ASSET_STORE = 'assets';
const OFFLINE_DOCUMENT_STORE = 'documents';
const OFFLINE_DOCUMENT_IDENTITY_MESSAGE = 'FIGMA_OFFLINE_DOCUMENT_IDENTITY';
const QA_API_BLACKOUT_MESSAGE = 'FIGMA_QA_SET_API_BLACKOUT';
const NATIVE_SAFARI_CONTEXT_QUERY_KEY = '__figma_native_safari_context';
const qaApiBlackouts = new Map();
const qaControlAllowed = (typeof __FIGMIG_PRODUCTION__ === 'undefined' || __FIGMIG_PRODUCTION__ !== true)
  && ['127.0.0.1', 'localhost', '::1'].includes(
  self.location.hostname,
);
const DEVELOPMENT_CORE_URLS = [
  './',
  './viewer.css',
  '../files/files-theme.js',
  './viewer-loader.js',
  './viewer-app.js',
  './offline-document-cache.js',
  './realtime-codec.js',
  './realtime-client.js',
  './realtime-sync.js',
  './realtime-outbox.js',
  './spotlight-controller.js',
  './cursor-chat-controller.js',
  './remote-selection-overlay.js',
  './cursor-limit-controller.js',
  './scene-graph.js',
  './engine-host.js',
  './yjs-loader.js',
  './vendor/yjs.bundle.mjs',
];
const CORE_URLS = STATIC_RELEASE?.core || DEVELOPMENT_CORE_URLS;
const RELEASE_ASSETS = new Set(STATIC_RELEASE?.assets || []);
const DEVELOPMENT_ASSETS = new Set(DEVELOPMENT_CORE_URLS.map((value) => new URL(value, SHELL_URL).pathname));
const pendingShellResources = new Map();
const shellResourceQueue = [];
let activeShellResources = 0;
const SHELL_FETCH_CONCURRENCY = 4;
const SHELL_QUEUE_LIMIT = 256;

let offlineDocumentDatabasePromise = null;

function offlineDocumentDatabase() {
  if (!offlineDocumentDatabasePromise) {
    offlineDocumentDatabasePromise = new Promise((resolve, reject) => {
      // The document cache owns schema upgrades. Opening a hard-coded older
      // version fails once that owner upgrades (currently version 3).
      const request = indexedDB.open(OFFLINE_DOCUMENT_DB_NAME);
      request.onsuccess = () => {
        const database = request.result;
        database.onversionchange = () => database.close();
        resolve(database);
      };
      request.onerror = () => reject(
        request.error || new Error('Could not open offline document assets'),
      );
      request.onblocked = () => reject(new Error('Offline document assets are blocked'));
      request.onupgradeneeded = () => {
        request.transaction?.abort();
      };
    }).catch((error) => {
      offlineDocumentDatabasePromise = null;
      throw error;
    });
  }
  return offlineDocumentDatabasePromise;
}

async function offlineClientIdentity(client) {
  if (!client?.id || !client?.url) return null;
  let documentId = '';
  try {
    const clientUrl = new URL(client.url);
    if (!isCanonicalShell(clientUrl) || clientUrl.searchParams.get('public') === '1') return null;
    documentId = clientUrl.searchParams.get('doc') || '';
    if (!documentId) return null;
  } catch (_) { return null; }
  // Workers sleep/restart independently of tabs, and a tab can log out while
  // they are alive. Ask the current client on every fallback instead of
  // trusting an in-memory identity map or a previously cached credential.
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const finish = (identity) => {
      clearTimeout(timeout);
      channel.port1.close();
      channel.port2.close();
      resolve(identity);
    };
    const timeout = setTimeout(() => finish(null), 1000);
    channel.port1.onmessage = (event) => {
      const userId = typeof event.data?.userId === 'string' ? event.data.userId : '';
      finish(userId && event.data?.documentId === documentId ? { userId, documentId } : null);
    };
    try { client.postMessage({ type: OFFLINE_DOCUMENT_IDENTITY_MESSAGE }, [channel.port2]); }
    catch (_) { finish(null); }
  });
}

async function offlineDocumentAsset(url, client) {
  try {
    const identity = await offlineClientIdentity(client);
    if (!identity) return null;
    const database = await offlineDocumentDatabase();
    if (!database.objectStoreNames.contains(OFFLINE_ASSET_STORE)
      || !database.objectStoreNames.contains(OFFLINE_DOCUMENT_STORE)) return null;
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction([OFFLINE_DOCUMENT_STORE, OFFLINE_ASSET_STORE], 'readonly');
      const ownerRequest = transaction.objectStore(OFFLINE_DOCUMENT_STORE).get(identity.documentId);
      ownerRequest.onerror = () => reject(ownerRequest.error || new Error('Could not read offline document owner'));
      ownerRequest.onsuccess = () => {
        const owner = ownerRequest.result;
        if (String(owner?.me?.id || '') !== identity.userId
          || !Array.isArray(owner?.assetUrls) || !owner.assetUrls.includes(url)) {
          resolve(null);
          return;
        }
        const request = transaction.objectStore(OFFLINE_ASSET_STORE).get(url);
        request.onsuccess = () => resolve(request.result || null);
        request.onerror = () => reject(request.error || new Error('Could not read offline document asset'));
      };
    });
  } catch (_error) {
    return null;
  }
}

function offlineAssetResponse(record, rangeHeader = '') {
  const blob = record?.blob;
  if (!(blob instanceof Blob)) return null;
  const contentType = record.contentType || blob.type || 'application/octet-stream';
  const range = String(rangeHeader || '').trim();
  if (!range) {
    return new Response(blob, {
      status: 200,
      headers: {
        'Accept-Ranges': 'bytes',
        'Content-Length': String(blob.size),
        'Content-Type': contentType,
      },
    });
  }
  const match = /^bytes=(\d*)-(\d*)$/i.exec(range);
  if (!match || (!match[1] && !match[2])) {
    return new Response(null, {
      status: 416,
      headers: { 'Content-Range': `bytes */${blob.size}` },
    });
  }
  let start;
  let end;
  if (!match[1]) {
    const suffixLength = Number(match[2]);
    if (!Number.isFinite(suffixLength) || suffixLength <= 0) {
      return new Response(null, {
        status: 416,
        headers: { 'Content-Range': `bytes */${blob.size}` },
      });
    }
    start = Math.max(0, blob.size - suffixLength);
    end = Math.max(0, blob.size - 1);
  } else {
    start = Number(match[1]);
    end = match[2] ? Number(match[2]) : Math.max(0, blob.size - 1);
  }
  if (
    !Number.isFinite(start)
    || !Number.isFinite(end)
    || start < 0
    || start >= blob.size
    || end < start
  ) {
    return new Response(null, {
      status: 416,
      headers: { 'Content-Range': `bytes */${blob.size}` },
    });
  }
  end = Math.min(end, Math.max(0, blob.size - 1));
  const body = blob.slice(start, end + 1, contentType);
  return new Response(body, {
    status: 206,
    headers: {
      'Accept-Ranges': 'bytes',
      'Content-Length': String(body.size),
      'Content-Range': `bytes ${start}-${end}/${blob.size}`,
      'Content-Type': contentType,
    },
  });
}

function isCanonicalShell(url) {
  return url.origin === SHELL_URL.origin
    && (url.pathname === SHELL_URL.pathname || url.pathname === `${SHELL_URL.pathname}index.html`);
}

function shellCacheKey(url) {
  if (url.origin !== SHELL_URL.origin || url.username || url.password) return null;
  if (isCanonicalShell(url)) return SHELL_URL.href;
  if ([...url.searchParams.keys()].some((key) => key !== 'v')) return null;
  if (STATIC_RELEASE) return RELEASE_ASSETS.has(url.pathname) ? url.origin + url.pathname : null;
  const relative = url.pathname.slice(SHELL_URL.pathname.length);
  if (!url.pathname.startsWith(SHELL_URL.pathname)) return null;
  if (/(?:^|\/)(?:tests?|fixtures?|__tests__)(?:\/|$)|\.(?:test|spec)\./i.test(relative)) return null;
  const developmentModule = /^(?:core|engine-host|viewer-app|inspector|engine\/pkg)\/[a-z0-9_./-]+\.(?:m?js|wasm)$/i.test(relative);
  const developmentAsset = /^(?:assets|cursors)\/[a-z0-9_./-]+\.(?:svg|png|webp|woff2?)$/i.test(relative);
  return DEVELOPMENT_ASSETS.has(url.pathname) || developmentModule || developmentAsset
    ? url.origin + url.pathname : null;
}

async function cacheableShellResponse(url, response) {
  if (!response?.ok || response.status !== 200 || response.redirected) return false;
  const type = response.headers.get('content-type') || '';
  if (isCanonicalShell(url)) {
    if (!/^text\/html(?:;|$)/i.test(type)) return false;
    if (!STATIC_RELEASE) return true;
    // Only the exact compiled, account-neutral shell may enter the shared
    // cache. A login redirect, personalized HTML or a different release fails.
    const digest = await crypto.subtle.digest('SHA-256', await response.clone().arrayBuffer());
    const actual = Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, '0')).join('');
    return actual === STATIC_RELEASE.shellHash;
  }
  if (/\b(?:private|no-store)\b/i.test(response.headers.get('cache-control') || '')) return false;
  if (/\.m?js$/i.test(url.pathname)) return /^(?:text|application)\/(?:javascript|ecmascript)(?:;|$)/i.test(type);
  if (/\.css$/i.test(url.pathname)) return /^text\/css(?:;|$)/i.test(type);
  if (/\.wasm$/i.test(url.pathname)) return /^application\/wasm(?:;|$)/i.test(type);
  return !/^text\/html(?:;|$)/i.test(type);
}

function drainShellResourceQueue() {
  while (activeShellResources < SHELL_FETCH_CONCURRENCY && shellResourceQueue.length) {
    const job = shellResourceQueue.shift();
    activeShellResources += 1;
    (async () => {
      try {
        const cache = await caches.open(CACHE_NAME);
        if (await cache.match(job.key)) return true;
        const url = new URL(job.key);
        const response = await fetch(job.key, {
          cache: isCanonicalShell(url) ? 'no-cache' : 'force-cache',
          credentials: 'omit', redirect: 'error',
        });
        if (!await cacheableShellResponse(url, response)) return false;
        await cache.put(job.key, response);
        return true;
      } catch (_error) { return false; }
    })().then(job.resolve).finally(() => {
      pendingShellResources.delete(job.key);
      activeShellResources -= 1;
      drainShellResourceQueue();
    });
  }
}

function cacheShellResource(key) {
  if (pendingShellResources.has(key)) return pendingShellResources.get(key);
  if (pendingShellResources.size >= SHELL_QUEUE_LIMIT) return Promise.resolve(false);
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  pendingShellResources.set(key, promise);
  shellResourceQueue.push({ key, resolve });
  drainShellResourceQueue();
  return promise;
}

async function cacheRuntimeUrls(urls) {
  const keys = new Set();
  for (const value of Array.isArray(urls) ? urls.slice(0, SHELL_QUEUE_LIMIT) : []) {
    try {
      if (typeof value !== 'string' || value.length > 2048) continue;
      const url = new URL(value, self.location.href);
      // A timing entry for ?doc= or a capability URL is not a prefetch target.
      // The canonical shell is supplied separately in CORE_URLS.
      if (isCanonicalShell(url) && url.search) continue;
      const key = shellCacheKey(url);
      if (key) keys.add(key);
    } catch (_error) { /* Untrusted messages cannot abort the whole batch. */ }
  }
  const results = await Promise.all([...keys].map(cacheShellResource));
  return results.every(Boolean);
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const ready = await cacheRuntimeUrls(CORE_URLS);
    if (STATIC_RELEASE && !ready) {
      await caches.delete(CACHE_NAME);
      throw new Error('Incomplete static release; retain the active offline shell');
    }
    // Let updates wait for existing editor tabs to close. Do not replace the
    // active worker or reload an editor with unsaved/realtime work in flight.
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter((key) => key.startsWith(CACHE_SCOPE_PREFIX) && key !== CACHE_NAME)
      .map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

async function cacheLiveResponse(request, response) {
  const url = new URL(request.url);
  const key = shellCacheKey(url);
  if (!key || request.headers.get('authorization') || request.cache === 'no-store') return;
  if (!response?.ok || response.status !== 200 || response.redirected) return;
  try {
    // Clone before the first await: the browser may consume the live body
    // while cache validation or storage is still pending.
    const cachedResponse = response.clone();
    if (!await cacheableShellResponse(url, cachedResponse)) return;
    const cache = await caches.open(CACHE_NAME);
    await cache.put(key, cachedResponse);
  } catch (_error) {
    // A cache write must never hold or fail a live viewer response.
  }
}

self.addEventListener('message', (event) => {
  if (event.data?.type === 'CACHE_URLS') {
    event.waitUntil((async () => {
      const sameRelease = !STATIC_RELEASE || event.data.buildId === STATIC_RELEASE.buildId;
      let sourceAllowed = !STATIC_RELEASE;
      try { sourceAllowed ||= isCanonicalShell(new URL(event.source?.url)); } catch (_error) { /* fail closed */ }
      const ready = sameRelease && sourceAllowed
        && await cacheRuntimeUrls(CORE_URLS)
        && await cacheRuntimeUrls(event.data.urls);
      event.source?.postMessage?.({ type: 'FIGMA_OFFLINE_SHELL_READY', ready, buildId: STATIC_RELEASE?.buildId || '' });
    })());
    return;
  }
  if (event.data?.type !== QA_API_BLACKOUT_MESSAGE) return;
  event.waitUntil((async () => {
    const sourceUrl = event.source?.url ? new URL(event.source.url) : null;
    const sourceContextToken = sourceUrl?.searchParams.get(
      NATIVE_SAFARI_CONTEXT_QUERY_KEY,
    ) || '';
    const requestedContextToken = String(event.data.contextToken || '');
    const contextToken = requestedContextToken || sourceContextToken;
    const sourceMatches = (
      contextToken
      && sourceContextToken
      && contextToken === sourceContextToken
    );
    let apiBase = '';
    try {
      apiBase = new URL(String(event.data.apiBase || '')).href.replace(/\/$/, '');
    } catch (_error) {
      // The acknowledgment below reports the invalid request without changing
      // any existing blackout state.
    }
    const enabled = event.data.enabled === true;
    const ok = qaControlAllowed && !!sourceMatches && (!enabled || !!apiBase);
    if (ok && enabled) qaApiBlackouts.set(contextToken, apiBase);
    if (ok && !enabled) qaApiBlackouts.delete(contextToken);
    const reply = {
      type: QA_API_BLACKOUT_MESSAGE,
      ok,
      enabled: ok ? enabled : false,
      contextToken,
    };
    if (event.ports?.[0]) event.ports[0].postMessage(reply);
    else event.source?.postMessage?.(reply);
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const requestUrl = new URL(request.url);
  if (
    requestUrl.origin !== self.location.origin
    && qaApiBlackouts.size === 0
  ) {
    return;
  }
  let liveCachePromise = Promise.resolve();
  const responsePromise = (async () => {
    const url = requestUrl;
    // A resulting navigation client is not readable until the response
    // commits. Awaiting it here makes the response wait on its own commit.
    const clientId = event.clientId;
    let clientPromise;
    const requestClient = () => clientPromise ||= (clientId ? self.clients.get(clientId) : Promise.resolve(null));
    const client = qaApiBlackouts.size ? await requestClient() : null;
    const contextToken = client?.url
      ? new URL(client.url).searchParams.get(NATIVE_SAFARI_CONTEXT_QUERY_KEY)
      : '';
    const blockedApiBase = contextToken ? qaApiBlackouts.get(contextToken) : '';
    if (
      blockedApiBase
      && (url.href === blockedApiBase || url.href.startsWith(`${blockedApiBase}/`))
    ) {
      throw new TypeError('Native Safari QA API blackout');
    }
    if (
      request.method !== 'GET'
      || !['http:', 'https:'].includes(url.protocol)
      || url.origin !== self.location.origin
      || url.pathname.startsWith('/v1/')
      || url.pathname.startsWith('/api/')
      || request.headers.get('authorization')
    ) {
      return fetch(request);
    }
    const rangeHeader = request.headers.get('range') || '';
    if (rangeHeader) {
      try {
        return await fetch(request);
      } catch (error) {
        const asset = await offlineDocumentAsset(url.href, await requestClient());
        const response = offlineAssetResponse(asset, rangeHeader);
        if (response) return response;
        throw error;
      }
    }
    const shellKey = request.cache === 'no-store' ? null : shellCacheKey(url);
    if (STATIC_RELEASE && shellKey && !isCanonicalShell(url)
      && request.cache !== 'reload' && request.cache !== 'no-cache' && request.cache !== 'no-store') {
      try {
        const cached = await (await caches.open(CACHE_NAME)).match(shellKey);
        if (cached) return cached;
      } catch (_error) { /* Storage failure must not prevent a network load. */ }
    }
    try {
      const response = await fetch(request);
      liveCachePromise = cacheLiveResponse(request, response);
      return response;
    } catch (error) {
      const cache = shellKey ? await caches.open(CACHE_NAME) : null;
      const cached = cache ? await cache.match(shellKey) : null;
      if (cached) return cached;
      const asset = await offlineDocumentAsset(url.href, await requestClient());
      const assetResponse = offlineAssetResponse(asset);
      if (assetResponse) return assetResponse;
      throw error;
    }
  })();
  event.respondWith(responsePromise);
  event.waitUntil(responsePromise.then(
    () => liveCachePromise,
    () => undefined,
  ));
});
