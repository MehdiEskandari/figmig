import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { createLayersReactAdapter } from './viewer-app/layers-react-adapter.js';
const {outputFiles}=await build({stdin:{contents:"export * from './src/features/layers/store'; export * from './src/features/layers/policy'; export {LayersPanel,applyLayerRowFocus,connectLayerDropSurface} from './src/components/organisms/LayersPanel'; export {layersRowRects} from './src/components/molecules/LayersRow'; export {createElement} from 'react'; export {renderToStaticMarkup} from 'react-dom/server';",resolveDir:fileURLToPath(new URL('.',import.meta.url))},bundle:true,write:false,platform:'node',format:'esm',jsx:'automatic',banner:{js:`import {createRequire} from 'node:module'; const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});`}});
const {createLayersStore,layersStore,layerSelectionPaint,layerBranches,layersRowRects,LayersPanel,applyLayerRowFocus,connectLayerDropSurface,createElement,renderToStaticMarkup}=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const row=(id,extra={})=>({id,parentId:null,depth:0,name:id,owner:'document',sourceId:id,glyph:{kind:'static',key:'frame'},hasChildren:false,expanded:false,mask:false,accent:false,visibility:'visible',lock:'unlocked',directlyHidden:false,directlyLocked:false,canRename:true,canDrag:true,canLock:true,canChangeVisibility:true,...extra});
function harness(store=createLayersStore()) {
  const context={scopeKey:'actor:document:branch',pageId:'page-a',active:true,query:''};
  const rows=[row('a',{hasChildren:true}),row('b',{parentId:'a',depth:1}),row('c'),row('virtual',{owner:'virtual',canDrag:false,canLock:false})];
  let selection={directIds:[],paintedIds:[],ancestorIds:[],primaryId:''};const calls=[],projects=[],snapshots=[];
  const target={rowId:'c',parentKey:'page:a',index:0,placement:'before',depth:0};
  const engine={context:()=>context,tree(ids){projects.push([...ids]);const snapshot={rows,totalCount:rows.length,empty:null,validExpandedIds:ids.filter(id=>rows.some(row=>row.id===id&&row.hasChildren)),selection};snapshots.push(snapshot);return snapshot;},selection:()=>selection,
    run(command,scope){calls.push([command,scope]);return true;},dragIds:id=>[id],resolveDrop:()=>target,persistDisclosure:()=>calls.push('persist'),treePublished:(...args)=>calls.push(['tree',...args]),focusCanvas:()=>calls.push('focus'),revealConsumed:id=>calls.push(['reveal',id])};
  store.getState().connect(engine);return {store,state:()=>store.getState(),context,rows,engine,calls,projects,snapshots,target,select(next){selection={...selection,...next};}};
}
const commands=h=>h.calls.filter(call=>Array.isArray(call)&&call[0]?.type);
test('Draw and normal Layers retain separate disclosure while route changes retire transients',()=>{
  const h=harness();h.context.mode='layers';h.state().publishTree();h.state().changeDisclosure({pageId:'page-a',add:['a']});
  h.state().beginRename('b');const rename=h.state().rename.session;h.context.mode='draw';h.state().isActive();
  assert.equal(h.state().rename,null);assert.equal(h.state().commitRename(rename),false);assert.equal(h.state().rows.size,0);
  assert.equal(h.state().hasExpanded('page-a','a'),false);h.state().changeDisclosure({pageId:'page-a',add:['b']});
  assert.deepEqual(h.state().serializeDisclosure(),[['page-a',['a']]],'Draw disclosure does not replace persisted normal Layers state');
  h.state().publishTree();assert.deepEqual(h.projects.at(-1),['b']);h.state().select('b');assert.equal(commands(h).at(-1)[1].mode,'draw');
  h.context.mode='layers';h.state().isActive();assert.equal(h.state().hasExpanded('page-a','a'),true);assert.equal(h.state().hasExpanded('page-a','b'),false);
  h.state().publishTree();h.state().startDrag('a');const focus=h.state().focus.sequence;h.context.mode='draw';h.state().isActive();
  assert.equal(h.state().drag,null);assert.equal(h.state().isFocusCurrent(focus),false);assert.equal(h.state().drop({x:1,y:1},[]),false);
  h.context.scopeKey='another-document';h.state().isActive();assert.equal(h.state().drawDisclosure.size,0);assert.equal(h.state().disclosure.size,0);
});
test('Draw preview metadata is copied by shape and updated without sharing engine path arrays',()=>{
  const h=harness();h.context.mode='draw';const preview={kind:'paths',viewBox:[0,0,20,30],paths:[{d:'M0 0L20 30',fill:'none',stroke:'#fff',strokeWidth:2}],privateEngine:{secret:true}};
  h.rows[0].drawPreview=preview;h.state().publishTree();const copy=h.state().rows.get('a').drawPreview;
  assert.notEqual(copy,preview);assert.notEqual(copy.paths,preview.paths);assert.equal(copy.privateEngine,undefined);
  preview.paths[0].d='changed';preview.viewBox[2]=99;assert.equal(copy.paths[0].d,'M0 0L20 30');assert.equal(copy.viewBox[2],20);
  const untouched=h.state().rows.get('b');h.state().publishFields([{id:'a',drawPreview:{kind:'color',color:'#f00'}}]);
  assert.equal(h.state().rows.get('a').drawPreview.color,'#f00');assert.equal(h.state().rows.get('b'),untouched);
});
test('Draw uses actual flat React rows and previews, preserving control destinations and disabled capabilities',()=>{
  const h=harness(layersStore);h.context.mode='draw';h.rows.splice(0,h.rows.length,
    row('frame',{name:'Frame <script>',hasChildren:true,expanded:true,canRename:false,canDrag:false,drawPreview:{kind:'image',src:'/preview.png'}}),
    row('local',{owner:'local',sourceId:'pen-1',depth:1,directlyHidden:true,canRename:false,canDrag:false,drawPreview:{kind:'paths',viewBox:[0,0,10,20],paths:[{d:'M0 0L10 20',fill:'none',stroke:'#fff',strokeWidth:2}]}}),
    row('virtual',{owner:'virtual',canLock:false,canRename:false,canDrag:false,drawPreview:{kind:'color',color:'#0f0'}}));
  h.state().publishTree();layersStore.getInitialState=layersStore.getState;const html=renderToStaticMarkup(createElement(LayersPanel));
  assert.match(html,/class="draw-layer-tree"/);assert.equal((html.match(/class="draw-layer-row(?: |")/g)||[]).length,3);assert.doesNotMatch(html,/class="layer-item"|draggable=/);
  assert.match(html,/data-depth="1"/);assert.match(html,/viewBox="0 0 10 20"/);assert.match(html,/stroke-width="2"/);assert.match(html,/Frame &lt;script&gt;/);
  assert.match(html,/data-node-lock="frame"/);assert.match(html,/data-local-object-lock="pen-1"/);assert.match(html,/data-local-object-visibility="pen-1"/);assert.match(html,/data-virtual-node-visibility="virtual"/);
  assert.match(html,/viewBox="0 0 24 24"/,'Draw retains its native hidden-eye icon geometry');
  assert.equal(h.state().beginRename('frame'),false);assert.equal(h.state().startDrag('frame'),false);assert.equal(h.state().lock('virtual'),false);
  layersStore.getState().disconnect();
});
test('inactive context reads and selection updates avoid full projection; activate publishes once',()=>{
  const h=harness();h.context.active=false;for(let i=0;i<10;i++){h.state().isActive();h.state().publishTree();h.state().publishSelection();}assert.equal(h.projects.length,0);
  h.context.active=true;h.state().publishTree();assert.equal(h.projects.length,1);h.select({directIds:['b'],paintedIds:['b'],ancestorIds:['a'],primaryId:'b'});h.state().publishSelection();assert.equal(h.projects.length,1);assert.equal(h.state().rows.get('b').selected,true);
});
test('projection copies only UI metadata and fitted geometry; no engine record aliases',()=>{
  const h=harness();h.rows[1].glyph={kind:'vector',key:'vector',viewBox:[0,0,10,20],paths:[{d:'M0 0L10 20',strokeWidth:1}]};h.rows[1].privateEngineNode={secret:'retained'};h.state().publishTree();const copied=h.state().rows.get('b');
  h.rows[1].name='mutated';h.rows[1].glyph.paths[0].d='invalid';assert.equal(copied.name,'b');assert.equal(copied.glyph.paths[0].d,'M0 0L10 20');assert.equal(copied.privateEngineNode,undefined);assert.ok(Object.isFrozen(copied.glyph.paths[0]));
});
test('selection preserves unchanged row, glyph, order and nested topology references',()=>{
  const h=harness();h.state().publishTree();const before=h.state();h.select({directIds:['b'],paintedIds:['b'],ancestorIds:['a'],primaryId:'b'});h.state().publishSelection();const after=h.state();
  assert.equal(after.rows.get('c'),before.rows.get('c'));assert.equal(after.order,before.order);assert.equal(after.branches,before.branches);assert.equal(after.rows.get('b').glyph,before.rows.get('b').glyph);assert.equal(after.rows.get('a').ancestor,true);
  assert.deepEqual(after.branches[0],{id:'a',children:[{id:'b',children:[]}]});
});
test('identical projection emits no update and a field patch changes only the matching row',()=>{
  const h=harness();h.state().publishTree();let emissions=0;h.store.subscribe(()=>emissions++);h.state().publishTree();assert.equal(emissions,0);const before=h.state();
  h.state().publishFields([{id:'b',name:'New',mask:true,description:'Width 40',presentationRevision:2}]);assert.equal(emissions,1);assert.equal(h.state().rows.get('a'),before.rows.get('a'));assert.equal(h.state().rows.get('b').name,'New');assert.equal(h.state().branches,before.branches);assert.equal(h.projects.length,2);
});
test('query-relevant field changes reproject only while filtering',()=>{
  const h=harness();h.state().publishTree();h.state().publishFields([{id:'b',name:'one'}],{queryAffected:true});assert.equal(h.projects.length,1);h.context.query='one';h.state().publishFields([{id:'b',name:'two'}],{queryAffected:true});assert.equal(h.projects.length,2);
});
test('paint distinguishes direct, expanded descendant and ancestor rows and links only adjacent selected rows',()=>{
  const paint=layerSelectionPaint(['a','b','c','d','e'],{directIds:['b','e'],paintedIds:['b','c','e'],ancestorIds:['a'],primaryId:'b'});
  assert.equal(paint.get('a').ancestor,true);assert.equal(paint.get('b').directSelected,true);assert.equal(paint.get('c').directSelected,false);assert.equal(paint.get('b').linkedBelow,true);assert.equal(paint.get('c').linkedAbove,true);assert.equal(paint.get('e').linkedAbove,false);assert.equal(paint.get('b').tabIndex,0);
});
test('disclosure batches all command ingress and persists per page without a second native owner',()=>{
  const h=harness();h.state().restoreDisclosure([['page-a',['a','removed']],['page-b',['other']]]);h.state().publishTree();assert.deepEqual(h.projects[0],['a','removed']);assert.deepEqual(h.state().serializeDisclosure(),[['page-a',['a']],['page-b',['other']]]);assert.equal(h.calls.filter(value=>value==='persist').length,1);
  h.state().changeDisclosure({pageId:'page-a',add:['b'],remove:['a']});assert.equal(h.state().hasExpanded('page-a','a'),false);assert.equal(h.state().hasExpanded('page-a','b'),true);assert.equal(h.projects.length,1);
  h.state().changeDisclosure({pageId:'page-a',replace:['a']});h.context.pageId='page-b';h.state().isActive();assert.equal(h.state().hasExpanded('page-a','a'),true);h.state().prunePages(['page-a']);assert.deepEqual(h.state().serializeDisclosure(),[['page-a',['a']]]);
});
test('scope replacement clears disclosure, rename, drag and rows on the first cheap context read',()=>{
  const h=harness();h.state().publishTree();h.state().changeDisclosure({pageId:'page-a',add:['a']});h.state().beginRename('b');const session=h.state().rename.session;h.context.scopeKey='other';assert.equal(h.state().isActive(),true);assert.equal(h.state().rename,null);assert.equal(h.state().rows.size,0);assert.deepEqual(h.state().serializeDisclosure(),[]);assert.equal(h.state().commitRename(session),false);assert.equal(commands(h).length,0);assert.equal(h.projects.length,1);
});
test('rename commits once before synchronous native rendering or blur re-enters',()=>{
  const h=harness();h.state().publishTree();h.state().beginRename('b');const session=h.state().rename.session;h.state().editRename('renamed',session);
  h.engine.run=(command,scope)=>{h.calls.push([command,scope]);assert.equal(h.state().commitRename(session),false);h.state().publishTree();return true;};assert.equal(h.state().commitRename(session),true);assert.equal(commands(h).length,1);assert.deepEqual(commands(h)[0],[{type:'rename',id:'b',name:'renamed'},{scopeKey:'actor:document:branch',pageId:'page-a'}]);
});
test('cancelled rename, previous sessions and page ABA events cannot commit into a new rename',()=>{
  const h=harness();h.state().publishTree();h.state().beginRename('b');const first=h.state().rename.session;h.state().cancelRename(first);assert.equal(h.state().commitRename(first),false);
  h.state().beginRename('b');const second=h.state().rename.session;h.state().editRename('stale',first);assert.equal(h.state().rename.value,'b');h.context.pageId='page-b';h.state().isActive();h.context.pageId='page-a';h.state().publishTree();h.state().beginRename('b');assert.equal(h.state().commitRename(second),false);assert.equal(h.state().rename.value,'b');assert.equal(commands(h).length,0);
});
test('removing or disabling the edited row retires input and capability controls reject commands',()=>{
  const h=harness();h.state().publishTree();h.state().beginRename('b');h.state().publishFields([{id:'b',canRename:false}]);assert.equal(h.state().rename,null);assert.equal(h.state().beginRename('b'),false);assert.equal(h.state().lock('virtual'),false);assert.equal(h.state().startDrag('virtual'),false);
  h.state().beginRename('c');h.rows.splice(h.rows.findIndex(row=>row.id==='c'),1);h.state().publishTree();assert.equal(h.state().rename,null);assert.equal(h.state().select('c'),false);
});
test('drag includes native-selected collapsed members and drop plus dragend creates one mutation',()=>{
  const h=harness();h.state().publishTree();h.engine.dragIds=()=>['a','collapsed-child'];assert.equal(h.state().startDrag('a'),true);assert.deepEqual(h.state().drag.ids,['a','collapsed-child']);
  h.state().overDrag({x:20,y:100},[]);assert.equal(h.state().drop({x:20,y:100},[]),true);assert.equal(h.state().endDrag({x:20,y:100},[]),false);assert.equal(commands(h).length,1);assert.equal(commands(h)[0][0].type,'reparent');
});
test('dragend fallback commits pending target while Escape, invalid target and context retirement do not',()=>{
  const h=harness();h.state().publishTree();h.state().startDrag('a');h.state().overDrag({x:20,y:100},[]);h.state().cancelDrag();assert.equal(h.state().endDrag({x:20,y:100},[]),false);
  h.state().startDrag('a');h.engine.resolveDrop=()=>null;assert.equal(h.state().drop({x:20,y:100},[]),false);assert.equal(h.state().drag,null);
  h.engine.resolveDrop=()=>h.target;h.state().startDrag('a');h.state().overDrag({x:20,y:100},[]);assert.equal(h.state().endDrag(),true);assert.equal(commands(h).length,1);
  h.state().startDrag('a');h.context.active=false;assert.equal(h.state().endDrag({x:20,y:100},[]),false);assert.equal(h.state().drag,null);assert.equal(commands(h).length,1);
});
test('scope changes during native projection or selection cannot publish old metadata',()=>{
  const h=harness(),tree=h.engine.tree;h.engine.tree=ids=>{const result=tree(ids);h.context.scopeKey='other';return result;};h.state().publishTree();assert.equal(h.state().rows.size,0);h.engine.tree=tree;h.state().publishTree();h.engine.selection=()=>{h.context.pageId='next';return {directIds:['a'],paintedIds:['a'],ancestorIds:[],primaryId:'a'};};h.state().publishSelection();assert.equal(h.state().rows.size,0);
});
test('reveal tickets stay monotonic and stale scheduled focus/reveal cannot cross context changes',()=>{
  const h=harness();h.state().publishTree();h.select({revealId:'b'});h.state().publishSelection();const first=h.state().reveal.sequence;h.state().consumeReveal(first);h.state().publishSelection();const second=h.state().reveal.sequence;assert.ok(second>first);h.state().consumeReveal(first);assert.equal(h.state().reveal.sequence,second);
  h.state().beginRename('b');const focus=h.state().focus.sequence;h.context.pageId='next';assert.equal(h.state().isFocusCurrent(focus),false);h.state().consumeReveal(second);assert.equal(h.calls.filter(call=>Array.isArray(call)&&call[0]==='reveal').length,1);
});
test('React owns escaped names, real nested rows, fitted SVG, checkbox state and rename controls',()=>{
  const h=harness(layersStore);h.rows[1].name='<script>bad</script>';h.rows[1].glyph={kind:'vector',key:'vector',viewBox:[-2,3,10,20],paths:[{d:'M0 0L10 20',strokeWidth:1.5}]};h.rows[1].mask=true;h.rows[1].directlyHidden=true;h.rows[1].visibility='hidden-direct';h.state().publishTree();layersStore.getInitialState=layersStore.getState;
  let markup=renderToStaticMarkup(createElement(LayersPanel));assert.match(markup,/data-editor-layers="react"/);assert.match(markup,/viewBox="-2 3 10 20"/);assert.match(markup,/&lt;script&gt;bad&lt;\/script&gt;/);assert.equal((markup.match(/role="row"/g)||[]).length,4);assert.match(markup,/data-node-visibility="b"/);assert.match(markup,/Mask/);assert.ok(markup.indexOf('data-node-id="b"')<markup.indexOf('data-node-id="c"'));
  h.state().beginRename('b');markup=renderToStaticMarkup(createElement(LayersPanel));assert.equal((markup.match(/data-layer-rename-input=/g)||[]).length,1);assert.match(markup,/value="&lt;script&gt;bad&lt;\/script&gt;"/);h.state().disconnect();
});
function adapterHarness() {
  let engine;const context={scopeKey:'doc',pageId:'page',active:true,query:''},calls=[];
  const caps=new Map([['a',{canRename:true,canDrag:true,canLock:true,canChangeVisibility:true}],['virtual',{canRename:true,canDrag:false,canLock:false,canChangeVisibility:true}],['c',{canRename:true,canDrag:true,canLock:true,canChangeVisibility:true}]]);
  const names=['publishLayersTree','publishLayersSelection','publishLayersFields','isLayersActive','hasExpandedLayer','changeLayerDisclosure','restoreLayerDisclosure','serializeLayerDisclosure','pruneLayerDisclosurePages','beginLayerRename','cancelLayerRename','isLayerRenaming','isLayersDragging','cancelLayersDrag'];
  const ui=Object.fromEntries(names.map(name=>[name,(...args)=>calls.push([name,...args])]));ui.connectLayers=value=>engine=value;
  const target={rowId:'c',parentKey:'page:page',index:0,placement:'before',depth:0};const options={getContext:()=>context,projectTree:()=>null,getSelection:()=>null,getCapabilities:id=>caps.get(id),runCommand:command=>{calls.push(command);return true;},getDragIds:id=>[id],resolveDrop:()=>target,persistDisclosure(){},treePublished(){},focusCanvas(){},editorUi:ui};
  const adapter=createLayersReactAdapter(options);return {engine,context,calls,caps,adapter,options,target,expected:{scopeKey:'doc',pageId:'page'}};
}
test('native adapter denies callbacks from another sidebar mode before and after membership resolution',()=>{
  const h=adapterHarness();h.context.mode='draw';
  assert.equal(h.engine.run({type:'visibility',id:'a'},h.expected),false);
  const expected={...h.expected,mode:'draw'};assert.equal(h.engine.run({type:'visibility',id:'a'},expected),true);
  let guarded;createLayersReactAdapter({...h.options,getCapabilities:id=>{h.context.mode='layers';return h.caps.get(id);},editorUi:{...h.options.editorUi,connectLayers:engine=>guarded=engine}});
  const before=h.calls.length;assert.equal(guarded.run({type:'lock',id:'a'},expected),false);assert.equal(h.calls.length,before);
  assert.deepEqual(guarded.dragIds('a',expected),[]);
});
test('native adapter rejects stale scope, removed rows, unsupported capabilities and malformed drop targets',()=>{
  const h=adapterHarness();assert.equal(h.engine.run({type:'select',id:'a'},h.expected),true);assert.equal(h.engine.run({type:'lock',id:'virtual'},h.expected),false);assert.equal(h.engine.run({type:'select',id:'removed'},h.expected),false);
  h.context.pageId='next';assert.equal(h.engine.run({type:'rename',id:'a',name:'new'},h.expected),false);h.context.pageId='page';h.context.active=false;assert.deepEqual(h.engine.dragIds('a',h.expected),[]);h.context.active=true;
  assert.equal(h.engine.run({type:'reparent',ids:['a'],primaryId:'a',target:{...h.target,index:-1}},h.expected),false);assert.equal(h.engine.run({type:'reparent',ids:['a'],primaryId:'a',target:h.target},h.expected),true);h.caps.delete('a');assert.equal(h.engine.resolveDrop(['a'],{x:10,y:20},[],h.expected),null);
});
test('native adapter revalidates scope after membership and preserves explicit publication methods',()=>{
  const h=adapterHarness();h.options.getCapabilities=()=>{h.context.scopeKey='other';return {canRename:true};};let guarded;createLayersReactAdapter({...h.options,editorUi:{...h.options.editorUi,connectLayers:value=>guarded=value}});assert.equal(guarded.run({type:'rename',id:'a',name:'new'},h.expected),false);
  h.adapter.publishLayersFields([{id:'a',name:'new'}],{queryAffected:true});assert.deepEqual(h.calls.at(-1),['publishLayersFields',[{id:'a',name:'new'}],{queryAffected:true}]);assert.throws(()=>createLayersReactAdapter({...h.options,editorUi:null}),/Refresh/);assert.throws(()=>createLayersReactAdapter({...h.options,editorUi:{connectLayers(){}}}),/Refresh/);
});
test('focus requests are consumed once and cannot replay after another control or route takes focus',()=>{
  const h=harness();h.state().publishTree();h.state().beginRename('b');const renameFocus=h.state().focus.sequence;assert.equal(h.state().isFocusCurrent(renameFocus),true);h.state().consumeFocus(renameFocus);assert.equal(h.state().focus.target,'none');assert.equal(h.state().isFocusCurrent(renameFocus),false);
  h.state().cancelRename(undefined,{focusCanvas:true});const canvasFocus=h.state().focus.sequence;h.state().applyCanvasFocus(canvasFocus);h.state().applyCanvasFocus(canvasFocus);assert.equal(h.calls.filter(value=>value==='focus').length,1);
  h.context.active=false;h.state().isActive();h.context.active=true;h.state().publishTree();assert.equal(h.state().focus.target,'none');assert.equal(h.state().isFocusCurrent(canvasFocus),false);
});
test('disclosure reads and native mutation ingress retire the old scope before seeding a replacement',()=>{
  const h=harness();h.state().changeDisclosure({pageId:'page-a',add:['a']});h.context.scopeKey='replacement';assert.equal(h.state().hasExpanded('page-a','a'),false);h.state().changeDisclosure({pageId:'page-a',add:['a']});assert.equal(h.state().hasExpanded('page-a','a'),true);
  h.context.scopeKey='third';h.state().changeDisclosure({pageId:'page-a',add:['b']});assert.deepEqual(h.state().serializeDisclosure(),[['page-a',['b']]]);assert.equal(h.projects.length,0);
});

