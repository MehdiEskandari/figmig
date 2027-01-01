import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createVariablesManagerFixture,VARIABLE_MANAGER_IDS as ids} from './editor-react-variables-manager.mjs';
import {mergePersistedLocalVariableDefinitionState,defaultVariableModeValueDefinition} from '../apps/viewer_app/data/variable-lifecycle.js';
import {expandPersistedNodeRecord} from '../apps/viewer_app/viewer-app/persisted-node-delta.js';

export {createVariablesManagerFixture};
const modifier=process.platform==='darwin'?'Meta':'Control';
export async function checkVariablesManagerShell({page,checks,shot,emitArtifact}) {
  const url=new URL(page.url());assert.equal(url.hostname,'127.0.0.1');assert.equal(url.searchParams.get('manifest'),'/fixture.json');
  const fixture=await(await page.request.get(new URL('/fixture.json',url).href)).json();assert.equal(fixture.meta.migration_fixture,'editor-variables-manager-v1');
  const manager=page.getByRole('dialog',{name:'Local variables',exact:true}),child=page.getByRole('dialog',{name:'Edit variable',exact:true});
  const evidence=[],allocations=[];let phase='bootstrap',failure;
  const settle=async()=>{await page.waitForFunction(()=>document.body.classList.contains('viewer-ready')&&!document.getElementById('viewport')?.classList.contains('is-page-switch-settling'));
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));};
  const scene=()=>page.evaluate(name=>Object.keys(localStorage).filter(key=>key.startsWith('figma-viewer:local-scene:')).map(key=>{try{return JSON.parse(localStorage.getItem(key));}catch{return null;}})
    .filter(value=>value?.fileName===name).sort((a,b)=>b.updatedAt-a.updatedAt)[0]||null,fixture.sourceFile);
  const records=async()=>{const saved=await scene(),documents=new Map(fixture.nodes.map(node=>[node.id,structuredClone(node)]));
    for(const id of saved?.documentState?.removedNodeIds||[])documents.delete(id);
    for(const node of saved?.documentState?.addedNodes||[])documents.set(node.id,node);
    for(const node of saved?.documentState?.updatedNodes||[])documents.set(node.id,expandPersistedNodeRecord(node,documents.get(node.id)));
    return {documents:[...documents],locals:saved?.localObjects||fixture.figmigEditorState.localObjects,
      definitions:mergePersistedLocalVariableDefinitionState({collections:fixture.variableCollections,variables:fixture.variables},saved?.variableState||{})};};
  const count=async()=>((await scene())?.historyState?.undo||[]).length;
  const eventually=async(read,predicate,label)=>{let value;for(let i=0;i<50;i++){value=await read();if(predicate(value))return value;await page.waitForTimeout(50);}assert.fail(`${label}: ${JSON.stringify(value)}`);};
  const capture=async name=>{phase=name;await settle();const ready=await page.evaluate(async()=>{const revealed=await window.FigmaViewerApp.waitForDocumentRevealReady(15000,{requireIdle:true}),result=await window.FigmaViewerApp.waitForInitialRenderSettled({timeoutMs:15000,progressiveAssets:false});
    return{revealed,ready:result.ready,fontReady:result.fontReady,rasterReady:result.rasterReady,timedOut:result.timedOut===true,
      engines:['scene-gpu-layer','scene-gpu-overlay-layer'].map(id=>document.getElementById(id)?.getAttribute('data-engine-runtime'))};});
    assert.deepEqual(ready,{revealed:true,ready:true,fontReady:true,rasterReady:true,timedOut:false,engines:['wasm','wasm']});
    evidence.push({name,records:await records(),history:(await scene())?.historyState||null,runtime:await page.evaluate(()=>window.FigmaViewerRuntime.getStateSnapshot()),ready});await shot(name);};
  const open=async()=>{if(!await manager.isVisible())await page.getByRole('button',{name:'Variables',exact:true}).click();await manager.waitFor();await settle();};
  const close=async()=>{if(await manager.isVisible())await manager.getByRole('button',{name:'Close variables',exact:true}).click();await manager.waitFor({state:'hidden'});};
  const choose=async(id=ids.collection)=>{await open();await manager.locator(`[data-design-variable-collection="${id}"]`).click();await settle();};
  const undo=async(direction)=>{await close();await page.locator('.viewer-canvas-focus-target[role="application"]').focus();await page.keyboard.press(`${modifier}+${direction==='redo'?'Shift+':''}z`);await settle();};
  const apply=async(name,action,expect)=>{
    phase=name;const before=await records(),start=await count();await action(before);await eventually(count,value=>value===start+1,`${name} owns one history entry`);await settle();
    const after=await records();expect(before,after);await capture(name);await undo('undo');assert.deepEqual(await records(),before,`${name} full Undo`);await capture(`${name}-undo`);
    await undo('redo');assert.deepEqual(await records(),after,`${name} full Redo`);await capture(`${name}-redo`);checks.push(`${name}: complete native records, one Undo/Redo and persistence`);return after;
  };
  const modeMenu=async modeId=>{await choose();await manager.locator(`[data-design-variables-mode-header="${modeId}"]`).click({button:'right'});await manager.getByRole('menu',{name:'Mode actions',exact:true}).waitFor();};
  const variableMenu=async id=>{await choose();await manager.locator(`[data-design-variable-row="${id}"]`).click({button:'right'});await manager.getByRole('menu',{name:'Variable actions',exact:true}).waitFor();};
  const collectionMenu=async()=>{await manager.locator('[data-design-variables-menu-toggle="collection-actions"]').click();};
  const added=(before,after,kind)=>{const previous=new Set(before.definitions[kind].map(record=>record.id)),records=after.definitions[kind].filter(record=>!previous.has(record.id));
    assert.equal(records.length,1);allocations.push({kind,id:records[0].id,name:records[0].name});return records[0];};
  const footprint=(before,after,definitions)=>assert.deepEqual(after,{...before,definitions});
  const addedMode=(before,after)=>{const previous=before.definitions.collections.find(record=>record.id===ids.collection),next=after.definitions.collections.find(record=>record.id===ids.collection),mode=next.modes.find(mode=>!previous.modes.some(old=>old.id===mode.id));
    assert.ok(mode);allocations.push({kind:'mode',id:mode.id,name:mode.name});return mode;};
  try {
    // The shared bootstrap deliberately disables local persistence. Native
    // Undo/Redo and reload acceptance must use its supported enabled route.
    url.searchParams.delete('restore-local-scene');url.hash=`page=${encodeURIComponent(fixture.pages[0].id)}`;await page.goto(url.href);await settle();
    await choose();assert.equal(await manager.locator('[data-design-variable-row]').count(),8);assert.equal(await page.locator('[data-variables-manager-owner="react"]').count(),1);
    let before=await records(),history=await count();await manager.getByRole('button',{name:'Minimize variables view',exact:true}).click();await capture('variables-shell-compact');
    await manager.getByRole('button',{name:'Hide variable groups',exact:true}).click();assert.equal(await manager.getByRole('navigation',{name:'Variables navigation'}).isVisible(),false);
    await manager.getByRole('button',{name:'Show variable groups',exact:true}).click();await manager.locator('[data-design-variables-group="Metrics"]').click();assert.equal(await manager.locator('[data-design-variable-row]').count(),3);
    await manager.locator('[data-design-variables-group=""]').click();await manager.getByRole('button',{name:'Filter variables: All types',exact:true}).click();await manager.getByRole('menuitemradio',{name:'Color',exact:true}).click();
    assert.equal(await manager.locator('[data-design-variable-row]').count(),1);await manager.getByRole('button',{name:'Filter variables: Color',exact:true}).click();await page.keyboard.press('Home');await page.keyboard.press('Enter');
    assert.equal(await manager.locator('[data-design-variable-row]').count(),8);await manager.getByRole('button',{name:'Collections options',exact:true}).click();await page.keyboard.press('End');await page.keyboard.press('Enter');
    const names=await manager.locator('[data-design-variable-collection] .design-variables-collection-name').allTextContents();assert.deepEqual(names,[...names].sort((a,b)=>a.localeCompare(b,undefined,{sensitivity:'base',numeric:true})));
    assert.deepEqual(await records(),before);assert.equal(await count(),history);checks.push('Compact/expanded, sidebar, groups, type filter and keyboard sort are UI-only');
    const resize=manager.getByRole('separator',{name:'Resize Light column',exact:true}),rect=await resize.boundingBox();assert.ok(rect);const width=Number(await resize.getAttribute('aria-valuenow'));
    const resizeHits=await resize.evaluate(element=>{const rect=element.getBoundingClientRect(),describe=target=>({tag:target?.tagName,classes:target?.className,mode:target?.getAttribute('data-design-variables-mode-header'),separator:target?.getAttribute('data-design-variables-mode-resize')});
      return {rect:{x:rect.x,y:rect.y,width:rect.width,height:rect.height},style:{zIndex:getComputedStyle(element).zIndex,pointerEvents:getComputedStyle(element).pointerEvents},
        hits:[-3,0,3].map(offset=>({offset,owners:document.elementsFromPoint(rect.x+rect.width/2+offset,rect.y+rect.height/2).slice(0,6).map(describe)}))};});
    await emitArtifact('variables-shell-resize-hits.json',JSON.stringify(resizeHits,null,2)+'\n');
    await page.mouse.move(rect.x+rect.width/2,rect.y+rect.height/2);await page.mouse.down();await page.mouse.move(rect.x+rect.width/2+80,rect.y+rect.height/2);await page.mouse.up();
    assert.equal(Number(await resize.getAttribute('aria-valuenow')),width+80);await resize.focus();await resize.press('Home');assert.equal(Number(await resize.getAttribute('aria-valuenow')),160);
    await resize.press('End');assert.equal(Number(await resize.getAttribute('aria-valuenow')),520);assert.deepEqual(await records(),before);assert.equal(await count(),history);await capture('variables-shell-resize');checks.push('Mounted pointer and keyboard column resizing changes no native records/history');
    await apply('variables-shell-drag-mode',async()=>{await choose();const target=manager.locator(`[data-design-variables-mode-header="${ids.dark}"]`),box=await target.boundingBox();assert.ok(box);
      await manager.locator(`[data-design-variables-mode-header="${ids.light}"]`).dragTo(target,{targetPosition:{x:box.width-12,y:box.height/2}});},(before,after)=>{
      const expected=structuredClone(before.definitions);expected.collections[0].modes.reverse();expected.collections[0].defaultModeId=ids.dark;
      expected.variables=expected.variables.map(record=>record.collectionId===ids.collection?{...record,values:[...record.values].reverse()}:record);footprint(before,after,expected);
    });
    await apply('variables-shell-default-mode',async()=>{await modeMenu(ids.light);await manager.getByRole('menuitem',{name:'Set as default',exact:true}).click();},(before,after)=>{
      const expected=structuredClone(before.definitions);expected.collections[0].modes.reverse();expected.collections[0].defaultModeId=ids.light;
      expected.variables=expected.variables.map(record=>record.collectionId===ids.collection?{...record,values:[...record.values].reverse()}:record);footprint(before,after,expected);
    });
    await apply('variables-shell-rename-collection',async()=>{await choose();await collectionMenu();await manager.getByRole('menuitem',{name:'Rename collection',exact:true}).click();
      const input=manager.getByRole('textbox',{name:'Collection name',exact:true});await input.fill('Renamed tokens');await input.press('Enter');},(before,after)=>{const expected=structuredClone(before.definitions);expected.collections[0].name='Renamed tokens';footprint(before,after,expected);});
    for(const type of ['Color','Number','String','Boolean','Timing','Easing'])await apply(`variables-shell-create-${type.toLowerCase()}`,async()=>{await choose();await manager.getByRole('button',{name:'Create variable button',exact:true}).click();
      await manager.getByRole('menuitem',{name:type,exact:true}).click();await child.waitFor();},(before,after)=>{
      const variable=added(before,after,'variables'),resolvedType=type==='Number'?'FLOAT':type.toUpperCase(),collection=before.definitions.collections[0];
      assert.deepEqual(variable,{id:variable.id,name:type,collectionId:ids.collection,resolvedType,values:collection.modes.map(mode=>({modeId:mode.id,value:defaultVariableModeValueDefinition(resolvedType)})),isPublishable:true});
      footprint(before,after,{...before.definitions,variables:[...before.definitions.variables,variable]});
    });
    await apply('variables-shell-create-collection',async()=>{await choose();await manager.getByRole('button',{name:'Create collection',exact:true}).click();const input=manager.getByRole('textbox',{name:'Collection name',exact:true});
      await input.fill('Named collection');await input.press('Enter');},(before,after)=>{const collection=added(before,after,'collections');assert.equal(collection.name,'Named collection');assert.equal(collection.modes.length,1);
      allocations.push({kind:'mode',id:collection.modes[0].id,name:collection.modes[0].name});assert.deepEqual(collection,{id:collection.id,name:'Named collection',modes:[{id:collection.modes[0].id,name:'Mode 1'}],defaultModeId:collection.modes[0].id});
      footprint(before,after,{...before.definitions,collections:[...before.definitions.collections,collection]});});
    await apply('variables-shell-delete-collection',async previous=>{await choose(previous.definitions.collections.find(record=>record.name==='Named collection').id);await collectionMenu();await manager.getByRole('menuitem',{name:'Delete collection',exact:true}).click();},(before,after)=>{
      const id=before.definitions.collections.find(record=>record.name==='Named collection').id;footprint(before,after,{...before.definitions,collections:before.definitions.collections.filter(record=>record.id!==id)});
    });
    await apply('variables-shell-create-mode',async()=>{await choose();await manager.getByRole('button',{name:'New variable mode',exact:true}).click();await manager.getByRole('textbox',{name:'Mode name',exact:true}).press('Escape');},(before,after)=>{
      const mode=addedMode(before,after);assert.equal(mode.name,'Mode 3');const expected=structuredClone(before.definitions);expected.collections[0].modes.push(mode);
      expected.variables=expected.variables.map(record=>record.collectionId===ids.collection?{...record,values:[...record.values,{...structuredClone(record.values[0]),modeId:mode.id}]}:record);footprint(before,after,expected);
    });
    await apply('variables-shell-rename-mode',async previous=>{const id=previous.definitions.collections[0].modes.at(-1).id;await modeMenu(id);await manager.getByRole('menuitem',{name:'Rename mode',exact:true}).click();
      const input=manager.getByRole('textbox',{name:'Mode name',exact:true});await input.fill('Night');await input.press('Enter');},(before,after)=>{const expected=structuredClone(before.definitions);expected.collections[0].modes.at(-1).name='Night';footprint(before,after,expected);});
    await apply('variables-shell-duplicate-mode',async()=>{await modeMenu(ids.dark);await manager.getByRole('menuitem',{name:'Duplicate mode',exact:true}).click();await manager.getByRole('textbox',{name:'Mode name',exact:true}).press('Escape');},(before,after)=>{
      const mode=addedMode(before,after);assert.equal(mode.name,'Dark copy');const expected=structuredClone(before.definitions);expected.collections[0].modes.push(mode);
      expected.variables=expected.variables.map(record=>record.collectionId===ids.collection?{...record,values:[...record.values,{...structuredClone(record.values.find(entry=>entry.modeId===ids.dark)),modeId:mode.id}]}:record);footprint(before,after,expected);
    });
    await choose();before=await records();history=await count();await collectionMenu();let downloadEvent=page.waitForEvent('download');await manager.getByRole('menuitem',{name:'Export modes',exact:true}).click();
    let download=await downloadEvent,payload=JSON.parse(await readFile(await download.path(),'utf8'));assert.deepEqual(payload,{version:1,collection:{collections:[before.definitions.collections[0]],variables:before.definitions.variables.filter(record=>record.collectionId===ids.collection)}});
    await emitArtifact('variables-shell-collection-export.json',JSON.stringify(payload,null,2)+'\n');await modeMenu(ids.light);downloadEvent=page.waitForEvent('download');await manager.getByRole('menuitem',{name:'Export mode',exact:true}).click();
    download=await downloadEvent;payload=JSON.parse(await readFile(await download.path(),'utf8'));assert.equal(payload.kind,'figmig-variable-mode');assert.equal(payload.mode.id,ids.light);assert.equal(payload.values.length,before.definitions.variables.filter(record=>record.collectionId===ids.collection).length);
    assert.deepEqual(await records(),before);assert.equal(await count(),history);await emitArtifact('variables-shell-mode-export.json',JSON.stringify(payload,null,2)+'\n');checks.push('Real collection and mode downloads preserve the native complete JSON contract without writes');
    payload.values.find(value=>value.variableId===ids.number).value={numberValue:777};payload.mode.name='Round trip';
    await apply('variables-shell-import-mode',async()=>{await modeMenu(ids.light);const chooser=page.waitForEvent('filechooser');await manager.getByRole('menuitem',{name:'Import mode',exact:true}).click();
      await(await chooser).setFiles({name:'mode.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(payload))});},(before,after)=>{
      const mode=addedMode(before,after);assert.equal(mode.name,'Round trip import');const expected=structuredClone(before.definitions);expected.collections[0].modes.push(mode);
      expected.variables=expected.variables.map(record=>record.collectionId===ids.collection?{...record,values:[...record.values,{...structuredClone(record.values.find(entry=>entry.modeId===ids.light)),modeId:mode.id,
        value:structuredClone(payload.values.find(value=>value.variableId===record.id).value)}]}:record);footprint(before,after,expected);
    });
    await apply('variables-shell-delete-mode',async previous=>{await modeMenu(previous.definitions.collections[0].modes.at(-1).id);await manager.getByRole('menuitem',{name:'Delete mode',exact:true}).click();},(before,after)=>{
      const expected=structuredClone(before.definitions),id=expected.collections[0].modes.pop().id;expected.variables=expected.variables.map(record=>record.collectionId===ids.collection?{...record,values:record.values.filter(entry=>entry.modeId!==id)}:record);footprint(before,after,expected);
    });
    await variableMenu(ids.number);before=await records();history=await count();await manager.getByRole('menuitem',{name:'Copy',exact:true}).click();assert.deepEqual(await records(),before);assert.equal(await count(),history);
    for(const [label,action]of [['paste','Paste'],['duplicate','Duplicate variable']])await apply(`variables-shell-${label}`,async()=>{await variableMenu(ids.number);await manager.getByRole('menuitem',{name:action,exact:true}).click();await child.waitFor();},(before,after)=>{
      const variable=added(before,after,'variables'),source=before.definitions.variables.find(record=>record.id===ids.number);assert.equal(variable.collectionId,source.collectionId);assert.equal(variable.resolvedType,source.resolvedType);
      assert.deepEqual(variable.values,source.values);assert.equal(variable.description,source.description);assert.deepEqual(variable.scopes,source.scopes);
      footprint(before,after,{...before.definitions,variables:[...before.definitions.variables,variable]});
    });
    await apply('variables-shell-group',async()=>{await variableMenu(ids.other);await manager.getByRole('menuitem',{name:'New group with selection',exact:true}).click();},(before,after)=>{
      const expected=structuredClone(before.definitions);expected.variables.find(record=>record.id===ids.other).name='Group/Alternative';footprint(before,after,expected);
    });
    await apply('variables-shell-delete-variable',async previous=>{const id=previous.definitions.variables.at(-1).id;await variableMenu(id);await manager.getByRole('menuitem',{name:'Delete variable',exact:true}).click();},(before,after)=>{
      const id=before.definitions.variables.at(-1).id;footprint(before,after,{...before.definitions,variables:before.definitions.variables.filter(record=>record.id!==id)});
    });
    const final=await records();await close();await page.reload();await settle();assert.deepEqual(await records(),final);await choose();await capture('variables-shell-reload');checks.push('All completed manager mutations survive a real document reload');
    await manager.getByRole('button',{name:'Collections options',exact:true}).click();await manager.getByRole('menuitemcheckbox',{name:'All collections',exact:true}).click();await choose(ids.remote);
    assert.equal(await manager.getByRole('button',{name:'New variable mode',exact:true}).isDisabled(),true);await manager.locator('[data-design-variable-row]').click({button:'right'});
    for(const name of ['New group with selection','Duplicate variable','Delete variable'])assert.equal(await manager.getByRole('menuitem',{name,exact:true}).isDisabled(),true);
    await page.keyboard.press('Escape');await close();
    await eventually(()=>page.getByRole('button',{name:'Variables',exact:true}).evaluate(element=>document.activeElement===element),value=>value===true,'Native Close restores actual rail focus after its guarded animation frame');
    assert.deepEqual(await records(),final);checks.push('Remote menus expose readonly actions and Close returns actual rail focus without writes');
  }catch(error){failure={phase,message:error.message};await shot('variables-shell-failure').catch(()=>{});throw error;}
  finally{await emitArtifact('variables-shell-records.json',JSON.stringify({evidence,allocations,failure},null,2)+'\n');}
}
