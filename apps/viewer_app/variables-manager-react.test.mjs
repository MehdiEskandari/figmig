import assert from 'node:assert/strict';
import test from 'node:test';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
import {createNativeVariablesManager, variablesManagerModePayload} from './viewer-app/native-variables-manager.js';
import {variableDefinitionStateSignature} from './data/variable-lifecycle.js';

const {outputFiles}=await build({stdin:{contents:"export * from './src/features/variables-manager/store';",resolveDir:fileURLToPath(new URL('.',import.meta.url))},
  bundle:true,write:false,platform:'node',format:'esm'});
const {createVariablesManagerStore,variableModeWidthKey}=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const ids={collection:' collection:α/42 ',mode:' mode|one ',dark:'mode:two',variable:' variable:number/A ',other:'variable:B'};
const settled=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(sharedStore=null) {
  const ctx={scopeKey:'file:actor',pageId:'page',generation:1,managerEpoch:1,available:true,editable:true};
  const variable=(id,name,value)=>({id,name,collectionId:ids.collection,resolvedType:'FLOAT',values:[{modeId:ids.mode,value:{numberValue:value},entryMetadata:{keep:id}},
    {modeId:ids.dark,value:{numberValue:value+1}}],privateMetadata:{keep:['variable',id]},description:'Original',scopes:['ALL_SCOPES']});
  let definitions={collections:[{id:ids.collection,name:'Tokens',defaultModeId:ids.mode,modes:[{id:ids.mode,name:'Light'},{id:ids.dark,name:'Dark'}],
    privateMetadata:{keep:['collection']}},{id:'remote',name:'Remote',remote:true,modes:[{id:'remote-mode',name:'Remote'}]},
    {id:'catalog',name:'Catalog',catalogOnly:true,modes:[{id:'catalog-mode',name:'Catalog'}]}],
    variables:[variable(ids.variable,'Metrics/Width',100),variable(ids.other,'Metrics/Height',200),
      {...variable('remote-var','Remote/Width',300),collectionId:'remote',remote:true,values:[{modeId:'remote-mode',value:{numberValue:300}}]},
      {...variable('catalog-var','Catalog/Width',400),collectionId:'catalog',catalogOnly:true,values:[{modeId:'catalog-mode',value:{numberValue:400}}]}]};
  let version=0,serial=0,child='',prepare=null,beforeHistory=null,chooser=null;
  const history=[],redo=[],writes=[],errors=[],downloads=[],opened=[],hints=[];
  const store=sharedStore||createVariablesManagerStore(error=>errors.push(error));
  const owner=createNativeVariablesManager({context:()=>({...ctx}),collections:()=>definitions.collections,variables:()=>definitions.variables,
    definitions:()=>structuredClone(definitions),version:()=>`${version}:${variableDefinitionStateSignature(definitions)}`,
    readCollection:id=>definitions.collections.find(record=>record.id===id)||null,readVariable:id=>definitions.variables.find(record=>record.id===id)||null,
    fileName:()=> 'Fixture',valueText:entry=>String(entry?.value?.numberValue??''),valueLabel:record=>String(record.values[0]?.value?.numberValue??''),
    childId:()=>child,closeChild:()=>{child='';},openDefinition:(id,anchor,options)=>{
      if(!options.isCurrent()||!options.scopeCurrent())return false;child=id;const receipt={isCurrent:()=>child===id&&options.scopeCurrent()};
      if(!options.beforeRender(receipt))return false;opened.push(id);return true;
    },focusDefinitionName:()=>{},nextCollectionId:()=>`new-collection:${++serial}`,nextVariableId:()=>`new-variable:${++serial}`,nextModeId:()=>`new-mode:${++serial}`,
    bindingValue:()=>null,completeBinding:()=>assert.fail('unexpected binding target'),prepare:()=>prepare?.()??true,
    historyHead:()=>history.at(-1),historySize:()=>`${history.length}:${redo.length}`,
    commit(result,label,isCurrent,coalesce){
      if(!isCurrent())return false;if(variableDefinitionStateSignature(definitions)===variableDefinitionStateSignature(result.state))return true;
      beforeHistory?.();if(!isCurrent())return false;
      if(!coalesce){history.push({label,snapshot:structuredClone(definitions)});redo.length=0;}
      if(!isCurrent())return false;definitions=structuredClone(result.state);version++;writes.push({label,coalesce});return true;
    },close:()=>{owner.close();ctx.available=false;},retire:()=>{ctx.available=false;},
    connect:(engine,options)=>store.getState().connect(engine,options),disconnect:engine=>store.getState().disconnect(engine),publish:()=>store.getState().publish(),
    hint:reason=>hints.push(reason),report:error=>errors.push(error),download:(payload,name)=>downloads.push({payload,name}),
    chooseModeFile:signal=>chooser?.(signal)??Promise.resolve(null),
  });
  return {owner,store,ctx,history,writes,errors,downloads,opened,hints,definitions:()=>structuredClone(definitions),
    open(id=ids.collection){ctx.available=true;return owner.open(id);},collection:()=>definitions.collections.find(record=>record.id===ids.collection),
    variable:()=>definitions.variables.find(record=>record.id===ids.variable),
    install(value){definitions=structuredClone(value);version++;},prepare(fn){prepare=fn;},beforeHistory(fn){beforeHistory=fn;},choose(fn){chooser=fn;},
    command:(command,anchor)=>store.getState().command(command,anchor),
  };
}

