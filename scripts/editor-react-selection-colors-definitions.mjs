import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';
import {mergePersistedLocalVariableDefinitionState} from '../apps/viewer_app/data/variable-lifecycle.js';
import {paintColorVariableId} from '../apps/viewer_app/data/paint-variable-bindings.js';
import {colorStyleNodeWithEditorField,colorStylePaintsAfterAction} from '../apps/viewer_app/viewer-app/color-style-editor.js';
import {nodeWithDetachedPaintStyle} from '../apps/viewer_app/viewer-app/paint-style-binding-utils.js';

const identity=value=>JSON.stringify([value.owner,value.id]);
const paintFields=collection=>collection==='strokes'?['strokes','strokeStyleRef','strokeStyleName']:['fills','fillStyleRef','fillStyleName'];
const outside=(record,fields)=>Object.fromEntries(Object.entries(record).filter(([field])=>!fields.includes(field)));

/** Mounted palette definitions use the actual shared form and independent Style
 * destination. Complete records/definitions and native Undo/Redo are the oracle;
 * there is no debug-state mutation or synthetic successful command. */
export async function checkSelectionColorsDefinitions({page,fixture,root,picker,select,expand,records,scene,history,capture,until,checks,settle}) {
  const form=page.locator('[data-paint-nested-definition="true"]');
  const styleEditor=page.getByRole('dialog',{name:'Edit color style',exact:true});
  const state=async()=>({...await records(),definitions:mergePersistedLocalVariableDefinitionState({
    collections:fixture.variableCollections,variables:fixture.variables},(await scene())?.variableState||{})});
  const close=async()=>{for(const surface of [styleEditor,form,picker])if(await surface.count()){
    await surface.getByRole('button',{name:'Close',exact:true}).click();await surface.waitFor({state:'hidden'});}await settle();};
  const choose=async mixed=>{await close();if(mixed){await select('palette-a');
    await select('layer-local:palette-local',[process.platform==='darwin'?'Meta':'Control']);}
    else await select('palette-frame');await expand();};
  const open=async(kind,styled=false)=>{
    if(styled)await root.locator('.design-selection-color-style').click();
    else await root.locator('[data-selection-color-input="hex"][value="FF3366"]').locator('..')
      .getByRole('button',{name:/Solid color hex:/}).click();
    await picker.waitFor();assert.equal(await picker.getAttribute('data-paint-editor-collection'),'selectionColors');
    await picker.getByRole('button',{name:'New style or variable',exact:true}).click();await form.waitFor();
    await form.getByRole('tab',{name:kind==='style'?'Style':'Variable',exact:true}).click();await settle();
  };
  function footprint(before,after,targets,{kind,name,description=''}){
    const byTarget=new Map(targets.map(target=>[identity(target),target]));
    assert.equal(byTarget.size,targets.length);
    for(const [owner,originals,successors] of [
      ['document',before.documents,new Map(after.documents)],
      ['local',before.locals.map(record=>[record.id,record]),new Map(after.locals.map(record=>[record.id,record]))],
    ])for(const[id,original]of originals){const next=successors.get(id);assert.ok(next);
      const target=byTarget.get(identity({owner,id}));
      if(!target)assert.deepEqual(next,original,'An unrelated complete record changed');
      else assert.deepEqual(outside(next,target.collections.flatMap(paintFields)),outside(original,target.collections.flatMap(paintFields)),
        'Definition creation changed a non-owned record field');
    }
    assert.equal(after.locals.length,before.locals.length);
    const added=after.documents.filter(([id])=>!new Map(before.documents).has(id)).map(([,record])=>record);
    let definition;
    if(kind==='style'){
      assert.equal(added.length,1);definition=added[0];assert.match(definition.id,/^local-style-fill-/);
      assert.equal(definition.styleType,'FILL');assert.equal(definition.name,name);assert.equal(definition.description,description);
      assert.equal(definition.parentId,null);assert.equal(definition.pageId,null);assert.deepEqual(after.definitions,before.definitions);
      for(const target of targets){const record=target.owner==='document'?new Map(after.documents).get(target.id):after.locals.find(value=>value.id===target.id);
        for(const collection of target.collections){assert.deepEqual(record[collection],definition.fills);
          assert.deepEqual(record[paintFields(collection)[1]],{nodeId:definition.id,assetId:definition.id});
          assert.equal(record[paintFields(collection)[2]],name);}}
    }else{
      assert.equal(added.length,0);assert.deepEqual(after.definitions.collections,before.definitions.collections);
      const addedVariables=after.definitions.variables.filter(value=>!before.definitions.variables.some(old=>old.id===value.id));
      assert.equal(addedVariables.length,1);definition=addedVariables[0];assert.match(definition.id,/^local-variable-/);
      assert.equal(definition.resolvedType,'COLOR');assert.equal(definition.name,name);
      for(const old of before.definitions.variables)assert.deepEqual(after.definitions.variables.find(value=>value.id===old.id),old);
      assert.equal(definition.values.length,2);assert.deepEqual(definition.values.map(value=>value.modeId).sort(),['palette-day','palette-night']);
      for(const target of targets){const record=target.owner==='document'?new Map(after.documents).get(target.id):after.locals.find(value=>value.id===target.id);
        const original=target.owner==='document'?new Map(before.documents).get(target.id):before.locals.find(value=>value.id===target.id);
        for(const collection of target.collections){assert.equal(paintColorVariableId(record[collection][0]),definition.id);
          assert.deepEqual(record[collection].slice(1),original[collection].slice(1),'Unselected peer paints must remain literal');}}
    }
    return definition;
  }
  async function cycle(before,after,label,cleanup=true){await close();await history(false);
    await until(state,value=>isDeepStrictEqual(value,before),`${label} restores all definitions/records with one Undo`);await capture(`${label}-undo`);
    await history(true);await until(state,value=>isDeepStrictEqual(value,after),`${label} restores all definitions/records with one Redo`);await capture(`${label}-redo`);
    if(cleanup){await history(false);await until(state,value=>isDeepStrictEqual(value,before),`${label} cleanup`);}}

  await choose(false);const pristine=await state();
  await open('style');await form.getByRole('textbox',{name:'Name',exact:true}).fill('Discarded palette draft');
  await form.getByRole('textbox',{name:'Description',exact:true}).fill('Private metadata only');
  await capture('palette-definition-cancel');
  assert.deepEqual(await state(),pristine);await close();assert.deepEqual(await state(),pristine);
  checks.push('Palette creation uses one shared React metadata draft; Close writes no record or definition');

  await open('style');const beforeStructure=await state();await form.getByRole('button',{name:'Add fill',exact:true}).click();
  const expectedStructure=structuredClone(beforeStructure);
  expectedStructure.documents=expectedStructure.documents.map(([id,record])=>{
    for(const collection of id==='palette-a'?['fills','strokes']:id==='palette-b'?['fills']:[])
      record=nodeWithDetachedPaintStyle(record,collection,colorStylePaintsAfterAction(record[collection],'add'));
    return [id,record];
  });
  const afterStructure=await until(state,value=>isDeepStrictEqual(value,expectedStructure),'Palette draft Add fill retains the native complete-consumer structural command');
  await capture('palette-definition-structural-add');await cycle(beforeStructure,afterStructure,'palette-definition-structural-add');
  checks.push('Palette definition Add fill keeps the native structural edit and separate complete-consumer history; Close preserves it and actual one-step Undo/Redo restores it');

  for(const [mixed,kind,styled]of [[false,'style',true],[false,'variable',false],[true,'style',false],[true,'variable',false]]){
    await choose(mixed);const before=await state(),name=`Palette ${mixed?'mixed':'grouped'} ${kind}`;
    const label=`palette-definition-${mixed?'mixed':'grouped'}-${kind}`;
    const targets=styled?[{owner:'document',id:'palette-styled',collections:['fills']}]:[
      {owner:'document',id:'palette-a',collections:['fills','strokes']},
      mixed?{owner:'local',id:'palette-local',collections:['fills']}:{owner:'document',id:'palette-b',collections:['fills']},
    ];
    await open(kind,styled);await form.getByRole('textbox',{name:'Name',exact:true}).fill(name);
    if(kind==='style')await form.getByRole('textbox',{name:'Description',exact:true}).fill('Captured complete palette stack');
    await form.getByRole('textbox',{name:'Name',exact:true}).focus();await page.keyboard.press('Enter');await form.waitFor({state:'hidden'});await close();
    const after=await until(state,value=>kind==='style'?value.documents.some(([id,record])=>!new Map(before.documents).has(id)&&record.name===name)
      :value.definitions.variables.some(value=>value.name===name&&!before.definitions.variables.some(old=>old.id===value.id)),`${label} persists`);
    const definition=footprint(before,after,targets,{kind,name,description:kind==='style'?'Captured complete palette stack':''});
    if(styled)assert.deepEqual(definition.fills,new Map(before.documents).get('palette-styled').fills,'A bound Style creates from its entire original stack');
    await capture(label);
    if(mixed){await page.reload();await settle();assert.deepEqual(await state(),after);await choose(true);
      assert.equal(await root.locator(kind==='style'?'.design-selection-color-style-name':'.design-selection-color-variable-name').getByText(name,{exact:true}).count(),1,
        'Reload must resolve the exact newly created definition in the mounted palette');
      await capture(`${label}-reload`);}
    await cycle(before,after,label);checks.push(`${mixed?'Mixed document/local':'Grouped document Fill/Stroke'} palette Create ${kind} preserves complete consumers/definitions and native one-step Undo/Redo${mixed?' plus reload':''}`);
  }
  const openStyle=async()=>{await choose(false);await root.locator('.design-selection-color-style').click();await picker.waitFor();
    await picker.getByRole('textbox',{name:'Search',exact:true}).fill(new Map((await state()).documents).get('palette-style').name);
    const row=picker.locator('.design-color-picker-library-style-row');assert.equal(await row.count(),1);
    await row.getByRole('button',{name:'Edit style',exact:true}).click();await styleEditor.waitFor();await picker.waitFor({state:'hidden'});
    assert.equal(await styleEditor.getAttribute('data-paint-nested-local-style'),'palette-style');assert.equal(await form.count(),0);};
  for(const[field,value]of [['name','Palette / Renamed'],['description','Edited from the palette library'],['color','A14EC8'],['opacity','57']]){
    await openStyle();const before=await state(),expected=structuredClone(before),label=`palette-definition-style-edit-${field}`;
    const original=new Map(before.documents).get('palette-style');
    const next=['name','description'].includes(field)?colorStyleNodeWithEditorField(original,field,value)
      :{...original,fills:colorStylePaintsAfterAction(original.fills,field,0,value)};
    expected.documents=expected.documents.map(([id,record])=>[id,id==='palette-style'?next:field!=='description'&&record.fillStyleRef?.nodeId==='palette-style'
      ?{...record,fills:structuredClone(next.fills),fillStyleRef:{nodeId:next.id,assetId:next.assetId||next.id},fillStyleName:next.name}:record]);
    const input=styleEditor.locator(['name','description'].includes(field)?`[data-paint-nested-field="style-metadata:${field}"]`
      :`[data-paint-nested-field="style-paint:0:${field}"]`);
    await input.fill(value);await page.keyboard.press(field==='description'?'Tab':'Enter');await settle();
    const after=await until(state,result=>isDeepStrictEqual(result,expected),`${label} updates only the complete Style and linked consumers`);
    await capture(label);
    if(field==='opacity'){await close();await page.reload();await settle();assert.deepEqual(await state(),after);await openStyle();
      assert.equal(await styleEditor.locator('[data-paint-nested-field="style-paint:0:opacity"]').inputValue(),'57');await capture(`${label}-reload`);}
    await cycle(before,after,label);checks.push(`Palette Libraries Edit style navigates to the independent shared React owner; ${field} preserves every unrelated record through native Undo/Redo${field==='opacity'?' and reload':''}`);
  }
  await choose(false);const beforeRetirement=await state();await open('variable');
  await form.getByRole('textbox',{name:'Name',exact:true}).fill('Retired palette definition');
  await select('palette-locked');await form.waitFor({state:'hidden'});await picker.waitFor({state:'hidden'});assert.deepEqual(await state(),beforeRetirement);
  checks.push('A real Layers selection transition retires the captured palette creation draft and parent picker without writing any definition or consumer');
  await choose(false);
}
