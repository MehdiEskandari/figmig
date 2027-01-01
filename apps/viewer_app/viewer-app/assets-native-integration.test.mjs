import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {build} from 'esbuild';
import {createAssetsReactAdapter,createAssetsPresentation} from './assets-react-adapter.js';
import {createAssetsSourceRevisions} from './assets-source-revisions.js';
import {ASSET_LIBRARY_PRESETS} from './assets-data.js';
const source=readFileSync(new URL('../viewer-app.js',import.meta.url),'utf8');
const section=(start,end)=>{const a=source.indexOf(start),b=source.indexOf(end,a+start.length);assert.ok(a>=0&&b>a,start);return source.slice(a,b);};
const fn=name=>{const a=source.indexOf(`    function ${name}(`),b=source.indexOf('\n    }',a);assert.ok(a>=0&&b>a,name);return source.slice(a,b+6);};
const {outputFiles}=await build({entryPoints:[fileURLToPath(new URL('../src/features/assets/store.ts',import.meta.url))],bundle:true,write:false,platform:'node',format:'esm'});
const {createAssetsStore}=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
function harness({ready=true,prototype=false,publishNavigation=false}={}) {
 const store=createAssetsStore(),state={pageId:'page',sidebarMode:'assets',sidebarTab:'components',query:'',selectedId:'family',pendingScrollNodeId:null,visibleTreeIds:[]},calls=[],frames=[];
 const nodes=new Map([
  {id:'page',type:'PAGE'},{id:'family',type:'COMPONENT_SET',parentId:'page',name:'Button'},
  {id:'default',type:'SYMBOL',parentId:'family',name:'Default'},
  {id:'pressed',type:'SYMBOL',parentId:'family',name:'Pressed'},
  {id:'shape',type:'RECTANGLE',parentId:'default',name:'Shape'},
 ].map(node=>[node.id,node]));
 const entries=[{id:'family',nodeId:'family',kind:'set',name:'Button',pageName:'Page',variantIds:['default','pressed'],propNames:['State'],searchText:'button default pressed'}];
 const info=new Map([[entries[0].id,entries[0]],...['default','pressed'].map(id=>[id,{id,nodeId:id,kind:'variant',parentSetId:'family'}])]);
 let engine,scope='file:main',mutable=true,find=false,draw=false,registryReads=0;
 const editorUi={isSidebarFindVisible:()=>find,connectAssets(value){engine=value;store.getState().connect(value);},publishAssets:()=>store.getState().publish(),publishAssetsSelection:()=>store.getState().publishSelection(),isAssetsActive:()=>store.getState().isActive(),focusAssetsSearch:()=>store.getState().focusSearch(),openAssetsSettings:()=>store.getState().openSettings(),openAssetsDetails:id=>store.getState().openDetails(id),closeAssetsDetails:options=>store.getState().closeDetails(options?.restoreFocus!==false),hasExpandedComponent:id=>store.getState().hasExpanded(id),changeComponentDisclosure:(...args)=>store.getState().changeDisclosure(...args),cancelAssetsDrag:()=>store.getState().cancelDrag()};
 const revisions=createAssetsSourceRevisions({getNode:id=>nodes.get(id),isSource:node=>['SYMBOL','COMPONENT_SET'].includes(node.type)});
 const deps={state,assetsPresentationReady:ready,assetsPublicationFrame:0,prototypePlayerSurface:prototype,assetsCatalogRevision:0,assetsSourceRevisions:revisions,variableCollections:[],nodeById:nodes,componentBrowserEntries:entries,componentBrowserInfoById:info,ASSET_LIBRARY_PRESETS,createAssetsReactAdapter:options=>createAssetsReactAdapter({...options,editorUi}),createAssetsPresentation(options){return createAssetsPresentation({...options,getEntries(){registryReads++;return options.getEntries();}});},window:{FigmigEditorUI:editorUi,requestAnimationFrame:callback=>{frames.push(callback);return frames.length;}},
  fileHeaderContextKey:()=>scope,isDrawModeSidebar:()=>draw,viewerSessionAllowsMutation(){if(!ready)throw Error('bootstrap must not read mutation session before initialization');return mutable;},
  selectionTrail:id=>id==='default'||id==='pressed'?new Set(['family']):new Set(),nodeComponentSummary:node=>node.name,componentVariantLabel:node=>node.name,componentPropChipLabels:values=>values,fmt:value=>Number(value).toLocaleString('en-US'),
  insertComponentInstanceFromBrowser:(...args)=>{calls.push(['insert',...args]);return 'created-instance';},
  focusDocumentSelection(id,options){state.selectedId=id;state.pendingScrollNodeId=options.scroll?id:null;calls.push(['select',id,options]);return true;},navigateSelection(id,options){state.selectedId=id;calls.push(['navigate',id,options]);if(publishNavigation){state.pageId=nodes.get(id)?.pageId||state.pageId;store.getState().publishSelection();}},
  setHoveredNode:id=>calls.push(['hover',id]),openContextMenu:(...args)=>calls.push(['menu',...args]),componentContextMenuItems:id=>[{id,action:'insert-component-instance'}],
  setSidebarModeTab(mode,tab){state.sidebarMode=mode;state.sidebarTab=tab;store.getState().publish();calls.push(['route',mode,tab]);},openVariablesManager:()=>calls.push(['variables']),flashToolHint:(...args)=>calls.push(['hint',...args]),scenePointFromClient:(x,y)=>({worldX:x-10,worldY:y-20}),publishSidebarSection:(...args)=>calls.push(['section',...args]),focusCanvasApplicationTarget:()=>calls.push(['canvas']),
 };
 const code=section('    function getAssetsContext()', '    function getAgentsContext()');
 const native=Function(...Object.keys(deps),`${code}\nreturn {assetsUi,getAssetsContext,getAssetsSelection,scheduleAssetsPublication};`)(...Object.values(deps));
 return {store,state,calls,nodes,entries,info,revisions,frames,native,engine:()=>engine,get registryReads(){return registryReads;},scope:value=>{scope=value;},mutable:value=>{mutable=value;},find:value=>{find=value;},draw:value=>{draw=value;},flush(){while(frames.length)frames.shift()();}};
}
test('native Assets context preserves routing precedence and bootstrap/player avoid all catalog work',()=>{
 const boot=harness({ready:false});assert.equal(boot.native.getAssetsContext().mode,'none');assert.equal(boot.native.getAssetsContext().editable,false);assert.equal(boot.registryReads,0);
 const player=harness({prototype:true});assert.equal(player.native.getAssetsContext().mode,'none');assert.equal(player.registryReads,0);player.native.assetsUi.changeComponentDisclosure({add:['family']},false);assert.equal(player.native.assetsUi.hasExpandedComponent('family'),true);
 const h=harness();assert.equal(h.native.getAssetsContext().mode,'assets');
 for(const field of ['uiMinimized','pageSwitchSettling']){h.state[field]=true;assert.equal(h.native.getAssetsContext().mode,'none');h.state[field]=false;}
 h.state.sidebarMode='agents';assert.equal(h.native.getAssetsContext().mode,'none');h.state.sidebarMode='file';assert.equal(h.native.getAssetsContext().mode,'components');h.state.activeToolbarMode='handoff';assert.equal(h.native.getAssetsContext().mode,'none');h.state.activeToolbarMode='design';h.draw(true);assert.equal(h.native.getAssetsContext().mode,'none');h.draw(false);h.find(true);assert.equal(h.native.getAssetsContext().mode,'none');h.find(false);h.state.sidebarTab='layers';assert.equal(h.native.getAssetsContext().mode,'none');
});
test('real native bridge retains source commands, point conversion, menu selection distinction, hover preference and exact reveal ack',()=>{
 const h=harness();h.store.getState().setQuery('Button');const item=h.store.getState().projection.results[0];h.calls.length=0;
 assert.equal(h.store.getState().insert(item.sourceId,item.sourceVersion,true),true);assert.deepEqual(h.calls[0],['insert','default',{swapSelected:true}]);
 h.state.sidebarMode='file';h.store.getState().changeDisclosure({add:['family']});h.store.getState().publish();h.calls.length=0;h.store.getState().contextMenu('family',12,34,false);assert.equal(h.calls[0][0],'menu');h.calls.length=0;h.store.getState().contextMenu('family',12,34,true);assert.deepEqual(h.calls[0],['navigate','family',{center:false}]);assert.equal(h.calls[1][0],'menu');
 h.store.getState().hover('default');assert.deepEqual(h.calls.at(-1),['hover','default']);h.state.highlightLayersOnHover=false;h.store.getState().hover('default');assert.deepEqual(h.calls.at(-1),['hover',null]);
 h.state.pendingScrollNodeId='default';h.store.getState().selectSource('default');h.store.getState().publishSelection();const ticket=h.store.getState().reveal;assert.equal(ticket.id,'default');h.state.pendingScrollNodeId='pressed';h.store.getState().consumeReveal(ticket.sequence);assert.equal(h.state.pendingScrollNodeId,'pressed');
 h.store.getState().publishSelection();h.store.getState().consumeReveal(h.store.getState().reveal.sequence);assert.equal(h.state.pendingScrollNodeId,null);
});
test('native insertion and drag revalidate source edits; unrelated insertions preserve source dialog',()=>{
 const h=harness();h.store.getState().setQuery('Button');h.store.getState().openDetails('family');const item=h.store.getState().details.item,dialog=h.store.getState().details;
 h.revisions.changed(null,{id:'new-instance',type:'INSTANCE',parentId:'page',symbolId:'default'});h.native.scheduleAssetsPublication();h.flush();assert.equal(h.store.getState().details,dialog);
 const drag=h.store.getState().startDrag(item),before=h.nodes.get('shape'),next={...before,name:'Changed'};h.revisions.changed(before,next);h.nodes.set(next.id,next);h.native.scheduleAssetsPublication();assert.equal(h.store.getState().drop(drag,{x:50,y:70}),false);h.flush();assert.equal(h.store.getState().details,null);assert.equal(h.calls.filter(call=>call[0]==='insert').length,0);
 h.store.getState().openDetails('family');const fresh=h.store.getState().details.item,id=h.store.getState().startDrag(fresh);assert.equal(h.store.getState().drop(id,{x:50,y:70}),true);assert.deepEqual(h.calls.at(-1),['insert','default',{swapSelected:false,worldPoint:{worldX:40,worldY:50}}]);
 h.mutable(false);assert.equal(h.store.getState().insert(fresh.sourceId,fresh.sourceVersion),false);
});
test('native search/settings shortcuts preserve draft and local-only library capabilities',()=>{
 const h=harness();h.store.getState().setQuery('Button');
 const commands=Function('setSidebarModeTab','assetsUi',`${fn('openComponentSearchCommand')}\n${fn('openTeamLibraryCommand')}\nreturn {openComponentSearchCommand,openTeamLibraryCommand};`)((mode,tab)=>{h.state.sidebarMode=mode;h.state.sidebarTab=tab;h.store.getState().publish();},h.native.assetsUi);
 assert.equal(commands.openComponentSearchCommand(),true);assert.equal(h.store.getState().query,'Button');assert.equal(h.store.getState().focus.target,'search');assert.equal(commands.openTeamLibraryCommand(),true);assert.equal(h.store.getState().settingsOpen,true);assert.equal(h.store.getState().focus.id,'team-library');
 h.store.getState().setting('team-library');assert.equal(h.calls.at(-1)[0],'hint');h.store.getState().setting('variables');assert.deepEqual(h.calls.at(-1),['variables']);h.store.getState().setting('local-components');assert.equal(h.state.sidebarMode,'file');assert.equal(h.state.sidebarTab,'components');
});
test('native source metadata ingress is scoped and old Assets UI owners are fully retired',()=>{
 assert.doesNotMatch(source,/state\.(componentExpanded|assetsQuery|assetsComponentDetailsId|assetsComponentDetailsReturnFocusId|assetsComponentDrag|assetsLibrarySettingsOpen)\b|function (renderComponentBrowserRow|renderComponents|renderAssetsPanel|renderAssetsComponentDetails|layerRowMarkup)\(/);
 assert.match(fn('syncNodeRecord'),/assetsSourceRevisions.changed\(previousNode, nextNode\)/);assert.match(fn('updateImageAdjustmentPreviewPaint'),/assetsSourceRevisions.changed\(selected, nextNode\)/);assert.match(fn('replaceVariableDefinitionState'),/publishVariableDefinitionState\(previous, normalized, options\)/);assert.match(fn('publishVariableDefinitionState'),/scheduleAssetsPublication\(\)/);
 assert.match(fn('buildComponentBrowserEntries'),/assetsCatalogRevision\+\+/);assert.match(fn('buildComponentBrowserEntries'),/assetsSourceRevisions.retain\(componentBrowserInfoById.keys\(\)\)/);
 assert.doesNotMatch(fn('getAssetsContext'),/buildComponentBrowserEntries|documentContentRevision|querySelector/);
 assert.match(fn('renderSidebarPanel'),/assetsUi.isAssetsActive\(\)/);assert.match(fn('renderSidebarPanel'),/assetsUi.publishAssets\(\)/);assert.doesNotMatch(fn('openComponentSearchCommand'),/querySelector|assetsQuery/);
});

test('retained native Components navigation uses the typed disclosure owner and preserves first-variant semantics',()=>{
 const h=harness();h.state.sidebarMode='file';h.store.getState().publish();
 const calls=[],deps={state:h.state,assetsUi:h.native.assetsUi,nodeById:h.nodes,componentBrowserInfoById:h.info,
  isComponentSetNode:node=>node?.type==='COMPONENT_SET',renderSidebarPanel:()=>h.store.getState().publish(),
  navigateSelection(id){calls.push(id);h.state.selectedId=id;h.store.getState().publishSelection();},
 };
 const run=Function(...Object.keys(deps),`${fn('runLayerNavigationShortcutCommand')}\nreturn runLayerNavigationShortcutCommand;`)(...Object.values(deps));
 assert.equal(run('layer.expand-or-enter',{key:'Enter'}),true);assert.equal(h.store.getState().hasExpanded('family'),true);assert.deepEqual(calls,[]);
 assert.equal(run('layer.expand-or-enter',{key:'Enter'}),true);assert.deepEqual(calls,['default']);assert.equal(h.store.getState().selection.selectedId,'default');
 assert.equal(run('layer.collapse-or-parent'),true);assert.equal(h.state.selectedId,'family');assert.equal(run('layer.collapse-or-parent'),true);assert.equal(h.store.getState().hasExpanded('family'),false);assert.equal('componentExpanded' in h.state,false);
});

test('native library source navigation republishes retired Assets content on a page change and stays cheap afterward',()=>{
 const h=harness({publishNavigation:true});h.nodes.set('family',{...h.nodes.get('family'),pageId:'source-page'});
 const reads=h.registryReads;assert.equal(h.store.getState().projection.libraries.length,3);assert.equal(h.state.visibleTreeIds.includes('family'),true);
 assert.equal(h.store.getState().library(ASSET_LIBRARY_PRESETS[0].key),true);assert.equal(h.state.pageId,'source-page');assert.equal(h.store.getState().context.pageId,'source-page');assert.equal(h.store.getState().projection.libraries.length,3);assert.equal(h.registryReads,reads+1);
 const libraries=h.store.getState().projection.libraries;h.store.getState().publishSelection();assert.equal(h.store.getState().projection.libraries,libraries);assert.equal(h.registryReads,reads+1);
});
