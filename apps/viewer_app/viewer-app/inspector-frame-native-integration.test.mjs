import { inspectorSessionHarnessSource, installInactiveInspectorPrototypeHarness, installCanvasPrototypeFlowsHarness } from './inspector-session-test-support.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {parseAst} from 'rolldown/parseAst';
import {createInspectorFrameReactAdapter} from './inspector-frame-react-adapter.js';
import {createInspectorResizeController} from '../core/inspector-resize-controller.js';
import {createVisibilityLockUtils} from '../core/visibility-lock-utils.js';
import {closePrototypeInteractionEditorStateFromControl as closeNativePrototypeInteraction} from './prototype-interaction-editor-state.js';
const source=readFileSync(new URL('../viewer-app.js',import.meta.url),'utf8'),functions=new Map();let registration;
function visit(n){if(!n||typeof n!=='object')return;if(n.type==='FunctionDeclaration'&&n.id)functions.set(n.id.name,source.slice(n.start,n.end));if(n.type==='VariableDeclaration'&&n.declarations.some(d=>d.id.name==='inspectorFrameUi'))registration=source.slice(n.start,n.end);for(const value of Object.values(n)){if(Array.isArray(value))value.forEach(visit);else if(value&&typeof value==='object')visit(value);}}visit(parseAst(source));
const native=(name,env)=>{assert.ok(functions.has(name),name);return Function('env',`with(env){return (${functions.get(name)});}`)(env);};
const {outputFiles}=await build({stdin:{contents:"export {createInspectorFrameStore} from './src/features/inspector-frame/store';export {createCommentsStore} from './src/features/comments/store';export {createInspectorPrototypeStore} from './src/features/inspector-prototype/store';",resolveDir:fileURLToPath(new URL('..',import.meta.url))},bundle:true,write:false,platform:'node',format:'esm'});
const {createInspectorFrameStore,createCommentsStore,createInspectorPrototypeStore}=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
function harness({player=false,ready=true}={}){
 const store=createInspectorFrameStore(),commentsStore=createCommentsStore(),calls=[],state={pageId:'page-a',activeToolbarMode:'design',inspectorWidth:280,sidebarWidth:300,uiMinimized:false,prototypePlaybackActive:false,pageSwitchSettling:false,prototypeInteractionEditor:{id:'interaction'},activeColorEditor:null,activeDesignMenu:null,viewport:{panX:20,panY:30,scale:1.2}},cameraBefore=structuredClone(state.viewport),documentRecord={id:'node',x:30,y:40,width:60,height:70},frames=new Map();let frameId=0,scope='actor:document',layoutWidth=280;
 for(const key of ['inspectorTab','devModeInspectorTab','asideResize','commentComposer','prototypeDeviceMenuOpen','prototypeDeviceModelMenuOpen','prototypeDismissedHints','prototypeSettingsExpanded','prototypeFlowTitleEditing','prototypeFlowDestinationMenuOpen','prototypeFlowDescriptionEditor','prototypeScrollMenu','prototypeInteractionMenu','prototypeInteractionShiftHidden'])Object.defineProperty(state,key,{get(){throw Error(`Retired UI field read ${key}`);},set(){throw Error(`Retired UI field written ${key}`);}});
 const engineUi={connectInspectorFrame:engine=>store.getState().connect(engine),readInspectorUi:()=>store.getState().readUi(),changeInspectorUi:(patch,options)=>store.getState().changeUi(patch,options),publishInspectorFrame:()=>store.getState().publish(),publishInspectorFrameLayout:()=>store.getState().publishLayout(),cancelInspectorFrameInteractions:()=>store.getState().cancelInteractions()};
 const env={state,prototypePlayerSurface:player,inspectorFramePresentationReady:ready,inspectorFrameConnected:false,versionHistory:{open:false},fileHeaderContextKey:()=>scope,minimizedInspectorExpanded:()=>false,minimizedInspectorCompactSelected:()=>false,inspectorWidthBounds:()=>({min:240,max:500}),window:{FigmigEditorUI:engineUi,dispatchEvent:event=>calls.push(['event',event.type])},CustomEvent:class{constructor(type){this.type=type;}},createInspectorFrameReactAdapter:deps=>createInspectorFrameReactAdapter({...deps,editorUi:engineUi}),cancelPrototypeCanvasConnectionDrag:options=>calls.push(['cancel-prototype',options]),closePrototypeInteractionEditorStateFromControl:s=>{calls.push(['close-interaction',s.prototypeConnectionSelection]);return closeNativePrototypeInteraction(s);},commentsUi:{isComposing:()=>commentsStore.getState().isComposing()},cancelCommentComposer:options=>{calls.push(['cancel-composer',options]);return commentsStore.getState().cancelComposer(options);},initializeInspectorModules:()=>({core:{invalidateInspector:()=>calls.push(['invalidate'])}}),renderInspector:()=>{calls.push(['inspector']);env.publishInspectorFrame();},renderQuickToolbar:()=>calls.push(['toolbar']),renderPrototypeCanvasAfterInspectorTabChange:previous=>calls.push(['canvas-tab',previous]),renderDesignFlyouts:()=>calls.push(['flyout']),setPrototypePlaybackCommentsOpen:open=>calls.push(['player-comments',open])};
 const positionCalls=[];
 Object.assign(env,{
  inspectorPositionTransitioning:false,inspectorPositionWriting:false,inspectorPositionEpoch:0,
  // Dev result/command ownership is idle in this other-domain fixture. Run the
  // actual installed Frame wrappers while retaining native Position cancellation.
  devModeUiWrite:null,devModePrivatePluginResult:null,devModePrivatePluginSource:null,devModePluginRouteTransfer:null,
  inspectorPositionUi:{cancelInteractions:()=>positionCalls.push(['ui',state.pageId,store.getState().readUi().tab])},
  inspectorPositionTransactions:{cancel:()=>positionCalls.push(['transaction',state.pageId,store.getState().readUi().tab])},
 });
 env.cancelInspectorPositionBeforeTransition=native('cancelInspectorPositionBeforeTransition',env);
 Object.assign(env,Function('env',`with(env){${inspectorSessionHarnessSource()};return {cancelInspectorSessionsBeforeTransition,prepareInspectorSessionMutation};}`)(env));
 const commentCommands=[];commentsStore.getState().connect({context:()=>({scopeKey:scope,pageId:state.pageId,permissionKey:'owner',available:true,canCompose:true,canAttach:false,panelVisible:true,player}),readPanel:()=>({threads:[]}),readCanvas:()=>({pins:[],regions:[]}),targetCurrent:()=>true,measureSurface:()=>null,execute:command=>{commentCommands.push(command);return true;},typing(){},clearTyping(){},rememberEmoji(){}});
 const resize=createInspectorResizeController({state,el:{appRoot:{},sceneStage:{getBoundingClientRect:()=>({left:layoutWidth/2,top:0})}},normalizedInspectorWidth:value=>Math.round(Math.max(240,Math.min(500,value))),applyAsideLayout:()=>{layoutWidth=state.inspectorWidth;},canvasChromeInsets:()=>({left:0,top:0}),preserveViewportScreenPosition:(before,after)=>{state.viewport.panX+=before.left-after.left;},persistSidebarUiPrefs:()=>calls.push(['persist',state.inspectorWidth]),renderCanvas:()=>calls.push(['resize-paint']),canResize:()=>!state.uiMinimized,requestFrame:callback=>{frames.set(++frameId,callback);return frameId;},cancelFrame:id=>frames.delete(id)});
 env.resizeInspectorLayout=(...args)=>resize.resize(...args);
 for(const name of ['inspectorUiValue','publishInspectorFrame','clearPrototypeInspectorInteraction','prepareInspectorFrameRouteChanged','commitInspectorFrameRouteChanged','inspectorRouteChanged','setInspectorTab'])env[name]=native(name,env);
 assert.ok(registration);env.inspectorFrameUi=Function('env',`with(env){${registration};return inspectorFrameUi;}`)(env);env.inspectorFrameConnected=true;
 return{env,store,commentsStore,commentCommands,state,calls,positionCalls,documentRecord,cameraBefore,frames,setScope:value=>scope=value,screenX:()=>layoutWidth/2+state.viewport.panX+documentRecord.x*state.viewport.scale};
}
test('actual native registration seeds early headless UI while deferring frame/layout until readiness',()=>{
 const h=harness({ready:false});assert.equal(h.env.inspectorUiValue().tab,'design');assert.equal(h.store.getState().frame,null);assert.equal(h.store.getState().layout,null);h.env.inspectorFrameUi.changeUi({tab:'prototype'},{notify:false});assert.deepEqual(h.calls,[]);
 h.env.inspectorFramePresentationReady=true;h.env.publishInspectorFrame();assert.equal(h.store.getState().frame.route,'prototype');assert.equal(h.store.getState().layout.value,280);assert.equal(h.env.inspectorUiValue().tab,'prototype');
});
test('actual public setter and route callback transition once after canonical commit without native tab aliases',()=>{
 const h=harness();assert.equal(h.env.setInspectorTab('prototype'),true);assert.equal(h.env.inspectorUiValue().tab,'prototype');assert.deepEqual(h.calls.map(c=>c[0]),['invalidate','inspector','toolbar','canvas-tab','event']);assert.equal(h.calls.at(-1)[1],'figma:close-comments-panel');
 h.calls.length=0;h.state.prototypeConnectionSelection='connection';assert.equal(h.env.setInspectorTab('design'),true);assert.equal(h.state.prototypeConnectionSelection,null);assert.equal(h.state.prototypeInteractionEditor,null);assert.deepEqual(h.calls.map(c=>c[0]),['cancel-prototype','close-interaction','invalidate','inspector','toolbar','canvas-tab','event']);assert.equal(h.calls.filter(c=>c[0]==='canvas-tab').length,1);
});
test('same-tab Prototype preserves native Interaction while same-tab Design explicitly retires stray transient editing',()=>{
 const h=harness();h.env.setInspectorTab('prototype');h.calls.length=0;h.state.prototypeInteractionEditor={id:'held-interaction'};assert.equal(h.env.setInspectorTab('prototype'),false);assert.deepEqual(h.state.prototypeInteractionEditor,{id:'held-interaction'});assert.deepEqual(h.calls.map(c=>c[0]),['inspector','toolbar']);
 h.env.setInspectorTab('design');h.calls.length=0;h.state.prototypeInteractionEditor={id:'stray-interaction'};assert.equal(h.env.setInspectorTab('design'),false);assert.equal(h.state.prototypeInteractionEditor,null);assert.deepEqual(h.calls.map(c=>c[0]),['cancel-prototype','inspector','toolbar']);
});
test('native Prototype retirement invalidates authority before actual Zustand drafts and menus cancel',()=>{
 for(const kind of ['menu','title','description']){
  const errors=[],commands=[],order=[],prototypeStore=createInspectorPrototypeStore(error=>errors.push(error));
  const record={id:'screen',prototypeStartingPoint:{name:'Original',description:'Original description',descriptionHtml:'<p>Original description</p>'},privateMetadata:{retained:[1,2]}},before=structuredClone(record);
  const env={inspectorPrototypeWriting:0,inspectorPrototypeEpoch:4,inspectorPrototypeNavigationSequence:7,inspectorPrototypeDisplayNodes:new Map([['screen',record]]),window:{FigmigEditorUI:{cancelInspectorPrototypeInteractions(){order.push(env.inspectorPrototypeEpoch);prototypeStore.getState().cancelInteractions();}}}};
  let captured=env.inspectorPrototypeEpoch;
  prototypeStore.getState().connect({
   capture(){captured=env.inspectorPrototypeEpoch;return`scope-${captured}`;},isCurrent:()=>captured===env.inspectorPrototypeEpoch,
   read:()=>({visible:true,editable:true,settings:{mode:'NONE',value:'No device',orientation:'PORTRAIT',width:'390',height:'844',model:'',models:[],deviceGroups:[],backgroundHex:'FFFFFF',thumbnailUrl:'',thumbnailLabel:''},flows:[],startingPoint:{nodeId:record.id,nodeName:'Screen',name:record.prototypeStartingPoint.name,description:record.prototypeStartingPoint.description,descriptionHtml:record.prototypeStartingPoint.descriptionHtml,destinations:[],editable:true},node:null,help:[],interactionOpen:false}),
   release(){},layout(){},closeTransient:()=>true,execute(token,command){commands.push({token,command});return true;},
  });
  const receipt=prototypeStore.getState().token;
  assert.ok(receipt);assert.equal(prototypeStore.getState().showSettings(receipt),true);
  if(kind==='menu')assert.equal(prototypeStore.getState().openMenu(receipt,'device'),true);
  if(kind==='title'){assert.equal(prototypeStore.getState().beginTitle(receipt),true);assert.equal(prototypeStore.getState().updateTitle(receipt,'Uncommitted'),true);}
  if(kind==='description'){assert.equal(prototypeStore.getState().beginDescription(receipt),true);assert.equal(prototypeStore.getState().updateDescription(receipt,'Uncommitted','<p>Uncommitted</p>'),true);}
  assert.equal(native('cancelInspectorPrototypeBeforeTransition',env)(),true);
  assert.deepEqual(order,[5]);assert.equal(env.inspectorPrototypeNavigationSequence,8);assert.equal(env.inspectorPrototypeDisplayNodes.size,0);
  const ui=prototypeStore.getState();assert.equal(ui.menu,null);assert.equal(ui.titleEditing,false);assert.equal(ui.descriptionEditing,false);assert.equal(ui.titleDraft,'');assert.equal(ui.descriptionText,'');assert.equal(ui.descriptionHtml,'');
  assert.equal(ui.settingsExpanded,true);assert.deepEqual(record,before);assert.deepEqual(commands,[]);assert.deepEqual(errors,[]);
  prototypeStore.getState().disconnect();
 }
});
test('Comments and Dev routes preserve canonical main preference and typed composer/native editor cleanup',async()=>{
 const h=harness();h.env.setInspectorTab('prototype');h.state.activeToolbarMode='handoff';h.env.publishInspectorFrame();assert.equal(h.store.getState().frame.route,'dev-inspect');h.calls.length=0;h.env.setInspectorTab('dev-plugins');assert.equal(h.env.inspectorUiValue().tab,'prototype');assert.equal(h.env.inspectorUiValue().devTab,'plugins');assert.equal(h.store.getState().frame.route,'dev-plugins');assert.equal(h.calls.filter(c=>c[0]==='cancel-prototype').length,1);
 h.env.setInspectorTab('comments');assert.equal(h.store.getState().frame.route,'comments');h.commentsStore.getState().openComposer({sessionId:'private',target:{id:'draft',revision:'1',kind:'composer'},kind:'comment',label:'Add a comment',pinLabel:'+',targetLabel:'',text:'private',attachments:[]});h.calls.length=0;h.env.setInspectorTab('design');assert.deepEqual(h.calls.filter(c=>c[0]==='cancel-composer'),[['cancel-composer',{keepSelection:false}]]);assert.equal(h.env.inspectorUiValue().devTab,'plugins');await Promise.resolve();assert.equal(h.commentsStore.getState().composer,null);assert.equal(h.commentCommands.length,1);assert.equal(h.commentCommands[0].kind,'cancel-composer');assert.equal(h.commentCommands[0].sessionId,'private');assert.equal(h.commentCommands[0].keepSelection,false);
});
test('player route effects are headless and never invoke editor rendering or numeric layout',()=>{
 const h=harness({player:true});h.state.prototypePlaybackActive=true;h.calls.length=0;h.env.setInspectorTab('comments');assert.equal(h.env.inspectorUiValue().tab,'comments');assert.equal(h.store.getState().frame,null);assert.equal(h.store.getState().layout,null);assert.deepEqual(h.calls.map(c=>c[0]),['cancel-prototype','player-comments']);assert.equal(h.calls.at(-1)[1],true);
 assert.equal(h.store.getState().beginResize(1,500),false);h.env.inspectorFrameUi.publishLayout();assert.equal(h.calls.some(c=>['inspector','toolbar','persist','resize-paint'].includes(c[0])),false);
});
test('actual numeric port keeps canvas screen position and documents stable while typed pointercancel restores width',()=>{
 const h=harness(),anchor=h.screenX(),record=structuredClone(h.documentRecord);assert.equal(h.store.getState().beginResize(7,600),true);assert.equal(h.store.getState().moveResize(7,540),true);assert.equal(h.state.inspectorWidth,340);assert.equal(h.screenX(),anchor);assert.equal(h.calls.some(c=>c[0]==='persist'),false);
 assert.equal(h.store.getState().finishResize(7,true),true);assert.equal(h.state.inspectorWidth,280);assert.equal(h.screenX(),anchor);assert.deepEqual(h.state.viewport,h.cameraBefore);assert.deepEqual(h.documentRecord,record);assert.equal(h.frames.size,0);assert.deepEqual(h.calls.filter(c=>c[0]==='persist'),[['persist',280]]);
 h.calls.length=0;assert.equal(h.store.getState().resizeByKey('End'),true);assert.equal(h.state.inspectorWidth,500);assert.equal(h.screenX(),anchor);assert.deepEqual(h.calls.filter(c=>c[0]==='persist'),[['persist',500]]);
});
test('cheap scroll/layout ports never render sections, and stale native route callbacks cannot touch replacement state',()=>{
 const h=harness();h.calls.length=0;h.env.inspectorFrameUi.publishLayout();h.store.getState().scrolled();assert.deepEqual(h.calls,[]);h.state.activeDesignMenu='fill';h.store.getState().scrolled();assert.deepEqual(h.calls,[['flyout']]);
 h.calls.length=0;h.env.inspectorRouteChanged({tab:'prototype',devTab:'inspect'},{tab:'design',devTab:'inspect'},{isCurrent:()=>false});assert.deepEqual(h.calls,[]);
 h.store.getState().beginResize(2,500);h.store.getState().moveResize(2,460);const count=h.calls.length;h.setScope('new-actor:new-document');assert.equal(h.store.getState().finishResize(2),false);assert.equal(h.calls.length,count);assert.equal(h.env.inspectorUiValue().tab,'design');
});

