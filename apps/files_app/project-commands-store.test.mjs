import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const { outputFiles } = await build({ stdin: { contents: "export * from './src/features/project-commands/store';export * from './src/features/project-commands/api';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm' });
const { createProjectCommandsStore, patchProject, trashProject, restoreProject, purgeProject } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const deferred=()=>{let resolve;const promise=new Promise(done=>resolve=done);return{promise,resolve}},tick=()=>new Promise(setImmediate);
const project=(id='p/a')=>({id,workspace_id:'ws/a',name:'Original',description:'Description',archived:false,archived_at:null,deleted_at:null});
function harness(respond){
 const scope={workspaceId:'ws/a',identity:'account',role:'owner'},projects=new Map([['p/a',project()],['other',project('other')]]),stars=new Set(),calls=[],commits=[],messages=[];let prompt=async()=> '  New name  ',confirm=async()=>true,cancelled=0,paints=0;
 const store=createProjectCommandsStore({scope:()=>({...scope}),project:id=>projects.get(id)||null,starred:id=>stars.has(id),request:async(url,init)=>{calls.push({url,...init});const value=await respond?.(url,init);if(value)return value;if(init.method==='DELETE'||url.endsWith('/star'))return new Response(null,{status:204});return Response.json({...project(decodeURIComponent(url.split('/')[3])),...(init.method==='PATCH'?JSON.parse(init.body):{deleted_at:null})});},promptName:row=>prompt(row),confirm:(...args)=>confirm(...args),cancelDialog:()=>cancelled++,commit:(action,row,updated,starred)=>{commits.push({action,row,updated,starred});if(updated)projects.set(row.id,updated);if(action==='star'){if(starred)stars.add(row.id);else stars.delete(row.id);}if(action==='trash'||action==='purge')projects.delete(row.id);},changed:()=>paints++,notify:message=>messages.push(message)});
 return{scope,projects,stars,calls,commits,messages,store,s:store.getState,prompt(fn){prompt=fn},confirm(fn){confirm=fn},cancelled:()=>cancelled,paints:()=>paints};
}
test('project API keeps trash, restore and purge separate, encodes identifiers and sends explicit description clearing',async()=>{
 const calls=[],signal=new AbortController().signal,request=async(url,init)=>{calls.push({url,...init});return init.method==='DELETE'?new Response(null,{status:204}):Response.json(project());};
 await trashProject(request,'p/a',signal);await restoreProject(request,project(),signal);await purgeProject(request,'p/a',signal);await patchProject(request,project(),{description:null},signal);
 assert.deepEqual(calls.map(row=>[row.method,row.url]),[['DELETE','/v1/projects/p%2Fa'],['POST','/v1/projects/p%2Fa/restore'],['DELETE','/v1/projects/p%2Fa?purge=true'],['PATCH','/v1/projects/p%2Fa']]);assert.deepEqual(JSON.parse(calls[3].body),{description:null});assert.ok(calls.every(row=>row.signal===signal));
});
test('project writes reject mismatched identities, invalid fields and unconfirmed restore/archive responses',async()=>{
 const signal=new AbortController().signal;
 for(const change of [{id:'other'},{workspace_id:'other'},{name:''},{description:3},{archived:'yes'},{deleted_at:'invalid'}])await assert.rejects(patchProject(async()=>Response.json({...project(),...change}),project(),{name:'Name'},signal));
 await assert.rejects(patchProject(async()=>Response.json(project()),project(),{archived:true},signal),/confirmed/);
 await assert.rejects(restoreProject(async()=>Response.json({...project(),deleted_at:'2030-01-01T00:00:00Z'}),project(),signal),/confirmed/);
 await assert.rejects(patchProject(async()=>{throw new Error('must not send')},project(),{name:' '},signal),/empty/);
});
test('rename cancels without a request, trims input and publishes only a canonical response',async()=>{
 const h=harness(()=>Response.json({...project(),name:'Canonical'}));h.prompt(async()=>null);assert.equal((await h.s().execute('rename','p/a')).cancelled,true);assert.equal(h.calls.length,0);h.prompt(async()=> ' Typed ');await h.s().execute('rename','p/a');assert.deepEqual(JSON.parse(h.calls[0].body),{name:'Typed'});assert.equal(h.projects.get('p/a').name,'Canonical');assert.equal(h.s().statuses['p/a'].busy,'');
});
test('failed commands preserve existing records and unrelated concurrent updates',async()=>{
 const gate=deferred(),h=harness(()=>gate.promise),pending=h.s().execute('archive','p/a',{archived:true});assert.equal(h.projects.get('p/a').archived,false);h.projects.get('other').name='Concurrent edit';gate.resolve(Response.json({},{status:503}));const result=await pending;assert.equal(result.ok,false);assert.equal(h.projects.get('p/a').name,'Original');assert.equal(h.projects.get('other').name,'Concurrent edit');assert.equal(h.commits.length,0);assert.match(h.s().statuses['p/a'].error,/save/);
});
test('per-project serialization locks overlapping actions while independent projects can complete',async()=>{
 const gate=deferred(),h=harness(url=>url.includes('p%2Fa')?gate.promise:null);const pending=h.s().execute('star','p/a');assert.equal(h.stars.size,0);assert.equal((await h.s().execute('trash','p/a',{confirm:false})).ok,false);assert.equal(h.calls.length,1);await h.s().execute('archive','other',{archived:true});assert.equal(h.projects.get('other').archived,true);gate.resolve(new Response(null,{status:204}));await pending;assert.equal(h.stars.has('p/a'),true);assert.equal(h.calls.length,2);
});
test('permissions match API roles and are enforced for direct store calls before confirmation or transport',async()=>{
 for(const role of ['viewer','editor','admin','owner']){
  const h=harness();h.scope.role=role;h.confirm(async()=>false);await h.s().execute('star','p/a');assert.equal(h.calls.length,1);const renamed=await h.s().execute('rename','p/a');assert.equal(renamed.ok,role!=='viewer');const trashed=await h.s().execute('trash','p/a',{confirm:false});assert.equal(trashed.ok,['admin','owner'].includes(role));
 }
});
test('workspace/account/role changes during response decoding abort and fence all canonical publication',async()=>{
 for(const field of ['workspaceId','identity','role']){
  const body=deferred(),h=harness(()=>({ok:true,status:200,json:()=>body.promise})),pending=h.s().execute('update','p/a',{change:{name:'Late'}});await tick();h.scope[field]=field==='role'?'viewer':'different';body.resolve({...project(),name:'Late'});const result=await pending;assert.equal(result.ok,false);assert.equal(result.cancelled,true);assert.equal(h.commits.length,0);assert.equal(h.calls[0].signal.aborted,true);assert.equal(h.s().statuses['p/a']?.busy||'','');
 }
});
test('scope changes cancel project confirmation and no delayed approval can send a request',async()=>{
 const answer=deferred(),h=harness();h.confirm(()=>answer.promise);const pending=h.s().execute('purge','p/a');h.scope.identity='replacement';h.s().sync();assert.equal(h.cancelled(),1);answer.resolve(true);await pending;assert.equal(h.calls.length,0);assert.equal(h.commits.length,0);
});
test('external dialog cancellation aborts a request and does not retire a replacement command',async()=>{
 const gate=deferred(),h=harness(()=>gate.promise),controller=new AbortController();const old=h.s().execute('update','p/a',{change:{name:'Old'},signal:controller.signal,quiet:true});controller.abort();const replacement=h.s().execute('star','p/a');gate.resolve(Response.json({...project(),name:'Old'}));await old;await replacement;assert.equal(h.commits.length,1);assert.equal(h.commits[0].action,'star');assert.equal(h.s().statuses['p/a'].busy,'');
});
test('restore and purge require confirmed endpoint success; synthetic local fixtures never reach transport',async()=>{
 for(const action of ['restore','purge']){
  const h=harness(()=>Response.json({},{status:403}));const failed=await h.s().execute(action,'p/a');assert.equal(failed.ok,false);assert.match(h.s().statuses['p/a'].error,/admin permission/);assert.equal(h.commits.length,0);
  h.projects.get('other').synthetic=true;const local=await h.s().execute(action,'other');assert.equal(local.ok,true);assert.equal(h.calls.length,1);assert.equal(h.commits.length,1);
 }
});
test('project read tickets fence older responses and old cache after writes while preserving independent resources',async()=>{
 const h=harness(),s=h.s;const first=s().captureRead('active'),trash=s().captureRead('trash');assert.equal(first.cache,true);const newer=s().captureRead('active');assert.equal(s().acceptsRead(first),false);assert.equal(s().acceptsRead(trash),true);await s().execute('archive','p/a',{archived:true});assert.equal(s().acceptsRead(newer),false);assert.equal(s().shouldRefreshRead(first),false);assert.equal(s().shouldRefreshRead(newer),true);const fresh=s().captureRead('active');assert.equal(fresh.cache,false);assert.equal(s().shouldRefreshRead(newer),false);assert.equal(s().acceptsRead(fresh),true);await s().execute('star','p/a');assert.equal(s().acceptsRead(fresh),true);h.scope.identity='replacement';assert.equal(s().acceptsRead(fresh),false);assert.equal(s().shouldRefreshRead(fresh),false);assert.equal(s().captureRead('active').cache,true);
});
test('cancelled or no-op commands leave read revisions valid and feedback clearing preserves pending state',async()=>{
 const gate=deferred(),h=harness(()=>gate.promise),s=h.s,ticket=s().captureRead('active');h.prompt(async()=> 'Original');await s().execute('rename','p/a');await s().execute('archive','p/a',{archived:false});assert.equal(h.calls.length,0);assert.equal(s().acceptsRead(ticket),true);const pending=s().execute('star','p/a');s().clearFeedback();assert.equal(s().statuses['p/a'].busy,'star');gate.resolve(new Response(null,{status:204}));await pending;s().clearFeedback();assert.deepEqual(s().statuses,{});
});
