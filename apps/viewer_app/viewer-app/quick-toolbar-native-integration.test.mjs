import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {parseAst} from 'rolldown/parseAst';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
import {createQuickToolbarReactAdapter} from './quick-toolbar-react-adapter.js';
import {createImageToolbarOperationController} from './image-toolbar-operation-controller.js';
const source=readFileSync(new URL('../viewer-app.js',import.meta.url),'utf8'),functions=new Map();
function walk(n){if(!n||typeof n!=='object')return;if(n.type==='FunctionDeclaration'&&n.id)functions.set(n.id.name,source.slice(n.start,n.end));for(const value of Object.values(n)){if(Array.isArray(value))value.forEach(walk);else if(value&&typeof value==='object')walk(value);}}walk(parseAst(source));
function native(name,deps){assert.ok(functions.has(name),name);return Function(...Object.keys(deps),`${functions.get(name)};return ${name};`)(...Object.values(deps));}
const {outputFiles}=await build({stdin:{contents:"export {createQuickToolbarStore} from './src/features/quick-toolbar/store';",resolveDir:fileURLToPath(new URL('..',import.meta.url))},bundle:true,write:false,platform:'node',format:'esm'});
const {createQuickToolbarStore}=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return{resolve,reject,promise};};
function targetHarness(){
 const paint={type:'IMAGE',imageRef:'image'},record={id:'image-node',fills:[paint]},state={pageId:'page',selectedId:record.id,dialogSession:null,activeToolbarMode:'design'},scope={scopeKey:'doc:actor',pageId:'page',ownerKey:'image-owner',available:true},nodeById=new Map([[record.id,record]]);let sourceUrl='image-v1',allowed=true,commandCurrent=true;
 const capture=native('captureImageToolbarOperationTarget',{imageDialogUi:{session:()=>state.dialogSession},getQuickToolbarContext:()=>scope,pageSwitchSettleToken:4,quickToolbarPresentationReady:true,prototypePlayerSurface:false,viewerSessionAllowsMutation:()=>allowed,state,selectedNode:()=>nodeById.get(state.selectedId),nodeById,activeImageFillIndexForSelectedNode:()=>0,shouldShowImageQuickToolbar:()=>true,assetPreviewUrlForPaint:()=>sourceUrl,fileHeaderContextKey:()=>scope.scopeKey,viewerContext:{documentId:'doc'},window:{FigmaViewerApi:{apiFetch(){}}}});
 return {paint,record,state,scope,nodeById,capture:kind=>capture({isCurrent:()=>commandCurrent},{kind}),setUrl:value=>sourceUrl=value,setAllowed:value=>allowed=value,retire:()=>commandCurrent=false};
}

test('native cheap context suppresses cold/player reads and crop-preview record churn does not retire its source',()=>{
 const state={pageId:'page',selectedId:'image',selectedLayerTreeIds:['image'],activeTool:'move',activeToolbarMode:'design',imageToolbarMode:'crop'},paint={imageRef:'a'};let reads=0,allowed=true;const identities=new WeakMap();let seq=0;
 const make=(ready,player)=>native('getQuickToolbarContext',{inspectorUiValue:()=>({tab:state.inspectorTab||'design'}),quickToolbarPresentationReady:ready,prototypePlayerSurface:player,activeImageFillPaintForSelectedNode:()=>{reads++;return paint;},state,fileHeaderContextKey:()=> 'doc',contextMenuIdentity:value=>{if(!value)return 0;if(!identities.has(value))identities.set(value,++seq);return identities.get(value);},viewerSessionAllowsMutation:()=>allowed,document:{body:{classList:{contains:()=>false}}}});
 assert.equal(make(false,false)().available,false);assert.equal(make(true,true)().available,false);assert.equal(reads,0);const get=make(true,false),first=get();paint.transform={m00:.5};paint.imageScaleMode='CROP';assert.equal(get().ownerKey,first.ownerKey);paint.imageRef='replacement';assert.notEqual(get().ownerKey,first.ownerKey);const changed=get();allowed=false;assert.notEqual(get().ownerKey,changed.ownerKey);
});

