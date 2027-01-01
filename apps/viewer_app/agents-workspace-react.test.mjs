import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
import {createAgentsWorkspaceReactAdapter} from './viewer-app/agents-workspace-react-adapter.js';
import {makePrototypeDocument} from './viewer-app/make-workspace-controller.js';
const {outputFiles}=await build({stdin:{contents:"export * from './src/features/agents-workspace/store';export * from './src/features/agents-workspace/policy';export {AgentsWorkspaceSidebar} from './src/components/organisms/AgentsWorkspaceSidebar';export {AgentSetupDialog} from './src/components/organisms/AgentSetupDialog';export {AgentsWorkspaceMake} from './src/components/organisms/AgentsWorkspaceMake';export {createElement} from 'react';export {renderToStaticMarkup} from 'react-dom/server';",resolveDir:fileURLToPath(new URL('.',import.meta.url))},bundle:true,write:false,platform:'node',format:'esm',jsx:'automatic',banner:{js:`import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});`}});
const {createAgentsWorkspaceStore,agentsWorkspaceStore,setupTabForKey,makeAssistantReply,AgentsWorkspaceSidebar,AgentSetupDialog,AgentsWorkspaceMake,createElement,renderToStaticMarkup}=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
function harness(store=createAgentsWorkspaceStore()){
  const context={scopeKey:'actor:document:branch',pageId:'page-a',available:true,sidebarActive:true,editable:true},calls=[];
  const snapshot={connected:false,contextLabel:'Frame <name>',threads:[],preferences:{mode:'standard',model:'sol',effort:'medium',method:'adaptive'},options:{mode:[{id:'standard',label:'Standard',description:'Slower',note:'Native note'},{id:'instant',label:'Professional & Fast',description:'Direct'}],model:[{id:'sol',label:'Sol',description:'Model'}],effort:[{id:'medium',label:'Medium',description:'Balanced'}],method:[{id:'adaptive',label:'Adaptive',description:'Infer'}]}};
  const source={nodeId:'node',name:'<unsafe>',nodeType:'FRAME',version:'v1',privateRecord:{secret:true}};
  let operation;
  const engine={context:()=>context,snapshot(){calls.push('snapshot');return snapshot;},setPreference(key,value){snapshot.preferences[key]=value;calls.push(['preference',key,value]);return true;},requestConnection:()=>false,
    async runPrompt(request,scope,handlers){operation=handlers;calls.push(['prompt',request,scope]);},async dictate(){return 'Transcript';},async checkSetupStatus(){},openAgents(){context.sidebarActive=true;return true;},makeSource:()=>source,generateMake(value,prompt){calls.push(['make',value.nodeId,prompt]);return makePrototypeDocument({name:value.name,svgMarkup:'<svg/>',prompt});},async copyText(value){calls.push(['copy',value]);return true;},hint:value=>calls.push(['hint',value]),focusCanvas:()=>calls.push('canvas')};
  store.getState().connect(engine);return {store,state:()=>store.getState(),engine,context,snapshot,source,calls,operation:()=>operation};
}