test('blur rename commits preserve the destination focus while explicit Enter/Escape restore canvas',()=>{
  const h=harness();h.state().publishTree();h.state().beginRename('b');h.state().editRename('blur name',h.state().rename.session);assert.equal(h.state().commitRename(),true);assert.equal(h.state().focus.target,'none');
  h.state().applyCanvasFocus(h.state().focus.sequence);assert.equal(h.calls.includes('focus'),false);
  h.state().beginRename('b');h.state().commitRename(undefined,{focusCanvas:true});assert.equal(h.state().focus.target,'canvas');h.state().applyCanvasFocus(h.state().focus.sequence);assert.equal(h.calls.filter(value=>value==='focus').length,1);
  h.state().beginRename('b');h.state().cancelRename();assert.equal(h.state().focus.target,'none');h.state().beginRename('b');h.state().cancelRename(undefined,{focusCanvas:true});assert.equal(h.state().focus.target,'canvas');
});

test('native drag resolution cannot resurrect a retired session or apply an old target to a newer drag',()=>{
  const h=harness();h.state().publishTree();h.state().startDrag('a');h.engine.resolveDrop=()=>{h.context.pageId='next';h.state().isActive();return h.target;};assert.equal(h.state().overDrag({x:10,y:10},[]),false);assert.equal(h.state().drag,null);
  h.context.pageId='page-a';h.state().publishTree();h.state().startDrag('a');h.engine.resolveDrop=()=>{h.state().cancelDrag();h.state().startDrag('c');return h.target;};assert.equal(h.state().drop({x:10,y:10},[]),false);assert.equal(h.state().drag.id,'c');assert.equal(commands(h).length,0);
});

