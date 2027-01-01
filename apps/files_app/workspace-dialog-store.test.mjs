import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const { outputFiles } = await build({ stdin: { contents: "export * from './src/features/workspace-dialog/store';export * from './src/features/workspace-dialog/api';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm' });
const { createWorkspaceDialogStore, fetchPendingInvitations, inviteWorkspaceMember } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const deferred = () => { let resolve; const promise=new Promise(done=>resolve=done);return{promise,resolve}; };
const tick=()=>new Promise(setImmediate);
const member=(id='other',role='editor')=>({workspace_id:'ws/a',user_id:id,display_name:id,email:`${id}@example.test`,role});
const invitation=(id='invite')=>({id,workspace_id:'ws/a',email:'new@example.test',role:'editor',expires_at:'2035-01-01T00:00:00Z'});
function harness(respond) {
  const scope={workspaceId:'ws/a',identity:'account',userId:'self',route:'recents',name:'Studio',plan:'starter',role:'owner'},calls=[],profiles=[],changed=[],closed=[],copied=[],notices=[];
  let confirm=async()=>true,cancelled=0;
  const host={scope:()=>({...scope}),origin:'https://figmig.test',request:async(url,init)=>{
    calls.push({url,...init});const result=await respond?.(url,init);if(result)return result;
    if(init.method==='DELETE')return new Response(null,{status:204});
    if(init.method==='PATCH')return Response.json(url.includes('/members/')?member(decodeURIComponent(url.split('/').at(-1)),JSON.parse(init.body).role):{id:scope.workspaceId,name:'Canonical name',plan:'starter',your_role:scope.role});
    if(init.method==='POST')return Response.json({kind:'pending',...invitation(),accept_url:`https://figmig.test/invite/#invite=fmwi_${'a'.repeat(32)}`});
    return Response.json(url.endsWith('/invites')?{invites:[invitation()]}:{members:[member('self','owner'),member(),member('co-owner','owner')],next_cursor:null});
  },profileChanged:row=>profiles.push(row),membersChanged:id=>changed.push(id),notify:msg=>notices.push(msg),closed:reason=>closed.push(reason),confirmRemove:row=>confirm(row),cancelConfirmation:()=>{cancelled++},copy:async url=>copied.push(url)};
  const store=createWorkspaceDialogStore(host),s=store.getState;s().present();
  return{scope,calls,profiles,changed,closed,copied,notices,store,s,setConfirm(fn){confirm=fn},cancelled:()=>cancelled};
}
test('pending invitation reads encode scope, reject mismatches/duplicates and discard server secret fields',async()=>{
  let url;const signal=new AbortController().signal;
  const rows=await fetchPendingInvitations(async(u)=>{url=u;return Response.json({invites:[{...invitation(),accept_token:'secret',accept_url:'secret',token_prefix:'secret'}]});},'ws/a',signal);
  const owner = await fetchPendingInvitations(async()=>Response.json({invites:[{...invitation(),role:'owner'}]}),'ws/a',signal);assert.equal(owner[0].role,'owner');
  assert.equal(url,'/v1/workspaces/ws%2Fa/invites');assert.deepEqual(Object.keys(rows[0]).sort(),['email','expiresAt','id','role']);
  for(const body of [{invites:[invitation(),invitation()]},{invites:[{...invitation(),workspace_id:'other'}]},{invites:[{...invitation(),expires_at:'bad'}]},{}])await assert.rejects(fetchPendingInvitations(async()=>Response.json(body),'ws/a',signal));
});
test('invitations validate one email/role, verify canonical responses and never rebuild a token URL',async()=>{
  const signal=new AbortController().signal;let calls=0;
  const request=async()=>{calls++;return Response.json({kind:'pending',...invitation(),accept_token:'unsafe',accept_url:'https://figmig.test/invite/?token=unsafe'});};
  for(const email of ['','bad','a@example.test,b@example.test'])await assert.rejects(inviteWorkspaceMember(request,'ws/a',email,'editor','https://figmig.test',signal));assert.equal(calls,0);
  const result=await inviteWorkspaceMember(request,'ws/a',' NEW@example.test ','editor','https://figmig.test',signal);assert.equal(result.url,'');
  await assert.rejects(inviteWorkspaceMember(async()=>Response.json({kind:'member',...member('new','admin')}),'ws/a','new@example.test','editor','https://figmig.test',signal));
});
test('member pagination and independent invitation errors retry without replacing retained form drafts',async()=>{
  let fail=true;const h=harness((url)=>url.endsWith('/invites')&&fail?Response.json({},{status:503}):url.endsWith('/members')?Response.json({members:[member()],next_cursor:'cursor/a'}):url.includes('cursor=')?Response.json({members:[member('next')],next_cursor:null}):null),s=h.s;
  s().editEmail('draft@example.test');await Promise.all([s().load('members'),s().load('invites')]);assert.equal(s().members.length,2);assert.equal(s().invites,null);assert.match(s().errors.invites,/Could not load/);assert.ok(h.calls.some(row=>row.url.endsWith('cursor=cursor%2Fa')));fail=false;await s().load('invites');assert.equal(s().invites.length,1);assert.equal(s().email,'draft@example.test');
});
test('viewer membership stays readable while private invitation reads and every mutation remain gated',async()=>{
  const h=harness(),s=h.s;h.scope.role='viewer';s().sync();await s().load('members');await s().load('invites');s().beginRename();s().editEmail('new@example.test');await s().invite();await s().changeRole('other','admin');await s().removeMember('other');assert.equal(h.calls.length,1);assert.equal(s().members.length,3);assert.equal(s().canManage(),false);assert.equal(s().renaming,false);
});
test('rename preserves failed drafts, serializes pending writes and publishes the server name',async()=>{
  let fail=true;const h=harness(()=>fail?Response.json({},{status:503}):null),s=h.s;s().beginRename();s().editName('  ');await s().rename();assert.equal(h.calls.length,0);s().editName('Typed name');await s().rename();assert.equal(s().name,'Typed name');fail=false;await s().rename();assert.equal(h.profiles[0].name,'Canonical name');assert.equal(s().renaming,false);
  const gate=deferred(),slow=harness(()=>gate.promise);slow.s().beginRename();slow.s().editName('Name');const pending=slow.s().rename();await slow.s().rename();slow.s().editName('Other');assert.equal(slow.calls.length,1);assert.equal(slow.s().name,'Name');gate.resolve(Response.json({id:'ws/a',name:'Name',plan:'starter'}));await pending;
});
test('invitations preserve failed input, retain a one-time safe copy link, and clear all secrets on close',async()=>{
  let fail=true;const h=harness(()=>fail?Response.json({},{status:409}):null),s=h.s;s().editEmail('new@example.test');await s().invite();assert.equal(s().email,'new@example.test');assert.equal(s().inviteUrl,'');fail=false;await s().invite();assert.equal(s().email,'');assert.equal(s().invites.length,1);await s().copyInvite();assert.match(h.copied[0],/#invite=fmwi_/);s().close();assert.equal(s().inviteUrl,'');assert.equal(s().invites,null);
});
test('only owners may manage another owner or promote to owner; roles publish only confirmed writes',async()=>{
  let fail=true;const h=harness((url,init)=>init.method==='PATCH'&&fail?Response.json({},{status:503}):null),s=h.s;await s().load('members');await s().changeRole('self','editor');assert.equal(h.calls.length,1);h.scope.role='admin';s().sync();await s().changeRole('co-owner','editor');await s().changeRole('other','owner');assert.equal(h.calls.length,1);await s().changeRole('other','admin');assert.equal(s().members.find(row=>row.user_id==='other').role,'editor');fail=false;h.scope.role='owner';s().sync();await s().changeRole('other','owner');assert.equal(s().members.find(row=>row.user_id==='other').role,'owner');
});
test('member removal requires confirmation, retries failures and treats already-removed members as settled',async()=>{
  let fail=true;const h=harness((url,init)=>init.method==='DELETE'?new Response(null,{status:fail?503:404}):null),s=h.s;await s().load('members');h.setConfirm(async()=>false);await s().removeMember('other');assert.equal(h.calls.length,1);h.setConfirm(async()=>true);await s().removeMember('other');assert.equal(s().members.length,3);fail=false;await s().removeMember('other');assert.equal(s().members.length,2);
});
test('pending invite cancellation retains failed rows and removes a confirmed or already-settled invitation',async()=>{
  let fail=true;const h=harness((url,init)=>init.method==='DELETE'?new Response(null,{status:fail?503:404}):null),s=h.s;await s().load('invites');await s().cancelInvite('invite');assert.equal(s().invites.length,1);fail=false;await s().cancelInvite('invite');assert.equal(s().invites.length,0);
});
test('scope changes and permission loss during response decoding fence publication and abort pending work',async()=>{
  for(const field of ['workspaceId','identity','userId','route','role']) {
    const body=deferred(),h=harness(()=>({ok:true,status:200,json:()=>body.promise})),s=h.s;s().beginRename();s().editName('Name');const pending=s().rename();await tick();h.scope[field]=field==='role'?'viewer':'other';body.resolve({id:'ws/a',name:'Late',plan:'starter'});await pending;assert.equal(h.profiles.length,0);assert.equal(s().busy,'');assert.equal(h.calls[0].signal.aborted,true);assert.equal(s().open,field==='role');
  }
});
test('closing cancels a pending confirmation and late reads cannot overwrite a reopened workspace',async()=>{
  const h=harness(),s=h.s;await s().load('members');const confirm=deferred();h.setConfirm(()=>confirm.promise);const remove=s().removeMember('other');s().close();assert.equal(h.cancelled(),1);s().present();s().editEmail('current@example.test');confirm.resolve(true);await remove;assert.equal(h.calls.length,1);assert.equal(s().email,'current@example.test');
  const read=deferred(),slow=harness(()=>read.promise);const pending=slow.s().load('invites');slow.s().close();slow.s().present();read.resolve(Response.json({invites:[invitation()]}));await pending;assert.equal(slow.s().invites,null);assert.equal(slow.s().loading.invites,false);
});
test('mutation permission denial clears private invitation results without reporting success',async()=>{
  const h=harness((url,init)=>init.method==='DELETE'?new Response(null,{status:403}):null),s=h.s;await s().load('invites');await s().cancelInvite('invite');assert.equal(s().denied,true);assert.equal(s().invites,null);assert.equal(s().canManage(),false);assert.equal(h.notices.length,0);
});
