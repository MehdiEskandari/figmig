import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseAst} from 'rolldown/parseAst';
import {createImageDialogStore} from '../image-dialog-test-support.mjs';
import {createImageDialogReactAdapter} from './image-dialog-react-adapter.js';
import {createImageToolbarOperationController} from './image-toolbar-operation-controller.js';
import {parseImageEditPrompt,applyPromptOperationsRgba,sharpenRgba} from './image-toolbar-operations.js';
const source=readFileSync(new URL('../viewer-app.js',import.meta.url),'utf8'),functions=new Map();let adapter;
function visit(n){if(!n||typeof n!=='object')return;if(n.type==='FunctionDeclaration'&&n.id)functions.set(n.id.name,source.slice(n.start,n.end));if(n.type==='VariableDeclaration'&&n.declarations.some(d=>d.id.name==='imageDialogUi'))adapter=source.slice(n.start,n.end);for(const value of Object.values(n)){if(Array.isArray(value))value.forEach(visit);else if(value&&typeof value==='object')visit(value);}}visit(parseAst(source));
const native=(name,env)=>Function('env',`with(env){return (${functions.get(name)});}`)(env);
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return{promise,resolve};};
function harness(){
 const first={id:'image',type:'RECTANGLE',name:'Source',width:32,height:24,fills:[{type:'IMAGE',imageRef:'original'}]},nodeById=new Map([['image',first]]),state={pageId:'page',selectedId:'image',selectedLayerTreeIds:['image'],activeTool:'move',activeToolbarMode:'design',inspectorTab:'design',imageToolbarMode:''},calls=[];
 const identities=new WeakMap();let identity=0,allowed=true,decoded=null,url='original.png',assets=0;
 const store=createImageDialogStore(),ui={connectImageDialog:engine=>store.getState().connect(engine),publishImageDialog:()=>store.getState().publish(),openImageDialog:(...args)=>store.getState().open(...args),closeImageDialog:options=>store.getState().close(options),readImageDialogSession:()=>store.getState().session()};
 const env={inspectorUiValue:()=>({tab:'design'}),state,nodeById,data:{},quickToolbarPresentationReady:true,prototypePlayerSurface:false,pageSwitchSettleToken:1,viewerContext:{documentId:''},window:{FigmigEditorUI:ui},document:{activeElement:null,body:{classList:{contains:()=>false}}},fileHeaderContextKey:()=> 'document:actor',viewerSessionAllowsMutation:()=>allowed,selectedNode:()=>nodeById.get(state.selectedId),activeImageFillIndexForSelectedNode:()=>0,activeImageFillPaintForSelectedNode:()=>nodeById.get(state.selectedId)?.fills[0],shouldShowImageQuickToolbar:()=>nodeById.get(state.selectedId)?.fills[0]?.type==='IMAGE',assetPreviewUrlForPaint:paint=>paint.imageRef==='original'?url:paint.imageUrl,contextMenuIdentity:value=>{if(!value||typeof value!=='object')return 0;if(!identities.has(value))identities.set(value,++identity);return identities.get(value);},createImageDialogReactAdapter:deps=>createImageDialogReactAdapter({...deps,editorUi:ui}),createImageToolbarOperationController,imageToolbarOperations:null,toolbarUi:{closeMenus:()=>calls.push('close-menu')},imageToolbarCanvasBlob:()=>({type:'image/png'}),imageUploadController:{generateImageAssetRef:()=>`generated-${++assets}`},FileReader:class{readAsDataURL(){this.result='data:image/png;base64,result';this.onload();}},imageToolbarSourceCanvas:()=>decoded?.promise||{image:{src:'source'},canvas:{width:32,height:24},context:{getImageData:()=>({data:new Uint8ClampedArray(32*24*4)})}},imageToolbarModeActionLabel:value=>value,flashToolHint:message=>calls.push(['hint',message]),resetImageToolbarMode:()=>calls.push('reset'),traceImageToVectorPaths:()=>({vectorPaths:[{svgPath:'M0 0H32V24Z'}],fills:[{type:'SOLID'}]}),readPaintCollection:node=>node.fills.slice(),nodeWithDetachedPaintStyle:(node,key,paints)=>({...node,[key]:paints}),renderInspectorForDiscreteLiveMutation:()=>calls.push(['inspector',nodeById.get('image').type]),parseImageEditPrompt,applyPromptOperationsRgba,sharpenRgba,writeImageToolbarPixels:()=>{},commitSelectedNodeMutation(mutator,_target,options){calls.push(['commit',options.historyLabel]);const result=mutator(nodeById.get(state.selectedId));nodeById.set(result.id,result);return result;}};
 for(const name of ['getQuickToolbarContext','getImageDialogContext','publishImageDialog','openImageToolbarDialog','captureImageToolbarOperationTarget','commitImageToolbarCanvas','commitImageToolbarVector','paintWithImageToolbarAsset','runImageToolbarPixels','submitImageToolbarPrompt','vectorizeImageToolbarImage','initializeImageToolbarOperations'])env[name]=native(name,env);
 env.renderQuickToolbar=()=>env.publishImageDialog();env.commitQuickToolbarMediaPlacements=()=>{throw Error('Not a dialog command');};
 env.imageDialogUi=Function('env',`with(env){${adapter};return imageDialogUi;}`)(env);
 env.imageToolbarOperations=env.initializeImageToolbarOperations();
 return{env,store,calls,state,nodeById,first,setAllowed:value=>allowed=value,setUrl:value=>url=value,hold:()=>decoded=deferred()};
}
test('native bootstrap context avoids all selected-image reads until ready, player never projects',()=>{
 const h=harness();h.env.selectedNode=()=>{throw Error('Cold read');};h.env.quickToolbarPresentationReady=false;assert.equal(h.env.getImageDialogContext().available,false);h.env.quickToolbarPresentationReady=true;h.env.prototypePlayerSurface=true;assert.equal(h.env.getImageDialogContext().available,false);
});
test('real adapter, native target and operation phase accept own pixel/vector commit and finish exactly their session',async()=>{
 for(const kind of ['edit-prompt','vectorize']){
  const h=harness(),s=()=>h.store.getState();assert.equal(h.env.openImageToolbarDialog(kind),true);s().setPrompt('Make it brighter');const session=s().session().id;
  assert.equal(await s().submit(),true,kind);assert.equal(s().dialog,null);assert.equal(s().busy,false);assert.equal(h.env.imageToolbarOperations.getBusyAction(),'');assert.equal(h.calls.filter(c=>Array.isArray(c)&&c[0]==='commit').length,1);assert.notEqual(h.nodeById.get('image'),h.first);
  if(kind==='vectorize'){assert.equal(h.nodeById.get('image').type,'VECTOR');assert.deepEqual(h.calls.find(c=>Array.isArray(c)&&c[0]==='inspector'),['inspector','VECTOR']);assert.equal(s().scope.sourceKey,'');}
  else assert.equal(h.nodeById.get('image').fills[0].imageRef,'generated-1');
  assert.equal(h.calls.filter(c=>Array.isArray(c)&&c[0]==='hint').length,2);assert.ok(session>0);
 }
});
test('actual native preparation cannot commit across source replacement, page ABA, capability loss or a new dialog',async()=>{
 for(const retire of [h=>{h.nodeById.set('image',{...h.first});},h=>h.setUrl('rebound.png'),h=>{h.env.pageSwitchSettleToken+=2;},h=>h.setAllowed(false),h=>{h.store.getState().close();h.env.openImageToolbarDialog('edit-prompt');h.store.getState().setPrompt('new draft');}]){
  const h=harness(),gate=h.hold();h.env.openImageToolbarDialog('vectorize');const pending=h.store.getState().submit();retire(h);h.env.publishImageDialog();gate.resolve({image:{src:'retired'},canvas:{width:32,height:24},context:{}});assert.equal(await pending,false);assert.equal(h.calls.some(c=>Array.isArray(c)&&c[0]==='commit'),false);assert.equal(h.env.data.imageMap,undefined);assert.equal(h.env.imageToolbarOperations.getBusyAction(),'');
  if(h.store.getState().dialog)assert.equal(h.store.getState().prompt,'new draft');
 }
});
test('native source key distinguishes concrete records, paint slots and resolved asset rebinding while owner ignores own pixels',()=>{
 const h=harness(),initial=h.env.getImageDialogContext();h.nodeById.set('image',{...h.first,fills:[{...h.first.fills[0]}]});const replaced=h.env.getImageDialogContext();assert.notEqual(replaced.sourceKey,initial.sourceKey);assert.equal(replaced.ownerKey,initial.ownerKey);h.setUrl('new.png');assert.notEqual(h.env.getImageDialogContext().sourceKey,replaced.sourceKey);h.env.pageSwitchSettleToken++;assert.notEqual(h.env.getImageDialogContext().ownerKey,initial.ownerKey);
});
test('native failed current preparation leaves the form editable, while success publication never uses legacy close',async()=>{
 const h=harness();h.env.imageToolbarSourceCanvas=()=>{throw Error('Decode failed');};h.env.imageToolbarOperations=h.env.initializeImageToolbarOperations();h.env.openImageToolbarDialog('edit-prompt');h.store.getState().setPrompt('warm');assert.equal(await h.store.getState().submit(),false);assert.equal(h.store.getState().dialog.kind,'edit-prompt');assert.equal(h.store.getState().busy,false);assert.equal(h.store.getState().prompt,'warm');assert.equal(h.calls.some(c=>Array.isArray(c)&&c[0]==='hint'&&c[1]==='Decode failed'),true);assert.equal(h.nodeById.get('image'),h.first);
});