test('actual prototype bridge retains disclosure state without mounting or projecting any editor roots',async()=>{
  const {outputFiles}=await build({entryPoints:[fileURLToPath(new URL('./src/main.tsx',import.meta.url))],bundle:true,write:false,platform:'node',format:'cjs',jsx:'automatic',plugins:[{name:'unmounted-player-renderer',setup(builder){
    builder.onResolve({filter:/^react-dom(?:\/client)?$/},args=>({path:args.path,namespace:'player-renderer'}));
    builder.onLoad({filter:/.*/,namespace:'player-renderer'},()=>({contents:'export const createRoot=()=>{throw Error("Player mounted an editor root")}; export const createPortal=()=>{throw Error("Player mounted an editor portal")}; export const flushSync=callback=>callback();',loader:'js'}));
  }}]});
  const window={},document={documentElement:{dataset:{figmigSurface:'prototype'}},getElementById(id){assert.ok(['share-modal-root','editor-inspector-frame-root','viewer-comments-shell','editor-comments-canvas-root'].includes(id),'Hostless player may inspect only shared Sharing/Comments hosts, never an editor-only root');return null;}};
  vm.runInNewContext(Buffer.from(outputFiles[0].contents).toString(),{window,document,require:createRequire(import.meta.url),module:{exports:{}},exports:{},process,console,setTimeout,clearTimeout,AbortController,URL},{timeout:10000});
  const ui=window.FigmigEditorUI,context={scopeKey:'player-document',pageId:'a',active:true,query:''};let projects=0,commands=0;
  ui.connectLayers({context:()=>context,tree(){projects++;throw Error('Player projected rows');},selection(){projects++;throw Error('Player projected selection');},run(){commands++;return true;},dragIds:()=>[],resolveDrop:()=>null,persistDisclosure(){},treePublished(){},focusCanvas(){throw Error('Player focused editor canvas');}});
  ui.restoreLayerDisclosure([['a',['a','frame']]]);ui.changeLayerDisclosure({pageId:'a',add:['child']},{publish:true});assert.equal(ui.hasExpandedLayer('a','child'),true);
  ui.publishLayersTree();ui.publishLayersSelection();ui.publishLayersFields([{id:'frame',name:'ignored'}]);assert.equal(ui.isLayersActive(),false);assert.equal(ui.beginLayerRename('frame'),false);assert.equal(ui.isLayerRenaming(),null);assert.equal(ui.isLayersDragging(),false);assert.equal(projects,0);assert.equal(commands,0);
  assert.deepEqual(JSON.parse(JSON.stringify(ui.serializeLayerDisclosure())),[['a',['a','frame','child']]]);context.scopeKey='next-player-document';assert.equal(ui.hasExpandedLayer('a','frame'),false);
});
test('six thousand expanded rows retain metadata/topology while selection, hover and fields use their separate owners',()=>{
  const h=harness();h.rows.splice(0,h.rows.length,...Array.from({length:6000},(_,index)=>row(`large-${index}`,{
    parentId:index%20?`large-${index-index%20}`:null,depth:index%20?1:0,hasChildren:index%20===0,expanded:index%20===0,
    glyph:{kind:'vector',key:'vector',viewBox:[0,0,10,10],paths:[{d:`M0 0L${index%10+1} 10`,strokeWidth:1}]},
  })));
  h.state().publishTree();const before=h.state(),topology=before.branches,order=before.order;
  h.engine.tree=()=>{throw Error('A fast publication rebuilt the hierarchy/glyphs');};
  h.select({directIds:['large-201','large-202'],paintedIds:['large-201','large-202'],ancestorIds:['large-200'],primaryId:'large-201'});h.state().publishSelection();
  const selected=h.state();let changed=0;
  for(const [id,value] of before.rows){if(selected.rows.get(id)!==value)changed++;assert.equal(selected.rows.get(id).glyph,value.glyph);}
  assert.equal(changed,4,'Only previous roving row, two selected rows and their ancestor change');assert.equal(selected.branches,topology);assert.equal(selected.order,order);assert.equal(h.projects.length,1);
  const selectionMap=selected.rows;for(let index=0;index<30;index++)h.state().hover(`large-${300+index}`);h.state().hover(null);assert.equal(h.state().rows,selectionMap);assert.equal(h.projects.length,1);
  h.state().publishFields([{id:'large-5999',name:'One changed field',presentationRevision:4}]);const fields=h.state();
  assert.equal(fields.rows.get('large-5999').name,'One changed field');assert.equal(fields.branches,topology);assert.equal(fields.order,order);
  for(const [id,value] of selected.rows)if(id!=='large-5999')assert.equal(fields.rows.get(id),value);
  h.context.scopeKey='next-large-document';assert.equal(h.state().isActive(),true);assert.equal(h.state().rows.size,0);assert.equal(h.projects.length,1);assert.equal(h.state().select('large-201'),false);
});
test('large native membership uses constant per-row capability probes and denies live read-only mutations',()=>{
  const h=adapterHarness();for(let i=0;i<6000;i++)h.caps.set(`large-${i}`,{canRename:true,canDrag:true,canLock:true,canChangeVisibility:true});
  let engine,probes=0,readonly=false;const options={...h.options,getCapabilities(id){probes++;const caps=h.caps.get(id);return !caps?null:readonly?{canRename:false,canDrag:false,canLock:false,canChangeVisibility:false}:caps;},editorUi:{...h.options.editorUi,connectLayers:value=>engine=value}};
  createLayersReactAdapter(options);
  for(let i=0;i<50;i++){assert.equal(engine.run({type:'hover',id:`large-${i}`},h.expected),true);assert.equal(engine.run({type:'select',id:`large-${i}`},h.expected),true);}
  assert.equal(probes,100,'Hover and select each probe only their target, independent of tree size');
  readonly=true;const mutationCalls=h.calls.filter(call=>call.type&&['rename','visibility','lock','reparent'].includes(call.type)).length;
  for(const command of [{type:'rename',id:'large-1',name:'denied'},{type:'visibility',id:'large-1'},{type:'lock',id:'large-1'},{type:'reparent',ids:['large-1'],primaryId:'large-1',target:h.target}])assert.equal(engine.run(command,h.expected),false);
  assert.deepEqual(engine.dragIds('large-1',h.expected),[]);assert.equal(h.calls.filter(call=>call.type&&['rename','visibility','lock','reparent'].includes(call.type)).length,mutationCalls);
  assert.equal(engine.run({type:'select',id:'large-1'},h.expected),true);assert.equal(engine.run({type:'hover',id:'large-1'},h.expected),true);
  h.context.scopeKey='different-actor';const before=probes;assert.equal(engine.run({type:'select',id:'large-1'},h.expected),false);assert.equal(probes,before,'Stale scope fails before membership work');
});
test('scheduled row/canvas/rename focus preserves a newer explicit focus but permits automatic blur of its removed owner',()=>{
  const body={isConnected:true},original={isConnected:true},help={isConnected:true};let activeElement=original;
  const store=createLayersStore({focusEnvironment:()=>({activeElement,body})}),h=harness(store);h.state().publishTree();h.select({primaryId:'b',focusOwned:true});h.state().publishSelection();
  const rowFocus=h.state().focus.sequence;assert.equal(h.state().canApplyFocus(rowFocus),true);activeElement=help;assert.equal(h.state().isFocusCurrent(rowFocus),true);assert.equal(h.state().canApplyFocus(rowFocus),false);h.state().consumeFocus(rowFocus);
  activeElement=original;h.state().beginRename('b');const rename=h.state().focus.sequence;assert.equal(h.state().canApplyFocus(rename),true);activeElement=help;assert.equal(h.state().canApplyFocus(rename),false);
  activeElement=original;h.state().cancelRename(undefined,{focusCanvas:true});const canvas=h.state().focus.sequence;activeElement=help;h.state().applyCanvasFocus(canvas);assert.equal(h.calls.includes('focus'),false);assert.equal(h.state().focus.target,'none');
  activeElement=original;h.state().beginRename('b');h.state().commitRename(undefined,{focusCanvas:true});original.isConnected=false;activeElement=body;const removedOwner=h.state().focus.sequence;assert.equal(h.state().canApplyFocus(removedOwner),true);h.state().applyCanvasFocus(removedOwner);assert.equal(h.calls.filter(value=>value==='focus').length,1);
  const menuItem={isConnected:true,getClientRects:()=>[]};activeElement=menuItem;h.state().beginRename('b');const menuRename=h.state().focus.sequence;activeElement=body;assert.equal(h.state().canApplyFocus(menuRename),true,'Dismissed context-menu actions can still focus the intended rename input');
});

