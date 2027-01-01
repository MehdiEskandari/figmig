import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { createAssetsReactAdapter } from './viewer-app/assets-react-adapter.js';
const {outputFiles}=await build({stdin:{contents:"export * from './src/features/assets/store'; export * from './src/features/assets/policy'; export {AssetsPanel,connectAssetDropSurface} from './src/components/organisms/AssetsPanel'; export {AssetsIcon} from './src/components/atoms/AssetsIcon'; export {createElement} from 'react'; export {renderToStaticMarkup} from 'react-dom/server';",resolveDir:fileURLToPath(new URL('.',import.meta.url))},bundle:true,write:false,platform:'node',format:'esm',jsx:'automatic',banner:{js:`import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});`}});
const {createAssetsStore,assetsStore,handleAssetResultKeydown,scheduleAssetsDetailsDragPassthrough,isolateAssetsButtonActivation,componentNavigation,componentKeyboardAction,trapAssetsDialogTab,AssetsPanel,connectAssetDropSurface,createElement,renderToStaticMarkup}=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const item=(id='family',patch={})=>({id,kind:'set',name:'Button',pageName:'Source',entryVersion:`entry:${id}`,sourceId:'default',sourceVersion:'source:default',canInsert:true,variantCount:2,properties:['State','Size'],...patch});
const row=(id,patch={})=>({...item(id,patch),parentSetId:'',expanded:false,summary:'Summary',chips:['State'],...patch});
function harness(store=createAssetsStore()) {
 const context={scopeKey:'actor:doc:main',pageId:'canvas',mode:'assets',componentQuery:'',catalogRevision:1,editable:true},selection={selectedId:'',parentSetId:'',ancestorIds:[]},calls=[],versions=new Map([['default','source:default'],['pressed','source:pressed']]);
 let exists=true;
 const engine={context:()=>context,project(query,expanded){calls.push(['project',query,[...expanded]]);return {validSetIds:['family'],libraries:query.trim()?[]:[{key:'ios',name:'Preset',components:175,art:'ios',nodeId:'family'}],results:query.trim()&&query!=='missing'?[item()]:[],sections:context.mode==='components'?[{label:'Local components',count:1,rows:[row('family',{expanded:expanded.includes('family')}),...(expanded.includes('family')?[row('default',{kind:'variant',parentSetId:'family',variantCount:0}),row('pressed',{kind:'variant',parentSetId:'family',sourceId:'pressed',sourceVersion:'source:pressed',variantCount:0})]:[])]}]:[],localCount:1,variableCount:2,familyCount:1,variantCount:2,totalComponents:1};},selection:()=>selection,details:id=>exists&&id==='family'?{...item(),description:'Description'}:null,sourceVersion:id=>versions.get(id)||'',run(command,expected){calls.push(['run',command,expected]);if(command.type==='select-source'){selection.selectedId=command.id;selection.parentSetId=['default','pressed'].includes(command.id)?'family':'';}return true;},published:(...args)=>calls.push(['published',...args]),focusCanvas:()=>calls.push(['canvas'])};
 store.getState().connect(engine);return {store,state:()=>store.getState(),context,selection,calls,versions,engine,setExists:value=>{exists=value;}};
}
const projects=h=>h.calls.filter(call=>call[0]==='project').length;
const commands=h=>h.calls.filter(call=>call[0]==='run');
test('closed publications avoid catalog work and active projection caches query/revision/disclosure',()=>{
 const h=harness();assert.equal(projects(h),1);h.state().publish();h.state().publishSelection();assert.equal(projects(h),1);
 h.state().setQuery('Button');assert.equal(projects(h),2);h.state().publish();assert.equal(projects(h),2);
 h.context.mode='none';h.state().publish();h.state().publishSelection();assert.equal(projects(h),2);assert.equal(h.state().projection.results.length,0);
 h.context.mode='assets';h.state().publish();assert.equal(h.state().query,'Button');assert.equal(projects(h),3);h.context.catalogRevision++;h.state().publish();assert.equal(projects(h),4);
});
test('query clear restores search focus while same-scope route changes preserve draft and scope replacement clears it',()=>{
 const h=harness();h.state().setQuery('Button');h.state().openDetails('family');h.context.mode='components';assert.equal(h.state().isActive(),true);assert.equal(h.state().details,null);assert.equal(h.state().query,'Button');
 h.context.mode='assets';h.state().publish();h.state().clearSearch();assert.equal(h.state().query,'');assert.equal(h.state().focus.target,'search');h.state().setQuery('Button');h.context.scopeKey='another';h.state().setQuery('late');assert.equal(h.state().query,'');assert.equal(h.state().details,null);assert.equal(h.state().focus.target,'none');
});
test('projected metadata is detached and identical publications do not emit store changes',()=>{
 const h=harness();h.state().setQuery('Button');let changes=0;h.store.subscribe(()=>changes++);h.state().publish();assert.equal(changes,0);assert.ok(Object.isFrozen(h.state().projection.results[0]));assert.ok(Object.isFrozen(h.state().projection.results[0].properties));
});
test('selection publication keeps result and component row references when disclosure is unchanged',()=>{
 const h=harness();h.state().setQuery('Button');const result=h.state().projection.results[0];h.selection.selectedId='default';h.state().publishSelection();assert.equal(h.state().projection.results[0],result);
 h.context.mode='components';h.state().publish();const row=h.state().projection.sections[0].rows[0],count=projects(h);h.selection.selectedId='family';h.state().publishSelection();assert.equal(h.state().projection.sections[0].rows[0],row);assert.equal(projects(h),count);
 h.selection.selectedId='default';h.selection.parentSetId='family';h.state().publishSelection();assert.equal(h.state().expanded.has('family'),true);assert.equal(h.state().projection.sections[0].rows.length,3);
});
test('focused Components navigation expands, enters, returns to parent, collapses and respects boundaries',()=>{
 const h=harness();h.context.mode='components';h.state().publish();h.selection.selectedId='family';assert.equal(h.state().navigate('family','enter'),true);assert.equal(h.state().expanded.has('family'),true);assert.equal(commands(h).length,0);
 h.state().navigate('family','enter');assert.equal(h.selection.selectedId,'default');assert.equal(h.state().focus.id,'default');h.state().navigate('default','parent');assert.equal(h.selection.selectedId,'family');h.state().navigate('family','parent');assert.equal(h.state().expanded.has('family'),false);
 assert.equal(componentKeyboardAction({key:'ArrowRight'}),'enter');assert.equal(componentKeyboardAction({key:'Enter',isComposing:true}),'');assert.equal(componentKeyboardAction({key:'Enter',metaKey:true}),'');assert.equal(componentNavigation([row('one')],'one','previous').id,'one');assert.equal(componentNavigation([], 'gone','enter'),null);
});
test('native disclosure ingress has one typed owner across page changes and is retired by scope replacement',()=>{
 const h=harness();h.state().changeDisclosure({replace:['family']},false);h.context.pageId='source';assert.equal(h.state().hasExpanded('family'),true);h.state().changeDisclosure({remove:['family'],add:['other']},false);assert.deepEqual([...h.state().expanded],['other']);h.context.scopeKey='branch';assert.equal(h.state().hasExpanded('other'),false);
});
test('details source removal/replacement and page change retire dialog, drag and pending focus',()=>{
 const h=harness();h.state().setQuery('Button');h.state().openDetails('family');const ticket=h.state().focus.sequence;h.setExists(false);h.state().publish();assert.equal(h.state().details,null);assert.equal(h.state().isFocusCurrent(ticket),false);
 h.setExists(true);h.state().openDetails('family');h.versions.set('default','new-source');h.engine.details=()=>({...item(),sourceVersion:'new-source',description:'new'});h.state().publish();assert.equal(h.state().details,null);
 h.state().openDetails('family');h.context.pageId='other';h.state().isActive();assert.equal(h.state().details,null);assert.equal(h.state().focus.target,'none');
});
test('details insert consumes the dialog before synchronous native publication and sends one actual scoped command',()=>{
 const h=harness();h.state().openDetails('family');h.engine.run=(command,expected)=>{h.calls.push(['run',command,expected]);assert.equal(h.state().details,null);h.state().publish();return true;};
 assert.equal(h.state().insert('default','source:default'),true);assert.equal(commands(h).length,1);assert.deepEqual(commands(h)[0][2],{scopeKey:'actor:doc:main',pageId:'canvas'});
});
test('source drag drop plus dragend commits once; Escape and invalidated source never mutate',()=>{
 const h=harness();const id=h.state().startDrag(item());assert.equal(typeof id,'number');h.state().overDrag(id,{x:401,y:202});assert.equal(h.state().drop(id,{x:402,y:203}),true);assert.equal(h.state().endDrag(id,true),false);assert.equal(commands(h).length,1);assert.deepEqual(commands(h)[0][1].point,{x:402,y:203});
 const second=h.state().startDrag(item());h.state().overDrag(second,{x:4,y:2});h.state().cancelDrag();assert.equal(h.state().endDrag(second,true),false);assert.equal(commands(h).length,1);
 const third=h.state().startDrag(item());h.versions.delete('default');assert.equal(h.state().drop(third,{x:4,y:2}),false);assert.equal(h.state().drag,null);assert.equal(commands(h).length,1);
});
test('dragend fallback needs accepted browser copy and a live stage point; leave and stale sessions cannot commit',()=>{
 const h=harness();let id=h.state().startDrag(item());h.state().overDrag(id,{x:4,y:2});assert.equal(h.state().endDrag(id,false),false);assert.equal(commands(h).length,0);
 id=h.state().startDrag(item());h.state().overDrag(id,{x:4,y:2});h.state().leaveDrag(id);assert.equal(h.state().endDrag(id,true),false);
 const stale=h.state().startDrag(item()),fresh=h.state().startDrag(item());assert.equal(h.state().drop(stale,{x:1,y:2}),false);assert.equal(h.state().drag.session,fresh);h.state().overDrag(fresh,{x:4,y:2});assert.equal(h.state().endDrag(fresh,true),true);assert.equal(commands(h).length,1);
});
test('scope replacement during projection, details or drag source validation cannot publish or invoke old work',()=>{
 for(const ingress of ['project','details','sourceVersion']){const h=harness();const original=h.engine[ingress];h.engine[ingress]=(...args)=>{const result=original(...args);h.context.scopeKey='next';return result;};if(ingress==='project'){h.context.catalogRevision++;h.state().publish();assert.equal(h.state().projection.results.length,0);}else if(ingress==='details')assert.equal(h.state().openDetails('family'),false);else assert.equal(h.state().startDrag(item()),null);assert.equal(h.state().details,null);assert.equal(h.state().drag,null);assert.equal(commands(h).length,0);}
});
test('query/results/settings commands cannot cross a suppressed route or stale context',()=>{
 const h=harness();h.state().toggleSettings();assert.equal(h.state().settingsOpen,true);assert.equal(h.state().setting('team-library'),true);assert.equal(h.state().settingsOpen,false);assert.equal(commands(h)[0][1].action,'team-library');h.context.mode='none';assert.equal(h.state().setting('variables'),false);assert.equal(h.state().insert('default','source:default'),false);assert.equal(commands(h).length,1);
});
test('result keyboard handler owns exactly one Enter/Space insert, Alt swap and primary Enter details',()=>{
 for(const fields of [{key:'Enter'},{key:' '},{key:'Enter',altKey:true},{key:' ',altKey:true},{key:'Enter',metaKey:true}]){const calls=[],event={...fields,preventDefault:()=>calls.push('prevent'),stopPropagation:()=>calls.push('stop')};assert.equal(handleAssetResultKeydown(event,{insert:swap=>calls.push(['insert',swap]),details:()=>calls.push('details')}),true);assert.deepEqual(calls.slice(0,2),['prevent','stop']);assert.equal(calls.length,3);assert.deepEqual(calls[2],fields.metaKey?'details':['insert',!!fields.altKey]);}
 for(const fields of [{key:'Enter',isComposing:true},{key:' ',nativeEvent:{isComposing:true}},{key:'ArrowDown'},{key:'Enter',metaKey:true,altKey:true}]){let calls=0;assert.equal(handleAssetResultKeydown({...fields,preventDefault:()=>calls++,stopPropagation:()=>calls++},{insert:()=>calls++,details:()=>calls++}),false);assert.equal(calls,0);}
});
test('details Tab trap wraps in both directions and excludes invisible controls',()=>{
 const doc={activeElement:null},controls=[0,1].map(id=>({id,hidden:false,getClientRects:()=>[{}],focus(){doc.activeElement=this;}})),hidden={hidden:false,getClientRects:()=>[],focus(){throw Error('hidden focus');}},root={ownerDocument:doc,querySelectorAll:()=>[...controls,hidden],focus(){doc.activeElement=this;}};
 let prevented=0;const event=shiftKey=>({key:'Tab',shiftKey,preventDefault:()=>prevented++});trapAssetsDialogTab(event(false),root);assert.equal(doc.activeElement,controls[0]);trapAssetsDialogTab(event(true),root);assert.equal(doc.activeElement,controls[1]);trapAssetsDialogTab(event(false),root);assert.equal(doc.activeElement,controls[0]);assert.equal(prevented,3);
});
test('focus tickets do not steal a newer control, replay after consumption or cross a replaced scope',()=>{
 const body={},origin={},other={};let active=origin;const h=harness(createAssetsStore({focusEnvironment:()=>({activeElement:active,body})}));h.state().openDetails('family');let ticket=h.state().focus.sequence;assert.equal(h.state().canApplyFocus(ticket),true);active=other;assert.equal(h.state().canApplyFocus(ticket),false);h.state().consumeFocus(ticket);assert.equal(h.state().isFocusCurrent(ticket),false);active=body;h.state().openDetails('family');ticket=h.state().focus.sequence;h.context.scopeKey='other';assert.equal(h.state().canApplyFocus(ticket),false);
});
test('native adapter fences live source identity twice and translates only genuine canvas points',()=>{
 let engine;const calls=[],context={scopeKey:'doc',pageId:'page',mode:'assets',editable:true},versions=new Map([['symbol','v1']]);
 const methods=['publishAssets','publishAssetsSelection','isAssetsActive','openAssetsSettings','openAssetsDetails','closeAssetsDetails','hasExpandedComponent','changeComponentDisclosure','cancelAssetsDrag','focusAssetsSearch'];const ui=Object.fromEntries(methods.map(name=>[name,(...args)=>calls.push([name,...args])]));ui.connectAssets=value=>{engine=value;};
 const presentation={project:()=>({}),details:()=>null,sourceVersion:id=>versions.get(id)||'',hasEntry:id=>id==='symbol'};
 const adapter=createAssetsReactAdapter({getContext:()=>context,presentation,getSelection:()=>({}),insert:(...args)=>{calls.push(['insert',...args]);return 'new-instance';},selectSource:id=>calls.push(['select',id]),hover:id=>calls.push(['hover',id]),revealConsumed:(...args)=>calls.push(['reveal',...args]),openContextMenu:(...args)=>calls.push(['context',...args]),library:key=>calls.push(['library',key]),setting:action=>calls.push(['setting',action]),scenePointFromClient:(x,y)=>({worldX:x-10,worldY:y+20}),published(){},focusCanvas(){},editorUi:ui});
 const expected={scopeKey:'doc',pageId:'page'},command={type:'insert',sourceId:'symbol',sourceVersion:'v1',swapSelected:true,point:{x:100,y:50}};
 assert.equal(engine.run(command,expected),true);assert.deepEqual(calls.at(-1),['insert','symbol',{swapSelected:true,worldPoint:{worldX:90,worldY:70}}]);assert.equal(engine.run({...command,point:{x:NaN,y:0}},expected),false);
 versions.set('symbol','replaced');assert.equal(engine.run(command,expected),false);versions.set('symbol','v1');context.editable=false;assert.equal(engine.run(command,expected),false);context.editable=true;
 const old= presentation.sourceVersion;presentation.sourceVersion=id=>{context.scopeKey='new';return old(id);};assert.equal(engine.run(command,expected),false);assert.equal(calls.filter(call=>call[0]==='insert').length,1);
 context.scopeKey='doc';presentation.sourceVersion=old;assert.equal(engine.run({type:'select-source',id:'gone'},expected),false);assert.equal(engine.run({type:'select-source',id:'symbol'},expected),true);assert.equal(engine.run({type:'context-menu',id:'symbol',x:2,y:3},expected),true);assert.equal(engine.run({type:'library',key:'unknown'},expected),false);assert.equal(engine.run({type:'setting',action:'invented'},expected),false);
 assert.deepEqual(calls.at(-1),['context','symbol',2,3,{selectBeforeOpen:false}]);engine.run({type:'context-menu',id:'symbol',x:2,y:3,selectBeforeOpen:true},expected);assert.deepEqual(calls.at(-1),['context','symbol',2,3,{selectBeforeOpen:true}]);
 assert.equal(engine.run({type:'hover',id:'symbol'},expected),false);context.mode='components';assert.equal(engine.run({type:'hover',id:'symbol'},expected),true);assert.deepEqual(calls.at(-1),['hover','symbol']);assert.equal(engine.run({type:'hover',id:'gone'},expected),false);assert.equal(engine.run({type:'hover',id:null},expected),true);engine.revealConsumed('symbol',expected);assert.deepEqual(calls.at(-1),['reveal','symbol',expected]);context.pageId='other';const before=calls.length;engine.revealConsumed('symbol',expected);assert.equal(calls.length,before);adapter.focusAssetsSearch();assert.deepEqual(calls.at(-1),['focusAssetsSearch']);
 adapter.changeComponentDisclosure({add:['family']},false);assert.deepEqual(calls.at(-1),['changeComponentDisclosure',{add:['family']},false]);assert.throws(()=>createAssetsReactAdapter({editorUi:{}}),/Refresh/);
});
test('React renders actual result/detail semantics and escaped metadata without raw HTML',()=>{
 const h=harness(assetsStore);h.engine.details=()=>({...item('family',{name:'<script>unsafe</script>',properties:['<b>prop</b>']}),description:'<img src=x>'});h.state().setQuery('Button');h.state().openDetails('family');assetsStore.getInitialState=assetsStore.getState;
 const markup=renderToStaticMarkup(createElement(AssetsPanel));assert.match(markup,/data-editor-assets="react"/);assert.match(markup,/role="dialog" aria-modal="true"/);assert.match(markup,/&lt;script&gt;unsafe&lt;\/script&gt;/);assert.match(markup,/&lt;img src=x&gt;/);assert.ok(!markup.includes('<script>'));assert.match(markup,/data-assets-component-insert-id="default"/);assert.match(markup,/data-assets-component-details-insert-id="default"/);assert.match(markup,/draggable="true"/);assert.equal((markup.match(/aria-label="Search all libraries"/g)||[]).length,1);h.state().disconnect();
});
test('React Components preserves family/variant rows, one roving owner, selected ancestry and checkbox-free actions',()=>{
 const h=harness(assetsStore);h.context.mode='components';h.selection.selectedId='default';h.selection.parentSetId='family';h.selection.ancestorIds=['family'];h.state().publish();assetsStore.getInitialState=assetsStore.getState;
 const markup=renderToStaticMarkup(createElement(AssetsPanel));assert.match(markup,/role="treegrid" aria-label="Components"/);assert.equal((markup.match(/tabindex="0"/g)||[]).length,1);assert.equal((markup.match(/role="row"/g)||[]).length,3);assert.match(markup,/aria-expanded="true"/);assert.match(markup,/layer-row--accent is-ancestor/);assert.match(markup,/data-component-toggle-id="family"/);assert.match(markup,/data-component-menu-id="pressed"/);assert.match(markup,/class="component-entry-chip"/);h.state().disconnect();
});
test('catalog deletion prunes obsolete typed disclosure without resurrecting source sessions',()=>{
 const h=harness();h.state().changeDisclosure({replace:['family','deleted']},false);h.state().publish();assert.deepEqual([...h.state().expanded],['family']);h.state().openDetails('family');const previous=h.engine.project;h.engine.project=(...args)=>({...previous(...args),validSetIds:[]});h.setExists(false);h.context.catalogRevision++;h.state().publish();assert.deepEqual([...h.state().expanded],[]);assert.equal(h.state().details,null);
});
test('one metadata revision replaces only the changed component row while preserving sibling references',()=>{
 const h=harness();h.context.mode='components';h.selection.parentSetId='family';h.state().publish();const before=h.state().projection.sections[0].rows,project=h.engine.project;
 h.engine.project=(...args)=>{const projection=project(...args);projection.sections[0].rows[1].name='Renamed variant';return projection;};h.context.catalogRevision++;h.state().publish();const after=h.state().projection.sections[0].rows;assert.equal(after[0],before[0]);assert.notEqual(after[1],before[1]);assert.equal(after[2],before[2]);assert.equal(after[1].name,'Renamed variant');
});
test('loss of edit capability retires an active drag before the next canvas event',()=>{
 const h=harness();const id=h.state().startDrag(item());h.state().overDrag(id,{x:20,y:30});h.context.editable=false;h.state().publish();assert.equal(h.state().drag,null);assert.equal(h.state().endDrag(id,true),false);assert.equal(commands(h).length,0);
});
test('session validation cannot close a newer dialog or drag opened by a synchronous native callback',()=>{
 const h=harness();h.state().openDetails('family');const old=h.state().details.session,details=h.engine.details;let once=true;
 h.engine.details=id=>{if(once){once=false;h.state().openDetails('family');return null;}return details(id);};h.state().publish();assert.ok(h.state().details.session>old);h.engine.details=details;
 const oldDrag=h.state().startDrag(item()),sourceVersion=h.engine.sourceVersion;once=true;h.engine.sourceVersion=id=>{if(once){once=false;h.state().startDrag(item());return '';}return sourceVersion(id);};h.state().publish();assert.ok(h.state().drag.session>oldDrag);
});

