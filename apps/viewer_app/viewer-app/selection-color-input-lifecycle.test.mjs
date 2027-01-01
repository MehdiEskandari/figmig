import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import {createSelectionColorsNativeHarness,paletteKey} from './selection-colors-native-test-support.mjs';
import {applySelectionColorPaintMutation, selectionColorDirectUsages} from './selection-color-edit-utils.js';
import {viewerFunctionSource} from './viewer-function-test-support.mjs';

test('one concrete consumer uses native batch publication and complete history without editing unrelated peers', () => {
  const h=createSelectionColorsNativeHarness({mixed:false}), before=h.records(), session=h.begin('hex');
  assert.ok(session);assert.equal(h.preview(session,'F12345').valid,true);
  const expected=structuredClone(before);expected.documents[0].fills[0].color='rgba(241, 35, 69, 1)';
  assert.deepEqual(h.records(),expected);
  assert.equal(h.receipts.read(h.sectionToken).color,'rgba(241, 35, 69, 0.6)');
  assert.equal(h.count(),1);assert.equal(h.calls.begin.length,1);
  assert.equal(h.finish(session,'F12345','enter').status,'committed');assert.equal(h.count(),1);
  assert.equal(h.env.undoLocalHistory(),true);assert.deepEqual(h.records(),before);
  assert.equal(h.env.redoLocalHistory(),true);assert.deepEqual(h.records(),expected);
});

test('native opacity materializes effective solid alpha once and preserves every unrelated record field', () => {
  const h=createSelectionColorsNativeHarness({mixed:false,setup(h){
    h.documents.get('shape').fills[0]={type:'SOLID',color:'rgba(1, 2, 3, 0.5)',opacity:.5,privatePaint:{keep:true}};
  }}),before=h.records(),session=h.begin('opacity');
  assert.ok(session);assert.equal(session.value,'25');assert.equal(h.preview(session,'45').valid,true);
  const expected=structuredClone(before);expected.documents[0].fills[0].color='rgba(1, 2, 3, 1)';
  expected.documents[0].fills[0].opacity=.45;
  assert.deepEqual(h.records(),expected);assert.equal(h.receipts.read(h.sectionToken).color,'rgba(1, 2, 3, 0.45)');
  assert.equal(h.finish(session,'45','escape').status,'cancelled');assert.deepEqual(h.records(),before);
});

test('invalid drafts, retired UI operations, locks, changed scope and canonical successors cannot publish paint records', () => {
  const invalid=createSelectionColorsNativeHarness(),before=invalid.records(),session=invalid.begin('hex');
  assert.ok(session);assert.deepEqual(invalid.preview(session,'F1'),{accepted:true,valid:false});
  assert.deepEqual(invalid.records(),before);assert.equal(invalid.calls.begin.length,0);
  assert.equal(invalid.finish(session,'F1','blur').status,'unchanged');assert.equal(invalid.count(),0);
  for(const invalidate of [
    h=>{h.operation=()=>({sectionToken:h.sectionToken,signal:AbortSignal.abort(),isCurrent:()=>true});},
    h=>{h.operation=()=>({sectionToken:h.sectionToken,signal:new AbortController().signal,isCurrent:()=>false});},
    h=>h.env.syncNodeRecord('shape',{...h.documents.get('shape'),locked:true}),
    h=>h.structure(),
    h=>h.env.syncNodeRecord('shape',{...h.documents.get('shape'),width:30}),
  ]){
    const h=createSelectionColorsNativeHarness();invalidate(h);const original=h.records();
    assert.equal(h.fields.begin(h.sectionToken,paletteKey,'hex',h.operation()),null);assert.deepEqual(h.records(),original);
    assert.equal(h.calls.begin.length,0);assert.equal(h.count(),0);assert.equal(h.calls.persist.length,0);
  }
});

test('gradient opacity preserves all stops, stop alpha, coordinates and metadata in the actual native record owner', () => {
  const paint={type:'GRADIENT_LINEAR',color:'rgba(1, 2, 3, 0.5)',opacity:.8,gradientTransform:{m00:.2,m01:.3,m02:.4,m10:.5,m11:.6,m12:.7},
    gradientStops:[{position:0,color:'rgba(1, 2, 3, 0.5)'},{position:1,color:'rgba(20, 30, 40, 1)'}],privateGradient:{keep:true}};
  const h=createSelectionColorsNativeHarness({setup(h){
    for(const record of [h.documents.get('shape'),h.state.localObjects[0]])record.fills=[structuredClone(paint)];
  }}),before=h.records(),session=h.begin('opacity');assert.ok(session);
  assert.equal(h.preview(session,'45').valid,true);const expected=structuredClone(before);
  for(const record of [...expected.documents,...expected.locals])record.fills[0].opacity=.45;
  assert.deepEqual(h.records(),expected);
  assert.equal(h.finish(session,'45','enter').status,'committed');
  assert.equal(h.env.undoLocalHistory(),true);assert.deepEqual(h.records(),before);
  assert.equal(h.env.redoLocalHistory(),true);assert.deepEqual(h.records(),expected);
});

