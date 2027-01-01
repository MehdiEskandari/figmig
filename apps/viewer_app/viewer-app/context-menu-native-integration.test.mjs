import { inspectorSessionHarnessSource } from './inspector-session-test-support.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { createContextMenuNativeOwner } from './context-menu-native-owner.js';
import { normalizeCanvasSelectLayerCandidates, resolveCanvasContextMenuTarget, CANVAS_CONTEXT_MENU_TARGET } from './canvas-context-menu-utils.js';
import { createClipboardTextController } from './clipboard-text-controller.js';
import { createImmediateLocalPresentation } from '../state/immediate-local-presentation.js';
const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
function between(start, end) { const a=source.indexOf(start),b=source.indexOf(end,a+start.length); assert.ok(a>=0&&b>a,start); return source.slice(a,b); }
function native(name, end, dependencies={}) {
  const marker=source.includes(`    async function ${name}(`)?`    async function ${name}(`:`    function ${name}(`;
  return Function(...Object.keys(dependencies),`${between(marker,end)}; return ${name};`)(...Object.values(dependencies));
}
function positionMutationGuard(events, writing = 0) {
  const body = between('    function cancelInspectorPositionBeforeTransition(', '    function getInspectorPositionContext(');
  return Function('events', 'inspectorPositionWriting', `
    let inspectorPositionInteractionId = 'pending-position', inspectorPositionTransitioning = false, inspectorPositionEpoch = 0;
    const inspectorPositionUi = {cancelInteractions(){ events.push('cancel-ui'); inspectorPositionInteractionId = ''; }};
    const inspectorPositionTransactions = {cancel(){ events.push('cancel-transaction'); }};
    ${body};${inspectorSessionHarnessSource({positionInteractionDeclared:true})};return prepareInspectorSessionMutation;`)(events, writing);
}
const {outputFiles}=await build({stdin:{contents:"export {createEditorContextMenuStore} from './src/features/context-menu/store';",resolveDir:fileURLToPath(new URL('..',import.meta.url))},bundle:true,write:false,platform:'node',format:'esm'});
const {createEditorContextMenuStore}=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
const rect={left:10,right:100,top:10,bottom:30,width:90,height:20};
function harness({items=[{action:'copy-as-code-css',id:'node',label:'CSS'}],rootItems,childItems=()=>[],prepare,execute=()=>true,canExecute=()=>true}={}) {
  const scope={available:true,scopeKey:'actor:doc',pageId:'page-a',ownerKey:'selection-a:revision-1'},store=createEditorContextMenuStore(),calls=[];
  const editorUi={connectEditorContextMenu:engine=>store.getState().connect(engine),openEditorContextMenu:request=>store.getState().open(request),closeEditorContextMenu:options=>store.getState().close(options?.restoreFocus),publishEditorContextMenu:()=>store.getState().publish(),isEditorContextMenuOpen:()=>store.getState().isOpen()};
  const owner=createContextMenuNativeOwner({getContext:()=>scope,rootItems:rootItems||(()=>items),childItems,prepare,execute,canExecute,focusCanvas:()=>calls.push('focus'),onError:error=>calls.push(error),editorUi});
  return {scope,store,owner,calls,state:()=>store.getState(),open:(root={kind:'document',id:'node'})=>owner.open(20,30,items,{nativeRoot:root})};
}

test('native context uses authoritative cheap route, selection, mutation and permission scalars; cold/player reads nothing',()=>{
  const body=between('    const contextMenuIdentities =','    function nativeContextMenuRootItems(');
  const state={pageId:'page-a',selectedId:'a',selectedLayerTreeId:'a',selectedLayerTreeIds:['a'],localObjects:[],activeToolbarMode:'design',uiMinimized:false};
  let inspector={tab:'design'},route={mode:'file',tab:'layers'},editable=true,revision=0,reads=0;
  const make=(ready=true,player=false)=>Function('state','sidebarUiValue','inspectorUiValue','fileHeaderContextKey','viewerSessionAllowsMutation','immediateLocalPresentation','contextMenuPresentationReady','prototypePlayerSurface',`let agentsMutationVersion=0,documentContentRevision=0;${body};return {get:getContextMenuContext,mutate(){agentsMutationVersion++;},restore(){documentContentRevision++;}};`)(state,()=>{reads++;return route;},()=>inspector,()=> 'scope',()=>editable,{getRevision:()=>revision},ready,player);
  assert.equal(make(false).get().available,false);assert.equal(make(true,true).get().available,false);assert.equal(reads,0);
  const engine=make(),initial=engine.get();assert.equal(engine.get().ownerKey,initial.ownerKey);
  const changes=[()=>{state.selectedLayerTreeIds=['b'];},()=>{route={mode:'assets',tab:'components'};},()=>{state.activeToolbarMode='handoff';},()=>{inspector={tab:'prototype'};},()=>{editable=false;},()=>{revision++;},()=>engine.mutate(),()=>engine.restore()];
  let key=initial.ownerKey;for(const change of changes){change();assert.notEqual(engine.get().ownerKey,key);key=engine.get().ownerKey;}
});

