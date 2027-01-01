import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import * as utils from './core/utils.js';
import { readFileSync } from 'node:fs';
import { createPaintDefinitionCustomEngine } from './viewer-app/paint-definition-custom-engine.js';
import { createPaintEditorValues } from './viewer-app/paint-editor-values.js';
import { createPaintEditorPresentation } from './viewer-app/paint-editor-presentation.js';
import { createRecordPaintTestHarness } from './viewer-app/paint-editor-record-test-support.mjs';
import { installedNative } from './viewer-app/inspector-appearance-native-test-support.mjs';
import { documentRecordsEquivalent } from './core/document-records.js';
import { createPaintDefinitionCreateLifecycle } from './viewer-app/paint-definition-create-lifecycle.js';
import { viewerFunctionSource } from './viewer-app/viewer-function-test-support.mjs';
const built=await build({stdin:{contents:`export * from './store';export * from './engine-router';export * from './host-bridge';export {createDefinitionCustomStoreView} from './host';export * from './components/nested';export {createElement} from 'react';export {renderToStaticMarkup} from 'react-dom/server';`,resolveDir:new URL('./src/features/paint-editor/',import.meta.url).pathname,loader:'ts'},bundle:true,write:false,platform:'node',format:'esm',jsx:'automatic',banner:{js:`import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(new URL(import.meta.url).pathname)});`}});
const api=await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].contents).toString('base64')}`);
const source=readFileSync(new URL('./viewer-app.js',import.meta.url),'utf8');
const native=(name,env)=>Function('env',`with(env){return (${viewerFunctionSource(source,name)});}`)(env);
const noop=()=>{};
function fixture({projectAlias,paint={type:'SOLID',color:'#123456',opacity:.8}}={}){
 const reports=[],calls=[],tickets=new Map(),router=api.createPaintEditorEngineRouter(),store=api.createPaintEditorStore({report:e=>reports.push(e)});
 let record={id:'shape',fills:[paint]},scope=0,paintLive=false,publishHook=noop;
 const env={utils};for(const name of ['rgbaParts','rgbaFromParts'])env[name]=native(name,env);
 const current=snapshot=>snapshot.record===record&&snapshot.scope===scope;
 const namespace=createPaintDefinitionCreateLifecycle({
  ...env,projectAlias,consumeEntrance(ticket){const value=tickets.get(ticket);tickets.delete(ticket);return value;},current,
  projectSource:()=>record,readPaintCollection:(node,collection)=>node[collection],variableState:()=>({collections:[],variables:[]}),collectionWritable:()=>true,
  paintCssColorWithOpacity:paint=>env.rgbaFromParts({...env.rgbaParts(paint.color),a:paint.opacity}),
  project(snapshot,draft){return {kind:'definition',tab:draft.tab,name:draft.name,description:draft.description,editable:true,preview:'#123456',width:304,extraRows:0,
   rows:draft.stylePaints.map((paint,sourceIndex)=>({sourceIndex,colorInput:true,editable:true,visible:paint.visible!==false,hex:typeof paint.color==='string'?paint.color.replace('#',''):'',opacityLabel:String(paint.opacity*100),preview:paint.color,label:'Solid'})),
   collections:[],collectionLabel:'',collectionMenuOpen:draft.collectionMenuOpen,alias:{id:'',label:'',color:'',shown:false},direct:{hex:'123456',color:draft.sourceColor,opacityLabel:String(env.rgbaParts(draft.sourceColor).a*100)},submitLabel:draft.tab==='style'?'Create style':'Create variable'};},
  publish(){calls.push('publish');store.getState().publish();publishHook();},release(snapshot,reason){calls.push(['release',reason]);},
  plan:{create(snapshot,draft){calls.push('create-plan');return current(snapshot)?{kind:'create'}:null;},structural(snapshot,action,index){return current(snapshot)?{kind:action,index}:null;}},
  transaction:{commit(snapshot,plan,protocol){assert.equal(current(snapshot),true);calls.push(['commit',plan.kind]);
   if(plan.kind==='create')return{accepted:true,status:'committed',snapshot};
   record={...record,fills:plan.kind==='add'?[...record.fills,{type:'SOLID',color:'#000000',opacity:.2}]:record.fills.filter((_p,i)=>i!==plan.index)};
   const next={...snapshot,record,sources:[{owner:'document',id:record.id,record}]};paintLive=false;
   assert.equal(protocol.acknowledge(next),true);store.getState().publish();publishHook();return{accepted:true,status:'committed',snapshot:next};}},
 });
 const engine={definition:namespace,open(){paintLive=true;return'parent';},isCurrent:token=>token==='parent'&&paintLive,read:()=>({target:{collection:'fills',index:0},metrics:{width:240,height:444}}),close(){paintLive=false;calls.push('paint-close');},
  execute(token,command,op){assert.equal(token,'parent');assert.equal(op.isCurrent(),true);if(command.kind!=='create-definition')return false;
   const ticket={};tickets.set(ticket,{record,scope,primary:{owner:'document',id:record.id,collection:'fills',index:0},sources:[{owner:'document',id:record.id,record}]});
   const definitionToken=namespace.open(ticket);return{accepted:!!definitionToken,definitionToken};}
 };
 router.register(['fills'],engine);store.getState().connect(router.engine);
 const get=()=>store.getState();
 return{store,get,router,namespace,engine,calls,reports,record:()=>record,
  open(){assert.equal(get().open({collection:'fills',index:0}),true);assert.equal(get().execute({kind:'create-definition',entryType:'variable'}),true);return get().definitionToken;},
  retire(){scope++;get().publish();},onPublish(fn){publishHook=fn;},};
}
const color={kind:'definition-value',field:'color'},opacity={kind:'definition-value',field:'opacity'};

test('real lifecycle is adopted through translated command; its own acknowledged structural edit retires parent only',()=>{
 const h=fixture(),token=h.open();assert.match(token,/paint-definition-route:/);assert.equal(h.get().definition.snapshot.name,'Color');
 assert.equal(h.get().definitionCommand(token,{kind:'definition-tab',tab:'style'}).accepted,true);
 assert.equal(h.get().definitionCommand(token,{kind:'definition-add'}).accepted,true);
 assert.equal(h.get().editorToken,null);assert.equal(h.get().snapshot,null);assert.equal(h.get().definitionToken,token);assert.equal(h.get().definition.snapshot.rows.length,2);
 assert.equal(h.router.engine.definition.isCurrent(token),true);assert.equal(h.get().definitionCommand(token,{kind:'definition-remove',sourceIndex:1}).accepted,true);
 assert.equal(h.get().definition.snapshot.rows.length,1);assert.equal(h.get().definitionCommand(token,{kind:'definition-submit'}).accepted,true);assert.equal(h.get().definitionToken,null);
 assert.deepEqual(h.reports,[]);
});
test('per-control invalid and IME edits stay raw through unrelated input and Atomic form rendering',()=>{
 const h=fixture(),token=h.open();h.get().definitionInput(token,color,'12');h.get().definitionInput(token,opacity,'.');
 let state=h.get();assert.equal(state.definition.edits.length,2);
 const callbacks={command:noop,field:noop,key:()=>false,menuKey:()=>false};
 const html=api.renderToStaticMarkup(api.createElement(api.PaintDefinitionForm,{snapshot:state.definition.snapshot,edit:state.definition.edit,edits:state.definition.edits,callbacks,position:{left:12,top:12,extraHeight:0}}));
 assert.match(html,/aria-label="Color" aria-invalid="true"[^>]*value="12"/);assert.match(html,/aria-label="Opacity" aria-invalid="true"[^>]*value="\."/);
 h.get().definitionInput(token,opacity,'25');h.get().definitionFieldKey(token,opacity,{key:'Enter',shiftKey:false,isComposing:false});
 assert.equal(h.get().definition.edits.find(edit=>edit.control.field==='color').draft,'12');
 assert.equal(h.get().definitionCommand(token,{kind:'definition-submit'}).accepted,false);assert.deepEqual(h.get().definitionFocus.target,{kind:'field',control:color});
 h.get().definitionInput(token,color,'ABCDEF',true);assert.equal(h.get().definitionFieldKey(token,color,{key:'Enter',shiftKey:false,isComposing:true}).handled,false);
 assert.equal(h.get().definitionCommand(token,{kind:'definition-submit'}).accepted,false);assert.equal(h.calls.includes('create-plan'),false);
 h.get().definitionInput(token,color,'ABCDEF',false);assert.equal(h.get().definitionCommand(token,{kind:'definition-submit'}).accepted,true);assert.equal(h.get().definitionToken,null);
});
test('foreign scope closes the independent definition and stale callbacks cannot write or steal new registration',()=>{
 const h=fixture(),old=h.open();h.retire();assert.equal(h.get().definitionToken,null);
 const count=h.calls.length;assert.equal(h.get().definitionInput(old,color,'ABCDEF').accepted,false);assert.equal(h.calls.length,count);
 const next=h.open();h.router.unregister(['fills']);h.router.register(['fills'],h.engine);h.get().publish();assert.equal(h.get().definitionToken,null);assert.equal(h.namespace.isCurrent(next),false);
 const newer=h.open();assert.notEqual(newer,next);assert.equal(h.get().definitionCommand(next,{kind:'definition-close'}).accepted,false);assert.equal(h.get().definitionToken,newer);
});
test('definition publication reentry cannot apply a second action or resurrect its retired scope',()=>{
 const h=fixture(),token=h.open();let nested;
 h.onPublish(()=>{nested=h.get().definitionInput(token,color,'112233');h.retire();});
 assert.equal(h.get().definitionInput(token,color,'ABCDEF').accepted,false);assert.equal(nested.accepted,false);assert.equal(h.get().definitionToken,null);assert.deepEqual(h.reports,[]);
});
test('captured host surface forwards creation on the current parent only, including explicit gradient stop',()=>{
 const h=fixture(),bridge=api.createPaintEditorHostBridge(h.store),anchor={isConnected:true,getBoundingClientRect:()=>({left:800,top:700,width:24,height:24})};
 assert.equal(bridge.open({collection:'fills',index:0},anchor),true);const parent=h.get().editorToken;
 bridge.ports.surface('create-definition',{editorToken:parent,gradientStopIndex:1});assert.ok(h.get().definitionToken);
 const definition=h.get().definitionToken;h.get().close();bridge.ports.surface('create-definition',{editorToken:parent});assert.equal(h.get().definitionToken,definition);
 bridge.dispose();h.get().disconnect();assert.equal(h.get().definitionToken,null);
});

function customFixture(){
 const h=fixture(),base=h.namespace;let alias=null,value='123456',draftVersion=0,serial=0;const tickets=new Map(),editors=new Map(),calls=[];
 const live=token=>editors.get(token)===draftVersion&&alias==='custom';
 const custom={open(target){const version=tickets.get(target.captureToken);tickets.delete(target.captureToken);if(version!==draftVersion||alias!=='custom')return null;const token=`custom:${++serial}`;editors.set(token,version);return token;},isCurrent:live,
  read(token,ui){assert.equal(live(token),true);return {target:{collection:'styleVariableDraft',index:0},metrics:{width:240,height:496},ui,color:{hex:value},nested:{providerViewer:null}};},
  close(token,reason){calls.push(['close',token,reason]);editors.delete(token);},
  begin(token,control,kind,op){assert.equal(op.isCurrent(),true);calls.push(['begin',control,kind]);return{token:'custom-edit',value};},
  preview(token,session,next,op){assert.equal(op.isCurrent(),true);calls.push(['preview',next]);value=String(next);h.get().publish();return{valid:true,accepted:true};},
  finish(token,session,reason,op){calls.push(['finish',reason,op.isCurrent()]);return{status:op.isCurrent()?'committed':'released',accepted:op.isCurrent()};},
  execute(token,command,op){calls.push(['execute',command]);return op.isCurrent();},request:async()=>false};
 const ns={...base,custom,
  read(token){const view=base.read(token);return view?{...view,alias:alias==='custom'?{kind:'custom',picker:{}}:alias==='libraries'?{kind:'libraries',groups:[],sources:[],query:'',editable:true}:null}:null;},
  captureCustom(token){if(!base.isCurrent(token)||alias!=='custom')return null;const ticket=`ticket:${++serial}`;tickets.set(ticket,draftVersion);return ticket;},
  command(token,command){if(!base.isCurrent(token))return{accepted:false};if(['alias-open','alias-tab','alias-close'].includes(command.kind)){alias=command.kind==='alias-close'?null:command.tab;draftVersion++;h.get().publish();return{accepted:true};}return base.command(token,command);},};
 h.engine.definition=ns;return{...h,custom,customCalls:calls,value:()=>value};
}
test('Custom reuses the existing owner protocol inside one Zustand tree while editing only a captured private draft',()=>{
 const h=customFixture(),definition=h.open(),before=structuredClone(h.record());let notifications=0;const unsub=h.store.subscribe(()=>notifications++);
 assert.equal(h.get().definitionCommand(definition,{kind:'alias-open',tab:'custom'}).accepted,true);
 const slice=h.get().definitionCustom;assert.ok(slice.snapshot);assert.match(slice.editorToken,/paint-route:/);const oldToken=slice.editorToken;
 assert.equal(slice.begin({kind:'field',field:'hex'}),true);h.get().definitionCustom.setDraft('AA',true);assert.equal(h.customCalls.some(call=>call[0]==='preview'),false);
 h.get().definitionCustom.setDraft('AABBCC',false);assert.equal(h.value(),'AABBCC');assert.equal(h.get().definitionCustom.edit.draft,'AABBCC');assert.ok(notifications>0);assert.deepEqual(h.record(),before);
 assert.equal(h.get().definitionCustom.finish('enter').accepted,true);assert.equal(h.get().definitionToken,definition);
 const facade=api.createDefinitionCustomStoreView(h.store,definition,h.get().definitionCustom);assert.equal(facade.getState().selectTab('libraries'),true);assert.equal(h.get().definitionCustom,null);assert.equal(h.get().definition.alias.kind,'libraries');
 assert.equal(slice.execute({kind:'swatch',color:'#FFFFFF'}),false);assert.equal(h.get().definitionToken,definition);
 h.get().definitionCommand(definition,{kind:'alias-open',tab:'custom'});assert.notEqual(h.get().definitionCustom.editorToken,oldToken);
 const newer=h.get().definitionCustom;facade.getState().close();assert.equal(h.get().definitionCustom,null);assert.equal(h.get().definitionToken,definition);assert.equal(newer.begin({kind:'alpha'},7),false);
 unsub();assert.deepEqual(h.reports,[]);
});
test('Custom route and pending gesture are fenced by exact definition registration replacement',()=>{
 const h=customFixture(),definition=h.open();h.get().definitionCommand(definition,{kind:'alias-open',tab:'custom'});
 const previous=h.get().definitionCustom;previous.begin({kind:'alpha'},7);h.router.unregister(['fills']);h.router.register(['fills'],h.engine);h.get().publish();
 assert.equal(h.get().definitionCustom,null);assert.equal(h.get().definitionToken,null);assert.equal(previous.previewPointer(7,.5),false);assert.equal(h.customCalls.some(call=>call[0]==='preview'),false);
 const newDefinition=h.open();h.get().definitionCommand(newDefinition,{kind:'alias-open',tab:'custom'});const next=h.get().definitionCustom;
 previous.close();assert.equal(h.get().definitionCustom,next);assert.equal(h.get().definitionToken,newDefinition);
});

function nativeCustomFixture(paint){
 const nativeHarness=createRecordPaintTestHarness(),env=nativeHarness.env,projector=createPaintEditorPresentation(env);
 const h=fixture({paint,projectAlias:(_snapshot,draft)=>draft.aliasPickerOpen?{kind:draft.aliasPickerTab,picker:{},groups:[],sources:[],query:draft.aliasSearch,editable:true}:null});
 const custom=createPaintDefinitionCustomEngine({lifecycle:h.namespace,values:createPaintEditorValues(env),
  auxiliary:{...env,equivalent:documentRecordsEquivalent,parseColorString:env.utils.parseColorString,clamp:env.utils.clamp,
   localSolidPaint:()=>assert.fail('definition cannot write Draw'),pageBackgroundSyntheticPaint:installedNative('pageBackgroundSyntheticPaint',env),currentPageStoredBackgroundColor:installedNative('currentPageStoredBackgroundColor',env),readDrawDefaults:()=>null},
  readUi:nativeToken=>h.router.ownsDefinitionCustomToken(h.get().definitionCustom?.editorToken,nativeToken)?h.get().definitionCustom.ui:{},
  project(value,ui,options={}){
   if(Number.isInteger(options.gradientStopIndex)){
    const stop=env.gradientStopsForPaint(value.paint)[options.gradientStopIndex],rgba=env.rgbaParts(stop.color),paint={type:'SOLID',color:env.rgbaFromParts({...rgba,a:1}),opacity:rgba.a};
    return projector.read({active:true,editable:true,node:{id:'draft-source',type:'RECTANGLE',styleVariableDraft:[paint]},editor:{collection:'styleVariableDraft',index:0},itemOverride:paint,dataCollection:'styleVariableDraft',dataIndex:0,gradientStopIndex:options.gradientStopIndex,activePickerTabOverride:'custom',variantOverride:{name:'gradientStop',showLibrariesTab:false,showCreateStyleAction:false,showPaintTypeControls:false,showBlendControls:false,showContrastControls:false,allowColorModelMenu:true,allowNonSolidPaintTypes:false,customHeight:496}},ui);
   }
   return projector.read({active:true,editable:true,node:{id:'draft-source',type:'RECTANGLE',styleVariableDraft:[value.paint]},editor:{collection:'styleVariableDraft',index:0},itemOverride:value.paint,activePickerTabOverride:'custom',variantOverride:{name:'styleVariableDraft',showLibrariesTab:true,showCreateStyleAction:false,showPaintTypeControls:false,showBlendControls:false,showContrastControls:false,allowColorModelMenu:true,allowNonSolidPaintTypes:false,customHeight:496}},ui);},
  allowed(view,intent){return view.editable&&(intent.control==='field'?view.color.model.fields.some(field=>field.enabled):['spectrum','hue','alpha'].includes(intent.control)?view.color[intent.control].enabled:intent.command==='select-tab'||intent.command==='gradient-select'&&view.gradient.stops.some(stop=>stop.index===intent.stopIndex));},});
 h.engine.definition={...h.namespace,custom};return h;
}
test('actual native Custom engine, auxiliary draft planner, values and projector compose through the single typed owner',()=>{
 const h=nativeCustomFixture();const definition=h.open(),before=structuredClone(h.record());
 h.get().definitionCommand(definition,{kind:'alias-open',tab:'custom'});let current=h.get().definitionCustom;
 assert.ok(current.snapshot);assert.equal(current.begin({kind:'field',field:'opacity'}),true);assert.equal(h.get().definitionCustom.setDraft('37'),true);
 assert.equal(h.get().definitionCustom.snapshot.color.alpha.value,37);assert.equal(h.get().definitionCustom.edit.draft,'37');assert.equal(h.get().definitionCustom.finish('enter').accepted,true);
 assert.equal(h.get().definitionCustom.begin({kind:'alpha'},12),true);assert.equal(h.get().definitionCustom.previewPointer(12,.19),true);assert.equal(h.get().definitionCustom.finish('pointer-cancel',12).accepted,true);
 assert.equal(h.get().definitionCustom.snapshot.color.alpha.value,19,'native private draft deliberately retains acknowledged pointer cancellation');assert.deepEqual(h.record(),before);assert.equal(h.calls.some(call=>Array.isArray(call)&&call[0]==='commit'),false);
 const facade=api.createDefinitionCustomStoreView(h.store,definition,h.get().definitionCustom);assert.equal(facade.getState().selectTab('libraries'),true);assert.equal(h.get().definitionCustom,null);assert.equal(h.get().definitionToken,definition);
 h.get().closeDefinition();assert.deepEqual(h.record(),before);assert.deepEqual(h.reports,[]);
});

test('existing gradient Style Custom supports an independently scoped nested stop through actual native policies',()=>{
 const h=nativeCustomFixture({type:'GRADIENT_LINEAR',opacity:1,gradientStops:[{position:0,color:'#123456'},{position:1,color:'#AABBCC'}]}),definition=h.open(),before=structuredClone(h.record());
 h.get().definitionCommand(definition,{kind:'definition-tab',tab:'style'});assert.equal(h.get().definitionCommand(definition,{kind:'definition-paint-open',sourceIndex:0}).accepted,true);
 assert.equal(h.get().definitionCustom.execute({kind:'gradient-select',stopIndex:1}),true);h.get().definitionCustom.updateUi({gradientStopColorOpen:1});
 assert.equal(h.get().definitionCustom.nestedSnapshot.target.gradientStopIndex,1);assert.equal(h.get().definitionCustom.nestedSnapshot.color.model.fields.find(field=>field.key==='hex').value,'AABBCC');
 assert.equal(h.get().definitionCustom.begin({kind:'field',field:'hex',gradientStopIndex:1}),true);assert.equal(h.get().definitionCustom.setDraft('FF0000'),true);assert.equal(h.get().definitionCustom.finish('enter').accepted,true);
 assert.equal(h.get().definitionCustom.nestedSnapshot.color.model.fields.find(field=>field.key==='hex').value,'FF0000');assert.equal(h.get().definitionCustom.snapshot.gradient.stops[0].hex,'123456');assert.equal(h.get().definitionCustom.snapshot.gradient.stops[1].hex,'FF0000');
 const old=h.get().definitionCustom;h.get().definitionCommand(definition,{kind:'definition-tab',tab:'variable'});assert.equal(h.get().definitionCustom,null);assert.equal(old.begin({kind:'alpha',gradientStopIndex:1},9),false);assert.deepEqual(h.record(),before);assert.deepEqual(h.reports,[]);
});
