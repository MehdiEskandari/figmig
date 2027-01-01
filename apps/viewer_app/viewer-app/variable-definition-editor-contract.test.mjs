import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as utils from '../core/utils.js';
import { viewerFunctionSource, viewerFactoryPortSource } from './viewer-function-test-support.mjs';
import { setVariableModeValueDefinition } from '../data/variable-lifecycle.js';
import { createVariableIdentityMap, createVariableCollectionIdentityMap, createVariableResolver } from '../data/variable-resolver.js';

const source=readFileSync(new URL('../viewer-app.js',import.meta.url),'utf8');
const evaluate=(code,env)=>vm.runInThisContext(`(function(env){with(env){return (${code});}})`)(env);
test('Only the independent typed React owner mounts the retired definition form',()=>{
  assert.doesNotMatch(source,/function (?:variableEditorModeValueMarkup|variableEditorAliasPickerMarkup|variableEditorModeValueFromInput|commitVariablesManagerVariableEditorField|variablesManagerVariableEditorMarkup|variablesManagerEditingVariable)\(/);
  assert.doesNotMatch(source,/capturedVariableEditorSession|variablesManagerVariableEditorSessionRevision|variablesManagerEditorTab|variablesManagerAliasSearch/);
  const entry=readFileSync(new URL('../src/main.tsx',import.meta.url),'utf8'),frame=readFileSync(new URL('../src/components/organisms/EditorInspectorFrame.tsx',import.meta.url),'utf8');
  assert.match(entry,/'editor-variable-definition-editor-root', <VariableDefinitionEditor/);assert.match(frame,/id="editor-variable-definition-editor-root"/);
  assert.match(entry,/connectVariableDefinitionEditor[\s\S]{0,230}!isPlayer && document\.getElementById\('editor-variable-definition-editor-root'\)/);
  assert.match(source,/if \(!prototypePlayerSurface && window\.FigmigEditorUI\?\.connectVariableDefinitionEditor\s*&& document\.getElementById\('editor-variable-definition-editor-root'\)\)/);
  const model=readFileSync(new URL('./native-variable-definition-editor.js',import.meta.url),'utf8');assert.doesNotMatch(model,/innerHTML|HTMLElement|dataset|input\.checked/);
});
test('Installed Color parser accepts complete bounded CSS values and rejects suffixes or malformed channels',()=>{
  const parse=evaluate(viewerFactoryPortSource(source,'createNativeVariableDefinitionEditor','parseColor'),{utils});
  for(const value of ['#ABC','#11AACC','rgb(12, 34, 56)','rgba(12, 34, 56, .7)'])assert.equal(parse(value),utils.parseColorString(value));
  for(const value of ['rgba(12,34,56,.7) junk','rgba(1,2,3)','rgb(1,2,3,.5)','rgba(1,2,3,1.1)','rgba(1,2,3,-1)','rgb(256,2,3)','rgba(NaN,2,3,1)','url(example)','rgb(1,2,3)()','#ABCDE'])assert.equal(parse(value),null,value);
});
test('Exact whitespace and Unicode identities are distinct in native maps, mutations and alias resolution',()=>{
  const id=' variable:α/42 ',other=id.trim(),mode=' mode|light ',collectionId=' collection:α/42 ';
  const collection={id:collectionId,modes:[{id:mode,name:'Light'}]},record={id,collectionId,name:'Opaque',resolvedType:'FLOAT',values:[{modeId:mode,value:{numberValue:37}}]},
    decoy={...record,id:other,name:'Decoy',values:[{modeId:mode,value:{numberValue:999}}]},alias={...record,id:'alias',values:[{modeId:mode,value:{type:'VARIABLE_ALIAS',id}}]};
  const definitions={collections:[collection],variables:[record,decoy,alias]};
  assert.equal(createVariableIdentityMap(definitions.variables).get(id),record);assert.equal(createVariableIdentityMap(definitions.variables).get(other),decoy);
  assert.equal(createVariableCollectionIdentityMap(definitions.collections).get(collectionId),collection);
  const changed=setVariableModeValueDefinition(definitions,'alias',mode,{type:'VARIABLE_ALIAS',id});assert.equal(changed.reason,'');
  assert.equal(changed.variable.values[0].value.id,id);
  const resolver=createVariableResolver({variableCollections:definitions.collections,variables:definitions.variables});
  assert.equal(resolver.resolveValue('alias',new Map([[collectionId,mode]])).numberValue,37);
  assert.equal(setVariableModeValueDefinition(definitions,id,mode.trim(),{numberValue:12}).reason,'missing-mode');
});
test('A changed value preserves complete mode-entry metadata and every other mode',()=>{
  const record={id:'variable',collectionId:'collection',resolvedType:'FLOAT',values:[{modeId:'light',value:{numberValue:160},privateMode:{opaque:['keep','entry']}},
    {modeId:'dark',value:{numberValue:180},privateMode:{opaque:['keep','other']}}],privateVariable:{retained:true}};
  const definitions={collections:[{id:'collection',modes:[{id:'light'},{id:'dark'}]}],variables:[record]},before=structuredClone(definitions);
  const result=setVariableModeValueDefinition(definitions,record.id,'light',{numberValue:212});assert.equal(result.reason,'');
  const expected=structuredClone(before);expected.variables[0].values[0].value.numberValue=212;assert.deepEqual(result.state,expected);assert.deepEqual(definitions,before);
});

function historyFixture() {
  let definitions={collections:[{id:'collection',modes:[{id:'mode'}]}],variables:[{id:'variable',collectionId:'collection',resolvedType:'FLOAT',values:[{modeId:'mode',value:{numberValue:160}}],privateMetadata:['preserve']}]};
  const history={undo:[{label:'existing'}],redo:[{label:'existing-redo'}],applying:false,suppressRecordDepth:0},writes=[],events=[];
  let current=true,editable=true,blocked=false,prepare=null,snapshot=null;
  const env={localHistory:history,CONST:{LOCAL_HISTORY_LIMIT:100},viewerSessionAllowsMutation:()=>editable,variableDefinitionStateForStorage:()=>structuredClone(definitions),variableDefinitionStateSignature:JSON.stringify,
    prepareInspectorSessionMutation:()=>{prepare?.();return !blocked;},createLocalHistorySnapshot:(label,options)=>{snapshot?.();return{label,historyDomain:options.historyDomain,definitions:structuredClone(definitions)};},
    replaceVariableDefinitionState:next=>{writes.push(structuredClone(next));definitions=next;},persistLocalScene:()=>events.push('persist'),refreshAfterVariableDefinitionMutation:()=>events.push('refresh'),flashToolHint:()=>events.push('hint'),renderDesignFlyouts:()=>events.push('render')};
  env.pushLocalHistorySnapshot=evaluate(viewerFunctionSource(source,'pushLocalHistorySnapshot'),env);
  const commit=evaluate(viewerFunctionSource(source,'commitVariablesManagerVariableMutation'),env);
  return {history,writes,events,definitions:()=>structuredClone(definitions),result:()=>setVariableModeValueDefinition(definitions,'variable','mode',{numberValue:212}),
    commit:result=>commit(result,'change variable value',{isCurrent:()=>current}),retire:()=>{current=false;},readonly:()=>{editable=false;},blocked:()=>{blocked=true;},prepare:callback=>{prepare=callback;},snapshot:callback=>{snapshot=callback;}};
}
test('Native variable history is staged before publication; preparation/snapshot reentrancy cannot append a stale Undo',()=>{
  for(const phase of ['prepare','snapshot']){
    const h=historyFixture(),records=h.definitions(),history=structuredClone(h.history);h[phase](()=>h.retire());
    assert.equal(h.commit(h.result()),false);assert.deepEqual(h.definitions(),records);assert.deepEqual(h.history,history);assert.deepEqual(h.writes,[]);assert.deepEqual(h.events,[]);
  }
});
test('Blocked, readonly, obsolete and no-op transactions leave complete records/history unchanged',()=>{
  for(const reject of ['blocked','readonly','retire']){const h=historyFixture(),before=structuredClone(h.history),records=h.definitions();h[reject]();
    assert.equal(h.commit(h.result()),false);assert.deepEqual(h.history,before);assert.deepEqual(h.definitions(),records);assert.deepEqual(h.writes,[]);}
  const h=historyFixture(),before=structuredClone(h.history);assert.equal(h.commit({state:h.definitions(),variable:h.definitions().variables[0]}),true);assert.deepEqual(h.history,before);assert.deepEqual(h.events,[]);
});
test('One accepted native proposal owns one prior snapshot, record install, persistence and renderer refresh',()=>{
  const h=historyFixture(),before=h.definitions(),result=h.result();assert.equal(h.commit(result),true);assert.equal(h.history.undo.length,2);
  assert.deepEqual(h.history.undo[1],{label:'change variable value',historyDomain:'variables',definitions:before});assert.deepEqual(h.history.redo,[]);
  assert.deepEqual(h.definitions(),result.state);assert.deepEqual(h.writes,[result.state]);assert.deepEqual(h.events,['persist','refresh']);
});
