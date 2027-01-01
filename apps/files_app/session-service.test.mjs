import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
const { outputFiles } = await build({ stdin: { contents: "export * from './src/features/session/service';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm' });
const { createFilesSession } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const jwt = (sub, nonce = '') => `e30.${Buffer.from(JSON.stringify({ sub, nonce })).toString('base64url')}.signature`;
const tokenA = jwt('a'), tokenB = jwt('b');
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { resolve, reject, promise }; };
const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
const storage = () => { const entries = new Map(); return { entries, getItem: key => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, String(value)), removeItem: key => entries.delete(key) }; };
function harness(t, overrides = {}) {
  const tab = storage(), local = storage(), requests = [], timers = new Map(), redirects = [], plans = [];
  const auth = (token, expires_at = Date.now() + 60000) => tab.setItem('figma.auth', JSON.stringify({ access_token: token, expires_at }));
  auth(tokenA); let sequence = 0;
  const host = { storage: tab, persistent: local, apiBase: 'https://api.example.test', clearPendingInvite() {}, redirect: value => redirects.push(value), planLimit: value => plans.push(value),
    fetch(url, init) { const task = deferred(); requests.push({ ...task, url, init }); return task.promise; },
    schedule(fn) { const key = ++sequence; timers.set(key, fn); return key; }, cancel(key) { timers.delete(key); }, ...overrides };
  const service = createFilesSession(host); t.after(() => service.dispose());
  return { tab, local, service, host, auth, requests, timers, redirects, plans, respond(index, body = {}, status = 200) { requests[index].resolve(Response.json(body, { status })); } };
}
test('safe immutable snapshot exposes no credentials and keeps epoch across refresh and profile backfill', async t => {
  const h = harness(t), capture = h.service.capture(), seen = [];
  h.service.subscribe(value => seen.push(value));
  assert.equal(h.service.backfillAccount({ id: 'a', email: 'a@example.test', display_name: 'A', refresh_token: 'never' }, capture), true);
  const initial = h.service.snapshot(); assert.equal(initial.epoch, capture.epoch); assert.equal(Object.isFrozen(initial), true); assert.equal(Object.isFrozen(initial.account), true);
  assert.doesNotMatch(JSON.stringify(initial), /access_token|refresh_token|signature/);
  const refresh = h.service.refresh(); await settle(); h.respond(0, { access_token: jwt('a', 'new'), expires_in: 900 }); await refresh;
  assert.equal(h.service.isCurrent(capture), true); assert.equal(h.service.snapshot().identity, 'a'); assert.equal(seen.length, 1, 'token rotation does not publish private state');
});
test('logout then login with the same subject is a new lifetime and rejects old captures', t => {
  const h = harness(t), prior = h.service.capture(); h.service.clear(prior); h.auth(jwt('a', 'relogin'));
  assert.equal(h.service.snapshot().identity, prior.identity); assert.equal(h.service.isCurrent(prior), false);
  assert.equal(h.service.backfillAccount({ id: 'stale', email: 'stale@example.test' }, prior), false);
  assert.equal(h.service.clear(prior), false); assert.equal(h.service.raw().access_token, jwt('a', 'relogin'));
});
test('late successful and retried-success responses cannot publish into another session', async t => {
  for (const retry of [false, true]) {
    const h = harness(t); const task = h.service.request('/v1/me'); await settle();
    if (retry) { h.respond(0, {}, 401); await settle(); h.respond(1, { access_token: jwt('a', 'fresh'), expires_in: 900 }); await settle(); }
    h.auth(tokenB); h.respond(retry ? 2 : 0, { id: 'a' }); await assert.rejects(task, /session changed/); assert.equal(h.service.raw().access_token, tokenB); assert.deepEqual(h.redirects, []);
  }
});
test('402 body decoding is fenced and leaves a replacement account upgrade dialog untouched', async t => {
  const h = harness(t), body = deferred(), task = h.service.request('/v1/documents', { method: 'POST' }); await settle();
  const response = new Response('{}', { status: 402 }); response.clone = () => ({ json: () => body.promise });
  h.requests[0].resolve(response); await settle(); h.auth(tokenB); body.resolve({ message: 'A only cap' });
  await assert.rejects(task, /session changed/); assert.deepEqual(h.plans, []);
});
test('402 policy preserves unread body and opt-out for inline limit handling', async t => {
  for (const handlePlanLimit of [true, false]) {
    const h = harness(t), task = h.service.request('/v1/documents', { method: 'POST' }, { handlePlanLimit }); await settle();
    h.respond(0, { message: 'Limit message' }, 402); const response = await task;
    assert.equal((await response.json()).message, 'Limit message'); assert.deepEqual(h.plans, handlePlanLimit ? ['Limit message'] : []);
  }
});
test('late legacy /me cannot restore logout, overwrite another account, or roll back refreshed credentials', async t => {
  for (const action of ['logout', 'switch', 'refresh']) {
    const h = harness(t), task = h.service.migrateSingleAccount(); await settle();
    if (action === 'logout') h.service.clear(); else h.auth(action === 'switch' ? tokenB : jwt('a', 'fresh'));
    h.respond(0, { id: 'a', email: 'late@example.test' }); assert.equal(await task, false);
    assert.deepEqual(h.service.accounts(), []); assert.equal(h.service.raw()?.access_token || null, action === 'logout' ? null : action === 'switch' ? tokenB : jwt('a', 'fresh'));
  }
});
test('legacy profile body parsing is fenced even after the response passed transport checks', async t => {
  const h = harness(t), body = deferred(), task = h.service.migrateSingleAccount(); await settle();
  h.requests[0].resolve({ ok: true, json: () => body.promise }); await settle(); h.service.clear(); h.auth(tokenA);
  body.resolve({ id: 'a' }); assert.equal(await task, false); assert.deepEqual(h.service.accounts(), []);
});
test('account repository sanitizes credentials, preserves inactive accounts, deduplicates backfilled identity and promotes newest account', t => {
  const h = harness(t), now = Date.now();
  h.service.saveAccounts([
    { user_id: null, email: '', access_token: tokenA, expires_at: now + 60000, active: true, refresh_token: 'secret' },
    { user_id: 'a', email: 'old@example.test', access_token: jwt('a', 'old'), active: false },
    { user_id: 'b', email: 'b@example.test', access_token: tokenB, active: false, added_at: now },
  ]);
  const ticket = h.service.capture(); h.service.backfillAccount({ id: 'a', email: 'a@example.test' }, ticket);
  assert.equal(h.service.isCurrent(ticket), true); assert.equal(h.service.accounts().length, 2); assert.doesNotMatch(h.tab.getItem('figma.accounts'), /refresh_token|secret/);
  assert.equal(h.service.removeAccount('a', ticket), true); assert.equal(h.service.raw().access_token, tokenB); assert.equal(h.service.activeAccount().user_id, 'b'); assert.equal(h.service.isCurrent(ticket), false);
  assert.equal(h.service.selectAccount('missing'), false); assert.equal(h.service.raw().access_token, tokenB);
});
test('partial credential writes roll back all three tab mirrors', t => {
  const h = harness(t); h.service.backfillAccount({ id: 'a', email: 'a@example.test' }, h.service.capture()); const prior = [...h.tab.entries];
  const write = h.tab.setItem; let fail = true;
  h.tab.setItem = (key, value) => { if (key === 'figma.viewer.auth' && fail) { fail = false; throw new Error('quota'); } write(key, value); };
  assert.equal(h.service.saveAccounts([{ user_id: 'b', access_token: tokenB, active: true }]), false); assert.deepEqual([...h.tab.entries], prior); assert.equal(h.service.snapshot().identity, 'a');
});
test('legacy credential adoption is sanitized and removes persistent bearer material', t => {
  const tab = storage(), local = storage(); local.setItem('figma.auth', JSON.stringify({ access_token: tokenA, refresh_token: 'legacy' })); local.setItem('figma.accounts', JSON.stringify([{ access_token: tokenA, refresh_token: 'legacy', active: true }]));
  const h = harness(t, { storage: tab, persistent: local }); assert.equal(h.service.raw().access_token, tokenA);
  assert.equal(local.getItem('figma.auth'), null); assert.equal(local.getItem('figma.accounts'), null); assert.doesNotMatch(tab.getItem('figma.accounts'), /refresh_token|legacy/);
});
test('asset sessions coalesce within one lifetime and renewal is disposed on logout', async t => {
  const h = harness(t), first = h.service.ensureJobAssets(); assert.equal(h.service.ensureJobAssets(), first); await settle(); h.respond(0); await first;
  assert.equal(h.requests.length, 1); assert.equal(h.timers.size, 1); const callback = [...h.timers.values()][0]; h.service.clear(); assert.equal(h.timers.size, 0); callback(); await settle(); assert.equal(h.requests.length, 1);
});
test('old asset completion never schedules renewal or clears a new session in-flight operation', async t => {
  const h = harness(t), old = h.service.ensureJobAssets(); await settle(); h.auth(tokenB); const next = h.service.ensureJobAssets(); await settle();
  assert.equal(h.requests[0].init.signal.aborted, true); h.respond(0); await assert.rejects(old, /session changed/);
  assert.equal(h.service.ensureJobAssets(), next); assert.equal(h.timers.size, 0); h.respond(1); await next; assert.equal(h.timers.size, 1);
});
test('caller abort propagates and disposal prevents stale requests, renewal and credential publication', async t => {
  const h = harness(t), abort = new AbortController(), task = h.service.request('/v1/me', { signal: abort.signal }); await settle(); abort.abort(); assert.equal(h.requests[0].init.signal.aborted, true);
  const capture = h.service.capture(); h.service.dispose(); h.respond(0); await assert.rejects(task, /session changed/); assert.equal(h.service.isCurrent(capture), false);
  assert.equal(h.service.saveAccounts([{ access_token: tokenB, active: true }]), false); assert.equal(h.service.raw(), null); assert.equal(h.tab.getItem('figma.auth').includes(tokenA), true, 'page teardown does not log out the account');
});

const classicTagApi = await readFile(new URL('./modules/docs/tag-api.js', import.meta.url), 'utf8');
function logoutHarness(h) {
  const source = classicTagApi.match(/async function performLogout\(\) \{[\s\S]*?\n\}/)[0];
  const pending = deferred(), navigations = [], events = [];
  const window = { FigmigFilesReact: { captureFilesSession: h.service.capture, isFilesSessionCurrent: h.service.isCurrent, stopNotifications: () => events.push('stop'), stopSettingsPreferences: () => events.push('stop-prefs') }, location: { pathname: '/files/', replace: url => navigations.push(url), reload: () => navigations.push('reload') } };
  const deps = { window, readStoredAuth: h.service.usable, activeAccount: h.service.activeAccount, clearPendingInviteToken: () => events.push('invite-clear'), fetch: () => pending.promise, FIGMA_API_BASE: 'https://api.example.test', FIGMA_LOGIN_PATH: '/login/', loadAccounts: h.service.accounts, removeAccountById: h.service.removeAccount, accountIdentityKey: account => String(account?.user_id || account?.email || '').toLowerCase(), clearStoredAuth: h.service.clear };
  const logout = Function(...Object.keys(deps), `${source}; return performLogout`)(...Object.values(deps));
  return { logout, pending, navigations, events };
}
test('logout waits cannot remove or navigate a replacement login even with the same subject', async t => {
  for (const token of [tokenB, jwt('a', 'new-login')]) {
    const h = harness(t), l = logoutHarness(h), result = l.logout();
    assert.deepEqual(l.events, ['invite-clear', 'stop', 'stop-prefs']);
    h.service.clear(); h.auth(token); l.pending.resolve(new Response('{}')); await result;
    assert.equal(h.service.raw().access_token, token); assert.deepEqual(l.navigations, []);
  }
});
test('logout promotes another account and preserves its viewer credential mirror', async t => {
  const h = harness(t); h.service.saveAccounts([{ user_id: 'a', access_token: tokenA, active: true }, { user_id: 'b', access_token: tokenB, active: false }]);
  const l = logoutHarness(h), result = l.logout(); l.pending.resolve(new Response('{}')); await result;
  assert.equal(h.service.raw().access_token, tokenB); assert.equal(JSON.parse(h.tab.getItem('figma.viewer.auth')).access_token, tokenB); assert.deepEqual(l.navigations, ['/files/#recently-viewed', 'reload']);
});
test('logout of an unbackfilled OAuth account removes only its selected placeholder', async t => {
  const h = harness(t); h.service.saveAccounts([{ user_id: null, email: '', access_token: tokenA, active: true }, { user_id: 'b', access_token: tokenB, active: false }]);
  const l = logoutHarness(h), result = l.logout(); l.pending.resolve(new Response('{}')); await result;
  assert.equal(h.service.raw().access_token, tokenB); assert.equal(h.service.accounts().length, 1);
});

test('explicit selected identity replacement invalidates a same-token session while guarded profile backfill does not', t => {
  const h = harness(t);
  h.service.saveAccounts([{ user_id: 'fixture-a', email: 'a@example.test', access_token: 'opaque-fixture-token', active: true }]);
  const before = h.service.capture();
  h.service.backfillAccount({ id: 'verified-a', email: 'known@example.test' }, before);
  assert.equal(h.service.isCurrent(before), true);
  h.service.saveAccounts([{ user_id: 'fixture-b', email: 'b@example.test', access_token: 'opaque-fixture-token', active: true }]);
  assert.equal(h.service.isCurrent(before), false); assert.equal(h.service.snapshot().identity, 'fixture-b');
});

test('caller and session aborts still reach a response body after headers have returned', async t => {
  for (const abortSession of [false, true]) {
    const h = harness(t), controller = new AbortController(), task = h.service.request('/v1/me', { signal: controller.signal }); await settle();
    h.respond(0, { id: 'a' }); await task;
    assert.equal(h.requests[0].init.signal.aborted, false);
    if (abortSession) h.service.clear(); else controller.abort();
    assert.equal(h.requests[0].init.signal.aborted, true);
    if (!abortSession) assert.equal(h.service.snapshot().authenticated, true, 'caller cancellation never aborts the session itself');
  }
});
