import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';
import {TYPOGRAPHY_FIXTURE_NAME} from './editor-react-inspector-typography.mjs';
import {expandPersistedNodeRecord} from '../apps/viewer_app/viewer-app/persisted-node-delta.js';
import {normalizeVariableDefinitionState,mergePersistedLocalVariableDefinitionState} from '../apps/viewer_app/data/variable-lifecycle.js';

/** Mounted form controls plus real native records, history and cold reload. */
export async function checkVariableBindingCreation({page,checks,shot,emitArtifact}) {
  const url=new URL(page.url());assert.equal(url.pathname,'/design/');assert.equal(url.searchParams.get('manifest'),'/fixture.json');
  assert.equal(url.searchParams.get('audit'),'1');
  for(const key of ['doc','branch-id','version-id','share','prototype-flow-session','prototype-player'])assert.equal(url.searchParams.has(key),false);
  const fixture=await (await page.request.get(new URL('/fixture.json',url).href)).json(),evidence=[];
  const settle=async()=>{await page.locator('#viewer-loading-skeleton').waitFor({state:'hidden'});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));};
  // The parent runner intentionally starts with all local persistence disabled.
  // Rebootstrap this isolated fixture with its actual persistence contract before
  // asserting native records, history, or cold reload (as Typography does).
  await page.goto(new URL('/fixture.json',url).href);
  await page.evaluate(()=>{localStorage.clear();sessionStorage.clear();});
  url.searchParams.delete('restore-local-scene');url.hash='page=page-1';
  await page.goto(url.href);await settle();
  const persisted=()=>page.evaluate(name=>[localStorage,sessionStorage].flatMap(store=>Object.keys(store).filter(key=>key.startsWith('figma-viewer:local-scene:'))
    .map(key=>{try{return JSON.parse(store.getItem(key));}catch{return null;}})).filter(value=>value?.fileName===name).sort((a,b)=>b.updatedAt-a.updatedAt)[0]||null,TYPOGRAPHY_FIXTURE_NAME);
  const footprint=async()=>{
    const scene=await persisted(),records=new Map(fixture.nodes.map(node=>[node.id,structuredClone(node)]));
    for(const node of scene?.documentState?.updatedNodes||[])records.set(node.id,expandPersistedNodeRecord(node,records.get(node.id)));
    for(const node of scene?.documentState?.addedNodes||[])records.set(node.id,node);
    for(const id of scene?.documentState?.removedNodeIds||[])records.delete(id);
    for(const local of scene?.localObjects??fixture.figmigEditorState.localObjects)records.set(`layer-local:${local.id}`,local);
    const imported=normalizeVariableDefinitionState({collections:fixture.variableCollections,variables:fixture.variables});
    return {records:[...records],variables:scene?.variableState?mergePersistedLocalVariableDefinitionState(imported,scene.variableState):imported,
      persistedVariableState:scene?.variableState||null,history:scene?.historyState||{undo:[],redo:[]}};
  };
  const capture=async name=>{await settle();const ready=await page.evaluate(async()=>{
    await document.fonts.ready;
    const revealed=await window.FigmaViewerApp.waitForDocumentRevealReady(15000,{requireIdle:true});
    const settled=await window.FigmaViewerApp.waitForInitialRenderSettled({timeoutMs:15000,progressiveAssets:false});
    return {revealed,ready:settled.ready,rasterReady:settled.rasterReady,fontReady:settled.fontReady,
      engines:['scene-gpu-layer','scene-gpu-overlay-layer'].map(id=>document.getElementById(id)?.getAttribute('data-engine-runtime'))};});
    assert.equal(ready.revealed&&ready.ready&&ready.rasterReady&&ready.fontReady,true);assert.deepEqual(ready.engines,['wasm','wasm']);evidence.push({name,...await footprint(),ready});await shot(name);};
  const until=async(read,accept,label)=>{let value;const end=Date.now()+15000;do{value=await read();if(accept(value))return value;await page.waitForTimeout(50);}while(Date.now()<end);await emitArtifact('binding-create-terminal-failure.json',JSON.stringify({label,observed:value,raw:await persisted()},null,2));assert.fail(label);};
  const select=async id=>{await page.locator(`#sidebar-panel .layer-row[data-node-id="${id}"] .layer-name`).click();await settle();};
  const root=page.locator('[data-inspector-typography-root]'),menu=page.locator('[data-inspector-typography-variable-menu="fontSize"]'),dialog=page.getByRole('dialog',{name:'Variable',exact:true});
  const name=dialog.getByRole('textbox',{name:'Name',exact:true}),value=dialog.getByRole('textbox',{name:'Value',exact:true}),collection=dialog.getByRole('combobox',{name:'Collection',exact:true});
  const open=async()=>{await select('typography-a');const trigger=root.locator('[data-design-menu-trigger="typography-fontSize-variable"]');
    await trigger.locator('..').hover();const nativeNew=page.locator('#design-flyout-root [aria-label="New variable"]');
    if(!await menu.isVisible()&&!await nativeNew.isVisible())await trigger.click();await page.getByRole('button',{name:'New variable',exact:true}).click();await dialog.waitFor();await settle();
    assert.equal(await page.locator('[data-variable-binding-creation-owner="react"]').count(),1);};
  const history=async redo=>{await page.locator('.viewer-canvas-focus-target[role="application"]').focus();
    await page.keyboard.press(`${process.platform==='darwin'?'Meta':'Control'}+${redo?'Shift+':''}z`);await settle();};
  await open();const before=await footprint();assert.equal(await name.evaluate(element=>element===document.activeElement),true);
  await capture('binding-create-initial');await name.fill('');assert.equal(await dialog.getByRole('button',{name:'Create variable',exact:true}).isDisabled(),true);
  await page.keyboard.press('Tab');assert.equal(await value.evaluate(element=>element===document.activeElement),true);
  await page.keyboard.press('Tab');assert.equal(await dialog.getByRole('button',{name:'Close',exact:true}).evaluate(element=>element===document.activeElement),true);
  await page.keyboard.press('Tab');assert.equal(await collection.evaluate(element=>element===document.activeElement),true);
  checks.push('Mounted React form focuses/selects Name and cyclic Tab skips its disabled Create control');
  await collection.press('ArrowDown');const options=dialog.getByRole('listbox',{name:'Collection options'});await options.waitFor();
  await page.keyboard.press('End');assert.equal(await options.getByRole('option').last().evaluate(element=>element===document.activeElement),true);
  await capture('binding-create-collections');await page.keyboard.press('Enter');assert.equal(await options.count(),0);assert.equal(await collection.innerText(),'Typography tokens');
  await collection.press('ArrowUp');await options.waitFor();await page.keyboard.press('Escape');assert.equal(await dialog.count(),1);
  assert.equal(await collection.evaluate(element=>element===document.activeElement),true);
  checks.push('Real Collection combobox/listbox supports roving End, direct Enter selection and nested Escape with retained dialog/focus');
  await name.fill('Type / Size large');await dialog.getByRole('button',{name:'Create variable',exact:true}).click();await settle();
  assert.equal(await dialog.count(),1);assert.deepEqual((await footprint()).records,before.records);assert.deepEqual((await footprint()).variables,before.variables);
  assert.equal((await footprint()).history.undo.length,before.history.undo.length);await capture('binding-create-duplicate');
  await name.fill('Composition draft');await name.dispatchEvent('compositionstart',{data:'作'});
  assert.equal(await dialog.getByRole('button',{name:'Create variable',exact:true}).isDisabled(),true);
  await name.press('Escape');assert.equal(await dialog.count(),1);await name.dispatchEvent('compositionend',{data:'作'});
  await dialog.getByRole('button',{name:'Close',exact:true}).click();await settle();assert.equal(await dialog.count(),0);
  const returnedFocus=await page.getByRole('button',{name:'New variable',exact:true}).evaluate(element=>({focused:element===document.activeElement,
    role:element.getAttribute('role'),connected:element.isConnected,activeTag:document.activeElement?.tagName,activeMarkup:document.activeElement?.outerHTML?.slice(0,900),targetMarkup:element.outerHTML}));
  await emitArtifact('binding-create-returned-focus.json',JSON.stringify(returnedFocus,null,2));assert.equal(returnedFocus.focused,true);
  if(process.env.FIGMIG_EDITOR_BINDING_FOCUS_ONLY==='1'){checks.push('Actual retained native parent receives focus after child Cancel');return;}
  assert.deepEqual((await footprint()).records,before.records);assert.deepEqual((await footprint()).variables,before.variables);
  assert.equal((await footprint()).history.undo.length,before.history.undo.length);
  checks.push('Duplicate-name Create, mounted composition lifecycle and Cancel leave complete native records/definitions/history intact');
  await open();await name.fill('Stale selected target');await select('typography-b');assert.equal(await dialog.count(),0);
  assert.deepEqual((await footprint()).variables,before.variables);await capture('binding-create-selection-retired');
  checks.push('Selecting another actual layer retires the child form without creating a definition');
  await open();await name.fill('Binding form accepted');await value.fill('40');await capture('binding-create-accepted-draft');
  await dialog.getByRole('button',{name:'Create variable',exact:true}).click();await settle();
  await emitArtifact('binding-create-after-create.json',JSON.stringify({raw:await persisted(),observed:await footprint()},null,2));
  const after=await until(footprint,result=>result.variables.variables.some(record=>record.name==='Binding form accepted'),'Created variable must persist');
  const created=after.variables.variables.find(record=>record.name==='Binding form accepted'),target=new Map(after.records).get('typography-a');
  assert.equal(created.collectionId,'typography-styles');assert.equal(created.resolvedType,'FLOAT');assert.deepEqual(created.scopes,['FONT_SIZE']);
  assert.ok(created.values.length&&created.values.every(entry=>entry.value.numberValue===40));assert.equal(target.fontSize,40);
  assert.ok(target.variableBindings.some(binding=>binding.field==='FONT_SIZE'&&binding.value.aliasId===created.id));
  for(const [id,record] of before.records)if(id!=='typography-a')assert.deepEqual(new Map(after.records).get(id),record,id);
  assert.equal(after.history.undo.length,before.history.undo.length+2);await capture('binding-create-bound');
  await history(false);await until(footprint,result=>isDeepStrictEqual(result.records,before.records),'First Undo unbinds exact records');
  assert.deepEqual((await footprint()).variables,after.variables);await capture('binding-create-undo-binding');
  await history(false);await until(footprint,result=>isDeepStrictEqual(result.variables,before.variables),'Second Undo removes exact definition');await capture('binding-create-undo-definition');
  await history(true);assert.deepEqual((await footprint()).variables,after.variables);assert.deepEqual((await footprint()).records,before.records);
  await history(true);await until(footprint,result=>isDeepStrictEqual(result.records,after.records),'Second Redo restores full bound records');await capture('binding-create-redo');
  checks.push('Actual Create/bind retains unrelated records and two native Undo/Redo stages with the same allocated ID and complete mode values');
  await page.reload();await settle();await select('typography-a');
  await until(footprint,result=>isDeepStrictEqual(result.records,after.records)&&isDeepStrictEqual(result.variables,after.variables),'Cold reload restores binding and definitions');
  await capture('binding-create-reload');checks.push('Cold reload restores the full created definition, selected text binding and both WASM render owners');
  await emitArtifact('binding-create-records.json',JSON.stringify(evidence,null,2));
  await emitArtifact('binding-create-generated-identity.json',JSON.stringify({id:created.id,name:created.name,collectionId:created.collectionId,type:created.resolvedType},null,2));
}