test('focus search retains the current query and cannot steal a newer control or cross a hidden route',()=>{
 const body={},origin={},other={};let active=origin;const h=harness(createAssetsStore({focusEnvironment:()=>({activeElement:active,body})}));h.state().setQuery('Button');assert.equal(h.state().focusSearch(),true);assert.equal(h.state().query,'Button');const ticket=h.state().focus.sequence;assert.equal(h.state().canApplyFocus(ticket),true);active=other;assert.equal(h.state().canApplyFocus(ticket),false);h.context.mode='components';assert.equal(h.state().focusSearch(),false);assert.equal(h.state().query,'Button');
});
test('selection reveals wait for visible expanded rows, never request focus, and acknowledge exactly the current scoped ticket',()=>{
 const h=harness(),acks=[];h.engine.revealConsumed=(id,scope)=>{acks.push([id,scope]);if(h.selection.revealId===id)h.selection.revealId='';};h.context.mode='components';h.selection.selectedId='pressed';h.selection.parentSetId='family';h.selection.revealId='pressed';h.state().publishSelection();const ticket=h.state().reveal.sequence;assert.equal(h.state().expanded.has('family'),true);assert.equal(h.state().focus.target,'none');h.state().publishSelection();assert.equal(h.state().reveal.sequence,ticket);h.state().consumeReveal(ticket-1);assert.equal(acks.length,0);h.state().consumeReveal(ticket);assert.equal(acks.length,1);assert.deepEqual(acks[0],['pressed',{scopeKey:'actor:doc:main',pageId:'canvas'}]);h.state().publish();assert.equal(h.state().reveal,null);
 h.selection.revealId='not-visible';h.state().publish();assert.equal(h.state().reveal,null);assert.equal(h.selection.revealId,'not-visible');h.selection.revealId='family';h.state().publish();const old=h.state().reveal.sequence;h.context.scopeKey='replacement';h.state().consumeReveal(old);assert.equal(acks.length,1);assert.equal(h.state().reveal,null);
});
test('Components hover only targets published rows and context-menu intent distinguishes right-click from More',()=>{
 const h=harness();assert.equal(h.state().hover('family'),false);h.context.mode='components';h.state().publish();assert.equal(h.state().hover('family'),true);assert.equal(h.state().hover('hidden-variant'),false);assert.equal(h.state().hover(null),true);h.state().contextMenu('family',1,2,true);h.state().contextMenu('family',3,4);assert.deepEqual(commands(h).map(call=>call[1]),[{type:'hover',id:'family'},{type:'hover',id:null},{type:'context-menu',id:'family',x:1,y:2,selectBeforeOpen:true},{type:'context-menu',id:'family',x:3,y:4,selectBeforeOpen:false}]);h.context.mode='none';assert.equal(h.state().hover('family'),false);
});
test('Assets native button keys stop only downstream canvas activation and keep the browser default click',()=>{
 for(const key of ['Enter',' ']){let stopped=0;const event={key,stopPropagation:()=>stopped++,preventDefault(){throw Error('Default button activation must remain');}};assert.equal(isolateAssetsButtonActivation(event,true),true);assert.equal(stopped,1);}
 for(const event of [{key:'Enter',metaKey:true},{key:' ',ctrlKey:true},{key:'Enter',isComposing:true},{key:'ArrowRight'}]){assert.equal(isolateAssetsButtonActivation({...event,stopPropagation(){throw Error('Unowned keyboard event');}},true),false);}assert.equal(isolateAssetsButtonActivation({key:'Enter',stopPropagation(){throw Error('Nonbutton');}},false),false);
});
test('bootstrap mounts one Assets owner in the editor and keeps player disclosure without projecting or mounting editor UI',async()=>{
 const vm=await import('node:vm'),{createRequire}=await import('node:module');
 const {outputFiles}=await build({entryPoints:[fileURLToPath(new URL('./src/main.tsx',import.meta.url))],bundle:true,write:false,platform:'node',format:'cjs',jsx:'automatic',plugins:[{name:'assets-bootstrap-renderer',setup(builder){builder.onResolve({filter:/^react-dom(?:\/client)?$/},args=>({path:args.path,namespace:'assets-renderer'}));builder.onLoad({filter:/.*/,namespace:'assets-renderer'},()=>({contents:'export const createRoot=node=>({render:element=>globalThis.__mounts.push([node.id,element.type.name])}); export const createPortal=element=>element; export const flushSync=callback=>callback();',loader:'js'}));}}]});
 for(const player of [false,true]){
   const mounts=[],window={},document={activeElement:null,documentElement:{dataset:{figmigSurface:player?'prototype':'design'}},getElementById:id=>({id,dataset:{}})};
   vm.runInNewContext(Buffer.from(outputFiles[0].contents).toString(),{window,document,__mounts:mounts,require:createRequire(import.meta.url),module:{exports:{}},exports:{},process,console,setTimeout,clearTimeout,AbortController,URL},{timeout:10000});
   const ui=window.FigmigEditorUI;let projections=0,commands=0;const context={scopeKey:'document',pageId:'page',mode:'assets',componentQuery:'',catalogRevision:1,editable:true};
   ui.connectAssets({context:()=>context,project(){projections++;return {validSetIds:['family'],libraries:[],results:[],sections:[],localCount:0,variableCount:0,familyCount:0,variantCount:0,totalComponents:0};},selection:()=>({selectedId:'',parentSetId:'',ancestorIds:[]}),details:()=>null,sourceVersion:()=>'',run(){commands++;return true;},published(){},focusCanvas(){throw Error('Unexpected focus');}});
   ui.changeComponentDisclosure({add:['family']});assert.equal(ui.hasExpandedComponent('family'),true);assert.equal(ui.isAssetsActive(),!player);assert.equal(ui.focusAssetsSearch(),!player);
   ui.publishAssets();ui.publishAssetsSelection();assert.equal(commands,0);assert.equal(projections>0,!player);assert.equal(mounts.filter(([id])=>id==='editor-assets-root').length,player?0:1);
   context.scopeKey='next-document';assert.equal(ui.hasExpandedComponent('family'),false);
 }
});