test('native target fences current record, paint slot, resolved asset, permissions and document selection',()=>{
 for(const mutate of [h=>h.nodeById.set(h.record.id,{...h.record}),h=>h.record.fills[0]={...h.paint},h=>h.setUrl('rebound-image'),h=>h.state.selectedId='other',h=>h.setAllowed(false),h=>h.retire(),h=>h.state.dialogSession={id:2}]){const h=targetHarness(),target=h.capture('pixels');assert.equal(target.isCurrent(),true);mutate(h);assert.equal(target.isCurrent(),false);}
 const h=targetHarness(),target=h.capture('pixels');h.nodeById.set(h.record.id,{...h.record,name:'own successful edit'});assert.equal(target.isCurrent(),false);assert.equal(target.canFinish(),true,'Own synchronous commit can finish without accepting another delayed source');h.state.pageId='new-page';assert.equal(target.canFinish(),false);
});

test('real store -> adapter -> native Draw close preserves previous Draw routing before tool reset',async()=>{
 const state={activeToolbarMode:'illustration',activeDrawTool:'pen',activePenTool:'pen',activeColorEditor:null},calls=[],context={scopeKey:'doc',pageId:'page',ownerKey:'draw',available:true},store=createQuickToolbarStore();
 let paintOpen=true;const command=native('executeQuickToolbarCommand',{state,window:{FigmigEditorUI:{closePaintEditor(){paintOpen=false;calls.push(['paint-close']);}}},validateQuickToolbarCommand:()=>true,setToolbarMode:mode=>{calls.push(['mode',state.activeToolbarMode]);state.activeToolbarMode=mode;},setActiveTool:tool=>calls.push(['tool',tool,state.activeToolbarMode]),toolbarUi:{closeMenus:options=>calls.push(['close',options.only])}});
 createQuickToolbarReactAdapter({getContext:()=>context,getPresentation:()=>({mode:state.activeToolbarMode,activeTool:'pen',drawTool:'pen',draw:{visible:true,tool:'pen'}}),validateCommand:()=>true,executeCommand:command,editorUi:{connectQuickToolbar:engine=>store.getState().connect(engine),publishQuickToolbar:()=>store.getState().publish(),readQuickToolbarMenus:()=>store.getState().readMenus(),openQuickToolbarMenu:(...args)=>store.getState().openMenu(...args),closeQuickToolbarMenus:options=>store.getState().closeMenus(options),publishQuickToolbarCropZoom:value=>store.getState().publishCropZoom(value)}});
 assert.equal(await store.getState().dispatch({kind:'draw-close'}),true);assert.deepEqual(calls,[['mode','illustration'],['close','draw'],['paint-close'],['tool','move','design']]);assert.equal(state.activeDrawTool,'');assert.equal(state.activeColorEditor,null);assert.equal(paintOpen,false);
});

test('native vector Close preserves document, width, local and unfinished Pen command owners',()=>{
 const calls=[],state={strokeWidthProfileEditTargetId:'document:a',localVectorEditObjectId:null};let width=true,doc=true;
 const execute=native('executeQuickToolbarVectorCommand',{state,isStrokeWidthProfileEditMode:()=>width,isDocumentVectorEditMode:()=>doc,exitStrokeWidthProfileEditMode:()=>calls.push('width'),exitDocumentVectorEditMode:()=>calls.push('document'),setLocalVectorEditMode:id=>calls.push(['local',id]),flashToolHint:()=>calls.push('hint'),finalizePenDraft:()=>calls.push('draft'),returnToMoveToolAfterCreation:()=>calls.push('move'),renderQuickToolbar:()=>calls.push('toolbar'),renderCanvas:()=>calls.push('canvas')});
 execute({kind:'vector-tool',tool:'close'});assert.deepEqual(calls,['width','document']);calls.length=0;doc=false;state.localVectorEditObjectId='local';execute({kind:'vector-tool',tool:'close'});assert.deepEqual(calls,['width',['local','local']]);calls.length=0;width=false;state.draftObject={tool:'pen'};execute({kind:'vector-tool',tool:'close'});assert.deepEqual(calls,['draft']);
});

