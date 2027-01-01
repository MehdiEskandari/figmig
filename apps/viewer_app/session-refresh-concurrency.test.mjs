import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { entry } from '../login_app/test-entry-module.mjs';

// Use the real Files session and preferences bridge in each simulated tab,
// before the legacy API script connects to it as it does in the browser.
const [filesSource, viewerSource, filesBridge] = await Promise.all([
  readFile(new URL('../files_app/modules/infra/api.js', import.meta.url), 'utf8'),
  readFile(new URL('./viewer-loader.js', import.meta.url), 'utf8'),
  build({
    stdin: {
      resolveDir: fileURLToPath(new URL('../files_app/src/legacy/', import.meta.url)),
      contents: "export * from './session-adapter'; export * from './ui-preferences-adapter';",
    },
    bundle: true, write: false, format: 'iife', globalName: 'window.FigmigFilesReact',
  }),
]);
const viewerStart = viewerSource.indexOf('  function usableStoredAuth(');
const viewerEnd = viewerSource.indexOf('  let jobAssetSessionInFlight', viewerStart);
assert.ok(viewerStart >= 0 && viewerEnd > viewerStart);
const sources = {
  files: filesBridge.outputFiles[0].text + '\n' + filesSource,
  invite: null,
  viewer: viewerSource.slice(viewerStart, viewerEnd),
};

function jwt(subject, nonce = '') {
  return `e30.${Buffer.from(JSON.stringify({ sub: subject, nonce })).toString('base64url')}.signature`;
}

function storage() {
  const values = new Map();
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)), removeItem: (key) => values.delete(key) };
}

function sessionFor(surface) {
  const redirects = [];
  const window = {
    addEventListener() {}, removeEventListener() {},
    FIGMA_API_BASE: 'https://app.figmig.test',
    sessionStorage: storage(), localStorage: storage(), history: { replaceState() {} },
    location: Object.assign(new URL('https://app.figmig.test/design/?doc=example'), { replace: (url) => redirects.push(url) }),
  };
  const context = vm.createContext({
    window, URL, URLSearchParams, Headers, FormData, AbortController, AbortSignal, atob, console,
    TAB_AUTH_STORAGE_KEY: 'figma.viewer.auth', AUTH_STORAGE_KEY: 'figma.auth', ACCOUNTS_STORAGE_KEY: 'figma.accounts',
    FIGMA_API_BASE: 'https://app.figmig.test', FIGMA_LOGIN_PATH: '/login/',
    fetch: () => { throw new Error('unexpected fetch'); },
    setTimeout: () => 1, clearTimeout() {},
  });
  if (surface === 'invite') {
    Object.assign(context, entry.createSessionClient({ storage: window.sessionStorage, persistent: window.localStorage, apiBase: window.FIGMA_API_BASE, fetcher: (...args) => context.fetch(...args), onExpired: () => redirects.push('expired') }));
  } else vm.runInContext(sources[surface], context);
  context.showToast = () => {};
  const selectAccount = (subject, token = jwt(subject, 'old')) => {
    const auth = { access_token: token, expires_at: Date.now() + 60000 };
    for (const key of ['figma.auth', 'figma.viewer.auth']) window.sessionStorage.setItem(key, JSON.stringify(auth));
    window.sessionStorage.setItem('figma.accounts', JSON.stringify([{ ...auth, user_id: subject, active: true }]));
  };
  selectAccount('account-a');
  return { context, window, redirects, selectAccount, request: (...args) => (context.apiFetch || context.authFetch)(...args) };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

for (const surface of Object.keys(sources)) {
  for (const outcome of ['success', 'unauthorized', 'network-rejection']) {
    test(`${surface}: account B owns its pending refresh when account A ends with ${outcome}`, async () => {
      const session = sessionFor(surface);
      const pending = [];
      const freshB = jwt('account-b', 'fresh');
      session.context.fetch = (url, init) => {
        if (url.endsWith('/v1/auth/refresh')) return new Promise((resolve, reject) => pending.push({ resolve, reject }));
        return Promise.resolve(new Response('{}', { status: init.headers.get('Authorization') === `Bearer ${freshB}` ? 200 : 401 }));
      };
      const refreshA = session.context.refreshAccessToken();
      await flush();
      assert.equal(pending.length, 1);
      session.selectAccount('account-b');
      const requestB = session.request('/v1/documents/b', { method: 'PATCH', body: '{}' }).then((response) => ({ response }), (error) => ({ error }));
      await flush();
      assert.equal(pending.length, 2, 'a different account cannot join A\'s refresh promise');
      if (outcome === 'network-rejection') pending[0].reject(new TypeError('network unavailable'));
      else pending[0].resolve(new Response(JSON.stringify({ access_token: jwt('account-a', 'fresh'), expires_in: 900 }), { status: outcome === 'success' ? 200 : 401 }));
      assert.equal(await refreshA, null);
      assert.equal(JSON.parse(session.window.sessionStorage.getItem('figma.auth')).access_token, jwt('account-b', 'old'));
      const secondRequestB = session.request('/v1/documents/b/second', { method: 'PATCH', body: '{}' }).then((response) => ({ response }), (error) => ({ error }));
      await flush();
      assert.equal(pending.length, 2, 'A cleanup must preserve B\'s in-flight deduplication');
      pending[1].resolve(new Response(JSON.stringify({ access_token: freshB, expires_in: 900 }), { status: 200 }));
      for (const result of await Promise.all([requestB, secondRequestB])) {
        assert.equal(result.error, undefined);
        assert.equal(result.response.status, 200);
      }
      assert.equal(JSON.parse(session.window.sessionStorage.getItem('figma.auth')).access_token, freshB);
      assert.deepEqual(session.redirects, []);
    });
  }

  test(`${surface}: synchronous refresh failure releases its pending entry for a later attempt`, async () => {
    const session = sessionFor(surface);
    session.context.fetch = () => { throw new TypeError('network unavailable'); };
    assert.equal(await session.context.refreshAccessToken(), null);
    const fresh = jwt('account-a', 'fresh');
    session.context.fetch = async () => new Response(JSON.stringify({ access_token: fresh, expires_in: 900 }), { status: 200 });
    assert.equal(await session.context.refreshAccessToken(), fresh);
  });
}
