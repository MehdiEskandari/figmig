import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const { outputFiles } = await build({ stdin: { contents: "export * from './src/features/session/context-store';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm' });
const { createFilesContextStore } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { resolve, reject, promise }; };
const settle = async () => { for (let i = 0; i < 35; i++) await Promise.resolve(); };
const workspaces = [{ id: 'one', name: 'First', your_role: 'owner' }, { id: 'two', name: 'Second', your_role: 'editor' }];
function harness(t, options = {}) {
  let identity = { epoch: 1, identity: 'account-a' }, listener = () => {}, search = options.search || '', prefs = { workspaceId: 'one' };
  const events = [], requests = [], stars = [], projectStars = [], documents = [];
  const host = {
    session: { capture: () => ({ ...identity }), isCurrent: ticket => ticket.epoch === identity.epoch && ticket.identity === identity.identity,
      subscribe(next) { listener = next; return () => { listener = () => {}; }; } },
    ensureAuth: async () => { events.push('auth'); return true; }, redirect: () => events.push('redirect'), migrateAccount: async () => { events.push('migrate'); },
    hydratePreferences: async () => { events.push('hydrate-prefs'); }, preferences: () => prefs, applyPreferences: value => events.push(['prefs', value]),
    ensureAssets: async () => { events.push('assets'); },
    request(path, init) { const task = deferred(); requests.push({ ...task, path, init }); return task.promise; },
    captureProfile: () => ({ revision: 8 }), profile: (value, ticket) => events.push(['profile', value, ticket]), backfill: value => events.push(['backfill', value]),
    loadStars() { const task = deferred(); stars.push(task); return task.promise; }, loadProjectStars() { const task = deferred(); projectStars.push(task); return task.promise; },
    publishStars: (a, b) => events.push(['stars', [...a], [...b]]),
    search: () => search, consumeWorkspaceSearch() { events.push('consume-search'); search = ''; }, saveWorkspace: id => { events.push(['save', id]); prefs.workspaceId = id; },
    persistWorkspace: async id => { events.push(['save', id]); prefs.workspaceId = id; return true; },
    workspacesChanged: () => events.push('workspaces'), activating: (id, reason) => { events.push(['activate', id, reason]); return !!id; },
    loadDocuments() { const task = deferred(); documents.push(task); return task.promise; },
    projects: () => events.push('projects'), starredSidebar: () => events.push('sidebar'), organizations: () => events.push('organizations'),
    notifications: () => events.push('notifications'), stopNotifications: () => events.push('stop-notifications'), syncNotificationSources: () => events.push('sources'),
    empty: reason => events.push(['empty', reason]), failed: error => events.push(['failed', error.message]), retired: () => events.push('retired'), warn: (message) => events.push(['warn', message]), ...options.host,
  };
  const store = createFilesContextStore(host); t.after(() => store.getState().dispose());
  const respond = (offset = 0, { profile = { id: 'user-a', email: 'a@example.test' }, rows = workspaces, flags = { flags: { public_share: true } } } = {}) => {
    for (const request of requests.slice(offset, offset + 3)) request.resolve(Response.json(request.path === '/v1/me' ? profile : request.path === '/v1/workspaces' ? { workspaces: rows } : flags));
  };
  async function finish(offset = 0, data) { await settle(); respond(offset, data); await settle(); stars.at(-1)?.resolve(new Set(['doc-a'])); await settle(); projectStars.at(-1)?.resolve(new Set(['project-a'])); await settle(); documents.at(-1)?.resolve(); await settle(); }
  return { store, state: () => store.getState(), host, events, requests, stars, projectStars, documents, respond, finish,
    identity(next) { identity = next; listener(next); }, prefs(next) { prefs = next; }, search(next) { search = next; } };
}
test('bootstrap hydrates preferences before requests, validates one-shot URL workspace and publishes coherent safe state', async t => {
  const h = harness(t, { search: '?workspace=two' }), operation = h.state().bootstrap(); await h.finish(); assert.equal(await operation, true);
  assert.equal(h.state().workspaceId, 'two'); assert.equal(h.state().userId, 'user-a'); assert.equal(h.state().publicShare, true); assert.equal(h.state().loading, false);
  assert.equal(Object.isFrozen(h.state().workspaces), true); assert.equal(Object.isFrozen(h.state().workspaces[0]), true);
  assert.deepEqual(h.events.slice(0, 5), ['auth', 'migrate', 'hydrate-prefs', ['prefs', { workspaceId: 'two' }], 'assets']);
  assert.ok(h.events.some(event => Array.isArray(event) && event[0] === 'profile' && event[2].revision === 8)); assert.equal(h.events.filter(event => event === 'notifications').length, 1);
  h.prefs({ workspaceId: 'one' }); h.search('?workspace=two'); const again = h.state().bootstrap(); await h.finish(3); assert.equal(await again, true); assert.equal(h.state().workspaceId, 'one'); assert.equal(h.events.filter(event => event === 'consume-search').length, 1);
});
test('replaced bootstrap aborts prior requests and an older success cannot replace newer data', async t => {
  const h = harness(t), first = h.state().bootstrap(); await settle(); const second = h.state().bootstrap(); await settle();
  assert.equal(h.requests[0].init.signal.aborted, true); await h.finish(3, { profile: { id: 'new-user' }, rows: [{ id: 'new-space' }] }); assert.equal(await second, true);
  const eventCount = h.events.length; h.respond(0); assert.equal(await first, false); assert.equal(h.state().workspaceId, 'new-space'); assert.equal(h.state().userId, 'new-user'); assert.equal(h.events.length, eventCount);
});
test('user workspace activation while bootstrap awaits stars is not overwritten and ignores stale failure', async t => {
  const h = harness(t); h.state().restore({ workspaces, workspaceId: 'one', userId: 'known' });
  const pending = h.state().bootstrap(); await settle(); h.respond(); await settle(); assert.equal(h.stars.length, 1);
  const selected = h.state().activate('two', 'user'); await settle(); h.documents[0].resolve(); assert.equal(await selected, true);
  const before = h.events.length; h.stars[0].reject(new Error('old star read failed')); assert.equal(await pending, false);
  assert.equal(h.state().workspaceId, 'two'); assert.equal(h.state().userId, 'known'); assert.equal(h.state().error, false); assert.equal(h.events.length, before); assert.equal(h.events.filter(event => event === 'notifications').length, 1);
});
test('user activation while bootstrap document load is pending suppresses obsolete post-load actions', async t => {
  const h = harness(t), first = h.state().bootstrap(); await settle(); h.respond(); await settle(); h.stars[0].resolve(new Set()); await settle(); h.projectStars[0].resolve(new Set()); await settle();
  const second = h.state().activate('two', 'user'); await settle(); h.documents[1].resolve(); await second; const before = h.events.length;
  h.documents[0].resolve(); assert.equal(await first, false); assert.equal(h.state().workspaceId, 'two'); assert.equal(h.events.length, before); assert.equal(h.events.filter(event => event === 'notifications').length, 1);
});
test('identity changes during successful response-body parsing cannot publish prior profile, membership or error', async t => {
  const h = harness(t), body = deferred(), first = h.state().bootstrap(); await settle();
  h.requests[0].resolve({ ok: true, json: () => body.promise }); h.requests[1].resolve(Response.json({ workspaces })); h.requests[2].resolve(Response.json({ flags: { public_share: true } })); await settle();
  h.identity({ epoch: 3, identity: 'account-a' }); h.state().restore({ workspaces: [{ id: 'new' }], workspaceId: 'new', userId: 'new-user' }); const before = h.events.length;
  body.resolve({ id: 'old-user' }); assert.equal(await first, false); assert.equal(h.state().workspaceId, 'new'); assert.equal(h.state().userId, 'new-user'); assert.equal(h.events.length, before); assert.equal(h.stars.length, 0);
});
test('same-session profile/refresh publications do not cancel bootstrap', async t => {
  const h = harness(t), task = h.state().bootstrap(); await settle(); h.identity({ epoch: 1, identity: 'account-a', authenticated: true, account: { email: 'known@example.test' } }); await h.finish(); assert.equal(await task, true); assert.equal(h.state().workspaceId, 'one');
});
test('empty membership publishes no workspace and starts notifications after validation', async t => {
  const h = harness(t), task = h.state().bootstrap(); await h.finish(0, { rows: [] }); assert.equal(await task, true); assert.equal(h.state().workspaceId, null); assert.equal(h.documents.length, 0); assert.equal(h.events.filter(event => event === 'notifications').length, 1); assert.ok(h.events.some(event => Array.isArray(event) && event[0] === 'empty'));
});
test('unknown/duplicate workspace URL never authorizes membership or replaces valid saved workspace', async t => {
  for (const search of ['?workspace=foreign', '?workspace=one&workspace=two']) { const h = harness(t, { search }), task = h.state().bootstrap(); h.prefs({ workspaceId: 'two' }); await h.finish(); assert.equal(await task, true); assert.equal(h.state().workspaceId, 'two'); assert.equal(h.events.some(event => Array.isArray(event) && event[0] === 'save'), false); }
});
test('current asset failure follows existing fail-closed bootstrap policy without reading later private resources', async t => {
  const h = harness(t, { host: { ensureAssets: async () => { throw new Error('asset offline'); } } }), task = h.state().bootstrap(); assert.equal(await task, false); assert.equal(h.requests.length, 0); assert.equal(h.state().error, true); assert.ok(h.events.some(event => Array.isArray(event) && event[0] === 'failed'));
});
test('membership updates invalidate a pending bootstrap instead of losing a newer local rename', async t => {
  const h = harness(t); h.state().restore({ workspaces, workspaceId: 'one' }); const task = h.state().bootstrap(); await settle(); h.state().updateWorkspace({ id: 'one', name: 'Renamed' }); h.respond(); assert.equal(await task, false); assert.equal(h.state().workspaces[0].name, 'Renamed');
  assert.equal(await h.state().activate('unknown'), false); assert.equal(h.state().workspaceId, 'one');
});
test('dispose aborts bootstrap and suppresses callbacks after teardown', async t => {
  const h = harness(t), task = h.state().bootstrap(); await settle(); h.state().dispose(); const count = h.events.length; h.respond(); assert.equal(await task, false); assert.equal(h.requests[0].init.signal.aborted, true); assert.equal(h.events.length, count); assert.equal(h.state().workspaceId, null);
});

test('authorized workspace URL survives reload window until preference PATCH is acknowledged', async t => {
  const persist = deferred(), h = harness(t, { search: '?workspace=two', host: { persistWorkspace: () => persist.promise } });
  const task = h.state().bootstrap(); await h.finish(); assert.equal(await task, true);
  assert.equal(h.state().workspaceId, 'two'); assert.equal(h.events.includes('consume-search'), false);
  persist.resolve(true); await settle(); assert.equal(h.events.includes('consume-search'), true);
});
test('failed URL persistence retains intent and user activation retires delayed URL cleanup', async t => {
  for (const changeWorkspace of [false, true]) {
    const persist = deferred(), h = harness(t, { search: '?workspace=two', host: { persistWorkspace: () => persist.promise } });
    const task = h.state().bootstrap(); await h.finish(); await task;
    if (changeWorkspace) { const selected = h.state().activate('one'); await settle(); h.documents.at(-1).resolve(); await selected; }
    const count = h.events.filter(value => value === 'consume-search').length;
    persist.resolve(changeWorkspace); await settle(); assert.equal(h.events.filter(value => value === 'consume-search').length, count);
    assert.equal(count, changeWorkspace ? 1 : 0);
  }
});

test('profile backfill and same-account refresh preserve initial workspace URL until its save is acknowledged', async t => {
  const persist = deferred(), h = harness(t, { search: '?workspace=two', host: { persistWorkspace: () => persist.promise } });
  h.identity({ epoch: 1, identity: 'account-a', account: { user_id: 'user-a' } });
  assert.equal(h.events.includes('consume-search'), false);
  const task = h.state().bootstrap(); await h.finish(); assert.equal(await task, true);
  h.identity({ epoch: 1, identity: 'account-a', authenticated: true, account: { email: 'backfill@example.test' } });
  assert.equal(h.state().workspaceId, 'two'); assert.equal(h.events.includes('consume-search'), false);
  persist.resolve(true); await settle(); assert.equal(h.events.filter(event => event === 'consume-search').length, 1);
});

test('account retirement discards old workspace URL intent and its late save cannot erase replacement intent', async t => {
  const persist = deferred(), h = harness(t, { search: '?workspace=two', host: { persistWorkspace: () => persist.promise } });
  const task = h.state().bootstrap(); await h.finish(); await task;
  h.identity({ epoch: 2, identity: 'account-b' });
  assert.equal(h.host.search(), ''); assert.equal(h.state().workspaceId, null); assert.equal(h.state().workspaces.length, 0);
  h.search('?workspace=replacement'); persist.resolve(true); await settle();
  assert.equal(h.host.search(), '?workspace=replacement'); assert.equal(h.events.filter(event => event === 'consume-search').length, 1);
});
