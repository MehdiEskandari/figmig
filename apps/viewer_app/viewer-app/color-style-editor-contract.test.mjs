import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { build } from 'esbuild';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { documentStyleDescription, documentStyleNodeWithDescription } from './document-style-metadata.js';
import { colorStylePaintsAfterAction, colorStylePreviewBackground } from './color-style-editor.js';
import { viewerFunctionSource, viewerFactoryPortSource } from './viewer-function-test-support.mjs';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../viewer.css', import.meta.url), 'utf8');
const evaluate = (text, env) => Function('env', `with(env){return (${text});}`)(env);
const { outputFiles } = await build({ entryPoints: [new URL('../src/features/paint-editor/components/nested/organisms/PaintLocalStyleEditor.tsx', import.meta.url).pathname],
  bundle:true,write:false,platform:'node',format:'esm',jsx:'automatic',external:['react','react-dom'] });
// Resolve React from this repository rather than a temporary data URL.
const { createRequire } = await import('node:module');
const ssrBundle=await build({stdin:{contents:outputFiles[0].text,resolveDir:new URL('../',import.meta.url).pathname},bundle:true,write:false,platform:'node',format:'cjs',external:['react','react-dom']});
const module={exports:{}};Function('require','module','exports',ssrBundle.outputFiles[0].text)(createRequire(import.meta.url),module,module.exports);
const { PaintLocalStyleEditor }=module.exports;

test('native flyout refresh retains existing focused carriers when adjacent markup changes', () => {
  const context=vm.createContext({});vm.runInContext(viewerFunctionSource(source,'reconcileDesignFlyoutChildOrder'),context);
  const focused={},picker={},parent={childNodes:[{},picker,{},focused,{}],removed:[],moved:[],
    removeChild(child){this.removed.push(child);this.childNodes.splice(this.childNodes.indexOf(child),1);},
    insertBefore(child,before){if(this.childNodes.includes(child)){this.moved.push(child);this.childNodes.splice(this.childNodes.indexOf(child),1);}
      this.childNodes.splice(before?this.childNodes.indexOf(before):this.childNodes.length,0,child);}};
  const next=[{},picker,{},focused,{}];context.reconcileDesignFlyoutChildOrder(parent,next);
  assert.deepEqual(parent.childNodes,next);assert(!parent.removed.includes(focused));assert(!parent.removed.includes(picker));assert.deepEqual(parent.moved,[]);
});

test('installed native projection and canonical React form retain top-first forward paint indices', () => {
  const style={id:'opaque-stack',styleType:'FILL',name:'QA/Stack',description:'Stack',fills:[
    {type:'SOLID',color:'#AFF0D0',opacity:1,visible:true},{type:'SOLID',color:'#000000',opacity:.2,visible:true}]};
  const project=evaluate(viewerFactoryPortSource(source,'createNativeColorStyleEditor','project'),{
    context:()=>({editable:true}),height:()=>298,documentStyleDescription,shortType:String,
    background:paints=>colorStylePreviewBackground(paints,{backgroundForPaint:paint=>paint.color}),
    colorHexToken:color=>color.slice(1),paintDisplayColor:paint=>paint.color,utils:{clamp:(n,min,max)=>Math.max(min,Math.min(max,n))}});
  const snapshot=project(style);assert.deepEqual(snapshot.rows.map(row=>row.sourceIndex),[1,0]);
  const markup=renderToStaticMarkup(createElement(PaintLocalStyleEditor,{snapshot,position:{left:8,top:8,width:304,availableHeight:800},edit:null,
    callbacks:{command(){},field(){},key(){return false;},menuKey(){return false;}}}));
  const indices=Array.from(markup.matchAll(/data-paint-nested-field="style-paint:(\d+):color"/g),match=>Number(match[1]));
  assert.deepEqual(indices,[1,0]);assert(markup.indexOf('value="000000"')<markup.indexOf('value="AFF0D0"'));
  const changed=colorStylePaintsAfterAction(style.fills,'opacity',indices[0],'40');assert.deepEqual(changed[0],style.fills[0]);assert.equal(changed[1].opacity,.4);
  for(const label of ['Name','Description','Add fill','Toggle visibility','Remove','Delete style','Close'])assert(markup.includes(`aria-label="${label}"`));
});

