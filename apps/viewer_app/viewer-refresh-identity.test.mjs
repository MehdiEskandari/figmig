import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const source = await readFile(new URL('./viewer-loader.js', import.meta.url), 'utf8');
const start = source.indexOf('  function usableStoredAuth(');
const end = source.indexOf('  let jobAssetSessionInFlight', start);
assert.ok(start >= 0 && end > start);
const authSource = source.slice(start, end);

function jwt(subject, nonce = '') {
  return `e30.${Buffer.from(JSON.stringify({ sub: subject, nonce })).toString('base64url')}.signature`;
}

function storage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
}

function viewer({ refreshedSubject = 'account-a', accessToken = jwt('account-a', 'old') } = {}) {
  const requests = [];
  const redirects = [];
  const sessionStorage = storage();
  const previousAuth = { access_token: accessToken, expires_at: Date.now() - 1 };
  sessionStorage.setItem('figma.viewer.auth', JSON.stringify(previousAuth));
  sessionStorage.setItem('figma.auth', JSON.stringify(previousAuth));
  sessionStorage.setItem('figma.accounts', JSON.stringify([{ ...previousAuth, user_id: 'account-a', active: true }]));
  const window = {
    sessionStorage, localStorage: storage(),
    location: { pathname: '/design/', search: '?doc=document-a', hash: '', replace: (url) => redirects.push(url) },
  };
  const context = vm.createContext({
    window, Headers, atob,
    TAB_AUTH_STORAGE_KEY: 'figma.viewer.auth', AUTH_STORAGE_KEY: 'figma.auth', ACCOUNTS_STORAGE_KEY: 'figma.accounts',
    FIGMA_API_BASE: 'https://app.figmig.test', FIGMA_LOGIN_PATH: '/login/',
    fetch: async (url, init) => {
      requests.push({ url, init });
      if (url.endsWith('/v1/auth/refresh')) {
        return new Response(JSON.stringify({ access_token: jwt(refreshedSubject, 'new'), expires_in: 900 }), { status: 200 });
      }
      return new Response('{}', { status: init.headers.get('Authorization') === `Bearer ${accessToken}` ? 401 : 200 });
    },
  });
  vm.runInContext(authSource, context);
  return { context, window, requests, redirects };
}

test('viewer refresh keeps the same account and retries the original mutation once', async () => {
  const session = viewer();
  const response = await session.context.apiFetch('/v1/documents/document-a', { method: 'PATCH', body: '{"name":"Edited"}' });
  assert.equal(response.status, 200);
  assert.equal(session.requests.length, 3);
  assert.equal(session.requests[2].init.headers.get('Authorization'), `Bearer ${jwt('account-a', 'new')}`);
  assert.equal(session.requests[2].init.body, '{"name":"Edited"}');
  assert.deepEqual(session.redirects, []);
});

test('viewer never retries a document mutation with another account refresh cookie', async () => {
  const session = viewer({ refreshedSubject: 'account-b' });
  await assert.rejects(session.context.apiFetch('/v1/documents/document-a', { method: 'PATCH', body: '{}' }), /session expired/);
  assert.equal(session.requests.length, 2);
  assert.equal(session.window.sessionStorage.getItem('figma.viewer.auth'), null);
  assert.equal(session.window.sessionStorage.getItem('figma.auth'), null);
  assert.equal(session.redirects.length, 1);
});

test('viewer fails closed when the old or refreshed token has no comparable subject', async () => {
  for (const options of [{ accessToken: 'invalid-token' }, { refreshedSubject: '' }]) {
    const session = viewer(options);
    await assert.rejects(session.context.apiFetch('/v1/documents/document-a'), /session expired/);
    assert.equal(session.requests.length, 2);
    assert.equal(session.window.sessionStorage.getItem('figma.viewer.auth'), null);
  }
});

test('offline restore passes the current tab identity to the cache and rejects unidentified sessions', async () => {
  const restoreStart = source.indexOf('  async function restoreOfflineBootstrap(');
  const restoreEnd = source.indexOf('  async function makeViewerAvailableOffline(', restoreStart);
  const restoreSource = source.slice(restoreStart, restoreEnd);
  const session = viewer();
  const loads = [];
  session.context.offlineDocumentCache = { load: async (documentId, options) => { loads.push([documentId, options.userId]); return null; } };
  session.context.offlineBootstrapInvalidated = () => false;
  vm.runInContext(restoreSource, session.context);
  assert.equal(await session.context.restoreOfflineBootstrap('document-a'), null);
  assert.deepEqual(loads, [['document-a', 'account-a']]);
  session.context.clearStoredAuth();
  assert.equal(await session.context.restoreOfflineBootstrap('document-a'), null);
  assert.equal(loads.length, 1);
});

