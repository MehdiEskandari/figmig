import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const {outputFiles}=await build({stdin:{contents:"export * from './src/features/file-order/store';export * from './src/features/file-metadata/store';",resolveDir:fileURLToPath(new URL('.',import.meta.url))},bundle:true,write:false,platform:'node',format:'esm'});
const {createFileOrderStore,createFileMetadataStore}=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const deferred=()=>{let resolve;const promise=new Promise(done=>resolve=done);return{promise,resolve};};
function harness(respond){
 const scope={identity:'account',workspaceId:'selected',view:'recents',enabled:true},rows=['a','b','c'].map(id=>({id,workspaceId:'actual',role:'owner',workspaceRole:'editor',trashed:false,title:id,tags:[]})),calls=[],commits=[],messages=[];
 const request=async(url,init)=>{calls.push({url,...init});return respond?respond(url,init):new Response(null,{status:204});};
 const metadata=createFileMetadataStore({scope:()=>scope,file:id=>rows.find(row=>row.id===id)||null,starred:()=>false,request,promptTag:async()=>null,confirmRemoveTag:async()=>false,cancelDialog(){},commit(){},changed(){},notify(){},focus(){}});
 const store=createFileOrderStore({scope:()=>scope,files:()=>rows,busy:id=>metadata.getState().statuses[id]?.busy||false,reserve:(ids,options)=>metadata.getState().reserve(ids,options),request,
 committed:(ids,workspaces)=>{metadata.getState().invalidateReads();commits.push({ids,workspaces});},notify:message=>messages.push(message)});
 return{s:store.getState,m:metadata.getState,scope,rows,calls,commits,messages};
}
test('reorder computes before/after positions and sends each ID once with descending signed-integer ranks',async()=>{
 const h=harness();h.s().start('a');h.s().over('b');assert.equal(h.s().targetId,'b');const read=h.m().captureRead();assert.equal(await h.s().drop('b',true),true);
 assert.deepEqual(JSON.parse(h.calls[0].body),{orders:[{document_id:'b',sort_order:300},{document_id:'a',sort_order:200},{document_id:'c',sort_order:100}]});assert.deepEqual(h.s().order,['b','a','c']);assert.equal(h.s().sourceId,'');assert.equal(h.m().acceptsRead(read),false);assert.deepEqual(h.commits[0].workspaces,['actual']);
 h.s().start('c');await h.s().drop('b',false);assert.deepEqual(h.s().order,['c','b','a']);
});
test('reorder confirms before changing presentation and errors preserve concurrent record edits',async()=>{
 const gate=deferred(),h=harness(()=>gate.promise);h.s().start('a');const pending=h.s().drop('b',true);assert.equal(h.s().busy,true);assert.deepEqual(h.s().order,[]);h.rows[2].title='Realtime edit';h.rows[0].tags.push('new');
 gate.resolve(new Response(null,{status:503}));await pending;assert.equal(h.commits.length,0);assert.equal(h.rows[2].title,'Realtime edit');assert.deepEqual(h.rows[0].tags,['new']);assert.deepEqual(h.s().order,[]);assert.equal(h.s().busy,false);
});
test('every workspace must allow editing, and unknown, trashed, duplicate, oversized and viewer sources cannot drag',()=>{
 for(const change of [h=>h.scope.enabled=false,h=>h.rows[1].workspaceRole='viewer',h=>h.rows[0].role='viewer',h=>h.rows[2].trashed=true,h=>h.rows.push({...h.rows[0]}),h=>{h.rows.length=0;for(let i=0;i<201;i++)h.rows.push({id:String(i),workspaceId:'w',workspaceRole:'owner',role:'owner',trashed:false});}]){const h=harness();change(h);assert.equal(h.s().start('a'),false);assert.equal(h.calls.length,0);}
 const h=harness();assert.equal(h.s().start('unknown'),false);
});
test('reorder and metadata writes share all-file locks and repeated drops cannot duplicate a request',async()=>{
 const gate=deferred(),h=harness(()=>gate.promise);h.s().start('a');const pending=h.s().drop('b',true);assert.equal(await h.m().execute('star','c'),false);assert.equal(h.s().start('c'),false);assert.equal(await h.s().drop('a',false),false);assert.equal(h.calls.length,1);gate.resolve(new Response(null,{status:204}));await pending;assert.equal(h.m().statuses.c.busy,false);
});
test('scope replacement cancels the order request, clears transient drag state and fences late success',async()=>{
 for(const field of ['identity','workspaceId','view']){const gate=deferred(),h=harness(()=>gate.promise);h.s().start('a');const pending=h.s().drop('b',true);h.scope[field]='new';h.s().sync();gate.resolve(new Response(null,{status:204}));await pending;assert.equal(h.calls[0].signal.aborted,true);assert.equal(h.commits.length,0);assert.equal(h.s().busy,false);assert.deepEqual(h.s().order,[]);}
});
test('changed permissions, membership or records abort the entire reserved order batch',async()=>{
 for(const change of [h=>h.rows[1].workspaceRole='viewer',h=>h.rows[1].role='viewer',h=>h.rows.pop()]){const gate=deferred(),h=harness(()=>gate.promise);h.s().start('a');const pending=h.s().drop('b',true);change(h);h.m().sync();gate.resolve(new Response(null,{status:204}));await pending;assert.equal(h.commits.length,0);assert.equal(h.s().busy,false);assert.equal(h.calls[0].signal.aborted,true);}
});
test('invalid targets and drag-end clear highlights without transport, and filters clear manual presentation order',async()=>{
 const h=harness();h.s().start('a');h.s().over('b');h.s().leave('b');assert.equal(h.s().targetId,'');h.s().end();assert.equal(await h.s().drop('b',true),false);h.s().start('a');await h.s().drop('a',true);assert.equal(h.calls.length,0);
 h.s().start('a');await h.s().drop('b',true);h.scope.view='alphabetical';h.s().sync();assert.deepEqual(h.s().order,[]);
});

test('ordinary loading refresh keeps the confirmed scoped order while disabling new drags',async()=>{
 const h=harness();h.s().start('a');await h.s().drop('b',true);h.scope.enabled=false;h.s().sync();assert.deepEqual(h.s().order,['b','a','c']);assert.equal(h.s().canDrag('a'),false);h.scope.enabled=true;h.s().sync();assert.deepEqual(h.s().order,['b','a','c']);
});
