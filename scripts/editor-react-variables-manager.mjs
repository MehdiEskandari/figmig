import assert from 'node:assert/strict';
import { createInspectorFrameDimensionsFixture } from './editor-react-inspector-frame-dimensions.mjs';
import { mergePersistedLocalVariableDefinitionState } from '../apps/viewer_app/data/variable-lifecycle.js';
import { nodeWithVariableAliasBindings } from '../apps/viewer_app/data/variable-binding-records.js';
import { expandPersistedNodeRecord } from '../apps/viewer_app/viewer-app/persisted-node-delta.js';
import { parseColorString } from '../apps/viewer_app/core/utils.js';
import { variableManagerScopesAfterToggle } from '../apps/viewer_app/viewer-app/variable-manager-model.js';

const NAME='Variables manager migration fixture',MARKER='editor-variables-manager-v1';
export const VARIABLE_MANAGER_IDS=Object.freeze({collection:'collection:α/42',empty:'collection:empty',remote:'collection:remote',
  light:'mode|light',dark:'mode:dark',number:'variable:number/A',other:'variable:number/B',alias:'variable:number/alias',
  color:'variable:color/A',string:'variable:string/A',boolean:'variable:boolean/A',timing:'variable:timing/A',easing:'variable:easing/A',remoteColor:'variable:remote/color'});
const ids=VARIABLE_MANAGER_IDS, modifier=process.platform==='darwin'?'Meta':'Control';
export function createVariablesManagerFixture(){
  const fixture=createInspectorFrameDimensionsFixture();fixture.sourceFile=NAME;fixture.meta={file_name:NAME,migration_fixture:MARKER};fixture.figmigEditorState.fileName=NAME;
  fixture.variableCollections=[{id:ids.collection,name:'Migration tokens',defaultModeId:ids.light,modes:[{id:ids.light,name:'Light'},{id:ids.dark,name:'Dark'}],
    privateCollectionMetadata:{retained:['modes','order','opaque identity']}},
    {id:ids.empty,name:'Empty local',modes:[{id:'empty-mode',name:'Value'}],privateCollectionMetadata:{retained:'empty'}},
    {id:ids.remote,name:'Remote tokens',remote:true,sourceLibraryKey:'readonly-library',modes:[{id:'remote-mode',name:'Remote'}]}];
  const variable=(id,name,resolvedType,light,dark,extra={})=>({id,collectionId:ids.collection,name,resolvedType,description:'Original description',
    scopes:['ALL_SCOPES'],values:[{modeId:ids.light,value:light},{modeId:ids.dark,value:dark}],
    privateVariableMetadata:{retained:['definition','alias','history',id]},...extra});
  fixture.variables=[variable(ids.number,'Metrics/Width','FLOAT',{numberValue:160},{numberValue:180}),
    variable(ids.other,'Metrics/Alternative','FLOAT',{numberValue:240},{numberValue:280}),
    variable(ids.alias,'Metrics/Alias','FLOAT',{type:'VARIABLE_ALIAS',id:ids.number},{type:'VARIABLE_ALIAS',id:ids.number}),
    variable(ids.color,'Theme/Surface','COLOR',{color:'rgba(34,102,136,0.6)'},{color:'rgba(12,24,36,1)'}),
    variable(ids.string,'Copy/Label','STRING',{stringValue:'Original copy'},{stringValue:'Dark copy'}),
    variable(ids.boolean,'State/Visible','BOOLEAN',{boolValue:true},{boolValue:false}),
    variable(ids.timing,'Motion/Duration','TIMING',{numberValue:200},{numberValue:300}),
    variable(ids.easing,'Motion/Easing','EASING',{stringValue:'linear'},{stringValue:'ease-in'}),
    {id:ids.remoteColor,collectionId:ids.remote,name:'Remote/Surface',resolvedType:'COLOR',remote:true,
      scopes:['ALL_SCOPES'],values:[{modeId:'remote-mode',value:{color:'#AABBCC'}}],privateVariableMetadata:{retained:'provider'}}];
  fixture.nodes=fixture.nodes.map(node=>node.id==='frame-a'?nodeWithVariableAliasBindings(node,['WIDTH'],ids.number,'FLOAT'):node);
  return fixture;
}