test('native image commit uses captured ID/paint slot and publishes assets only inside the guarded transaction',()=>{
 const h=targetHarness(),target=h.capture('pixels'),calls=[],data={},prepared={imageRef:'new-ref',asset:{assetUrl:'prepared',naturalWidth:20,naturalHeight:30}},canvas={width:20,height:30};
 const commit=native('commitImageToolbarCanvas',{publishImageDialog:()=>{},nodeById:h.nodeById,data,readPaintCollection:node=>node.fills.slice(),paintWithImageToolbarAsset:native('paintWithImageToolbarAsset',{}),nodeWithDetachedPaintStyle:(node,key,paints)=>({...node,[key]:paints}),commitSelectedNodeMutation(mutator,_target,options){calls.push(options);const ignored={id:'other',fills:[{type:'SOLID'}]};assert.equal(mutator(ignored),ignored);const next=mutator(h.nodeById.get(h.record.id));h.nodeById.set(next.id,next);return next;}});
 let current=false;const op={assertCurrent(){if(!current)throw Error('retired');}};assert.throws(()=>commit(target,prepared,canvas,{},op),/retired/);assert.deepEqual(data,{});current=true;const result=commit(target,prepared,canvas,{historyLabel:'test edit'},op);assert.equal(result.fills[0].imageRef,'new-ref');assert.equal(data.imageMap['new-ref'],'prepared');assert.equal(calls.length,1);assert.equal(calls[0].historyLabel,'test edit');assert.equal(calls[0].preserveSceneDocumentRaster,false);
});

test('actual native target plus async controller drops held decoded pixels after source rebinding',async()=>{
 const h=targetHarness(),wait=deferred(),calls=[];const controller=createImageToolbarOperationController({captureTarget:()=>h.capture('pixels'),readSource:()=>wait.promise,encodeCanvas:()=>{calls.push('encode');},prepareImageAsset:()=>{},readBlobDataUrl:()=>'',generateImageAssetRef:()=>'',commitPixels:()=>calls.push('commit'),finishUi:()=>calls.push('finish'),releaseSource:()=>calls.push('release'),releaseCanvas:()=>{}});
 const pending=controller.runPixels('remove-background',source=>source);h.setUrl('new-source');wait.resolve({canvas:{width:10,height:10}});assert.equal(await pending,false);assert.deepEqual(calls,['release']);assert.equal(controller.getBusyAction(),'');
});

test('native Vectorize publishes the new Inspector schema after its actual type/fill commit, never after retirement or failure',()=>{
 const before={id:'image',type:'RECTANGLE',fills:[{type:'IMAGE',imageRef:'source'}],imageRef:'source'},trace={vectorPaths:[{svgPath:'M0 0H32V24Z'}],fills:[{type:'SOLID',color:{r:1,g:0,b:0}}]},calls=[];
 let record=before,allowed=true,commitSucceeds=true;
 const commit=native('commitImageToolbarVector',{publishImageDialog:()=>{},commitSelectedNodeMutation(mutator,_target,options){calls.push(['commit',options.historyLabel]);const other={id:'other'};assert.equal(mutator(other),other);if(!commitSucceeds)return null;record=mutator(record);return record;},renderInspectorForDiscreteLiveMutation(){calls.push(['inspector',record.type,record.fills[0].type]);}});
 const op={assertCurrent(){if(!allowed)throw Error('retired');}};
 assert.equal(commit({nodeId:'image'},trace,{canvas:{width:32,height:24}},op),record);
 assert.deepEqual(calls,[['commit','vectorize image'],['inspector','VECTOR','SOLID']]);assert.equal(record.vectorViewWidth,32);assert.equal(Object.hasOwn(record,'imageRef'),false);
 calls.length=0;commitSucceeds=false;assert.equal(commit({nodeId:'image'},trace,{canvas:{width:32,height:24}},op),null);assert.deepEqual(calls,[['commit','vectorize image']]);
 calls.length=0;allowed=false;assert.throws(()=>commit({nodeId:'image'},trace,{canvas:{width:32,height:24}},op),/retired/);assert.deepEqual(calls,[]);
});