test('native root resolution uses current local/virtual tree metadata and dedicated component/Inspector/ready generators',()=>{
  const calls=[],record={id:'node'},layer={id:'local:x',layerSelectionKind:'local'},virtual={id:'instance/child',layerVirtual:true};let specific=null;
  const root=native('nativeContextMenuRootItems','    function nativeContextMenuCanExecute(',{componentContextMenuItems:id=>['component',id],readyDevModeContextMenuItems:id=>['ready',id],canvasCollaborationContextMenuItems:candidates=>candidates,layerContextMenuItems:(node,options)=>['document',node,options],inspectorSelectionActionMenuItems:()=>specific,selectedNode:()=>record,nodeById:new Map([['node',record]]),buildLayerTreeForPage:()=>{calls.push('tree');return {byId:new Map([[layer.id,layer],[virtual.id,virtual]])};},currentPage:()=>({id:'page'}),layerContextMenuItemsForTreeNode:node=>[node]});
  assert.deepEqual(root({kind:'components',id:'node'}),['component','node']);assert.deepEqual(root({kind:'ready',id:'node'}),['ready','node']);assert.equal(calls.length,0);
  assert.equal(root({kind:'layer',id:layer.id})[0],layer);assert.equal(root({kind:'layer',id:virtual.id})[0],virtual);
  specific=[{action:'text'}];assert.equal(root({kind:'inspector',id:'node'}),specific);specific=null;assert.equal(root({kind:'inspector',id:'node'})[1],record);
  assert.deepEqual(root({kind:'layer',id:'removed'}),[]);
});

test('native terminal capability gate preserves readonly copy/navigation and denies structural mutations',()=>{
  let editable=false;const can=native('nativeContextMenuCanExecute','    const contextMenuUi =',{viewerSessionAllowsMutation:()=>editable});
  for(const action of ['copy-as-code-css','copy-layer','select-context-layer','reveal-layer','send-to-figma-make'])assert.equal(can({action}),true,action);
  for(const action of ['delete-layer','rename-layer','toggle-layer-visibility','set-thumbnail','insert-component-instance'])assert.equal(can({action}),false,action);
  editable=true;assert.equal(can({action:'delete-layer'}),true);
});

test('actual candidate generator and submenu executor use frozen request hit metadata and Shift selection after UI is consumed',async()=>{
  const select=native('selectLayerContextMenuItems','    function canvasCollaborationContextMenuItems(',{normalizeCanvasSelectLayerCandidates});
  const selections=[];const execute=native('executeSubmenuContextMenuCommand','    async function executeNestedContextMenuCommand(',{setMixedSceneCommandSelection:(ids,options)=>selections.push({ids,options}),toggleMixedSceneCommandSelection:(ids,options)=>selections.push({ids,options})});
  const candidates=[{key:'local:a',id:'local:a',treeId:'local-tree:a',name:'A',locked:true}],items=[{action:'select-layer-menu',label:'Select layer',submenu:true}];
  const h=harness({items,childItems:(_,__,owner)=>select(owner.candidates),execute});h.open({kind:'canvas',candidates});candidates[0].treeId='corrupted';h.state().enter(0,'root:0',rect,true);const key=h.state().surfaces[1].items[0].key;
  assert.equal(await h.state().activate(1,key,{shiftKey:true}),true);assert.equal(h.state().request,null);assert.deepEqual(selections[0].ids,['local-tree:a']);assert.equal(selections[0].options.allowNonMovable,true);
  assert.equal(h.owner.open(1,2,items),false,'Native provenance is required');
});

