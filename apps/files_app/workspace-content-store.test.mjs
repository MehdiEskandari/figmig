import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { contentOwners, contentProjects } from '../../scripts/files-react-content-checks.mjs';
const {outputFiles}=await build({stdin:{contents:"export * from './src/features/workspace-content/store';export * from './src/features/workspace-content/api';export * from './src/features/workspace-content/presentation';",resolveDir:fileURLToPath(new URL('.',import.meta.url))},bundle:true,write:false,platform:'node',format:'esm'});
const {createContentStore,fetchDraftOwners,fetchConnectedProjects,visibleContent,contentName,projectContentHref}=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const tick=()=>new Promise(setImmediate),deferred=()=>{let resolve;const promise=new Promise(done=>{resolve=done;});return{promise,resolve};};
function harness(respond) {
 const scope={id:'workspace-a',identity:'account-a'},calls=[];
 const store=createContentStore({workspace:()=>({id:scope.id,label:'Workspace'}),identity:()=>scope.identity,request:async(url,init)=>{calls.push({url,...init});return respond?respond(url,init):Response.json(url.endsWith('/unassigned-drafts')?{owners:contentOwners()}:{projects:contentProjects()});}});
 store.getState().present();return{store,scope,calls};
}
test('content API validates unique identities, nonnegative counts, activity dates and archive booleans',async()=>{
 const signal=new AbortController().signal,owners=contentOwners(),projects=contentProjects();
 for(const rows of [[owners[0],owners[0]],[{...owners[0],files_count:-1}],[{...owners[0],latest_updated_at:null}],[{...owners[0],owner_user_id:''}]])await assert.rejects(fetchDraftOwners(async()=>Response.json({owners:rows}),'a',signal));
 for(const rows of [[projects[0],projects[0]],[{...projects[0],archived:'false'}],[{...projects[0],files_count:1.5}],[{...projects[0],latest_updated_at:'bad'}]])await assert.rejects(fetchConnectedProjects(async()=>Response.json({projects:rows}),'a',signal));
 const result=await fetchConnectedProjects(async()=>Response.json({projects}),'a',signal);assert.equal(result[1].updatedAt,null);assert.equal(result[1].archived,true);
});
test('content requests encode workspace IDs, carry cancellation and reject failed or inaccessible responses',async()=>{
 const calls=[],signal=new AbortController().signal;await fetchDraftOwners(async(url,init)=>{calls.push({url,...init});return Response.json({owners:[]});},'workspace/a',signal);assert.equal(calls[0].url,'/v1/workspaces/workspace%2Fa/admin/unassigned-drafts');assert.equal(calls[0].signal,signal);
 for(const status of [403,404,503])await assert.rejects(fetchConnectedProjects(async()=>Response.json({}, {status}),'a',signal));
});
test('tabs load lazily, concurrent loads deduplicate and view/query/sort remain local to each tab',async()=>{
 const h=harness(),s=h.store.getState;await Promise.all([s().load(),s().load()]);assert.equal(h.calls.length,1);s().setQuery('zara');s().sortBy('name');s().selectTab('projects');await tick();assert.equal(h.calls.length,2);assert.equal(s().queries.projects,'');s().setQuery('Product');s().selectTab('drafts');await tick();assert.equal(h.calls.length,2);assert.equal(s().queries.drafts,'zara');assert.deepEqual(s().sorts.drafts,{key:'name',direction:'ascending'});s().sortBy('name');assert.equal(s().sorts.drafts.direction,'descending');
});
test('refresh retains settled records and query while loading and preserves the inactive cache',async()=>{
 let gate=null;const h=harness(url=>gate?gate.promise:Response.json(url.endsWith('/unassigned-drafts')?{owners:contentOwners()}:{projects:contentProjects()})),s=h.store.getState;await s().load();s().selectTab('projects');await tick();const old=s().resources.projects.data;s().setQuery('Product');gate=deferred();const pending=s().refresh();await s().refresh();assert.equal(s().resources.projects.data,old);assert.equal(s().resources.projects.loading,true);gate.resolve(Response.json({projects:contentProjects()}));await pending;assert.equal(h.calls.length,3);assert.equal(s().queries.projects,'Product');assert.equal(s().resources.drafts.data.length,2);
});
test('leave aborts reads and reentry refreshes each cached tab without discarding settled rows',async()=>{
 const h=harness(),s=h.store.getState;await s().load();s().selectTab('projects');await tick();s().leave();s().present();const old=s().resources.projects.data;const pending=s().load();assert.equal(s().resources.projects.data,old);await pending;s().selectTab('drafts');await tick();assert.equal(h.calls.length,4);assert.equal(s().resources.drafts.data.length,2);
});
test('failed reads have a retry and never report a fabricated successful empty resource',async()=>{
 let fail=true;const h=harness(()=>fail?Response.json({}, {status:503}):Response.json({owners:[]})),s=h.store.getState;await s().load();assert.equal(s().resources.drafts.error,'failed');assert.equal(s().resources.drafts.data,null);assert.equal(s().resources.drafts.loading,false);await s().load();assert.equal(h.calls.length,1);fail=false;await s().refresh();assert.deepEqual(s().resources.drafts.data,[]);
});
test('permission denial clears both caches and fences a concurrent successful response',async()=>{
 const gate=deferred(),h=harness(url=>url.endsWith('/unassigned-drafts')?Response.json({}, {status:403}):gate.promise),s=h.store.getState;const denied=s().load();s().selectTab('projects');await denied;gate.resolve(Response.json({projects:contentProjects()}));await tick();assert.equal(s().resources.projects.data,null);assert.equal(s().resources.projects.error,'no_access');assert.equal(h.calls[1].signal.aborted,true);s().selectTab('drafts');s().selectTab('projects');await tick();assert.equal(h.calls.length,2);
});
test('a replaced workspace cannot publish old rows or clear the new read gate; account change also hides data',async()=>{
 const first=deferred(),second=deferred(),h=harness(url=>url.includes('workspace-a')?first.promise:second.promise),s=h.store.getState;const a=s().load();h.scope.id='workspace-b';s().present();const b=s().load();first.resolve(Response.json({owners:contentOwners()}));await a;assert.equal(s().resources.drafts.loading,true);assert.equal(s().resources.drafts.data,null);second.resolve(Response.json({owners:[]}));await b;assert.deepEqual(s().resources.drafts.data,[]);
 const gate=deferred(),other=harness(()=>({ok:true,status:200,json:()=>gate.promise})),state=other.store.getState;const pending=state().load();await tick();other.scope.identity='other';gate.resolve({owners:contentOwners()});await pending;assert.equal(state().resources.drafts.error,'identity');assert.equal(state().resources.drafts.data,null);other.scope.identity='account-a';state().present();assert.equal(state().resources.drafts.error,'');
});
test('content search matches Unicode names or email and sorting is stable without changing API order',async()=>{
 const records=await fetchDraftOwners(async()=>Response.json({owners:contentOwners()}),'a',new AbortController().signal),original=records.map(row=>row.id);
 assert.equal(visibleContent(records,' ＺＡＲＡ ',{key:'name',direction:'ascending'})[0].id,'former-a');assert.equal(visibleContent(records,'ARMAN@',{key:'name',direction:'ascending'})[0].id,'former-b');assert.deepEqual(visibleContent(records,'missing',{key:'files',direction:'ascending'}),[]);assert.deepEqual(visibleContent(records,'',{key:'name',direction:'ascending'}).map(row=>row.id),['former-b','former-a']);assert.deepEqual(records.map(row=>row.id),original);assert.equal(contentName({...records[0],name:''}),'zara@example.test');
});
test('missing activity sorts last in either direction and project links stay inside the hash route',async()=>{
 const records=await fetchConnectedProjects(async()=>Response.json({projects:contentProjects()}),'a',new AbortController().signal);for(const direction of ['ascending','descending'])assert.equal(visibleContent(records,'',{key:'activity',direction}).at(-1).id,'project-empty');assert.equal(projectContentHref('project/a?b#c'),'#project/project%2Fa%3Fb%23c');
});


test('retiring the account or workspace while a read is pending shows a terminal identity state', async () => {
  for (const missing of ['id', 'identity']) {
    const gate = deferred(); let first = true;
    const h = harness(url => { if (first) { first = false; return gate.promise; } return Response.json({ owners: contentOwners() }); });
    const pending = h.store.getState().load();
    h.scope[missing] = ''; h.store.getState().present(); h.store.getState().present();
    await h.store.getState().load();
    assert.equal(h.calls.length, 1); assert.equal(h.calls[0].signal.aborted, true);
    for (const resource of Object.values(h.store.getState().resources)) { assert.equal(resource.error, 'identity'); assert.equal(resource.loading, false); }
    gate.resolve(Response.json({ owners: contentOwners() })); await pending;
    assert.equal(h.store.getState().resources.drafts.data, null);
    for (const resource of Object.values(h.store.getState().resources)) assert.equal(resource.error, 'identity');
    h.scope.id = 'workspace-a'; h.scope.identity = 'account-a'; h.store.getState().present();
    await h.store.getState().load();
    await new Promise(setImmediate);
    assert.equal(h.calls.length, 2);
  }
});
