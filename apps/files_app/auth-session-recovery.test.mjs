import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const { outputFiles } = await build({ stdin: { contents: "export * from './src/features/session/service'; export * from './src/features/session/repository';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm' });
const typed = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);

const apiSource = await readFile(new URL('./modules/infra/api.js', import.meta.url), 'utf8');
const htmlSource = await readFile(new URL('./index.html', import.meta.url), 'utf8');

function jwt(subject, nonce = '') {
  return `e30.${Buffer.from(JSON.stringify({ sub: subject, nonce })).toString('base64url')}.signature`;
}

const expiredAccess = jwt('account-a', 'expired');
const freshAccess = jwt('account-a', 'fresh');

function storage() {
  const entries = new Map();
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, String(value)),
    removeItem: (key) => entries.delete(key),
  };
}

function filesSession({ auth = { access_token: expiredAccess, expires_at: Date.now() - 1000 }, fetch = async () => { throw new Error('unexpected fetch'); } } = {}) {
  const redirects = [];
  const window = {
    location: Object.assign(new URL('https://app.figmig.test/files/'), { replace: (url) => redirects.push(url) }),
    sessionStorage: storage(), localStorage: storage(), history: { replaceState() {} },
    FIGMA_API_BASE: 'https://app.figmig.test',
    FigmigFilesReact: { connectFilesUiPreferences() {}, connectFilesSession: typed.createFilesSession, filesAccessTokenSubject: typed.accessTokenSubject, filesAccountIdentityKey: typed.accountIdentityKey },
  };
  if (auth) window.sessionStorage.setItem('figma.auth', JSON.stringify(auth));
  const document = { documentElement: { style: {}, dataset: {} } };
  const context = vm.createContext({ window, document, URL, URLSearchParams, Headers, FormData, fetch, console, atob });
  vm.runInContext(apiSource, context);
  return { window, document, context, redirects };
}

test('files first-paint gate admits an expired tab token for cookie refresh', () => {
  const session = filesSession();
  const gate = htmlSource.match(/<script>([\s\S]*?)<\/script>/)[1];
  vm.runInContext(gate, session.context);
  assert.deepEqual(session.redirects, []);
  assert.notEqual(session.document.documentElement.style.visibility, 'hidden');
});

test('files first-paint gate still rejects missing or empty credentials', () => {
  for (const auth of [null, { access_token: '', expires_at: Date.now() + 60000 }]) {
    const session = filesSession({ auth });
    vm.runInContext(htmlSource.match(/<script>([\s\S]*?)<\/script>/)[1], session.context);
    assert.equal(session.redirects.length, 1);
    assert.equal(session.document.documentElement.style.visibility, 'hidden');
  }
});

test('parallel expired-token requests refresh once then use the refreshed identity', async () => {
  const calls = [];
  const session = filesSession({ fetch: async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith('/v1/auth/refresh')) {
      await Promise.resolve();
      return new Response(JSON.stringify({ access_token: freshAccess, expires_in: 900 }), { status: 200 });
    }
    assert.equal(init.headers.get('Authorization'), `Bearer ${freshAccess}`);
    return new Response('{}', { status: 200 });
  } });
  await Promise.all([session.context.authFetch('/v1/me'), session.context.authFetch('/v1/workspaces')]);
  assert.equal(calls.filter((call) => call.url.endsWith('/v1/auth/refresh')).length, 1);
  assert.deepEqual(session.redirects, []);
  assert.equal(JSON.parse(session.window.sessionStorage.getItem('figma.viewer.auth')).access_token, freshAccess);
});

test('rejected expiry recovery clears all same-tab credential mirrors and redirects once', async () => {
  let refreshes = 0;
  const session = filesSession({ fetch: async () => { refreshes += 1; return new Response('{}', { status: 401 }); } });
  const results = await Promise.allSettled([session.context.authFetch('/v1/me'), session.context.authFetch('/v1/workspaces')]);
  assert.equal(results.every((result) => result.status === 'rejected'), true);
  assert.equal(refreshes, 1);
  assert.equal(session.redirects.length, 1);
  assert.match(session.redirects[0], /reason=expired/);
  for (const key of ['figma.auth', 'figma.accounts', 'figma.viewer.auth']) {
    assert.equal(session.window.sessionStorage.getItem(key), null, key);
  }
});