test('regenerated live menu eligibility and metadata deny stale labels, removed sources and disabled actions',async()=>{
  const items=[{action:'delete-layer',id:'node',label:'Delete'}];let live=items;const calls=[];const h=harness({items,rootItems:()=>live,execute:()=>calls.push('mutated')});
  for(const replacement of [[],[{...items[0],disabled:true}],[{...items[0],label:'Changed'}]]){live=items;h.open();live=replacement;assert.equal(await h.state().activate(0,'root:0'),false);}
  assert.deepEqual(calls,[]);
});

test('native command preparation rebinds only its own synchronous target selection; newer menus and scope ABA retire its async continuation',async()=>{
  let h,guard,finish;h=harness({prepare(){h.scope.ownerKey='normalized-selection';h.owner.publish();},execute:(_,context)=>{guard=context.isCurrent;return new Promise(resolve=>finish=resolve);}});
  h.open();const pending=h.state().activate(0,'root:0');assert.equal(guard(),true,'Own synchronous normalization remains valid');assert.equal(h.state().request,null);
  h.scope.pageId='page-b';h.owner.publish();h.scope.pageId='page-a';h.owner.publish();assert.equal(guard(),false,'Observed A→B→A cannot revive the command');finish(false);assert.equal(await pending,false);
  h.open();const next=h.state().activate(0,'root:0');assert.equal(guard(),true);h.open();assert.equal(guard(),false);const id=h.state().request.id;finish(false);await next;assert.equal(h.state().request.id,id);
});

test('actual root Copy prepares one target selection and forwards the current native guard to the clipboard owner',async()=>{
  const calls=[];const execute=native('executeRootContextMenuCommand','    async function executeSubmenuContextMenuCommand(',{copySelectionCommand:options=>{calls.push(options);return true;}});
  const guard=()=>true;assert.equal(await execute({item:{id:'node',action:'copy-layer'},modifiers:{}},{isCurrent:guard},{candidates:[]}),true);assert.equal(calls.length,1);assert.equal(calls[0].isCurrent,guard);assert.equal(calls[0].cut,false);
});

test('actual native flatten rejects source replacement or retired scope after geometry await, before history or mutation',async()=>{
  for(const retire of ['scope','source','capability']){
    const task=deferred(),node={id:'node'},map=new Map([['node',node]]);let current=true,allowed=true,mutations=0;
    const flatten=native('flattenNodeSelection','    async function outlineStrokeNodeSelection(',{nodeById:map,canFlattenNodeSelection:()=>allowed,fillVectorGeometryForNode:()=>null,flattenedBooleanGeometryForNode:()=>task.promise,compoundFlattenGeometryForNode:()=>null,updateNodeById:()=>mutations++,pushLocalHistorySnapshot:()=>mutations++});
    const pending=flatten('node',{isCurrent:()=>current});if(retire==='scope')current=false;if(retire==='source')map.set('node',{id:'node'});if(retire==='capability')allowed=false;task.resolve({paths:[]});assert.equal(await pending,null);assert.equal(mutations,0,retire);
  }
});

test('actual native text outline rejects a retired geometry result before structural history',async()=>{
  const task=deferred(),node={id:'text',parentId:'frame'},map=new Map([['text',node]]);let current=true,mutations=0;
  const outline=native('outlineStrokeNodeSelection','    function ',{nodeById:map,canOutlineStrokeNodeSelection:()=>true,isTextOutlineStrokeNode:()=>true,textOutlineStrokeGeometriesForNode:()=>task.promise,pushLocalHistorySnapshot:()=>mutations++});
  const pending=outline('text',{isCurrent:()=>current});current=false;task.resolve([{}]);assert.equal(await pending,null);assert.equal(mutations,0);
});

test('actual nested CSS copy forwards lifetime through rejected clipboard fallback and cannot hint or steal newer UI',async()=>{
  const task=deferred(),writes=[],fallbacks=[],hints=[];let current=true;
  const clipboard=createClipboardTextController({navigatorApi:{clipboard:{writeText:value=>{writes.push(value);return task.promise;}}},ownerDocument:{createElement:()=>{fallbacks.push('textarea');return {};}}});
  const copy=native('copyAsCodeCommand','    function copySelectionPropertiesCommand(',{copyAsCodeText:()=>'.node { color: red; }',copyTextToClipboard:clipboard.copyTextToClipboard,flashToolHint:value=>hints.push(value)});
  const execute=native('executeNestedContextMenuCommand',"    document.addEventListener('click'",{MOTION_CONTEXT_KEYFRAME_ACTIONS:{},copyAsCodeCommand:copy});
  const pending=execute({item:{id:'node',action:'copy-as-code-css'},modifiers:{}},{isCurrent:()=>current},{candidates:[]});assert.equal(writes.length,1);current=false;task.reject(Error('denied'));await pending;assert.deepEqual(fallbacks,[]);assert.deepEqual(hints,[]);
});