function pageSwitchHarness() {
 const h=harness(),noop=()=>{},pageCameras=[];
 Object.assign(h.env,{
  pageById:new Map([['page-a',{id:'page-a'}],['page-b',{id:'page-b'}]]),data:{pages:[]},
  suppressCanvasRenderForPageSwitchCancellation:false,
  retirePrototypeInlinePreviewBeforeTransition:noop,
  cancelCanvasTransformPointerSessions:noop,cancelCanvasMoveDragSessions:noop,cancelViewportNavigation:noop,
  // The production Quick Toolbar getter reads the canonical Inspector route.
  closeQuickActionsPanel:()=>{h.env.inspectorUiValue();},cancelRulerGuideDrag:noop,clearAndSyncSmartGuides:noop,
  cancelCanvasRenderSchedulingForPageSwitch:noop,
  rememberCurrentPageCameraForSwitch:()=>pageCameras.push({pageId:h.state.pageId,viewport:structuredClone(h.state.viewport)}),
  rememberCurrentPageSelectionForSwitch:noop,commentForId:()=>null,closeComment:noop,
  beginPageSwitchSettle:()=>0,restorablePageSelectionSnapshot:()=>null,selectionController:{commit:noop},
  restorePageViewportCamera:()=>false,pageViewportCameraByPageId:new Map(),seedExpanded:noop,expandSelectionTrail:noop,
  persistSidebarUiPrefs:()=>h.calls.push(['persist-page-switch',h.state.pageId,h.state.inspectorWidth]),
  persistLocalScene:noop,render:()=>h.env.publishInspectorFrame(),settlePageSwitchAfterRender:noop,
 });
 return {...h,pageCameras,switchToPage:native('switchToPage',h.env)};
}

