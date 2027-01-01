import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { dashboardData } from '../../scripts/files-react-dashboard-checks.mjs';
const { outputFiles } = await build({ stdin: { contents: "export * from './src/features/workspace-dashboard/store'; export * from './src/features/workspace-dashboard/api'; export * from './src/features/workspace-dashboard/presentation';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm' });
const { createDashboardStore, fetchDashboard, fetchSeatRequests, DashboardAccessError, planLimitTone, documentCapacity, seatRequestAge, resetDate } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const tick = () => new Promise(setImmediate);
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const seat = (id = 'a', workspace_id = 'workspace-a') => ({ id, workspace_id, user_id: 'user-a', user_email: 'a@example.test', user_display_name: 'A', current_role: 'viewer', requested_role: 'editor', source: 'dashboard', status: 'pending', created_at: '2030-01-01T00:00:00Z' });
function harness(respond) {
  const scope = { identity: 'account-a', id: 'workspace-a' }, calls = [], notifications = [], invalidations = []; let queue = [seat()];
  const request = async (url, init) => { calls.push({ url, ...init });
    if (respond) return respond(url, init);
    if (init.method === 'PATCH') { queue = []; return Response.json({ status: JSON.parse(init.body).action === 'approve' ? 'approved' : 'denied' }); }
    return Response.json(url.includes('/admin/') ? dashboardData(scope.id) : { requests: queue });
  };
  const store = createDashboardStore({ request, identity: () => scope.identity, workspace: () => ({ id: scope.id, label: 'A', initial: 'A', logoUrl: '' }), notify: value => notifications.push(value), membersChanged: id => invalidations.push(id) });
  store.getState().present(); return { scope, calls, store, notifications, invalidations };
}

test('dashboard bundle validates workspace scope, nonnegative counts and unique contributor identities', async () => {
  const read = data => fetchDashboard(async () => Response.json(data), 'workspace-a', new AbortController().signal);
  const data = dashboardData('workspace-a'); assert.equal((await read(data)).metrics.document_count, 14);
  await assert.rejects(read(dashboardData('wrong')), /workspace/);
  await assert.rejects(read({ ...data, metrics: { ...data.metrics, member_count: -1 } }), /count/);
  await assert.rejects(read({ ...data, metrics: { ...data.metrics, top_contributors: [data.metrics.top_contributors[0], data.metrics.top_contributors[0]] } }), /identity/);
  await assert.rejects(read({ overview: data.overview }), /response/);
});
test('only a missing dashboard endpoint uses the old-server fallback and missing optional limits remain unknown', async () => {
  const id = 'workspace/a?b', calls = [], data = dashboardData(id), signal = new AbortController().signal;
  const result = await fetchDashboard(async (url, init) => {
    calls.push(url); assert.equal(init.signal, signal); assert.equal(init.method, 'GET');
    const key = url.split('/').at(-1);
    return ['dashboard', 'plan-limits'].includes(key) ? Response.json({}, { status: 404 }) : Response.json(data[key]);
  }, id, signal);
  assert.equal(result.limits, null); assert.equal(calls.length, 4); assert.ok(calls.every(url => url.includes('workspace%2Fa%3Fb')));
  for (const status of [403, 503]) { let count = 0; await assert.rejects(fetchDashboard(async () => { count++; return Response.json({}, { status }); }, id, signal), status === 403 ? DashboardAccessError : Error); assert.equal(count, 1); }
});
test('pending seat rows reject wrong workspace, settled status, invalid roles and duplicates', async () => {
  const read = rows => fetchSeatRequests(async url => { assert.ok(url.endsWith('?status=pending')); return Response.json({ requests: rows }); }, 'workspace-a', new AbortController().signal);
  assert.equal((await read([seat()]))[0].note, null);
  for (const rows of [[seat('a','wrong')], [{ ...seat(), status: 'approved' }], [{ ...seat(), requested_role: 'owner' }], [seat(),seat()]]) await assert.rejects(read(rows));
});
test('cached dashboard reads deduplicate and refresh re-fetches both current resources once', async () => {
  const h = harness(); await Promise.all([h.store.getState().load(),h.store.getState().load()]); await tick();
  assert.equal(h.calls.length, 2); h.store.getState().leave(); h.store.getState().present(); await h.store.getState().load(); assert.equal(h.calls.length, 2);
  h.store.getState().refresh(); h.store.getState().refresh(); await tick(); assert.equal(h.calls.length, 4);
  assert.equal(h.store.getState().data.metrics.comment_count, 40);
});
test('a workspace switch cancels the old bundle without clearing the new pending gate', async () => {
  const a = deferred(), b = deferred(); const h = harness(url => url.includes('/seat-requests') ? Response.json({ requests: [] }) : url.includes('workspace-a') ? a.promise : b.promise);
  const first = h.store.getState().load(); h.scope.id = 'workspace-b'; h.store.getState().present(); const second = h.store.getState().load();
  assert.equal(h.calls[0].signal.aborted, true); a.resolve(Response.json(dashboardData('workspace-a'))); await first; await h.store.getState().load(); assert.equal(h.calls.length, 2);
  b.resolve(Response.json(dashboardData('workspace-b'))); await second; assert.equal(h.store.getState().data.overview.workspace_id, 'workspace-b');
});
test('identity changes during JSON decoding fence private metrics and plan-limit getters', async () => {
  const body = deferred(); const h = harness(async () => ({ ok: true, status: 200, json: () => body.promise }));
  const pending = h.store.getState().load(); await tick(); h.scope.identity = 'account-b'; body.resolve(dashboardData('workspace-a')); await pending;
  assert.equal(h.store.getState().data, null); assert.equal(h.store.getState().error, 'identity'); assert.equal(h.store.getState().planLimits('workspace-a'), null);
});
test('dashboard denial stops its loading state and cancels an older pending seat-request read', async () => {
  let deny = false; const queue = deferred(); const h = harness(url => url.includes('/seat-requests') ? queue.promise : Response.json(deny ? {} : dashboardData('workspace-a'), { status: deny ? 403 : 200 }));
  await h.store.getState().load(); deny = true; await h.store.getState().load(true); assert.equal(h.calls[1].signal.aborted, true);
  queue.resolve(Response.json({ requests: [seat()] })); await tick();
  assert.equal(h.store.getState().error, 'no_access'); assert.equal(h.store.getState().loading, false); assert.equal(h.store.getState().requests.data, null);
});
test('request-list failures have independent retry without hiding successful metrics', async () => {
  let fail = true; const h = harness(url => url.includes('/admin/') ? Response.json(dashboardData('workspace-a')) : Response.json(fail ? {} : { requests: [seat()] }, { status: fail ? 503 : 200 }));
  await h.store.getState().load(); await tick(); assert.equal(h.store.getState().requests.error, 'failed'); assert.ok(h.store.getState().data);
  await h.store.getState().loadRequests(); assert.equal(h.calls.length, 2); fail = false; await h.store.getState().loadRequests(true); assert.equal(h.store.getState().requests.data.length, 1);
});
test('seat decisions serialize, gate refresh while writing, and refresh confirmed counts and requests once', async () => {
  const patch = deferred(); let decided = false; const h = harness((url, init) => {
    if (init.method === 'PATCH') return patch.promise;
    return Response.json(url.includes('/admin/') ? dashboardData('workspace-a') : { requests: decided ? [] : [seat()] });
  });
  await h.store.getState().load(); await tick(); const pending = h.store.getState().decide('a','approve');
  await h.store.getState().decide('a','deny'); h.store.getState().refresh(); assert.equal(h.calls.length, 3); assert.equal(h.store.getState().requests.busyId,'a');
  assert.equal(h.calls[2].body, JSON.stringify({ action:'approve' })); decided = true; patch.resolve(Response.json({status:'approved'})); await pending; await tick();
  assert.equal(h.calls.length,5); assert.deepEqual(h.store.getState().requests.data,[]); assert.equal(h.store.getState().requests.busyId,''); assert.deepEqual(h.invalidations,['workspace-a']); assert.deepEqual(h.notifications,['Seat request approved']);
});
test('failed decisions retain the pending row and server message for retry', async () => {
  const h = harness((url, init) => init.method === 'PATCH' ? Response.json({message:'<img src=x> denied'}, {status:409}) : Response.json(url.includes('/admin/') ? dashboardData('workspace-a') : {requests:[seat()]}));
  await h.store.getState().load(); await tick(); await h.store.getState().decide('a','deny'); assert.equal(h.store.getState().requests.data.length,1); assert.equal(h.store.getState().requests.decisionError,'<img src=x> denied'); assert.equal(h.store.getState().requests.busyId,''); assert.deepEqual(h.notifications,[]);
});
test('leaving during a decision clears reusable data and suppresses late notifications and cache writes', async () => {
  const patch=deferred(); const h=harness((url,init)=>init.method==='PATCH'?patch.promise:Response.json(url.includes('/admin/')?dashboardData('workspace-a'):{requests:[seat()]}));
  await h.store.getState().load(); await tick(); const pending=h.store.getState().decide('a','approve'); h.store.getState().leave(); assert.equal(h.calls[2].signal.aborted,true);
  patch.resolve(Response.json({status:'approved'})); await pending; assert.equal(h.store.getState().data,null); assert.equal(h.store.getState().requests.data,null); assert.deepEqual(h.notifications,[]); assert.deepEqual(h.invalidations,[]);
});
test('external invalidation and limit lookup are scoped to the current workspace and identity', async()=>{
  const h=harness(); await h.store.getState().load(); await tick(); assert.ok(h.store.getState().planLimits('workspace-a')); assert.equal(h.store.getState().planLimits('workspace-b'),null);
  h.store.getState().invalidate('workspace-b'); assert.equal(h.calls.length,2); h.store.getState().invalidate('workspace-a'); await tick(); assert.equal(h.calls.length,4);
  h.scope.identity='account-b'; assert.equal(h.store.getState().planLimits('workspace-a'),null);
});
test('quota and date presentation preserve sentinel values and avoid invalid dates or overflowing caps',()=>{
  assert.equal(planLimitTone(7,10),'amber'); assert.equal(planLimitTone(9,10),'red'); assert.equal(planLimitTone(100,-1),'green');
  const limits=dashboardData('a').plan_limits; assert.equal(documentCapacity(limits),15); assert.equal(documentCapacity({...limits,max_projects_per_workspace:-1}),-1); assert.equal(documentCapacity({...limits,max_projects_per_workspace:Number.MAX_SAFE_INTEGER}),null);
  assert.equal(resetDate('invalid'),'—'); assert.equal(seatRequestAge('2030-01-01T00:00:00Z',Date.parse('2030-01-01T02:00:00Z')),'2h ago');
});


test('retiring the account or workspace while a read is pending shows a terminal identity state', async () => {
  for (const missing of ['id', 'identity']) {
    const gate = deferred(); let first = true;
    const h = harness(url => { if (first) { first = false; return gate.promise; } return Response.json(url.includes('/seat-requests') ? { requests: [] } : dashboardData('workspace-a')); });
    const pending = h.store.getState().load();
    h.scope[missing] = ''; h.store.getState().present(); h.store.getState().present();
    await h.store.getState().load();
    assert.equal(h.calls.length, 1); assert.equal(h.calls[0].signal.aborted, true);
    for (const resource of [h.store.getState(), h.store.getState().requests]) { assert.equal(resource.error, 'identity'); assert.equal(resource.loading, false); }
    gate.resolve(Response.json(dashboardData('workspace-a'))); await pending;
    assert.equal(h.store.getState().data, null); assert.equal(h.store.getState().planLimits('workspace-a'), null);
    for (const resource of [h.store.getState(), h.store.getState().requests]) assert.equal(resource.error, 'identity');
    h.scope.id = 'workspace-a'; h.scope.identity = 'account-a'; h.store.getState().present();
    await h.store.getState().load();
    await new Promise(setImmediate);
    assert.equal(h.calls.length, 3);
  }
});