test('actual PNG raster continuation checks scope before clipboard dispatch',async()=>{
  const task=deferred();let current=true,writes=0,hints=0;
  const copy=native('copyCurrentExportAsPng','    async function copyCurrentExportAsSvg(',{ClipboardItem:class {},navigator:{clipboard:{write:()=>writes++}},buildCurrentFrameExportPayload:()=>({target:{width:10,height:10},svgMarkup:'svg'}),localExportScaleValue:()=>1,localExportPixelSize:()=>({width:10,height:10}),rasterizeSvgMarkupToBlob:()=>task.promise,flashToolHint:()=>hints++});
  const pending=copy({isCurrent:()=>current});current=false;task.resolve({});assert.equal(await pending,false);assert.equal(writes,0);assert.equal(hints,0);
});

test('actual thumbnail guards each network stage and never overwrites a newer preview',async()=>{
  for(const stage of ['flush','post','job-json','poll','get','document-json']){
    const held=deferred(),node={id:'node',pageId:'page'},data={preview:{}},map=new Map([['node',node]]),effects=[];let current=true;
    const wait=(name,value)=>stage===name?held.promise:Promise.resolve(value);
    const apiFetch=url=>{effects.push(url);return url.endsWith('/jobs')?wait('post',{ok:true,json:()=>wait('job-json',{id:'job',status:'pending'})}):wait('get',{ok:true,json:()=>wait('document-json',{thumbnail_url:'late'})});};
    const set=native('setNodeAsThumbnail','    // Container node types',{nodeById:map,canSetNodeAsThumbnail:()=>true,displayRectForNode:()=>({width:20,height:20}),data,roundMetric:value=>value,renderCanvas:()=>effects.push('render'),viewerContext:{documentId:'doc'},window:{FigmaViewerApi:{apiFetch},FigmaViewerRealtime:{}},flushRealtimeBeforeCanonicalJob:()=>wait('flush',null),buildCanonicalThumbnailPayload:()=>({}),pollJobUntilDone:()=>wait('poll',{status:'completed',result:{download_url:'old'}}),console:{warn:()=>effects.push('warning')}});
    const pending=set('node',{isCurrent:()=>current});for(let i=0;i<12;i++)await Promise.resolve();current=false;data.preview={thumbnailUrl:'new'};held.resolve(stage==='post'||stage==='get'?{ok:true,json:()=>Promise.resolve({})}:{});assert.deepEqual(await pending,{updated:false,persisted:false},stage);assert.deepEqual(data.preview,{thumbnailUrl:'new'},stage);assert.equal(effects.filter(value=>value==='render').length,1);assert.ok(!effects.includes('warning'));
  }
});

test('actual revision-pinned handoff abandons late version metadata before cache/head/history or clipboard work',async()=>{
  const task=deferred(),node={id:'node',name:'Layer'},versionHistory={serverRecords:[],serverHeadSeq:2};let current=true,copies=0;
  const link=native('revisionPinnedDevModeReadyNodeLink','    async function copyRevisionPinnedDevModeLink(',{nodeById:new Map([['node',node]]),viewerContext:{documentId:'doc'},window:{FigmaViewerApi:{apiFetch:()=>{}},crypto:{randomUUID:()=> 'op'}},currentDocumentRevision:()=>1,devModeHandoffVersionIds:new Map(),createNamedServerVersion:()=>task.promise,normalizeServerVersionRecord:value=>value,versionHistory,devModeReadyNodeLink:()=>{copies++;return 'url';}});
  const pending=link('node',{isCurrent:()=>current});current=false;task.resolve({id:'version',serverSnapshotSeq:5});assert.equal(await pending,'');assert.equal(versionHistory.serverHeadSeq,2);assert.deepEqual(versionHistory.serverRecords,[]);assert.equal(copies,0);
});

