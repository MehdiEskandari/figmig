import assert from 'node:assert/strict';
import test from 'node:test';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
import {readFile} from 'node:fs/promises';
import {viewerFunctionSource} from './viewer-app/viewer-function-test-support.mjs';
import {createNativeVariableBindingCreation} from './viewer-app/native-variable-binding-creation.js';
import {variableDefinitionStateSignature} from './data/variable-lifecycle.js';

const {outputFiles}=await build({stdin:{contents:"export * from './src/features/variable-binding-creation/store';",resolveDir:fileURLToPath(new URL('.',import.meta.url))},
  bundle:true,write:false,platform:'node',format:'esm'});
const {createVariableBindingCreationStore}=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const ids={collection:' collection:α/one ',mode:' mode:one ',dark:'mode|two',other:'collection:other',node:' node:text/42 ',variable:'new variable:42 '};
const source=await readFile(new URL('./viewer-app.js',import.meta.url),'utf8');
function fixture(shared=null) {
  const ctx={scopeKey:'file:actor',pageId:'page',generation:1,selectionKey:ids.node,available:true,editable:true};
  let definitions={collections:[{id:ids.collection,name:'Primary',modes:[{id:ids.mode,name:'Light',modeMeta:1},{id:ids.dark,name:'Dark'}],custom:{keep:true}},
    {id:ids.other,name:'Secondary',modes:[{id:'other:mode',name:'Value'}]}],variables:[]},version=0,targetVersion=0,
    target={id:ids.node,pageId:'page',type:'TEXT',fontSize:14,unrelated:{keep:['all',42]}},prepare=null,beforeHistory=null,beforeBind=null;
  const history=[],errors=[],hints=[],bindings=[],focus=[],store=shared||createVariableBindingCreationStore(error=>errors.push(error));
  const readTarget=(owner,id)=>owner==='document'&&id===ids.node?{record:target,version:targetVersion}:null;
  const owner=createNativeVariableBindingCreation({context:()=>({...ctx}),captureTargets:()=>[{owner:'document',id:ids.node,...readTarget('document',ids.node)}],readTarget,
    collections:()=>definitions.collections.filter(record=>record.remote!==true&&record.catalogOnly!==true&&record.isPublishable!==false&&record.modes?.length),
    preferredCollection:()=>definitions.collections[0],variables:()=>definitions.variables,definitions:()=>structuredClone(definitions),
    readVariable:id=>definitions.variables.find(record=>record.id===id),version:()=>`${version}:${variableDefinitionStateSignature(definitions)}`,
    nextVariableId:()=>ids.variable,nextName:()=> 'Font size',bindingValue:(type,value)=>type==='FLOAT'?{numberValue:Number(value)||0}:type==='BOOLEAN'?{boolValue:!!value}:{stringValue:value},
    place:()=>({left:400,top:8}),position:value=>({...value}),prepare:()=>prepare?.()??true,
    commit(result,label,current){beforeHistory?.();if(!current())return false;history.push({label,definitions:structuredClone(definitions),target:structuredClone(target)});
      definitions=structuredClone(result.state);version++;return true;},
    bind(pending,variable,guard){beforeBind?.();if(!guard.isCurrent())return false;
      const next={...target,fontSize:variable.values[0].value.numberValue,variableBindings:[{field:'FONT_SIZE',value:{type:'ALIAS',aliasId:variable.id}}]};
      const changes=[{owner:'document',id:target.id,previousRecord:target,record:next}];if(!guard.willWrite(changes)||!guard.isCurrent())return false;
      history.push({label:'bind fontSize variable',definitions:structuredClone(definitions),target:structuredClone(target)});
      target=next;targetVersion++;if(!guard.acknowledge(changes))return false;bindings.push({pending,variable});return guard.isCurrent();},
    connect:engine=>store.getState().connect(engine),disconnect:engine=>store.getState().disconnect(engine),publish:()=>store.getState().publish(),
    restoreFocus:(anchor,current)=>focus.push({anchor,current}),hint:reason=>hints.push(reason),
  });
  return {owner,store,ctx,history,errors,hints,bindings,focus,readTarget,
    open(pending={}){return owner.open({resolvedType:'FLOAT',action:'set-typography-metric-variable',property:'fontSize',nodeId:ids.node,
      sourceValue:14,scopes:['FONT_SIZE'],...pending},{isConnected:true});},
    definitions:()=>structuredClone(definitions),target:()=>target,
    replaceTarget(){target={...target};targetVersion++;},mutateTarget(){target.fontSize=99;},
    sourceChange(){version++;},readonlyCollection(){definitions.collections[0].remote=true;version++;},
    prepare(fn){prepare=fn;},beforeHistory(fn){beforeHistory=fn;},beforeBind(fn){beforeBind=fn;},
  };
}

