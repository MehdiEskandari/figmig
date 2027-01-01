import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { registryPackage, registryPlugin } from '../../scripts/files-react-registry-checks.mjs';
const {outputFiles}=await build({stdin:{contents:"export * from './src/features/workspace-registry/store'; export * from './src/features/workspace-registry/api';",resolveDir:fileURLToPath(new URL('.',import.meta.url))},bundle:true,write:false,platform:'node',format:'esm'});
const {createRegistryStore,manifestUrl,pluginHostUrl,fetchRegistryPackages,fetchRegistryPlugins,installRegistryPlugin,updateRegistryPlugin}=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const tick=()=>new Promise(setImmediate),deferred=()=>{let resolve;const promise=new Promise(done=>{resolve=done;});return{promise,resolve};};
function harness(respond) {
  const scope={id:'workspace-a',role:'owner',identity:'account-a'},calls=[],notifications=[],confirmation={answer:true,cancelled:0};
  const store=createRegistryStore({workspace:()=>({id:scope.id,role:scope.role}),identity:()=>scope.identity,notify:message=>notifications.push(message),confirmRemove:async()=>confirmation.answer,cancelConfirmation:()=>confirmation.cancelled++,request:async(url,init)=>{calls.push({url,...init});if(respond)return respond(url,init);const body=init.body?JSON.parse(init.body):{};if(init.method==='POST')return Response.json({...registryPlugin('installed'),...body});if(init.method==='PATCH')return Response.json({...registryPlugin(decodeURIComponent(url.split('/').at(-1))),...body});if(init.method==='DELETE')return new Response(null,{status:204});return Response.json(url.endsWith('/npm-packages')?{packages:[registryPackage()]}:{plugins:[registryPlugin()]});}});
  store.getState().present();return{store,scope,calls,notifications,confirmation};
}
test('registry URLs allow HTTP development hosts and HTTPS, reject executable/credential URLs, and encode host navigation',()=>{
  assert.equal(manifestUrl(' https://plugins.test/a.json '),'https://plugins.test/a.json');assert.equal(manifestUrl('http://localhost:9000/p.json'),'http://localhost:9000/p.json');
  for(const url of ['','/relative','javascript:alert(1)','https://user:password@plugins.test/a'])assert.throws(()=>manifestUrl(url));
  assert.equal(pluginHostUrl('javascript:alert(1)'),null);assert.equal(pluginHostUrl('https://plugins.test/a?x=1&y=2'),'/plugins/?manifest=https%3A%2F%2Fplugins.test%2Fa%3Fx%3D1%26y%3D2');
});
test('registry reads reject duplicate IDs, malformed dates and nonboolean enabled values, retaining safe text metadata',async()=>{
  const signal=new AbortController().signal,pkg=registryPackage(),plugin=registryPlugin();
  for(const packages of [[pkg,pkg],[{...pkg,updated_at:'bad'}]])await assert.rejects(fetchRegistryPackages(async()=>Response.json({packages}),'a',signal));
  for(const plugins of [[plugin,plugin],[{...plugin,enabled:'false'}],[{...plugin,id:''}]])await assert.rejects(fetchRegistryPlugins(async()=>Response.json({plugins}),'a',signal));
  const result=await fetchRegistryPlugins(async()=>Response.json({plugins:[{...plugin,name:'<script>x</script>',manifest_url:'javascript:alert(1)'}]}),'a',signal);assert.equal(result[0].name,'<script>x</script>');assert.equal(pluginHostUrl(result[0].manifest_url),null);
});
test('install/update use JSON, encoded identifiers and confirmed response identities',async()=>{
  const calls=[],signal=new AbortController().signal;
  const request=async(url,init)=>{calls.push({url,...init});return Response.json({...registryPlugin('plugin/a'),...JSON.parse(init.body)});};
  await installRegistryPlugin(request,'workspace/a','https://plugins.test/p.json',signal);assert.equal(calls[0].url,'/v1/workspaces/workspace%2Fa/plugins');assert.equal(calls[0].headers['Content-Type'],'application/json');assert.deepEqual(JSON.parse(calls[0].body),{name:'Pending…',manifest_url:'https://plugins.test/p.json',version:'0.0.0',permissions:[]});
  await updateRegistryPlugin(request,'workspace/a','plugin/a',false,signal);assert.equal(calls[1].url,'/v1/workspaces/workspace%2Fa/plugins/plugin%2Fa');
  await assert.rejects(updateRegistryPlugin(async()=>Response.json(registryPlugin('other')),'a','plugin/a',false,signal));await assert.rejects(installRegistryPlugin(async()=>Response.json(registryPlugin()),'a','https://different.test/p',signal));
});
test('independent registry resources cache, deduplicate refresh and retain install drafts',async()=>{
  const h=harness(),s=h.store.getState;s().load();s().load();await tick();assert.equal(h.calls.length,2);s().setDraft('https://draft.test/p');s().refresh();s().refresh();await tick();assert.equal(h.calls.length,4);assert.equal(s().draft,'https://draft.test/p');s().leave();s().present();s().load();await tick();assert.equal(h.calls.length,4);assert.equal(s().draft,'');
});
test('failed and denied reads are distinct from empty lists and have independent retry paths',async()=>{
  let fail=true;const h=harness(url=>url.endsWith('/plugins')?Response.json({plugins:[]}):fail?Response.json({}, {status:503}):Response.json({packages:[]})),s=h.store.getState;s().load();await tick();assert.equal(s().packages.error,'failed');assert.equal(s().packages.data,null);assert.deepEqual(s().plugins.data,[]);fail=false;await s().loadPackages(true);assert.deepEqual(s().packages.data,[]);
  const denied=harness(()=>Response.json({}, {status:403}));denied.store.getState().load();await tick();assert.equal(denied.store.getState().plugins.error,'no_access');assert.equal(denied.store.getState().plugins.loading,false);
});
test('install failure retains its draft, retry deduplicates and publishes only the canonical record',async()=>{
  let fail=true;const gate=deferred(),h=harness((url,init)=>init.method==='GET'?Response.json({plugins:[]}):fail?Response.json({message:'Try later'}, {status:503}):gate.promise),s=h.store.getState;await s().loadPlugins();s().setDraft('https://plugins.test/new.json');await s().install();assert.equal(s().draft,'https://plugins.test/new.json');assert.equal(s().mutationError,'Try later');fail=false;
  const pending=s().install();await s().install();s().setDraft('ignored');assert.equal(h.calls.filter(row=>row.method==='POST').length,2);gate.resolve(Response.json({...registryPlugin('new'),manifest_url:'https://plugins.test/new.json'}));await pending;assert.equal(s().draft,'');assert.equal(s().plugins.data[0].id,'new');assert.deepEqual(h.notifications,['Plugin installed']);
});
test('toggle keeps the confirmed value through failure and pending writes and prevents parallel mutations',async()=>{
  const gate=deferred();let fail=true;const h=harness((url,init)=>init.method==='GET'?Response.json({plugins:[registryPlugin()]}):fail?Response.json({}, {status:503}):gate.promise),s=h.store.getState;await s().loadPlugins();await s().toggle('plugin-a',false);assert.equal(s().plugins.data[0].enabled,true);fail=false;
  const pending=s().toggle('plugin-a',false);await s().remove('plugin-a');assert.equal(h.calls.length,3);assert.equal(s().plugins.data[0].enabled,true);gate.resolve(Response.json({...registryPlugin(),enabled:false}));await pending;assert.equal(s().plugins.data[0].enabled,false);assert.equal(s().mutation,'');
});
test('removal respects confirmation, failed retries and an already-deleted 404 response',async()=>{
  let status=503;const h=harness((url,init)=>init.method==='GET'?Response.json({plugins:[registryPlugin()]}):Response.json({}, {status})),s=h.store.getState;await s().loadPlugins();h.confirmation.answer=false;await s().remove('plugin-a');assert.equal(h.calls.length,1);h.confirmation.answer=true;await s().remove('plugin-a');assert.equal(s().plugins.data.length,1);status=404;await s().remove('plugin-a');assert.deepEqual(s().plugins.data,[]);assert.deepEqual(h.notifications,['Plugin uninstalled']);
});
test('workspace replacement and account changes fence delayed reads without clearing the new load',async()=>{
  const first=deferred(),second=deferred(),h=harness(url=>url.includes('workspace-a')?first.promise:second.promise),s=h.store.getState;const a=s().loadPlugins();h.scope.id='workspace-b';s().present();const b=s().loadPlugins();first.resolve(Response.json({plugins:[registryPlugin('secret')]}));await a;assert.equal(s().plugins.loading,true);second.resolve(Response.json({plugins:[registryPlugin('current')]}));await b;assert.equal(s().plugins.data[0].id,'current');
  const gate=deferred(),other=harness(()=>gate.promise),state=other.store.getState;const pending=state().loadPlugins();other.scope.identity='another';gate.resolve(Response.json({plugins:[registryPlugin('private')]}));await pending;assert.equal(state().plugins.data,null);assert.equal(state().plugins.error,'identity');
});
test('leaving a pending write invalidates reusable plugin cache and rejects late results or notifications',async()=>{
  const gate=deferred(),h=harness((url,init)=>init.method==='GET'?Response.json({plugins:[registryPlugin()]}):gate.promise),s=h.store.getState;await s().loadPlugins();const pending=s().toggle('plugin-a',false);s().leave();gate.resolve(Response.json({...registryPlugin(),enabled:false}));await pending;assert.equal(s().plugins.data,null);assert.deepEqual(h.notifications,[]);s().present();await s().loadPlugins();assert.equal(h.calls.length,3);
});
test('leaving or losing privileges while confirmation is pending never deletes from another scope',async()=>{
  for(const mode of ['leave','workspace','account','role']){
    const gate=deferred(),h=harness(),s=h.store.getState;await s().loadPlugins();h.confirmation.answer=gate.promise;const pending=s().remove('plugin-a');if(mode==='leave')s().leave();else if(mode==='workspace')h.scope.id='b';else if(mode==='account')h.scope.identity='b';else h.scope.role='viewer';gate.resolve(true);await pending;assert.equal(h.calls.length,1);if(mode==='leave')assert.equal(h.confirmation.cancelled,1);
  }
});
test('viewers can read plugins but cannot install, toggle or remove them',async()=>{
  const h=harness(),s=h.store.getState;h.scope.role='viewer';s().present();await s().loadPlugins();s().setDraft('https://plugins.test/x');await s().install();await s().toggle('plugin-a',false);await s().remove('plugin-a');assert.equal(h.calls.length,1);
});


test('retiring the account or workspace while a read is pending shows a terminal identity state', async () => {
  for (const missing of ['id', 'identity']) {
    const gate = deferred(); let first = true;
    const h = harness(url => { if (first) { first = false; return gate.promise; } return Response.json({ plugins: [registryPlugin()] }); });
    const pending = h.store.getState().loadPlugins();
    h.scope[missing] = ''; h.store.getState().present(); h.store.getState().present();
    await h.store.getState().loadPlugins();
    assert.equal(h.calls.length, 1); assert.equal(h.calls[0].signal.aborted, true);
    for (const resource of [h.store.getState().packages, h.store.getState().plugins]) { assert.equal(resource.error, 'identity'); assert.equal(resource.loading, false); }
    gate.resolve(Response.json({ plugins: [registryPlugin()] })); await pending;
    assert.equal(h.store.getState().plugins.data, null);
    for (const resource of [h.store.getState().packages, h.store.getState().plugins]) assert.equal(resource.error, 'identity');
    h.scope.id = 'workspace-a'; h.scope.identity = 'account-a'; h.store.getState().present();
    await h.store.getState().loadPlugins();
    await new Promise(setImmediate);
    assert.equal(h.calls.length, 2);
  }
});
