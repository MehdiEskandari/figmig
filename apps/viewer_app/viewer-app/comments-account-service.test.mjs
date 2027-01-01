import test from 'node:test';
import assert from 'node:assert/strict';
import { createCommentsAccountService, createCommentPayload, updateCommentPayload } from './comments-account-service.js';

const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const tick = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
function harness() {
  let records = [{ id: 'root', body: 'Root', author_user_id: 'me', read_at: 'read', reactions: {} }], metadata = { me: { id: 'me' }, mentionCandidates: [], notificationMode: 'everything', notificationModeExplicit: false };
  const context = { actor: 'me', document: 'doc', branch: '', page: 'page', role: 'owner', mounted: true }, requests = [], events = [], warnings = [];
  let observe, unsubscribed = false;
  const service = createCommentsAccountService({ documentId: 'doc', workspaceId: 'workspace', role: 'owner',
    getScope: ({ includePage }) => JSON.stringify([context.actor, context.document, context.branch, includePage ? context.page : '', context.role]), isMounted: () => context.mounted,
    apiFetch: (path, init = {}) => { const request = { path, init, ...deferred(), jsonReads: 0 }; requests.push(request); return request.promise; },
    getRecords: () => records, setRecords: value => { records = value; events.push('write'); },
    getMetadata: () => metadata, setMetadata: value => { metadata = { ...metadata, ...value }; events.push('metadata'); },
    render: () => events.push('render'), publish: () => events.push('publish'), renderMenus: () => events.push('menus'), warn: (...args) => warnings.push(args),
    now: () => '2026-01-01T00:00:00Z', subscribeScope: callback => { observe = callback; return () => { unsubscribed = true; }; },
  });
  function respond(index, data = {}, status = 200, json) { const request = requests[index]; assert.ok(request, `Request ${index}`); request.resolve({ ok: status >= 200 && status < 300, status, json: () => { request.jsonReads++; return json ? json() : Promise.resolve(data); } }); }
  return { service, context, requests, events, warnings, respond, observe: () => observe(), get records() { return records; }, get metadata() { return metadata; }, get unsubscribed() { return unsubscribed; } };
}
function transaction(h, isCurrent = () => true) {
  let accepted = false;
  return { isCurrent: () => !accepted && isCurrent(), commit(write, publish) { if (!this.isCurrent()) return false; const result = write(); if (result === false) return false; accepted = true; h.events.push('acknowledge'); publish(); return true; } };
}

