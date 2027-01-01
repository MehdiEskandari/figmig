import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {createVisibilityLockUtils} from '../core/visibility-lock-utils.js';
import {sectionParentAcceptsSection} from './section-lifecycle-utils.js';
const source=readFileSync(new URL('../viewer-app.js',import.meta.url),'utf8');
const section=(start,end)=>{const a=source.indexOf(start),b=source.indexOf(end,a+start.length);assert.ok(a>=0&&b>a,start);return source.slice(a,b);};
const execute=(code,name,deps)=>Function(...Object.keys(deps),`${code}\nreturn ${name};`)(...Object.values(deps));
test('actual Layers context activates Draw on its native route while keeping host/find/agent guards',()=>{
 const state={pageId:'p',query:'q',sidebarMode:'assets',sidebarTab:'components',activeToolbarMode:'illustration'};
 let draw=true,player=false,ready=true,find=false;
 const read=()=>execute(section('    function getLayersContext()','    function getLayersSelection('),'getLayersContext',{
  state,fileHeaderContextKey:()=> 'actor:doc',layersUseDrawMode:()=>draw,layersPresentationReady:ready,prototypePlayerSurface:player,
  window:{FigmigEditorUI:{isSidebarFindVisible:()=>find}},
 })();
 assert.deepEqual(read(),{scopeKey:'actor:doc',pageId:'p',query:'q',mode:'draw',active:true});
 find=true;assert.equal(read().active,false);find=false;state.sidebarMode='agents';assert.equal(read().active,false);
 state.sidebarMode='file';player=true;assert.equal(read().active,false);player=false;ready=false;assert.equal(read().active,false);ready=true;
 draw=false;state.sidebarTab='layers';assert.equal(read().mode,'layers');assert.equal(read().active,true);state.pageSwitchSettling=true;assert.equal(read().active,false);
});
test('early Layers route reads state without touching later Draw helper initialization',()=>{
 const state={activeToolbarMode:'illustration',activeDrawTool:'pen'};
 const read=execute(section('    function layersUseDrawMode()','    const layersPresentation ='),'layersUseDrawMode',{state});
 for(const tool of ['pen','brush','pencil']){state.activeDrawTool=tool;assert.equal(read(),true);}
 state.activeDrawTool='rectangle';assert.equal(read(),false);state.activeDrawTool='pen';state.activeToolbarMode='design';assert.equal(read(),false);
 // The actual first adapter getter must remain safe while the later const
 // destructuring is still in its temporal dead zone.
 const getter=section('    function getLayersContext()','    function getLayersSelection(');
 assert.doesNotMatch(getter,/isDrawModeSidebar\(/);
 const ctx=Function('state','layersPresentationReady','prototypePlayerSurface','window','fileHeaderContextKey',`${section('    function layersUseDrawMode()','    const layersPresentation =')}\n${getter}\nreturn getLayersContext(); const isDrawModeSidebar=()=>true;`)(state,false,false,{FigmigEditorUI:{isSidebarFindVisible:()=>false}},()=> 'scope');
 assert.equal(ctx.active,false);assert.equal(ctx.mode,'layers');
});
test('actual Draw root membership preserves newest local pens before native document order',()=>{
 const state={localObjects:[{id:'one',pageId:'p',kind:'pen'},{id:'skip',pageId:'p',kind:'text'},{id:'two',pageId:'p',kind:'pen'},{id:'foreign',pageId:'other',kind:'pen'}]};
 const locals=new Map(state.localObjects.map(item=>[item.id,item]));
 const byId=new Map([['local:one',{id:'local:one',layerSelectionKind:'local',layerLocalObjectId:'one'}],['local:two',{id:'local:two',layerSelectionKind:'local',layerLocalObjectId:'two'}],['frame',{id:'frame',type:'FRAME'}],['p',{id:'p',type:'PAGE'}]]);
 const roots=execute(section('    function nodeHasDrawModeLayerPreview(','    function projectDrawModeLayersTree('),'rootDrawModeLayerIdsForPage',{
  state,layerTreeLocalId:id=>'local:'+id,displayLayerOrder:ids=>[...ids],localObjectForId:id=>locals.get(id),currentPage:()=>({id:'p'}),hasVectorData:()=>false,
 });
 const tree={byId,roots:['frame','local:one']},matches={get:id=>byId.has(id)};
 assert.deepEqual(roots({id:'p'},tree,matches),['local:two','local:one','frame']);
 state.localObjects=[];tree.roots=[];assert.deepEqual(roots({id:'p'},tree,matches),['p']);
});
test('actual Draw rendering publishes typed UI order without scraping or replacing rendered HTML',()=>{
 const calls=[];const render=execute(section('    function renderDrawModeLayers()','    function flushPendingSidebarScroll()'),'renderDrawModeLayers',{
  layersUi:{publishLayersTree:()=>calls.push('publish')},flushPendingSidebarScroll:()=>calls.push('reveal'),
  el:new Proxy({},{get(){throw Error('Draw React render must not touch native markup');}}),
 });
 render();assert.deepEqual(calls,['publish','reveal']);
 assert.doesNotMatch(section('    function drawModeLayerPreviewForLocalObject(','    function flushPendingSidebarScroll()'),/<svg|<div|innerHTML|querySelectorAll/);
});
function dropHarness(){
 const nodes=new Map([{id:'a',type:'FRAME'},{id:'child',parentId:'a',type:'RECTANGLE'},{id:'b',type:'FRAME'},{id:'instance',type:'INSTANCE'},{id:'virtual',layerVirtual:true,type:'RECTANGLE'}].map(n=>[n.id,n]));
 const tree={byId:nodes,roots:['a','b','instance','virtual'],childrenById:new Map([['a',['child']]])};
 const rows=[...nodes.values()].map((n,i)=>({id:n.id,depth:n.parentId?1:0,left:0,top:i*24,bottom:i*24+24,height:24}));
 const code=section('    function layerAcceptsChildren','    function reparentLayerNodes')
   + section('    function sidebarLayerDropDepthFromPoint','    function commitInspectorTextContentDraft');
 const drop=execute(code,'sidebarLayerDropTargetFromPoint',{
   ...createVisibilityLockUtils({getNodeById:id=>nodes.get(id)}),sectionParentAcceptsSection,
   nodeById:nodes,localObjectForId:()=>null,localObjectAcceptsChildren:()=>true,
   isContainerSelectionNode:n=>['FRAME','INSTANCE','SECTION'].includes(n.type),
   sceneKeyForLayerTreeNode:n=>n?'document:'+n.id:'',layerTreeIdForSceneKey:key=>key.replace('document:',''),displayLayerOrder:ids=>ids,
 });
 return {nodes,tree,rows,drop:(x,y,ids=['a'])=>drop(x,y,tree,ids,rows)};
}
test('measured row drops preserve before/inside/after and horizontal outdent hierarchy',()=>{
 const h=dropHarness();assert.deepEqual(h.drop(32,49),{rowId:'b',parentKey:'',index:1,depth:0,placement:'before'});
 assert.deepEqual(h.drop(60,60),{rowId:'b',parentKey:'document:b',index:0,depth:1,placement:'inside'});
 assert.deepEqual(h.drop(32,71),{rowId:'b',parentKey:'',index:2,depth:0,placement:'after'});
 assert.deepEqual(h.drop(32,47,['b']),{rowId:'child',parentKey:'',index:1,depth:0,placement:'after'});
 assert.deepEqual(h.drop(60,47,['b']),{rowId:'child',parentKey:'document:a',index:1,depth:1,placement:'after'});
});
test('drop resolver rejects source/descendant/virtual targets and never nests into instances',()=>{
 const h=dropHarness();assert.equal(h.drop(60,12),null);assert.equal(h.drop(60,47),null);assert.equal(h.drop(60,105),null);
 const instance=h.drop(60,84);assert.equal(instance.placement,'after');assert.equal(instance.parentKey,'');
 assert.doesNotMatch(section('    function sidebarLayerDropTargetFromPoint','    function commitInspectorTextContentDraft'),/querySelector|getBoundingClientRect|\.dataset|HTMLElement/);
 const mutation=section('    function reparentLayerNodes','    function structuralMutationFinalize');assert.match(mutation,/layerNodeLockState\(targetLayerNode, layerTree\.byId\)\.effectiveLocked/);
});
test('drop previews reject a locked frame, its descendants, and a locked destination',()=>{
 const h=dropHarness();
 h.nodes.get('a').locked=true;
 assert.equal(h.drop(60,60),null);
 assert.equal(h.drop(60,60,['child']),null);
 assert.equal(h.drop(60,12,['b']),null);
 assert.equal(h.drop(60,47,['b']),null);
 h.nodes.get('a').locked=false;
 assert.equal(h.drop(60,60,['child']).parentKey,'document:b');
});
function renameHarness(){
 const nodes=new Map([['node',{id:'node',name:'Original'}],['master',{id:'master',name:'Master'}],['instance',{id:'instance',name:'Instance',override:null}]]);
 const local={id:'local',label:'Local'};const tree={byId:new Map([...nodes,['virtual',{id:'virtual',name:'Master',layerVirtual:true,layerSourceNodeId:'master',layerSelectionTargetId:'instance',layerOverridePath:['master']}],['layer-local:local',{id:'layer-local:local',name:'Local',layerSelectionKind:'local',layerLocalObjectId:'local'}]])};
 const calls=[];let mutable=true;
 const deps={state:{},layersUi:{cancelLayerRename:()=>calls.push('cancel')},viewerSessionAllowsMutation:()=>mutable,nodeById:nodes,buildLayerTreeForPage:()=>tree,currentPage:()=>({id:'page'}),documentRecordsEquivalent:(a,b)=>JSON.stringify(a)===JSON.stringify(b),persistLocalScene:()=>calls.push('persist'),renderSidebarPanel:()=>calls.push('render'),localObjectForId:()=>local,localObjectKindLabel:()=> 'Local',renameLocalObject(id,name){calls.push('local-history');local.label=name;calls.push('persist');return true;},updateInstanceOverrideEntry(node,path,update){return {...node,override:update(node.override||{})};},updateNodeById(id,change,options){const before=nodes.get(id),next=change(before);if(JSON.stringify(before)!==JSON.stringify(next)){calls.push(['history',options.historyOptions.historyDomain]);nodes.set(id,next);}return nodes.get(id);}};
 const rename=execute(section('    function renameVirtualLayer','    function commitInspectorLayerNameInput'),'applyLayerRename',deps);
 return {nodes,local,tree,calls,rename:(id,name)=>rename(id,name,tree),readonly(){mutable=false;}};
}
test('actual rename command persists changed concrete and virtual records once without mutating the master',()=>{
 const h=renameHarness();assert.equal(h.rename('node',' Renamed '),true);assert.equal(h.nodes.get('node').name,'Renamed');assert.equal(h.calls.filter(c=>c==='persist').length,1);assert.deepEqual(h.calls.filter(Array.isArray),[['history','layers-metadata']]);
 h.calls.length=0;assert.equal(h.rename('virtual','Override'),true);assert.equal(h.nodes.get('instance').override.name,'Override');assert.equal(h.nodes.get('master').name,'Master');assert.equal(h.calls.filter(c=>c==='persist').length,1);assert.deepEqual(h.calls.filter(Array.isArray),[['history','layers-metadata']]);
});
test('no-op/denied names create no persistence/history and local rename retains its single owner',()=>{
 const h=renameHarness();assert.equal(h.rename('node','Original'),false);assert.equal(h.rename('virtual','  '),false);assert.equal(h.rename('layer-local:local','Local'),false);assert.equal(h.calls.filter(c=>c==='persist'||Array.isArray(c)).length,0);
 assert.equal(h.rename('layer-local:local','Changed'),true);assert.equal(h.local.label,'Changed');assert.equal(h.calls.filter(c=>c==='persist').length,1);h.calls.length=0;h.readonly();assert.equal(h.rename('node','Denied'),false);assert.deepEqual(h.calls,[]);
});
test('native selection and field publications do not project the tree or patch React DOM',()=>{
 const selection=section('    function updateLayerSelectionDom','    function moveToPageContextMenuItems');const active=selection.slice(0,selection.indexOf('      if (!el.sidebarNativePanel)'));
 assert.match(active,/layersUi\.publishLayersSelection\(\)/);assert.doesNotMatch(active,/querySelector|publishLayersTree/);
 const draft=section("    immediateLocalPresentation.subscribe('layers',","    immediateLocalPresentation.subscribe('inspector',");assert.match(draft,/patch\.name = entry\.owner === 'document' \? layerTreeDisplayName\(record\)/);assert.match(draft,/patch\.glyph = layersPresentation\.glyph\(record\)/);assert.match(draft,/layersUi\.publishLayersFields\(\[patch\]\)/);assert.doesNotMatch(draft,/patch\.can|layersPresentation\.fields\(/);
 assert.doesNotMatch(source,/state\.(expanded|renamingLayerId|layerRenameCancelledId|sidebarLayerDrag)\b|function renderTreeNode\(/);
 const restore=section('    function restoreLocalScene()','    function setLocalObjects(');assert.match(restore,/state\.localObjects = normalizeLocalObjectsCollection\([\s\S]*?layerTreeCacheByPageId\.clear\(\)/);
});

test('same-frame draft metadata publishes authoritative records without DOM reads or capability changes',()=>{
 let consume;const patches=[];
 const code=section("    immediateLocalPresentation.subscribe('layers',","    immediateLocalPresentation.subscribe('inspector',");
 execute(code,'consume',{consume:null,immediateLocalPresentation:{subscribe(channel,callback){assert.equal(channel,'layers');consume=callback;}},
  state:{visibleTreeIds:['node','layer-local:local']},getLayersContext:()=>({active:true}),layerTreeLocalId:id=>'layer-local:'+id,
  immediateLocalPresentationAccessibilityHint:({record})=>`Name ${record.name||record.label}`,
  layersUi:{publishLayersFields:items=>patches.push(...items)},layersPresentation:{glyph:record=>({kind:'static',key:record.mask?'mask':'frame'})},layerTreeDisplayName:record=>record.name,
  el:{get sidebarNativePanel(){throw Error('React rows must never be DOM patched');}},
  syncSidebarLayerNodeName(){throw Error('normal path must stay typed');},syncLayerRowMaskPresentation(){throw Error('normal path must stay typed');},
 });
 consume({revision:8,derived:{presentationEntries:[{owner:'document',targetId:'node',record:{name:'Draft name',mask:true},changedFields:['name','mask']},{owner:'local',targetId:'local',record:{label:'Local draft'},changedFields:['label']}]}});
 assert.deepEqual(patches,[{id:'node',description:'Name Draft name',presentationRevision:8,name:'Draft name',mask:true,glyph:{kind:'static',key:'mask'}},{id:'layer-local:local',description:'Name Local draft',presentationRevision:8,name:'Local draft'}]);
});

test('typed native commands retain selected-menu convergence, batch controls and mutation permission guards',()=>{
 const state={selectedLayerTreeIds:['a','b']};const records=new Map([['a',{id:'a'}],['b',{id:'b'}],['virtual',{id:'virtual',layerSelectionTargetId:'instance'}]]);const tree={byId:records};let mutable=true;const calls=[];
 const command=execute(section('    function runLayersCommand(','    const layersUi ='),'runLayersCommand',{
  state,buildLayerTreeForPage:()=>tree,currentPage:()=>({id:'page'}),viewerSessionAllowsMutation:()=>mutable,sidebarLayerDragAudit:{},
  navigateLayerTreeSelection(id,active,options){assert.equal(active,tree);state.selectedLayerTreeIds=[id];calls.push(['select',id,options]);},
  layerContextMenuItemsForTreeNode:node=>[{id:node.id}],openContextMenu:(...args)=>calls.push(['menu',...args]),
  setHoveredNode:id=>calls.push(['hover',id]),toggleLayerTreeVisibilitySelection:id=>{calls.push(['visibility',id]);return true;},toggleLayerTreeLockSelection:id=>{calls.push(['lock',id]);return true;},
  focusCanvasApplicationTarget:()=>calls.push('focus'),publishScenePerformanceAuditSnapshot(){},runLayerNavigationShortcutCommand:()=>true,
  applyLayerRename:()=>{calls.push('rename');return true;},renderQuickToolbar(){},renderSidebarPanel(){},reparentLayerNodes:()=>{calls.push('reparent');return true;},
 });
 command({type:'context-menu',id:'a',x:20,y:30});assert.equal(calls.filter(c=>c[0]==='select').length,0);assert.equal(calls[0][4].returnFocusTarget,'canvas-application');
 calls.length=0;command({type:'context-menu',id:'virtual',x:20,y:30});assert.equal(calls[0][0],'select');assert.equal(calls[1][0],'menu');
 command({type:'hover',id:'virtual'});assert.deepEqual(calls.at(-1),['hover','instance']);command({type:'visibility',id:'a'});command({type:'lock',id:'b'});assert.deepEqual(calls.slice(-2),[['visibility','a'],['lock','b']]);
 calls.length=0;mutable=false;for(const type of ['rename','lock','visibility','reparent'])assert.equal(command({type,id:'a'}),false);assert.deepEqual(calls,[]);
 assert.equal(command({type:'select',id:'a',range:true}),true);assert.equal(calls[0][2].range,true);assert.equal(calls.at(-1),'focus');
});