test('a late viewer refresh cannot undo logout or overwrite the newly selected account', async () => {
  for (const nextToken of [null, jwt('account-b')]) {
    const session = viewer();
    const originalFetch = session.context.fetch;
    let finishRefresh;
    let refreshStarted;
    const started = new Promise((resolve) => { refreshStarted = resolve; });
    session.context.fetch = (url, init) => {
      if (!url.endsWith('/v1/auth/refresh')) return originalFetch(url, init);
      refreshStarted();
      return new Promise((resolve) => { finishRefresh = resolve; });
    };
    const mutation = session.context.apiFetch('/v1/documents/document-a', { method: 'PATCH', body: '{}' });
    await started;
    session.context.clearStoredAuth();
    if (nextToken) {
      session.window.sessionStorage.setItem('figma.auth', JSON.stringify({ access_token: nextToken }));
      session.window.sessionStorage.setItem('figma.viewer.auth', JSON.stringify({ access_token: nextToken }));
    }
    finishRefresh(new Response(JSON.stringify({ access_token: jwt('account-a', 'new'), expires_in: 900 }), { status: 200 }));
    await assert.rejects(mutation, /session changed/);
    assert.equal(JSON.parse(session.window.sessionStorage.getItem('figma.auth'))?.access_token ?? null, nextToken);
    assert.equal(JSON.parse(session.window.sessionStorage.getItem('figma.viewer.auth'))?.access_token ?? null, nextToken);
    assert.deepEqual(session.redirects, []);
  }
});

test('offline identity handoff answers only the current same-origin controller with the current tab account', () => {
  const replyStart = source.indexOf('  function replyToOfflineDocumentIdentityRequest(');
  const replyEnd = source.indexOf('  async function prepareOfflineShell()', replyStart);
  const session = viewer();
  const controller = {};
  session.context.navigator = { serviceWorker: { controller } };
  session.context.docParam = 'document-a';
  session.context.isPublicShareMode = () => false;
  session.window.location.origin = 'https://app.figmig.test';
  vm.runInContext(source.slice(replyStart, replyEnd), session.context);
  const replies = [];
  const event = { data: { type: 'FIGMA_OFFLINE_DOCUMENT_IDENTITY' }, ports: [{ postMessage: (data) => replies.push({ ...data }) }], source: controller, origin: 'https://app.figmig.test' };
  session.context.replyToOfflineDocumentIdentityRequest(event);
  assert.deepEqual(replies, [{ documentId: 'document-a', userId: 'account-a' }]);
  session.context.replyToOfflineDocumentIdentityRequest({ ...event, source: {} });
  session.context.replyToOfflineDocumentIdentityRequest({ ...event, origin: 'https://outside.test' });
  assert.equal(replies.length, 1);
  session.context.clearStoredAuth();
  session.context.replyToOfflineDocumentIdentityRequest(event);
  assert.equal(replies[1].userId, '');
  session.context.isPublicShareMode = () => true;
  session.context.replyToOfflineDocumentIdentityRequest(event);
  assert.equal(replies[2].userId, '');
});

for (const phase of ['initial', 'retry', 'same-account-rotation']) {
  test(`viewer request identity remains stable during ${phase}`, async () => {
    const session = viewer();
    let reply;
    let announce;
    const started = new Promise((resolve) => { announce = resolve; });
    const calls = [];
    session.context.fetch = async (url, init) => {
      calls.push(url);
      if (url.endsWith('/v1/auth/refresh')) return new Response(JSON.stringify({ access_token: jwt('account-a', 'new'), expires_in: 900 }), { status: 200 });
      const isRetry = init.headers.get('Authorization') === `Bearer ${jwt('account-a', 'new')}`;
      if (phase === 'same-account-rotation' && isRetry) return new Response('{}', { status: 200 });
      if ((phase === 'retry') === isRetry) {
        announce();
        return new Promise((resolve) => { reply = resolve; });
      }
      return new Response('{}', { status: 401 });
    };
    const mutation = session.context.apiFetch('/v1/documents/document-a', { method: 'PATCH', body: '{}' });
    await started;
    const next = phase === 'same-account-rotation' ? jwt('account-a', 'new') : jwt('account-b');
    for (const key of ['figma.auth', 'figma.viewer.auth']) session.window.sessionStorage.setItem(key, JSON.stringify({ access_token: next, expires_at: Date.now() + 60000 }));
    reply(new Response('{}', { status: 401 }));
    if (phase === 'same-account-rotation') assert.equal((await mutation).status, 200);
    else await assert.rejects(mutation, /session changed/);
    assert.equal(JSON.parse(session.window.sessionStorage.getItem('figma.auth')).access_token, next);
    assert.equal(calls.length, phase === 'retry' ? 3 : phase === 'initial' ? 1 : 2);
    assert.deepEqual(session.redirects, []);
  });
}
