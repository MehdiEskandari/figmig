import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';
import {expandPersistedNodeRecord} from '../apps/viewer_app/viewer-app/persisted-node-delta.js';
import {createLocalObjectRecordUtils} from '../apps/viewer_app/viewer-app/local-object-record-utils.js';
import {checkSelectionColorsDefinitions} from './editor-react-selection-colors-definitions.mjs';
import {checkSelectionColorsAdvanced} from './editor-react-selection-colors-advanced.mjs';

export const SELECTION_COLORS_FIXTURE_NAME='Selection Colors migration fixture';
export function createSelectionColorsFixture() {
  const solid=(color,extra={})=>({type:'SOLID',color,opacity:1,visible:true,blendMode:'NORMAL',...extra});
  const transform=(x,y)=>({m00:1,m01:0,m02:x,m10:0,m11:1,m12:y});
  const node=(id,x,y,width,height,extra={})=>({id,name:id,parentId:'palette-frame',pageId:'palette-page',type:'RECTANGLE',kind:'RECTANGLE',
    x,y,width,height,localWidth:width,localHeight:height,localTransform:transform(x-40,y-40),absoluteTransform:transform(x,y),
    visible:true,locked:false,opacity:1,childCount:0,strokes:[],strokeWeight:2,fills:[],privatePaletteNode:{id,keep:['geometry','paint','binding']},...extra});
  const gradient={type:'GRADIENT_LINEAR',opacity:.8,visible:true,blendMode:'NORMAL',gradientTransform:transform(0,0),
    gradientStops:[{position:0,color:'#112233'},{position:1,color:'rgba(221,235,245,.75)'}],privateGradient:{keep:true}};
  const style={id:'palette-style',name:'Palette / Stack',styleType:'FILL',type:'STYLE',kind:'STYLE',
    fills:[solid('#336699',{privateStylePaint:1}),solid('#EEAA44',{opacity:.35,privateStylePaint:2})],
    isPublishable:true,visible:true,privatePaletteStyle:{keep:true}};
  const nodes=[node('palette-frame',40,40,500,520,{parentId:'palette-page',type:'FRAME',kind:'FRAME',
    localTransform:transform(40,40),fills:[solid('#353B48')],childCount:6,clipsContent:false}),
    node('palette-a',70,70,120,80,{variableModeBySet:[{setId:'palette-colors',modeId:'palette-night'}],fills:[solid('#FF3366',{privatePaint:{owner:'a',keep:true}})],
      strokes:[solid('#FF3366',{privatePaint:{owner:'a-stroke',keep:true}})]}),
    node('palette-b',230,70,100,100,{variableModeBySet:[{setId:'palette-colors',modeId:'palette-day'}],fills:[solid('#FF3366',{privatePaint:{owner:'b',keep:true}})]}),
    node('palette-gradient',70,210,260,80,{fills:[gradient]}),
    node('palette-variable',70,330,120,70,{fills:[solid('#51C4AD',{colorVariableId:'palette-tint',privatePaint:{owner:'variable',keep:true}})]}),
    node('palette-styled',230,330,100,70,{fillStyleRef:{nodeId:style.id},fillStyleName:style.name,fills:structuredClone(style.fills)}),
    node('palette-locked',370,70,90,70,{locked:true,fills:[solid('#777777')]}),style];
  const page={id:'palette-page',name:'Palette',topLevelIds:['palette-frame'],nodeCount:nodes.length-1,bounds:{x:0,y:0,w:760,h:660},
    variableModeBySet:[{setId:'palette-colors',modeId:'palette-day'}]};
  const local={id:'palette-local',pageId:page.id,parentId:null,kind:'rectangle',type:'RECTANGLE',label:'Local palette',x:590,y:80,width:100,height:90,
    visible:true,locked:false,opacity:1,rotation:0,fills:[solid('#FF3366',{privatePaint:{owner:'local',keep:true}}),
      solid('#7788AA',{opacity:.2,privatePaint:{owner:'local-peer',keep:true}})],strokes:[],
    privatePaletteLocal:{keep:['transform','source','history']}};
  const records=createLocalObjectRecordUtils({state:{localObjects:[local]},pageById:new Map([[page.id,page]]),currentPage:()=>page,
    sanitizeLocalObjectParentId:()=>null,worldRectForItem:item=>item,currentPageBackgroundColor:()=> '#F5F5F5',
    rgbaParts:()=>({r:245,g:245,b:245,a:1})});
  return {schemaVersion:1,sourceFile:SELECTION_COLORS_FIXTURE_NAME,meta:{file_name:SELECTION_COLORS_FIXTURE_NAME,migration_fixture:'selection-colors-core-v1'},
    pages:[page],nodes,tree:null,imageMap:{},fontFaceCss:'',installedFontFamilies:['Arial'],embeddedFontFamilies:[],
    variableCollections:[{id:'palette-colors',name:'Palette tokens',defaultModeId:'palette-day',modes:[{id:'palette-day',name:'Day'},{id:'palette-night',name:'Night'}]}],
    variables:[{id:'palette-tint',name:'Palette / Tint',collectionId:'palette-colors',resolvedType:'COLOR',scopes:['ALL_FILLS','STROKE'],
      values:[{modeId:'palette-day',value:{color:'#51C4AD'}},{modeId:'palette-night',value:{color:'#337755'}}],privateVariable:{keep:true}}],
    figmigEditorState:{version:4,updatedAt:1,fileName:SELECTION_COLORS_FIXTURE_NAME,comments:[],rulerGuides:[],documentState:null,pageState:null,
      pendingRealtimeMutations:[],pendingRealtimeNodeIds:[],localObjects:records.normalizeLocalObjectsCollection([local])}};
}