/** Isolated loopback fixture: complete records and definitions are public
 * persistence reads. Every write uses a real mounted control or native Undo. */
export async function checkVariablesManager({page,checks,shot,emitArtifact}){
  const url=new URL(page.url());assert.equal(url.hostname,'127.0.0.1');assert.equal(url.pathname,'/design/');assert.equal(url.searchParams.get('manifest'),'/fixture.json');
  const fixture=await(await page.request.get(new URL('/fixture.json',url).href)).json();assert.equal(fixture.meta.migration_fixture,MARKER);assert.equal(fixture.meta.file_name,NAME);
  const native=process.env.FIGMIG_EDITOR_VARIABLES_MANAGER_NATIVE==='1',evidence=[];
  const manager=page.getByRole('dialog',{name:'Local variables',exact:true}),editor=page.getByRole('dialog',{name:'Edit variable',exact:true});
  let phase='bootstrap',failure;
  const settle=async()=>{await page.waitForFunction(()=>document.body.classList.contains('viewer-ready')&&!document.getElementById('viewport')?.classList.contains('is-page-switch-settling'));
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));};
  const scene=()=>page.evaluate(name=>Object.keys(localStorage).filter(key=>key.startsWith('figma-viewer:local-scene:')).map(key=>{try{return JSON.parse(localStorage.getItem(key));}catch{return null;}})
    .filter(value=>value?.fileName===name).sort((a,b)=>b.updatedAt-a.updatedAt)[0]||null,NAME);
  const records=async()=>{const saved=await scene(),documents=new Map(fixture.nodes.map(node=>[node.id,structuredClone(node)]));
    for(const id of saved?.documentState?.removedNodeIds||[])documents.delete(id);
    for(const node of saved?.documentState?.addedNodes||[])documents.set(node.id,node);
    for(const node of saved?.documentState?.updatedNodes||[])documents.set(node.id,expandPersistedNodeRecord(node,documents.get(node.id)));
    const definitions=mergePersistedLocalVariableDefinitionState({collections:fixture.variableCollections.filter(record=>record.catalogOnly!==true),
      variables:fixture.variables.filter(record=>record.catalogOnly!==true)},saved?.variableState||{});
    return {documents:[...documents],locals:saved?.localObjects||fixture.figmigEditorState.localObjects,
      definitions:{collections:[...definitions.collections,...fixture.variableCollections.filter(record=>record.catalogOnly===true)],
        variables:[...definitions.variables,...fixture.variables.filter(record=>record.catalogOnly===true)]}};};
  const count=async()=>((await scene())?.historyState?.undo||[]).length;
  const variable=async id=>(await records()).definitions.variables.find(record=>record.id===id);
  const capture=async name=>{phase=name;await settle();const ready=await page.evaluate(async()=>{const revealed=await window.FigmaViewerApp.waitForDocumentRevealReady(15000,{requireIdle:true});
    const result=await window.FigmaViewerApp.waitForInitialRenderSettled({timeoutMs:15000,progressiveAssets:false});return{revealed,ready:result.ready,fontReady:result.fontReady,rasterReady:result.rasterReady,
      timedOut:result.timedOut===true,engines:['scene-gpu-layer','scene-gpu-overlay-layer'].map(id=>document.getElementById(id)?.getAttribute('data-engine-runtime'))};});
    assert.deepEqual(ready,{revealed:true,ready:true,fontReady:true,rasterReady:true,timedOut:false,engines:['wasm','wasm']});const saved=await scene();
    evidence.push({name,records:await records(),pages:saved?.pageState?.pages||fixture.pages,history:saved?.historyState||null,runtime:await page.evaluate(()=>window.FigmaViewerRuntime.getStateSnapshot()),ready});await shot(name);};
  const close=async()=>{if(await manager.isVisible())await manager.getByRole('button',{name:'Close variables',exact:true}).click();await manager.waitFor({state:'hidden'});};
  const open=async()=>{if(!(await manager.isVisible()))await page.getByRole('button',{name:'Variables',exact:true}).click();await manager.waitFor();await settle();};
  const choose=async id=>{await open();await manager.locator(`[data-design-variable-collection="${id}"]`).click();await settle();};
  const edit=async id=>{await choose(ids.collection);const current=await variable(id);await manager.getByRole('button',{name:`Edit ${current.name}`,exact:true}).click();await editor.waitFor();await settle();
    if(!native)assert.equal(await editor.evaluate(element=>document.activeElement===element),true,'React focuses the actual definition dialog on its new lifetime');};
  const field=(kind,modeId=ids.light)=>editor.locator(kind==='value'?`[data-design-variable-editor-value][data-design-variable-editor-mode-id="${modeId}"]`:
    kind==='code'?`[data-design-variable-editor-code-syntax][data-design-variable-editor-code-platform="WEB"]`:`[data-design-variable-editor-${kind}]`);
  const history=async direction=>{await close();await page.locator('.viewer-canvas-focus-target[role="application"]').focus();await page.keyboard.press(`${modifier}+${direction==='redo'?'Shift+':''}z`);await settle();};
  const footprint=(before,after,id,next)=>{const expected=structuredClone(before);expected.definitions.variables=expected.definitions.variables.map(record=>record.id===id?next:record);
    assert.deepEqual(after,expected,'Only the exact complete variable definition may change; consumers retain authored records');};
  const eventually=async(read,accept,label)=>{for(let i=0;i<100;i++){const value=await read();if(accept(value))return value;await page.waitForTimeout(50);}assert.fail(label);};
  const change=async(id,label,action,successor)=>{
    phase=label;await edit(id);const before=await records(),previous=await variable(id),start=await count();await action();
    const next=successor(structuredClone(previous));await eventually(()=>variable(id),record=>JSON.stringify(record)===JSON.stringify(next),`${label} commits its exact successor`);
    const after=await records();footprint(before,after,id,next);assert.equal(await count(),start+1);await capture(label);
    await history('undo');assert.deepEqual(await records(),before);await capture(`${label}-undo`);await history('redo');assert.deepEqual(await records(),after);await capture(`${label}-redo`);
    checks.push(`${label}: complete native definition, other modes, consumers and metadata preserved through one Undo/Redo step`);
  };
  try{
    url.searchParams.delete('restore-local-scene');url.hash=`page=${encodeURIComponent(fixture.pages[0].id)}`;await page.goto(url.href);await settle();await open();const initial=await records(),initialCount=await count();
    assert.equal(await manager.locator('[data-design-variable-collection]').count(),2);assert.equal(await manager.locator('[data-design-variable-row]').count(),8);await capture('variables-manager-open');
    await manager.getByRole('button',{name:'Minimize variables view',exact:true}).click();await capture('variables-manager-compact');await manager.getByRole('button',{name:'Expand variables view',exact:true}).click();
    await manager.getByRole('button',{name:'Collections options',exact:true}).click();await manager.getByRole('menuitemcheckbox',{name:'All collections',exact:true}).click();
    // Installed library catalogs are independent of the fixture's persisted
    // definitions. Require every exact fixture identity without inventing a
    // fixed count for those read-only provider rows.
    for(const id of [ids.collection,ids.empty,ids.remote])assert.equal(await manager.locator(`[data-design-variable-collection="${id}"]`).count(),1);
    await choose(ids.remote);assert.equal(await manager.getByRole('button',{name:'Create variable button',exact:true}).isDisabled(),true);await capture('variables-manager-remote');
    await choose(ids.collection);await manager.getByRole('button',{name:'Collections options',exact:true}).click();await manager.getByRole('menuitemcheckbox',{name:'Created in this file',exact:true}).click();
    const search=manager.locator('[data-design-variable-search="manager"]');await search.fill('not in the fixture');await settle();assert.equal(await manager.getByText('No variables match this search.',{exact:true}).count(),1);await capture('variables-manager-search');await search.fill('');await settle();
    assert.deepEqual(await records(),initial);assert.equal(await count(),initialCount);checks.push('Manager expansion, collection scope, provider inspection and live search preserve complete native records/history');
    for(const [kind,value]of [['name','Metrics/Renamed width'],['description','Committed description'],['value','212'],['code','tokens.width']]){
      phase=`variables-manager-${kind}`;await edit(ids.number);if(kind==='code'){
        await emitArtifact('variables-manager-layer-order.json',JSON.stringify(await page.evaluate(()=>{
          const ancestry=element=>{const rows=[];while(element){const style=getComputedStyle(element);rows.push({tag:element.tagName,id:element.id,className:element.className,
            position:style.position,zIndex:style.zIndex,pointerEvents:style.pointerEvents,transform:style.transform});element=element.parentElement;}return rows;};
          const target=document.querySelector('[data-design-variable-editor-code-toggle]'),rect=target.getBoundingClientRect(),top=document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2);
          return{target:ancestry(target),interceptor:ancestry(top)};
        }),null,2)+'\n');
        await editor.getByRole('button',{name:'Add code syntax',exact:true}).click();
      }
      const before=await records(),previous=await variable(ids.number),start=await count(),input=field(kind);await input.fill(value);
      if(kind==='description')await input.press('Tab');else await input.press('Enter');
      await eventually(()=>variable(ids.number),record=>JSON.stringify(record)!==JSON.stringify(previous),`${kind} commits`);await settle();
      const next=structuredClone(previous);if(kind==='name'||kind==='description')next[kind]=value;
      else if(kind==='code')next.codeSyntax={...(previous.codeSyntax||{}),WEB:value};else next.values=previous.values.map(entry=>entry.modeId===ids.light?{...entry,value:{numberValue:212}}:entry);
      const after=await records();footprint(before,after,ids.number,next);assert.equal(await count(),start+1);await capture(`variables-manager-${kind}`);
      if(!native&&kind!=='description')assert.equal(await input.evaluate(element=>document.activeElement===element),true,'A committed field retains its actual focus without replacing the form');
      await history('undo');assert.deepEqual(await records(),before);await capture(`variables-manager-${kind}-undo`);await history('redo');assert.deepEqual(await records(),after);await capture(`variables-manager-${kind}-redo`);
      checks.push(`Variable ${kind} preserves opaque metadata/unrelated full records and owns one native Undo/Redo step`);
    }
    await change(ids.number,'variables-manager-dark-mode',async()=>{await field('value',ids.dark).fill('232');await field('value',ids.dark).press('Enter');},record=>{
      record.values=record.values.map(entry=>entry.modeId===ids.dark?{...entry,value:{numberValue:232}}:entry);return record;
    });
    phase='alias-cycle-inspection';await edit(ids.number);let beforeAlias=await records(),aliasCount=await count();
    await editor.getByRole('button',{name:'Choose variable alias for Light',exact:true}).click();const aliasList=editor.getByRole('listbox',{name:'Choose variable alias',exact:true});
    assert.equal(await aliasList.locator(`[data-design-variable-editor-alias-option="${ids.alias}"]`).isDisabled(),true);
    const aliasSearch=editor.locator('[data-design-variable-editor-alias-search]');await aliasSearch.fill('Metrics/Alias');assert.equal(await aliasList.locator('[data-design-variable-editor-alias-option]').count(),1);
    await capture('variables-manager-alias-cycle');await aliasSearch.fill('missing alias');assert.equal(await editor.getByText('No compatible variables',{exact:true}).count(),1);
    await editor.getByRole('button',{name:'Close alias picker',exact:true}).click();assert.deepEqual(await records(),beforeAlias);assert.equal(await count(),aliasCount);
    if(!native)assert.equal(await editor.getByRole('button',{name:'Choose variable alias for Light',exact:true}).evaluate(element=>document.activeElement===element),true);
    checks.push('Alias search and disabled circular references never mutate definitions or history');
    await close();
    await change(ids.number,'variables-manager-alias',async()=>{
      await editor.getByRole('button',{name:'Choose variable alias for Light',exact:true}).click();await editor.locator(`[data-design-variable-editor-alias-option="${ids.other}"]`).click();
    },record=>{record.values=record.values.map(entry=>entry.modeId===ids.light?{...entry,value:{type:'VARIABLE_ALIAS',id:ids.other}}:entry);return record;});
    // Restore a direct value for later numeric-input and persistence contracts.
    await change(ids.number,'variables-manager-direct',async()=>{
      await editor.getByRole('button',{name:'Choose variable alias for Light',exact:true}).click();await editor.getByRole('option',{name:'Use direct value',exact:true}).click();
    },record=>{record.values=record.values.map(entry=>entry.modeId===ids.light?{...entry,value:{numberValue:0}}:entry);return record;});
    await change(ids.boolean,'variables-manager-boolean',()=>field('value').uncheck(),record=>{
      record.values=record.values.map(entry=>entry.modeId===ids.light?{...entry,value:{boolValue:false}}:entry);return record;});
    await change(ids.string,'variables-manager-string',async()=>{await field('value').fill('Committed copy');await field('value').press('Enter');},record=>{
      record.values=record.values.map(entry=>entry.modeId===ids.light?{...entry,value:{stringValue:'Committed copy'}}:entry);return record;});
    await change(ids.timing,'variables-manager-timing',async()=>{
      assert.equal(await editor.getByRole('tab',{name:'Scope',exact:true}).count(),0);await field('value').fill('333');await field('value').press('Enter');
    },record=>{record.values=record.values.map(entry=>entry.modeId===ids.light?{...entry,value:{numberValue:333}}:entry);return record;});
    await change(ids.easing,'variables-manager-easing',async()=>{
      assert.equal(await editor.getByRole('tab',{name:'Scope',exact:true}).count(),0);await field('value').fill('ease-in-out');await field('value').press('Enter');
    },record=>{record.values=record.values.map(entry=>entry.modeId===ids.light?{...entry,value:{stringValue:'ease-in-out'}}:entry);return record;});
    await change(ids.color,'variables-manager-color',async()=>{await field('value').fill('#55AA77');await field('value').press('Enter');},record=>{
      record.values=record.values.map(entry=>entry.modeId===ids.light?{...entry,value:{color:parseColorString('#55AA77')}}:entry);return record;});
    await change(ids.color,'variables-manager-scope',async()=>{
      await editor.getByRole('tab',{name:'Scope',exact:true}).click();await editor.getByRole('checkbox',{name:'Effects',exact:true}).uncheck();
    },record=>{record.scopes=variableManagerScopesAfterToggle(record.scopes,'COLOR','EFFECT_COLOR',false,{implicitAll:false});return record;});
    await change(ids.number,'variables-manager-publish',()=>editor.getByRole('checkbox',{name:'Hide from publishing',exact:true}).check(),record=>{record.isPublishable=false;return record;});
    for(const [platform,label,text]of [['ANDROID','Android','Tokens.width'],['iOS','iOS','Tokens.widthIOS']])await change(ids.number,`variables-manager-code-${platform}`,async()=>{
      const input=editor.locator(`[data-design-variable-editor-code-platform="${platform}"]`);await input.fill(text);await input.press('Enter');
    },record=>{record.codeSyntax={...(record.codeSyntax||{}),[platform]:text};return record;});
    phase='same-value';await edit(ids.string);let unchanged=await records(),sameCount=await count();await field('value').fill('Committed copy');await field('value').press('Enter');await settle();
    assert.deepEqual(await records(),unchanged);assert.equal(await count(),sameCount);checks.push('Committing the current value does not add an Undo step');await close();
    phase='invalid-color';await edit(ids.color);const colorBefore=await records(),colorPrevious=await variable(ids.color),colorCount=await count();
    const malformedColor='rgba(12, 34, 56, 0.7) junk';await field('value').fill(malformedColor);await field('value').press('Enter');await settle();
    if(native){const next=structuredClone(colorPrevious);next.values=next.values.map(entry=>entry.modeId===ids.light?{...entry,value:{color:malformedColor}}:entry);
      footprint(colorBefore,await records(),ids.color,next);assert.equal(await count(),colorCount+1);await capture('variables-manager-invalid-color-native');await history('undo');assert.deepEqual(await records(),colorBefore);
      checks.push('Native defect reproduced: trailing invalid RGBA text reaches the variable definition and history');}
    else{assert.deepEqual(await records(),colorBefore);assert.equal(await count(),colorCount);assert.equal(await field('value').inputValue(),malformedColor);assert.equal(await field('value').getAttribute('aria-invalid'),'true');
      await capture('variables-manager-invalid-color');checks.push('Malformed RGBA stays an invalid UI draft without changing native records/history');await close();}
    phase='invalid-number';await edit(ids.number);let before=await records(),previous=await variable(ids.number),start=await count();await field('value').fill('37junk');await field('value').press('Enter');await settle();
    if(native){const next=structuredClone(previous);next.values=next.values.map(entry=>entry.modeId===ids.light?{...entry,value:{numberValue:37}}:entry);footprint(before,await records(),ids.number,next);assert.equal(await count(),start+1);await capture('variables-manager-invalid-number-native');
      await history('undo');assert.deepEqual(await records(),before);checks.push('Native defect reproduced: an invalid numeric suffix commits its leading number and changes a bound variable');}
    else{assert.deepEqual(await records(),before);assert.equal(await count(),start);assert.equal(await field('value').inputValue(),'37junk');assert.equal(await field('value').getAttribute('aria-invalid'),'true');await capture('variables-manager-invalid-number');}
    await close();const saved=await records();await page.reload();await settle();assert.deepEqual(await records(),saved);await open();await capture('variables-manager-reloaded');checks.push('Complete collections, modes, aliases, metadata, variable values and consumers survive a cold reload');
    phase='readonly-definition';await manager.getByRole('button',{name:'Collections options',exact:true}).click();await manager.getByRole('menuitemcheckbox',{name:'All collections',exact:true}).click();
    await choose(ids.remote);await manager.getByRole('button',{name:'Edit Remote/Surface',exact:true}).click();await editor.waitFor();const readonlyBefore=await records(),readonlyCount=await count();
    if(!native){assert.equal(await field('name').getAttribute('readonly'),'');assert.equal(await field('value','remote-mode').getAttribute('readonly'),'');
      assert.equal(await editor.getByRole('checkbox',{name:'Hide from publishing',exact:true}).isDisabled(),true);
      assert.equal(await editor.getByRole('button',{name:'Choose variable alias for Remote',exact:true}).isDisabled(),true);}
    await capture('variables-manager-readonly-definition');await editor.getByRole('button',{name:'Close',exact:true}).click();await editor.waitFor({state:'hidden'});await settle();
    if(!native)assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute('data-design-variable-edit')),ids.remoteColor);
    assert.deepEqual(await records(),readonlyBefore);assert.equal(await count(),readonlyCount);checks.push('Provider definition inspection and dialog close preserve complete records/history; React controls expose readonly capability');
    await close();await page.locator(`#editor-sidebar-pages-root button[data-page-id="${fixture.pages[1].id}"]`).click();await settle();await open();await capture('variables-manager-other-page');await close();await page.locator(`#editor-sidebar-pages-root button[data-page-id="${fixture.pages[0].id}"]`).click();await settle();assert.deepEqual(await records(),saved);
    checks.push('Manager close/Page navigation does not mutate definitions or consumer records');
  }catch(error){failure=`[${phase}] ${String(error.stack||error).slice(0,4000)}`;throw error;}
  finally{await emitArtifact('variables-manager-evidence.json',JSON.stringify({native,evidence,failure:failure||null},null,2)+'\n');}
}