test('native media placement requires current operation before replacing queue or activating Image',()=>{
 const state={pendingImagePlacements:['existing']},calls=[];
 const commit=native('commitQuickToolbarMediaPlacements',{state,setActiveToolbarGroupItem:(...args)=>calls.push(['tool',...args]),flashToolHint:(...args)=>calls.push(['hint',...args]),renderQuickToolbar:()=>calls.push(['toolbar']),renderCanvas:()=>calls.push(['canvas'])});
 assert.throws(()=>commit([{mediaType:'VIDEO'}],{}, {assertCurrent(){throw Error('stale');}}),/stale/);assert.deepEqual(state.pendingImagePlacements,['existing']);assert.equal(calls.length,0);const assets=[{mediaType:'VIDEO'}];assert.equal(commit(assets,{}, {assertCurrent(){}}),true);assert.equal(state.pendingImagePlacements,assets);assert.deepEqual(calls[0],['tool','shape','image',{skipImageChooser:true,flash:false}]);assert.match(calls[1][1],/Click to place the video/);
});

test('native rasterize cannot upload or mutate after a held render outlives its selected source',async()=>{
 const wait=deferred(),record={id:'node',parentId:'page',type:'RECTANGLE'},nodeById=new Map([['node',record]]),state={pageId:'page'},calls=[];
 const run=native('rasterizeSelectionCommand',{selectedNode:()=>nodeById.get('node'),nodeById,state,fileHeaderContextKey:()=> 'doc',pageSwitchSettleToken:2,viewerSessionAllowsMutation:()=>true,currentPage:()=>({id:'page'}),nodeHasConcreteChildren:()=>false,buildCurrentFrameExportPayload:()=>({svgMarkup:'svg',target:{width:10,height:10}}),localExportPixelSize:()=>({width:10,height:10}),rasterizeSvgMarkupToBlob:()=>wait.promise,flashToolHint:()=>calls.push('hint'),imageUploadController:{prepareImageAsset:()=>calls.push('upload')},viewerContext:{documentId:'doc'}});
 const pending=run();nodeById.set('node',{...record});wait.resolve({});assert.equal(await pending,false);assert.deepEqual(calls,[]);
});

test('copy colors forwards scope into clipboard and suppresses delayed success after retirement',async()=>{
 const wait=deferred(),calls=[];let current=true;const copy=native('copyDevModeColors',{activeDevModeInspectorNode:()=>({id:'node'}),devModeColorClipboardText:()=> '#fff',copyTextToClipboard:(value,options)=>{calls.push(options);return wait.promise;},flashToolHint:()=>calls.push('hint')});const pending=copy(undefined,{isCurrent:()=>current});current=false;wait.resolve(true);assert.equal(await pending,false);assert.equal(calls.length,1);assert.equal(calls[0].isCurrent(),false);
});

test('crop fast publication computes only native scalar zoom/scale and never writes React DOM',()=>{
 const calls=[],sync=native('syncImageToolbarCropSliderDom',{utils:{clamp:(n,min,max)=>Math.max(min,Math.min(n,max))},imageToolbarCropSliderScaleValueFromZoom:n=>1+n/50,toolbarUi:{publishCropZoom:(...args)=>{calls.push(args);return true;}},renderQuickToolbar:()=>calls.push('full')});sync(125);assert.deepEqual(calls,[[100,3]]);
});

