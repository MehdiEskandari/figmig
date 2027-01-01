import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
import {createInspectorFrameReactAdapter,inspectorFrameRoute,projectInspectorFrameLayout,projectInspectorFramePresentation} from './viewer-app/inspector-frame-react-adapter.js';
const {outputFiles}=await build({stdin:{contents:"export * from './src/features/inspector-frame/store';export * from './src/features/inspector-frame/policy';export * from './src/components/organisms/InspectorFrame';export {createElement} from 'react';export {renderToStaticMarkup} from 'react-dom/server';",resolveDir:fileURLToPath(new URL('.',import.meta.url))},bundle:true,write:false,platform:'node',format:'esm',jsx:'automatic',footer:{js:'//# sourceURL=inspector-frame-test-bundle.js'},banner:{js:`import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});`}});
const {createInspectorFrameStore,inspectorFrameStore,inspectorTabVisible,nextInspectorTab,isolateInspectorButtonKey,InspectorFrame,createElement,renderToStaticMarkup}=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
function harness({store=createInspectorFrameStore(),frame={},initialUi={},context={},initialRead}={}) {
 const scope={scopeKey:'actor:document',pageId:'page-a',available:true,frameAvailable:true,prototype:false,...context},calls=[];
 let currentFrame={activeToolbarMode:'design',historyOpen:false,minimized:false,expanded:false,compactSelection:false,...frame},layout={value:300,min:240,max:520,canResize:true},read=()=>currentFrame,layoutRead=()=>layout,routeEffect,beforeRouteEffect;
 const editorUi={connectInspectorFrame:engine=>store.getState().connect(engine),readInspectorUi:()=>store.getState().readUi(),changeInspectorUi:(patch,options)=>store.getState().changeUi(patch,options),publishInspectorFrame:()=>store.getState().publish(),publishInspectorFrameLayout:()=>store.getState().publishLayout(),cancelInspectorFrameInteractions:()=>store.getState().cancelInteractions()};
 const adapter=createInspectorFrameReactAdapter({getContext:()=>scope,initialUi:()=>{calls.push(['initial']);return initialRead?initialRead(store,scope):initialUi;},getPresentation:()=>{calls.push(['frame']);return read();},getLayout:()=>{calls.push(['layout']);return layoutRead();},beforeRouteChanged:(previous,next,command)=>beforeRouteEffect?.(previous,next,command),routeChanged:(previous,next,command)=>{calls.push(['route',previous,next,command]);routeEffect?.(previous,next,command);},resize:(value,phase,command)=>{assert.equal(command.isCurrent(),true);calls.push(['resize',value,phase,command]);layout={...layout,value};},scrolled:command=>calls.push(['scroll',command]),editorUi});
 return {store,state:()=>store.getState(),scope,calls,adapter,setFrame:value=>currentFrame={...currentFrame,...value},setLayout:value=>layout={...layout,...value},setRead:value=>read=value,setLayoutRead:value=>layoutRead=value,setRouteEffect:value=>routeEffect=value,setBeforeRouteEffect:value=>beforeRouteEffect=value};
}
const resizes=h=>h.calls.filter(call=>call[0]==='resize');
test('effective route preserves Comments precedence, separate Handoff tabs and disabled Motion ownership',()=>{
 for(const tab of ['design','prototype','motion','comments'])assert.equal(inspectorFrameRoute({tab:tab}),tab);
 assert.equal(inspectorFrameRoute({activeToolbarMode:'handoff',tab:'prototype'}),'dev-inspect');
 assert.equal(inspectorFrameRoute({activeToolbarMode:'handoff',tab:'prototype',devTab:'plugins'}),'dev-plugins');
 assert.equal(inspectorFrameRoute({activeToolbarMode:'handoff',tab:'comments',devTab:'plugins'}),'comments');
 assert.equal(inspectorFrameRoute({tab:'invented'}),'design');
 assert.equal(nextInspectorTab({route:'motion'},'motion','Home'),null);assert.equal(inspectorTabVisible({route:'comments'},'design'),false);
});
test('frame and layout projections copy bounded frozen scalars and discard nodes, markup and unrelated state',()=>{
 const frame=projectInspectorFramePresentation({route:'comments',tab:'comments',devTab:'plugins',historyOpen:true,node:{private:true},html:'<script/>',selection:['all nodes']},{tab:'prototype'});
 assert.deepEqual(frame,{route:'prototype',historyOpen:true,minimized:false,expanded:false,compactSelection:false});assert.ok(Object.isFrozen(frame));
 assert.deepEqual(projectInspectorFrameLayout({value:999,min:240,max:400,canResize:true,html:'x'}),{value:400,min:240,max:400,canResize:true});
 assert.deepEqual(projectInspectorFrameLayout({value:NaN,min:NaN,max:-1}),{value:240,min:240,max:240,canResize:false});
});
test('layout and scroll hot paths never request frame or section metadata and reuse unchanged snapshots',()=>{
 const h=harness(),frame=h.state().frame,layout=h.state().layout,reads=h.calls.filter(call=>call[0]==='frame').length;
 for(let i=0;i<10;i++){h.adapter.publishLayout();h.state().scrolled();}
 assert.equal(h.state().frame,frame);assert.equal(h.state().layout,layout);assert.equal(h.calls.filter(call=>call[0]==='frame').length,reads);assert.equal(h.calls.filter(call=>call[0]==='scroll').length,10);
 h.adapter.publish();assert.equal(h.state().frame,frame);assert.equal(h.state().layout,layout);
});
test('real tab intents change the canonical UI before executing native transition effects exactly once',()=>{
 const h=harness();h.setRouteEffect((previous,next,command)=>{assert.equal(previous.tab,'design');assert.equal(next.tab,'prototype');assert.equal(h.adapter.readUi(),next);assert.equal(command.isCurrent(),true);});
 assert.equal(h.state().activateTab('prototype'),true);assert.equal(h.calls.filter(call=>call[0]==='route').length,1);assert.equal(h.state().frame.route,'prototype');assert.equal(Object.hasOwn(h.state(),'route'),false);
 h.setRouteEffect(null);h.setFrame({activeToolbarMode:'handoff'});h.adapter.publish();assert.equal(h.state().activateTab('prototype'),false);assert.equal(h.state().activateTab('dev-plugins'),true);assert.equal(h.adapter.readUi().devTab,'plugins');
 h.adapter.changeUi({tab:'comments'});assert.equal(h.state().activateTab('design'),false,'Comments uses its explicit native Close command');
 h.setFrame({activeToolbarMode:'design'});h.adapter.changeUi({tab:'motion'});assert.equal(h.state().activateTab('motion'),false);
});
test('tab arrow/Home/End focus stays scoped and never replaces a newer modal focus',()=>{
 const origin={},body={},modal={};let active=origin;const h=harness({store:createInspectorFrameStore({focusEnvironment:()=>({activeElement:active,body})})});
 assert.equal(h.state().navigateTab('design','ArrowRight'),true);assert.equal(h.state().frame.route,'prototype');let ticket=h.state().focus.sequence;assert.equal(h.state().canApplyFocus(ticket),true);
 active=modal;assert.equal(h.state().canApplyFocus(ticket),false);active=origin;
 assert.equal(h.state().navigateTab('prototype','Home'),true);assert.equal(h.state().frame.route,'design');ticket=h.state().focus.sequence;
 h.scope.pageId='page-b';assert.equal(h.state().canApplyFocus(ticket),false);assert.equal(h.state().focus,null);
});
test('resize preview uses the right-edge direction, clamps native bounds and commits exactly once',()=>{
 const h=harness();assert.equal(h.state().beginResize(7,500),true);assert.equal(h.state().moveResize(8,450),false);assert.equal(h.state().moveResize(7,450),true);assert.equal(h.state().layout.value,350);
 assert.equal(h.state().moveResize(7,100),true);assert.equal(h.state().layout.value,520);assert.equal(h.state().finishResize(8),false);assert.equal(h.state().finishResize(7),true);assert.equal(h.state().finishResize(7),false);
 assert.deepEqual(resizes(h).map(call=>call.slice(1,3)),[[350,'preview'],[520,'preview'],[520,'commit']]);assert.equal(h.state().resize,null);
});
test('Escape/pointercancel restores the before width within current bounds and does not produce a commit',()=>{
 const h=harness();h.state().beginResize(2,600);h.state().moveResize(2,540);h.setLayout({min:320});h.adapter.publishLayout();
 assert.equal(h.state().finishResize(2,true),true);assert.equal(h.state().layout.value,320);assert.deepEqual(resizes(h).map(call=>call.slice(1,3)),[[360,'preview'],[320,'cancel']]);
});
test('scope changes retire old drag/focus without writing into a replacement document',()=>{
 const h=harness();h.state().beginResize(9,500);h.state().moveResize(9,470);const before=resizes(h).length,oldContext=resizes(h)[0][3];h.scope.scopeKey='other-document';h.scope.pageId='page-b';
 assert.equal(h.state().moveResize(9,430),false);assert.equal(h.state().finishResize(9),false);assert.equal(oldContext.isCurrent(),false);assert.equal(resizes(h).length,before);assert.equal(h.state().resize,null);
 h.adapter.publish();assert.equal(h.state().beginResize(10,500),true);h.state().cancelInteractions();assert.equal(resizes(h).at(-1)[2],'cancel');
});
test('hidden/minimized capability changes cancel current resize and suppress new interactions',()=>{
 const h=harness();h.state().beginResize(1,600);h.state().moveResize(1,550);h.setFrame({minimized:true});h.setLayout({canResize:false});h.adapter.publish();
 assert.equal(h.state().resize,null);assert.equal(h.state().layout.value,300);assert.equal(resizes(h).at(-1)[2],'cancel');assert.equal(h.state().beginResize(2,500),false);assert.equal(h.state().resizeByKey('End'),false);
});
test('keyboard resize commits scalar intents with right-edge semantics and skips unrelated keys',()=>{
 const h=harness();for(const key of ['ArrowLeft','ArrowRight','Home','End'])assert.equal(h.state().resizeByKey(key),true);
 assert.deepEqual(resizes(h).map(call=>call.slice(1,3)),[[310,'commit'],[300,'commit'],[240,'commit'],[520,'commit']]);
 assert.equal(h.state().resizeByKey('ArrowDown'),false);assert.equal(h.state().resizeByKey('ArrowRight',1),true);assert.equal(h.state().layout.value,519);
});
test('reentrant reads and unavailable scopes cannot publish stale frame controls',()=>{
 const h=harness();h.setRead(()=>{h.scope.pageId='replacement';return {route:'prototype'};});h.adapter.publish();assert.equal(h.state().frame,null);assert.equal(h.state().layout,null);
 let reads=0;h.setRead(()=>{reads++;return {route:'design'};});h.scope.available=false;h.adapter.publish();assert.equal(reads,0);assert.equal(h.state().scope,null);
 h.state().disconnect();h.scope.available=true;h.adapter.publish();h.adapter.publishLayout();h.state().scrolled();assert.equal(reads,0);
});
test('disconnect cancels its current width preview before releasing the engine',()=>{
 const h=harness();h.state().beginResize(7,500);h.state().moveResize(7,450);h.state().disconnect();assert.deepEqual(resizes(h).map(call=>call.slice(1,3)),[[350,'preview'],[300,'cancel']]);assert.equal(h.state().ready,false);assert.equal(h.state().frame,null);
});
test('history suppresses normal frame scroll work while retaining its route for return',()=>{
 const h=harness({initialUi:{tab:'prototype'},frame:{historyOpen:true}});h.state().scrolled();assert.equal(h.calls.filter(call=>call[0]==='scroll').length,0);assert.equal(h.state().activateTab('design'),false);
 h.setFrame({historyOpen:false});h.adapter.publish();assert.equal(h.state().frame.route,'prototype');h.state().scrolled();assert.equal(h.calls.filter(call=>call[0]==='scroll').length,1);
});
test('Enter and Space isolate native button activation while composition and global modifiers remain available',()=>{
 for(const key of ['Enter',' ']){let stops=0;assert.equal(isolateInspectorButtonKey({key,stopPropagation(){stops++;}}),true);assert.equal(stops,1);for(const other of [{ctrlKey:true},{metaKey:true},{isComposing:true}])assert.equal(isolateInspectorButtonKey({key,...other,stopPropagation(){throw Error('Unexpected interception');}}),false);}
});
test('Atomic frame composition retains permanent slots, literal labels and exact route visibility without HTML transport',()=>{
 const h=harness({store:inspectorFrameStore}),element=createElement(InspectorFrame,{toolbar:createElement('div',{id:'existing-toolbar-root'}),zoom:createElement('div',{id:'existing-zoom-root'}),history:createElement('div',{id:'existing-history-root'}),comments:createElement('span',null,'<private literal>')});
 const render=()=>{inspectorFrameStore.getInitialState=inspectorFrameStore.getState;return renderToStaticMarkup(element);};
 let html=render();for(const id of ['inspector-body','viewer-comments-shell','editor-inspector-sections-root','existing-toolbar-root','existing-zoom-root','existing-history-root'])assert.equal((html.match(new RegExp(`id="${id}"`,'g'))||[]).length,1,id);
 assert.match(html,/<div class="inspector-body" id="inspector-body"><\/div>/);assert.match(html,/data-inspector-tab="motion" disabled="" hidden=""/);assert.match(html,/&lt;private literal&gt;/);
 h.adapter.changeUi({tab:'comments'});html=render();assert.match(html,/id="inspector-body" hidden=""/);assert.ok(!/id="viewer-comments-shell" hidden/.test(html));
 h.setFrame({historyOpen:true});h.adapter.publish();html=render();assert.match(html,/class="inspector-tabs-row" hidden=""/);assert.match(html,/class="inspector-scroll" hidden=""/);assert.match(html,/id="existing-history-root"/);h.state().disconnect();
});
test('initial UI is adopted once as immutable scalar state and cheap reads never invoke presentation or layout',()=>{
 const initialUi={tab:'prototype',devTab:'plugins',revision:999,html:'<private>'},h=harness({initialUi});const ui=h.adapter.readUi(),reads=h.calls.length;
 assert.deepEqual(Object.keys(ui),['tab','devTab','revision']);assert.equal(ui.tab,'prototype');assert.equal(ui.devTab,'plugins');assert.ok(Object.isFrozen(ui));assert.notEqual(ui.revision,999);
 initialUi.tab='comments';for(let i=0;i<20;i++)assert.equal(h.adapter.readUi(),ui);assert.equal(h.calls.length,reads);
 h.adapter.publish();h.adapter.publishLayout();assert.equal(h.adapter.readUi(),ui);assert.equal(h.calls.filter(call=>call[0]==='initial').length,1);
});
test('initial UI is lazy when session is unavailable and adopted only when that connection first becomes available',()=>{
 const h=harness({context:{available:false},initialUi:{tab:'comments'}});assert.deepEqual(h.calls,[]);assert.equal(h.adapter.readUi().tab,'design');assert.equal(h.adapter.changeUi({tab:'prototype'}),false);
 h.scope.available=true;assert.equal(h.adapter.readUi().tab,'comments');assert.deepEqual(h.calls,[['initial']]);
 h.scope.available=false;assert.equal(h.adapter.readUi().tab,'design');h.scope.available=true;assert.equal(h.adapter.readUi().tab,'design');assert.equal(h.calls.length,1,'a retired session cannot reuse initial route state');
});
test('idempotent and invalid route intents keep revision, identity, focus and native effects unchanged',()=>{
 const h=harness(),ui=h.adapter.readUi(),reads=h.calls.length;
 for(const patch of [{},{tab:'design'},{devTab:'inspect'},{tab:'design',devTab:'inspect'},{tab:'unreachable'},{devTab:'unknown'}])assert.equal(h.adapter.changeUi(patch),false);
 assert.equal(h.adapter.readUi(),ui);assert.equal(h.calls.length,reads);
 assert.equal(h.state().activateTab('design'),true);assert.equal(h.adapter.readUi(),ui);assert.equal(h.calls.filter(call=>call[0]==='route').length,0);
});
test('native changeUi ingress commits once with no effects or reads until its explicit publication',()=>{
 const h=harness(),before=h.adapter.readUi(),reads=h.calls.length,oldFrame=h.state().frame;
 assert.equal(h.adapter.changeUi({tab:'prototype',devTab:'plugins'},{notify:false}),true);const next=h.adapter.readUi();
 assert.equal(next.revision,before.revision+1);assert.equal(next.tab,'prototype');assert.equal(next.devTab,'plugins');assert.equal(h.state().frame,oldFrame);assert.equal(h.calls.length,reads);
 h.adapter.publish();assert.equal(h.state().frame.route,'prototype');assert.equal(h.calls.filter(call=>call[0]==='route').length,0);
});
test('Dev tab remains canonical across native mode transitions without modifying the remembered main tab',()=>{
 const h=harness({initialUi:{tab:'prototype',devTab:'plugins'}}),ui=h.adapter.readUi();
 h.setFrame({activeToolbarMode:'handoff'});h.adapter.publish();assert.equal(h.state().frame.route,'dev-plugins');assert.equal(h.adapter.readUi(),ui);
 h.setFrame({activeToolbarMode:'draw'});h.adapter.publish();assert.equal(h.state().frame.route,'prototype');assert.equal(h.adapter.readUi(),ui);
 h.adapter.changeUi({tab:'comments'});h.setFrame({activeToolbarMode:'handoff'});h.adapter.publish();assert.equal(h.state().frame.route,'comments');
});
test('page navigation retains canonical preferences but document or actor replacement retires them',()=>{
 const h=harness({initialUi:{tab:'prototype',devTab:'plugins'}}),ui=h.adapter.readUi();h.scope.pageId='page-b';assert.equal(h.adapter.readUi(),ui);assert.equal(h.state().frame,null);
 h.scope.scopeKey='actor:other-document';const replacement=h.adapter.readUi();assert.equal(replacement.tab,'design');assert.equal(replacement.devTab,'inspect');assert.ok(replacement.revision>ui.revision);
 h.adapter.changeUi({tab:'comments'});h.scope.scopeKey='other-actor:other-document';assert.equal(h.adapter.readUi().tab,'design');assert.equal(h.calls.filter(call=>call[0]==='initial').length,1);
});
test('native transition contexts become stale on newer UI revision or page replacement',()=>{
 const h=harness();h.adapter.changeUi({tab:'prototype'});const first=h.calls.find(call=>call[0]==='route')[3];assert.equal(first.isCurrent(),true);
 h.adapter.changeUi({devTab:'plugins'},{notify:false});assert.equal(first.isCurrent(),false);
 h.adapter.changeUi({tab:'comments'});const second=h.calls.filter(call=>call[0]==='route').at(-1)[3];assert.equal(second.isCurrent(),true);h.scope.pageId='other-page';assert.equal(second.isCurrent(),false);
});
test('headless player owns Comments and restored routes without touching any Editor frame, width or scroll ports',()=>{
 const h=harness({context:{prototype:true,frameAvailable:false},initialUi:{tab:'prototype',devTab:'plugins'}});
 assert.deepEqual(h.calls,[['initial']]);assert.equal(h.state().frame,null);assert.equal(h.state().layout,null);assert.equal(h.state().activateTab('design'),false);assert.equal(h.state().beginResize(1,200),false);assert.equal(h.state().resizeByKey('End'),false);
 h.setRouteEffect((previous,next,command)=>{assert.equal(command.prototype,true);assert.equal(command.frameAvailable,false);assert.equal(command.isCurrent(),true);assert.equal(h.adapter.readUi(),next);assert.notEqual(previous,next);});
 assert.equal(h.adapter.changeUi({tab:'comments'}),true);assert.equal(h.adapter.changeUi({tab:'design'}),true);h.adapter.changeUi({tab:'prototype'},{notify:false});h.adapter.publish();h.adapter.publishLayout();h.state().scrolled();
 assert.equal(h.adapter.readUi().tab,'prototype');assert.equal(h.calls.filter(call=>call[0]==='route').length,2);assert.deepEqual(h.calls.filter(call=>['frame','layout','scroll','resize'].includes(call[0])),[]);
});
test('missing Editor frame host retains headless route state and publishes only after host availability',()=>{
 const h=harness({context:{frameAvailable:false},initialUi:{tab:'prototype'}});h.adapter.changeUi({tab:'comments'});const ui=h.adapter.readUi();assert.equal(h.calls.filter(call=>call[0]==='frame').length,0);
 h.scope.frameAvailable=true;h.adapter.publish();assert.equal(h.adapter.readUi(),ui);assert.equal(h.state().frame.route,'comments');assert.equal(h.calls.filter(call=>call[0]==='initial').length,1);
});
test('player eligibility always suppresses a mistakenly advertised Editor host',()=>{
 const h=harness({context:{prototype:true,frameAvailable:true}});assert.equal(h.state().scope.frameAvailable,false);assert.equal(h.adapter.changeUi({tab:'comments'}),true);assert.equal(h.adapter.readUi().tab,'comments');
 assert.equal(h.calls.filter(call=>call[0]==='route').length,1);assert.deepEqual(h.calls.filter(call=>['frame','layout','scroll','resize'].includes(call[0])),[]);
});
test('reentrant transition effects preserve the newest canonical route and cannot issue stale tab focus',()=>{
 const h=harness();h.setRouteEffect((previous,next,command)=>{if(next.tab==='prototype'){assert.equal(command.isCurrent(),true);h.adapter.changeUi({tab:'comments'});assert.equal(command.isCurrent(),false);}});
 assert.equal(h.state().activateTab('prototype',true),false);assert.equal(h.adapter.readUi().tab,'comments');assert.equal(h.state().frame.route,'comments');assert.equal(h.state().focus,null);assert.equal(h.calls.filter(call=>call[0]==='route').length,2);
});
test('a route effect which replaces scope cannot publish its retired frame into the replacement document',()=>{
 const h=harness();h.setRouteEffect(()=>{h.scope.scopeKey='replacement';});h.adapter.changeUi({tab:'prototype'});assert.equal(h.adapter.readUi().tab,'design');assert.equal(h.state().frame,null);assert.equal(h.calls.filter(call=>call[0]==='route').length,1);
});
test('an initialUi callback cannot overwrite a newer reentrant canonical ingress',()=>{
 const h=harness({initialRead:store=>{assert.equal(store.getState().changeUi({tab:'comments'},{notify:false}),true);return {tab:'prototype'};}});
 assert.equal(h.adapter.readUi().tab,'comments');assert.equal(h.state().frame.route,'comments');assert.equal(h.calls.filter(call=>call[0]==='initial').length,1);
});
test('nested presentation publication wins over an older same-UI read result',()=>{
 const h=harness();let nested=false;h.setRead(()=>{if(!nested){nested=true;h.adapter.publish();return {activeToolbarMode:'design'};}return {activeToolbarMode:'handoff'};});
 h.adapter.publish();assert.equal(h.state().frame.route,'dev-inspect');
});
test('nested width publication wins over an older native layout result',()=>{
 const h=harness();let nested=false;h.setLayoutRead(()=>{if(!nested){nested=true;h.adapter.publishLayout();return {value:320,min:240,max:520,canResize:true};}return {value:410,min:240,max:520,canResize:true};});
 h.adapter.publishLayout();assert.equal(h.state().layout.value,410);
});
test('a route change rolls back its active resize before native route effects and retires the gesture',()=>{
 const h=harness();h.state().beginResize(4,500);h.state().moveResize(4,450);h.setRouteEffect(()=>{assert.equal(h.state().resize,null);assert.equal(h.state().layout.value,300);assert.equal(resizes(h).at(-1)[2],'cancel');});
 h.adapter.changeUi({tab:'prototype'});assert.deepEqual(resizes(h).map(call=>call.slice(1,3)),[[350,'preview'],[300,'cancel']]);assert.equal(h.state().finishResize(4),false);
});
test('initialUi read retired by document replacement cannot seed the replacement scope',()=>{
 const h=harness({initialRead:(store,scope)=>{scope.scopeKey='replacement';return {tab:'comments'};}});assert.equal(h.adapter.readUi().tab,'design');assert.equal(h.state().scope.scopeKey,'replacement');assert.equal(h.state().frame,null);
 h.adapter.publish();assert.equal(h.state().frame.route,'design');assert.equal(h.calls.filter(call=>call[0]==='initial').length,1);
});
test('connection replacement adopts its own initial route once and retires old native effect contexts',()=>{
 const first=harness();first.adapter.changeUi({tab:'prototype'});const oldContext=first.calls.find(call=>call[0]==='route')[3];
 const second=harness({store:first.store,initialUi:{tab:'comments',devTab:'plugins'}});assert.equal(oldContext.isCurrent(),false);assert.equal(second.adapter.readUi().tab,'comments');assert.equal(second.state().frame.route,'comments');assert.equal(second.calls.filter(call=>call[0]==='initial').length,1);
});
test('throwing native transition effects do not roll back committed canonical UI or replay effects',()=>{
 const h=harness();h.setRouteEffect(()=>{throw new Error('native effect failed');});assert.throws(()=>h.adapter.changeUi({tab:'prototype'}),/native effect failed/);assert.equal(h.adapter.readUi().tab,'prototype');assert.equal(h.state().frame.route,'prototype');
 assert.equal(h.adapter.changeUi({tab:'prototype'}),false);assert.equal(h.calls.filter(call=>call[0]==='route').length,1);
});
test('React owns actual Inspector tablist ARIA, visible choices and roving focus metadata after native owner retirement',()=>{
 const h=harness({store:inspectorFrameStore}),element=createElement(InspectorFrame,{toolbar:null,zoom:null,history:null});
 const render=()=>{inspectorFrameStore.getInitialState=inspectorFrameStore.getState;return renderToStaticMarkup(element);};
 const button=(html,id)=>html.match(new RegExp(`<button[^>]*data-inspector-tab="${id}"[^>]*>`))?.[0]||'';
 let html=render();assert.match(html,/class="inspector-tabs" role="tablist" aria-orientation="horizontal"/);assert.match(button(html,'design'),/aria-selected="true" tabindex="0"/);assert.match(button(html,'prototype'),/aria-selected="false" tabindex="-1"/);
 h.state().activateTab('prototype');html=render();assert.match(button(html,'design'),/aria-selected="false" tabindex="-1"/);assert.match(button(html,'prototype'),/aria-selected="true" tabindex="0"/);assert.doesNotMatch(html,/aria-pressed=/);
 h.setFrame({activeToolbarMode:'handoff'});h.adapter.publish();h.state().activateTab('dev-plugins');html=render();assert.match(button(html,'design'),/hidden=""/);assert.match(button(html,'prototype'),/hidden=""/);assert.match(button(html,'dev-inspect'),/aria-selected="false" tabindex="-1"/);assert.match(button(html,'dev-plugins'),/aria-selected="true" tabindex="0"/);
 h.state().disconnect();
});