test('Exact opaque IDs and collision-free mode widths survive a canonical rename with full metadata',()=>{
  const h=fixture();assert.equal(h.open(),true);const before=h.definitions();h.store.getState().beginRename('mode',ids.mode);h.store.getState().draftRename('Day');
  assert.equal(h.store.getState().finishRename(),true);const expected=structuredClone(before);expected.collections[0].modes[0].name='Day';
  assert.deepEqual(h.definitions(),expected);assert.equal(h.history.length,1);assert.notEqual(variableModeWidthKey('a:b','c'),variableModeWidthKey('a','b:c'));
  assert.equal(h.errors.length,0);
});
test('Created collection and its initial name share one owned history entry',()=>{
  const h=fixture();h.open();assert.equal(h.command({kind:'create-collection'}),true);const id=h.store.getState().rename.id;
  h.store.getState().draftRename('Named collection');assert.equal(h.store.getState().finishRename(),true);
  assert.equal(h.definitions().collections.find(record=>record.id===id).name,'Named collection');assert.equal(h.history.length,1);
  assert.deepEqual(h.writes.map(write=>write.coalesce),[false,true]);
});
test('A foreign history head prevents Create-name coalescing',()=>{
  const h=fixture();h.open();h.command({kind:'create-collection'});h.history.push({label:'foreign node edit'});
  h.store.getState().draftRename('Separate rename');assert.equal(h.store.getState().finishRename(),true);assert.equal(h.history.length,3);
  assert.deepEqual(h.writes.map(write=>write.coalesce),[false,false]);
});
test('Collection and mode names reject empty, duplicate and IME drafts without history',()=>{
  const h=fixture();h.open();h.store.getState().beginRename('mode',ids.mode);
  for(const value of ['','Dark']){h.store.getState().draftRename(value);assert.equal(h.store.getState().rename.invalid,true);assert.equal(h.store.getState().finishRename(true),false);}
  h.store.getState().draftRename('Day',true);assert.equal(h.store.getState().finishRename(),false);h.store.getState().draftRename('Day',false);assert.equal(h.store.getState().finishRename(),true);
  assert.equal(h.history.length,1);
});
test('First displayed rename input rejects an unseen whole-record replacement',()=>{
  const h=fixture();h.open();h.store.getState().beginRename('collection',ids.collection);const next=h.definitions();next.collections[0].name='Foreign';h.install(next);
  h.store.getState().draftRename('Stale');assert.equal(h.store.getState().rename,null);assert.equal(h.history.length,0);assert.equal(h.definitions().collections[0].name,'Foreign');
});
test('First displayed command rejects an unseen in-place source edit',()=>{
  const h=fixture();h.open();h.variable().description='Foreign';assert.equal(h.command({kind:'delete-variable',id:ids.variable}),false);
  assert.equal(h.history.length,0);assert.equal(h.definitions().variables[0].description,'Foreign');assert.equal(h.store.getState().snapshot.rows.some(row=>row.id===ids.variable),true);
});
test('Preparation and staged history reject source or actor ingress',()=>{
  for(const hook of ['prepare','beforeHistory']){
    const h=fixture();h.open();const before=h.definitions();h[hook](()=>{h.ctx.scopeKey='other actor';return true;});
    assert.equal(h.command({kind:'delete-variable',id:ids.variable}),false);assert.deepEqual(h.definitions(),before);assert.equal(h.history.length,0);
  }
});
test('Read-only providers permit inspection, copy and JSON export but reject every mutation',()=>{
  for(const id of ['remote','catalog']){
    const h=fixture();h.open(id);h.store.getState().change({collectionScope:'ALL',collectionKey:JSON.stringify(['collection',id])});const before=h.definitions();
    const modeId=`${id}-mode`,variableId=`${id}-var`;
    assert.equal(h.store.getState().snapshot.collection.editable,false);assert.equal(h.command({kind:'edit-variable',id:variableId}),true);
    assert.equal(h.command({kind:'copy-variable',id:variableId}),true);assert.equal(h.command({kind:'export-mode',modeId}),true);
    for(const command of [{kind:'delete-collection'},{kind:'create-mode'},{kind:'rename-mode',modeId,value:'Changed'},{kind:'delete-mode',modeId},
      {kind:'create-variable',type:'NUMBER'},{kind:'delete-variable',id:variableId},{kind:'duplicate-variable',id:variableId},{kind:'paste-variable'}])assert.equal(h.command(command),false);
    assert.deepEqual(h.definitions(),before);assert.equal(h.history.length,0);assert.equal(h.downloads.length,1);
  }
});
test('Mode create clones complete value carriers; reorder/default and delete preserve unrelated definitions',()=>{
  const h=fixture();h.open();const before=h.definitions();assert.equal(h.command({kind:'create-mode',modeId:ids.mode}),true);const modeId=h.store.getState().rename.id;h.store.getState().cancelRename();
  const created=h.definitions();assert.deepEqual(created.variables[0].values.at(-1),{...before.variables[0].values[0],modeId});
  assert.equal(h.command({kind:'reorder-mode',modeId,index:0}),true);assert.equal(h.definitions().collections[0].defaultModeId,modeId);
  assert.equal(h.command({kind:'delete-mode',modeId}),true);assert.deepEqual(h.definitions(),before);assert.equal(h.history.length,3);
});
test('Create all six variable types, private clipboard paste, duplicate, group and delete use native records',()=>{
  const h=fixture();h.open();const initial=h.definitions();
  for(const type of ['COLOR','NUMBER','STRING','BOOLEAN','TIMING','EASING'])assert.equal(h.command({kind:'create-variable',type}),true);
  assert.equal(h.definitions().variables.length,initial.variables.length+6);assert.equal(h.opened.length,6);
  assert.equal(h.command({kind:'copy-variable',id:ids.variable}),true);assert.equal(h.history.length,6);
  assert.equal(h.command({kind:'paste-variable'}),true);assert.equal(h.command({kind:'duplicate-variable',id:ids.variable}),true);
  assert.equal(h.command({kind:'group-variable',id:ids.variable}),true);assert.match(h.definitions().variables[0].name,/^Group\/Width$/);
  assert.equal(h.command({kind:'delete-variable',id:ids.variable}),true);assert.equal(h.history.length,10);
  assert.equal(Object.values(h.store.getState()).some(value=>value&&typeof value==='object'&&'privateMetadata'in value),false);
});
test('Filters and resize remain UI preferences; cancellation restores width and stale drag cannot reorder',()=>{
  const h=fixture();h.open();const before=h.definitions();h.store.getState().change({search:'absent',typeFilter:'NUMBER'});
  assert.equal(h.store.getState().snapshot.rows.length,0);h.store.getState().change({search:'',typeFilter:'ALL'});
  assert.equal(h.store.getState().beginResize(ids.mode,10),true);h.store.getState().resize(1000);assert.equal(h.store.getState().width(ids.collection,ids.mode),520);
  h.store.getState().endResize(true);assert.equal(h.store.getState().width(ids.collection,ids.mode),200);
  assert.equal(h.store.getState().beginDrag(ids.mode),true);h.store.getState().dropOn(ids.dark,true);h.variable().description='Incoming';
  assert.equal(h.store.getState().endDrag(true),false);const expected=structuredClone(before);expected.variables[0].description='Incoming';assert.deepEqual(h.definitions(),expected);assert.equal(h.history.length,0);
});
test('Real mode JSON round trip applies exact values in one native history operation',async()=>{
  const h=fixture();h.open();const initial=h.definitions(),payload=variablesManagerModePayload(initial.collections[0],initial.variables.filter(variable=>variable.collectionId===ids.collection),initial.collections[0].modes[0]);
  payload.mode.name='Imported';payload.values[0].value={numberValue:777};h.choose(()=>Promise.resolve({size:100,text:()=>Promise.resolve(JSON.stringify(payload))}));
  assert.equal(h.command({kind:'import-mode',modeId:ids.mode}),true);await settled();await settled();
  const after=h.definitions(),mode=after.collections[0].modes.at(-1);assert.equal(mode.name,'Imported import');
  assert.deepEqual(after.variables[0].values.at(-1).value,{numberValue:777});assert.equal(h.history.length,1);assert.equal(h.store.getState().snapshot.importing,false);assert.equal(h.errors.length,0);
});
test('Late mode file text retires on Page, record, permission, manager, target ABA and same-ID replacement',async()=>{
  for(const ingress of ['page','record','permission','manager','reopen','collection']){
    const h=fixture();h.open();const initial=h.definitions(),payload=variablesManagerModePayload(initial.collections[0],initial.variables.filter(variable=>variable.collectionId===ids.collection),initial.collections[0].modes[0]);
    let resolve;h.choose(()=>Promise.resolve({size:100,text:()=>new Promise(done=>{resolve=done;})}));h.command({kind:'import-mode',modeId:ids.mode});await settled();
    if(ingress==='page')h.ctx.pageId='other';if(ingress==='permission')h.ctx.editable=false;if(ingress==='manager')h.ctx.managerEpoch++;
    if(ingress==='record'){const next=h.definitions();next.collections[0].description='Foreign';h.install(next);}
    if(ingress==='reopen'){h.owner.close();h.ctx.managerEpoch++;h.open();}
    if(ingress==='collection'){h.store.getState().change({collectionKey:JSON.stringify(['collection','catalog'])});h.store.getState().change({collectionKey:JSON.stringify(['collection',ids.collection])});}
    const expected=h.definitions();resolve(JSON.stringify(payload));await settled();await settled();assert.deepEqual(h.definitions(),expected,ingress);assert.equal(h.history.length,0,ingress);
  }
});
test('An opaque unassigned collection stays distinct from the synthetic read-only orphan group',()=>{
  const h=fixture(),definitions=h.definitions();definitions.collections[0].id='unassigned';
  definitions.variables[0].collectionId='unassigned';definitions.variables[1].collectionId='';h.install(definitions);h.open('unassigned');
  const view=h.store.getState().snapshot;assert.equal(view.collections.filter(row=>row.id==='unassigned').length,2);
  assert.equal(new Set(view.collections.map(row=>row.key)).size,view.collections.length);assert.equal(view.collection.editable,true);
  assert.deepEqual(view.rows.filter(row=>row.kind==='variable').map(row=>row.id),[ids.variable]);
  h.store.getState().change({collectionKey:JSON.stringify(['unassigned'])});assert.equal(h.store.getState().snapshot.collection.editable,false);
  assert.deepEqual(h.store.getState().snapshot.rows.filter(row=>row.kind==='variable').map(row=>row.id),[ids.other]);
});
test('Repeated creation inside a group chooses unique full paths and preserves the group preference',()=>{
  const h=fixture();h.open();h.store.getState().change({groupPath:'Metrics'});
  assert.equal(h.command({kind:'create-variable',type:'NUMBER'}),true);assert.equal(h.command({kind:'create-variable',type:'NUMBER'}),true);
  assert.deepEqual(h.definitions().variables.slice(-2).map(record=>record.name),['Metrics/Number','Metrics/Number 2']);
});
test('Cancelled, oversized and malformed imports do not change definitions or history',async()=>{
  for(const file of [null,{size:4*1024*1024+1,text:()=>assert.fail('oversized file must not be read')},{size:2,text:()=>Promise.resolve('{!')}]){
    const h=fixture();h.open();const before=h.definitions();h.choose(()=>Promise.resolve(file));assert.equal(h.command({kind:'import-mode',modeId:ids.mode}),true);
    await settled();await settled();assert.deepEqual(h.definitions(),before);assert.equal(h.history.length,0);assert.equal(h.store.getState().snapshot.importing,false);
  }
});
test('Retiring an old engine cannot disconnect a same-ID successor in the shared typed store',()=>{
  const store=createVariablesManagerStore(error=>assert.fail(error)),a=fixture(store),b=fixture(store);a.open();b.open();const token=store.getState().scope.token;
  a.owner.dispose();assert.equal(store.getState().scope.token,token);store.getState().beginRename('collection',ids.collection);store.getState().draftRename('Successor');
  assert.equal(store.getState().finishRename(),true);assert.equal(a.definitions().collections[0].name,'Tokens');assert.equal(b.definitions().collections[0].name,'Successor');
});