test('selection refresh keeps a pending rename and its caret, then honors Enter during synchronous republish', () => {
  const h = harness();
  h.select({ primaryId: 'b', paintedIds: ['b'], focusOwned: true });
  h.state().publishTree();
  h.state().beginRename('b');
  const pending = h.state().focus;
  h.state().publishSelection();
  assert.equal(h.state().focus, pending, 'selection must not redirect the queued rename to its row');
  h.state().consumeFocus(pending.sequence);
  const session = h.state().rename.session;
  h.state().editRename('my partial name', session);
  h.state().publishTree();
  assert.equal(h.state().focus.target, 'none', 'returning focus to the row would blur the input');
  assert.equal(h.state().rename.value, 'my partial name');
  const run = h.engine.run;
  h.engine.run = (...args) => { h.state().publishTree(); return run(...args); };
  assert.equal(h.state().commitRename(session, { focusCanvas: true }), true);
  assert.equal(h.state().focus.target, 'canvas');
  assert.equal(commands(h).length, 1);
});

test('repeated publications preserve pending focus and scroll, and retire stale reveal requests', () => {
  const h = harness();
  h.state().publishTree();
  h.select({ primaryId: 'a', focusOwned: true, revealId: 'a' });
  h.state().publishSelection();
  const first = h.state();
  h.state().publishSelection();
  h.state().publishTree();
  assert.equal(h.state().focus, first.focus);
  assert.equal(h.state().reveal, first.reveal);
  h.select({ primaryId: 'b', revealId: '' });
  h.state().publishSelection();
  assert.equal(h.state().focus.id, 'b');
  assert.equal(h.state().reveal, null);
  h.state().consumeReveal(first.reveal.sequence);
  assert.equal(h.calls.some(([kind]) => kind === 'reveal'), false);
});