test('outgoing section cancellation precedes canonical route writes for public and silent native ingress',()=>{
 for(const notify of [true,false]){
  const h=harness(),before=h.adapter.readUi();let calls=0,command;
  h.setBeforeRouteEffect((previous,next,context)=>{
   calls++;command=context;assert.equal(previous,before);assert.equal(h.adapter.readUi(),before);
   assert.equal(next.tab,'prototype');assert.equal(next.revision,before.revision+1);
   assert.equal(context.uiRevision,before.revision);assert.equal(context.isCurrent(),true);
  });
  assert.equal(h.adapter.changeUi({tab:'prototype'},{notify}),true);
  assert.equal(calls,1);assert.equal(h.adapter.readUi().tab,'prototype');assert.equal(command.isCurrent(),false);
  assert.equal(h.calls.filter(call=>call[0]==='route').length,notify?1:0);
  assert.equal(h.adapter.changeUi({tab:'prototype'},{notify}),false);assert.equal(calls,1);
 }
});
test('failed pre-route cleanup keeps the old UI revision and does not emit native transition effects',()=>{
 for(const failure of [false,new Error('preview rollback failed')]){
  const h=harness(),before=h.adapter.readUi();
  h.setBeforeRouteEffect(()=>{if(failure instanceof Error)throw failure;return failure;});
  if(failure instanceof Error)assert.throws(()=>h.adapter.changeUi({tab:'prototype'}),/rollback failed/);
  else assert.equal(h.adapter.changeUi({tab:'prototype'}),false);
  assert.equal(h.adapter.readUi(),before);assert.equal(h.calls.filter(call=>call[0]==='route').length,0);
  h.setBeforeRouteEffect(null);assert.equal(h.adapter.changeUi({tab:'comments'}),true);
  assert.equal(h.adapter.readUi().revision,before.revision+1,'A rejected intent cannot consume the next committed revision');
 }
});
test('pre-route reentry cannot write during cancellation or let the older route overwrite new intent',()=>{
 const h=harness(),before=h.adapter.readUi();let calls=0;
 h.setBeforeRouteEffect(()=>{calls++;assert.equal(h.adapter.changeUi({tab:'comments'},{notify:false}),false);assert.equal(h.adapter.readUi(),before);});
 assert.equal(h.adapter.changeUi({tab:'prototype'}),false);assert.equal(calls,1);
 assert.equal(h.adapter.readUi(),before);assert.equal(h.calls.filter(call=>call[0]==='route').length,0);
});
test('pre-route scope retirement cannot publish into the replacement page or actor',()=>{
 for(const key of ['pageId','scopeKey']){
  const h=harness();h.setBeforeRouteEffect(()=>{h.scope[key]='replacement';});
  assert.equal(h.adapter.changeUi({tab:'prototype'}),false);assert.equal(h.adapter.readUi().tab,'design');
  assert.equal(h.calls.filter(call=>call[0]==='route').length,0);
 }
});
test('headless player cancellation hook runs without any Editor presentation or layout read',()=>{
 const h=harness({context:{prototype:true,frameAvailable:false}});let calls=0;
 h.setBeforeRouteEffect((previous,next,context)=>{calls++;assert.equal(context.prototype,true);assert.equal(h.adapter.readUi(),previous);});
 assert.equal(h.adapter.changeUi({tab:'comments'},{notify:false}),true);assert.equal(calls,1);
 assert.deepEqual(h.calls.filter(call=>['frame','layout','resize','scroll','route'].includes(call[0])),[]);
});