test('actual page switch cancels an Inspector preview before page camera capture, identity retirement and preference persistence',()=>{
 for(const render of [true,false]){
  const h=pageSwitchHarness(),anchor=h.screenX(),record=structuredClone(h.documentRecord);
  h.store.getState().beginResize(7,600);h.store.getState().moveResize(7,540);
  assert.equal(h.state.inspectorWidth,340);assert.equal(h.frames.size,1);assert.equal(h.calls.some(call=>call[0]==='persist'),false);
  assert.equal(h.switchToPage('page-b',{render}),true);
  assert.equal(h.state.inspectorWidth,280,'Navigation must not persist an uncommitted preview width');
  assert.equal(h.store.getState().resize,null);assert.equal(h.frames.size,0,'The old resize RAF must be cancelled, not merely abandoned');
  assert.equal(h.screenX(),anchor);assert.deepEqual(h.documentRecord,record);
  assert.deepEqual(h.pageCameras,[{pageId:'page-a',viewport:h.cameraBefore}],'The remembered outgoing camera must use the rolled-back layout');
  assert.deepEqual(h.calls.filter(call=>call[0].startsWith('persist')),[['persist',280],['persist-page-switch','page-b',280]]);
  assert.equal(h.store.getState().finishResize(7),false,'A late pointerup cannot commit the retired preview');
 }
});