test('actual typed form creates full native mode values, preserves metadata and retains two history steps',()=>{
  const f=fixture(),before=f.definitions();assert.equal(f.open(),true);
  assert.equal(f.store.getState().collectionId,ids.collection);f.store.getState().draft('name','Type size');f.store.getState().draft('value','40');
  assert.equal(f.store.getState().create(),true);const after=f.definitions(),record=after.variables[0];
  assert.equal(record.id,ids.variable);assert.equal(record.collectionId,ids.collection);assert.deepEqual(record.scopes,['FONT_SIZE']);
  assert.deepEqual(record.values.map(entry=>[entry.modeId,entry.value.numberValue]),[[ids.mode,40],[ids.dark,40]]);
  assert.deepEqual(after.collections[0].custom,before.collections[0].custom);assert.deepEqual(f.target().unrelated,{keep:['all',42]});
  assert.equal(f.target().fontSize,40);assert.deepEqual(f.history.map(entry=>entry.label),['create variable','bind fontSize variable']);
  assert.equal(f.history[0].definitions.variables.length,0);assert.equal(f.history[1].definitions.variables[0].id,ids.variable);
  assert.equal(f.history[1].target.variableBindings,undefined);assert.equal(f.store.getState().view,null);assert.deepEqual(f.errors,[]);
});
test('opaque collection choices remain literal and unavailable IDs are never repaired into a different collection',()=>{
  const f=fixture();f.open();f.store.getState().toggleMenu();f.store.getState().move(1);f.store.getState().choose(ids.other);
  assert.equal(f.store.getState().collectionId,ids.other);f.store.getState().choose(ids.collection.trim());assert.equal(f.store.getState().collectionId,ids.other);
  f.store.getState().create();assert.equal(f.definitions().variables[0].collectionId,ids.other);
});
test('first stale keystroke observes but cannot edit the newer catalog receipt',()=>{
  const f=fixture();f.open();const revision=f.store.getState().scope.revision;f.sourceChange();f.store.getState().draft('name','Stale name');
  assert.equal(f.store.getState().name,'Font size');assert.equal(f.store.getState().scope.revision,revision+1);
  f.store.getState().draft('name','Fresh name');assert.equal(f.store.getState().name,'Fresh name');
});
test('first stale Create cannot create after a source ingress',()=>{
  const f=fixture();f.open();f.sourceChange();assert.equal(f.store.getState().create(),false);assert.equal(f.history.length,0);
  assert.equal(f.definitions().variables.length,0);
});
for(const [name,change] of [['actor',f=>{f.ctx.scopeKey='file:other';}],['Page',f=>{f.ctx.pageId='other';}],
  ['generation',f=>{f.ctx.generation++;}],['selection',f=>{f.ctx.selectionKey='other';}],['permission',f=>{f.ctx.editable=false;}],
  ['same-ID replacement',f=>f.replaceTarget()],['in-place target change',f=>f.mutateTarget()]]) {
  test(`${name} retires a displayed form before its first intent`,()=>{const f=fixture();f.open();change(f);
    assert.equal(f.store.getState().create(),false);assert.equal(f.history.length,0);assert.equal(f.store.getState().view,null);
    f.ctx.scopeKey='file:actor';f.ctx.pageId='page';f.ctx.selectionKey=ids.node;f.ctx.editable=true;assert.equal(f.owner.current(),false);});
}
test('observed permission ABA does not resurrect the old form',()=>{
  const f=fixture();f.open();f.ctx.editable=false;f.owner.reconcile();f.ctx.editable=true;f.owner.reconcile();
  assert.equal(f.owner.current(),false);assert.equal(f.store.getState().view,null);
});
test('native preparation and staged history reentry cannot create or clear foreign records',()=>{
  for(const location of ['prepare','beforeHistory']){const f=fixture();f.open();f[location](()=>{f.ctx.selectionKey='foreign';return true;});
    assert.equal(f.store.getState().create(),false);assert.equal(f.history.length,0);assert.equal(f.definitions().variables.length,0);}
});
test('a foreign selection after definition creation never receives the binding',()=>{
  const f=fixture();f.open();f.beforeBind(()=>{f.ctx.selectionKey='foreign';});assert.equal(f.store.getState().create(),true);
  assert.equal(f.definitions().variables.length,1);assert.equal(f.bindings.length,0);assert.equal(f.history.length,1);assert.equal(f.target().fontSize,14);
});
test('Cancel and composing input never create history',()=>{
  const f=fixture();f.open();f.store.getState().draft('name','Composition',true);assert.equal(f.store.getState().create(),false);
  f.store.getState().draft('name','Composition',false);f.store.getState().close();assert.equal(f.history.length,0);assert.equal(f.store.getState().view,null);
});
test('empty names, duplicates, unavailable writable collections and oversized drafts remain uncommitted',()=>{
  const f=fixture();f.open();f.store.getState().draft('name',' ');assert.equal(f.store.getState().create(),false);
  f.store.getState().draft('name','x'.repeat(4097));assert.equal(f.store.getState().name,' ');f.readonlyCollection();f.store.getState().publish();
  assert.equal(f.store.getState().collectionId,'');assert.equal(f.store.getState().create(),false);assert.equal(f.history.length,0);
});
test('disposed old owner cannot disconnect a same-ID successor and delayed focus remains fenced',()=>{
  const old=fixture();old.open();old.store.getState().close();assert.equal(old.focus.length,1);
  old.ctx.scopeKey='file:other';assert.equal(old.focus[0].current(),false);
  const changed=fixture();changed.open();changed.store.getState().close();changed.replaceTarget();assert.equal(changed.focus[0].current(),false);
  const next=fixture(old.store);next.open();const token=next.store.getState().scope.token;old.owner.dispose();
  assert.equal(next.store.getState().scope.token,token);assert.equal(next.owner.current(),true);
});
test('UI state contains only primitive presentation and choices, never native target or definition records',()=>{
  const f=fixture();f.open();const state=f.store.getState(),serialized=JSON.stringify(state);
  assert.equal(serialized.includes('unrelated'),false);assert.equal(serialized.includes('pending'),false);assert.equal(serialized.includes('modeMeta'),false);
  assert.equal(state.view.type,'FLOAT');assert.deepEqual(state.view.collections.map(item=>Object.keys(item).sort()),[['id','label'],['id','label']]);
});
for(const phase of ['prepare','snapshot'])test(`installed native document history rejects ${phase} reentry before appending or clearing Redo`,()=>{
  const history={undo:[],redo:[{foreign:true}],applying:false,suppressRecordDepth:0};let current=true;
  const env={localHistory:history,CONST:{LOCAL_HISTORY_LIMIT:50},prepareInspectorSessionMutation:()=>{if(phase==='prepare')current=false;return true;},
    documentRecordsEquivalent:()=>false,documentNodeChangesHistorySnapshot:()=>{if(phase==='snapshot')current=false;return {label:'bind',changes:[]};}};
  const installed=Function(...Object.keys(env),`${viewerFunctionSource(source,'pushDocumentNodeChangesHistorySnapshot')};return pushDocumentNodeChangesHistorySnapshot;`)(...Object.values(env));
  assert.equal(installed('bind variable',[{nodeId:ids.node,before:{id:ids.node},after:{id:ids.node,fontSize:40}}],{isCurrent:()=>current}),null);
  assert.deepEqual(history.undo,[]);assert.deepEqual(history.redo,[{foreign:true}]);
});
