import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const { outputFiles } = await build({ stdin: { contents: "export * from './src/features/organization-admin/store'; export * from './src/features/organization-admin/api'; export * from './src/features/organization-admin/types'; export * from './src/features/admin/presentation';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm' });
const { createOrganizationStore, fetchOrganization, OrganizationAccessError, formatAdminLastActive, humanizeAdminActivityAction } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const overview = (id = 'org-a') => ({ organization_id: id, organization_name: 'Organization A', workspace_count: 2, member_count: 12, admin_count: 2, document_count: 24, storage_bytes: 5120, storage_bytes_human: '5.0 KB' });
const deferred = () => { let resolve; let reject; const promise = new Promise((done, fail) => { resolve = done; reject = fail; }); return { promise, resolve, reject }; };
function harness(request = async () => Response.json(overview())) {
  let identity = 'account-a'; const requests = [];
  const store = createOrganizationStore({ identity: () => identity, request: (url, init) => { requests.push({ url, ...init }); return request(url, init); } });
  return { store, requests, identity: value => { identity = value; }, enter: (id = 'org-a', tab = 'overview') => { store.getState().setRoute(id, tab); store.getState().present(''); } };
}

test('organization route validates tabs before any legacy bootstrap state exists', () => {
  const h = harness(); h.store.getState().setRoute('org-a', 'invalid'); assert.deepEqual(h.store.getState().route, { id: 'org-a', tab: 'overview' });
  h.store.getState().setRoute('', 'workspaces'); assert.equal(h.store.getState().route.id, 'org-a');
});
test('organization loads deduplicate per tab and cache successful responses for the same identity', async () => {
  const pending = deferred(); const h = harness(() => pending.promise); h.enter();
  const first = h.store.getState().load(); await h.store.getState().load(); assert.equal(h.requests.length, 1);
  pending.resolve(Response.json(overview())); await first; await h.store.getState().load();
  assert.equal(h.requests.length, 1); assert.equal(h.store.getState().name, 'Organization A'); assert.equal(h.store.getState().resources.overview.data.member_count, 12);
});
test('parallel tabs have independent pending/error state and do not replace the selected route', async () => {
  const a = deferred(), b = deferred(); const h = harness(url => url.endsWith('overview') ? a.promise : b.promise); h.enter();
  const first = h.store.getState().load(); h.store.getState().setRoute('org-a', 'workspaces'); const next = h.store.getState().load();
  a.resolve(Response.json({}, { status: 503 })); await first;
  assert.equal(h.store.getState().resources.overview.error, 'failed'); assert.equal(h.store.getState().resources.workspaces.loading, true);
  b.resolve(Response.json({ workspaces: [] })); await next;
  assert.deepEqual(h.store.getState().resources.workspaces.data, []); assert.equal(h.store.getState().route.tab, 'workspaces');
});
test('an old organization response cannot overwrite a new scope or remove its pending gate', async () => {
  const a = deferred(), b = deferred(); const h = harness(url => url.includes('/org-a/') ? a.promise : b.promise); h.enter(); const first = h.store.getState().load();
  h.enter('org-b'); const next = h.store.getState().load(); assert.equal(h.requests[0].signal.aborted, true);
  a.resolve(Response.json(overview('org-a'))); await first; await h.store.getState().load();
  assert.equal(h.requests.length, 2); assert.equal(h.store.getState().resources.overview.loading, true);
  b.resolve(Response.json(overview('org-b'))); await next; assert.equal(h.store.getState().resources.overview.data.organization_id, 'org-b');
});
test('leaving aborts unfinished requests; reentry retries them while retaining completed tab data', async () => {
  const pending = deferred(); let calls = 0; const h = harness(() => ++calls === 1 ? pending.promise : Response.json(overview())); h.enter(); const first = h.store.getState().load();
  h.store.getState().leave(); assert.equal(h.requests[0].signal.aborted, true); h.enter(); await h.store.getState().load();
  pending.resolve(Response.json(overview('old'))); await first; assert.equal(h.store.getState().resources.overview.data.organization_id, 'org-a');
  h.store.getState().leave(); h.enter(); await h.store.getState().load(); assert.equal(calls, 2);
});
test('identity changes clear old private data, reject late publication and allow a fresh scoped read', async () => {
  const pending = deferred(); let calls = 0; const h = harness(() => ++calls === 1 ? pending.promise : Response.json(overview())); h.enter(); const first = h.store.getState().load();
  h.identity('account-b'); pending.resolve(Response.json(overview())); await first;
  assert.equal(h.store.getState().resources.overview.data, null); assert.equal(h.store.getState().resources.overview.error, 'identity'); assert.equal(h.store.getState().name, 'Organization');
  h.enter(); await h.store.getState().load(); assert.equal(h.requests.length, 2); assert.equal(h.store.getState().resources.overview.data.member_count, 12);
});
test('network errors remain visible until explicit retry; denied tab reentry rechecks access', async () => {
  let calls = 0; const h = harness(() => Response.json(calls++ === 2 ? overview() : {}, { status: calls === 1 ? 503 : calls === 2 ? 403 : 200 })); h.enter();
  await h.store.getState().load(); await h.store.getState().load(); assert.equal(h.requests.length, 1);
  await h.store.getState().load('overview', true); assert.equal(h.store.getState().resources.overview.error, 'no_access');
  h.store.getState().setRoute('org-a', 'overview'); await h.store.getState().load(); assert.ok(h.store.getState().resources.overview.data);
});
test('the organization API encodes the scope and preserves the authenticated abort contract', async () => {
  const signal = new AbortController().signal; const id = 'org/a?b';
  await fetchOrganization(async (url, init) => { assert.equal(url, '/v1/organizations/org%2Fa%3Fb/admin/overview'); assert.deepEqual(init, { method: 'GET', signal }); return Response.json(overview(id)); }, id, 'overview', signal);
});
test('invalid/mismatched organization responses fail instead of presenting empty success', async () => {
  const read = (body, tab = 'overview') => fetchOrganization(async () => Response.json(body), 'org-a', tab, new AbortController().signal);
  await assert.rejects(read(overview('org-b')), /Mismatched/);
  await assert.rejects(read({ ...overview(), member_count: -1 }), /count/);
  await assert.rejects(read({ workspaces: null }, 'workspaces'), /list/);
  await assert.rejects(read({ entries: [{ id: 'a' }] }, 'audit-log'), /response/);
  const row = { id: 'a', name: 'A', plan: 'starter', member_count: 1, document_count: 1, created_at: '' };
  await assert.rejects(read({ workspaces: [row, row] }, 'workspaces'), /identity/);
  for (const status of [403, 404]) await assert.rejects(fetchOrganization(async () => Response.json({}, { status }), 'org-a', 'overview', new AbortController().signal), OrganizationAccessError);
});
test('shared admin presentation retains relative times and safely humanizes unknown audit actions', () => {
  const now = Date.parse('2030-01-01T00:00:00Z');
  assert.equal(formatAdminLastActive(null, now), 'Never'); assert.equal(formatAdminLastActive('bad', now), 'Never');
  assert.equal(formatAdminLastActive(new Date(now - 59000).toISOString(), now), 'Online');
  assert.equal(formatAdminLastActive(new Date(now - 86400000 * 3).toISOString(), now), '3 days ago');
  assert.equal(humanizeAdminActivityAction('document.created'), 'Created a document');
  assert.equal(humanizeAdminActivityAction('future.new_action'), 'New action (future)');
  assert.equal(humanizeAdminActivityAction('__proto__'), '  proto  ');
});


test('a synchronous account rerender aborts the old read and checks the replacement actor permission', async () => {
  const gate = deferred(); let calls = 0;
  const h = harness(() => calls++ ? Response.json({}, { status: 403 }) : gate.promise);
  h.enter(); const previous = h.store.getState().load();
  h.identity('account-b'); h.store.getState().present('');
  assert.equal(h.requests[0].signal.aborted, true);
  assert.equal(h.store.getState().resources.overview.data, null);
  await h.store.getState().load();
  gate.resolve(Response.json(overview())); await previous;
  assert.equal(h.requests.length, 2);
  assert.equal(h.store.getState().resources.overview.error, 'no_access');
  assert.equal(h.store.getState().resources.overview.data, null);
});
