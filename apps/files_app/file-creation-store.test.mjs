import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const {outputFiles}=await build({stdin:{contents:"export * from './src/features/file-creation/store';export * from './src/features/file-creation/api';",resolveDir:fileURLToPath(new URL('.',import.meta.url))},bundle:true,write:false,platform:'node',format:'esm'});
const {createFileCreationStore,convertedFile,createFile}=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const deferred=()=>{let resolve;const promise=new Promise(done=>resolve=done);return{promise,resolve};};
const tick=()=>new Promise(setImmediate),job='a'.repeat(32),base='https://converter.example.test';
const conversion={jobId:job,manifestUrl:`${base}/jobs/${job}/manifest.json`,thumbnailUrl:`${base}/jobs/${job}/assets/thumbnail.png`};
const file=()=>new File(['fixture'],'Design.fig',{type:'application/octet-stream'});
function harness(overrides={}){
 const scope={identity:'account',workspaceId:'workspace',route:'recents',view:'recent',role:'editor',workspaceName:'Studio'},calls=[],uploads=[],tokens=[],created=[],gates=[],messages=[],progress=[],intervals=new Set();let expired=0,cancelledWorkspace=0,session=0,time=1000;
 const h={scope,calls,uploads,tokens,created,gates,messages,progress,intervals,expired:()=>expired,cancelledWorkspace:()=>cancelledWorkspace,session:()=>session,advance(ms){time+=ms;for(const fn of intervals)fn();}};
 const host={scope:()=>({...scope}),converterBase:()=>base,request:async(url,init)=>{calls.push({url,...init});if(overrides.request)return overrides.request(url,init,h);if(url.endsWith('/claim'))return new Response(null,{status:204});const body=JSON.parse(init.body);return Response.json({id:'canonical-file',name:'Canonical name',workspace_id:body.workspace_id,project_id:null,...(body.manifest_url?{manifest_url:body.manifest_url}:{})});},
 upload:async(url,form,options)=>{uploads.push({url,form,options});if(overrides.upload)return overrides.upload(url,form,options,h);options.onProgress(40);options.onUploadComplete();return Response.json(conversion);},
 token:async refresh=>{tokens.push(refresh);return overrides.token?overrides.token(refresh,h):refresh?'renewed':'initial';},expired:()=>expired++,ensureAssetSession:async()=>{session++;if(overrides.session)return overrides.session(h);},
 createWorkspace:async()=>overrides.workspace?overrides.workspace(h):null,cancelWorkspace:()=>cancelledWorkspace++,gate:(...args)=>gates.push(args),created:doc=>created.push(doc),progress:(...args)=>progress.push(args),notify:message=>messages.push(message)};
 const store=createFileCreationStore(host,{now:()=>time,setInterval:fn=>{intervals.add(fn);return fn;},clearInterval:fn=>intervals.delete(fn)});h.s=store.getState;return h;
}
test('creation API checks canonical workspace, name, ID and empty project while sending the draft flag explicitly',async()=>{
 let call;const signal=new AbortController().signal;
 const doc=await createFile(async(url,init)=>{call={url,...init};return Response.json({id:'canonical',workspace_id:'w',name:'Server name',project_id:null});},'w',true,signal);
 assert.deepEqual(doc,{id:'canonical',workspaceId:'w',name:'Server name'});assert.deepEqual(JSON.parse(call.body),{workspace_id:'w',name:'Untitled',draft:true});assert.equal(call.signal,signal);
 for(const patch of [{id:''},{id:'../../wrong'},{workspace_id:'other'},{name:' '},{project_id:'unrequested'},{deleted_at:'yesterday'}])await assert.rejects(createFile(async()=>Response.json({id:'good',workspace_id:'w',name:'Name',project_id:null,...patch}),'w',false,signal));
});
test('converter URLs are bounded to the returned job and configured converter origin',()=>{
 assert.deepEqual(convertedFile(conversion,base),conversion);
 assert.equal(convertedFile({...conversion,manifestUrl:`/jobs/${job}/manifest.json`},base).manifestUrl,conversion.manifestUrl);
 for(const patch of [{jobId:'wrong'},{manifestUrl:'javascript:alert(1)'},{manifestUrl:`https://other.test/jobs/${job}/manifest.json`},{manifestUrl:conversion.manifestUrl+'?token=secret'},{manifestUrl:`${base}/jobs/${'b'.repeat(32)}/manifest.json`},{thumbnailUrl:`${base}/jobs/${job}/assets/%2e%2e/manifest.json`},{thumbnailUrl:`${base}/jobs/${job}/assets/%2Fescape`}])assert.throws(()=>convertedFile({...conversion,...patch},base));
});
test('New Design serializes pending submissions and publishes only a confirmed canonical result',async()=>{
 const gate=deferred(),h=harness({request:()=>gate.promise});const pending=h.s().create();await h.s().create();await h.s().importFile(file());assert.equal(h.calls.length,1);assert.equal(h.uploads.length,0);assert.equal(h.created.length,0);
 gate.resolve(Response.json({id:'one',workspace_id:'workspace',name:'Canonical',project_id:null}));await pending;assert.equal(h.created[0].id,'one');assert.equal(h.s().kind,null);
});
test('viewer creation uses the role gate outside Drafts and preserves the Drafts exemption',async()=>{
 const h=harness();h.scope.role='viewer';await h.s().create();assert.equal(h.calls.length,0);assert.equal(h.gates[0][0],'role');h.scope.route='drafts';await h.s().create();assert.equal(JSON.parse(h.calls[0].body).draft,true);assert.equal(h.created.length,1);
});
test('server quota and permission gates preserve their initiating scope and generic errors allow retry',async()=>{
 for(const status of [402,403]){const h=harness({request:()=>Response.json({},{status})});await h.s().create();assert.equal(h.gates[0][0],status===402?'quota':'role');assert.equal(h.gates[0][1].workspaceId,'workspace');assert.equal(h.created.length,0);}
 let failed=true;const h=harness({request:()=>failed?Response.json({message:'Offline'},{status:503}):Response.json({id:'retry',workspace_id:'workspace',name:'Name',project_id:null})});await h.s().create();assert.equal(h.s().kind,null);assert.match(h.s().error,/Offline/);failed=false;await h.s().create();assert.equal(h.created.length,1);
});
test('first-workspace handoff adopts only the confirmed selected workspace and keeps duplicate clicks inert',async()=>{
 const gate=deferred();let prompts=0;const h=harness({workspace:()=>{prompts++;return gate.promise;}});h.scope.workspaceId='';h.scope.role='';h.scope.route='drafts';const pending=h.s().create();await h.s().create();assert.equal(prompts,1);
 h.scope.workspaceId='new-workspace';h.scope.role='owner';h.s().sync();gate.resolve({id:'new-workspace'});await pending;assert.equal(JSON.parse(h.calls[0].body).workspace_id,'new-workspace');assert.equal(h.created[0].workspaceId,'new-workspace');
 const other=harness({workspace:async()=>({id:'not-selected'})});other.scope.workspaceId='';await other.s().create();assert.equal(other.calls.length,0);
});
test('first-workspace cancellation and identity replacement cannot start file creation',async()=>{
 const cancelled=harness();cancelled.scope.workspaceId='';await cancelled.s().create();assert.equal(cancelled.calls.length,0);assert.equal(cancelled.s().kind,null);
 const gate=deferred(),h=harness({workspace:()=>gate.promise});h.scope.workspaceId='';const pending=h.s().create();h.scope.identity='new-account';h.s().sync();gate.resolve({id:'created-late'});await pending;assert.equal(h.cancelledWorkspace(),1);assert.equal(h.calls.length,0);
});
test('identity, route, filter, role and workspace replacement fence decoded creation responses',async()=>{
 for(const field of ['identity','route','view','role','workspaceId']){const gate=deferred(),h=harness({request:()=>({ok:true,json:()=>gate.promise})});const pending=h.s().create();await tick();h.scope[field]='changed';h.s().sync();gate.resolve({id:'late',workspace_id:'workspace',name:'Late',project_id:null});await pending;assert.equal(h.calls[0].signal.aborted,true);assert.equal(h.created.length,0);assert.equal(h.s().kind,null);}
});
test('import stages upload, processing, claim, cookie and draft creation before navigation',async()=>{
 const gate=deferred(),h=harness({upload:async(url,form,options)=>{options.onProgress(71.6);options.onUploadComplete();return gate.promise;}});const pending=h.s().importFile(file());await tick();assert.equal(h.s().progress.stage,'processing');h.advance(65000);assert.equal(h.s().progress.elapsedMs,65000);assert.equal(h.calls.length,0);
 gate.resolve(Response.json(conversion));await pending;assert.deepEqual(h.calls.map(row=>row.url),['/v1/auth/job-assets/claim','/v1/documents/import']);assert.equal(h.session(),1);assert.equal(JSON.parse(h.calls[0].body).job_id,job);assert.deepEqual(JSON.parse(h.calls[1].body),{workspace_id:'workspace',name:'Design',draft:true,manifest_url:conversion.manifestUrl,thumbnail_url:conversion.thumbnailUrl});assert.equal(h.created.length,1);assert.equal(h.intervals.size,0);assert.equal(h.s().kind,null);
});
test('converter 401 retries once with the renewed token and repeated 401 expires only the current account',async()=>{
 const h=harness({upload:(url,form,options,state)=>state.uploads.length===1?new Response(null,{status:401}):Response.json(conversion)});await h.s().importFile(file());assert.deepEqual(h.tokens,[false,true]);assert.deepEqual(h.uploads.map(row=>row.options.accessToken),['initial','renewed']);assert.equal(h.created.length,1);
 const denied=harness({upload:()=>new Response(null,{status:401})});await denied.s().importFile(file());assert.equal(denied.uploads.length,2);assert.equal(denied.expired(),1);assert.equal(denied.calls.length,0);
});
test('invalid converter metadata and claim/session failures prevent document creation',async()=>{
 for(const phase of ['conversion','claim']){const h=harness({upload:()=>Response.json(phase==='conversion'?{...conversion,jobId:'bad'}:conversion),request:()=>new Response(null,{status:403}),session:()=>{throw new Error('Cookie failed');}});
 await h.s().importFile(file());assert.equal(h.calls.some(row=>row.url==='/v1/documents/import'),false);assert.equal(h.created.length,0);assert.equal(h.s().kind,null);assert.equal(h.intervals.size,0);}
 const session=harness({session:()=>{throw new Error('Cookie failed');}});await session.s().importFile(file());assert.equal(session.calls.length,1);assert.match(session.s().error,/Cookie failed/);
});
test('cancel retires every import stage and permits a replacement without a late completion changing it',async()=>{
 for(const stage of ['upload','claim','session','document']){
  const gate=deferred(),h=harness({upload:()=>stage==='upload'?gate.promise:Response.json(conversion),request:(url,init)=>url.endsWith('/claim')?stage==='claim'?gate.promise:new Response(null,{status:204}):gate.promise,session:()=>stage==='session'?gate.promise:Promise.resolve()});
  const pending=h.s().importFile(file());await tick();h.s().cancel();assert.equal(h.s().kind,null);assert.equal(h.intervals.size,0);
  gate.resolve(stage==='upload'?Response.json(conversion):stage==='session'?true:stage==='claim'?new Response(null,{status:204}):Response.json({id:'late',workspace_id:'workspace',project_id:null,name:'Late',manifest_url:conversion.manifestUrl}));await pending;assert.equal(h.created.length,0);assert.match(h.messages[0],/cancelled/);
 }
});
test('import scope replacement aborts transport and suppresses later claim, cookie and navigation effects',async()=>{
 for(const field of ['identity','workspaceId','route','view','role']){const gate=deferred(),h=harness({upload:()=>gate.promise});const pending=h.s().importFile(file());await tick();h.scope[field]='replacement';h.s().sync();assert.equal(h.uploads[0].options.signal.aborted,true);gate.resolve(Response.json(conversion));await pending;assert.equal(h.calls.length,0);assert.equal(h.created.length,0);assert.equal(h.messages.length,0);}
});
test('late token refresh cannot expire or upload on behalf of a replacement account',async()=>{
 const gate=deferred(),h=harness({token:()=>gate.promise});const pending=h.s().importFile(file());h.scope.identity='new';h.s().sync();gate.resolve(null);await pending;assert.equal(h.uploads.length,0);assert.equal(h.expired(),0);assert.equal(h.created.length,0);
});
test('a stale cancelled import cannot clear the busy state of a new request',async()=>{
 const old=deferred(),next=deferred(),h=harness({upload:(url,form,options,state)=>state.uploads.length===1?old.promise:next.promise});const first=h.s().importFile(file());await tick();h.s().cancel();const second=h.s().importFile(file());await tick();old.resolve(Response.json(conversion));await first;assert.equal(h.s().kind,'import');assert.equal(h.uploads[1].options.signal.aborted,false);next.resolve(Response.json(conversion));await second;assert.equal(h.created.length,1);
});
