import { createInspectorExportNativeTestHarness as fixture } from './viewer-app/inspector-export-react-test-support.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { viewerFunctionSource } from './viewer-app/viewer-function-test-support.mjs';
import { createInspectorExportReactAdapter } from './viewer-app/inspector-export-react-adapter.js';
import { inspectorExportSettingSignature, planInspectorExportCommand, restoreInspectorExportSettings } from './viewer-app/inspector-export-command-plan.js';
import { createInspectorSessionCoordinator } from './viewer-app/inspector-session-coordinator.js';
import { planInspectorRecords } from './viewer-app/inspector-record-plan.js';
import { buildExportSelectionModel } from './viewer-app/export-selection-utils.js';
import { inspectorNumericArrowAdjustment } from './viewer-app/numeric-input-step-utils.js';
import { parseInspectorNumericExpression } from './viewer-app/inspector-numeric-expression.js';
import { resolveExportSettingsOwner } from './viewer-app/export-utils.js';
import { EXPORT_CONSTRAINT_OPTIONS, EXPORT_FORMAT_OPTIONS, EXPORT_COLOR_PROFILE_OPTIONS, EXPORT_RESAMPLING_OPTIONS } from './viewer-app/inspector-options-data.js';
import * as utils from './core/utils.js';
import { cloneNodeRecord, persistenceSignature } from './core/document-records.js';
import { compactPersistedNodeRecord } from './viewer-app/persisted-node-delta.js';

const source = readFileSync(new URL('./viewer-app.js', import.meta.url), 'utf8');
/** Execute the installed native capture/writer and record-plan kernel. The
 * explicit record/history/publication ports observe ordering; real history,
 * renderer and cold reload are independently exercised in the browser fixture. */


test('installed Export writer ACKs document successors before native history/realtime/persistence', () => {
  const f = fixture(), before = structuredClone(f.document);
  assert.equal(f.store.getState().command(f.token, { kind: 'constraint', index: 0, value: '512w' }), true);
  const next = f.env.nodeById.get('rect');assert.equal(next.exportSettings[0].constraintMode, 'width');assert.equal(next.exportSettings[0].constraintValue, 512);
  assert.equal(next.exportSettings[0].rawConstraint.type, 'WIDTH');assert.equal(next.exportSettings[0].rawConstraint.privateAlias, 'kept');
  assert.equal(next.exportSettings[0].privatePreset, f.preset.privatePreset);assert.equal(next.exportSettings[1], f.document.exportSettings[1]);
  assert.deepEqual(next.fills, before.fills);assert.deepEqual(f.env.localHistory.undo[0].document, [before]);
  assert.equal(f.store.getState().token, f.token);assert.equal(f.env.localHistory.undo.length, 1);assert.equal(f.env.localHistory.redo.length, 0);
  assert.equal(f.events.find(event => event[0] === 'nodes')[3], true);assert.equal(f.events.find(event => event[0] === 'persist')[2], true);
  assert.deepEqual(f.errors, []);
});

test('repeated format, numeric and advanced activations preserve exact authored aliases and native redo', () => {
  const f = fixture();
  for (const command of [{ kind: 'format', index: 0, value: 'PNG' }, { kind: 'constraint', index: 0, value: '2x' },
    { kind: 'checkbox', index: 0, field: 'ignoreOverlappingLayers', value: true }]) assert.equal(f.store.getState().command(f.token, command), true);
  assert.equal(f.env.nodeById.get('rect'), f.document);assert.deepEqual(f.env.localHistory.redo, ['retained-redo']);assert.equal(f.env.localHistory.undo.length, 0);
  assert.equal(f.events.length, 0);
});

test('shared document/local settings write as one native batch and preserve every untouched row', () => {
  const f = fixture();f.scope.ids = ['rect', 'local'];f.env.state.selectedLayerTreeIds = f.scope.ids;f.store.getState().publish();
  const token = f.store.getState().token;assert.equal(f.store.getState().snapshot.count, 2);assert.equal(f.store.getState().snapshot.mixed, false);
  assert.equal(f.store.getState().command(token, { kind: 'format', index: 0, value: 'SVG' }), true);
  const document = f.env.nodeById.get('rect'), local = f.env.localObjectForId('local');
  for (const record of [document, local]) { assert.equal(record.exportSettings[0].format, 'SVG');assert.equal(record.exportSettings[0].constraintValue, 1); }
  assert.deepEqual(local.privateLocal, f.local.privateLocal);assert.equal(document.exportSettings[1], f.document.exportSettings[1]);
  assert.equal(f.env.localHistory.undo.length, 1);assert.equal(f.store.getState().token, token);assert.deepEqual(f.errors, []);
});

