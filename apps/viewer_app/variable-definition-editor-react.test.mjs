import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { createNativeVariableDefinitionEditor } from './viewer-app/native-variable-definition-editor.js';
import { createVariableIdentityMap, createVariableCollectionIdentityMap } from './data/variable-resolver.js';

const {outputFiles}=await build({stdin:{contents:"export * from './src/features/variable-definition-editor/store';",resolveDir:fileURLToPath(new URL('.',import.meta.url))},bundle:true,write:false,platform:'node',format:'esm'});
const {createVariableDefinitionEditorStore}=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const ids={collection:' collection:α/42 ',mode:' mode|light ',dark:'mode:dark',number:' variable:number/A ',other:'variable:number/B',alias:'variable:number/alias'};
function fixture(sharedStore=null) {
  const context={scopeKey:'opaque-file:actor',pageId:'opaque-page',generation:1,managerEpoch:1,available:true,editable:true};
  const record=(id,name,numberValue)=>({id,collectionId:ids.collection,name,resolvedType:'FLOAT',description:'Original',scopes:['ALL_SCOPES'],
    values:[{modeId:ids.mode,value:{numberValue}},{modeId:ids.dark,value:{numberValue:180}}],privateMetadata:{retained:['id','definition',id]}});
  let definitions={collections:[{id:ids.collection,name:'Tokens',modes:[{id:ids.mode,name:'Light'},{id:ids.dark,name:'Dark'}],privateMetadata:{retained:'collection'}}],
    variables:[record(ids.number,'Metrics/Width',160),record(ids.other,'Metrics/Other',240),{...record(ids.alias,'Metrics/Alias',0),
      values:[{modeId:ids.mode,value:{type:'VARIABLE_ALIAS',id:ids.number}},{modeId:ids.dark,value:{type:'VARIABLE_ALIAS',id:ids.number}}]}]};
  const writes=[],errors=[],focus=[],store=sharedStore||createVariableDefinitionEditorStore(error=>errors.push(error));
  let epoch=0,prepare=null,during=null,connect=null,closed=null;
  const get=id=>createVariableIdentityMap(definitions.variables).get(id)||null;
  const native=createNativeVariableDefinitionEditor({
    context:()=>({...context}),readVariable:get,readCollection:id=>createVariableCollectionIdentityMap(definitions.collections).get(id)||null,
    variables:()=>definitions.variables,definitions:()=>structuredClone(definitions),version:()=>`${epoch}:${JSON.stringify(definitions)}`,
    formatNumber:String,parseColor:raw=>/^#[0-9a-f]{6}$/i.test(raw)?raw.toUpperCase():null,
    prepare:()=>{prepare?.();return true;},place:()=>({left:3,top:48}),position:value=>value,
    commit(result,label,current){if(!current())return false;during?.();if(!current())return false;
      writes.push({label,before:structuredClone(definitions),after:structuredClone(result.state)});definitions=result.state;epoch++;native.reconcile();return true;},
    connect:engine=>{store.getState().connect(engine);connect?.();},disconnect:engine=>store.getState().disconnect(engine),publish:()=>store.getState().publish(),
    closed:()=>closed?.(),restoreFocus:(_anchor,id,current)=>{if(current())focus.push(id);},
  });
  return {native,store,context,writes,errors,focus,record:()=>get(ids.number),definitions:()=>structuredClone(definitions),
    open:(options={})=>native.open(get(ids.number),{isConnected:true},{expectedVariable:get(ids.number),...options}),
    replace:next=>{definitions=next;epoch++;},mutate:callback=>callback(definitions),prepare:callback=>{prepare=callback;},during:callback=>{during=callback;},
    connect:callback=>{connect=callback;},closed:callback=>{closed=callback;}};
}
const name={kind:'name'},value={kind:'value',modeId:ids.mode};
test('Exact opaque variable, collection and mode identities survive one complete native mutation',()=>{
  const h=fixture();assert.equal(h.open(),true);const before=h.definitions();
  h.store.getState().draft(value,'(200 + 12)');assert.equal(h.store.getState().finish(),true);assert.equal(h.writes.length,1);
  const expected=structuredClone(before);expected.variables[0].values[0].value={numberValue:212};assert.deepEqual(h.definitions(),expected);
  assert.equal(h.writes[0].label,'change variable value');assert.equal(h.store.getState().snapshot.id,ids.number);
  assert.equal(h.store.getState().command({kind:'boolean',modeId:ids.mode.trim(),value:true}),false);assert.equal(h.writes.length,1);
});
test('Invalid numeric suffixes, units, executable text and incomplete expressions never write',()=>{
  const h=fixture();h.open();const before=h.definitions();
  for(const text of ['37junk','1e','1e999','Infinity','NaN','1/0','25px','25%','25°','(25+','(()=>37)()']){
    h.store.getState().draft(value,text);assert.equal(h.store.getState().edit.invalid,true,text);assert.equal(h.store.getState().finish(true),false);
    assert.equal(h.store.getState().edit.draft,text);h.store.getState().cancel();
  }
  assert.deepEqual(h.definitions(),before);assert.deepEqual(h.writes,[]);
});
test('Type enums retain the native parser semantics while opaque IDs remain exact',()=>{
  const h=fixture();h.mutate(definitions=>{definitions.variables[0].resolvedType=' float ';});h.open();
  assert.equal(h.store.getState().snapshot.modes[0].kind,'number');h.store.getState().draft(value,'212');assert.equal(h.store.getState().finish(),true);
  assert.equal(h.record().resolvedType,' float ');assert.equal(h.record().id,ids.number);assert.equal(h.record().values[0].value.numberValue,212);
});
test('Boolean, scope, publish and code proposals use native lifecycle validation',()=>{
  const h=fixture();h.open();assert.equal(h.store.getState().command({kind:'boolean',modeId:ids.mode,value:true}),false);
  assert.equal(h.store.getState().command({kind:'scope',value:'not-a-scope',checked:true}),false);
  assert.equal(h.store.getState().command({kind:'publish',hidden:true}),true);assert.equal(h.record().isPublishable,false);
  h.store.getState().draft({kind:'code',platform:'WEB'},'tokens.width');assert.equal(h.store.getState().finish(),true);
  assert.deepEqual(h.record().codeSyntax,{WEB:'tokens.width'});assert.equal(h.writes.length,2);
});
test('Aliases retain exact IDs, reject self/cycle/missing/wrong-mode and direct detach is one native step',()=>{
  const h=fixture();h.open();h.store.getState().toggleAlias(ids.mode);
  assert.equal(h.store.getState().snapshot.aliases.options.find(option=>option.id===ids.alias).disabled,true);
  for(const id of [ids.number,ids.alias,'missing',ids.other+' '])assert.equal(h.store.getState().command({kind:'alias',modeId:ids.mode,id}),false);
  assert.deepEqual(h.writes,[]);assert.equal(h.store.getState().command({kind:'alias',modeId:ids.mode,id:ids.other}),true);
  assert.equal(h.record().values[0].value.id,ids.other);assert.equal(h.record().values[1].value.numberValue,180);
  assert.equal(h.store.getState().command({kind:'direct',modeId:ids.mode}),true);assert.deepEqual(h.record().values[0].value,{numberValue:0});
  assert.deepEqual(h.writes.map(write=>write.label),['change variable alias','detach variable alias']);
});
test('IME composition and switching Details/Scope do not commit partial text',()=>{
  const h=fixture();h.open();h.store.getState().draft(name,'عنوان',true);assert.equal(h.store.getState().finish(),false);assert.deepEqual(h.writes,[]);
  h.store.getState().draft(name,'عنوان',false);assert.equal(h.store.getState().finish(),true);assert.equal(h.record().name,'عنوان');
  h.store.getState().draft(value,'37junk');h.store.getState().setTab('scope');assert.equal(h.store.getState().edit,null);assert.equal(h.writes.length,1);
});
test('Observed actor, Page, generation, manager, permission and availability ABA cannot revive the old dialog',()=>{
  for(const key of ['scopeKey','pageId','generation','managerEpoch','editable','available']){
    const h=fixture();h.open();h.store.getState().draft(name,'Never');const before=h.context[key];
    h.context[key]=typeof before==='boolean'?!before:typeof before==='number'?before+1:'successor';h.native.reconcile();h.context[key]=before;
    assert.equal(h.native.current(),false,key);assert.equal(h.store.getState().finish(),false);assert.deepEqual(h.writes,[]);
  }
});
test('Whole-definition or in-place dependency ingress discards older unfinished drafts',()=>{
  for(const mutation of [h=>h.replace({...h.definitions(),variables:h.definitions().variables.map(record=>({...record,description:'Incoming'}))}),
    h=>h.mutate(definitions=>{definitions.variables[1].description='Incoming dependency';})]){
    const h=fixture();h.open();h.store.getState().draft(name,'Pending');mutation(h);h.native.reconcile();
    assert.equal(h.store.getState().edit,null);assert.equal(h.store.getState().finish(),false);assert.deepEqual(h.writes,[]);
  }
});
test('Ingress before the first input never grants the old displayed field a fresh source receipt',()=>{
  for(const ingress of [h=>{const incoming=h.definitions();incoming.variables[0].name='Incoming name';h.replace(incoming);},
    h=>h.mutate(definitions=>{definitions.variables[0].name='Incoming name';})]){
    const h=fixture();h.open();ingress(h);const before=h.definitions();
    h.store.getState().draft(name,'Old displayed input');
    assert.equal(h.store.getState().edit,null);assert.equal(h.store.getState().finish(),false);
    assert.deepEqual(h.writes,[]);assert.deepEqual(h.definitions(),before);
    assert.equal(h.store.getState().snapshot.name,'Incoming name');
  }
});
test('A stale displayed checkbox cannot silently rebase after a whole record or alias dependency changes',()=>{
  for(const ingress of [h=>{const incoming=h.definitions();incoming.variables[0].description='Incoming';h.replace(incoming);},
    h=>h.mutate(definitions=>{definitions.variables[1].description='Incoming dependency';})]){
    const h=fixture();h.open();ingress(h);const before=h.definitions();
    assert.equal(h.store.getState().command({kind:'publish',hidden:true}),false);
    assert.deepEqual(h.writes,[]);assert.deepEqual(h.definitions(),before);
  }
});
test('Finishing an owned field permits the next field and closing a refreshed definition never saves an obsolete draft',()=>{
  const h=fixture();h.open();h.store.getState().draft(name,'Committed name');h.store.getState().draft(value,'212');
  assert.equal(h.store.getState().finish(),true);assert.equal(h.record().name,'Committed name');assert.equal(h.record().values[0].value.numberValue,212);
  assert.deepEqual(h.writes.map(write=>write.label),['rename variable','change variable value']);
  h.store.getState().draft(name,'Obsolete draft');const incoming=h.definitions();incoming.variables[0].name='Restored name';h.replace(incoming);
  assert.equal(h.store.getState().command({kind:'close'}),true);assert.equal(h.record().name,'Restored name');assert.equal(h.writes.length,2);
  assert.equal(h.store.getState().snapshot,null);
});
test('Preparation or commit reentrancy cannot retarget an older draft',()=>{
  for(const phase of ['prepare','during']){
    const h=fixture();h.open();h.store.getState().draft(name,'Old draft');h[phase](()=>{const incoming=h.definitions();incoming.variables[0].description='Incoming';h.replace(incoming);});
    assert.equal(h.store.getState().finish(),false);assert.deepEqual(h.writes,[]);assert.equal(h.record().description,'Incoming');
  }
});
test('Remote/catalog and session readonly dialogs expose disabled descriptors and no writes',()=>{
  for(const readonly of ['remote','catalogOnly','permission']){
    const h=fixture();if(readonly==='permission')h.context.editable=false;else h.mutate(definitions=>{definitions.collections[0][readonly]=true;});
    h.open();assert.equal(h.store.getState().snapshot.editable,false);h.store.getState().draft(name,'Blocked');assert.equal(h.store.getState().edit,null);
    assert.equal(h.store.getState().command({kind:'publish',hidden:true}),false);h.store.getState().close();assert.deepEqual(h.writes,[]);
  }
});
test('Guarded receipt adoption precedes publication and cannot close a successor with the same ID',()=>{
  const h=fixture();let adopted;
  const receipt=h.open({isCurrent:()=>true,scopeCurrent:()=>true,beforeRender:value=>{adopted=value;assert.equal(h.store.getState().snapshot,null);return true;}});
  assert.equal(receipt,adopted);assert.equal(receipt.isCurrent(),true);assert.equal(h.open(),true);receipt.close();assert.equal(h.native.current(),true);
});
test('Busy native publication cannot reenter a write, close or followup command',()=>{
  const h=fixture();h.open();h.during(()=>{h.native.reconcile();assert.equal(h.store.getState().command({kind:'publish',hidden:true}),false);h.store.getState().close();});
  h.store.getState().draft(name,'Once');assert.equal(h.store.getState().finish(),true);assert.equal(h.writes.length,1);assert.deepEqual(h.errors,[]);
});
test('An obsolete native editor cannot disconnect a same-ID successor in the shared UI store',()=>{
  const before=fixture();before.open();const oldToken=before.store.getState().scope.token,next=fixture(before.store);next.open();
  const nextToken=next.store.getState().scope.token;assert.notEqual(nextToken,oldToken);before.native.dispose();
  assert.equal(next.store.getState().scope.token,nextToken);next.store.getState().draft(name,'Successor');assert.equal(next.store.getState().finish(),true);
  assert.equal(next.record().name,'Successor');assert.deepEqual(before.writes,[]);
});
test('An orphan definition remains inspectable with a readonly mode descriptor',()=>{
  const h=fixture();h.mutate(definitions=>{definitions.collections=[];});assert.equal(h.open(),true);
  assert.equal(h.store.getState().snapshot.editable,false);assert.deepEqual(h.store.getState().snapshot.modes.map(mode=>[mode.id,mode.editable]),[['',false]]);
  h.store.getState().draft(name,'Blocked orphan');assert.equal(h.store.getState().edit,null);assert.deepEqual(h.writes,[]);
});