test('extracted payloads preserve the exact native create and update attachment/anchor contracts', () => {
  const input = { body: ' Text ', parentId: 'root', nodeId: 'node', pageId: 'page', x: 4, y: 5, offsetX: 6, offsetY: 7, regionWidth: 8, regionHeight: 9, attachments: [{ asset_url: '/asset', content_type: 'image/png', byte_size: '3', sha256: 'sha', download_url: '/private' }] };
  assert.deepEqual(createCommentPayload(input), { body: 'Text', parent_id: 'root', node_id: 'node', page_id: 'page', position_x: 4, position_y: 5, anchor_offset_x: 6, anchor_offset_y: 7, region_width: 8, region_height: 9, attachments: [{ asset_url: '/asset', content_type: 'image/png', byte_size: 3, sha256: 'sha' }] });
  assert.deepEqual(updateCommentPayload(' root ', { body: ' Edited ', resolved: true, nodeId: null, x: null, y: null, offsetX: null, offsetY: null, regionWidth: null, regionHeight: null, attachments: [] }), { id: 'root', payload: { body: 'Edited', resolved: true, detach_node: true, clear_position: true, clear_anchor_offset: true, clear_region: true, attachments: [] } });
});
test('held create stages are guarded before response parsing, refresh and publication', async () => {
  for (const stage of ['response', 'json', 'refresh', 'snapshot-json']) {
    const h = harness(), json = deferred(); let owned = true;
    const work = h.service.create({ body: 'Reply', parentId: 'root' }, { isCurrent: () => owned });
    assert.equal(h.requests[0].path, '/v1/documents/doc/comments');
    if (stage === 'response') { owned = false; h.respond(0, { id: 'created' }); }
    else {
      h.respond(0, { id: 'created' }, 200, stage === 'json' ? () => json.promise : undefined); await tick();
      if (stage === 'json') { owned = false; json.resolve({ id: 'created' }); }
      else { assert.equal(h.requests[1].path, '/v1/documents/doc/comments'); if (stage === 'refresh') { owned = false; h.respond(1, { comments: [] }); } else { h.respond(1, {}, 200, () => json.promise); await tick(); owned = false; json.resolve({ comments: [] }); } }
    }
    assert.equal(await work, false, stage); assert.equal(h.events.length, 0, stage); assert.equal(h.records[0].id, 'root');
    if (stage === 'response') assert.equal(h.requests[0].jsonReads, 0);
  }
});
test('prepared update performs no canonical or UI write until one acknowledged own commit', async () => {
  const h = harness(), work = h.service.prepareUpdate('root', { body: 'Edited' }, { isCurrent: () => true });
  h.respond(0, { id: 'root', body: 'Edited' }); await tick(); h.respond(1, { comments: [{ id: 'root', body: 'Edited' }] });
  const prepared = await work; assert.equal(prepared.value.body, 'Edited'); assert.deepEqual(h.events, []); assert.equal(h.records[0].body, 'Root');
  assert.equal(prepared.commit(transaction(h), { write: value => { assert.equal(value.body, 'Edited'); h.events.push('native-write'); }, publish: () => h.events.push('native-publish') }), true);
  assert.deepEqual(h.events, ['write', 'metadata', 'native-write', 'acknowledge', 'render', 'publish', 'native-publish']);
  assert.equal(prepared.commit(transaction(h)), false); assert.equal(h.records[0].body, 'Edited');
});
test('prepared results retire on observed page ABA and never acknowledge an obsolete target', async () => {
  const h = harness(), work = h.service.prepareCreate({ body: 'Captured' }, { isCurrent: () => true });
  h.respond(0, { id: 'new' }); await tick(); h.respond(1, { comments: [{ id: 'new' }] }); const prepared = await work;
  h.context.page = 'other'; h.observe(); h.context.page = 'page'; h.observe();
  assert.equal(prepared.isCurrent(), false); assert.equal(prepared.commit(transaction(h)), false); assert.deepEqual(h.events, []);
});
test('accepted pending reconciliation survives page/new-draft changes but not pending replacement or actor change', async () => {
  for (const changed of ['page', 'pending', 'actor']) {
    const h = harness(); let pendingIdentity = 1;
    const reconciliation = h.service.captureReconciliation(() => pendingIdentity === 1);
    const work = h.service.create({ body: 'Already accepted pending' }, reconciliation);
    if (changed === 'page') h.context.page = 'another'; else if (changed === 'pending') pendingIdentity++; else h.context.actor = 'replacement';
    h.observe(); h.respond(0, { id: 'saved' }); await tick();
    if (changed === 'page') { h.respond(1, { comments: [{ id: 'saved' }] }); assert.equal((await work).id, 'saved'); assert.equal(h.records[0].id, 'saved'); }
    else { assert.equal(await work, false); assert.equal(h.requests.length, 1); assert.deepEqual(h.events, []); }
  }
});
test('attachment upload captures destination and guards held JSON without publishing or compensating server effects', async () => {
  const h = harness(), json = deferred(), controller = new AbortController(), file = new File(['png'], 'image.png', { type: 'image/png' });
  const work = h.service.uploadAttachment(file, { signal: controller.signal });
  assert.equal(h.requests[0].path, '/v1/documents/doc/assets?purpose=comment'); assert.equal(h.requests[0].init.body.get('file').name, 'image.png');
  h.respond(0, {}, 200, () => json.promise); await tick(); controller.abort(); json.resolve({ asset_url: '/accepted-upload' });
  await assert.rejects(work, error => error.name === 'AbortError'); assert.equal(h.requests.length, 1); assert.equal(h.events.length, 0);
});
test('optimistic unread rollback cannot overwrite a newer canonical snapshot', async () => {
  const h = harness(), work = h.service.markThreadUnread('root'); assert.equal(h.records[0].read_at, null);
  const refresh = h.service.refresh(); h.respond(1, { comments: [{ id: 'root', body: 'Remote newer', read_at: 'new-read' }] }); await refresh;
  h.respond(0, {}, 503); assert.equal(await work, false); assert.equal(h.records[0].body, 'Remote newer'); assert.equal(h.records[0].read_at, 'new-read');
});
test('optimistic reaction completion owns its token and cannot clear a newer request after scope retirement', async () => {
  const h = harness(), old = h.service.setReaction('root', '👍', true);
  h.context.page = 'other'; h.observe(); const fresh = h.service.setReaction('root', '👍', false);
  assert.equal(h.requests.length, 2); assert.equal(h.service.isReactionPending('root:👍'), true);
  h.respond(0, {}, 503); assert.equal(await old, false); assert.equal(h.service.isReactionPending('root:👍'), true);
  h.respond(1); await tick(); h.respond(2, { comments: [{ id: 'root', reactions: {} }] }); assert.equal(await fresh, true); assert.equal(h.service.isReactionPending('root:👍'), false);
});
test('failed old notification update cannot roll back a newer choice', async () => {
  const h = harness(), old = h.service.persistNotificationMode('mentions'), newer = h.service.persistNotificationMode('nothing');
  h.respond(1); assert.equal(await newer, true); h.respond(0, {}, 503); assert.equal(await old, false); assert.equal(h.metadata.notificationMode, 'nothing');
});
test('prepared read and notification mutate only at their owned final commit', async () => {
  const h = harness(), read = h.service.prepareRead('root', false, { isCurrent: () => true });
  assert.equal(h.records[0].read_at, 'read'); h.respond(0); await tick(); h.respond(1, { comments: [{ id: 'root', read_at: null }] });
  const preparedRead = await read; assert.deepEqual(h.events, []); assert.equal(preparedRead.commit(transaction(h)), true); assert.equal(h.records[0].read_at, null);
  h.events.length = 0; const preference = h.service.prepareNotificationMode('nothing', { isCurrent: () => true }); h.respond(2); const preparedPreference = await preference;
  assert.equal(h.metadata.notificationMode, 'everything'); assert.deepEqual(h.events, []); assert.equal(preparedPreference.commit(transaction(h)), true); assert.equal(h.metadata.notificationMode, 'nothing');
});
test('new-page ordinary refresh does not inherit old-page work or let its finally clear the new promise', async () => {
  const h = harness(), old = h.service.refresh(); h.context.page = 'other'; h.observe(); const fresh = h.service.refresh();
  assert.notEqual(fresh, old); h.respond(0, { comments: [{ id: 'old' }] }); assert.equal(await old, false); assert.equal(h.service.refresh(), fresh);
  h.respond(1, { comments: [{ id: 'fresh' }] }); assert.deepEqual(await fresh, [{ id: 'fresh' }]);
});
test('identity/mentions metadata loads belong to document and actor, not the currently focused page', async () => {
  const h = harness(), me = h.service.loadMe(), mentions = h.service.loadMentionCandidates(); h.context.page = 'other'; h.observe();
  h.respond(0, { id: 'same-actor', display_name: 'Loaded' }); h.respond(1, { members: [{ user_id: 'member', display_name: 'Member', email: 'member@example.test' }] }); await Promise.all([me, mentions]);
  assert.equal(h.metadata.me.id, 'same-actor'); assert.equal(h.metadata.mentionCandidates[0].email, 'member@example.test');
  const old = h.service.loadMe(); h.context.actor = 'replacement'; h.observe(); h.respond(2, { id: 'stale' }); await old; assert.equal(h.metadata.me.id, 'same-actor');
});
test('disposing a replaced native panel removes scope subscription and fences held success', async () => {
  const h = harness(), work = h.service.refresh(); h.service.dispose(); h.respond(0, { comments: [{ id: 'retired' }] });
  assert.equal(await work, false); assert.equal(h.unsubscribed, true); assert.deepEqual(h.events, []);
});