test('Page preset addition and nested settings use the captured canonical Page writer', () => {
  const f = fixture();f.scope.ids = [];f.env.state.selectedId = '';f.env.state.selectedLayerTreeIds = [];f.store.getState().publish();
  const token = f.store.getState().token;assert.equal(f.store.getState().snapshot.page, true);
  assert.equal(f.store.getState().command(token, { kind: 'add' }), true);
  const page = f.env.pageById.get('page');assert.equal(page.exportSettings.length, 2);assert.equal(page.exportSettings[0].constraintValue, 1);
  assert.equal(page.exportSettings[1], f.page.exportSettings[0]);assert.deepEqual(page.privatePage, f.page.privatePage);
  assert.equal(f.events.find(event => event[0] === 'page')[3], true);assert.equal(f.env.localHistory.undo.length, 1);assert.deepEqual(f.errors, []);
});

test('typing strict expressions, repeated Enter, composition and Arrow steps own one gesture', () => {
  const f = fixture(), s = f.store.getState();let id = s.begin(f.token, { index: 0, field: 'constraintValue' });
  assert.ok(id);assert.equal(s.input(f.token, id, '2 + 1', true), true);assert.equal(s.finish(f.token, id, 'enter'), false);
  assert.equal(s.input(f.token, id, '2 + 1', false), true);assert.equal(s.finish(f.token, id, 'enter'), true);
  assert.equal(s.finish(f.token, id, 'enter'), false);assert.equal(f.env.nodeById.get('rect').exportSettings[0].constraintValue, 3);
  assert.equal(f.env.localHistory.undo.length, 1);
  id = s.begin(f.token, { index: 0, field: 'constraintValue' });assert.equal(s.input(f.token, id, '3oops'), true);
  assert.equal(s.finish(f.token, id, 'enter'), false);assert.equal(f.store.getState().edit.invalid, true);
  assert.equal(s.input(f.token, id, '3'), true);assert.equal(s.step(f.token, id, 1, false), true);
  assert.equal(f.env.nodeById.get('rect').exportSettings[0].constraintValue, 3.5);assert.equal(f.env.localHistory.undo.length, 1);
  assert.equal(s.finish(f.token, id, 'enter'), true);assert.equal(f.env.localHistory.undo.length, 2);assert.deepEqual(f.errors, []);
});

test('Escape and a scrub returned to its initial value restore full preset metadata without history', () => {
  for (const cancel of [true, false]) {
    const f = fixture(), s = f.store.getState(), id = s.begin(f.token, { index: 0, field: 'constraintValue' });
    assert.equal(s.scrub(f.token, id, 10, { shift: false, alt: false }), true);
    assert.equal(f.env.nodeById.get('rect').exportSettings[0].constraintValue, 3);assert.equal(f.env.localHistory.undo.length, 0);
    if (!cancel) assert.equal(s.scrub(f.token, id, 0, { shift: false, alt: false }), true);
    assert.equal(s.finish(f.token, id, cancel ? 'escape' : 'pointer'), true);
    assert.deepEqual(f.env.nodeById.get('rect'), f.document);assert.equal(f.env.localHistory.undo.length, 0);assert.deepEqual(f.env.localHistory.redo, ['retained-redo']);
    assert.deepEqual(f.errors, []);
  }
});

test('actual coordinator cancels an active Export preview before a foreign mutation captures records', () => {
  const f = fixture(), id = f.store.getState().begin(f.token, { index: 0, field: 'constraintValue' });
  f.store.getState().scrub(f.token, id, 20, { shift: false, alt: false });
  assert.equal(f.sessions.beforeMutation({ interactionId: 'foreign' }), true);
  assert.deepEqual(f.env.nodeById.get('rect'), f.document);assert.equal(f.env.localHistory.undo.length, 0);
  assert.equal(f.store.getState().edit, null);assert.equal(f.env.nativeInspectorExport.interaction(), null);assert.deepEqual(f.errors, []);
});

test('readonly inspection/export works and observed actor/source ABA permanently retires editing callbacks', async () => {
  const f = fixture();f.scope.editable = false;f.store.getState().publish();const viewerToken = f.store.getState().token;
  assert.equal(f.store.getState().snapshot.editable, false);assert.equal(f.store.getState().command(viewerToken, { kind: 'add' }), false);
  assert.equal(f.store.getState().begin(viewerToken, { index: 0, field: 'suffix' }), null);assert.equal(await f.store.getState().run(viewerToken), true);
  f.env.viewerContext.me = { id: 'other' };assert.equal(f.env.nativeInspectorExport.isCurrent(viewerToken), false);
  f.env.viewerContext.me = { id: 'actor' };assert.equal(f.env.nativeInspectorExport.isCurrent(viewerToken), false);
  assert.equal(f.store.getState().command(viewerToken, { kind: 'add' }), false);f.store.getState().publish();
  assert.notEqual(f.store.getState().token, viewerToken);assert.equal(f.env.localHistory.undo.length, 0);assert.deepEqual(f.errors, []);
});