test('tree notification sees a consistent selection and cannot overwrite a newer synchronous selection', () => {
  const h = harness();
  h.select({ primaryId: 'a', paintedIds: ['a'], revealId: 'a' });
  h.engine.treePublished = () => {
    assert.equal(h.state().rows.get('a').selected, true);
    assert.equal(h.state().reveal?.id, 'a');
    h.select({ primaryId: 'b', paintedIds: ['b'], revealId: 'b' });
    h.state().publishSelection();
  };
  h.state().publishTree();
  assert.equal(h.state().rows.get('a').selected, false);
  assert.equal(h.state().rows.get('b').selected, true);
  assert.equal(h.state().reveal.id, 'b');
});


test('collapsing a selected descendant keeps its visible ancestor as the keyboard stop', () => {
  const h = harness();
  h.rows.unshift(row('unrelated'));
  h.select({ primaryId: 'b', paintedIds: ['b'], directIds: ['b'], ancestorIds: ['b', 'a'], focusOwned: true });
  h.state().publishTree();
  h.rows.splice(2, 1);
  h.state().publishTree();
  assert.equal(h.state().rows.get('a').tabIndex, 0);
  assert.equal(h.state().rows.get('a').ancestor, true);
  assert.equal(h.state().rows.get('unrelated').tabIndex, -1);
  assert.equal(h.state().focus.id, 'a');
  h.select({ primaryId: 'c', paintedIds: ['c'], directIds: ['c'], ancestorIds: [] });
  h.state().publishSelection();
  assert.equal(h.state().rows.get('a').ancestor, false);
  assert.equal(h.state().rows.get('a').tabIndex, -1);
  assert.equal(h.state().rows.get('c').tabIndex, 0);
});

