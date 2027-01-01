import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const { outputFiles } = await build({ stdin: { contents: "export * from './src/features/file-commands/store';export * from './src/features/file-commands/api';export * from './src/features/file-metadata/store';export * from './src/features/project-actions/store';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm' });
const { createFileCommandsStore, createFileMetadataStore, createProjectActionsStore, writeFileCommand } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const tick = () => new Promise(setImmediate);
const doc = (id = 'a') => ({ id, workspaceId: 'actual/workspace', title: id, role: 'owner', workspaceRole: 'editor', projectId: 'p', trashed: false, tags: ['keep'] });
function harness(respond) {
  const scope = { identity: 'user', workspaceId: 'selected', view: 'recents', trash: false }, rows = new Map(['a','b','c'].map(id => [id, doc(id)]));
  const calls = [], commits = [], messages = [], limits = [], metadataChanges = [];
  let confirm = async () => true, cancelled = 0, workspaceRole = 'owner';
  const request = async (url, init) => { calls.push({url,...init}); return respond ? respond(url,init) : new Response(null,{status:204}); };
  const metadata = createFileMetadataStore({scope:()=>scope,file:id=>rows.get(id)||null,starred:()=>false,request,promptTag:async()=>null,confirmRemoveTag:async()=>true,cancelDialog(){},changed(){},notify(){},focus(){},commit:(file,change)=>{ metadataChanges.push(change); if(change.title)rows.get(file.id).title=change.title; }});
  const commands = createFileCommandsStore({scope:()=>scope,file:id=>rows.get(id)||null,workspaceRole:()=>workspaceRole,projectWorkspace:id=>id==='target'?'actual/workspace':null,request,
    reserve:(ids,options)=>metadata.getState().reserve(ids,options),invalidateReads:()=>metadata.getState().invalidateReads(),confirm:(...args)=>confirm(...args),cancelConfirm:()=>cancelled++,restoreFocus(){},limit:workspaceId=>limits.push(workspaceId),notify:message=>messages.push(message),
    commit:(action,files,result,workspaceId,projectId)=>{commits.push({action,files,result,workspaceId,projectId});if(!result.refresh&&action!=='duplicate')files.forEach(file=>action==='bulk-move'?rows.get(file.id).projectId=projectId:rows.delete(file.id));},
  });
  return { s:commands.getState,m:metadata.getState,scope,rows,calls,commits,messages,limits,metadataChanges,confirm:fn=>{confirm=fn;},cancelled:()=>cancelled,setRole:role=>{workspaceRole=role;},request,metadata };
}
test('document transport validates batch counts and encodes single IDs, workspace IDs and explicit detach', async()=>{
  const calls=[],signal=new AbortController().signal;
  for(const [action,result] of [['bulk-trash',{trashed_count:2,skipped_count:0}],['bulk-restore',{restored_count:1,skipped_count:1}],['bulk-purge',{purged_count:1,skipped_count:1}],['bulk-move',{moved_count:2}],['empty-trash',{purged:5}]]) {
    const response=await writeFileCommand(async(url,init)=>{calls.push({url,...init});return Response.json(result);},action,[doc('a/b'),doc('b')],'w/s',null,signal);
    assert.equal(response.refresh,action==='empty-trash'||!!result.skipped_count);
  }
  assert.equal(calls.at(-1).url,'/v1/workspaces/w%2Fs/trash/empty');assert.deepEqual(JSON.parse(calls[3].body),{document_ids:['a/b','b'],project_id:null});
  await writeFileCommand(async(url,init)=>{calls.push({url,...init});return new Response(null,{status:404});},'purge',[doc('a/b')],'w',null,signal);assert.equal(calls.at(-1).url,'/v1/documents/a%2Fb?purge=true');
  for(const result of [{}, {trashed_count:-1,skipped_count:3}, {trashed_count:1.5,skipped_count:.5}, {trashed_count:1,skipped_count:0}, {trashed_count:'2',skipped_count:0}])await assert.rejects(writeFileCommand(async()=>Response.json(result),'bulk-trash',[doc(),doc('b')],'w',null,signal),/confirmed/);
});
test('duplicate and restore require canonical document identity, workspace and destination',async()=>{
  const source=doc(), canonical={id:'copy',workspace_id:source.workspaceId,project_id:'p',name:'Canonical'};
  assert.equal((await writeFileCommand(async()=>Response.json(canonical),'duplicate',[source],'selected',null,new AbortController().signal)).document.name,'Canonical');
  for(const patch of [{id:'a'},{workspace_id:'selected'},{project_id:'other'},{name:''},{deleted_at:'yesterday'}])await assert.rejects(writeFileCommand(async()=>Response.json({...canonical,...patch}),'duplicate',[source],'selected',null,new AbortController().signal));
  await assert.rejects(writeFileCommand(async()=>Response.json(canonical),'restore',[source],'selected',null,new AbortController().signal));
});
test('confirmed single trash never rolls back another file or its concurrent metadata on failure',async()=>{
  const gate=deferred(),h=harness(()=>gate.promise),pending=h.s().execute('trash',['a']);await tick();
  assert.equal(h.rows.size,3);h.rows.get('b').title='Concurrent';h.rows.get('a').tags.push('external');
  gate.resolve(Response.json({message:'Rejected'},{status:503}));assert.equal(await pending,false);assert.equal(h.rows.size,3);assert.equal(h.rows.get('b').title,'Concurrent');assert.deepEqual(h.rows.get('a').tags,['keep','external']);assert.equal(h.commits.length,0);assert.equal(h.m().statuses.a.busy,false);
});
test('single owner restrictions differ from workspace-editor bulk restrictions and duplicate source workspace permissions',async()=>{
  const h=harness(()=>Response.json({trashed_count:1,skipped_count:0}));h.rows.get('a').role='viewer';
  assert.equal(await h.s().execute('trash',['a']),false);assert.equal(h.calls.length,0);
  assert.equal(await h.s().execute('bulk-trash',['a']),true);assert.equal(h.calls.length,1);
  h.rows.get('b').workspaceRole='viewer';assert.equal(await h.s().execute('duplicate',['b']),false);assert.equal(await h.s().execute('bulk-trash',['b']),false);assert.equal(h.calls.length,1);
});
test('trash confirmation captures scope and locks all IDs before a request; cancellation is inert',async()=>{
  const gate=deferred(),h=harness();h.confirm(()=>gate.promise);const ids=['a','b'],pending=h.s().execute('bulk-trash',ids);ids.splice(0,2,'c');
  assert.equal(h.m().statuses.a.busy,true);assert.equal(h.m().statuses.b.busy,true);assert.equal(await h.m().execute('star','a'),false);assert.equal(h.calls.length,0);
  gate.resolve(false);await pending;assert.equal(h.calls.length,0);assert.equal(h.m().statuses.a.busy,false);
});
test('shared locks serialize overlapping batches and metadata while allowing independent files',async()=>{
  const gate=deferred(),h=harness(url=>url.endsWith('/star')?new Response(null,{status:204}):gate.promise);
  const pending=h.s().execute('bulk-trash',['a','b']);await tick();assert.equal(await h.s().execute('bulk-restore',['b','c']),false);assert.equal(await h.m().execute('star','b'),false);assert.equal(await h.m().execute('star','c'),true);assert.equal(h.calls.length,2);
  gate.resolve(Response.json({trashed_count:2,skipped_count:0}));await pending;assert.deepEqual([...h.rows.keys()],['c']);assert.equal(h.m().statuses.a.busy,false);
});
test('metadata locks prevent document commands and release without overwriting their errors',async()=>{
  const gate=deferred(),h=harness(()=>gate.promise),pending=h.m().execute('star','a');
  assert.equal(await h.s().execute('trash',['a']),false);assert.equal(h.calls.length,1);gate.resolve(new Response(null,{status:204}));await pending;
  assert.equal(h.m().statuses.a.busy,false);
});
test('account, workspace and route changes dismiss pending confirmation and fence late approval',async()=>{
  for(const key of ['identity','workspaceId','view']) {
    const gate=deferred(),h=harness();h.confirm(()=>gate.promise);const pending=h.s().execute('trash',['a']);h.scope[key]='new';h.m().sync();gate.resolve(true);await pending;
    assert.equal(h.cancelled(),1);assert.equal(h.calls.length,0);assert.equal(h.commits.length,0);assert.equal(h.s().pending,0);
  }
});
test('permission, record removal and project changes during decoding abort the whole batch without stale publication',async()=>{
  for(const change of [h=>h.rows.get('a').role='viewer',h=>h.rows.delete('a'),h=>h.rows.get('a').workspaceRole='viewer',h=>h.rows.get('a').projectId='new']) {
    const gate=deferred(),h=harness(()=>({ok:true,status:200,json:()=>gate.promise})),pending=h.s().execute('bulk-trash',['a','b']);await tick();change(h);h.m().sync();assert.equal(h.calls[0].signal.aborted,true);
    gate.resolve({trashed_count:2,skipped_count:0});await pending;assert.equal(h.commits.length,0);assert.equal(h.m().statuses.b.busy,false);
  }
});
test('partial batch results revalidate and never infer which IDs were deleted from counts',async()=>{
  const h=harness(()=>Response.json({purged_count:1,skipped_count:1}));h.scope.trash=true;for(const row of h.rows.values())row.trashed=true;
  const ticket=h.m().captureRead();assert.equal(await h.s().execute('bulk-purge',['a','b']),true);assert.equal(h.rows.size,3);assert.equal(h.commits[0].result.refresh,true);assert.equal(h.m().acceptsRead(ticket),false);assert.match(h.messages[0],/1 file.*1 skipped/);
});
test('empty trash holds a workspace-wide lock and revalidates only after confirmed owner-only deletion count',async()=>{
  const gate=deferred(),h=harness(()=>gate.promise);h.scope.workspaceId='actual/workspace';h.scope.trash=true;
  const pending=h.s().execute('empty-trash');await tick();assert.equal(await h.m().execute('star','a'),false);assert.equal(await h.s().execute('duplicate',['b']),false);
  h.rows.set('external',{...doc('external'),workspaceId:'other'});assert.ok(h.m().reserve(['external']));
  gate.resolve(Response.json({purged:1}));await pending;assert.equal(h.rows.size,4);assert.equal(h.commits[0].result.refresh,true);assert.equal(h.calls[0].url,'/v1/workspaces/actual%2Fworkspace/trash/empty');
});
test('empty trash cannot start while a file mutation is pending and role loss cancels its confirmation',async()=>{
  const gate=deferred(),h=harness(()=>gate.promise);h.scope.workspaceId='actual/workspace';h.scope.trash=true;const pending=h.m().execute('star','a');assert.equal(await h.s().execute('empty-trash'),false);gate.resolve(new Response(null,{status:204}));await pending;
  const confirmation=deferred();h.confirm(()=>confirmation.promise);const empty=h.s().execute('empty-trash');h.setRole('viewer');h.m().sync();confirmation.resolve(true);await empty;assert.equal(h.calls.length,1);assert.equal(h.cancelled(),1);
});
test('bulk move rejects mixed-workspace destinations and publishes only confirmed detach counts',async()=>{
  const h=harness(()=>Response.json({moved_count:2}));h.rows.get('b').workspaceId='other';assert.equal(await h.s().execute('bulk-move',['a','b'],{projectId:'target'}),false);assert.equal(h.calls.length,0);
  assert.equal(await h.s().execute('bulk-move',['a','b'],{projectId:null}),true);assert.equal(h.rows.get('a').projectId,null);assert.equal(h.rows.get('b').projectId,null);
});
test('malformed successful responses invalidate reads and refresh without publishing invented deletion IDs',async()=>{
  const h=harness(()=>Response.json({})),ticket=h.m().captureRead();assert.equal(await h.s().execute('bulk-trash',['a','b']),false);assert.equal(h.rows.size,3);assert.equal(h.commits[0].result.refresh,true);assert.equal(h.m().acceptsRead(ticket),false);assert.match(h.messages.at(-1),/confirmed/);
});
test('duplicate canonical publication invalidates old reads and missing rename records close their draft',async()=>{
  const h=harness(()=>Response.json({id:'copy',workspace_id:'actual/workspace',project_id:'p',name:'Copy canonical',your_role:'owner'})),ticket=h.m().captureRead();await h.s().execute('duplicate',['a']);assert.equal(h.commits[0].result.document.id,'copy');assert.equal(h.m().shouldRefreshRead(ticket),true);
  h.m().beginRename('b');h.rows.delete('b');h.m().sync();assert.equal(h.m().rename.id,'');
});
test('project move dialogs share metadata and deletion locks and invalidate the same list revision',async()=>{
  const gate=deferred(),h=harness(()=>gate.promise),moved=[];
  const project=createProjectActionsStore({scope:()=>({identity:'user',workspaceId:'actual/workspace',route:'recents',role:'editor',name:'Studio'}),document:id=>h.rows.get(id)||null,
    request:async(url,init)=>init.method==='GET'?Response.json({projects:[{id:'target',workspace_id:'actual/workspace',name:'Target',archived:false}]}):h.request(url,init),created(){},moved:(...args)=>moved.push(args),notify(){},closed(){},
    reserveDocument:(id,signal,valid)=>h.m().reserve([id],{signal,valid}),invalidateFileReads:()=>h.m().invalidateReads(),
  });
  project.getState().present('move',h.rows.get('a'));await project.getState().load();project.getState().select('target');const ticket=h.m().captureRead(),pending=project.getState().move();
  assert.equal(await h.m().execute('star','a'),false);assert.equal(await h.s().execute('trash',['a']),false);assert.equal(h.calls.length,1);
  gate.resolve(Response.json({id:'a',workspace_id:'actual/workspace',project_id:'target'}));await pending;assert.equal(moved.length,1);assert.equal(h.m().acceptsRead(ticket),false);assert.equal(h.m().statuses.a.busy,false);
});

test('duplicate quota failures open the actual source workspace upgrade and never fabricate a copy',async()=>{
  const h=harness(()=>Response.json({message:'limit'},{status:402}));assert.equal(await h.s().execute('duplicate',['a']),false);assert.deepEqual(h.limits,['actual/workspace']);assert.equal(h.commits.length,0);assert.match(h.messages[0],/file limit/);
});
