import assert from 'node:assert/strict';
import test from 'node:test';
import {createSelectionColorsNativeHarness,paletteKey} from './selection-colors-native-test-support.mjs';
import {createSelectionColorsSectionEngine} from './selection-colors-section-engine.js';

// Actual section composition and installed native full-record/history owners.
// Only the private fixture cohort and primitive projector are supplied here;
// mounted focus/swatch behavior is covered by the browser palette matrix.
function harness(){
  const h=createSelectionColorsNativeHarness();let projections=0;
  const engine=createSelectionColorsSectionEngine({...h.fieldPorts,readSource:h.readSource,
    selectionColorScopeIsCurrent:value=>h.receipts.isCurrent(h.sectionToken)
      && value.selection.entries.every(entry=>h.readSource(entry.owner,entry.sourceId)?.record===entry.record),
    readSurface(){return {model:{entries:[h.entry()]},
      sources:[...h.env.selectedInspectorSelectionModel().entries.map(entry=>h.readSource(entry.owner,entry.sourceId)),h.readSource('page',h.scope.pageId)],
      guard:()=>h.receipts.isCurrent(h.sectionToken)};},
    scopeForEntry:entry=>h.fieldPorts.captureRow(h.sectionToken,entry.key)?.scope,
    refreshEntry:()=>h.entry(),
    project(surface){projections++;return {color:surface.model.entries[0].color};},
    executeRow:()=>assert.fail('A field terminal must not invoke a row command'),
  });
  const token=engine.capture();assert.ok(token,h.calls.reports.map(String).join('\n'));
  const operation=()=>({sectionToken:token,signal:new AbortController().signal,isCurrent:()=>engine.isCurrent(token)});
  return {...h,engine,token,operation,projections:()=>projections,
    begin:field=>engine.begin(token,paletteKey,field,operation()),
    preview:(session,raw)=>engine.preview(session.sessionToken,raw,operation()),
    finish:(session,raw,reason)=>engine.finish(session.sessionToken,raw,reason,operation())};
}

test('actual palette section Cancel invalidates its cached projection and reads the restored native records',()=>{
  const h=harness(),before=h.records(),session=h.begin('hex');assert.ok(session);
  assert.equal(h.preview(session,'ABCDEF').valid,true);assert.notDeepEqual(h.records(),before);
  assert.equal(h.engine.read(h.token).color,'rgba(171, 205, 239, 0.6)');
  const projected=h.projections();
  assert.equal(h.finish(session,'ABCDEF','escape').status,'cancelled');
  assert.deepEqual(h.records(),before);assert.equal(h.engine.read(h.token).color,'rgba(18, 52, 86, 0.6)');
  assert.ok(h.projections()>projected);assert.equal(h.count(),0);h.engine.dispose();
});

test('a canonical foreign successor retires the displayed section instead of restoring an older palette preview',()=>{
  const h=harness(),session=h.begin('hex');assert.ok(session);assert.equal(h.preview(session,'ABCDEF').valid,true);
  h.env.syncNodeRecord('shape',{...h.documents.get('shape'),width:99,incoming:{actor:'remote'}});
  const before=h.records(),persisted=h.calls.persist.length,history=h.count();
  assert.equal(h.finish(session,'ABCDEF','escape').status,'released');
  assert.deepEqual(h.records(),before);assert.equal(h.calls.persist.length,persisted);
  assert.equal(h.engine.read(h.token),null);assert.equal(h.count(),history);h.engine.dispose();
});

test('an unchanged actual palette terminal cannot manufacture a record write, Undo or persisted preview',()=>{
  const h=harness(),before=h.records(),session=h.begin('hex');assert.ok(session);
  assert.equal(h.preview(session,session.value).valid,true);
  assert.equal(h.finish(session,session.value,'enter').status,'unchanged');
  assert.deepEqual(h.records(),before);assert.equal(h.count(),0);
  assert.equal(h.calls.begin.length,0);assert.equal(h.calls.persist.length,0);
  assert.equal(h.engine.read(h.token).color,'rgba(18, 52, 86, 0.6)');h.engine.dispose();
});