test('native snapshot is read-only and performs Actions eligibility walks only for the open Actions panel',()=>{
 const state={activeTool:'pen',activeToolbarMode:'illustration',activeDrawTool:'brush',drawPaint:{type:'SOLID'},drawColor:'#123456',drawOpacity:1,drawBrushSize:12,drawBrushPreset:'brush-a',imageToolbarMode:'',inspectorTab:'design'},before=JSON.stringify(state);let capabilities=0;
 const project=native('getQuickToolbarPresentation',{window:{FigmigEditorUI:{isPaintEditorOpen:collection=>collection==='drawColor'}},inspectorUiValue:()=>({tab:state.inspectorTab||'design'}),state,isVectorEditToolbarMode:()=>false,isStrokeWidthProfileEditMode:()=>false,isGradientPaint:()=>false,localDefaultInkColor:()=> '#000000',currentPage:()=>({id:'page'}),rgbaFromParts:()=>'',rgbaParts:()=>({}),shouldShowImageQuickToolbar:()=>false,activeImageFillPaintForSelectedNode:()=>null,canRequestDocumentEditAccess:()=>false,localSceneStatusMeta:()=>({label:'Saved',tone:'success'}),currentActiveToolbarItem:()=>({label:'Brush'}),QUICK_TOOL_CONFIG:{pen:{label:'Pen'}},document:{body:{classList:{contains:()=>false}}},currentToolbarGroupValue:key=>key,currentDrawToolLabel:()=> 'Brush',normalizedDrawStrokeSize:value=>value,DRAW_PENCIL_PRESET_BY_ID:new Map(),DEFAULT_DRAW_PENCIL_PRESET_ID:'pencil',DRAW_BRUSH_PRESET_BY_ID:new Map([['brush-a',{}]]),DEFAULT_DRAW_BRUSH_PRESET_ID:'brush-a',imageToolbarCropSliderScaleValueFromZoom:()=>1,imageToolbarCropPresetStatus:()=> 'custom',getQuickActionsCapabilities:()=>{capabilities++;return {'selection.flatten':true};},activeToolHint:()=> 'Draw'});
 const normal=project({menus:{toolbar:''}});assert.equal(normal.draw.colorExpanded,true);assert.equal(normal.draw.size,12);assert.equal(normal.draw.color,'#123456');assert.equal(capabilities,0);assert.deepEqual(normal.actions,{});assert.equal(project({menus:{toolbar:'actions'}}).actions['selection.flatten'],true);assert.equal(capabilities,1);assert.equal(JSON.stringify(state),before);
});

test('native source loader clears an abandoned decoded Image before it can allocate a canvas',async()=>{
 const wait=deferred(),images=[],calls=[];let current=true;
 class Image {constructor(){images.push(this);this.naturalWidth=20;this.naturalHeight=30;}decode(){return wait.promise;}}
 const load=native('imageToolbarSourceCanvas',{Image,document:{createElement:()=>calls.push('canvas')}}),target={paint:{type:'IMAGE'},sourceUrl:'captured-image'},op={assertCurrent(){if(!current)throw Error('retired');}};
 const pending=load(target,{},op);assert.equal(images[0].src,'captured-image');current=false;wait.resolve();await assert.rejects(pending,/retired/);assert.equal(images[0].src,'');assert.deepEqual(calls,[]);
});

test('cold JSON restore renders persisted generated local rasters without guessing an asset path or mutating the map',async()=>{
 const {createDocumentAssetResolver}=await import('./document-asset-resolver.js');
 const data={imageMap:{},assetsBaseUrl:'/fixture/assets'},resolver=createDocumentAssetResolver({documentId:'',imageMap:data.imageMap,getApiFetch:()=>{throw Error('Offline encoded raster must not request a signed URL');}}),href=native('sceneDocumentImageHref',{data,documentAssetResolver:resolver});
 const stored=JSON.stringify({id:'image',fills:[{type:'IMAGE',imageRef:'local-asset-abc123',imageHash:'local-asset-abc123',imageUrl:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg=='}]}),restored=JSON.parse(stored);
 assert.equal(href(restored.fills[0]),restored.fills[0].imageUrl);assert.deepEqual(data.imageMap,{});data.imageMap['local-asset-abc123']='stale-session';assert.equal(href(restored.fills[0]),restored.fills[0].imageUrl);
 for(const imageUrl of ['https://unrelated.example/image.png','blob:old-session','data:image/svg+xml;base64,PHN2Zz4=']){assert.equal(href({...restored.fills[0],imageUrl}),'stale-session');}
 assert.equal(href({...restored.fills[0],imageRef:'decoded-unknown'}),'/fixture/assets/images/decoded-unknown.png');assert.equal(href({...restored.fills[0],imageRef:'unsafe/path'}),'');
 const canonical=native('sceneDocumentImageHref',{data,documentAssetResolver:{renderUrlForPaint:()=> '/signed-current'}});assert.equal(canonical(restored.fills[0]),'/signed-current');
 resolver.destroy();
});