test('invalid and same-page requests preserve the existing Inspector gesture until an actual transition',()=>{
 const h=pageSwitchHarness();h.store.getState().beginResize(7,600);h.store.getState().moveResize(7,540);const gesture=h.store.getState().resize;
 assert.equal(h.switchToPage('missing'),false);assert.equal(h.switchToPage('page-a'),true);
 assert.equal(h.store.getState().resize,gesture);assert.equal(h.state.inspectorWidth,340);assert.equal(h.frames.size,1);assert.deepEqual(h.pageCameras,[]);assert.equal(h.calls.some(call=>call[0].startsWith('persist')),false);
 h.store.getState().finishResize(7,true);
});

function locationNavigationHarness() {
 const h=pageSwitchHarness();let location={pageId:'page-b'};
 Object.assign(h.env,{
  bootstrapAuditDetailed:false,initialRenderCompleted:true,
  viewerLocationState:()=>location,nodeById:new Map(),pendingViewerLocationSelectionId:'',
  pendingViewerLocationSelectionTimer:0,isUserVisiblePage:()=>true,
  syncViewerLocationFromCurrentSelection:()=>{},clearSelectionHitCycle:()=>{},
 });
 return {...h,setLocation:value=>{location=value;},applyLocation:native('applyViewerLocationState',h.env)};
}

