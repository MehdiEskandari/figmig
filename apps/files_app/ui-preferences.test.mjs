import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const { outputFiles } = await build({ stdin: { contents: "export * from './src/features/ui-preferences/store'; export * from './src/features/ui-preferences/types'; export * from './src/legacy/ui-preferences-adapter'; export * from './src/features/session/service'; export * from './src/features/session/repository';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm' });
const api = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const { createUiPreferencesStore, parseUiPreferences, UI_PREFERENCES_STORAGE_KEY: PREFS, UI_PREFERENCES_OWNER_KEY: OWNER } = api;
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { resolve, reject, promise }; };
const settle = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
function harness(t, { prefs, owner, storage } = {}) {
  const entries = new Map();
  if (prefs !== undefined) entries.set(PREFS, JSON.stringify(prefs));
  if (owner !== undefined) entries.set(OWNER, owner);
  const timers = new Map(), requests = [];
  let identity = 'account-a', sequence = 0;
  const host = {
    identity: () => identity,
    storage: storage || { getItem: key => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, value) },
    request(path, init) { const task = deferred(); requests.push({ ...task, path, init, identity }); return task.promise; },
    schedule(fn, delay) { const id = ++sequence; timers.set(id, { fn, delay }); return id; },
    cancel(id) { timers.delete(id); },
  };
  const store = createUiPreferencesStore(host);
  t?.after(() => store.getState().dispose());
  const response = (index, prefs = {}, status = 200) => requests[index].resolve(new Response(JSON.stringify({ prefs }), { status }));
  return { store, state: () => store.getState(), host, entries, requests, timers, response,
    identity(next) { identity = next; },
    runTimers() { const tasks = [...timers.values()]; timers.clear(); for (const task of tasks) task.fn(); },
    async hydrate(prefs = {}) { const next = store.getState().hydrate(); await settle(); response(requests.length - 1, prefs); return next; },
  };
}
const patch = request => JSON.parse(request.init.body).prefs;

test('preference boundary rejects arrays/scalars and persists only the documented Files string keys', () => {
  for (const value of [null, [], ['trash'], false, 12, 'trash']) assert.deepEqual(parseUiPreferences(value), {});
  assert.deepEqual(parseUiPreferences({ pageRoute: ['trash'], viewMode: false, sort: 'Alphabetical', workspaceId: '', query: 'private', activeTagFilter: 'private', activeFilesKindFilter: 'design', theme: 'dark' }), { sort: 'Alphabetical' });
  assert.equal(Object.isFrozen(parseUiPreferences({ sort: 'Alphabetical' })), true);
});

test('unowned legacy preferences are adopted once; unrelated device fields remain intact', async t => {
  const h = harness(t, { prefs: { viewMode: 'list', theme: 'dark', futureDeviceSetting: { enabled: true } } });
  assert.deepEqual(h.state().read(), { viewMode: 'list' });
  assert.equal(h.entries.get(OWNER), 'account-a');
  assert.equal(h.state().save('viewMode', 'grid'), true);
  assert.equal(h.state().save('theme', 'light'), false);
  assert.equal(h.state().save('query', 'private'), false);
  assert.equal(h.state().save('sort', ['Alphabetical']), false);
  assert.deepEqual(JSON.parse(h.entries.get(PREFS)), { theme: 'dark', futureDeviceSetting: { enabled: true }, viewMode: 'grid' });
});

test('server defaults win historical local values and local-only Files keys catch up once', async t => {
  const h = harness(t, { prefs: { viewMode: 'list', sort: 'Last viewed', theme: 'dark' } });
  assert.equal(await h.hydrate({ viewMode: 'grid', pageRoute: 'drafts', serverFutureSetting: 'keep server-side' }), true);
  await settle();
  assert.deepEqual(h.state().read(), { viewMode: 'grid', sort: 'Last viewed', pageRoute: 'drafts' });
  assert.deepEqual(patch(h.requests[1]), { sort: 'Last viewed' });
  assert.equal(JSON.parse(h.entries.get(PREFS)).theme, 'dark');
  h.response(1); await settle();
  assert.equal(await h.state().hydrate(), true);
  assert.equal(h.requests.length, 2);
});

test('edits and removals made before/during hydration beat stale server defaults', async t => {
  const h = harness(t, { prefs: { sort: 'Last viewed', orgFilterId: 'old' } });
  h.state().save('viewMode', 'list');
  const reading = h.state().hydrate(); await settle();
  h.state().save('sort', 'Alphabetical'); h.state().save('orgFilterId', '');
  assert.equal(h.requests.length, 1, 'no PATCH before the server baseline arrives');
  h.response(0, { sort: 'Date created', orgFilterId: 'server', viewMode: 'grid' });
  await reading; await settle();
  assert.deepEqual(h.state().read(), { sort: 'Alphabetical', viewMode: 'list' });
  assert.deepEqual(patch(h.requests[1]), { viewMode: 'list', sort: 'Alphabetical', orgFilterId: null });
  h.response(1); await settle();
});

test('500ms debounce coalesces edits, including null removal, without mutating returned snapshots', async t => {
  const h = harness(t); await h.hydrate();
  const previous = h.state().read();
  h.state().save('sort', 'Alphabetical'); h.state().save('sort', 'Date created');
  h.state().save('orgFilterId', 'org'); h.state().save('orgFilterId', undefined);
  assert.deepEqual(previous, {});
  assert.equal(h.timers.size, 1); assert.equal([...h.timers.values()][0].delay, 500);
  assert.equal(h.requests.length, 1);
  h.runTimers(); await settle();
  assert.deepEqual(patch(h.requests[1]), { sort: 'Date created', orgFilterId: null });
  h.response(1); await settle(); assert.equal(h.state().saving, false);
});

test('parallel hydration shares one request; failed and malformed responses remain retryable', async t => {
  const h = harness(t, { prefs: { viewMode: 'list' } });
  for (const failure of ['http', 'network', 'array', 'missing', 'json']) {
    const p = h.state().hydrate(); assert.equal(h.state().hydrate(), p); await settle();
    const request = h.requests.at(-1);
    if (failure === 'http') request.resolve(new Response('{}', { status: 503 }));
    if (failure === 'network') request.reject(new Error('offline'));
    if (failure === 'array') request.resolve(new Response('{"prefs":[]}', { status: 200 }));
    if (failure === 'missing') request.resolve(new Response('{}', { status: 200 }));
    if (failure === 'json') request.resolve(new Response('broken', { status: 200 }));
    assert.equal(await p, false);
    assert.equal(h.state().hydrated, false); assert.equal(h.state().loading, false); assert.equal(h.state().loadError, true);
    assert.equal(h.state().read().viewMode, 'list');
  }
  assert.equal(await h.hydrate({ viewMode: 'grid' }), true);
  assert.equal(h.state().loadError, false); assert.equal(h.requests.length, 6);
});

test('pending preferences cannot change actor when an account changes before debounce fires', async t => {
  const h = harness(t); await h.hydrate();
  h.state().save('workspaceId', 'private-a');
  h.identity('account-b'); h.runTimers(); await settle();
  assert.equal(h.requests.length, 1);
  assert.equal(h.state().identity, 'account-b'); assert.deepEqual(h.state().read(), {});
  assert.equal(await h.hydrate({}), true); await settle();
  assert.equal(h.requests.length, 2, 'account A local-only defaults are not PATCHed into B');
  assert.deepEqual(JSON.parse(h.entries.get(PREFS)), {});
});

test('switching identity aborts old reads; late old responses cannot publish or persist', async t => {
  const h = harness(t, { prefs: { sort: 'Last viewed' } });
  const first = h.state().hydrate(); await settle();
  h.identity('account-b'); const second = h.state().hydrate(); await settle();
  assert.equal(h.requests[0].init.signal.aborted, true);
  h.response(1, { workspaceId: 'workspace-b' }); await second;
  const storageBefore = [...h.entries];
  h.response(0, { workspaceId: 'workspace-a' }); assert.equal(await first, false);
  assert.deepEqual(h.state().read(), { workspaceId: 'workspace-b' }); assert.deepEqual([...h.entries], storageBefore);
  assert.equal(h.requests.length, 2);
});

test('account fencing also applies while a response body is decoding', async t => {
  const h = harness(t), body = deferred();
  const reading = h.state().hydrate(); await settle();
  h.requests[0].resolve({ ok: true, json: () => body.promise }); await settle();
  h.identity('account-b'); body.resolve({ prefs: { workspaceId: 'private-a' } });
  assert.equal(await reading, false);
  assert.deepEqual(h.state().read(), {}); assert.equal(h.state().hydrated, false);
  assert.equal(h.entries.has(PREFS), false);
});

test('one stable subject retains hydration across a token refresh', async t => {
  const h = harness(t); await h.hydrate({ sort: 'Last viewed' });
  h.identity('account-a'); h.state().sync();
  assert.equal(h.state().hydrated, true); await h.state().hydrate();
  h.state().save('sort', 'Alphabetical'); h.runTimers(); await settle();
  assert.equal(h.requests.length, 2); assert.equal(h.requests[1].identity, 'account-a');
  h.response(1); await settle();
});

test('PATCHes serialize so a slow older save cannot finish after a newer value', async t => {
  const h = harness(t); await h.hydrate();
  h.state().save('sort', 'Alphabetical'); h.runTimers(); await settle();
  h.state().save('sort', 'Date created'); h.runTimers(); await settle();
  assert.equal(h.requests.length, 2, 'second write waits for the first');
  h.response(1); await settle();
  h.runTimers(); await settle();
  assert.equal(h.requests.length, 3); assert.deepEqual(patch(h.requests[2]), { sort: 'Date created' });
  h.response(2); await settle(); assert.equal(h.state().read().sort, 'Date created');
});

test('failed PATCH remains retryable without reverting newer local edits or spinning', async t => {
  const h = harness(t); await h.hydrate();
  h.state().save('sort', 'Alphabetical'); h.state().save('pageRoute', 'drafts'); h.runTimers(); await settle();
  h.state().save('sort', 'Date created'); h.runTimers(); await settle();
  h.requests[1].resolve(new Response('{}', { status: 503 })); await settle();
  assert.equal(h.state().saveError, true); assert.equal(h.timers.size, 0);
  assert.equal(h.state().read().sort, 'Date created');
  const retry = h.state().flush(); await settle();
  assert.deepEqual(patch(h.requests[2]), { sort: 'Date created', pageRoute: 'drafts' });
  h.response(2); await retry; assert.equal(h.state().saveError, false);
});

test('a pending write is aborted on identity change and cannot mutate the new account state', async t => {
  const h = harness(t); await h.hydrate();
  h.state().save('workspaceId', 'workspace-a'); const writing = h.state().flush(); await settle();
  h.identity('account-b'); h.state().sync();
  assert.equal(h.requests[1].init.signal.aborted, true);
  await h.hydrate({ workspaceId: 'workspace-b' });
  const before = [...h.entries]; h.requests[1].reject(new Error('aborted')); await writing;
  assert.deepEqual(h.state().read(), { workspaceId: 'workspace-b' }); assert.equal(h.state().saveError, false);
  assert.deepEqual([...h.entries], before); assert.equal(h.timers.size, 0);
});

test('private/blocked storage does not break in-memory preferences or account API sync', async t => {
  const storage = { getItem() { throw new Error('private'); }, setItem() { throw new Error('quota'); } };
  const h = harness(t, { storage }); await h.hydrate({ viewMode: 'list' });
  h.state().save('viewMode', 'grid'); assert.equal(h.state().read().viewMode, 'grid');
  const saving = h.state().flush(); await settle(); assert.deepEqual(patch(h.requests[1]), { viewMode: 'grid' });
  h.response(1); await saving;
});

test('partial local storage writes cannot relabel the prior account blob as a new account', async t => {
  const h = harness(t, { owner: 'account-a', prefs: { workspaceId: 'workspace-a', theme: 'dark' } });
  h.identity('account-b');
  const original = h.host.storage.setItem;
  h.host.storage.setItem = (key, value) => { if (key === PREFS) throw new Error('quota'); original(key, value); };
  await h.hydrate({ workspaceId: 'workspace-b' });
  assert.equal(h.state().read().workspaceId, 'workspace-b');
  const reload = createUiPreferencesStore(h.host); t.after(() => reload.getState().dispose());
  assert.deepEqual(reload.getState().read(), {});
  assert.equal(JSON.parse(h.entries.get(PREFS)).workspaceId, 'workspace-a');
  assert.equal(JSON.parse(h.entries.get(PREFS)).theme, 'dark');
});

test('dispose cancels timers/requests and suppresses every later preference publish', async t => {
  const h = harness(t), reading = h.state().hydrate(); await settle();
  h.state().dispose(); assert.equal(h.requests[0].init.signal.aborted, true);
  h.response(0, { pageRoute: 'trash' }); assert.equal(await reading, false);
  assert.deepEqual(h.state().read(), {}); assert.equal(h.state().save('sort', 'Alphabetical'), false);
  assert.equal(await h.state().hydrate(), false); await h.state().flush();
  assert.equal(h.entries.has(PREFS), false); assert.equal(h.requests.length, 1);
  const hydrated = harness(t); await hydrated.hydrate(); hydrated.state().save('sort', 'Alphabetical');
  hydrated.state().dispose(); hydrated.runTimers(); await settle();
  assert.equal(hydrated.requests.length, 1); assert.equal(hydrated.timers.size, 0);
});

test('adapter reconnect disposes the old lifetime and ignores old cleanup; bfcache keeps the active store', async t => {
  const before = globalThis.window, target = new EventTarget(); globalThis.window = target;
  t.after(() => { api.disposeFilesUiPreferences(); globalThis.window = before; });
  const first = harness(t), second = harness(t);
  const oldCleanup = api.connectFilesUiPreferences(first.host);
  const reading = api.hydrateFilesUiPreferences(); await settle();
  const cleanup = api.connectFilesUiPreferences(second.host); oldCleanup();
  assert.equal(first.requests[0].init.signal.aborted, true);
  first.response(0, { workspaceId: 'old' }); assert.equal(await reading, false);
  api.saveFilesUiPreference('viewMode', 'list');
  const cached = new Event('pagehide'); Object.defineProperty(cached, 'persisted', { value: true }); target.dispatchEvent(cached);
  assert.equal(api.readFilesUiPreferences().viewMode, 'list');
  cleanup(); assert.deepEqual(api.readFilesUiPreferences(), {});
  api.connectFilesUiPreferences(second.host); target.dispatchEvent(new Event('pagehide'));
  assert.equal(api.saveFilesUiPreference('sort', 'Alphabetical'), false);
});

const classicApi = await readFile(new URL('./modules/infra/api.js', import.meta.url), 'utf8');
function integratedSession(t) {
  let store;
  const requests = [], token = (subject, nonce = '') => `e30.${Buffer.from(JSON.stringify({ sub: subject, nonce })).toString('base64url')}.signature`;
  const storage = () => { const map = new Map(); return { getItem: key => map.get(key) ?? null, setItem: (key, value) => map.set(key, value), removeItem: key => map.delete(key) }; };
  const window = {
    location: new URL('https://files.example.test/files/'), history: { replaceState() {} },
    sessionStorage: storage(), localStorage: storage(), FIGMA_API_BASE: 'https://files.example.test',
    FigmigFilesReact: {
      connectFilesSession: api.createFilesSession, filesAccessTokenSubject: api.accessTokenSubject, filesAccountIdentityKey: api.accountIdentityKey,
      connectFilesUiPreferences(host) { store = createUiPreferencesStore(host); },
      readFilesUiPreferences: () => store.getState().read(),
      saveFilesUiPreference: (key, value) => store.getState().save(key, value),
      hydrateFilesUiPreferences: () => store.getState().hydrate(),
    },
  };
  const select = (subject, nonce = '') => window.sessionStorage.setItem('figma.auth', JSON.stringify({ access_token: token(subject, nonce), expires_at: Date.now() + 60000 }));
  select('account-a');
  const context = vm.createContext({ window, URL, URLSearchParams, Headers, FormData, console, atob,
    fetch: async (url, init) => { requests.push({ url, init }); return new Response(JSON.stringify({ prefs: {} }), { status: 200 }); },
  });
  vm.runInContext(classicApi, context);
  t.after(() => store.getState().dispose());
  return { store, context, window, select, requests };
}

test('classic compatibility bridge stores only the stable JWT subject and survives profile/token backfill', async t => {
  const h = integratedSession(t);
  await h.context.hydrateUiPrefsFromServer();
  assert.equal(h.window.localStorage.getItem(OWNER), 'account-a');
  h.select('account-a', 'refreshed');
  h.window.sessionStorage.setItem('figma.accounts', JSON.stringify([{ user_id: 'account-a', email: 'now-known@example.test', active: true }]));
  h.context.saveUiPref('viewMode', 'list'); await h.store.getState().flush();
  assert.equal(h.requests.length, 2);
  assert.equal(h.store.getState().identity, 'account-a');
  assert.deepEqual(patch(h.requests[1]), { viewMode: 'list' });
  assert.equal(h.window.localStorage.getItem(OWNER), 'account-a');
});

test('classic authenticated transport cannot send a scheduled preference write as a newly selected actor', async t => {
  const h = integratedSession(t); await h.context.hydrateUiPrefsFromServer();
  h.context.saveUiPref('workspaceId', 'private-a');
  const writing = h.store.getState().flush();
  // The preference request has entered authFetch, which yields while obtaining
  // its credential snapshot. Switch before its actual fetch can start.
  await Promise.resolve(); h.select('account-b');
  await writing;
  assert.equal(h.requests.length, 1, 'only the original GET was sent');
  assert.equal(h.store.getState().identity, 'account-b');
  assert.deepEqual(h.context.loadUiPrefs(), {});
});

test('durable preference command drains an older in-flight PATCH before acknowledging a new workspace', async t => {
  const h = harness(t); await h.hydrate(); h.state().save('viewMode', 'grid'); const older = h.state().flush(); await settle();
  let acknowledged = false; const next = h.state().saveAndFlush('workspaceId', 'accepted-invite').then(value => { acknowledged = value; return value; }); await settle();
  assert.equal(h.requests.length, 2); h.response(1); await older; await settle();
  assert.equal(acknowledged, false); assert.deepEqual(patch(h.requests[2]), { workspaceId: 'accepted-invite' }); h.response(2); assert.equal(await next, true);
});
test('durable preference command does not acknowledge a failed PATCH or a replacement actor', async t => {
  for (const change of [false, true]) {
    const h = harness(t); await h.hydrate(); const next = h.state().saveAndFlush('workspaceId', 'accepted-invite'); await settle();
    if (change) h.identity('account-b'); h.response(1, {}, change ? 200 : 503); assert.equal(await next, false);
  }
});
