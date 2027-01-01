import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const {outputFiles}=await build({stdin:{contents:"export * from './src/features/project-collection/api';export * from './src/features/project-collection/store';export * from './src/features/project-commands/store';",resolveDir:fileURLToPath(new URL('.',import.meta.url))},bundle:true,write:false,platform:'node',format:'esm'});
const {createProjectCollectionStore,createProjectCommandsStore,parseProjectCollection,fetchProjectCollection}=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return{promise,resolve,reject};};
const project=(id,extra={})=>({id,workspace_id:'workspace',name:id,...extra});
const response=rows=>Response.json({projects:rows});
function harness(){
 const scope={identity:'account',userId:'user',workspaceId:'workspace',trashActive:false},requests=[],cached=[];
 const commands=createProjectCommandsStore({scope:()=>({identity:scope.identity,workspaceId:scope.workspaceId,role:'owner'})});
 const host={scope:()=>scope,request(url,init){const next=deferred();requests.push({...next,url,init});return next.promise;},captureRead:kind=>commands.getState().captureRead(kind),acceptsRead:ticket=>commands.getState().acceptsRead(ticket),shouldRefreshRead:ticket=>commands.getState().shouldRefreshRead(ticket),readCache:async()=>null,writeCache:async(...args)=>cached.push(args),trashFixture:()=>null,clearTrashFeedback(){},changed(){},resetUi(){}};
 const store=createProjectCollectionStore(host);return{scope,requests,cached,commands,host,store,state:()=>store.getState()};
}