test('one disclosure change preserves sibling branches and a deeply nested tree stays stack safe', () => {
  const h = harness();
  h.state().publishTree();
  const before = h.state().branches;
  h.rows.splice(1, 1);
  h.state().publishTree();
  assert.equal(h.state().branches[1], before[1]);
  assert.notEqual(h.state().branches[0], before[0]);
  assert.deepEqual(h.state().branches[0].children, []);
  const deep = layerBranches(Array.from({ length: 6000 }, (_, depth) => ({ id: String(depth), depth })));
  let node = deep[0], count = 0;
  while (node) { count++; node = node.children[0]; }
  assert.equal(count, 6000);
});

test('drag hit testing measures logarithmically and never confuses top padding with the list end', () => {
  let reads = 0, scroll = 0;
  const rows = Array.from({ length: 6000 }, (_, index) => ({
    dataset: { nodeId: String(index), depth: '1' },
    getBoundingClientRect() {
      reads++;
      const top = 10 + index * 24 - scroll;
      return { top, bottom: top + 24, left: 0, height: 24 };
    },
  }));
  const root = { querySelectorAll: () => rows };
  assert.deepEqual(layersRowRects(root, 4), []);
  assert.equal(layersRowRects(root, 355)[0].id, '14');
  scroll = 240;
  assert.equal(layersRowRects(root, 355)[0].id, '24');
  assert.equal(layersRowRects(root, 160000)[0].id, '5999');
  assert.ok(reads <= 52, 'at most 13 measured rows per probe for 6000 rows');
});