test('successful native Flatten and Outline retain their committed result and success hint after own source publication',async()=>{
  for(const action of ['flatten-selection','outline-stroke'])for(const replacement of ['none','menu','page-aba']){
    let h;const node={id:'node',type:'RECTANGLE',strokes:[{type:'SOLID'}]},map=new Map([['node',node]]),hints=[];let changes=0,persists=0;
    const dependencies={nodeById:map,canFlattenNodeSelection:()=>true,canOutlineStrokeNodeSelection:()=>true,fillVectorGeometryForNode:()=>({fills:[]}),isBooleanGroupNode:()=>false,nodeHasConcreteChildren:()=>false,isTextOutlineStrokeNode:()=>false,outlineVectorGeometryForNode:()=>({}),nodeHasVisibleFill:()=>false,clonePaintList:value=>value,cloneEffectList:value=>value,utils:{clampUnitOpacity:()=>1},persistLocalScene:()=>persists++,vectorNodeFromGeometry:(record,_,options)=>({...record,...options,type:'VECTOR'}),updateNodeById:(id,mutate)=>{const next=mutate(map.get(id));map.set(id,next);changes++;h.scope.ownerKey='changed-by-command';h.owner.publish();if(replacement==='menu')h.open();if(replacement==='page-aba'){h.scope.pageId='page-b';h.owner.publish();h.scope.pageId='page-a';h.owner.publish();}return next;}};
    const flatten=native('flattenNodeSelection','    async function outlineStrokeNodeSelection(',dependencies),outline=native('outlineStrokeNodeSelection','    function ',dependencies);
    const execute=native('executeRootContextMenuCommand','    async function executeSubmenuContextMenuCommand(',{flattenNodeSelection:flatten,outlineStrokeNodeSelection:outline,nodeById:map,outlineStrokeCommandIsSilentNoop:()=>false,flashToolHint:value=>hints.push(value)});
    h=harness({items:[{action,id:'node',label:action}],execute});h.open();assert.equal(await h.state().activate(0,'root:0'),true,`${action}/${replacement}`);assert.equal(changes,1);assert.equal(persists,1);assert.equal(map.get('node').type,'VECTOR');assert.equal(hints.length,replacement==='none'?1:0);if(replacement==='menu')assert.ok(h.state().request);
  }
});

test('actual native Make handoff through the context store retains draft focus and never schedules canvas restoration',async()=>{
  let focused='menu';const execute=native('executeRootContextMenuCommand','    async function executeSubmenuContextMenuCommand(',{openMakeWorkspaceForNode:id=>{assert.equal(id,'node');focused='make-draft';}});
  const h=harness({items:[{action:'send-to-figma-make',id:'node',label:'Send to Figmig Make'}],execute});h.open();assert.equal(await h.state().activate(0,'root:0'),true);assert.equal(focused,'make-draft');assert.equal(h.state().restore,null);assert.deepEqual(h.calls,[]);
});