test('details preview drag preserves its mounted dialog, releases backdrop hit-testing, restores on cancel and closes on one accepted drop',async()=>{
 const h=harness(assetsStore);h.state().setQuery('Button');h.state().openDetails('family');assetsStore.getInitialState=assetsStore.getState;
 const detailSession=h.state().details.session,render=()=>renderToStaticMarkup(createElement(AssetsPanel));let drag=h.state().startDrag(h.state().details.item);
 assert.equal(h.state().details.session,detailSession);assert.doesNotMatch(render(),/assets-component-details-backdrop is-dragging/,'Dragstart must keep source hit-testing intact before the deferred effect');assert.match(render(),/data-assets-component-details-dialog/);
 h.state().cancelDrag();assert.equal(h.state().details.session,detailSession);assert.doesNotMatch(render(),/assets-component-details-backdrop is-dragging/);
 drag=h.state().startDrag(h.state().details.item);h.state().overDrag(drag,{x:210,y:310});assert.equal(h.state().drop(drag,{x:210,y:310}),true);assert.equal(h.state().endDrag(drag,true),false);assert.equal(h.state().details,null);assert.equal(commands(h).length,1);assert.doesNotMatch(render(),/assets-component-details-backdrop/);
 const {readFileSync}=await import('node:fs'),css=readFileSync(new URL('./viewer.css',import.meta.url),'utf8');assert.match(css,/\.assets-component-details-backdrop\.is-dragging\s*\{\s*pointer-events:\s*none;/);h.state().disconnect();
});

test('cross-page library source navigation republishes retired Assets rows but ordinary selection never reprojects them',()=>{
 const h=harness(),run=h.engine.run;h.engine.run=(command,expected)=>{const result=run(command,expected);if(command.type==='library'){h.context.pageId='source-page';h.selection.selectedId='family';h.state().publishSelection();}return result;};const initial=projects(h);assert.equal(h.state().library('ios'),true);assert.equal(h.state().context.pageId,'source-page');assert.equal(h.state().projection.libraries.length,1);assert.equal(h.state().projection.libraries[0].nodeId,'family');assert.equal(projects(h),initial+1);
 const projection=h.state().projection;h.selection.selectedId='default';h.state().publishSelection();assert.equal(h.state().projection,projection);assert.equal(projects(h),initial+1);
 h.state().setQuery('Button');const searching=projects(h);h.context.pageId='another-page';h.state().publishSelection();assert.equal(h.state().query,'Button');assert.equal(h.state().projection.results[0].id,'family');assert.equal(projects(h),searching+1);
});

test('details backdrop passthrough waits for native drag initialization and canceled/stale frames cannot affect a later session',()=>{
 const frames=new Map(),activated=[];let sequence=0,current=1;const actions={requestFrame:callback=>{frames.set(++sequence,callback);return sequence;},cancelFrame:id=>frames.delete(id),isCurrent:id=>id===current,activate:id=>activated.push(id)},run=()=>{const [id,callback]=frames.entries().next().value;frames.delete(id);callback();};
 let cancel=scheduleAssetsDetailsDragPassthrough(1,actions);assert.equal(activated.length,0);run();assert.equal(activated.length,0);run();assert.deepEqual(activated,[1]);cancel();
 current=2;cancel=scheduleAssetsDetailsDragPassthrough(2,actions);run();const stale=[...frames.values()][0];cancel();current=3;stale();assert.deepEqual(activated,[1]);assert.equal(frames.size,0);
 cancel=scheduleAssetsDetailsDragPassthrough(3,actions);current=null;run();assert.equal(frames.size,0);assert.deepEqual(activated,[1]);cancel();
});
test('a fast asset drop immediately after dragenter uses the release point and rejects unowned drags', () => {
  const h = harness();
  const events = new Map();
  const target = {
    addEventListener(type, fn) { events.set(type, fn); },
    removeEventListener(type, fn) { if (events.get(type) === fn) events.delete(type); },
  };
  const detach = connectAssetDropSurface({ ...target, ownerDocument: target, classList: { remove() {} } }, h.state);
  let accepted = false;
  const event = {
    clientX: 300, clientY: 210, dataTransfer: { dropEffect: 'none', getData: () => 'default' },
    preventDefault() { accepted = true; }, stopPropagation() {},
  };
  events.get('dragenter')(event);
  assert.equal(accepted, false);
  const session = h.state().startDrag(item());
  events.get('dragenter')(event);
  assert.equal(accepted, true);
  assert.equal(event.dataTransfer.dropEffect, 'copy');
  assert.equal(commands(h).length, 0);
  events.get('drop')({ ...event, clientX: 320 });
  assert.equal(h.state().endDrag(session, true), false);
  assert.equal(commands(h).length, 1);
  assert.deepEqual(commands(h)[0][1].point, { x: 320, y: 210 });
  detach();
  assert.equal(events.size, 0);
});
