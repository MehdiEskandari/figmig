import assert from 'node:assert/strict';
import test from 'node:test';
import { feature, deferred, flush, row, page, harness } from './notifications-test-utils.mjs';

test('source replacement cancels and rejects stale initial/page responses, including ignored aborts', async () => {
  const h=harness(), old=h.state().load(); h.state().selectSource('w2');
  assert.equal(h.pending('list',0).args[2].aborted,true);
  h.pending('list').resolve(page([row('fresh',{workspace_id:'w2'})],'next')); await flush();
  h.pending('list',0).resolve(page([row('stale')],'bad')); await old;
  assert.deepEqual(h.state().list.map(row=>row.id),['fresh']);
  const more=h.state().more(); h.state().selectSource('w1');
  h.pending('list').resolve(page([row('current')])); await flush();
  h.pending('list',2).resolve(page([row('obsolete',{workspace_id:'w2'})],'bad')); await more;
  assert.deepEqual(h.state().list.map(row=>row.id),['current']); assert.equal(h.state().nextCursor,null);
});
test('initial and page errors are retryable, repeated cursors terminate and page overlaps deduplicate', async () => {
  const h=harness(); let p=h.state().load();h.pending('list').reject(Error('offline'));await p;
  assert.equal(h.state().error,'initial');assert.equal(h.state().loaded,false);
  p=h.state().retry();h.pending('list').resolve(page([row('a')],'next'));await p;
  p=h.state().more();h.pending('list').reject(Error('offline'));await p;assert.equal(h.state().error,'more');
  p=h.state().retry();h.pending('list').resolve(page([row('a'),row('b')],'next'));await p;
  assert.deepEqual(h.state().list.map(row=>row.id),['a','b']);assert.equal(h.state().nextCursor,null);
});
test('push during refresh survives the old snapshot and out-of-source pushes only update global count', async () => {
  const h=harness();await h.seed([row('old')]);h.state().selectSource('w1');
  h.state().push(row('new'));h.state().push(row('other',{workspace_id:'w2'}));
  h.pending('list').resolve(page([row('old')],null,1));await flush();
  assert.deepEqual(h.state().list.map(row=>row.id),['new','old']);assert.equal(h.state().unreadCount,3);
  assert.equal(h.state().push(row('other',{workspace_id:'w2'})),false);
  assert.equal(h.state().push({id:'missing-kind'}),false);assert.equal(h.state().unreadCount,3);
});
test('delayed unread count cannot overwrite read command and failed single reads restore only their own row', async () => {
  const h=harness();await h.seed([row('a')]);const count=h.state().refreshCount();const read=h.state().markRead('a');
  h.state().push(row('b'));h.pending('count',0).resolve(8);await count;
  assert.equal(h.state().unreadCount,1);h.pending('read').reject(Error('offline'));assert.equal(await read,false);
  assert.equal(h.state().unreadCount,2);assert.deepEqual(h.state().list.map(row=>[row.id,row.read_at]),[['b',null],['a',null]]);
  const retry=h.state().markRead('a');h.pending('read').resolve();assert.equal(await retry,true);assert.ok(h.state().list.find(row=>row.id==='a').read_at);
});
test('a list started during read cannot resurrect the row when the command completes first', async () => {
  const h=harness();await h.seed([row('a')]);const read=h.state().markRead('a'),load=h.state().load();
  h.pending('read').resolve();await read;h.pending('list').resolve(page([row('a')],null,1));await load;
  assert.ok(h.state().list[0].read_at);assert.equal(h.state().unreadCount,0);
});
test('failing mark-all preserves new pushes and distinct completed commands instead of restoring an old array', async () => {
  const h=harness();await h.seed([row('a'),row('b')],'page');const all=h.state().markAll();await flush();
  h.state().push(row('c'));assert.equal(h.state().unreadCount,1);
  h.pending('readAll').reject(Error('offline'));await all;
  assert.deepEqual(h.state().list.map(row=>row.id),['c','a','b']);assert.equal(h.state().unreadCount,3);
});
test('mark-all scope and confirmation are retired by actor/source/tab replacement', async () => {
  const h=harness();await h.seed([row('a',{kind:'document_shared'}),row('b')]);h.state().selectTab('requests');
  const confirmed=deferred();h.host.confirmReadAll=()=>confirmed.promise;const all=h.state().markAll();h.scope.identity='b';h.state().syncActor();confirmed.resolve(true);await all;
  assert.equal(h.requests.filter(item=>item.name==='readAll').length,0);assert.equal(h.state().list.length,0);
  await h.seed([row('c',{kind:'document_shared'})]);h.state().selectTab('requests');h.host.confirmReadAll=async()=>true;
  const current=h.state().markAll();await flush();assert.deepEqual(h.pending('readAll').args[0],{request:true});h.pending('readAll').resolve();await current;
});
test('accept/decline are deduplicated per row, errors remain retryable, and account replacement fences effects', async () => {
  const h=harness();await h.seed([row('request',{kind:'document_edit_requested',document_id:'doc',link:'/design/?doc=doc&edit-request=req'})]);
  const first=h.state().accept('request');void h.state().accept('request');void h.state().decline('request');assert.equal(h.requests.filter(item=>item.name==='decide').length,1);
  h.pending('decide').reject(Error('denied'));await first;assert.equal(h.state().pending.request,undefined);assert.equal(h.state().completed.request,undefined);
  const retry=h.state().accept('request');h.scope.identity='other';h.pending('decide').resolve();await retry;
  assert.equal(h.effects.filter(effect=>effect[0]==='documents'||effect[0]==='navigate').length,0);assert.equal(h.requests.filter(item=>item.name==='read').length,0);
});
test('granted document accept navigates exactly once while best-effort viewed/verify requests cannot fail it', async () => {
  const h=harness();await h.seed([row('invite',{kind:'document_shared',document_id:'doc'})]);
  await h.state().accept('invite');await h.state().accept('invite');
  assert.deepEqual(h.effects.filter(effect=>effect[0]==='navigate'),[['navigate','/design/?doc=doc',false]]);
  h.pending('verify').reject(Error('404'));h.pending('view').reject(Error('offline'));h.pending('read').resolve();await flush();assert.equal(h.effects.some(effect=>effect[0]==='toast'),false);
});
test('actor retirement aborts work and source options reject an invalid saved workspace', async () => {
  const h=harness();const pending=h.state().load();h.scope.identity='next';h.scope.stored='gone';h.state().syncActor();h.pending('list').resolve(page([row('private')]));await pending;
  assert.equal(h.state().list.length,0);assert.equal(h.state().source,'all');assert.deepEqual(h.effects.at(-1),['save','all','next']);
  h.state().dispose();assert.equal(h.state().identity,'');
});
test('visible tabs retain pagination for empty slices and distinguish source counts from global badge', async () => {
  const h=harness();await h.seed([row('done',{read_at:'2026-01-01'}),row('request',{kind:'document_shared'})],'next',20);
  h.state().selectTab('unread');assert.deepEqual(feature.visibleNotifications(h.state()).rows.map(row=>row.id),['request']);
  h.state().selectTab('requests');assert.equal(feature.visibleNotifications(h.state()).requestCount,1);assert.equal(h.state().nextCursor,'next');assert.equal(h.state().unreadCount,20);
});
test('API validates payloads, encodes opaque ids and accepts no-content responses and idempotent 404', async () => {
  const requests=[];let response=()=>new Response(null,{status:204});
  const api=feature.createNotificationApi(async(url,init)=>{requests.push({url,init});return response();},'https://local.test');const signal=new AbortController().signal;
  await api.read('a/b ?',signal);assert.equal(requests.at(-1).url,'/v1/notifications/a%2Fb%20%3F/read');
  await api.decline(row('a',{kind:'document_shared',document_id:'d/#'}),'u/?',signal);assert.equal(requests.at(-1).url,'/v1/documents/d%2F%23/share/u%2F%3F');
  await api.decide(row('a',{document_id:'d/#',link:'/design/?edit-request=r%2F%3F'}),'approve',signal);assert.equal(requests.at(-1).url,'/v1/documents/d%2F%23/edit-requests/r%2F%3F');
  response=()=>new Response(null,{status:404});await api.read('gone',signal);
  response=()=>Response.json({notifications:[{}],unread_count:0});await assert.rejects(api.list({},null,signal),/notification/i);
  response=()=>Response.json({unread_count:-1});await assert.rejects(api.count(signal),/count/);
  response=()=>Response.json({ticket:'fresh'});assert.equal(await api.ticket(signal),'fresh');assert.equal(requests.at(-1).init.method,'POST');
});
test('actor change during response JSON decoding never commits the prior account', async () => {
  const h=harness(),json=deferred();const api=feature.createNotificationApi(async()=>({ok:true,json:()=>json.promise}),'https://local.test');
  const store=feature.createNotificationsStore(api,h.host);const pending=store.getState().load();await flush();h.scope.identity='b';json.resolve({notifications:[row('private')],unread_count:1});await pending;
  assert.equal(store.getState().list.length,0);
});