test('a tab transition restores an active Export preview before inactive native Position/Appearance owners retire its captured epochs', () => {
  const sessions = createInspectorSessionCoordinator();let cancellation;
  for (const [key, functionName] of [['position', 'cancelInspectorPositionBeforeTransition'], ['appearance', 'cancelInspectorAppearanceBeforeTransition']]) {
    sessions.register(key, { interactionId: () => null, writing: () => false, requestCancel: () => {},
      cancel: () => cancellation[functionName]() });
  }
  const f = fixture({ sessions, ports: { inspectorPositionTransitioning: false, inspectorPositionWriting: 0,
    inspectorPositionUi: null, inspectorPositionTransactions: null, inspectorAppearanceWriting: 0,
    inspectorAppearanceUi: null, inspectorAppearanceTransactions: null } });
  const names = ['cancelInspectorPositionBeforeTransition', 'cancelInspectorAppearanceBeforeTransition'];
  cancellation = new Function('env', `with(env) { ${names.map(name => viewerFunctionSource(source, name)).join('\n')}return {${names.join(',')}}; }`)(f.env);
  const id = f.store.getState().begin(f.token, { index: 0, field: 'constraintValue' });assert.ok(id);
  assert.equal(f.store.getState().scrub(f.token, id, 20, { shift: false, alt: false }), true);
  assert.equal(f.env.nodeById.get('rect').exportSettings[0].constraintValue, 4);
  assert.equal(sessions.beforeTransition(), true);
  assert.deepEqual(f.env.nodeById.get('rect'), f.document);assert.deepEqual(f.env.state.localObjects, [f.local]);
  assert.equal(f.env.localHistory.undo.length, 0);assert.deepEqual(f.env.localHistory.redo, ['retained-redo']);
  assert.equal(f.env.inspectorPositionEpoch, 1);assert.equal(f.env.inspectorAppearanceEpoch, 1);
  assert.equal(f.store.getState().edit, null);assert.equal(f.env.nativeInspectorExport.interaction(), null);
  f.store.getState().publish();assert.equal(f.store.getState().snapshot.settings[0].constraintValue, 2);
  assert.deepEqual(f.errors, []);
});

test('UI projection contains no canonical records, authored private data or scene markup even with preview open', () => {
  const f = fixture();assert.equal(f.store.getState().togglePreview(f.token), true);
  const snapshot = f.store.getState().snapshot;assert.equal(snapshot.preview.available, true);assert.match(snapshot.preview.version, /^export-preview:\d+$/);
  assert.doesNotMatch(JSON.stringify(snapshot), /privatePreset|privateAlias|rawConstraint|fills|svgMarkup|<svg|"record"/);
  assert.notEqual(snapshot.settings[0], f.preset);assert.equal(Object.isFrozen(snapshot.settings[0]), true);assert.deepEqual(f.errors, []);
});

test('native command planner fails closed for mixed, invalid, vector numeric and non-Text bounding box commands', () => {
  const f = fixture(), source = { targets: [{ owner: 'document', id: 'rect', record: f.document }], mixed: false, boundingBoxAvailable: false };
  for (const command of [{ kind: 'checkbox', index: 0, field: 'includeBoundingBox', value: true }, { kind: 'field', index: 0, field: 'constraintValue', value: NaN },
    { kind: 'remove', index: -1 }, { kind: 'format', index: 0, value: 'script' }, { kind: 'unknown' }, { kind: 'resampling', index: 50, value: 'Basic' }]) {
    assert.equal(planInspectorExportCommand(source, command, f.env.createDefaultExportSetting), null);
  }
  assert.equal(planInspectorExportCommand({ ...source, mixed: true }, { kind: 'remove', index: 0 }, f.env.createDefaultExportSetting), null);
  const vector = { ...source, targets: [{ ...source.targets[0], record: { ...f.document, exportSettings: [{ format: 'SVG' }] } }] };
  assert.equal(planInspectorExportCommand(vector, { kind: 'constraint', index: 0, value: '2x' }, f.env.createDefaultExportSetting), null);
  const missing = { targets: [{ owner: 'document', id: 'x', record: { id: 'x' } }] };
  assert.equal(Object.hasOwn(restoreInspectorExportSettings({ targets: [{ ...missing.targets[0], record: { id: 'x', exportSettings: [] } }] }, missing)[0].record, 'exportSettings'), false);
});