test('stable drag placement suppresses redraws but still resolves each event and clears an invalid target', () => {
  const h = harness();
  h.state().publishTree();
  h.state().startDrag('a');
  let renders = 0, probes = 0;
  h.store.subscribe(() => renders++);
  h.engine.resolveDrop = () => { probes++; return { ...h.target }; };
  for (let i = 0; i < 120; i++) h.state().overDrag({ x: 10, y: 12 + i / 80 }, []);
  assert.equal(probes, 120);
  assert.equal(renders, 1);
  h.engine.resolveDrop = () => null;
  assert.equal(h.state().overDrag({ x: 1, y: 2 }, []), false);
  assert.equal(h.state().drag.target, null);
  assert.equal(renders, 2);
});

test('selection refresh updates linked neighbors, direct and inherited paint without retaining old rows', () => {
  const h = harness();
  h.state().publishTree();
  h.select({ primaryId: 'a', paintedIds: ['a','b','c'], directIds: ['a','c'], ancestorIds: ['a'] });
  h.state().publishSelection();
  assert.equal(h.state().rows.get('b').linkedAbove, true);
  assert.equal(h.state().rows.get('b').linkedBelow, true);
  h.select({ primaryId: 'b', paintedIds: ['b'], directIds: ['b'], ancestorIds: ['a'] });
  h.state().publishSelection();
  const b = h.state().rows.get('b');
  assert.equal(b.linkedAbove || b.linkedBelow, false);
  assert.equal(b.directSelected, true);
  assert.equal(h.state().rows.get('a').ancestor, true);
  assert.equal(h.state().rows.get('c').selected, false);
  const before = h.state();
  h.state().publishSelection();
  assert.equal(h.state(), before);
});

test('typing in an expanded 6000-row list touches only the edited row and repeated rename keeps the draft', () => {
  const h = harness();
  h.rows.push(...Array.from({ length: 5996 }, (_, index) => row('extra-' + index)));
  h.state().publishTree();
  const notified = [];
  const cleanups = h.rows.map(({ id }) => h.state().subscribeRow(id, () => notified.push(id)));
  h.state().beginRename('b');
  const { session } = h.state().rename;
  const focus = h.state().focus;
  for (let i = 0; i < 100; i++) h.state().editRename('new name ' + i, session);
  h.state().editRename('new name 99', session);
  h.state().beginRename('b');
  assert.equal(h.state().rename.value, 'new name 99');
  assert.equal(h.state().rename.session, session);
  assert.equal(h.state().focus, focus);
  assert.deepEqual(notified, Array(101).fill('b'));
  cleanups.forEach(cleanup => cleanup());
  h.state().commitRename(session);
  assert.equal(notified.length, 101);
  assert.equal(commands(h)[0][0].name, 'new name 99');
});

test('scoped listeners follow old and new selection, field updates, drag targets and page retirement', () => {
  const h = harness();
  h.state().publishTree();
  const notified = [];
  for (const { id } of h.rows) h.state().subscribeRow(id, () => notified.push(id));
  const check = (...ids) => assert.deepEqual(notified.splice(0).sort(), ids.sort());
  for (const id of ['a', 'c']) {
    h.select({ primaryId: id, directIds: [id], paintedIds: [id] });
    h.state().publishSelection();
    if (id === 'a') check('a');
    else check('a', 'c');
  }
  h.state().publishFields([{ id: 'b', name: 'first' }, { id: 'b', name: 'second' }, { id: 'c', name: 'c' }]);
  check('b');
  h.state().startDrag('a');
  check('a');
  h.state().overDrag({ x: 2, y: 3 }, []);
  check('c');
  h.engine.resolveDrop = () => ({ ...h.target, rowId: 'virtual' });
  h.state().overDrag({ x: 2, y: 6 }, []);
  check('c', 'virtual');
  h.state().cancelDrag();
  check('a', 'virtual');
  h.context.pageId = 'other';
  h.state().isActive();
  check('a', 'b', 'c', 'virtual');
});