test('legacy accepted create/update retain cached refresh error behavior while staged operations stay strict', async () => {
 for (const kind of ['create','update']) {
  const h=harness(),work=kind==='create'?h.service.create({body:'Accepted'}):h.service.update('root',{body:'Accepted'});
  h.respond(0,{id:'saved',body:'Accepted'});await tick();h.respond(1,{},503);
  assert.deepEqual(await work,{id:'saved',body:'Accepted'});assert.equal(h.records[0].body,'Root');assert.equal(h.warnings.length,1);
 }
 const h=harness(),work=h.service.prepareUpdate('root',{body:'Accepted'},{isCurrent:()=>true});
 const rejected=assert.rejects(work,/comments 503/);h.respond(0,{id:'root',body:'Accepted'});await tick();h.respond(1,{},503);await rejected;
 assert.deepEqual(h.events,[]);assert.equal(h.warnings.length,0);
});
test('record revision reads are scalar and scope retirement is owned by the explicit lifecycle observer', () => {
 let reads=0,records=[],metadata={me:null,mentionCandidates:[],notificationModeExplicit:false};let observe;
 const service=createCommentsAccountService({documentId:'doc',role:'owner',apiFetch:()=>{},getScope:()=>{reads++;return 'scope';},isMounted:()=>true,getRecords:()=>records,setRecords:value=>records=value,getMetadata:()=>metadata,setMetadata:value=>metadata={...metadata,...value},render:()=>{},renderMenus:()=>{},publish:()=>{},subscribeScope:callback=>{observe=callback;return()=>{};}});
 for(let i=0;i<100;i++)assert.equal(service.getRevision(),0);assert.equal(reads,0);observe();assert.equal(reads,2);
});


test('opaque document scope epoch is cheap, stable across page changes and retires observed actor ABA',()=>{
 const h=harness(),initial=h.service.getScopeEpoch();assert.equal(typeof initial,'number');
 assert.equal(h.service.getScopeEpoch(),initial);h.context.page='other';h.observe();assert.equal(h.service.getScopeEpoch(),initial);
 h.context.actor='other-actor';h.observe();const changed=h.service.getScopeEpoch();assert.notEqual(changed,initial);
 h.context.actor='me';h.observe();assert.notEqual(h.service.getScopeEpoch(),initial);assert.notEqual(h.service.getScopeEpoch(),changed);
 assert.equal(h.requests.length,0);assert.deepEqual(h.events,[]);
 const replacement=harness();assert.notEqual(replacement.service.getScopeEpoch(),h.service.getScopeEpoch(),'Remount cannot reuse a previous UI scope');
});