test('actual persistence gate stores the first metadata-only edit without changing the raster revision', () => {
  const initial = { id: 'rect', type: 'RECTANGLE', pageId: 'page', width: 100, exportSettings: [{ format: 'PNG' }] };
  const current = { ...initial, exportSettings: [{ format: 'SVG' }] };
  const env = { cloneNodeRecord, persistenceSignature, compactPersistedNodeRecord,
    persistedDocumentChangedNodeIds: new Set(['rect']), nodeById: new Map([['rect', current]]), initialNodeById: new Map([['rect', initial]]),
    initialNodeSignature: () => persistenceSignature(initial), documentContentRevision: 7, initialDocumentContentRevision: 7,
    state: { persistedDocumentChangeCount: 0 }, persistedDocumentStateCacheRevision: -1, persistedDocumentStateCache: null };
  const names = ['documentHasLocalNodeChanges', 'buildTrackedPersistedDocumentState', 'persistedDocumentStateForStorage'];
  const runtime = new Function('env', `with(env) { ${names.map(name => viewerFunctionSource(source, name)).join('\n')}return {${names.join(',')}}; }`)(env);
  const saved = runtime.persistedDocumentStateForStorage();assert.equal(saved.updatedNodes[0].exportSettings[0].format, 'SVG');
  assert.equal(runtime.persistedDocumentStateForStorage(), saved);assert.equal(env.documentContentRevision, 7);
  env.nodeById.set('rect', initial);env.persistedDocumentChangedNodeIds.clear();env.persistedDocumentStateCacheRevision = -1;
  assert.equal(runtime.persistedDocumentStateForStorage(), null);
});

test('a rejected or throwing later native write restores only the Export batch records it installed', () => {
  for (const throws of [false, true]) {
    const records=['a','b'].map(id=>({id,pageId:'page',type:'RECTANGLE',width:100,height:60,privateNode:{id}}));
    const h=fixture({documents:records,locals:[],selectedIds:['a','b']});
    h.env.syncNodeRecord=(id,record)=>{
      if(id==='b'&&record.exportSettings){if(throws)throw Error('held native write');return false;}
      h.env.nodeById.set(id,record);return true;
    };
    assert.equal(h.store.getState().command(h.token,{kind:'add'}),false);
    assert.deepEqual([...h.env.nodeById.values()],records);
    assert.equal(h.env.localHistory.undo.length,0);assert.deepEqual(h.env.localHistory.redo,['retained-redo']);
    assert.equal(h.events.length,0);assert.equal(h.env.nativeInspectorExport.interaction(),null);
    assert.equal(h.errors.length,throws?1:0);
  }
});

test('permission retirement during the native ACK restores the exact owned record without history or publication', () => {
  const h=fixture(),before=h.env.nodeById.get('rect');
  h.env.syncNodeRecord=(id,record)=>{
    if(!h.scope.editable&&!h.env.inspectorPositionRollbackDepth)return false;
    h.env.nodeById.set(id,record);h.scope.editable=false;return true;
  };
  assert.equal(h.store.getState().command(h.token,{kind:'add'}),false);
  assert.equal(h.env.nodeById.get('rect'),before);
  assert.equal(h.env.localHistory.undo.length,0);assert.deepEqual(h.env.localHistory.redo,['retained-redo']);
  assert.equal(h.events.length,0);assert.equal(h.env.nativeInspectorExport.interaction(),null);
});

test('a foreign record substituted before the Export ACK remains authoritative and is never acknowledged as this command', () => {
  const records=['a','b'].map(id=>({id,pageId:'page',type:'RECTANGLE',width:100,height:60,privateNode:{id}}));
  const h=fixture({documents:records,locals:[],selectedIds:['a','b']});let peer;
  h.env.syncNodeRecord=(id,record)=>{
    if(id==='a'&&record.exportSettings){peer={...record,name:'Peer replacement',exportSettings:[{format:'SVG',privatePeer:true}]};h.env.nodeById.set(id,peer);}
    else h.env.nodeById.set(id,record);return true;
  };
  assert.equal(h.store.getState().command(h.token,{kind:'add'}),false);
  assert.equal(h.env.nodeById.get('a'),peer);assert.equal(h.env.nodeById.get('b'),records[1]);
  assert.equal(h.env.localHistory.undo.length,0);assert.deepEqual(h.env.localHistory.redo,['retained-redo']);assert.equal(h.events.length,0);
});

test('a throwing Page read after its silent write restores the exact captured Page before publication', () => {
  const h=fixture({selectedIds:[]}),before=h.env.pageById.get('page'),read=h.env.selectedInspectorSelectionModel;
  h.env.selectedInspectorSelectionModel=()=>{if(h.env.pageById.get('page')!==before)throw Error('held Page ACK read');return read();};
  assert.equal(h.store.getState().command(h.token,{kind:'add'}),false);
  assert.equal(h.env.pageById.get('page'),before);assert.equal(h.env.data.pages[0],before);
  assert.equal(h.env.localHistory.undo.length,0);assert.equal(h.events.length,0);assert.equal(h.errors.length,1);
});
