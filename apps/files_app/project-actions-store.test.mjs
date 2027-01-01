import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const { outputFiles } = await build({ stdin: { contents: "export * from './src/features/project-actions/store';export * from './src/features/project-actions/api';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm' });
const { createProjectActionsStore, fetchMoveProjects, createActionProject, moveActionDocument } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const deferred = () => { let resolve; const promise=new Promise(done=>resolve=done);return{promise,resolve}; };
const tick=()=>new Promise(setImmediate);
const project=(id='target',workspace_id='workspace/a')=>({id,workspace_id,name:id,archived:false});
function harness(respond) {
  const scope={workspaceId:'workspace/a',identity:'account',route:'recents',role:'owner',name:'Studio'},doc={id:'doc/a',workspaceId:'workspace/a',title:'Design',projectId:'current',role:'editor'};
  const calls=[],created=[],moved=[],closed=[],notifications=[];
  const request=async(url,init)=>{calls.push({url,...init});if(respond){const result=await respond(url,init);if(result)return result;}return Response.json(init.method==='POST'?project('canonical'):init.method==='PATCH'?{id:doc.id,workspace_id:doc.workspaceId,...JSON.parse(init.body)}:{projects:[project('current'),project()]});};
  const store=createProjectActionsStore({reserveDocument: (id, signal, valid) => ({ signal, current: () => !signal.aborted && valid(), release() {} }), invalidateFileReads() {}, request,scope:id=>({...scope,workspaceId:id?doc.workspaceId:scope.workspaceId,route:`${scope.workspaceId}:${scope.route}`}),document:id=>id===doc.id?{...doc}:null,created:row=>created.push(row),moved:(...args)=>moved.push(args),closed:reason=>closed.push(reason),notify:message=>notifications.push(message)});
  return{scope,doc,calls,created,moved,closed,notifications,store,s:store.getState};
}
test('project API encodes scope, rejects mismatched/deleted/duplicate records and preserves canonical creation',async()=>{
  const signal=new AbortController().signal,calls=[];
  const request=async(url,init)=>{calls.push({url,...init});return Response.json(init.method==='GET'?{projects:[project()]}:project('Canonical'));};
  assert.equal((await fetchMoveProjects(request,'workspace/a',signal)).length,1);assert.equal(calls[0].url,'/v1/workspaces/workspace%2Fa/projects?include_archived=true');assert.equal(calls[0].signal,signal);
  assert.equal((await createActionProject(request,'workspace/a','  Draft  ',signal)).name,'Canonical');assert.deepEqual(JSON.parse(calls[1].body),{name:'Draft'});
  for(const body of [{projects:[project('x','other')]},{projects:[project(),project()]},{projects:[{...project(),deleted_at:'2025-01-01'}]},{projects:[],next_cursor:'unsupported'},{}])await assert.rejects(fetchMoveProjects(async()=>Response.json(body),'workspace/a',signal));
});
test('move API sends explicit null for detach and rejects unconfirmed document/destination/workspace responses',async()=>{
  const signal=new AbortController().signal;let call;
  await moveActionDocument(async(url,init)=>{call={url,...init};return Response.json({id:'doc/a',workspace_id:'workspace/a',project_id:null});},'workspace/a','doc/a',null,signal);assert.equal(call.url,'/v1/documents/doc%2Fa');assert.deepEqual(JSON.parse(call.body),{project_id:null});
  for(const row of [{id:'other',workspace_id:'workspace/a',project_id:'x'},{id:'doc/a',workspace_id:'other',project_id:'x'},{id:'doc/a',workspace_id:'workspace/a',project_id:'wrong'},{}])await assert.rejects(moveActionDocument(async()=>Response.json(row),'workspace/a','doc/a','x',signal),/confirmed/);
});
test('project reads deduplicate, retry failures and preserve query/selection during refresh',async()=>{
  let fail=true;const h=harness((url,init)=>init.method==='GET'&&fail?Response.json({},{status:503}):null),s=h.s;s().present('move',h.doc);await s().load();assert.equal(s().projects,null);assert.equal(s().loading,false);fail=false;await s().load();s().select('target');s().setQuery('tar');await s().load();assert.equal(s().query,'tar');assert.equal(s().selected,'target');
  const gate=deferred(),slow=harness(()=>gate.promise);slow.s().present('move',slow.doc);const pending=slow.s().load();await slow.s().load();assert.equal(slow.calls.length,1);gate.resolve(Response.json({projects:[project()]}));await pending;
});
test('standalone creation validates blank input, preserves failed drafts, serializes and publishes only canonical success',async()=>{
  let fail=true;const h=harness(()=>fail?Response.json({message:'Try later'},{status:503}):null),s=h.s;s().present('quota');s().beginCreate();await s().create();assert.equal(h.calls.length,0);s().setName(' New project ');await s().create();assert.equal(s().name,' New project ');assert.equal(s().busy,false);assert.equal(h.created.length,0);fail=false;await s().create();assert.equal(h.created[0].name,'canonical');assert.equal(s().kind,null);assert.deepEqual(h.closed,['complete']);
  const gate=deferred(),slow=harness(()=>gate.promise);slow.s().present('create');slow.s().setName('One');const pending=slow.s().create();await slow.s().create();slow.s().setName('Two');assert.equal(slow.s().name,'One');assert.equal(slow.calls.length,1);gate.resolve(Response.json(project()));await pending;
});
test('quota and permission failures are distinct, retain form data and never publish an invented project',async()=>{
  for(const status of [402,403]){const h=harness(()=>Response.json({},{status})),s=h.s;s().present('create');s().setName('Keep');await s().create();assert.equal(s().limit,status===402);assert.equal(s().denied,status===403);assert.equal(s().name,'Keep');assert.equal(h.created.length,0);assert.equal(s().busy,false);}
});
test('move selection rejects current/unknown destinations and retains the chosen destination on failure for one serialized retry',async()=>{
  let fail=true;const h=harness((url,init)=>init.method==='PATCH'&&fail?Response.json({message:'Move failed'},{status:503}):null),s=h.s;s().present('move',h.doc);await s().load();s().select('unknown');assert.equal(s().selected,undefined);s().select('current');await s().move();assert.equal(h.calls.length,1);s().select('target');await s().move();assert.equal(h.moved.length,0);assert.equal(s().selected,'target');fail=false;await s().move();assert.deepEqual(h.moved,[['workspace/a','doc/a','target']]);assert.equal(s().kind,null);
});
test('successful creation followed by a failed move retains the created project and retries only the move',async()=>{
  let fail=true;const h=harness((url,init)=>init.method==='PATCH'&&fail?Response.json({},{status:503}):null),s=h.s;s().present('move',h.doc);await s().load();s().beginCreate();s().setName('New');await s().create();assert.equal(h.created.length,1);assert.equal(s().creating,false);assert.equal(s().selected,'canonical');assert.equal(s().projects[0].id,'canonical');assert.equal(s().name,'');fail=false;await s().move();assert.equal(h.calls.filter(call=>call.method==='POST').length,1);assert.equal(h.calls.filter(call=>call.method==='PATCH').length,2);assert.equal(h.moved.length,1);
});
test('closing between create confirmation and follow-on move sends no move and cannot affect a replacement dialog',async()=>{
  const h=harness(),s=h.s;s().present('move',h.doc);await s().load();h.created.push=()=>{s().close();s().present('create');s().setName('Replacement');return 1;};s().beginCreate();s().setName('New');await s().create();assert.equal(h.calls.filter(call=>call.method==='PATCH').length,0);assert.equal(s().name,'Replacement');assert.equal(s().busy,false);
});
test('workspace/account/route changes during decoded responses abort and fence all private publication',async()=>{
  for(const field of ['workspaceId','identity','route'])for(const mode of ['create','move']){
    const body=deferred(),h=harness((url,init)=>init.method==='GET'?null:{ok:true,status:200,json:()=>body.promise}),s=h.s;s().present(mode,mode==='move'?h.doc:undefined);if(mode==='move'){await s().load();s().select('target');}else s().setName('New');const pending=mode==='move'?s().move():s().create();await tick();h.scope[field]='other';body.resolve(mode==='move'?{id:'doc/a',workspace_id:'workspace/a',project_id:'target'}:project());await pending;assert.equal(h.created.length+h.moved.length,0);assert.equal(s().kind,null);assert.equal(h.calls.at(-1).signal.aborted,true);
  }
});
test('workspace and document permission gates recheck before a write; loss between create and move prevents the second request',async()=>{
  for(const field of ['workspace','document']){const h=harness(),s=h.s;s().present('move',h.doc);await s().load();s().select('target');if(field==='workspace')h.scope.role='viewer';else h.doc.role='viewer';await s().move();assert.equal(h.calls.length,1);assert.equal(s().canWrite(),false);}
  const h=harness(),s=h.s;s().present('move',h.doc);await s().load();h.created.push=()=>{h.scope.role='viewer';return 1;};s().beginCreate();s().setName('New');await s().create();assert.equal(h.calls.filter(call=>call.method==='PATCH').length,0);assert.equal(s().busy,false);
});
test('closing a pending read clears private rows, and a late previous read cannot overwrite a reopened dialog',async()=>{
  const gate=deferred(),h=harness(()=>gate.promise),s=h.s;s().present('move',h.doc);const pending=s().load();s().close();s().present('create');s().setName('Current');gate.resolve(Response.json({projects:[project()]}));await pending;assert.equal(s().projects,null);assert.equal(s().name,'Current');assert.equal(s().loading,false);assert.equal(h.calls[0].signal.aborted,true);
});

test('Recents destinations and confirmed moves use the document workspace while navigation changes still fence writes',async()=>{
  const h=harness(),s=h.s;h.scope.workspaceId='selected-other';s().present('move',h.doc);await s().load();assert.equal(h.calls[0].url,'/v1/workspaces/workspace%2Fa/projects?include_archived=true');assert.equal(s().scope.workspaceId,h.doc.workspaceId);s().select('target');await s().move();assert.deepEqual(h.moved,[['workspace/a','doc/a','target']]);
});

test('permission loss while decoding confirmed writes prevents private publication without a background sync',async()=>{
  for(const mode of ['create','move']) {
    const body=deferred(),h=harness((url,init)=>init.method==='GET'?null:{ok:true,status:200,json:()=>body.promise}),s=h.s;
    s().present(mode,mode==='move'?h.doc:undefined);if(mode==='move'){await s().load();s().select('target');}else s().setName('New');
    const pending=mode==='move'?s().move():s().create();await tick();h.scope.role='viewer';body.resolve(mode==='move'?{id:h.doc.id,workspace_id:h.doc.workspaceId,project_id:'target'}:project());await pending;
    assert.equal(h.created.length+h.moved.length,0);assert.equal(s().busy,false);assert.equal(s().canWrite(),false);assert.equal(h.calls.at(-1).signal.aborted,true);
  }
});
