import assert from 'node:assert/strict';
import test from 'node:test';
import {createRequire} from 'node:module';
import {build} from 'esbuild';
import {createSelectionColorsNativeHarness} from './viewer-app/selection-colors-native-test-support.mjs';
import {createSelectionColorsSectionEngine} from './viewer-app/selection-colors-section-engine.js';
import {createSelectionColorsPresentation} from './viewer-app/selection-colors-presentation.js';

const bundle=await build({entryPoints:[new URL('./src/features/selection-colors/store.ts',import.meta.url).pathname],
  bundle:true,write:false,format:'cjs',platform:'node',external:['zustand/vanilla']});
const module={exports:{}};
Function('module','exports','require',bundle.outputFiles[0].text)(module,module.exports,createRequire(import.meta.url));
const {createSelectionColorsStore}=module.exports;

// Real installed canonical records, silent installer, native gestures and
// complete Undo/Redo. Cohort/model/catalog are explicit private fixture ports;
// the main-app collector/ancestry closure is verified separately in browsers.
function fixture() {
  const h=createSelectionColorsNativeHarness();
  const fresh=()=>{const entry=h.entry();return {...entry,key:`cohort:${entry.color}`};};
  const scopeForEntry=entry=>({entry,usages:entry.usages,selection:h.env.selectedInspectorSelectionModel()});
  const presentation=createSelectionColorsPresentation({rgbaParts:h.env.rgbaParts,rgbaToHex:h.env.rgbaToHex,
    resolveEntry:()=>({carrier:true,editable:h.scope.editable,selectable:true})});
  const engine=createSelectionColorsSectionEngine({...h.fieldPorts,install:h.native.install,readSource:h.readSource,
    scopeForEntry,selectionColorScopeIsCurrent:()=>true,
    refreshEntry:entry=>({...fresh(),key:entry.key,usages:entry.usages}),
    readSurface(_context,previous,pinned) {
      const entry=pinned?{...fresh(),key:pinned.key,usages:pinned.usages}:fresh();
      return {sources:[...h.env.selectedInspectorSelectionModel().entries.map(value=>h.readSource(value.owner,value.sourceId)),h.readSource('page',h.scope.pageId)],
        model:{entries:[entry],summaryEntries:[],utility:true,options:{fixedOpen:true},summaryKind:'none'},guard:()=>true};
    },
    project:surface=>presentation.read(surface.model),executeRow:()=>false,
  });
  const store=createSelectionColorsStore({report:error=>h.calls.reports.push(error)});store.getState().connect(engine);
  const begin=field=>{const s=store.getState();return s.begin(s.sectionToken,s.snapshot.rows[0].key,field);};
  return {...h,sectionEngine:engine,store,begin};
}

test('typed palette store publishes only frozen scalar presentation and cancels complete native previews',()=>{
  const h=fixture(),before=h.records(),id=h.begin('hex'),token=h.store.getState().sectionToken;
  assert.ok(id);const row=h.store.getState().snapshot.rows[0];
  assert.equal(Object.isFrozen(row),true);assert.equal('usages' in row,false);assert.equal('paint' in row,false);
  assert.equal(h.store.getState().input(token,id,'ABCDEF'),true);assert.notDeepEqual(h.records(),before);
  assert.equal(h.store.getState().snapshot.rows[0].id,row.id);assert.equal(h.store.getState().snapshot.rows[0].key,row.key);
  assert.equal(h.store.getState().finish(token,id,'escape').status,'cancelled');assert.deepEqual(h.records(),before);
  assert.equal(h.count(),0);assert.equal(h.calls.reports.length,0);
});

test('three-digit terminal transfers its original cohort to a second field before regrouping and preserves native history',()=>{
  const h=fixture(),before=h.records(),first=h.begin('hex'),token=h.store.getState().sectionToken;
  assert.equal(h.store.getState().input(token,first,'0F0'),false);assert.deepEqual(h.records(),before);
  const second=h.begin('opacity');assert.ok(second);const committed=h.records();assert.notDeepEqual(committed,before);
  assert.equal(h.store.getState().snapshot.rows[0].hex.value,'00FF00');assert.equal(h.count(),1);
  assert.equal(h.store.getState().input(token,second,'30'),true);
  assert.equal(h.store.getState().finish(token,second,'escape').status,'cancelled');assert.deepEqual(h.records(),committed);
  assert.equal(h.env.undoLocalHistory(),true);assert.deepEqual(h.records(),before);
  assert.equal(h.env.redoLocalHistory(),true);assert.deepEqual(h.records(),committed);assert.equal(h.calls.reports.length,0);
});

test('IME draft remains private and disconnect cancels the exact held native preview',()=>{
  const h=fixture(),before=h.records(),id=h.begin('hex'),token=h.store.getState().sectionToken;
  assert.equal(h.store.getState().input(token,id,'ABCDEF',true),true);assert.deepEqual(h.records(),before);
  assert.equal(h.store.getState().finish(token,id,'enter').status,'cancelled');assert.deepEqual(h.records(),before);
  const next=h.begin('hex');assert.equal(h.store.getState().input(token,next,'998877'),true);
  h.store.getState().disconnect();assert.deepEqual(h.records(),before);
  assert.equal(h.store.getState().ready,false);assert.equal(h.store.getState().edit,null);assert.equal(h.count(),0);
});

test('a foreign full-record successor retires the displayed store without re-capturing or restoring on its first intent',()=>{
  const h=fixture(),id=h.begin('hex'),token=h.store.getState().sectionToken;
  assert.equal(h.store.getState().input(token,id,'ABCDEF'),true);
  h.env.syncNodeRecord('shape',{...structuredClone(h.documents.get('shape')),incoming:{actor:'remote'}});
  const foreign=h.records(),persisted=h.calls.persist.length;
  assert.equal(h.store.getState().finish(token,id,'escape'),null);assert.deepEqual(h.records(),foreign);
  assert.equal(h.store.getState().sectionToken,null);assert.equal(h.calls.persist.length,persisted);
  assert.equal(h.store.getState().begin(token,'forged','hex'),null);assert.deepEqual(h.records(),foreign);
});

test('observed actor ABA keeps the old UI token retired; only explicit publication can obtain a fresh receipt',()=>{
  const h=fixture(),token=h.store.getState().sectionToken,actor=h.scope.actorKey;
  h.scope.actorKey='replacement';assert.equal(h.store.getState().current(token),false);
  h.scope.actorKey=actor;assert.equal(h.store.getState().current(token),false);
  assert.equal(h.store.getState().begin(token,'forged','hex'),null);assert.equal(h.store.getState().sectionToken,null);
  h.store.getState().publish();assert.ok(h.store.getState().sectionToken);assert.notEqual(h.store.getState().sectionToken,token);
  assert.equal(h.count(),0);assert.equal(h.calls.reports.length,0);
});