test('actual location navigation cancels an Inspector preview before outgoing camera capture even when rendering is deferred',()=>{
 for(const render of [true,false]){
  const h=locationNavigationHarness(),anchor=h.screenX(),record=structuredClone(h.documentRecord);
  h.store.getState().beginResize(9,600);h.store.getState().moveResize(9,540);
  assert.equal(h.state.inspectorWidth,340);assert.equal(h.frames.size,1);
  assert.equal(h.applyLocation({render,center:true,preserveSelectionZoom:true}),true);
  assert.equal(h.state.pageId,'page-b');
  assert.equal(h.state.inspectorWidth,280,'A location route must not retain the previous page’s uncommitted preview');
  assert.equal(h.store.getState().resize,null);assert.equal(h.frames.size,0);
  assert.equal(h.screenX(),anchor);assert.deepEqual(h.documentRecord,record);
  assert.deepEqual(h.pageCameras,[{pageId:'page-a',viewport:h.cameraBefore}]);
  assert.deepEqual(h.calls.filter(call=>call[0].startsWith('persist')),[['persist',280]]);
  assert.equal(h.store.getState().finishResize(9),false,'A late pointerup cannot commit after hash navigation');
 }
});

test('invalid and same-page location requests do not cancel a current Inspector gesture',()=>{
 const h=locationNavigationHarness();h.store.getState().beginResize(9,600);h.store.getState().moveResize(9,540);const gesture=h.store.getState().resize;
 h.setLocation({pageId:'missing'});assert.equal(h.applyLocation({render:true}),false);
 h.setLocation({pageId:'page-a'});assert.equal(h.applyLocation({render:true}),true);
 assert.equal(h.store.getState().resize,gesture);assert.equal(h.state.inspectorWidth,340);assert.equal(h.frames.size,1);
 assert.deepEqual(h.pageCameras,[]);assert.equal(h.calls.some(call=>call[0].startsWith('persist')),false);
 h.store.getState().finishResize(9,true);
});