test('inactive publication reads only context and scope replacement retires all UI owners before a command',()=>{
  const h=harness();h.context.sidebarActive=false;const count=h.calls.length;h.state().publish();h.state().publish();assert.equal(h.calls.length,count);
  h.context.sidebarActive=true;h.state().newChat();h.state().setDraft('draft');h.state().openMake(h.source);h.context.scopeKey='replacement';h.state().publish();assert.equal(h.state().draft,'');assert.equal(h.state().make,null);assert.equal(h.state().view,'chats');
});
test('chat metadata and method options are detached and literal, with no source policy or record aliases',()=>{
  const h=harness();h.snapshot.threads.push({id:'chat',title:'<script>',updatedAt:1,privateNode:{},messages:[{id:'msg',role:'user',text:'<b>literal</b>',createdAt:1}]});h.snapshot.options.method[0].privateResearch=['not UI'];h.state().publish();const copied=h.state().snapshot;
  h.snapshot.threads[0].messages[0].text='changed';assert.equal(copied.threads[0].messages[0].text,'<b>literal</b>');assert.equal('privateNode' in copied.threads[0],false);assert.equal('privateResearch' in copied.options.method[0],false);assert.ok(Object.isFrozen(copied.threads[0].messages));
});
test('settings validate the actual native inventory, preserve preferences and close only the corresponding menus',()=>{
  const h=harness();h.state().toggleMenu('settings');h.state().toggleSection('model');h.state().choosePreference('model','constructor');assert.equal(h.calls.some(Array.isArray),false);
  h.state().choosePreference('mode','instant');assert.equal(h.state().snapshot.preferences.mode,'instant');assert.equal(h.state().menu,'none');assert.equal(h.state().focus.target,'draft');
  h.state().toggleMenu('context');h.state().toggleMenu('settings');assert.equal(h.state().menu,'settings');h.state().closeMenus(true);assert.equal(h.state().settingsSection,'');assert.equal(h.state().focus.target,'draft');
});
test('one submit captures immutable preferences and prevents duplicate Enter/click requests',async()=>{
  const h=harness(),wait=deferred();h.engine.runPrompt=(request,scope,operation)=>{h.calls.push(['prompt',request,scope]);h.engine.operation=operation;return wait.promise;};h.state().newChat();h.state().setDraft('  Design this  ');const pending=h.state().submit();await h.state().submit();
  assert.equal(h.calls.filter(item=>Array.isArray(item)&&item[0]==='prompt').length,1);assert.equal(h.state().draft,'');assert.equal(h.state().sending,true);
  h.snapshot.preferences.model='new';assert.equal(h.calls.find(item=>Array.isArray(item)&&item[0]==='prompt')[1].preferences.model,'sol');h.engine.operation.onStatus('Checking');assert.equal(h.state().sendingStatus,'Checking');
  h.snapshot.threads.push({id:'created',title:'Design this',updatedAt:1,messages:[]});h.engine.operation.onThread('created');h.engine.operation.publish();assert.equal(h.state().activeThreadId,'created');wait.resolve();await pending;assert.equal(h.state().sending,false);
});
test('held prompt callbacks and finally cannot modify a new scope or a new request after ABA',async()=>{
  const h=harness(),first=deferred(),second=deferred(),operations=[];
  h.engine.runPrompt=(request,scope,operation)=>{operations.push(operation);return operations.length===1?first.promise:second.promise;};
  h.state().newChat();h.state().setDraft('old');const old=h.state().submit();h.context.pageId='b';h.state().publish();h.context.pageId='page-a';h.state().publish();h.state().newChat();h.state().setDraft('new');const current=h.state().submit();
  assert.equal(operations[0].signal.aborted,true);assert.equal(operations[0].isCurrent(),false);operations[0].onStatus('stale');operations[0].onThread('stale');first.reject(new Error('old failure'));await old;
  assert.equal(h.state().sending,true);assert.equal(h.state().error,'');assert.equal(h.state().activeThreadId,'');second.resolve();await current;assert.equal(h.state().sending,false);
});
test('starting a new chat while a request runs cannot let its late thread callback or error select the newer draft',async()=>{
  const h=harness(),wait=deferred();let operation;h.engine.runPrompt=(r,s,o)=>{operation=o;return wait.promise;};h.state().newChat();h.state().setDraft('old');const pending=h.state().submit();h.state().newChat();h.state().setDraft('new unsent');operation.onThread('old-created');wait.reject(new Error('old error'));await pending;
  assert.equal(h.state().activeThreadId,'');assert.equal(h.state().draft,'new unsent');assert.equal(h.state().error,'');
});
test('dictation is cancelled on view/route retirement and late transcripts cannot overwrite another draft',async()=>{
  const h=harness(),wait=deferred();let signal;h.engine.dictate=(scope,value)=>{signal=value;return wait.promise;};h.state().newChat();const pending=h.state().dictate();h.state().back();h.state().newChat();h.state().setDraft('new');assert.equal(signal.aborted,true);wait.resolve('stale speech');await pending;assert.equal(h.state().draft,'new');assert.equal(h.state().dictating,false);
});
test('setup status close/reopen and retry fence old results, preserve tab focus and reject reserved tab names',async()=>{
  const h=harness(),first=deferred(),second=deferred();let calls=0;const signals=[];h.engine.checkSetupStatus=(scope,signal)=>{signals.push(signal);return ++calls===1?first.promise:second.promise;};h.state().openSetup();const ticket=h.state().focus.sequence;h.state().selectSetupTab('__proto__');assert.equal(h.state().setupTab,'codex');h.state().selectSetupTab('cursor',true);h.state().closeSetup();h.state().openSetup();assert.equal(signals[0].aborted,true);
  first.resolve();await Promise.resolve();await Promise.resolve();assert.equal(h.state().setupStatus,'checking');second.reject(new Error('Local service offline'));await Promise.resolve();await Promise.resolve();assert.equal(h.state().setupStatus,'offline');assert.equal(h.state().setupMessage,'Local service offline');assert.ok(h.state().focus.sequence>ticket);
  assert.equal(setupTabForKey('claude','ArrowUp'),'other');assert.equal(setupTabForKey('other','ArrowDown'),'claude');assert.equal(setupTabForKey('codex','End'),'other');
});
test('Make preserves the native deterministic generator, scoped reuse, code view and single generation per prompt',()=>{
  const h=harness();assert.equal(h.state().openMake(h.source),true);assert.equal('privateRecord' in h.state().make,false);h.state().setMakeDraft('Make responsive with hover and click on dark background');assert.equal(h.state().generateMake(),true);const make=h.state().make;
  assert.equal(make.messages.length,3);assert.match(make.html,/is-active/);assert.match(make.html,/background:#111318/);assert.match(make.html,/&lt;unsafe&gt;/);assert.equal(make.draft,'');assert.equal(make.view,'preview');assert.equal(h.calls.filter(item=>Array.isArray(item)&&item[0]==='make').length,2);
  h.state().setMakeView('code');h.state().closeMake();assert.equal(h.state().openMake(h.source),true);assert.equal(h.state().make.view,'code');assert.equal(h.state().make.html,make.html);
  h.source.version='v2';assert.equal(h.state().generateMake('old'),false);assert.equal(h.state().make,null);assert.match(makeAssistantReply('copy context'),/Applied the prompt as prototype context/);
});
test('Make reentrant source replacement cannot publish generated HTML into the new page',()=>{
  const h=harness(),generate=h.engine.generateMake;h.engine.generateMake=(...args)=>{const value=generate(...args);h.context.pageId='next';return value;};assert.equal(h.state().openMake(h.source),false);assert.equal(h.state().make,null);
});
test('inactive Make publication retires deleted/replaced sources and their focus without projecting chats or losing same-source reuse',()=>{
  for(const removed of [false,true]){
    const h=harness();h.context.sidebarActive=false;let sourceReads=0;h.engine.makeSource=()=>{sourceReads++;return h.source;};
    const snapshots=h.calls.filter(value=>value==='snapshot').length;h.state().publish();assert.equal(sourceReads,0);
    h.state().openMake(h.source);const opened=h.state().make,ticket=h.state().focus.sequence;h.state().publish();assert.equal(h.state().make,opened);
    h.state().setMakeDraft('Retain this');h.state().closeMake();const closed=h.state().make;h.state().publish();assert.equal(h.state().make,closed);
    h.state().openMake(h.source);assert.equal(h.state().make.draft,'Retain this');assert.equal(h.state().make.html,opened.html);
    if(removed)h.engine.makeSource=()=>null;else h.source.version='replacement';
    h.state().publish();assert.equal(h.state().make,null);assert.equal(h.state().focus.target,'none');assert.equal(h.state().canApplyFocus(ticket),false);
    assert.equal(h.calls.filter(value=>value==='snapshot').length,snapshots);
  }
});
test('Make source validation cannot retire a newer reentrant project or another dialog focus',()=>{
  const h=harness();h.context.sidebarActive=false;h.state().openMake(h.source);const first=h.state().make,read=h.engine.makeSource;let once=true;
  h.engine.makeSource=()=>{if(once){once=false;h.state().closeMake();h.state().openMake(h.source);return null;}return read();};
  h.state().publish();assert.ok(h.state().make);assert.notEqual(h.state().make,first);assert.equal(h.state().make.open,true);
  h.state().openSetup();const focus=h.state().focus;h.engine.makeSource=()=>null;h.state().publish();assert.equal(h.state().make,null);assert.equal(h.state().setupOpen,true);assert.equal(h.state().focus,focus);
  h.state().disconnect();
});
test('Make copy rejects retired scope/source and stale HTML while same-source reopen and setup copy remain available',async()=>{
  for(const retire of ['page','scope','source','deleted','closed','html']){
    const h=harness();h.state().openMake(h.source);const html=h.state().make.html,ticket=h.state().focus.sequence;
    if(retire==='page')h.context.pageId='next';
    else if(retire==='scope')h.context.scopeKey='next';
    else if(retire==='source')h.source.version='v2';
    else if(retire==='deleted')h.engine.makeSource=()=>null;
    else if(retire==='closed')h.state().closeMake();
    await h.state().copy(retire==='html'?'old HTML':html,'make');
    assert.equal(h.calls.some(value=>Array.isArray(value)&&['copy','hint'].includes(value[0])),false,retire);
    if(['page','scope','source','deleted'].includes(retire)){
      assert.equal(h.state().make,null,retire);assert.equal(h.state().canApplyFocus(ticket),false,retire);
      const focus=h.state().focus;h.state().consumeFocus(ticket);assert.equal(h.state().focus,focus);
    }
  }
  const h=harness();h.state().openMake(h.source);const html=h.state().make.html;h.state().closeMake();h.state().openMake(h.source);
  await h.state().copy(html,'make');assert.deepEqual(h.calls.slice(-2),[['copy',html],['hint','Prototype HTML copied.']]);
  h.state().closeMake();await h.state().copy('setup command','setup');assert.deepEqual(h.calls.slice(-2),[['copy','setup command'],['hint','Copied to clipboard.']]);
});
test('held Make copy cannot report completion into a changed project, source, scope or reopened session',async()=>{
  for(const retire of ['scope','source','deleted','reopened','generated','engine']){
    const h=harness(),wait=deferred();h.state().openMake(h.source);const html=h.state().make.html;
    h.engine.copyText=value=>{h.calls.push(['copy',value]);return wait.promise;};const pending=h.state().copy(html,'make');
    if(retire==='scope')h.context.pageId='next';
    else if(retire==='source')h.source.version='v2';
    else if(retire==='deleted')h.engine.makeSource=()=>null;
    else if(retire==='reopened'){h.state().closeMake();h.state().openMake(h.source);}
    else if(retire==='generated')h.state().generateMake('New prototype');
    else h.state().connect({...h.engine});
    wait.resolve(true);await pending;
    assert.equal(h.calls.filter(value=>Array.isArray(value)&&value[0]==='copy').length,1,retire);
    assert.equal(h.calls.some(value=>Array.isArray(value)&&value[0]==='hint'),false,retire);
  }
});
test('scheduled focus preserves a newer external control and consumes canvas return once',()=>{
  const body={},button={isConnected:true,getClientRects:()=>[{}],closest:()=>null},external={};let active=button;
  const h=harness(createAgentsWorkspaceStore({focusEnvironment:()=>({activeElement:active,body})}));h.state().newChat();const ticket=h.state().focus.sequence;active=external;assert.equal(h.state().canApplyFocus(ticket),false);h.state().consumeFocus(ticket);assert.equal(h.state().canApplyFocus(ticket),false);
  active=button;h.state().openMake(h.source);h.state().closeMake();const close=h.state().focus.sequence;h.state().applyCanvasFocus(close);h.state().applyCanvasFocus(close);assert.equal(h.calls.filter(value=>value==='canvas').length,1);
});
test('React emits native selectors, escaped transcript and sandboxed generated preview; setup uses the shared dialog owner',async()=>{
  const h=harness(agentsWorkspaceStore);agentsWorkspaceStore.getInitialState=agentsWorkspaceStore.getState;h.snapshot.threads.push({id:'chat',title:'<title>',updatedAt:Date.now(),messages:[{id:'x',role:'user',text:'<script>text</script>',createdAt:1}]});h.state().publish();
  let markup=renderToStaticMarkup(createElement(AgentsWorkspaceSidebar));assert.match(markup,/data-editor-agents="react"/);assert.match(markup,/&lt;title&gt;/);h.state().openThread('chat');markup=renderToStaticMarkup(createElement(AgentsWorkspaceSidebar));assert.match(markup,/&lt;script&gt;text&lt;\/script&gt;/);assert.match(markup,/data-agents-draft/);
  h.state().openSetup();markup=renderToStaticMarkup(createElement(AgentSetupDialog));assert.equal((markup.match(/role="tab"/g)||[]).length,8);assert.match(markup,/role="dialog"/);assert.match(markup,/aria-modal="true"/);assert.match(markup,/rel="noreferrer"/);
  h.state().closeSetup(false);h.state().openMake(h.source);markup=renderToStaticMarkup(createElement(AgentsWorkspaceMake));assert.match(markup,/sandbox="allow-scripts"/);assert.match(markup,/srcDoc=/);assert.doesNotMatch(markup,/sandbox="[^"]*allow-same-origin/);h.state().setMakeView('code');markup=renderToStaticMarkup(createElement(AgentsWorkspaceMake));assert.doesNotMatch(markup,/<iframe/);assert.match(markup,/&lt;!doctype html&gt;/);h.state().disconnect();
});
function adapterHarness(){
  let engine;const calls=[],context={scopeKey:'scope',pageId:'page',available:true,sidebarActive:true,editable:true};
  const methods=['publishAgentsWorkspace','isAgentsWorkspaceActive','startAgentsChat','getAgentsView','getAgentsActiveThreadId','getAgentsDraft','clearAgentsError','openAgentSetup','closeAgentSetup','openMakeWorkspace','closeMakeWorkspace'];const ui=Object.fromEntries(methods.map(name=>[name,()=>true]));ui.connectAgentsWorkspace=value=>engine=value;
  const source={nodeId:'node',name:'Node',nodeType:'FRAME',version:'1'},options={getContext:()=>context,getSnapshot:()=>({}),setPreference:()=>true,requestConnection:()=>true,runPrompt:async(request,scope,operation)=>calls.push(['prompt',operation]),getSetupBridge:()=>({status:async()=>{}}),connectSetupBridge:bridge=>calls.push(['connect',bridge]),openAgents:()=>true,getMakeSource:()=>source,generateMake:()=>'<html/>',copyText:async()=>true,hint(){},focusCanvas(){},editorUi:ui};
  createAgentsWorkspaceReactAdapter(options);return {engine,context,calls,source,options,expected:{scopeKey:'scope',pageId:'page'}};
}
test('adapter setup probing checks scope and abort after await before connecting the host bridge',async()=>{
  const h=adapterHarness(),wait=deferred(),controller=new AbortController();h.options.getSetupBridge=()=>({status:()=>wait.promise});let engine;createAgentsWorkspaceReactAdapter({...h.options,editorUi:{...h.options.editorUi,connectAgentsWorkspace:value=>engine=value}});
  const pending=engine.checkSetupStatus(h.expected,controller.signal);controller.abort();wait.resolve();await assert.rejects(pending,{name:'AbortError'});assert.equal(h.calls.length,0);
  assert.equal(h.engine.generateMake({...h.source,version:'old'},'',h.expected),'');h.context.scopeKey='next';assert.equal(h.engine.generateMake(h.source,'',h.expected),'');assert.throws(()=>createAgentsWorkspaceReactAdapter({...h.options,editorUi:null}),/Refresh/);
});
test('public adapter view and active thread read the typed owner and retire a new scope without projecting metadata',()=>{
  const h=harness(),a=adapterHarness();h.snapshot.threads.push({id:'saved',title:'Saved',updatedAt:1,messages:[]});h.state().publish();h.state().openThread('saved');
  const ui={...a.options.editorUi,getAgentsView:()=>h.state().getView(),getAgentsActiveThreadId:()=>h.state().activeThreadId};
  const adapter=createAgentsWorkspaceReactAdapter({...a.options,editorUi:ui}),snapshots=h.calls.filter(value=>value==='snapshot').length;
  assert.equal(adapter.view(),'thread');assert.equal(adapter.activeThreadId(),'saved');
  h.context.sidebarActive=false;assert.equal(adapter.view(),'thread');assert.equal(adapter.activeThreadId(),'saved');
  h.context.scopeKey='new-document';assert.equal(adapter.view(),'chats');assert.equal(adapter.activeThreadId(),'');
  assert.equal(h.calls.filter(value=>value==='snapshot').length,snapshots);
  const {getAgentsView,...incomplete}=ui;assert.throws(()=>createAgentsWorkspaceReactAdapter({...a.options,editorUi:incomplete}),/Refresh/);
});
test('public connect error reset preserves draft, menus, send/focus state and also clears an inactive sidebar error',()=>{
  const h=harness(),a=adapterHarness();h.state().newChat();h.state().setDraft('Keep draft');h.state().requestConnection();h.state().toggleMenu('settings');
  const before=h.state(),adapter=createAgentsWorkspaceReactAdapter({...a.options,editorUi:{...a.options.editorUi,clearAgentsError:()=>h.state().clearError()}});
  assert.match(before.error,/No Codex bridge/);adapter.clearError();assert.equal(h.state().error,'');
  for(const field of ['draft','menu','settingsSection','sending','sendingStatus','focus','view','activeThreadId'])assert.equal(h.state()[field],before[field],field);
  h.state().requestConnection();h.context.sidebarActive=false;h.state().isActive();const inactive=h.state(),snapshots=h.calls.filter(value=>value==='snapshot').length;
  adapter.clearError();assert.equal(h.state().error,'');assert.equal(h.state().draft,inactive.draft);assert.equal(h.state().focus,inactive.focus);
  assert.equal(h.calls.filter(value=>value==='snapshot').length,snapshots);
  const {clearAgentsError,...incomplete}=a.options.editorUi;assert.throws(()=>createAgentsWorkspaceReactAdapter({...a.options,editorUi:incomplete}),/Refresh/);
});
test('adapter wraps the retained native operation guard and rejects late document context',async()=>{
  const h=adapterHarness(),controller=new AbortController();await h.engine.runPrompt({prompt:'Do this'},h.expected,{signal:controller.signal,isCurrent:()=>true,onStatus(){},onThread(){},publish(){}});const operation=h.calls[0][1];assert.equal(operation.isCurrent(),true);h.context.pageId='other';assert.equal(operation.isCurrent(),false);await assert.rejects(h.engine.runPrompt({prompt:'stale'},h.expected,operation),{name:'AbortError'});
});
test('speech adapter cleans event handlers on success/cancel and rejects late results',async()=>{
  const h=adapterHarness();let recognition,engine;
  createAgentsWorkspaceReactAdapter({...h.options,createSpeechRecognition:()=>recognition={start(){},abort(){h.calls.push('abort');}},editorUi:{...h.options.editorUi,connectAgentsWorkspace:value=>engine=value}});
  let controller=new AbortController(),pending=engine.dictate(h.expected,controller.signal);recognition.onresult({results:[[{transcript:'hello'}]]});assert.equal(await pending,'hello');assert.equal(recognition.onresult,null);
  controller=new AbortController();pending=engine.dictate(h.expected,controller.signal);const late=recognition.onresult;controller.abort();late({results:[[{transcript:'late'}]]});await assert.rejects(pending,{name:'AbortError'});assert.equal(recognition.onerror,null);
});
test('editor entry mounts Agents/Setup/Make once, gates native readiness and keeps player or missing hosts completely inactive',async()=>{
  const vm=await import('node:vm'),{createRequire}=await import('node:module');
  const {outputFiles}=await build({entryPoints:[fileURLToPath(new URL('./src/main.tsx',import.meta.url))],bundle:true,write:false,platform:'node',format:'cjs',jsx:'automatic',plugins:[{name:'agents-bootstrap-renderer',setup(builder){builder.onResolve({filter:/^react-dom(?:\/client)?$/},args=>({path:args.path,namespace:'agents-renderer'}));builder.onLoad({filter:/.*/,namespace:'agents-renderer'},()=>({contents:'export const createRoot=node=>({render:element=>globalThis.__mounts.push([node.id,element.type.name])}); export const createPortal=element=>element; export const flushSync=callback=>callback();',loader:'js'}));}}]});
  const ids=['agents-sidebar-content','agent-setup-modal-root','make-workspace-root'];
  for(const mode of ['editor','player','missing-host']){
    const mounts=[],window={},document={activeElement:null,documentElement:{dataset:{figmigSurface:mode==='player'?'prototype':'design'}},getElementById:id=>mode==='missing-host'&&id==='make-workspace-root'?null:{id,dataset:{}}};
    vm.runInNewContext(Buffer.from(outputFiles[0].contents).toString(),{window,document,__mounts:mounts,require:createRequire(import.meta.url),module:{exports:{}},exports:{},process,console,setTimeout,clearTimeout,AbortController,URL},{timeout:10000});
    const ui=window.FigmigEditorUI,calls=[],context={scopeKey:'document',pageId:'page',available:false,sidebarActive:false,editable:true},source={nodeId:'node',name:'Frame',nodeType:'FRAME',version:'1'};
    ui.connectAgentsWorkspace({context(){calls.push('context');return context;},snapshot(){calls.push('snapshot');return {connected:false,contextLabel:'Page',threads:[],preferences:{mode:'standard',model:'sol',effort:'medium',method:'adaptive'},options:{mode:[],model:[],effort:[],method:[]}};},setPreference:()=>true,requestConnection:()=>false,runPrompt:async()=>{},dictate:async()=>'',checkSetupStatus:async()=>{calls.push('status');},openAgents:()=>true,makeSource:()=>source,generateMake:()=>{calls.push('make');return '<html/>';},copyText:async()=>true,hint(){},focusCanvas(){}});
    assert.equal(calls.includes('snapshot'),false);ui.startAgentsChat();assert.equal(ui.getAgentsView(),'chats');
    context.available=true;context.sidebarActive=true;ui.publishAgentsWorkspace();ui.startAgentsChat();ui.clearAgentsError();ui.openAgentSetup();ui.openMakeWorkspace(source);
    assert.equal(ui.isAgentsWorkspaceActive(),mode==='editor');
    if(mode==='editor'){
      assert.equal(ui.getAgentsView(),'thread');assert.ok(calls.includes('snapshot'));assert.ok(calls.includes('status'));assert.ok(calls.includes('make'));
      for(const id of ids)assert.equal(mounts.filter(([root])=>root===id).length,1);
      context.scopeKey='replacement';assert.equal(ui.getAgentsView(),'chats');assert.equal(ui.getAgentsActiveThreadId(),'');assert.equal(ui.getAgentsDraft(),'');
    }else{assert.deepEqual(calls,[]);assert.equal(ui.getAgentsView(),'chats');assert.equal(ui.getAgentsActiveThreadId(),'');assert.equal(ui.getAgentsDraft(),'');assert.equal(mounts.filter(([id])=>ids.includes(id)).length,0);}
    ui.closeAgentSetup();ui.closeMakeWorkspace();await Promise.resolve();
  }
});
