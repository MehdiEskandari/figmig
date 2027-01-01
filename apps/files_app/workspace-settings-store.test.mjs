import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { billingData } from '../../scripts/files-react-billing-checks.mjs';
const {outputFiles}=await build({stdin:{contents:"export * from './src/features/workspace-settings/store';export * from './src/features/workspace-settings/api';",resolveDir:fileURLToPath(new URL('.',import.meta.url))},bundle:true,write:false,platform:'node',format:'esm'});
const {createWorkspaceSettingsStore,parseWorkspaceProfile,exportWorkspace,exportFilename,overrideWorkspacePlan,renameWorkspace,uploadWorkspaceLogo}=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const deferred=()=>{let resolve;const promise=new Promise(done=>resolve=done);return{promise,resolve};};
const profile=(id='workspace-a',name='Workspace')=>({id,name,plan:'professional',logo_url:null,your_role:'owner'});
const exportData=(id='workspace-a')=>({schema_version:1,exported_at:'2030-09-24T12:00:00Z',workspace:{id,name:'Workspace / name'},members:[],projects:[],documents:[]});
function harness(respond) {
 const scope={identity:'account-a',route:'admin/settings',profile:profile()},calls=[],changes=[],downloads=[],notifications=[];
 const store=createWorkspaceSettingsStore({workspace:()=>scope.profile,identity:()=>scope.identity,route:()=>scope.route,request:async(url,init)=>{calls.push({url,...init});if(respond){const response=await respond(url,init);if(response)return response;}return Response.json(url.endsWith('/overview')?{...billingData(scope.profile.id),workspace_name:scope.profile.name}:url.endsWith('/export')?exportData(scope.profile.id):scope.profile);},changed:p=>{changes.push(p);scope.profile={...scope.profile,...p};},notify:m=>notifications.push(m),download:(payload,filename)=>downloads.push({payload,filename})});
 store.getState().present();return{scope,calls,changes,downloads,notifications,store,s:store.getState};
}
const signal=()=>new AbortController().signal;
test('workspace profile rejects wrong identity, blank names, invalid plans and unsafe logo schemes',()=>{
 for(const value of [profile('other'),{...profile(),name:' '},{...profile(),plan:4},{...profile(),logo_url:'javascript:alert(1)'},{...profile(),logo_url:'https://user:password@host/logo'}])assert.throws(()=>parseWorkspaceProfile(value,'workspace-a'));
 assert.equal(parseWorkspaceProfile({...profile(),logo_url:'/files/logo.png'},'workspace-a').logo_url,'/files/logo.png');
});
test('workspace mutations preserve HTTP contracts, encoded scope, cancellation and multipart headers',async()=>{
 const calls=[],request=async(url,init)=>{calls.push({url,...init});return Response.json({...profile('workspace/a'),name:'Canonical name',plan:'team',logo_url:'/logo.png'});},abort=signal();
 await renameWorkspace(request,'workspace/a','  New name  ',abort);await overrideWorkspacePlan(request,'workspace/a','team',abort);await uploadWorkspaceLogo(request,'workspace/a',new File(['png'],'logo.png',{type:'image/png'}),abort);
 assert.equal(calls[0].url,'/v1/workspaces/workspace%2Fa');assert.deepEqual(JSON.parse(calls[0].body),{name:'New name'});assert.equal(calls[1].method,'PATCH');assert.deepEqual(JSON.parse(calls[1].body),{plan:'team'});assert.equal(calls[2].url,'/v1/workspaces/workspace%2Fa/logo');assert.equal(calls[2].headers,undefined);assert.equal(calls[2].body.get('file').name,'logo.png');assert.ok(calls.every(c=>c.signal===abort));
});
test('export checks schema, collection shapes, date and workspace identity and derives a safe filename',async()=>{
 const read=data=>exportWorkspace(async()=>Response.json(data),'workspace-a',signal()),data=exportData();assert.equal(exportFilename(await read(data)),'Workspace-name-export-2030-09-24.json');
 for(const value of [exportData('wrong'),{...data,schema_version:0},{...data,exported_at:'invalid'},{...data,members:{}},{...data,documents:null}])await assert.rejects(read(value));
});
test('invalid logos never upload and oversize/empty files and inactive accounts stay guarded',async()=>{
 const h=harness();await h.s().load();const count=h.calls.length;
 for(const file of [new File(['svg'],'a.svg',{type:'image/svg+xml'}),new File([],'a.png',{type:'image/png'}),new File([new Uint8Array(5*1024*1024+1)],'big.png',{type:'image/png'})]){await h.s().uploadLogo(file,h.s().logoScope());assert.ok(h.s().actionError);}
 assert.equal(h.calls.length,count);h.scope.profile.your_role='viewer';h.s().sync();await h.s().uploadLogo(new File(['png'],'a.png',{type:'image/png'}),h.s().logoScope());assert.equal(h.calls.length,count);
});
test('reads deduplicate, retain name drafts during refresh and revalidate when reentering',async()=>{
 const h=harness();await Promise.all([h.s().load(),h.s().load()]);assert.equal(h.calls.length,1);h.s().editName();h.s().setName('Draft');h.s().present();await h.s().load();assert.equal(h.calls.length,1);await h.s().load(true);assert.equal(h.s().name,'Draft');h.s().leave();h.s().present();await h.s().load();assert.equal(h.calls.length,3);assert.equal(h.s().editingName,false);
});
test('rename validation, cancel, canonical success and retry preserve only confirmed state',async()=>{
 let fail=true;const h=harness((url,init)=>init.method==='PATCH'?Response.json(fail?{}:profile('workspace-a','Canonical'),{status:fail?503:200}):null);await h.s().load();h.s().editName();h.s().setName(' ');await h.s().saveName();assert.equal(h.calls.length,1);h.s().setName('Requested');await h.s().saveName();assert.equal(h.s().name,'Requested');assert.equal(h.s().overview.workspace_name,'Workspace');assert.equal(h.changes.length,0);fail=false;await h.s().saveName();assert.equal(h.changes[0].name,'Canonical');assert.equal(h.s().editingName,false);assert.equal(h.s().overview.workspace_name,'Canonical');
});
test('pending mutation blocks duplicates and late overview cannot overwrite successful rename',async()=>{
 const read=deferred(),write=deferred();let holdRead=false;const h=harness((url,init)=>init.method==='PATCH'?write.promise:holdRead?read.promise:null);await h.s().load();holdRead=true;const refresh=h.s().load(true);h.s().editName();h.s().setName('Name');const first=h.s().saveName();await h.s().saveName();await h.s().exportData();assert.equal(h.calls.filter(c=>c.method==='PATCH').length,1);write.resolve(Response.json(profile('workspace-a','Confirmed')));await first;read.resolve(Response.json(billingData('workspace-a')));await refresh;assert.equal(h.s().overview.workspace_name,'Confirmed');assert.equal(h.downloads.length,0);
});
test('workspace and account switches fence pending mutations, downloads and file-picker results',async()=>{
 for(const change of ['workspace','identity','route']) {
  const wait=deferred();const h=harness((url,init)=>init.method==='POST'?wait.promise:null);await h.s().load();const picker=h.s().logoScope(),pending=h.s().exportData();
  if(change==='workspace')h.scope.profile=profile('workspace-b');else if(change==='identity')h.scope.identity='account-b';else h.scope.route='recents';
  h.s().sync();wait.resolve(Response.json(exportData()));await pending;assert.equal(h.downloads.length,0);assert.equal(h.s().busy,'');const count=h.calls.length;await h.s().uploadLogo(new File(['png'],'a.png',{type:'image/png'}),picker);assert.equal(h.calls.length,count);
 }
});
test('unannounced identity changes while decoding cannot publish private data or downloads',async()=>{
 const wait=deferred();const h=harness((url,init)=>init.method==='POST'?{ok:true,status:200,json:()=>wait.promise}:null);await h.s().load();const pending=h.s().exportData();await new Promise(setImmediate);h.scope.identity='account-b';wait.resolve(exportData());await pending;assert.equal(h.downloads.length,0);assert.equal(h.s().overview,null);assert.equal(h.s().error,'identity');
});
test('plan override disables only on explicit server flag denial; permission loss clears private overview',async()=>{
 for(const disabled of [true,false]) {
  const h=harness((url,init)=>url.endsWith('/plan')?Response.json({message:disabled?'plan override disabled — set DEV_ALLOW_PLAN_OVERRIDE=true':'forbidden'},{status:403}):null);await h.s().load();await h.s().setPlan('team');assert.equal(h.s().overrideEnabled,!disabled);assert.equal(h.s().overview===null,!disabled);assert.equal(h.changes.length,0);
 }
});
test('ordinary reads have retry and denial states instead of permanent loading; denied mutations cannot publish',async()=>{
 let status=503;const h=harness(()=>Response.json({}, {status}));await h.s().load();assert.equal(h.s().error,'failed');assert.equal(h.s().loading,false);status=403;await h.s().load(true);assert.equal(h.s().error,'no_access');assert.equal(h.s().loading,false);
});
test('workspace logo works outside Settings and confirms profile before notifying other surfaces',async()=>{
 const h=harness((url,init)=>url.endsWith('/logo')?Response.json({...profile(),logo_url:'/new.png'}):null);h.s().leave();h.scope.route='admin/dashboard';h.s().sync();await h.s().uploadLogo(new File(['png'],'a.png',{type:'image/png'}),h.s().logoScope());assert.equal(h.changes[0].logo_url,'/new.png');assert.equal(h.s().active,false);assert.equal(h.s().busy,'');assert.deepEqual(h.notifications,['Team avatar updated']);
});

test('leaving and returning to the same workspace does not revive an earlier file chooser',async()=>{
 const h=harness();await h.s().load();const picker=h.s().logoScope(),count=h.calls.length;h.s().leave();h.scope.route='recents';h.s().sync();h.scope.route='admin/settings';h.s().present();await h.s().uploadLogo(new File(['png'],'a.png',{type:'image/png'}),picker);assert.equal(h.calls.length,count);
});