test('actual native immediate-presentation registration boots and retires local menu and held commands in the same revision',async()=>{
  const errors=[],presentation=createImmediateLocalPresentation({onListenerError:error=>errors.push(error)}),task=deferred();let guard,commits=0;
  const h=harness({execute:async(_,context)=>{guard=context.isCurrent;await task.promise;if(!context.isCurrent())return false;commits++;return true;}});
  Object.defineProperty(h.scope,'ownerKey',{get:()=>String(presentation.getRevision())});
  const registration=source.match(/immediateLocalPresentation\.subscribe\('[^']+', publishContextMenu\);/)?.[0];
  assert.ok(registration,'Native context must subscribe to immediate selection freshness');
  const unsubscribe=Function('immediateLocalPresentation','publishContextMenu',`return ${registration}`)(presentation,h.owner.publish);
  const before={id:'local-a',kind:'rectangle',label:'Before',width:20,height:20},after={...before,label:'After'};
  h.open({kind:'layer',id:'local:a'});const pending=h.state().activate(0,'root:0');assert.equal(guard(),true);
  const updated=presentation.publish({owner:'local',targetId:before.id,previousRecord:before,record:after,source:'local-rename',kind:'metadata',phase:'commit'});
  assert.equal(updated.atomic,true);assert.equal(guard(),false,'Local change retires the held continuation before the next frame');task.resolve();assert.equal(await pending,false);assert.equal(commits,0);
  h.open({kind:'layer',id:'local:a'});assert.ok(h.state().request);
  const undone=presentation.publish({owner:'local',targetId:before.id,previousRecord:after,record:before,source:'local-history',kind:'metadata',phase:'undo'});
  assert.equal(undone.atomic,true);assert.equal(h.state().request,null,'Undo metadata retires visible eligibility synchronously');assert.deepEqual(errors,[]);unsubscribe();
});

test('actual leaf Flatten and Outline use native update history and persist the changed record once, without no-op/denied/retired writes',async()=>{
  for(const action of ['flatten','outline'])for(const mode of ['changed','no-op','denied','retired','position-writing']){
    const before={id:'shape',type:'RECTANGLE',name:'Original',x:10,y:20,width:40,height:30,strokes:[{type:'SOLID'}]},map=new Map([[before.id,before]]),history=[],persisted=[],mirrored=[],positionEvents=[];let refreshes=0;
    const update=native('updateNodeById','    function updateSelectedNode(',{prepareInspectorSessionMutation:positionMutationGuard(positionEvents,mode==='position-writing'?1:0),viewerSessionAllowsMutation:()=>mode!=='denied',nodeById:map,documentRecordsEquivalent:(a,b)=>JSON.stringify(a)===JSON.stringify(b),pushLocalHistorySnapshot:label=>{positionEvents.push('history');history.push({label,before:structuredClone(map.get(before.id))});},nodeMutationNeedsComponentRefresh:()=>false,useIncrementalDerive:false,applyMixedAutoLayoutEntries:entries=>{for(const entry of entries){map.set(entry.nodeId,entry.node);mirrored.push(entry.nodeId);}},pendingSoftDeriveNodeIds:null,refreshAfterNodeMutation:()=>refreshes++});
    const dependencies={nodeById:map,canFlattenNodeSelection:()=>true,canOutlineStrokeNodeSelection:()=>true,fillVectorGeometryForNode:()=>({fills:[],vectorPaths:[{d:'M0 0H40V30H0Z'}]}),isBooleanGroupNode:()=>false,nodeHasConcreteChildren:()=>false,isTextOutlineStrokeNode:()=>false,outlineVectorGeometryForNode:()=>({vectorPaths:[{d:'M0 0H40V30H0Z'}]}),nodeHasVisibleFill:()=>false,clonePaintList:value=>value,cloneEffectList:value=>value,utils:{clampUnitOpacity:()=>1},vectorNodeFromGeometry:(record,geometry,options)=>mode==='no-op'?record:{...record,...options,type:'VECTOR',vectorPaths:geometry.vectorPaths},updateNodeById:update,persistLocalScene:()=>persisted.push(structuredClone(map.get(before.id)))};
    const command=action==='flatten'?native('flattenNodeSelection','    async function outlineStrokeNodeSelection(',dependencies):native('outlineStrokeNodeSelection','    function ',dependencies);
    const result=await command(before.id,{isCurrent:()=>mode!=='retired'});
    if(mode==='changed'){assert.deepEqual(positionEvents.slice(0,3),['cancel-ui','cancel-transaction','history']);assert.equal(result,before.id);assert.equal(history.length,1);assert.deepEqual(history[0].before,before);assert.equal(history[0].label,action==='flatten'?'flatten selection':'outline stroke');assert.deepEqual(persisted,[map.get(before.id)]);assert.equal(persisted[0].type,'VECTOR');assert.deepEqual(mirrored,[before.id]);assert.equal(refreshes,1);}
    else{assert.deepEqual(history,[],`${action}/${mode} history`);assert.deepEqual(persisted,[],`${action}/${mode} persistence`);assert.deepEqual(mirrored,[]);assert.equal(map.get(before.id),before);}
  }
});

test('actual canvas pointerdown→contextmenu→pointerup preserves right-click menus without a latent document click, retaining primary click/drag and pan routing',()=>{
  const state={pageId:'page-a',activeTool:'move',activeMoveTool:'move',activeToolbarMode:'design',selectedId:null,selectedLayerTreeIds:[],nodeDrag:null,spacePanActive:false,vectorEditNodeId:null};
  const map=new Map([['a',{id:'a',pageId:'page-a',type:'RECTANGLE'}],['b',{id:'b',pageId:'page-a',type:'RECTANGLE'}]]),listeners=new Map(),calls=[];
  const select=native('selectLayerContextMenuItems','    function canvasCollaborationContextMenuItems(',{normalizeCanvasSelectLayerCandidates});
  const canvasItems=native('canvasCollaborationContextMenuItems','    function copyAsCodeContextMenuItems(',{viewerShortcutIsMacPlatform:()=>true,selectLayerContextMenuItems:select,contextMenuShortcut:(...keys)=>keys});
  const candidates=['a','b'].map(id=>({key:`document:${id}`,id:`document:${id}`,treeId:id,name:id}));
  const documentItems=node=>[{id:node.id,action:'copy-layer',label:'Copy'}];
  const h=harness({rootItems:owner=>owner.kind==='canvas'?canvasItems(owner.candidates):documentItems(map.get(owner.id)),childItems:(_,__,owner)=>select(owner.candidates)});
  Object.defineProperty(h.scope,'ownerKey',{get:()=>state.selectedId||'empty'});
  const choose=id=>{calls.push(['selection',id]);state.selectedId=id;state.selectedLayerTreeIds=[id];h.owner.publish();};
  const start=native('startNodeDrag','    function duplicateDocumentRootIds(',{state,nodeById:map,nodeSupportsDocumentDrag:node=>!!node,scenePointFromClient:()=>({worldX:10,worldY:10}),selectedDocumentDragRootIdsForNode:id=>[id],selectedDocumentCommandIds:()=>state.selectedLayerTreeIds,branchSnapshotsForRootIds:ids=>({branchNodeIds:ids,branchSnapshots:new Map(ids.map(id=>[id,map.get(id)]))}),nextImmediatePointerInteractionId:()=> 'drag-1',snapOriginRectForDocumentRootIds:()=>({}),collectSnapCandidatesForNodeDrag:()=>[],clearAndSyncSmartGuides(){},clearDragDropTarget(){}});
  const finish=native('finishNodeDrag','    function constrainedLineEndpoint(',{state,nodeById:map,performanceAuditBeaconEnabled:false,currentPage:()=>({id:'page-a'}),pageBounds:()=>({}),clearAndSyncSmartGuides(){},clearDragDropTarget(){},applyMoveToolDocumentClickSelection:choose});
  const canPan=native('canPanViewportWithEvent','    function startMoveMarquee(',{state});
  const noop=()=>false;
  const commentsCarrier={id:'editor-comments-carrier'};
  const commentsEventOwnsTarget=native('commentsEventOwnsTarget','    function publishCommentsCanvas(',{commentsCarrier});
  const dependencies=Object.fromEntries(['gradientEditSceneInteractionSuppressed','startCommentRegionDraft','startVectorLasso','startVectorWidthDrag','startVectorBend','cutVectorSegment','buildActiveDocumentShapeRegion','buildActiveLocalShapeRegion','paintActiveVectorRegion','beginGradientHandleDrag','selectedDevModeBadgeAtClientPoint','handleDocumentChromePointerDown','selectionHandleAtClientPoint','selectionRotationHandleAtClientPoint','startAutoLayoutPaddingDrag','startAutoLayoutGapDrag','frameLabelAtClientPoint','mixedLocalObjectAtClientPoint','moveToolDirectSelectionRequested','shouldKeepCurrentSelectionForDrag'].map(name=>[name,noop]));
  // This context-menu fixture has no mounted Flow carrier. Exercise the actual
  // ownership classifier with that explicit DOM port, rather than bypass it.
  dependencies.canvasPrototypeFlowEventOwnsTarget=native('canvasPrototypeFlowEventOwnsTarget','    function retireCanvasPrototypeFlowBeforePointerTransition(',{document:{getElementById:()=>null}});
  Object.assign(dependencies,{el:{sceneStage:{addEventListener:(type,listener)=>listeners.set(type,listener)}},state,sceneClickSequence:null,window:{performance:{now:()=>1}},canPanViewportWithEvent:canPan,scenePointFromClient:()=>({worldX:10,worldY:10}),hitTestNodeAtWorldPoint:()=>map.get('b'),selectableDocumentSelectionId:()=> 'b',selectableDocumentDragSelectionIdAtClientPoint:()=> 'b',selectableDocumentSelectionIdAtClientPoint:()=> 'b',selectedNodeDragCandidateAtClientPoint:()=>map.get(state.selectedId)||null,startNodeDrag:start});
  const down=between("    el.sceneStage.addEventListener('pointerdown'", "    el.sceneStage.addEventListener('contextmenu'");
  Function(...Object.keys(dependencies),down)(...Object.values(dependencies));
  const contextDependencies={el:dependencies.el,state,commentsEventOwnsTarget,selectedNodeDragCandidateAtClientPoint:dependencies.selectedNodeDragCandidateAtClientPoint,exactDocumentSelectionIdAtClientPoint:()=> 'b',resolveCanvasContextMenuTarget,CANVAS_CONTEXT_MENU_TARGET,scenePointFromClient:dependencies.scenePointFromClient,canvasSelectLayerCandidatesAtWorldPoint:()=>candidates,nodeById:map,layerContextMenuItems:documentItems,canvasCollaborationContextMenuItems:canvasItems,openContextMenu:(...args)=>h.owner.open(...args),navigateSelection:choose};
  const open=between("    el.sceneStage.addEventListener('contextmenu'","    el.sceneStage.addEventListener('click'");
  Function(...Object.keys(contextDependencies),open)(...Object.values(contextDependencies));
  const event=(button=2,modifiers={})=>({button,pointerId:1,clientX:20,clientY:30,target:{closest:()=>null},preventDefault(){this.prevented=true;},stopPropagation(){this.stopped=true;},...modifiers});
  for(const selected of [null,'a']){
    state.selectedId=selected;state.selectedLayerTreeIds=selected?[selected]:[];state.nodeDrag=null;h.owner.close();calls.length=0;
    const downEvent=event();listeners.get('pointerdown')(downEvent);listeners.get('contextmenu')(event());finish(event());
    assert.equal(state.nodeDrag,null);assert.equal(state.selectedId,selected,'Right release must not apply a latent primary click');assert.deepEqual(calls,[]);assert.ok(h.state().request,'Scope remains valid through the secondary pointer release');
    assert.equal(h.state().request.surfaceClass,selected?'':'context-menu--canvas-collaboration');assert.equal(h.state().request.items[0].action,selected?'copy-layer':'select-layer-menu');assert.equal(downEvent.prevented,undefined);assert.equal(downEvent.stopped,undefined);
  }
  h.owner.close();state.selectedId=null;state.selectedLayerTreeIds=[];calls.length=0;const direct=event(2,{metaKey:true});listeners.get('pointerdown')(direct);listeners.get('contextmenu')(direct);finish(direct);assert.equal(state.selectedId,'b');assert.deepEqual(calls,[['selection','b']]);assert.equal(h.state().request,null,'Primary-modifier right-click remains direct native selection');
  state.selectedId=null;state.selectedLayerTreeIds=[];calls.length=0;const left=event(0);listeners.get('pointerdown')(left);assert.equal(state.nodeDrag?.nodeId,'b','Primary click still arms native document drag');assert.deepEqual(state.nodeDrag?.dragRootIds,['b']);finish(left);assert.equal(state.selectedId,'b');assert.deepEqual(calls,[['selection','b']]);
  for(const [button,space] of [[1,false],[0,true],[2,true]]){state.spacePanActive=space;state.nodeDrag=null;const pan=event(button);listeners.get('pointerdown')(pan);assert.equal(canPan(pan),true);assert.equal(state.nodeDrag,null);assert.equal(pan.prevented,undefined);assert.equal(pan.stopped,undefined,'Viewport pan owner keeps the bubbling pointer sequence');}
  state.spacePanActive=false;state.selectedId='a';state.selectedLayerTreeIds=['a'];calls.length=0;h.owner.close();
  for(const button of [0,2]){
    let attached=true;
    const commentTarget={closest:selector=>attached&&(selector==='#editor-comments-carrier'||selector.includes('[data-comment-thread-dialog]'))?commentsCarrier:null};
    const comment=event(button,{target:commentTarget,composedPath:()=>[commentTarget,commentsCarrier]});
    listeners.get('pointerdown')(comment);
    assert.equal(state.nodeDrag,null,'Comment controls do not arm a canvas drag beneath their UI');
    assert.equal(comment.stopped,true,'The mounted Comments control keeps its pointer sequence');
    attached=false;listeners.get('contextmenu')(comment);finish(comment);
    assert.equal(h.state().request,null,'React removal during dispatch retains the original Comments path instead of opening a canvas menu');
    assert.equal(state.selectedId,'a');assert.deepEqual(calls,[]);
  }
});