test('keyboard rename reveals offscreen layers vertically, without stealing focus after another click', () => {
  const owner = {}, body = {}, doc = { activeElement: owner };
  const h = harness(createLayersStore({ focusEnvironment: () => ({ activeElement: doc.activeElement, body }) }));
  h.state().publishTree();
  const panel = { scrollTop: 500, scrollLeft: 32, clientTop: 0, clientHeight: 240, getBoundingClientRect: () => ({ top: 100 }) };
  const actions = [];
  const input = {
    ownerDocument: doc, isConnected: true, closest: () => null, getClientRects: () => [{}],
    focus(options) { actions.push(['focus', options]); doc.activeElement = input; },
    select() { actions.push('select'); },
  };
  let top = 40;
  const element = {
    closest: () => panel, querySelector: () => input,
    getBoundingClientRect: () => ({ top, bottom: top + 24 }),
  };
  const apply = () => applyLayerRowFocus(h.state(), element, h.state().focus.sequence);
  h.state().beginRename('b');
  apply();
  assert.equal(panel.scrollTop, 440);
  assert.equal(panel.scrollLeft, 32);
  assert.deepEqual(actions, [['focus', { preventScroll: true }], 'select']);
  h.state().cancelRename();
  doc.activeElement = owner;
  top = 354;
  h.state().beginRename('c');
  apply();
  assert.equal(panel.scrollTop, 478);
  h.state().cancelRename();
  doc.activeElement = owner;
  h.state().beginRename('b');
  doc.activeElement = {};
  apply();
  assert.equal(panel.scrollTop, 478);
  assert.equal(actions.length, 4);
  assert.equal(h.state().rename, null, 'a pending input never focused cannot rely on blur to dismiss it');
  assert.deepEqual(commands(h), []);
});

test('row boundaries belong to the following row and dragend uses the latest hit or miss', () => {
  const h = harness();
  h.state().publishTree();
  const rows = ['a', 'b', 'c'].map((nodeId, index) => ({
    dataset: { nodeId },
    getBoundingClientRect: () => ({ top: 32 * index, bottom: 32 * (index + 1), left: 0, height: 32 }),
  }));
  const root = { querySelectorAll: () => rows };
  assert.equal(layersRowRects(root, 63.99)[0].id, 'b');
  assert.equal(layersRowRects(root, 64)[0].id, 'c');
  h.engine.resolveDrop = (_ids, _point, measured) => measured.length ? { ...h.target, rowId: measured[0].id } : null;
  const point = { x: 10, y: 64 };
  h.state().startDrag('a');
  h.state().overDrag(point, [{ id: 'b' }]);
  assert.equal(h.state().endDrag(point, layersRowRects(root, point.y)), true);
  assert.equal(commands(h)[0][0].target.rowId, 'c');
  h.state().startDrag('a');
  h.state().overDrag(point, [{ id: 'b' }]);
  assert.equal(h.state().endDrag(point, []), false);
  assert.equal(commands(h).length, 1, 'a stale guide must not commit a reorder after a fresh miss');
});

test('scroll refreshes one drag guide per frame, nested leaves keep it and a real exit retires it', () => {
  const h = harness();
  h.state().publishTree();
  const events = new Map(), frames = new Map();
  let scrollTop = 0, nextFrame = 0;
  const panel = {
    addEventListener(type, cb) { events.set(type, cb); },
    removeEventListener(type, cb) { if (events.get(type) === cb) events.delete(type); },
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 200, bottom: 96 }),
    ownerDocument: {
      elementFromPoint: () => null,
      defaultView: {
        requestAnimationFrame(fn) { frames.set(++nextFrame, fn); return nextFrame; },
        cancelAnimationFrame(id) { frames.delete(id); },
      },
    },
  };
  const rows = ['a', 'b', 'c'].map((nodeId, index) => ({
    dataset: { nodeId },
    getBoundingClientRect: () => ({ top: 32 * index - scrollTop, bottom: 32 * (index + 1) - scrollTop, left: 0, height: 32 }),
  }));
  const detach = connectLayerDropSurface(panel, { querySelectorAll: () => rows }, h.state);
  const event = { clientX: 48, clientY: 41, stopPropagation() {}, preventDefault() {}, target: null, relatedTarget: null };
  h.engine.resolveDrop = (_ids, _point, measured) => ({ ...h.target, rowId: measured[0].id });
  h.state().startDrag('a');
  const transfer = { dropEffect: 'none' };
  let accepted = false;
  events.get('dragenter')({ ...event, dataTransfer: transfer, preventDefault() { accepted = true; } });
  assert.equal(accepted, true, 'a valid target should accept a quick drop before dragover');
  assert.equal(transfer.dropEffect, 'move');
  const initial = h.state().drag;
  assert.equal(initial.target.rowId, 'b');
  assert.equal(h.state().hover('c'), false, 'row hover should not repaint canvas outlines mid-drag');
  events.get('dragleave')(event);
  assert.equal(h.state().drag, initial, 'a nested control transition should preserve the guide');
  scrollTop = 32;
  for (let i = 0; i < 50; i++) events.get('scroll')();
  assert.equal(frames.size, 1);
  const callback = frames.get(nextFrame);
  frames.clear();
  callback();
  assert.equal(h.state().drag.target.rowId, 'c');
  events.get('scroll')();
  events.get('dragleave')({ ...event, clientX: 205 });
  assert.equal(frames.size, 0);
  assert.equal(h.state().drag.target, null);
  assert.equal(h.state().endDrag(), false);
  assert.deepEqual(commands(h), []);
  h.state().startDrag('a');
  events.get('dragover')(event);
  events.get('scroll')();
  events.get('drop')(event);
  assert.equal(frames.size, 0);
  assert.equal(commands(h).length, 1);
  assert.equal(commands(h)[0][0].target.rowId, 'c');
  detach();
  assert.equal(events.size, 0);
});

test('range disclosure skips repeated open paths, preserves removal precedence and clears on replacement', () => {
  const h = harness();
  const pageId = h.context.pageId;
  const ids = Array.from({ length: 2048 }, (_, i) => 'path-' + i);
  h.state().changeDisclosure({ pageId, add: ids });
  const original = h.state().disclosure;
  const expanded = original.get(pageId);
  let scans = 0;
  expanded[Symbol.iterator] = function () { scans++; return Set.prototype.values.call(this); };
  for (const id of ids) h.state().changeDisclosure({ pageId, add: [id] }, { publish: true, persist: true });
  assert.equal(scans, 0);
  assert.equal(h.state().disclosure, original);
  assert.deepEqual(h.projects, []);
  assert.deepEqual(h.calls, []);
  h.state().changeDisclosure({ pageId, add: ['path-1', 'new'], remove: ['path-1', 'new'] });
  assert.equal(h.state().hasExpanded(pageId, 'path-1'), false);
  assert.equal(h.state().hasExpanded(pageId, 'new'), false);
  assert.equal(h.state().hasExpanded(pageId, 'path-2'), true);
  h.state().changeDisclosure({ pageId, replace: [] });
  assert.equal(h.state().hasExpanded(pageId, 'path-2'), false);
});