/** Before/source/release workflow using real UI, persisted full records and
 * native reveal gates. This initial matrix leaves advanced picker/definitions,
 * instance/virtual/budget and lifecycle permutations explicit future work. */
export async function checkSelectionColors({page,checks,shot,emitArtifact}) {
  const url=new URL(page.url());assert.equal(url.pathname,'/design/');assert.equal(url.searchParams.get('manifest'),'/fixture.json');
  assert.equal(url.searchParams.get('audit'),'1');
  for(const key of ['doc','share','branch-id','version-id','prototype-flow-session','prototype-player'])assert.equal(url.searchParams.has(key),false);
  const fixture=await (await page.request.get(new URL('/fixture.json',url).href)).json();assert.equal(fixture.sourceFile,SELECTION_COLORS_FIXTURE_NAME);
  const evidence=[],readiness=[];
  const settle=async()=>{await page.locator('#viewer-loading-skeleton').waitFor({state:'hidden'});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));};
  await page.goto(new URL('/fixture.json',url).href);await page.evaluate(()=>{localStorage.clear();sessionStorage.clear();});
  url.searchParams.delete('restore-local-scene');url.hash='page=palette-page';await page.goto(url.href);await settle();
  const scene=()=>page.evaluate(name=>[localStorage,sessionStorage].flatMap(storage=>Object.keys(storage).filter(key=>key.startsWith('figma-viewer:local-scene:'))
    .map(key=>{try{return JSON.parse(storage.getItem(key));}catch{return null;}})).filter(value=>value?.fileName===name).sort((a,b)=>b.updatedAt-a.updatedAt)[0]||null,SELECTION_COLORS_FIXTURE_NAME);
  const records=async()=>{const persisted=await scene(),documents=new Map(fixture.nodes.map(node=>[node.id,structuredClone(node)]));
    for(const delta of persisted?.documentState?.updatedNodes||[])documents.set(delta.id,expandPersistedNodeRecord(delta,documents.get(delta.id)));
    for(const node of persisted?.documentState?.addedNodes||[])documents.set(node.id,node);
    for(const id of persisted?.documentState?.removedNodeIds||[])documents.delete(id);
    return {documents:[...documents],locals:persisted?.localObjects??fixture.figmigEditorState.localObjects};};
  const capture=async name=>{await settle();const ready=await page.evaluate(async()=>{await document.fonts.ready;
    const revealed=await window.FigmaViewerApp.waitForDocumentRevealReady(15000,{requireIdle:true});
    const result=await window.FigmaViewerApp.waitForInitialRenderSettled({timeoutMs:15000,progressiveAssets:false});
    return {revealed,ready:result.ready,rasterReady:result.rasterReady,fontReady:result.fontReady,engines:['scene-gpu-layer','scene-gpu-overlay-layer'].map(id=>document.getElementById(id)?.dataset.engineRuntime)};});
    assert.equal(ready.revealed&&ready.ready&&ready.rasterReady&&ready.fontReady,true,name);assert.deepEqual(ready.engines,['wasm','wasm']);
    readiness.push({name,...ready});const persisted=await scene();evidence.push({name,records:await records(),variables:persisted?.variableState||null,history:persisted?.historyState||null});await shot(name);
    await emitArtifact('palette-records.json',JSON.stringify(evidence,null,2));await emitArtifact('palette-readiness.json',JSON.stringify(readiness,null,2));};
  const until=async(read,accept,label)=>{let value;const end=Date.now()+15000;do{value=await read();if(accept(value))return value;await page.waitForTimeout(50);}while(Date.now()<end);
    await emitArtifact('palette-terminal-failure.json',JSON.stringify({label,value,scene:await scene()},null,2));assert.fail(label);};
  const select=async(id,modifiers=[])=>{await page.locator(`#sidebar-panel .layer-row[data-node-id="${id}"] .layer-name`).click({modifiers});await settle();};
  const root=page.locator('[data-design-section="selectionColors"]'),picker=page.getByRole('dialog',{name:'Color picker',exact:true});
  const expand=async()=>{await root.waitFor();if(await root.getAttribute('data-open')==='false')await root.locator('[data-section-id="selectionColors"]').click();};
  const history=async redo=>{await page.locator('.viewer-canvas-focus-target[role="application"]').focus();await page.keyboard.press(`${process.platform==='darwin'?'Meta':'Control'}+${redo?'Shift+':''}z`);await settle();};
  const colors=(map,id,collection='fills')=>new Map(map.documents).get(id)?.[collection]?.[0]?.color;
  async function roundTrip(name,run,accept){const before=await records();await run();await settle();const after=await until(records,value=>accept(value,before),`${name} persists`);await capture(name);
    await history(false);await until(records,value=>isDeepStrictEqual(value,before),`${name} Undo restores complete records`);await capture(`${name}-undo`);
    await history(true);await until(records,value=>isDeepStrictEqual(value,after),`${name} Redo restores complete records`);await capture(`${name}-redo`);
    await history(false);await until(records,value=>isDeepStrictEqual(value,before),`${name} cleanup restores exact records`);}
  await select('palette-frame');await expand();
  assert.equal(await root.count(),1);assert.equal(await root.getAttribute('data-inspector-selection-colors')==='react',process.env.FIGMIG_EDITOR_SELECTION_COLORS_NATIVE!=='1');
  await capture('palette-container');checks.push('Selected container exposes one palette with grouped descendant Fill/Stroke, gradient, Variable and complete Style stack rows');
  // Retain the actual displayed cohort identity. React controls update the
  // value attribute on each keystroke, so an authored-value selector cannot
  // remain the input's identity between fill() and its terminal key.
  const initialRed=root.locator('[data-selection-color-input="hex"][value="FF3366"]');
  const redIdentity=await initialRed.evaluate(input=>input.closest('[data-selection-color-key]')?.dataset.inspectorSelectionColorsRow||null);
  const escapedIdentity=redIdentity&&await page.evaluate(identity=>CSS.escape(identity),redIdentity);
  const redInput=()=>escapedIdentity?root.locator(`[data-inspector-selection-colors-row="${escapedIdentity}"] [data-selection-color-input="hex"]`)
    :root.locator('[data-selection-color-input="hex"][value="FF3366"]');
  await roundTrip('palette-shared-hex',async()=>{await redInput().fill('12AB34');await redInput().press('Enter');},value=>
    ['palette-a','palette-b'].every(id=>/18,\s*171,\s*52/.test(colors(value,id)))&&/18,\s*171,\s*52/.test(colors(value,'palette-a','strokes')));
  checks.push('One real inline color edit affects every concrete grouped Fill/Stroke slot and full native Undo/Redo preserves unrelated records');
  await roundTrip('palette-shared-opacity',async()=>{const opacity=redInput().locator('..').getByRole('textbox',{name:'Selection color opacity',exact:true});await opacity.fill('40');await opacity.press('Enter');},value=>
    [['palette-a','fills'],['palette-b','fills'],['palette-a','strokes']].every(([id,collection])=>{
      const paint=new Map(value.documents).get(id)?.[collection]?.[0];
      return paint?.opacity===.4&&paint?.color==='#FF3366';
    }));
  checks.push('Grouped inline opacity preserves RGB, updates all concrete slots and restores full records through Undo/Redo');
  const before=await records();await redInput().fill('ABCDEF');await redInput().press('Escape');await settle();
  await until(records,value=>isDeepStrictEqual(value,before),'Escape restores exact owned preview');await capture('palette-inline-cancel');
  const cancelledSwatch=await redInput().locator('..').locator('.design-selection-color-swatch').evaluate(node=>getComputedStyle(node).backgroundColor);
  await emitArtifact('palette-cancel-view.json',JSON.stringify({hex:await redInput().inputValue(),background:cancelledSwatch},null,2));
  assert.equal(cancelledSwatch,'rgb(255, 51, 102)','Escape restores both the authoritative records and the visible row swatch');
  checks.push('Mounted Escape cancels an inline paint preview without losing peer/metadata records');
  const opacity=redInput().locator('..').getByRole('textbox',{name:'Selection color opacity',exact:true});
  await opacity.fill('40');await opacity.press('Escape');await settle();
  await until(records,value=>isDeepStrictEqual(value,before),'Opacity Escape restores the complete owned cohort');
  assert.equal(await opacity.inputValue(),'100');await capture('palette-opacity-cancel');
  checks.push('Opacity Escape restores the displayed scalar and complete owned paint cohort');
  if (redIdentity) {
    await roundTrip('palette-hex-tab',async()=>{
      const input=redInput();await input.fill('0F0');await input.press('Tab');
      const next=input.locator('..').getByRole('textbox',{name:'Selection color opacity',exact:true});
      assert.equal(await next.evaluate(node=>node===document.activeElement),true,'Tab retains the actual opacity input after three-digit terminal expansion');
      assert.equal(await input.inputValue(),'00FF00');await next.fill('30');await next.press('Escape');
    },value=>['palette-a','palette-b'].every(id=>/0,\s*255,\s*0/.test(colors(value,id)))
      &&/0,\s*255,\s*0/.test(colors(value,'palette-a','strokes')));
    checks.push('Three-digit hex commits before Tab hands the original cohort to opacity; Escape cancels only that second gesture and complete native Undo/Redo retains order');
    await roundTrip('palette-group-merge',async()=>{
      const input=redInput();await input.fill('777777');
      assert.equal(await input.evaluate(node=>node===document.activeElement),true,'Accepted preview keeps the same focused row when its color matches a different group');
      assert.equal(await input.count(),1);await input.press('Enter');
    },value=>['palette-a','palette-b'].every(id=>/119,\s*119,\s*119/.test(colors(value,id)))
      &&/119,\s*119,\s*119/.test(colors(value,'palette-a','strokes')));
    checks.push('An equal-color preview retains the held input and captured cohort until terminal; group merging and complete native Undo/Redo leave the locked peer unchanged');
  }
  const profile=process.env.FIGMIG_EDITOR_PALETTE_PROFILE==='1'?await page.context().newCDPSession(page):null;
  if(profile){await profile.send('Profiler.enable');await profile.send('Profiler.start');}
  try {await redInput().locator('..').getByRole('button',{name:/Solid color hex:/}).click();}
  finally {if(profile){const result=await profile.send('Profiler.stop');await emitArtifact('palette-open-profile.json',JSON.stringify(result));await profile.detach();}}
  await picker.waitFor();await capture('palette-custom');
  await picker.getByRole('button',{name:'Close',exact:true}).click();await settle();assert.equal(await picker.count(),0);assert.deepEqual(await records(),before);
  checks.push('Shared Custom picker opens/closes from the concrete palette row without record writes');
  if(process.env.FIGMIG_EDITOR_SELECTION_COLORS_SHARED==='1') {
    const openRed=async(library=false)=>{const anchor=library?redInput().locator('xpath=ancestor::*[contains(@class,"design-selection-color-usage-row")][1]'):redInput().locator('..');
      if(library)await anchor.hover();
      await anchor.getByRole('button',{name:library?'Style':/Solid color hex:/}).click();await picker.waitFor();
      assert.equal(await picker.getAttribute('data-paint-editor-collection'),'selectionColors');
      assert.equal(await page.locator('[data-editor-paint-host="react"] [data-paint-editor-root="true"]').count(),1);
      assert.equal(await page.locator('#design-flyout-root [data-color-picker-popover]').count(),0);};
    const close=async()=>{await picker.getByRole('button',{name:'Close',exact:true}).click();await settle();};
    await roundTrip('palette-picker-color',async()=>{await openRed();const hex=picker.locator('[data-paint-editor-field="hex"]');
      await hex.fill('123ABC');await hex.press('Escape');await close();},value=>
      [['palette-a','fills'],['palette-a','strokes'],['palette-b','fills']].every(([id,collection])=>/18,\s*58,\s*188/.test(colors(value,id,collection))));
    checks.push('Actual shared React Custom Escape commits the original grouped Fill/Stroke cohort with complete native Undo/Redo');
    await roundTrip('palette-library-stack',async()=>{await openRed(true);
      assert.equal(await picker.getByRole('tab',{name:'Libraries',exact:true}).getAttribute('aria-selected'),'true');
      await picker.getByRole('button',{name:'Stack',exact:true}).click();await picker.waitFor({state:'hidden'});},value=>{
      const documents=new Map(value.documents),style=fixture.nodes.find(node=>node.id==='palette-style');
      return [['palette-a','fills'],['palette-a','strokes'],['palette-b','fills']].every(([id,collection])=>
        isDeepStrictEqual(documents.get(id)?.[collection],style.fills)
        && documents.get(id)?.[collection==='strokes'?'strokeStyleRef':'fillStyleRef']?.nodeId===style.id);
    });
    checks.push('Libraries applies a complete Style stack to every owned Fill/Stroke collection and closes the captured React picker; Undo/Redo restores complete records');
    await roundTrip('palette-library-modes',async()=>{await openRed(true);await picker.getByRole('button',{name:'Tint',exact:true}).click();
      await picker.waitFor();await close();},value=>{
      const documents=new Map(value.documents);
      return [['palette-a','fills','#337755'],['palette-a','strokes','#337755'],['palette-b','fills','#51C4AD']]
        .every(([id,collection,color])=>documents.get(id)?.[collection]?.[0]?.colorVariableId==='palette-tint'&&colors(value,id,collection)===color);
    });
    checks.push('Libraries resolves the captured COLOR variable separately in each consumer mode and keeps Fill/Stroke bindings and native Undo/Redo consistent');
    await roundTrip('palette-variable-detach',async()=>{await root.locator('.design-selection-color-variable').locator('..').hover();
      await root.getByRole('button',{name:'Detach variable',exact:true}).click();},value=>{
      const paint=new Map(value.documents).get('palette-variable')?.fills?.[0];return paint&&!paint.colorVariableId&&paint.color==='#51C4AD';
    });
    checks.push('The bound row detaches its resolved Variable through the same complete native record/history owner without opening a legacy picker');
    await roundTrip('palette-style-detach',async()=>{await root.locator('.design-selection-color-style').locator('..').hover();
      await root.getByRole('button',{name:'Detach style',exact:true}).click();},value=>{
      const record=new Map(value.documents).get('palette-styled');return record&&!record.fillStyleRef&&isDeepStrictEqual(record.fills,fixture.nodes.find(node=>node.id==='palette-style').fills);
    });
    checks.push('Style detach materializes the entire original stack and preserves all non-paint metadata through complete native Undo/Redo');
    await roundTrip('palette-style-custom',async()=>{await root.locator('.design-selection-color-style').click();await picker.waitFor();
      assert.equal(await picker.getByRole('tab',{name:'Libraries',exact:true}).getAttribute('aria-selected'),'true');
      await picker.getByRole('tab',{name:'Custom',exact:true}).click();const hex=picker.locator('[data-paint-editor-field="hex"]');
      assert.equal(await hex.inputValue(),'FFFFFF');await hex.fill('ABCDEF');await hex.press('Enter');await close();},value=>{
      const record=new Map(value.documents).get('palette-styled');return record&&!record.fillStyleRef&&record.fills.length===1&&/171,\s*205,\s*239/.test(record.fills[0].color);
    });
    checks.push('A bound Style opens Libraries, starts Custom from the native white replacement, collapses the complete stack once and restores it exactly with native Undo/Redo');
    const parent=page.locator('#sidebar-panel .layer-row[data-node-id="palette-frame"]');
    if(await parent.getAttribute('aria-expanded')==='false')await parent.locator('.layer-toggle[data-toggle-id="palette-frame"]').click();
    await select('palette-a');await select('layer-local:palette-local',[process.platform==='darwin'?'Meta':'Control']);
    await capture('palette-local-selection');
    await emitArtifact('palette-local-selection-view.json',JSON.stringify(await page.evaluate(()=>{
      const root=document.getElementById('editor-inspector-selection-colors-root'),state=window.__figmaViewerDebug?.state;
      return {selected:[...document.querySelectorAll('#sidebar-panel .layer-row[aria-selected="true"]')].map(row=>row.dataset.nodeId),
        root:root?.parentElement?.outerHTML,inspector:document.getElementById('inspector-body')?.innerHTML,
        native:state?{selectedId:state.selectedId,selectedLayerTreeId:state.selectedLayerTreeId,selectedLayerTreeIds:state.selectedLayerTreeIds,activeLocalObjectId:state.activeLocalObjectId}:null};
    }),null,2));await expand();
    assert.equal(await page.locator('#inspector-body [data-design-mixed-selection="true"]').count(),1,
      'A local-last mixed selection must use the mixed Inspector instead of the Page route');
    await roundTrip('palette-local-stack',async()=>{const input=root.locator('[data-selection-color-input="hex"][value="FF3366"]');
      const row=input.locator('xpath=ancestor::*[contains(@class,"design-selection-color-usage-row")][1]');await row.hover();
      await row.getByRole('button',{name:'Style',exact:true}).click();await picker.waitFor();
      await picker.getByRole('button',{name:'Stack',exact:true}).click();await picker.waitFor({state:'hidden'});},(value,before)=>{
      const style=fixture.nodes.find(node=>node.id==='palette-style'),local=value.locals.find(record=>record.id==='palette-local'),document=new Map(value.documents).get('palette-a');
      const outsidePaint=(record,collections)=>{const rest=structuredClone(record);for(const collection of collections){
        delete rest[collection];delete rest[collection==='strokes'?'strokeStyleRef':'fillStyleRef'];
        delete rest[collection==='strokes'?'strokeStyleName':'fillStyleName'];}return rest;};
      return isDeepStrictEqual(local?.fills,style.fills)&&local?.fillStyleRef?.nodeId===style.id
        &&['fills','strokes'].every(collection=>isDeepStrictEqual(document?.[collection],style.fills))
        &&isDeepStrictEqual(outsidePaint(local,['fills']),outsidePaint(before.locals.find(record=>record.id==='palette-local'),['fills']))
        &&isDeepStrictEqual(outsidePaint(document,['fills','strokes']),outsidePaint(new Map(before.documents).get('palette-a'),['fills','strokes']))
        &&isDeepStrictEqual(value.documents.filter(([id])=>id!=='palette-a'),before.documents.filter(([id])=>id!=='palette-a'))
        &&isDeepStrictEqual(value.locals.filter(record=>record.id!=='palette-local'),before.locals.filter(record=>record.id!=='palette-local'));
    });
    checks.push('A real mixed document/local palette applies the complete Style stack to each owned collection without changing local geometry or metadata; full native Undo/Redo passes');
    await select('palette-frame');await expand();
  }
  if(process.env.FIGMIG_EDITOR_SELECTION_COLORS_DEFINITIONS==='1')await checkSelectionColorsDefinitions({
    page,fixture,root,picker,select,expand,records,scene,history,capture,until,checks,settle});
  if(process.env.FIGMIG_EDITOR_SELECTION_COLORS_ADVANCED==='1')await checkSelectionColorsAdvanced({
    page,root,select,expand,records,scene,history,capture,until,checks,settle,emitArtifact});
  const row=redInput().locator('xpath=ancestor::*[contains(@class,"design-selection-color-usage-row")][1]');
  await capture('palette-before-select-usages');
  await emitArtifact('palette-select-diagnostics.json',JSON.stringify(await row.evaluate(row=>{
    const debug=window.__figmaViewerDebug,state=debug?.state,edit=state?.selectionColorEdit;
    return {key:row.dataset.selectionColorKey,owner:row.dataset.selectionColorOwner,
      active:document.activeElement?.outerHTML.slice(0,700),picker:state?.activeColorEditor||null,
      scope:edit?{key:edit.key,selectionKey:edit.selectionKey,inputConnected:edit.input?.isConnected,
        entryKey:edit.entry?.key,usages:edit.usages,targets:edit.selection.entries.map(target=>({owner:target.owner,id:target.sourceId,
          matchesExpected:edit.expected.get(target.key)===JSON.stringify(target.owner==='document'?debug.nodeById.get(target.sourceId):state.localObjects.find(record=>record.id===target.sourceId))}))}:null};
  }),null,2));
  await row.hover();await row.getByRole('button',{name:'Select 2 using this color',exact:true}).click();await settle();
  await emitArtifact('palette-native-select-trace.json',JSON.stringify(await page.evaluate(()=>globalThis.__paletteSelectionTrace||null),null,2));
  // The supported production surface intentionally omits developer debug
  // getters/datasets. Open the actual ancestor after the selection command,
  // then read the real selected Layers rows in both source and production.
  const parent=page.locator('#sidebar-panel .layer-row[data-node-id="palette-frame"]');
  if(await parent.getAttribute('aria-expanded')==='false')await parent.locator('.layer-toggle[data-toggle-id="palette-frame"]').click();
  await settle();
  const readSelection=()=>page.locator('#sidebar-panel .layer-row[aria-selected="true"]').evaluateAll(rows=>rows.map(row=>row.dataset.nodeId).sort());
  const selected=await until(readSelection,value=>isDeepStrictEqual(value,['palette-a','palette-b']),
    'Select usages publishes exact concrete consumers even when their Layers parent is collapsed');
  assert.deepEqual(selected,['palette-a','palette-b']);await emitArtifact('palette-selected-consumers.json',JSON.stringify({owner:'visible-native-backed-Layers-rows',ids:selected},null,2));
  await capture('palette-select-usages');checks.push('Select usages selects exact concrete consumers instead of the container or unrelated descendants');
  const beforeReload=await records();await page.reload();await settle();await select('palette-frame');await expand();
  assert.deepEqual(await records(),beforeReload);assert.equal(await redInput().inputValue(),'FF3366');
  assert.equal(await redInput().locator('..').locator('.design-selection-color-swatch').evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(255, 51, 102)');
  await capture('palette-reload');checks.push('Cold reload retains the complete persisted paint/metadata records and restored palette controls');
  await emitArtifact('palette-records.json',JSON.stringify(evidence,null,2));await emitArtifact('palette-readiness.json',JSON.stringify(readiness,null,2));
}