function assertPreviewCancelled(h,anchor,record) {
 assert.equal(h.state.inspectorWidth,280,'A retiring page must roll back the uncommitted Inspector width');
 assert.equal(h.store.getState().resize,null);
 assert.equal(h.frames.size,0,'Cancel must remove the scheduled preview paint');
 assert.equal(h.screenX(),anchor);
 assert.deepEqual(h.documentRecord,record);
 assert.deepEqual(h.calls.filter(call=>call[0]==='persist'),[['persist',280]]);
 assert.equal(h.store.getState().finishResize(12),false,'Retired pointerup must never persist the preview');
}

function beginPreview(h) {
 const before={anchor:h.screenX(),record:structuredClone(h.documentRecord)};
 assert.equal(h.store.getState().beginResize(12,600),true);
 assert.equal(h.store.getState().moveResize(12,540),true);
 assert.equal(h.state.inspectorWidth,340);assert.equal(h.frames.size,1);
 return before;
}

function remotePageHarness() {
 const h=harness(),noop=()=>{},pages=[{id:'page-a',name:'A',visible:true},{id:'page-b',name:'B',visible:true}];
 Object.assign(h.env,{
  data:{pages},pageById:new Map(pages.map(page=>[page.id,page])),nodeById:new Map(),
  childrenById:new Map(),pageNodeIds:new Map(),layersUi:{pruneLayerDisclosurePages:noop},
  selectionController:{commit:next=>h.calls.push(['selection',next.selectedId,h.state.inspectorWidth])},
  prototypePageWithNormalizedDeviceSettings:page=>page,
  documentRecordsEquivalent:(left,right)=>JSON.stringify(left)===JSON.stringify(right),
  render:()=>h.env.publishInspectorFrame(),
 });
 Object.assign(h.env,createVisibilityLockUtils({getNodeById:id=>h.env.nodeById.get(id),getPages:()=>h.env.data.pages}));
 for(const name of ['applyRealtimePageEntry','reconcileActivePageAfterRealtimeVisibility','renderAfterRealtimePageMutation'])h.env[name]=native(name,h.env);
 return h;
}

for(const mode of ['delete','hide'])test(`actual remote active-page ${mode} cancels the resize before page retirement and selection publication`,()=>{
 const h=remotePageHarness(),before=beginPreview(h),previousPageId=h.state.pageId;
 const value=mode==='delete'?null:{...h.env.pageById.get('page-a'),visible:false};
 assert.equal(h.env.applyRealtimePageEntry('page-a',value),true);
 h.env.reconcileActivePageAfterRealtimeVisibility(previousPageId);
 h.env.renderAfterRealtimePageMutation(previousPageId);
 assert.equal(h.state.pageId,'page-b');
 assert.equal(h.env.pageById.has('page-a'),mode!=='delete');
 if(mode==='hide')assert.equal(h.env.pageById.get('page-a').visible,false);
 assertPreviewCancelled(h,before.anchor,before.record);
 assert.deepEqual(h.calls.filter(call=>call[0]==='selection'),[['selection','page-b',280]]);
});

