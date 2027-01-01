import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const { outputFiles } = await build({ stdin: { contents: "export * from './src/features/workspace-activity/store';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm' });
const { createActivityStore, filterActivity } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const entry = (id = 'a', action = 'document.created') => ({ id, action, target_type: 'document', created_at: '2030-01-01T00:00:00Z' });
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
function harness(request = async () => Response.json({ entries: [entry()] })) {
  const scope = { identity: 'account-a', workspace: 'workspace-a' }; const requests = [];
  const store = createActivityStore({ identity: () => scope.identity, workspace: () => scope.workspace, request: (url, init) => { requests.push({ url, ...init }); return request(url, init); } });
  store.getState().present(); return { store, scope, requests };
}

test('activity filters use exact dotted namespaces without losing unknown actions from All', () => {
  const rows = [entry('a', 'member.added'), entry('b', 'membership.added'), entry('c', 'member'), entry('d', 'future.new')];
  assert.equal(filterActivity(rows, ''), rows); assert.deepEqual(filterActivity(rows, 'member').map(row => row.id), ['a']);
  const h = harness(); h.store.getState().setFilter('member'); h.store.getState().setFilter('invalid'); assert.equal(h.store.getState().filter, 'member');
});
test('one unfiltered request supplies every chip; completed cache and filter survive same-scope reentry', async () => {
  const pending = deferred(), h = harness(() => pending.promise); const first = h.store.getState().load();
  h.store.getState().setFilter('member'); await h.store.getState().load(); assert.equal(h.requests.length, 1);
  pending.resolve(Response.json({ entries: [entry()] })); await first;
  h.store.getState().leave(); h.store.getState().present(); await h.store.getState().load();
  assert.equal(h.requests.length, 1); assert.equal(h.requests[0].url, '/v1/workspaces/workspace-a/admin/audit-log'); assert.equal(h.store.getState().filter, 'member');
});
test('workspace replacement aborts the old request and fences its late result and pending cleanup', async () => {
  const a = deferred(), b = deferred(), h = harness(url => url.includes('/workspace-a/') ? a.promise : b.promise);
  const first = h.store.getState().load(); h.scope.workspace = 'workspace-b'; h.store.getState().present(); const next = h.store.getState().load();
  assert.equal(h.requests[0].signal.aborted, true); a.resolve(Response.json({ entries: [entry('old')] })); await first;
  await h.store.getState().load(); assert.equal(h.requests.length, 2); assert.equal(h.store.getState().loading, true);
  b.resolve(Response.json({ entries: [entry('new')] })); await next; assert.equal(h.store.getState().entries[0].id, 'new');
});
test('closing cancels reads and reentry retries without accepting a late closed response', async () => {
  const a = deferred(); let calls = 0; const h = harness(() => calls++ ? Response.json({ entries: [entry('new')] }) : a.promise);
  const first = h.store.getState().load(); h.store.getState().leave(); assert.equal(h.requests[0].signal.aborted, true);
  h.store.getState().present(); await h.store.getState().load(); a.resolve(Response.json({ entries: [entry('old')] })); await first;
  assert.equal(h.store.getState().entries[0].id, 'new');
});
test('identity is rechecked after JSON decoding and a new account receives a clean cache', async () => {
  const body = deferred(); let calls = 0; const h = harness(async () => calls++ ? Response.json({ entries: [] }) : ({ ok: true, status: 200, json: () => body.promise }));
  const first = h.store.getState().load(); await Promise.resolve(); h.scope.identity = 'account-b'; body.resolve({ entries: [entry('private')] }); await first;
  assert.equal(h.store.getState().entries, null); assert.equal(h.store.getState().error, 'identity');
  h.store.getState().present(); await h.store.getState().load(); assert.deepEqual(h.store.getState().entries, []);
});
test('a host workspace change rejects old data before the route renderer catches up, including cached reads', async () => {
  const h = harness(); await h.store.getState().load(); h.scope.workspace = 'workspace-b'; await h.store.getState().load();
  assert.equal(h.store.getState().entries, null); assert.equal(h.store.getState().error, 'identity'); assert.equal(h.requests.length, 1);
});
test('failures stop loading, deduplicate retries and distinguish denied access from malformed data', async () => {
  let status = 503; const h = harness(() => Response.json(status === 200 ? { entries: null } : {}, { status }));
  await h.store.getState().load(); assert.equal(h.store.getState().error, 'failed'); assert.equal(h.store.getState().loading, false);
  await h.store.getState().load(); assert.equal(h.requests.length, 1);
  status = 403; await h.store.getState().load(true); assert.equal(h.store.getState().error, 'no_access');
  status = 200; h.store.getState().leave(); h.store.getState().present(); await h.store.getState().load();
  assert.equal(h.store.getState().error, 'failed'); assert.equal(h.store.getState().entries, null);
});
test('workspace IDs are encoded, optional audit fields normalize and duplicate identities fail closed', async () => {
  let duplicate = false; const h = harness(() => Response.json({ entries: duplicate ? [entry(), entry()] : [entry()] })); h.scope.workspace = 'workspace/a?b'; h.store.getState().present(); await h.store.getState().load();
  assert.equal(h.requests[0].url, '/v1/workspaces/workspace%2Fa%3Fb/admin/audit-log'); assert.equal(h.requests[0].method, 'GET');
  assert.equal(h.store.getState().entries[0].actor_display_name, null); duplicate = true; await h.store.getState().load(true);
  assert.equal(h.store.getState().error, 'failed'); assert.equal(h.store.getState().entries, null);
});


test('retiring the account or workspace while a read is pending shows a terminal identity state', async () => {
  for (const missing of ['workspace', 'identity']) {
    const gate = deferred(); let first = true;
    const h = harness(url => { if (first) { first = false; return gate.promise; } return Response.json({ entries: [entry()] }); });
    const pending = h.store.getState().load();
    h.scope[missing] = ''; h.store.getState().present(); h.store.getState().present();
    await h.store.getState().load();
    assert.equal(h.requests.length, 1); assert.equal(h.requests[0].signal.aborted, true);
    for (const resource of [h.store.getState()]) { assert.equal(resource.error, 'identity'); assert.equal(resource.loading, false); }
    gate.resolve(Response.json({ entries: [entry('private')] })); await pending;
    assert.equal(h.store.getState().entries, null);
    for (const resource of [h.store.getState()]) assert.equal(resource.error, 'identity');
    h.scope.workspace = 'workspace-a'; h.scope.identity = 'account-a'; h.store.getState().present();
    await h.store.getState().load();
    await new Promise(setImmediate);
    assert.equal(h.requests.length, 2);
  }
});