test('project list validates workspace, IDs, names and dates while retaining bounded preview/count metadata',()=>{
 const rows=parseProjectCollection([project('one',{document_count:'12',preview_documents:[{id:'doc',name:'Preview',thumbnail_url:'/thumb'}]})],'workspace');assert.equal(rows[0].document_count,12);assert.equal(rows[0].preview_documents[0].title,'Preview');
 for(const data of [null,{},[project('../bad')],[project('one',{workspace_id:'another'})],[project('one',{name:' '})],[project('one',{archived:'yes'})],[project('one',{created_at:'invalid'})],[project('one'),project('one')]])assert.throws(()=>parseProjectCollection(data,'workspace'),/verified/);
});
test('project API uses active/archive/trash contracts and rejects malformed or denied replies',async()=>{
 const urls=[];for(const [archived,trash] of [[false,false],[true,false],[false,true]])await fetchProjectCollection(async url=>{urls.push(url);return response([]);},'workspace',archived,trash,new AbortController().signal);
 assert.deepEqual(urls,['/v1/workspaces/workspace/projects','/v1/workspaces/workspace/projects?include_archived=true','/v1/workspaces/workspace/projects?trash=true']);
 await assert.rejects(fetchProjectCollection(async()=>Response.json({}), 'workspace',false,false,new AbortController().signal),/verified/);
 await assert.rejects(fetchProjectCollection(async()=>Response.json({}, {status:403}), 'workspace',false,false,new AbortController().signal),/permission/);
});
test('scope replacement cancels late active and archive requests without publishing or caching private rows',async()=>{
 const h=harness();const first=h.state().refresh();await new Promise(setImmediate);h.scope.workspaceId='second';const second=h.state().archive();await new Promise(setImmediate);assert.equal(h.requests[0].init.signal.aborted,true);
 h.requests[0].resolve(response([project('old')]));await first;assert.equal(h.state().projects.length,0);assert.equal(h.cached.length,0);h.requests[1].resolve(response([project('new',{workspace_id:'second',archived:true})]));await second;assert.equal(h.state().projects[0].id,'new');assert.equal(h.state().archivedFetched,true);
});
test('account replacement during cached hydration prevents both cache paint and the old network read',async()=>{
 const h=harness(),cache=deferred();h.host.readCache=()=>cache.promise;const first=h.state().refresh();h.scope.identity='second';h.state().sync();cache.resolve([project('private')]);await first;assert.equal(h.requests.length,0);assert.equal(h.state().projects.length,0);assert.equal(h.cached.length,0);
});
test('mutation revision refreshes stale reads and never paints or caches their records',async()=>{
 const h=harness();h.state().replace(parseProjectCollection([project('confirmed')],'workspace'));const first=h.state().refresh();await new Promise(setImmediate);h.commands.getState().invalidateReads();h.requests[0].resolve(response([project('stale')]));await first;assert.equal(h.state().projects[0].id,'confirmed');assert.equal(h.cached.length,0);assert.equal(h.requests.length,2);h.requests[1].resolve(response([project('fresh')]));await new Promise(setImmediate);assert.equal(h.state().projects[0].id,'fresh');assert.equal(h.cached.length,1);
});
test('active and Trash reads are independent, and leaving Trash retires its delayed results',async()=>{
 const h=harness();h.scope.trashActive=true;const active=h.state().refresh(),trash=h.state().loadTrash();await new Promise(setImmediate);const activeRequest=h.requests.find(row=>!row.url.includes('trash')),trashRequest=h.requests.find(row=>row.url.includes('trash'));
 h.scope.trashActive=false;h.state().sync();assert.equal(trashRequest.init.signal.aborted,true);trashRequest.resolve(response([project('deleted',{deleted_at:'2026-09-01T00:00:00Z'})]));await trash;activeRequest.resolve(response([project('live')]));await active;assert.equal(h.state().projects[0].id,'live');assert.equal(h.state().trash.length,0);assert.equal(h.state().trashLoading,false);
});
test('archive intent replaces a narrower pending read and coalesces refresh while it is pending',async()=>{
 const h=harness();const initial=h.state().refresh();await new Promise(setImmediate);const archive=h.state().archive();await new Promise(setImmediate);const refresh=h.state().refresh();assert.equal(h.requests.length,2);assert.equal(h.requests[0].init.signal.aborted,true);assert.match(h.requests[1].url,/include_archived=true/);h.requests[0].resolve(response([project('obsolete')]));h.requests[1].resolve(response([project('live'),project('archived',{archived:true})]));await Promise.all([initial,archive,refresh]);assert.equal(h.state().projects.length,2);assert.equal(h.state().archivedFetched,true);assert.equal(h.state().archiveLoading,false);
});
test('failed and denied project reads remain distinct from empty success and retry preserves only confirmed rows',async()=>{
 const h=harness();let pending=h.state().refresh();await new Promise(setImmediate);h.requests[0].resolve(response([project('kept')]));await pending;
 pending=h.state().archive();h.requests[1].resolve(Response.json({}, {status:503}));await pending;assert.match(h.state().archiveError,/503/);assert.equal(h.state().projects[0].id,'kept');assert.equal(h.state().archivedFetched,false);
 pending=h.state().archive();h.requests[2].resolve(Response.json({}, {status:403}));await pending;assert.match(h.state().error,/permission/);assert.equal(h.state().projects.length,0);
 pending=h.state().refresh();await new Promise(setImmediate);h.requests[3].resolve(response([]));await pending;assert.equal(h.state().error,'');assert.equal(h.state().loaded,true);
});
test('cache identity is a user ID and delayed writes recheck scope and revision',async()=>{
 const h=harness(),reads=[];h.host.readCache=async(...args)=>{reads.push(args);return [project('cached')];};const first=h.state().refresh();await new Promise(setImmediate);assert.deepEqual(reads[0],['workspace','user',false]);assert.equal(h.state().projects[0].id,'cached');h.requests[0].resolve(response([project('fresh')]));await first;const guard=h.cached[0][4];assert.equal(guard(),true);h.commands.getState().invalidateReads();assert.equal(guard(),false);
});
test('absence of workspace or identity never requests project data',async()=>{
 for(const field of ['workspaceId','identity']){const h=harness();h.scope[field]='';await h.state().refresh();assert.equal(h.requests.length,0);assert.equal(h.state().loading,false);}
});

test('a retired archive request cannot merge rows into a replacement workspace',async()=>{
 const h=harness();const archive=h.state().archive();await new Promise(setImmediate);h.scope.workspaceId='second';h.state().replace(parseProjectCollection([project('current',{workspace_id:'second'})],'second'));h.requests[0].resolve(response([project('old-archive',{archived:true})]));await archive;assert.deepEqual(h.state().projects.map(row=>row.id),['current']);assert.equal(h.state().archivedFetched,false);assert.equal(h.cached.length,0);
});
