import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { seatMembers } from '../../scripts/files-react-seat-dialog-checks.mjs';
const { outputFiles } = await build({ stdin: { contents: "export * from './src/features/seat-dialogs/store'; export * from './src/features/seat-dialogs/api';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm' });
const { createSeatDialogStore, fetchSeatMembers, checkoutUrl, sendSeatRequest } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const tick = () => new Promise(setImmediate);
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
function harness(respond, confirm = async () => true) {
  const scope = { workspaceId: 'workspace-a', identity: 'account-a', userId: 'self' }, calls = [], notifications = [], changed = [], sent = [], navigated = [], confirmations = []; let closed = 0;
  const request = async (url, init) => {
    calls.push({ url, ...init }); if (respond) return respond(url, init);
    if (url === '/v1/billing/checkout') return Response.json({ checkout_url: 'https://checkout.stripe.com/c/pay/example' });
    if (init.method === 'PATCH') return Response.json({ ...seatMembers(scope.workspaceId).find(row => url.endsWith(row.user_id)), role: JSON.parse(init.body).role });
    if (init.method === 'DELETE') return new Response(null, { status: 204 });
    if (init.method === 'POST') return Response.json({ id: 'seat-request', workspace_id: scope.workspaceId, user_id: scope.userId, status: 'pending', ...JSON.parse(init.body) });
    return Response.json({ members: [...seatMembers(scope.workspaceId), { ...seatMembers(scope.workspaceId)[1], user_id: 'self' }] });
  };
  const store = createSeatDialogStore({ request, scope: () => ({ ...scope }), origin: 'https://figmig.test', checkout: url => navigated.push(url), membersChanged: id => changed.push(id), requestSent: id => sent.push(id), confirmRemove: member => { confirmations.push(member.user_id); return confirm(member); }, notify: message => notifications.push(message), closed: () => closed++ });
  return { store, scope, calls, notifications, changed, sent, navigated, confirmations, closed: () => closed };
}
test('member reads follow encoded cursors and validate scope, roles and duplicate identities', async () => {
  const members = seatMembers('workspace/a'), calls = [], signal = new AbortController().signal;
  const result = await fetchSeatMembers(async (url, init) => { calls.push(url); assert.equal(init.signal, signal); return Response.json(calls.length === 1 ? { members: members.slice(0,1), next_cursor: 'next/+?' } : { members: members.slice(1) }); }, 'workspace/a', signal);
  assert.equal(result.length, 3); assert.deepEqual(calls, ['/v1/workspaces/workspace%2Fa/members', '/v1/workspaces/workspace%2Fa/members?cursor=next%2F%2B%3F']);
  for (const body of [{ members: [...members,members[0]] }, { members: [{ ...members[0], role: 'superadmin' }] }, { members: seatMembers('wrong') }, {}]) await assert.rejects(fetchSeatMembers(async () => Response.json(body), 'workspace/a', signal));
  await assert.rejects(fetchSeatMembers(async () => Response.json({ members: [], next_cursor: 'repeat' }), 'workspace/a', signal), /finish loading/);
});
test('checkout navigation accepts HTTPS hosted sessions and rejects executable or credential URLs', () => {
  assert.equal(checkoutUrl('https://billing.example.test/session?a=1'), 'https://billing.example.test/session?a=1');
  for (const value of [null, '', '/files/', 'javascript:alert(1)', 'data:text/html,hi', 'http://checkout.stripe.com/x', 'https://user:pass@checkout.stripe.com/x']) assert.throws(() => checkoutUrl(value));
});
test('checkout validates whole seat counts, sends the selected plan and return paths once, and retains the plan only within its scope', async () => {
  const gate = deferred(), h = harness(() => gate.promise), s = h.store.getState;
  s().present('add', { seats: { assigned: 17, total: 10 } }); assert.equal(s().count, '7');
  for (const value of ['', '0', '1001', '1.5', 'NaN']) { s().editCount(value); await s().submit(); assert.match(s().error, /whole number/); }
  assert.equal(h.calls.length, 0); s().editCount('24'); s().editPlan('team'); const pending = s().submit(); await s().submit(); s().editCount('99');
  assert.equal(s().count, '24'); assert.equal(h.calls.length, 1); assert.deepEqual(JSON.parse(h.calls[0].body), { workspace_id: 'workspace-a', plan: 'team', seats: 24, success_url: 'https://figmig.test/files/?billing=success', cancel_url: 'https://figmig.test/files/?billing=cancelled' });
  gate.resolve(Response.json({ checkout_url: 'https://checkout.stripe.com/session' })); await pending; assert.deepEqual(h.navigated, ['https://checkout.stripe.com/session']);
  s().close(); s().present('add'); assert.equal(s().plan, 'team'); assert.equal(s().count, '1'); h.scope.workspaceId = 'workspace-b'; s().present('add'); assert.equal(s().plan, 'professional');
  s().editCount('1000'); s().step(1); assert.equal(s().count, '1000'); s().editCount('1'); s().step(-1); assert.equal(s().count, '1');
});
test('checkout errors retain form drafts and expose billing configuration and permission failures', async () => {
  for (const [status, message] of [[503,'Billing not configured'],[403,'Admin access required'],[409,'Conflict']]) {
    const h = harness(() => Response.json({ message: 'Conflict' }, { status })), s = h.store.getState;
    s().present('add'); s().editPlan('enterprise'); s().editCount('8'); await s().submit(); assert.ok(s().error.startsWith(message)); assert.equal(s().busy, false); assert.equal(s().count,'8'); assert.equal(s().plan,'enterprise'); assert.deepEqual(h.navigated,[]);
  }
});
test('late checkout results cannot navigate after close, workspace switch or account switch during decoding', async () => {
  for (const change of ['close','workspace','account']) {
    const body = deferred(), h = harness(async () => ({ ok:true,status:200,json:()=>body.promise })), s = h.store.getState;
    s().present('add'); const pending=s().submit(); await tick();
    if(change==='close') s().close(); else if(change==='workspace') h.scope.workspaceId='b'; else h.scope.identity='b';
    body.resolve({checkout_url:'https://checkout.stripe.com/session'}); await pending; assert.deepEqual(h.navigated,[]); assert.equal(h.calls[0].signal.aborted,true);
    if(change!=='close') {assert.equal(s().scope,null);assert.match(s().error,/changed/);}
  }
});
test('members reload on every opening, deduplicate concurrent reads, and never publish a previous dialog response', async () => {
  const first=deferred(), second=deferred(); let count=0; const h=harness(()=>++count===1?first.promise:second.promise),s=h.store.getState;
  s().present('manage');const a=s().load();await s().load();s().close();h.scope.workspaceId='workspace-b';s().present('manage');const b=s().load();
  first.resolve(Response.json({members:seatMembers('workspace-a')}));await a;assert.equal(s().loading,true);assert.equal(s().members,null);await s().load();assert.equal(h.calls.length,2);
  second.resolve(Response.json({members:seatMembers('workspace-b')}));await b;assert.equal(s().members[0].workspace_id,'workspace-b');
});
test('account changes between member pages stop further private reads', async () => {
  const body=deferred(),h=harness(async()=>({ok:true,status:200,json:()=>body.promise})),s=h.store.getState;
  s().present('manage');const pending=s().load();await tick();h.scope.identity='other';body.resolve({members:seatMembers('workspace-a'),next_cursor:'next'});await pending;
  assert.equal(h.calls.length,1);assert.equal(s().members,null);assert.match(s().error,/changed/);
});
test('failed member reads offer retry without showing a false empty list', async () => {
  let fail=true;const h=harness(()=>fail?Response.json({}, {status:503}):Response.json({members:seatMembers('workspace-a')})),s=h.store.getState;
  s().present('manage');await s().load();assert.equal(s().members,null);assert.equal(s().loading,false);assert.match(s().error,/Could not load/);fail=false;await s().load();assert.equal(s().error,'');assert.equal(s().members.length,3);
});
test('owner and self rows cannot be mutated and role writes serialize until the server confirms the new role', async () => {
  const h=harness(),s=h.store.getState;s().present('manage');await s().load();
  for(const id of ['seat-owner','self']) {await s().changeRole(id,'viewer');await s().remove(id);}assert.equal(h.calls.length,1);assert.deepEqual(h.confirmations,[]);
  await s().changeRole('seat-editor','admin');assert.equal(s().members.find(row=>row.user_id==='seat-editor').role,'admin');assert.deepEqual(h.changed,['workspace-a']);assert.deepEqual(JSON.parse(h.calls[1].body),{role:'admin'});
  const gate=deferred(),slow=harness((url,init)=>init.method==='PATCH'?gate.promise:Response.json({members:seatMembers('workspace-a')})),t=slow.store.getState;t().present('manage');await t().load();const pending=t().changeRole('seat-editor','admin');await t().changeRole('seat-viewer','editor');await t().remove('seat-viewer');
  assert.equal(slow.calls.length,2);assert.equal(t().members[1].role,'editor');gate.resolve(Response.json({...seatMembers('workspace-a')[1],role:'admin'}));await pending;assert.equal(t().members[1].role,'admin');
});
test('failed or mismatched role responses retain the known member role and never invalidate successful counts', async () => {
  for(const response of [Response.json({message:'Role blocked'},{status:409}),Response.json({...seatMembers('workspace-a')[1],user_id:'wrong',role:'admin'})]) {
    const h=harness((url,init)=>init.method==='PATCH'?response:Response.json({members:seatMembers('workspace-a')})),s=h.store.getState;s().present('manage');await s().load();await s().changeRole('seat-editor','admin');assert.equal(s().members[1].role,'editor');assert.ok(s().error);assert.equal(s().busy,false);assert.deepEqual(h.changed,[]);
  }
});
test('remove confirmation cancels cleanly, serializes, and fences a changed workspace before the destructive request', async () => {
  for(const mode of ['cancel','switch','confirm']) {
    const choice=deferred(),h=harness(null,()=>choice.promise),s=h.store.getState;s().present('manage');await s().load();const pending=s().remove('seat-editor');await s().remove('seat-viewer');assert.deepEqual(h.confirmations,['seat-editor']);assert.equal(s().confirming,true);
    if(mode==='switch')h.scope.workspaceId='other';choice.resolve(mode!=='cancel');await pending;
    assert.equal(h.calls.filter(row=>row.method==='DELETE').length,mode==='confirm'?1:0);assert.equal(s().confirming,false);
    if(mode==='confirm'){assert.equal(s().members.length,3);assert.deepEqual(h.changed,['workspace-a']);assert.deepEqual(h.notifications,['Member removed']);}else assert.deepEqual(h.changed,[]);
  }
});
test('already removed members reconcile a 404, while failed removals retain the row for retry', async () => {
  for(const status of [404,503]) {
    const h=harness((url,init)=>init.method==='DELETE'?Response.json({}, {status}):Response.json({members:seatMembers('workspace-a')})),s=h.store.getState;s().present('manage');await s().load();await s().remove('seat-editor');assert.equal(s().members.length,status===404?2:3);assert.equal(s().busy,false);assert.equal(h.changed.length,status===404?1:0);
  }
});
test('seat requests trim optional notes, preserve source and role, confirm identity, and reset the closed form', async () => {
  const h=harness(),s=h.store.getState;s().present('request',undefined,'edit-access');s().editRole('admin');s().editNote('  Need review access  ');await s().submit();assert.deepEqual(JSON.parse(h.calls[0].body),{requested_role:'admin',source:'edit-access',note:'Need review access'});assert.equal(s().kind,null);assert.equal(s().note,'');assert.deepEqual(h.sent,['workspace-a']);assert.equal(h.closed(),1);
  s().present('request');s().editNote(' '.repeat(550));assert.equal(s().note.length,500);await s().submit();assert.equal('note' in JSON.parse(h.calls[1].body),false);
});
test('seat request failures retain note and role and deduplicate submission; unsafe response scope never grants success', async () => {
  const gate=deferred(),h=harness(()=>gate.promise),s=h.store.getState;s().present('request');s().editRole('admin');s().editNote('Review');const pending=s().submit();await s().submit();assert.equal(h.calls.length,1);gate.resolve(Response.json({message:'Try later <img>'},{status:503}));await pending;assert.equal(s().note,'Review');assert.equal(s().role,'admin');assert.equal(s().error,'Try later <img>');assert.deepEqual(h.notifications,[]);
  await assert.rejects(sendSeatRequest(async()=>Response.json({id:'a',workspace_id:'other',user_id:'self',status:'pending',requested_role:'editor',source:'dashboard'}),'workspace-a','self','editor','dashboard','',new AbortController().signal),/confirmed/);
});
test('closing a write or replacing an account suppresses late member changes and request notifications', async () => {
  for(const kind of ['manage','request']) {
    const gate=deferred(),h=harness((url,init)=>init.method==='GET'?Response.json({members:seatMembers('workspace-a')}):gate.promise),s=h.store.getState;s().present(kind);if(kind==='manage')await s().load();const pending=kind==='manage'?s().changeRole('seat-editor','admin'):s().submit();s().close();s().present('add');gate.resolve(Response.json(kind==='manage'?{...seatMembers('workspace-a')[1],role:'admin'}:{id:'a',workspace_id:'workspace-a',user_id:'self',status:'pending',requested_role:'editor',source:'dashboard'}));await pending;assert.equal(s().kind,'add');assert.deepEqual(h.changed,[]);assert.deepEqual(h.sent,[]);assert.deepEqual(h.notifications,[]);
  }
});