test('explicit session cleanup removes the viewer credential mirror', () => {
  const session = filesSession();
  assert.ok(session.window.sessionStorage.getItem('figma.viewer.auth'));
  session.context.clearStoredAuth();
  assert.equal(session.window.sessionStorage.getItem('figma.viewer.auth'), null);
});

test('a different account refresh cookie never replaces the files tab identity or retries its mutation', async () => {
  const requests = [];
  const session = filesSession({ fetch: async (url) => {
    requests.push(url);
    return new Response(JSON.stringify({ access_token: jwt('account-b'), expires_in: 900 }), { status: 200 });
  } });
  await assert.rejects(session.context.authFetch('/v1/documents/document-a', { method: 'PATCH', body: '{}' }));
  assert.deepEqual(requests, ['https://app.figmig.test/v1/auth/refresh']);
  assert.equal(session.window.sessionStorage.getItem('figma.auth'), null);
  assert.equal(session.window.sessionStorage.getItem('figma.viewer.auth'), null);
  assert.equal(session.redirects.length, 1);
});

test('a late files refresh cannot undo logout or overwrite an account switch', async () => {
  for (const nextToken of [null, jwt('account-b')]) {
    let finishRefresh;
    const response = new Promise((resolve) => { finishRefresh = resolve; });
    const session = filesSession({ fetch: () => response });
    const mutation = session.context.authFetch('/v1/documents/document-a', { method: 'PATCH', body: '{}' });
    session.context.clearStoredAuth();
    if (nextToken) session.window.sessionStorage.setItem('figma.auth', JSON.stringify({ access_token: nextToken, expires_at: Date.now() + 60000 }));
    finishRefresh(new Response(JSON.stringify({ access_token: freshAccess, expires_in: 900 }), { status: 200 }));
    await assert.rejects(mutation, /session changed/);
    assert.equal(JSON.parse(session.window.sessionStorage.getItem('figma.auth'))?.access_token ?? null, nextToken);
    assert.deepEqual(session.redirects, []);
  }
});

for (const phase of ['initial', 'retry', 'same-account-rotation']) {
  test(`files request identity remains stable during ${phase}`, async () => {
    let reply;
    let announce;
    const started = new Promise((resolve) => { announce = resolve; });
    const calls = [];
    const session = filesSession({
      auth: { access_token: expiredAccess, expires_at: Date.now() + 60000 },
      fetch: async (url, init) => {
        calls.push(url);
        if (url.endsWith('/v1/auth/refresh')) return new Response(JSON.stringify({ access_token: freshAccess, expires_in: 900 }), { status: 200 });
        const isRetry = init.headers.get('Authorization') === `Bearer ${freshAccess}`;
        if (phase === 'same-account-rotation' && isRetry) return new Response('{}', { status: 200 });
        if ((phase === 'retry') === isRetry) {
          announce();
          return new Promise((resolve) => { reply = resolve; });
        }
        return new Response('{}', { status: 401 });
      },
    });
    const mutation = session.context.authFetch('/v1/documents/document-a', { method: 'PATCH', body: '{}' });
    await started;
    const next = phase === 'same-account-rotation' ? freshAccess : jwt('account-b');
    for (const key of ['figma.auth', 'figma.viewer.auth']) session.window.sessionStorage.setItem(key, JSON.stringify({ access_token: next, expires_at: Date.now() + 60000 }));
    reply(new Response('{}', { status: 401 }));
    if (phase === 'same-account-rotation') assert.equal((await mutation).status, 200);
    else await assert.rejects(mutation, /session changed/);
    assert.equal(JSON.parse(session.window.sessionStorage.getItem('figma.auth')).access_token, next);
    assert.equal(calls.length, phase === 'retry' ? 3 : phase === 'initial' ? 1 : 2);
    assert.deepEqual(session.redirects, []);
  });
}