test('Escape restores an owned preview but never restores or persists over a new canonical peer record', () => {
  const clean=createSelectionColorsNativeHarness(),before=clean.records(),session=clean.begin('hex');
  assert.equal(clean.preview(session,'ABCDEF').valid,true);
  assert.equal(clean.finish(session,'ABCDEF','escape').status,'cancelled');
  assert.deepEqual(clean.records(),before);assert.equal(clean.count(),0);
  const foreign=createSelectionColorsNativeHarness(),held=foreign.begin('hex');
  assert.equal(foreign.preview(held,'ABCDEF').valid,true);
  foreign.env.syncNodeRecord('shape',{...foreign.documents.get('shape'),width:99,incoming:{actor:'remote'}});
  const successor=foreign.records(),persisted=foreign.calls.persist.length,history=foreign.count();
  assert.equal(foreign.finish(held,'ABCDEF','escape').status,'released');
  assert.deepEqual(foreign.records(),successor);assert.equal(foreign.calls.persist.length,persisted);
  assert.equal(foreign.count(),history);
});

test('equivalent hex and effective opacity leave the actual authored records and native history intact', () => {
  for(const field of ['hex','opacity']){
    const h=createSelectionColorsNativeHarness({mixed:false,setup(h){
      h.documents.get('shape').fills[0]={type:'SOLID',color:'rgba(1, 2, 3, 0.5)',opacity:.5,privatePaint:{keep:true}};
    }}),before=h.records(),record=h.documents.get('shape'),session=h.begin(field);
    assert.ok(session);assert.equal(h.preview(session,session.value).valid,true);
    assert.equal(h.finish(session,session.value,'enter').status,'unchanged');
    assert.deepEqual(h.records(),before);assert.equal(h.documents.get('shape'),record);
    assert.equal(h.count(),0);assert.equal(h.calls.persist.length,0);
  }
});

test('the retained native scope indexes 4096 exact slots by consumer without an all-palette rescan', () => {
  const source=fs.readFileSync(new URL('../viewer-app.js',import.meta.url),'utf8');
  const paint={type:'SOLID',color:'rgba(1, 2, 3, 1)',opacity:1},records=new Map(),usages=[];
  for(let index=0;index<2048;index++){
    const id='peer-'+index;records.set(id,{id,pageId:'page',width:12,fills:[structuredClone(paint),structuredClone(paint)],strokes:[]});
    for(const paintIndex of [0,1])usages.push({owner:'document',nodeId:id,collection:'fills',paintIndex});
  }
  const context=vm.createContext({state:{pageId:'page'},nodeById:records,selectionColorSelectionKey:()=> 'dense',
    selectionColorDirectUsages,inspectorNodeForDocumentNode:node=>node,paintColorVariableId:()=> '',
    sceneNodeKey:(owner,id)=>owner+':'+id,selectedInspectorSelectionModel:()=>({primary:{owner:'document',sourceId:'peer-0'}}),
    nodeEffectivelyLocked:record=>record.locked===true,
    getSelectionColorsSectionRenderer:()=>({selectionColorPaintSignature:value=>JSON.stringify(value)})});
  vm.runInContext(viewerFunctionSource(source,'selectionColorScopeForEntry'),context);
  const scope=context.selectionColorScopeForEntry({key:'shared',usages,paintSignature:JSON.stringify(paint)});
  assert.equal(scope.selection.entries.length,2048);assert.ok(scope.selection.entries.every(entry=>entry.paintUsages.length===2));
  scope.usages=new Proxy(scope.usages,{get(target,key){assert.notEqual(key,'filter','whole-cohort scan');return Reflect.get(target,key);}});
  for(const entry of scope.selection.entries){
    const next=applySelectionColorPaintMutation(records.get(entry.sourceId),entry.owner,entry.sourceId,entry.paintUsages,
      value=>({...value,color:'#F12345'}));
    assert.equal(next.width,12);assert.ok(next.fills.every(value=>value.color==='#F12345'));
  }
});
