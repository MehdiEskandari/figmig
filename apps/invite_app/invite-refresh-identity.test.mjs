import assert from 'node:assert/strict';
import test from 'node:test';
import { entry } from '../login_app/test-entry-module.mjs';

function jwt(subject, nonce = '') {
  return `e30.${Buffer.from(JSON.stringify({ sub: subject, nonce })).toString('base64url')}.signature`;
}

function storage() {
  const values = new Map();
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)), removeItem: (key) => values.delete(key) };
}

function invite(refreshedSubject = 'account-a') {
  const requests = [];
  const sessionStorage = storage();
  const original = jwt('account-a', 'old');
  sessionStorage.setItem('figma.auth', JSON.stringify({ access_token: original, expires_at: Date.now() - 1 }));
  sessionStorage.setItem('figma.viewer.auth', JSON.stringify({ access_token: original }));
  const context = {
    fetch: async (url, init) => {
      requests.push({ url, init });
      if (url.endsWith('/v1/auth/refresh')) return new Response(JSON.stringify({ access_token: jwt(refreshedSubject, 'new'), expires_in: 900 }), { status: 200 });
      return new Response('{}', { status: init.headers.get('Authorization') === `Bearer ${original}` ? 401 : 200 });
    },
  };
  const client = entry.createSessionClient({ storage: sessionStorage, persistent: storage(), apiBase: 'https://app.figmig.test', fetcher: (...args) => context.fetch(...args), onExpired() {} });
  Object.assign(context, client);
  return { context, sessionStorage, requests };
}

test('invite refresh retains the signed-in identity and refreshes both tab mirrors', async () => {
  const session = invite();
  const response = await session.context.authFetch('/v1/invites/accept', { method: 'POST', body: '{"token":"test-invite"}' });
  assert.equal(response.status, 200);
  assert.equal(session.requests.length, 3);
  assert.equal(JSON.parse(session.sessionStorage.getItem('figma.viewer.auth')).access_token, jwt('account-a', 'new'));
});

test('invite acceptance never retries under a different refresh-cookie account', async () => {
  const session = invite('account-b');
  await assert.rejects(session.context.authFetch('/v1/invites/accept', { method: 'POST', body: '{}' }), /session expired/);
  assert.equal(session.requests.length, 2);
  assert.equal(session.sessionStorage.getItem('figma.auth'), null);
  assert.equal(session.sessionStorage.getItem('figma.viewer.auth'), null);
});

test('a late invite refresh cannot resurrect credentials after logout', async () => {
  const session = invite();
  const originalFetch = session.context.fetch;
  let finishRefresh;
  let refreshStarted;
  const started = new Promise((resolve) => { refreshStarted = resolve; });
  session.context.fetch = (url, init) => {
    if (!url.endsWith('/v1/auth/refresh')) return originalFetch(url, init);
    refreshStarted();
    return new Promise((resolve) => { finishRefresh = resolve; });
  };
  const mutation = session.context.authFetch('/v1/invites/accept', { method: 'POST', body: '{}' });
  await started;
  session.sessionStorage.removeItem('figma.auth');
  session.sessionStorage.removeItem('figma.viewer.auth');
  finishRefresh(new Response(JSON.stringify({ access_token: jwt('account-a', 'new'), expires_in: 900 }), { status: 200 }));
  await assert.rejects(mutation, /session changed/);
  assert.equal(session.sessionStorage.getItem('figma.auth'), null);
  assert.equal(session.sessionStorage.getItem('figma.viewer.auth'), null);
});

for (const phase of ['initial', 'retry', 'same-account-rotation']) {
  test(`invite request identity remains stable during ${phase}`, async () => {
    const session = invite();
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
    const mutation = session.context.authFetch('/v1/invites/accept', { method: 'POST', body: '{}' });
    await started;
    const next = phase === 'same-account-rotation' ? jwt('account-a', 'new') : jwt('account-b');
    for (const key of ['figma.auth', 'figma.viewer.auth']) session.sessionStorage.setItem(key, JSON.stringify({ access_token: next, expires_at: Date.now() + 60000 }));
    reply(new Response('{}', { status: 401 }));
    if (phase === 'same-account-rotation') assert.equal((await mutation).status, 200);
    else await assert.rejects(mutation, /session changed/);
    assert.equal(JSON.parse(session.sessionStorage.getItem('figma.auth')).access_token, next);
    assert.equal(calls.length, phase === 'retry' ? 3 : phase === 'initial' ? 1 : 2);
  });
}

test('a successful late response cannot publish an invitation result for a different account', async () => {
  const session = invite(); let reply;
  session.context.fetch = () => new Promise(resolve => { reply = resolve; });
  const mutation = session.context.authFetch('/v1/invites/accept', { method: 'POST', body: '{}' });
  session.sessionStorage.setItem('figma.auth', JSON.stringify({ access_token: jwt('account-b') }));
  reply(Response.json({ workspace_id: 'wrong-account-result' }));
  await assert.rejects(mutation, /session changed/);
  assert.equal(JSON.parse(session.sessionStorage.getItem('figma.auth')).access_token, jwt('account-b'));
});

test('refresh never overwrites an unrelated account-list identity or carries legacy refresh tokens forward', async () => {
  const session = invite();
  session.sessionStorage.setItem('figma.accounts', JSON.stringify([
    { user_id: 'account-b', access_token: jwt('account-b'), refresh_token: 'legacy-b', active: true },
    { user_id: 'account-c', access_token: jwt('account-c'), refresh_token: 'legacy-c', active: false },
  ]));
  await session.context.refreshAccessToken();
  const accounts = JSON.parse(session.sessionStorage.getItem('figma.accounts'));
  assert.equal(accounts[0].access_token, jwt('account-b')); assert.equal(accounts[1].access_token, jwt('account-c')); assert.equal(JSON.stringify(accounts).includes('refresh_token'), false);
});