test('remote inactive-page changes and hiding every page keep the current page and its resize session',()=>{
 for(const mode of ['inactive-delete','no-visible-fallback']){
  const h=remotePageHarness();beginPreview(h);const gesture=h.store.getState().resize;
  if(mode==='inactive-delete')h.env.applyRealtimePageEntry('page-b',null);
  else{
   h.env.applyRealtimePageEntry('page-b',{...h.env.pageById.get('page-b'),visible:false});
   h.env.applyRealtimePageEntry('page-a',{...h.env.pageById.get('page-a'),visible:false});
  }
  assert.equal(h.env.reconcileActivePageAfterRealtimeVisibility('page-a'),false);
  assert.equal(h.state.pageId,'page-a');assert.equal(h.store.getState().resize,gesture);
  assert.equal(h.state.inspectorWidth,340);assert.equal(h.frames.size,1);
  assert.equal(h.calls.some(call=>call[0]==='persist'),false);
  h.store.getState().finishResize(12,true);
 }
});

function historyRestoreHarness() {
 const h=harness(),noop=()=>{};
 Object.assign(h.env,{
  localHistory:{applying:false,undo:[],redo:[]},clearPaintMutationRefresh:noop,
  clearDerivedNodeCaches:options=>h.calls.push(['invalidate-document-paint',options]),
  invalidateImmediateLocalObjectBranchCaches:()=>h.calls.push(['invalidate-local-paint']),
  closeFillHexAutocomplete:noop,endPaintMutationPreview:noop,endInspectorMutationPreview:noop,
  normalizeLocalObjectsCollection:records=>{h.calls.push(['restore-records',h.state.pageId,h.state.inspectorWidth]);return records;},
  cloneHistoryValue:structuredClone,pageById:new Map([['page-a',{id:'page-a'}],['page-b',{id:'page-b'}]]),
  layerTreeCacheByPageId:new Map(),localScenePaintPreviewIds:new Set(),localScenePaintPreviewReleaseAfter:0,
  persistLocalScene:()=>h.calls.push(['persist-scene',h.state.pageId,h.state.inspectorWidth]),
  renderSidebarPanel:noop,renderCanvas:noop,
  createLocalObjectsHistorySnapshot:label=>({kind:'local-objects',label,pageId:h.state.pageId,localObjects:structuredClone(h.state.localObjects||[])}),
 });
 installInactiveInspectorPrototypeHarness(h.env);
 installCanvasPrototypeFlowsHarness(h.env);
 for(const name of ['restoreLocalObjectsHistorySnapshot','restoreLocalHistorySnapshot','undoLocalHistory'])h.env[name]=native(name,h.env);
 return h;
}

test('actual Undo entry cancels Inspector resize before cross-page history replaces local records or persists',()=>{
 const h=historyRestoreHarness(),before=beginPreview(h),restored={id:'local-b',pageId:'page-b',x:11,y:12,width:30,height:40};
 h.env.localHistory.undo.push({kind:'local-objects',pageId:'page-b',localObjects:[restored],activeLocalObjectId:'local-b'});
 assert.equal(h.env.undoLocalHistory(),true);
 assert.equal(h.state.pageId,'page-b');assert.deepEqual(h.state.localObjects,[restored]);
 assert.equal(h.env.localHistory.undo.length,0);assert.equal(h.env.localHistory.redo.length,1);
 assert.deepEqual(h.calls.filter(call=>call[0].startsWith('invalidate-')), [
  ['invalidate-document-paint',{preserveRasterAssets:true}],['invalidate-local-paint'],
 ]);
 assertPreviewCancelled(h,before.anchor,before.record);
 assert.deepEqual(h.calls.filter(call=>['persist','restore-records','persist-scene'].includes(call[0])),[
  ['persist',280],['restore-records','page-a',280],['persist-scene','page-b',280],
 ]);
});

test('a missing history snapshot leaves the active resize untouched',()=>{
 const h=historyRestoreHarness();beginPreview(h);const gesture=h.store.getState().resize;
 assert.equal(h.env.restoreLocalHistorySnapshot(null),false);
 assert.equal(h.store.getState().resize,gesture);assert.equal(h.state.inspectorWidth,340);
 assert.equal(h.frames.size,1);assert.equal(h.calls.some(call=>call[0]==='persist'),false);
 h.store.getState().finishResize(12,true);
});

function sourceFocusHarness() {
 const h=harness(),noop=()=>{};
 Object.assign(h.env,{
  nodeById:new Map([['instance-a',{id:'instance-a',type:'INSTANCE',pageId:'page-a',symbolId:'master-b'}],['master-b',{id:'master-b',type:'SYMBOL',pageId:'page-b'}]]),
  captureInspectorSelectionState:()=>({}),setAutoLayoutHover:noop,seedExpanded:noop,
  selectionController:{commit:next=>h.calls.push(['selection',next.selectedId,h.state.inspectorWidth])},
  rememberTextToolTypography:noop,expandSelectionTrail:noop,syncSelectionSurfaces:()=>h.env.publishInspectorFrame(),
  selectedPrimaryDocumentCommandId:()=> 'instance-a',isComponentInstanceNode:node=>node?.type==='INSTANCE',flashToolHint:noop,
 });
 for(const name of ['focusDocumentSelection','goToMainComponentSelectionCommand'])h.env[name]=native(name,h.env);
 return h;
}