// Browser avatar uploads need a native boundary, including after token refresh.
test('multipart upload preserves FormData and omits the JSON content type on retry', async () => {
  const body = new FormData(); body.append('file', new Blob(['avatar'], { type: 'image/png' }), 'avatar.png');
  let uploads = 0;
  const session = filesSession({ auth: { access_token: expiredAccess, expires_at: Date.now() + 60000 }, fetch: async (url, init) => {
    if (url.endsWith('/v1/auth/refresh')) return new Response(JSON.stringify({ access_token: freshAccess, expires_in: 900 }));
    uploads++;
    assert.equal(init.body, body);
    assert.equal(init.headers.has('Content-Type'), false);
    assert.equal(init.headers.get('Authorization'), `Bearer ${uploads === 1 ? expiredAccess : freshAccess}`);
    return new Response('{}', { status: uploads === 1 ? 401 : 200 });
  } });
  assert.equal((await session.context.authFetch('/v1/me/avatar', { method: 'POST', body })).status, 200);
  assert.equal(uploads, 2);
});
test('JSON requests retain their existing content type', async () => {
  const session = filesSession({ auth: { access_token: freshAccess, expires_at: Date.now() + 60000 }, fetch: async (_url, init) => {
    assert.equal(init.headers.get('Content-Type'), 'application/json'); return new Response('{}');
  } });
  await session.context.authFetch('/v1/me', { method: 'PATCH', body: '{"display_name":"Avatar QA"}' });
});

test('rejected settings credentials retain the session and return the unread API error once', async () => {
  for (const [path, method, code] of [
    ['/v1/me/password', 'POST', 'invalid_credentials'], ['/v1/me/email-change', 'POST', 'invalid_credentials'],
    ['/v1/auth/2fa/setup', 'POST', 'invalid_credentials'], ['/v1/auth/2fa', 'DELETE', 'invalid_credentials'],
    ['/v1/auth/2fa/confirm', 'POST', 'totp_invalid'],
  ]) {
    let calls = 0;
    const session = filesSession({ auth: { access_token: freshAccess, expires_at: Date.now() + 60000 }, fetch: async () => { calls++; return Response.json({ code, message: 'Rejected' }, { status: 401 }); } });
    const response = await session.context.authFetch(path, { method, body: '{}' });
    assert.equal(response.status, 401); assert.equal((await response.json()).code, code); assert.equal(calls, 1);
    assert.equal(JSON.parse(session.window.sessionStorage.getItem('figma.auth')).access_token, freshAccess); assert.deepEqual(session.redirects, []);
  }
});
test('an expired settings token refreshes normally before a rejected password is returned', async () => {
  const calls = [];
  const session = filesSession({ auth: { access_token: expiredAccess, expires_at: Date.now() + 60000 }, fetch: async (url, init) => {
    calls.push(url);
    if (url.endsWith('/v1/auth/refresh')) return Response.json({ access_token: freshAccess, expires_in: 900 });
    return Response.json({ code: init.headers.get('Authorization') === `Bearer ${freshAccess}` ? 'invalid_credentials' : 'invalid_token' }, { status: 401 });
  } });
  const response = await session.context.authFetch('/v1/me/password', { method: 'POST', body: '{}' });
  assert.equal(response.status, 401); assert.equal(calls.length, 3); assert.deepEqual(session.redirects, []);
  assert.equal(JSON.parse(session.window.sessionStorage.getItem('figma.auth')).access_token, freshAccess);
});
test('credential-like errors on unrelated endpoints or methods do not bypass expired-session recovery', async () => {
  for (const [path, method] of [['/v1/documents', 'POST'], ['/v1/me/password', 'GET'], ['/v1/auth/2fa', 'POST']]) {
    let refreshes = 0;
    const session = filesSession({ auth: { access_token: expiredAccess, expires_at: Date.now() + 60000 }, fetch: async url => {
      if (url.endsWith('/v1/auth/refresh')) refreshes++;
      return Response.json({ code: 'invalid_credentials' }, { status: 401 });
    } });
    await assert.rejects(session.context.authFetch(path, { method, body: '{}' })); assert.equal(refreshes, 1); assert.equal(session.redirects.length, 1);
  }
});
test('a delayed credential error cannot return as the next account', async () => {
  let reply, started;
  const ready = new Promise(resolve => { started = resolve; });
  const session = filesSession({ auth: { access_token: freshAccess, expires_at: Date.now() + 60000 }, fetch: async () => { started(); return new Promise(resolve => { reply = resolve; }); } });
  const result = session.context.authFetch('/v1/me/password', { method: 'POST', body: '{}' });
  await ready; session.window.sessionStorage.setItem('figma.auth', JSON.stringify({ access_token: jwt('account-b'), expires_at: Date.now() + 60000 }));
  reply(Response.json({ code: 'invalid_credentials' }, { status: 401 }));
  await assert.rejects(result, /session changed/); assert.deepEqual(session.redirects, []);
});
