import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { createNativeColorStyleEditor } from './viewer-app/native-color-style-editor.js';

const {outputFiles}=await build({stdin:{contents:"export * from './src/features/color-style-editor/store';",resolveDir:fileURLToPath(new URL('.',import.meta.url))},bundle:true,write:false,platform:'node',format:'esm'});
const {createColorStyleEditorStore}=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
function fixture() {
  const context={scopeKey:'opaque-file:actor',pageId:'opaque-page',generation:1,available:true,editable:true};
  let record={id:'opaque-style',styleType:'FILL',name:'Brand',description:'Original',fills:[{type:'SOLID',opacity:.8,color:'rgba(34,102,136,1)',visible:true}],privateMetadata:{keep:['id','fills','history']}};
  const writes=[], errors=[], anchor={isConnected:true}, focus=[];let during=null,prepare=null;
  const store=createColorStyleEditorStore(error=>errors.push(error));
  const native=createNativeColorStyleEditor({context:()=>({...context}),readStyle:id=>record?.id===id?record:null,
    project:value=>({kind:'local-style',styleId:value.id,name:value.name,description:value.description,preview:'',width:304,height:264,editable:context.editable,
      rows:value.fills.map((paint,sourceIndex)=>({sourceIndex,type:paint.type,kindLabel:paint.type,solid:true,hex:'226688',opacityLabel:String(paint.opacity*100),visible:paint.visible,editable:context.editable,preview:''})).reverse()}),
    place:()=>({left:12,top:8}),position:value=>({...value,availableHeight:800}),
    prepare:()=>{prepare?.();return true;},
    field(previous,field,value,current){if(!current())return false;record={...previous,[field]:value};writes.push(['field',field,value]);during?.();return true;},
    paint(previous,action,index,value,current){if(!current())return false;writes.push(['paint',action,index,value]);record={...previous,fills:previous.fills.map((paint,i)=>i===index?{...paint,opacity:Number(value)/100}:paint)};during?.();return true;},
    remove(previous,current){if(!current())return false;writes.push(['delete',previous.id]);record=null;return true;},
    connect:engine=>store.getState().connect(engine),disconnect:()=>store.getState().disconnect(),publish:()=>store.getState().publish(),restoreFocus:(element,id,current)=>{if(current())focus.push([element,id]);}});
  return {native,store,context,anchor,writes,errors,focus,open:options=>native.open(record,anchor,options),record:()=>record,
    replace:value=>{record=value;},during:callback=>{during=callback;},prepare:callback=>{prepare=callback;}};
}
const name={kind:'style-metadata',field:'name'}, opacity={kind:'style-paint',field:'opacity',sourceIndex:0};
test('Replacing a whole native Editor cannot reuse the old React command scope for a same-ID style',()=>{
  const before=fixture(),after=fixture();before.open();after.open();
  const captured=before.store.getState().scope;
  before.store.getState().connect(after.native.engine);
  const current=()=>{const now=before.store.getState().scope;return now?.token===captured.token&&now.revision===captured.revision;};
  assert.equal(current(),false,'A retained render must not recognize a replacement native editor as its old offer');
  assert.equal(after.native.engine.field(name,'Stale input',{isCurrent:current}),false);assert.deepEqual(after.writes,[]);
});
test('Independent style presents only shared primitive UI descriptors and opaque command scope',()=>{
  const h=fixture();assert.equal(h.open(),true);const {snapshot,scope}=h.store.getState();
  assert.equal(snapshot.styleId,'opaque-style');assert.equal(scope.available,true);assert.equal('fills' in snapshot,false);assert.equal('privateMetadata' in snapshot,false);assert.equal('generation' in scope,false);assert.deepEqual(h.writes,[]);
});
test('Metadata Enter commits once while a repeated terminal and close cannot allocate a second command',()=>{
  const h=fixture();h.open();h.store.getState().draft(name,'New');assert.equal(h.store.getState().finish(),true);
  assert.equal(h.store.getState().finish(),false);h.store.getState().close();assert.deepEqual(h.writes,[['field','name','New']]);assert.equal(h.store.getState().snapshot,null);
});
test('Incomplete or junk opacity remains a draft and never reaches the native paint command',()=>{
  const h=fixture();h.open();for(const value of ['','-','2+','50junk','12px','90°','1/0']){
    h.store.getState().draft(opacity,value);assert.equal(h.store.getState().edit.invalid,true);assert.equal(h.store.getState().finish(true),false);
    assert.equal(h.store.getState().edit.draft,value);h.store.getState().cancel();
  }assert.deepEqual(h.writes,[]);
  h.store.getState().draft(opacity,'(50 + 7)%');assert.equal(h.store.getState().finish(),true);assert.deepEqual(h.writes,[['paint','opacity',0,'57']]);
});
test('Composing input cannot commit until composition has ended',()=>{
  const h=fixture();h.open();h.store.getState().draft(name,'Persian draft',true);assert.equal(h.store.getState().finish(),false);assert.deepEqual(h.writes,[]);
  h.store.getState().draft(name,'Persian draft',false);assert.equal(h.store.getState().finish(),true);assert.equal(h.writes.length,1);
});
test('Observed file, Page, generation, availability and actor capability ABA retire the original destination',()=>{
  for(const field of ['scopeKey','pageId','generation','available','editable']){
    const h=fixture();h.open();h.store.getState().draft(name,'Never');const old=h.context[field];
    h.context[field]=typeof old==='boolean'?!old:typeof old==='number'?old+1:'successor';h.native.reconcile();h.context[field]=old;
    assert.equal(h.native.current(),false);assert.equal(h.store.getState().finish(),false);assert.deepEqual(h.writes,[]);
  }
});
test('Same-ID record replacement during native preparation rejects the old draft',()=>{
  const h=fixture();h.open();h.store.getState().draft(name,'Old draft');h.prepare(()=>h.replace({...h.record(),description:'Incoming'}));
  assert.equal(h.store.getState().finish(),false);assert.deepEqual(h.writes,[]);assert.equal(h.record().description,'Incoming');
});
test('External definition replacement refreshes presentation and discards an older unfinished draft',()=>{
  const h=fixture();h.open();h.store.getState().draft(name,'Pending');h.replace({...h.record(),name:'Restored'});h.native.reconcile();
  assert.equal(h.store.getState().snapshot.name,'Restored');assert.equal(h.store.getState().edit,null);assert.deepEqual(h.writes,[]);
});
test('Readonly definition inspection permits close but emits no native writes',()=>{
  const h=fixture();h.context.editable=false;h.open();assert.equal(h.store.getState().snapshot.editable,false);
  h.store.getState().draft(name,'Blocked');assert.equal(h.store.getState().edit,null);assert.equal(h.store.getState().command({kind:'style-add'}),false);
  h.store.getState().close();assert.deepEqual(h.writes,[]);assert.equal(h.store.getState().snapshot,null);
});
test('Native publication and repeated actions cannot reenter a busy style write',()=>{
  const h=fixture();h.open();h.during(()=>{h.native.reconcile();assert.equal(h.store.getState().command({kind:'style-add'}),false);h.store.getState().close();});
  h.store.getState().draft(name,'Once');assert.equal(h.store.getState().finish(),true);assert.equal(h.writes.length,1);assert.deepEqual(h.errors,[]);
});
test('Guarded navigation adopts its exact receipt before rendering and cannot close a later same-ID offer',()=>{
  const h=fixture();let adopted=null;const receipt=h.open({isCurrent:()=>true,scopeCurrent:()=>true,beforeRender:value=>{adopted=value;assert.equal(h.store.getState().snapshot,null);return true;}});
  assert.equal(receipt,adopted);assert.equal(receipt.isCurrent(),true);assert.equal(h.open(),true);receipt.close();assert.equal(h.native.current(),true);
});
test('Deleting the owned definition closes its own UI and acknowledges the actual native command',()=>{
  const h=fixture();h.open();assert.equal(h.store.getState().command({kind:'style-delete'}),true);assert.equal(h.record(),null);assert.equal(h.store.getState().snapshot,null);assert.deepEqual(h.writes,[['delete','opaque-style']]);
});
test('A connection replacement during terminal delivery cannot inherit a close or followup command',()=>{
  for(const action of ['close','command']) {
    const h=fixture(), next=fixture();h.open();next.open();h.store.getState().draft(name,'Final');h.during(()=>h.store.getState().connect(next.native.engine));
    if(action==='close')h.store.getState().close();else assert.equal(h.store.getState().command({kind:'style-add'}),false);
    assert.equal(h.store.getState().snapshot.styleId,'opaque-style');assert.equal(next.native.current(),true);assert.deepEqual(next.writes,[]);
  }
});