test('local definition entry uses one shared React form while provider rows retain their viewer', () => {
  assert.match(source,/entry\.providerStyle[\s\S]*data-provider-fill-style-view=/);assert.match(source,/data-color-style-editor-open=/);
  assert.match(source,/colorStyleEditorOpen[\s\S]*openColorStyleEditor\(styleNode, colorStyleEditorOpen\)/);
  assert.match(source,/role="dialog" aria-label="View color style"/);
  assert.doesNotMatch(source,/function (?:colorStyleEditorMarkup|commitColorStyleEditorField|commitColorStyleEditorPaints|refreshColorStyleEditorDraft)\(/);
  assert.doesNotMatch(source,/colorStyleEditorDraft|capturedColorStyleEditorSession|data-color-style-editor-(?:field|paint-field|action)/);
  const organism=readFileSync(new URL('../src/components/organisms/ColorStyleEditor.tsx',import.meta.url),'utf8');
  assert.match(organism,/import \{ PaintLocalStyleEditor \}/);assert.match(organism,/<PaintLocalStyleEditor /);
  assert.match(css,/\.design-color-style-editor\s*\{[\s\S]*grid-template-rows:/);assert.match(css,/\.design-color-style-editor-row\s*\{[\s\S]*grid-template-columns:/);
});

test('native definition commit preserves one history step, description-only isolation and Fill/Stroke propagation', () => {
  const current={id:'style',styleType:'FILL',name:'Surface',fills:[{type:'SOLID',color:'#123456'}]},events=[];
  const env={activeColorStyleEditorNode:()=>current,documentRecordsEquivalent:(a,b)=>JSON.stringify(a)===JSON.stringify(b),documentStyleNodeWithDescription,
    nativeColorStyleEditor:{reconcile:()=>events.push('reconcile')},renderDesignFlyouts:()=>events.push('flyout'),
    pushLocalHistorySnapshot:label=>events.push(['history',label]),withLocalHistorySuppressed:callback=>callback(),syncStyleNodeRecord:next=>events.push(['style',next]),
    updateLinkedNodesForStyle:()=>{events.push('propagate');return 3;},refreshAfterNodeMutation:()=>events.push('refresh'),persistLocalScene:()=>events.push('persist'),
    renderInspector:()=>events.push('inspector'),flashToolHint:message=>events.push(['hint',message])};
  const commit=evaluate(viewerFunctionSource(source,'commitColorStyleEditorStyleNode'),env),next={...current,name:'Raised',fills:[{type:'SOLID',color:'#AABBCC'}]};
  assert.equal(commit(next,'change'),true);assert.equal(events.filter(event=>event[0]==='history').length,1);assert(events.includes('propagate'));assert(events.includes('persist'));
  assert.match(events.find(event=>event[0]==='hint')[1],/3 linked layers/);
  events.length=0;assert.equal(commit(documentStyleNodeWithDescription(current,'Description'),'describe'),true);assert(!events.includes('propagate'));assert(events.includes('persist'));
  events.length=0;assert.equal(commit(next,'stale',{isCurrent:()=>false}),false);assert.deepEqual(events,[]);
  const propagation=viewerFunctionSource(source,'updateLinkedNodesForStyle');assert.match(propagation,/for \(const collection of \['fills', 'strokes'\]\)/);
  assert.match(propagation,/paintStylePatch\(styleNode, collection\)/);
});

test('installed visibility adapter preserves the native Undo label and complete paint metadata',()=>{
  const record={id:'style',fills:[{type:'SOLID',color:'#AABBCC',visible:true,privatePaint:{retained:true}}]},writes=[];
  const paint=evaluate(viewerFactoryPortSource(source,'createNativeColorStyleEditor','paint'),{
    nodeById:new Map([[record.id,record]]),viewerSessionAllowsMutation:()=>true,clonePaintList:structuredClone,colorStylePaintsAfterAction,
    documentRecordsEquivalent:(a,b)=>JSON.stringify(a)===JSON.stringify(b),commitColorStyleEditorStyleNode:(next,label)=>{writes.push({next,label});return true;}});
  assert.equal(paint(record,'toggle',0,false,()=>true),true);assert.equal(writes.length,1);assert.equal(writes[0].label,'toggle color style visibility');
  assert.deepEqual(writes[0].next,{...record,fills:[{...record.fills[0],visible:false}]});
});

test('native Delete detaches complete document/local Fill and Stroke records without erasing paints or unrelated metadata', () => {
  const style={id:'opaque-style',styleType:'FILL',key:'opaque-key',version:'opaque-version',name:'Style'};
  const ref={nodeId:style.id,assetId:style.id},paint=[{type:'SOLID',color:'#AABBCC',privatePaint:{retained:true}}];
  const linked=(id,prefix)=>({id,[`${prefix}StyleRef`]:structuredClone(ref),[`${prefix}StyleName`]:'Style',[prefix==='fill'?'fills':'strokes']:structuredClone(paint),privateRecord:['preserve',id]});
  const both={...linked('both','fill'),...linked('both','stroke')},other={...linked('other','fill'),fillStyleRef:{nodeId:'other-style'},fillStyleName:'Other'};
  const nodes=[style,linked('doc-fill','fill'),linked('doc-stroke','stroke'),both,other],state={localObjects:[linked('local-fill','fill'),linked('local-stroke','stroke'),{...both,id:'local-both'},other]};
  const original=structuredClone({nodes,state}),nodeById=new Map(nodes.map(node=>[node.id,node])),events=[];
  const env={state,nodes,nodeById,styleNodeByRef:new Map([[style.id,style],[`${style.key}@${style.version}`,style]]),viewerSessionAllowsMutation:()=>true,
    pushLocalHistorySnapshot:label=>events.push(['history',label]),withLocalHistorySuppressed:callback=>callback(),
    syncNodeRecord:(id,next)=>{events.push(['record',id]);if(next)nodeById.set(id,next);else nodeById.delete(id);},
    replaceLocalObjectsState:(locals,options)=>{assert.deepEqual(options,{persist:false});state.localObjects=locals;},
    refreshAfterNodeMutation:()=>events.push('refresh'),persistLocalScene:()=>events.push('persist'),renderInspector:()=>events.push('inspector'),flashToolHint:()=>{}};
  env.styleRefLookupKey=evaluate(viewerFunctionSource(source,'styleRefLookupKey'),env);env.styleRefMatchesNode=evaluate(viewerFunctionSource(source,'styleRefMatchesNode'),env);
  const remove=evaluate(viewerFunctionSource(source,'deleteDocumentStyle'),env);assert.equal(remove(style.id,{isCurrent:()=>false}),false);assert.deepEqual(events,[]);
  assert.equal(remove(style.id),true);assert.equal(events.filter(row=>row[0]==='history').length,1);assert(!nodeById.has(style.id));assert.equal(env.styleNodeByRef.size,0);
  const detach=record=>{const next=structuredClone(record);for(const prefix of ['fill','stroke'])if(record[`${prefix}StyleRef`]?.nodeId===style.id)Object.assign(next,{[`${prefix}StyleRef`]:null,[`${prefix}StyleName`]:''});return next;};
  assert.deepEqual([...nodeById.values()],original.nodes.slice(1).map(detach));assert.deepEqual(state.localObjects,original.state.localObjects.map(detach));assert(events.includes('persist'));
});

test('remaining native picker reconciliation keeps opacity carrier identity stable', () => {
  const start=source.indexOf('      const keyedChildKey = (node) => {'),end=source.indexOf('      const reconcileElementChildren =',start);
  const context=vm.createContext({Node:{ELEMENT_NODE:1}});vm.runInContext(`${source.slice(start,end)};this.childKey=keyedChildKey;`,context);
  const wrapper={nodeType:1,tagName:'DIV',parentElement:null,closest:()=>null,getAttribute:name=>name==='class'?'design-fill-picker-opacity-wrap':null,
    classList:{contains:name=>name==='design-fill-picker-opacity-wrap'}};
  const key=context.childKey(wrapper);assert(key);assert.equal(context.childKey({...wrapper}),key);
});