test('actual Go to main component command cancels a held resize before cross-page focus changes selection',()=>{
 const h=sourceFocusHarness(),before=beginPreview(h);
 assert.equal(h.env.goToMainComponentSelectionCommand(),true);assert.equal(h.state.pageId,'page-b');
 assertPreviewCancelled(h,before.anchor,before.record);
 assert.deepEqual(h.calls.filter(call=>call[0]==='selection'),[['selection','master-b',280]]);
});

test('missing and same-page document focus preserve a current resize',()=>{
 const h=sourceFocusHarness();beginPreview(h);const gesture=h.store.getState().resize;
 assert.equal(h.env.focusDocumentSelection('missing'),false);
 assert.equal(h.env.focusDocumentSelection('instance-a'),true);
 assert.equal(h.state.pageId,'page-a');assert.equal(h.store.getState().resize,gesture);
 assert.equal(h.state.inspectorWidth,340);assert.equal(h.frames.size,1);
 assert.equal(h.calls.some(call=>call[0]==='persist'),false);h.store.getState().finishResize(12,true);
});


test('actual native Position cancellation runs before the canonical route write, including silent ingress',()=>{
 for(const notify of [true,false]){
  const h=harness(),before=h.store.getState().readUi();
  assert.equal(h.env.inspectorFrameUi.changeUi({tab:'prototype'},{notify}),true);
  assert.deepEqual(h.positionCalls,[['ui','page-a','design'],['transaction','page-a','design']]);
  assert.equal(h.env.inspectorPositionEpoch,1);
  assert.equal(h.env.inspectorUiValue().tab,'prototype');
  assert.equal(h.env.inspectorUiValue().revision,before.revision+1);
  if(!notify)assert.deepEqual(h.calls,[]);
 }
});

test('an active Position writer vetoes route/page/history transitions without publishing replacement state',()=>{
 const route=harness();route.env.inspectorPositionWriting=true;
 const ui=route.env.inspectorUiValue();
 assert.equal(route.env.inspectorFrameUi.changeUi({tab:'prototype'}),false);
 assert.equal(route.env.inspectorUiValue(),ui);
 assert.deepEqual(route.positionCalls,[['transaction','page-a','design']]);
 assert.equal(route.env.inspectorPositionEpoch,0);assert.deepEqual(route.calls,[]);
 const page=pageSwitchHarness();beginPreview(page);page.calls.length=0;page.env.inspectorPositionWriting=true;
 assert.equal(page.switchToPage('page-b'),false);
 assert.equal(page.state.pageId,'page-a');assert.equal(page.state.inspectorWidth,340);
 assert.deepEqual(page.pageCameras,[]);assert.deepEqual(page.calls,[]);
 assert.deepEqual(page.positionCalls,[['transaction','page-a','design']]);
 const history=historyRestoreHarness();history.env.inspectorPositionWriting=true;
 const snapshot={kind:'local-objects',pageId:'page-b',localObjects:[{id:'replacement'}]};
 assert.equal(history.env.restoreLocalHistorySnapshot(snapshot),false);
 assert.equal(history.state.pageId,'page-a');assert.equal(history.state.localObjects,undefined);
 assert.deepEqual(history.calls,[]);assert.deepEqual(history.positionCalls,[['transaction','page-a','design']]);
});

test('Position rollback precedes outgoing page camera capture and history record normalization',()=>{
 const page=pageSwitchHarness();
 page.env.inspectorPositionUi.cancelInteractions=()=>{
  page.positionCalls.push(['ui',page.state.pageId]);
  page.state.viewport.panX=17;
 };
 assert.equal(page.switchToPage('page-b'),true);
 assert.deepEqual(page.positionCalls,[['ui','page-a'],['transaction','page-a','design']]);
 assert.equal(page.pageCameras[0].viewport.panX,17);
 const history=historyRestoreHarness();let cancelled=false;
 history.env.inspectorPositionTransactions.cancel=()=>{cancelled=true;};
 history.env.normalizeLocalObjectsCollection=records=>{
  assert.equal(cancelled,true);assert.equal(history.state.pageId,'page-a');return records;
 };
 assert.equal(history.env.restoreLocalHistorySnapshot({kind:'local-objects',pageId:'page-b',localObjects:[]}),true);
 assert.equal(history.state.pageId,'page-b');
});
