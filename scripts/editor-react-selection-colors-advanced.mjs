import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';

/** Trusted mounted controls, complete persisted records and actual native
 * history. No test writes editor state or supplies a successful command ACK. */
export async function checkSelectionColorsAdvanced({page,root,select,expand,records,scene,history,capture,until,checks,settle,emitArtifact}) {
  const parent=page.locator('[data-paint-editor-root="true"]:not(.design-color-picker-popover--gradient-stop)');
  const child=page.locator('[data-paint-editor-root="true"].design-color-picker-popover--gradient-stop');
  const grouped=[['palette-a','fills'],['palette-a','strokes'],['palette-b','fills']];
  const gradient=[['palette-gradient','fills']];
  const rgba=hex=>`rgba(${[0,2,4].map(offset=>Number.parseInt(hex.slice(offset,offset+2),16)).join(', ')}, 1)`;
  const expected=(before,targets,mutate)=>{
    const result=structuredClone(before),byId=new Map(result.documents);
    for(const[id,collection]of targets)byId.get(id)[collection][0]=mutate(byId.get(id)[collection][0]);
    return result;
  };
  const close=async()=>{
    for(const surface of [child,parent])if(await surface.count()){
      await surface.getByRole('button',{name:'Close',exact:true}).click();await surface.waitFor({state:'hidden'});
    }
    await settle();
  };
  const choose=async()=>{await close();await select('palette-frame');await expand();};
  const open=async(kind='gradient')=>{
    const value=kind==='gradient'?root.locator('.design-selection-color-gradient-label').locator('..')
      :root.locator('[data-selection-color-input="hex"][value="FF3366"]').locator('..');
    await value.locator('.design-selection-color-picker-trigger').click();await parent.waitFor();
    assert.equal(await parent.getAttribute('data-paint-editor-collection'),'selectionColors');
    assert.equal(await page.locator('#design-flyout-root [data-color-picker-popover]').count(),0);
  };
  async function cycle(name,run,expectation){
    await choose();const before=await records();let wanted;
    try{
      wanted=await run(before);
      if(expectation)wanted=expectation(before,wanted);
      assert.ok(wanted&&!isDeepStrictEqual(wanted,before),'A mutation workflow must expect a real change');
      await close();const after=await until(records,value=>isDeepStrictEqual(value,wanted),`${name} writes only its complete captured slots`);
      await capture(name);
      await history(false);await until(records,value=>isDeepStrictEqual(value,before),`${name} Undo restores every authored record`);await capture(`${name}-undo`);
      await history(true);await until(records,value=>isDeepStrictEqual(value,after),`${name} Redo restores every complete successor`);await capture(`${name}-redo`);
      await history(false);await until(records,value=>isDeepStrictEqual(value,before),`${name} cleanup restores the exact original`);
    }catch(error){
      await emitArtifact('palette-advanced-failure.json',JSON.stringify({name,before,wanted,actual:await records(),history:(await scene())?.historyState,
        parent:await parent.count()?await parent.first().evaluate(node=>node.outerHTML):null},null,2));throw error;
    }
  }
  for(const[label,type]of [['Radial','GRADIENT_RADIAL'],['Angular','GRADIENT_ANGULAR'],['Diamond','GRADIENT_DIAMOND']]){
    await cycle(`palette-advanced-type-${label.toLowerCase()}`,async()=>{
      await open();await parent.locator('.design-color-picker-gradient-type').click();
      await parent.locator('.design-color-picker-gradient-type-menu').getByRole('option',{name:label,exact:true}).click();
    },before=>expected(before,gradient,current=>({visible:current.visible!==false,opacity:current.opacity,blendMode:current.blendMode,type,
      gradientStops:structuredClone(current.gradientStops),stops:structuredClone(current.gradientStops),
      gradientHandlePositions:[{x:0,y:.5},{x:1,y:.5},{x:0,y:1}]})));
    checks.push(`Mounted palette ${label} type follows native paint replacement; complete unrelated records and original transform/metadata survive Undo/Redo`);
  }
  await cycle('palette-advanced-gradient-opacity',async()=>{
    const field=root.locator('.design-selection-color-gradient-label').locator('..').locator('[data-selection-color-input="opacity"]');
    await field.fill('37');await field.press('Enter');
  },before=>expected(before,gradient,current=>({...current,opacity:.37})));
  checks.push('Mounted palette gradient opacity preserves exact stops, transform and private metadata through full native Undo/Redo');
  await cycle('palette-advanced-stop-position',async()=>{
    await open();const field=parent.locator('[data-paint-editor-stop="1"]').getByRole('textbox',{name:'Gradient stop position',exact:true});
    await field.fill('35');await field.press('Enter');
  },before=>expected(before,gradient,current=>{const stops=current.gradientStops.map((stop,index)=>({...stop,position:index === 1 ? .35 : stop.position}));
    return {...current,gradientStops:stops,stops:structuredClone(stops),color:stops[0].color};}));
  checks.push('Mounted palette stop-position terminal updates one stop and retains complete native gradient space and Undo/Redo');
  await cycle('palette-advanced-flip',async()=>{await open();await parent.getByRole('button',{name:'Flip gradient',exact:true}).click();},
    before=>expected(before,gradient,current=>{const stops=current.gradientStops.map(stop=>({...stop,position:1-stop.position})).sort((a,b)=>a.position-b.position);
      return {...current,gradientStops:stops,stops:structuredClone(stops),color:stops[0].color};}));
  checks.push('Mounted palette Flip changes stop order only; complete records and native Undo/Redo preserve authored geometry and gradient transform');
  await cycle('palette-advanced-rotate',async()=>{await open();await parent.getByRole('button',{name:'Rotate gradient',exact:true}).click();},
    before=>expected(before,gradient,current=>({...current,gradientStops:structuredClone(current.gradientStops),stops:structuredClone(current.gradientStops),
      color:current.gradientStops[0].color,transform:{m00:0,m01:1,m02:0,m10:-1,m11:0,m12:1},
      gradientHandlePositions:[{x:.5,y:0},{x:.5,y:1},{x:0,y:0}]})));
  checks.push('Mounted Rotate writes the native quarter-turn handle space while preserving the decoded transform, stops and metadata; exact full-record Undo/Redo passes');
  await cycle('palette-advanced-add-stop',async()=>{await open();await parent.getByRole('button',{name:'Add gradient stop',exact:true}).click();},
    before=>expected(before,gradient,current=>{const stops=[structuredClone(current.gradientStops[0]),
      {position:.5,color:'rgba(119, 134.5, 148, 0.875)'},structuredClone(current.gradientStops[1])];
      return {...current,gradientStops:stops,stops:structuredClone(stops),color:stops[0].color};}));
  checks.push('Mounted Add inserts one interpolated midpoint including fractional RGB and stop alpha, retaining the complete gradient record through native Undo/Redo');
  await cycle('palette-advanced-remove-stop',async()=>{
    await open();await parent.locator('[data-paint-editor-stop="1"]').getByRole('button',{name:'Delete gradient stop',exact:true}).click();await settle();
    assert.equal(await parent.locator('[data-paint-editor-stop]').count(),1);
    assert.equal(await parent.getByRole('button',{name:'Delete gradient stop',exact:true}).count(),0,'The final stop has no destructive UI action');
    await capture('palette-advanced-single-stop');
  },before=>expected(before,gradient,current=>{const stops=[structuredClone(current.gradientStops[0])];
    return {...current,gradientStops:stops,stops:structuredClone(stops),color:stops[0].color};}));
  checks.push('Mounted Delete removes only the captured second stop, withholds final-stop removal and preserves the whole native record and Undo/Redo');
  await cycle('palette-advanced-stop-alpha',async()=>{
    await open();const field=parent.locator('[data-paint-editor-stop="1"] [data-paint-editor-gradient-field="opacity"]');
    await field.fill('50');await field.press('Enter');
  },before=>expected(before,gradient,current=>{const stops=current.gradientStops.map((stop,index)=>index?{...stop,color:'rgba(221, 235, 245, 0.5)'}:{...stop});
    return {...current,gradientStops:stops,stops:structuredClone(stops),color:stops[0].color};}));
  checks.push('Mounted stop opacity changes the selected stop alpha while keeping overall gradient opacity, authored space, metadata and exact Undo/Redo');
  await cycle('palette-advanced-nested-stop',async()=>{
    await open();const trigger=parent.locator('[data-paint-editor-stop="0"] .design-color-picker-stop-swatch');await trigger.click();await child.waitFor();
    await capture('palette-advanced-nested-open');assert.equal(await parent.count(),1);assert.equal(await child.count(),1);
    const field=child.locator('[data-paint-editor-field="hex"]');await field.fill('0A0B0C');await field.press('Escape');
    assert.equal(await child.count(),1,'Field Escape commits the accepted value and keeps its child surface open');
    await until(async()=>child.evaluate(node=>node===document.activeElement),Boolean,'Field Escape returns keyboard ownership to its child dialog');
    await capture('palette-advanced-nested-field-terminal');await child.press('Escape');await child.waitFor({state:'hidden'});
    assert.equal(await parent.count(),1);await capture('palette-advanced-nested-escape');
    assert.equal(await trigger.evaluate(node=>node===document.activeElement),true,'Child Escape returns focus to its actual parent stop swatch');
  },before=>expected(before,gradient,current=>{const stops=current.gradientStops.map((stop,index)=>({...stop,color:index?stop.color:rgba('0A0B0C')}));
    return {...current,gradientStops:stops,stops:structuredClone(stops),color:stops[0].color};}));
  checks.push('Mounted nested gradient field Escape commits one stop, the next child Escape keeps the parent picker and restores exact stop-swatch focus; native full-record Undo/Redo passes');
  await cycle('palette-advanced-grouped-blend',async()=>{
    await open('solid');await parent.getByRole('button',{name:'Blend mode',exact:true}).click();
    await parent.getByRole('menu',{name:'Blend mode',exact:true}).getByRole('menuitemcheckbox',{name:'Multiply',exact:true}).click();
  },before=>expected(before,grouped,current=>({...current,color:rgba('FF3366'),blendMode:'MULTIPLY'})));
  checks.push('Mounted palette Multiply follows native solid-color normalization for each captured Fill/Stroke slot, retains RGB/alpha/private metadata and passes full native Undo/Redo');
  await cycle('palette-advanced-rgb',async()=>{
    await open('solid');await parent.getByRole('combobox',{name:'Color format',exact:true}).click();
    await parent.getByRole('listbox',{name:'Color format',exact:true}).getByRole('option',{name:'RGB',exact:true}).click();
    const red=parent.locator('[data-paint-editor-field="r"]');await red.fill('16');await red.press('Enter');
  },before=>expected(before,grouped,current=>({...current,color:'rgba(16, 51, 102, 1)'})));
  checks.push('Mounted RGB terminal updates the same grouped cohort and preserves complete metadata through actual native Undo/Redo');
  for(const[model,color,companion,value]of [['HSL','rgba(153, 153, 153, 1)','l','60'],['HSB','rgba(255, 255, 255, 1)','b','100']]){
    await cycle(`palette-advanced-${model.toLowerCase()}`,async()=>{
      await open('solid');await parent.getByRole('combobox',{name:'Color format',exact:true}).click();
      await parent.getByRole('listbox',{name:'Color format',exact:true}).getByRole('option',{name:model,exact:true}).click();
      assert.equal(await parent.locator(`[data-paint-editor-field="${companion}"]`).inputValue(),value);
      const field=parent.locator('[data-paint-editor-field="s"]');await field.fill('0');await field.press('Enter');
    },before=>expected(before,grouped,current=>({...current,color})));
    checks.push(`Mounted ${model} saturation terminal uses its displayed companion value for every grouped Fill/Stroke slot, retaining separate opacity/metadata and exact native Undo/Redo`);
  }
  await choose();const beforeSettings=await records(),beforeHistory=(await scene())?.historyState;
  await open('solid');await parent.getByRole('button',{name:'Check color contrast',exact:true}).click();
  const contrast=parent.getByRole('group',{name:'Color Contrast Menu',exact:true});await contrast.waitFor();
  await contrast.getByRole('button',{name:'Contrast settings',exact:true}).click();
  const settings=parent.getByRole('menu',{name:'Contrast settings',exact:true});await settings.getByRole('menuitemcheckbox',{name:'Normal text',exact:true}).click();
  await settings.getByRole('menuitemcheckbox',{name:/^AAA\b/}).click();await capture('palette-advanced-contrast-settings');
  await contrast.getByRole('button',{name:'Contrast settings',exact:true}).click();
  await contrast.getByRole('button',{name:/Color contrast ratio:/}).click();await parent.getByRole('dialog',{name:'Contrast colors',exact:true}).waitFor();
  await capture('palette-advanced-contrast-details');await close();await capture('palette-advanced-contrast-close');
  assert.deepEqual(await records(),beforeSettings);assert.deepEqual((await scene())?.historyState,beforeHistory);
  checks.push('Mounted contrast category/AAA/details/Close change presentation only, with no paint or native-history writes');
  await cycle('palette-advanced-contrast-autocorrect',async before=>{
    await open('solid');const format=parent.getByRole('combobox',{name:'Color format',exact:true});
    if(await format.getAttribute('data-paint-editor-model')!=='hex'){
      await format.click();await parent.getByRole('listbox',{name:'Color format',exact:true}).getByRole('option',{name:'Hex',exact:true}).click();
    }
    await parent.getByRole('button',{name:'Check color contrast',exact:true}).click();
    const panel=parent.getByRole('group',{name:'Color Contrast Menu',exact:true});await panel.getByRole('button',{name:'Contrast settings',exact:true}).click();
    const menu=parent.getByRole('menu',{name:'Contrast settings',exact:true});await menu.getByRole('menuitemcheckbox',{name:'Normal text',exact:true}).click();
    await menu.getByRole('menuitemcheckbox',{name:/^AAA\b/}).click();await panel.getByRole('button',{name:'Contrast settings',exact:true}).click();
    const action=panel.locator('.design-color-picker-contrast-standard');assert.equal(await action.isEnabled(),true);await capture('palette-advanced-contrast-ready');
    await action.click();await settle();const token=await parent.locator('[data-paint-editor-field="hex"]').inputValue();assert.match(token,/^[0-9A-F]{6}$/);
    assert.ok(Number(await panel.locator('.design-color-picker-contrast-value > span').first().textContent())>=7);
    await capture('palette-advanced-contrast-corrected');
    return expected(before,grouped,current=>({...current,color:rgba(token)}));
  });
  checks.push('Mounted contrast Autocorrect submits the displayed passing color to every concrete grouped Fill/Stroke slot and restores all original records with native Undo/Redo');
  await choose();
}
