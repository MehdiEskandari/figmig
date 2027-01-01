import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { createRecordPaintEditorAdapter } from './paint-editor-record-adapter.js';
import { createRecordPaintTestHarness } from './paint-editor-record-test-support.mjs';
import { installedNative } from './inspector-appearance-native-test-support.mjs';
import { createInspectorPaintProviderDefinitionCommand } from './inspector-paint-definition-plan.js';
import { createInspectorPaintTargets } from './inspector-paint-targets.js';
import { colorStylePreviewBackground } from './color-style-editor.js';
import { mergeProviderFillStyleCatalogs } from './provider-fill-style-catalogs.js';
import { paintWithoutColorVariableBinding } from '../data/paint-variable-bindings.js';
import { createInspectorPaintDefinitionNavigation } from './inspector-paint-definition-navigation.js';
import { createInspectorPaintContrast } from './inspector-paint-contrast.js';
import { autocorrectColorForContrast, contrastRatio } from './color-contrast-utils.js';

const routerBundle = await build({ entryPoints: [new URL('../src/features/paint-editor/engine-router.ts', import.meta.url).pathname],
  bundle: true, write: false, platform: 'node', format: 'esm' });
const { createPaintEditorEngineRouter } = await import(`data:text/javascript;base64,${Buffer.from(routerBundle.outputFiles[0].contents).toString('base64')}`);

const hex = Object.freeze({ kind: 'field', field: 'hex' });
const target = Object.freeze({ collection: 'fills', index: 0 });
const paletteTarget=Object.freeze({collection:'selectionColors',index:0,key:' palette [literal] \n'});
function harness(options = {}) {
  let adapterNative, section, sectionCurrent = true, sectionReads = 0, pendingGuard = true;
  const h = createRecordPaintTestHarness({ ...options,
    engineFactory({ native, engine, environment, scope }) {
      const { env } = environment;
      env.colorStylePreviewBackground = colorStylePreviewBackground;
      env.selectionColorStackPreview = installedNative("selectionColorStackPreview", env);
      const catalog = options.catalog || { styles: [], variables: [], collections: [] };
      if (options.boundVariable) environment.documents.get('shape').fills[0].colorVariableId = options.boundVariable;
      env.paintAuxiliaryRecordVersions = new WeakMap();
      for (const name of ['paintAuxiliaryRecordVersion', 'pageBackgroundSyntheticPaint',
        'currentPageStoredBackgroundColor', 'normalizeCanvasPageBackgroundColor']) env[name] = installedNative(name, env);
      section = env.selectedInspectorSelectionModel();
      if(options.paletteStroke)for(const entry of section.entries)entry.record.strokes=[{
        ...structuredClone(entry.record.fills[0]),opacity:.3,privateStroke:{owner:entry.owner,id:entry.sourceId},
      }];
      if(options.paletteStyle){
        const style={id:' palette style ',name:'Palette / Stack',type:'STYLE',styleType:'FILL',
          fills:[{type:'SOLID',color:'#224466',opacity:1},{type:'SOLID',color:'#6688AA',opacity:.25}],privatePaletteStyle:{keep:true}};
        catalog.styles.push(style);
        for(const entry of section.entries)Object.assign(entry.record,{fills:structuredClone(style.fills),fillStyleRef:{nodeId:style.id},fillStyleName:style.name});
        env.styleRefMatchesNode=(reference,style)=>reference?.nodeId===style?.id;
        section=env.selectedInspectorSelectionModel();
      }
      const palette=typeof options.paletteKey==='string'?{
        key:options.paletteKey,styleId:options.paletteStyle?catalog.styles[0].id:'',usages:section.entries.flatMap(entry=>
          (options.paletteStroke?['fills','strokes']:['fills']).map(collection=>({owner:entry.owner,nodeId:entry.sourceId,collection,paintIndex:0,virtual:false}))),
      }:null;
      const paletteScope=palette?{entry:palette,usages:palette.usages,selection:section}:null;
      adapterNative = { ...native, ...env,
        // Native installation/history/terminal ports were configured by the
        // executed integration fixture; source-target readers remain real.
        ...native,
        ...(options.collections ? { collections: options.collections } : palette?{collections:['selectionColors']}:{}),
        getContext: () => scope, readUi: engine.readUi,
        getState: () => environment.state,
        selectedInspectorSelectionModel: () => assert.fail('Picker rediscovered current selection'),
        captureSelection() { sectionReads++;return { selection: section, isCurrent: () => sectionCurrent }; },
        readTarget: env.readInspectorPositionTarget, readRecord: env.readInspectorPositionTarget,
        readPage: id => env.pageById.get(id),
        readPageRecord(id) { const record = env.pageById.get(id);return record && { record, version: env.paintAuxiliaryRecordVersion(record) }; },
        readCollection(id) { const record = catalog.collections.find(value => value.id === id);return record && { record, version: 0 }; },
        readCatalog: () => catalog,
        capturePrimary: () => assert.fail('Adapter must pin the original section primary'),
        parentTarget: () => null, resolveStyleNode: reference => catalog.styles.find(style=>style.id===reference?.nodeId)||null,
        readStyle: id => catalog.styles.find(value => value.id === id) || null,
        readVariable: id => catalog.variables.find(value => value.id === id) || null,
        readAuxiliaryVersion: (_owner, _id, record) => env.paintAuxiliaryRecordVersion(record),
        cloneRecord: (_owner, record) => structuredClone(record),
        normalizedDrawToolName: () => 'pen', pencilToolId: 'design-pencil',
        selectionColorEntry: key => palette?.key===key?palette:null,
        selectionColorScopeForEntry: entry => entry===palette?paletteScope:null,
        selectionColorScopeIsCurrent: captured => captured===paletteScope&&sectionCurrent,
        allowMissingSlot: request => request.entrance === 'apply-style' && request.index === 0,
        missingPaint: () => env.defaultPaintForType('SOLID', null),
        pageBackgroundSyntheticPaint: env.pageBackgroundSyntheticPaint,
        presentation(resources) { return { ...env, variableById: resources.variableById,
          variableResolver: resources.variableResolver, activeVariableModesForNode: () => resources.activeModes,
          localStyleNodes: () => resources.localStyleRecords, providerFillStyles: resources.providerFillStyles,
          providerFillStyleById: resources.providerFillStyleById }; },
        ...(options.inspection ? { canInspect: options.inspection } : {}),
        ...(options.navigation ? { navigation: options.navigation } : {}),
        ...(options.commandFactory ? {
          createCommands: ports => options.commandFactory(ports, env, adapterNative),
          commandAllowed: options.commandAllowed || ((_snapshot, intent) => intent.command === 'detach-variable'),
        } : {}),
      };
      return createRecordPaintEditorAdapter(adapterNative);
    },
  });
  return { ...h, adapterNative,
    capture(value = target) { return h.engine.captureEntrance(value, { isCurrent: () => pendingGuard }); },
    openCaptured(value = target) {
      const captureToken = h.engine.captureEntrance(value, { isCurrent: () => pendingGuard });
      return captureToken && h.ui().open({ ...value, captureToken });
    },
    sectionReads: () => sectionReads,
    retireSection: () => { sectionCurrent = false; }, retireHandoff: () => { pendingGuard = false; },
    setSection: value => { section = value; },
  };
}

test('Selection Colors keeps the exact opaque key through a one-use record entrance and rejects substitution',()=>{
  const h=harness({paletteKey:paletteTarget.key}),before=h.records();
  assert.equal(h.capture({...paletteTarget,key:paletteTarget.key.trim()}),null);
  assert.equal(h.capture({...paletteTarget,index:1}),null);
  assert.equal(h.capture({collection:'selectionColors',index:0}),null);
  const ticket=h.capture(paletteTarget);assert.ok(ticket);
  assert.equal(h.ui().open({...paletteTarget,key:paletteTarget.key+' ',captureToken:ticket}),false);
  assert.equal(h.ui().open({...paletteTarget,captureToken:ticket}),false,'a rejected delivery consumes only that private handoff');
  assert.equal(h.openCaptured(paletteTarget),true,h.calls.reports.map(String).join('\n'));
  assert.deepEqual(h.records(),before);assert.equal(h.count(),0);
});

test('Selection Colors shares native mixed document/local preview, owned Cancel and complete Undo/Redo',()=>{
  const h=harness({mixed:true,paletteKey:paletteTarget.key}),before=h.records();
  assert.equal(h.openCaptured(paletteTarget),true,h.calls.reports.map(String).join('\n'));
  assert.equal(h.ui().begin(hex),true);assert.equal(h.ui().setDraft('12AB34'),true);
  assert.equal(h.ui().finish('cancel').accepted,true);assert.deepEqual(h.records(),before);
  assert.equal(h.ui().snapshot.color.hex,'123456');
  assert.equal(h.ui().begin(hex),true);assert.equal(h.ui().setDraft('12AB34'),true);
  const after=h.records();assert.notDeepEqual(after,before);
  for(const record of [...after.documents,...after.locals])assert.equal(record.fills[0].color,'rgba(18, 171, 52, 1)');
  assert.equal(h.ui().finish('enter').accepted,true);assert.equal(h.count(),1);
  assert.equal(h.env.undoLocalHistory(),true);assert.deepEqual(h.records(),before);
  assert.equal(h.env.redoLocalHistory(),true);assert.deepEqual(h.records(),after);
  h.ui().publish();assert.equal(h.ui().editorToken,null,'history replacement retires the earlier source closure');
});

test('Selection Colors pins the original whole-Style policy through projection and acknowledged stack collapse',()=>{
  const h=harness({paletteKey:paletteTarget.key,paletteStyle:true}),before=h.records();
  assert.equal(h.openCaptured(paletteTarget),true,h.calls.reports.map(String).join('\n'));assert.equal(h.ui().snapshot.color.hex,'FFFFFF');
  h.adapterNative.selectionColorEntry(paletteTarget.key).styleId='';h.ui().publish();
  assert.equal(h.ui().snapshot.color.hex,'FFFFFF','a later row observation cannot replace the captured Style policy');
  assert.equal(h.ui().begin(hex),true);assert.equal(h.ui().setDraft('112233'),true);assert.equal(h.ui().setDraft('335577'),true);
  assert.equal(h.ui().finish('enter').accepted,true);const after=h.records();
  const record=after.documents.find(value=>value.id==='shape');assert.equal(record.fills.length,1);assert.equal(record.fills[0].color,'rgba(51, 85, 119, 1)');
  assert.equal(record.fillStyleRef,null);assert.equal(record.fillStyleName,'');assert.equal(h.count(),1);
  assert.equal(h.env.undoLocalHistory(),true);assert.deepEqual(h.records(),before);assert.equal(h.env.redoLocalHistory(),true);assert.deepEqual(h.records(),after);
});

test('Selection Colors remains opt-in and denies virtual or incomplete cohorts before any history',()=>{
  const ordinary=harness(),before=ordinary.records();assert.equal(ordinary.capture(paletteTarget),null);assert.equal(ordinary.sectionReads(),0);assert.deepEqual(ordinary.records(),before);
  for(const mode of ['virtual','incompleteScope']){
    const h=harness({paletteKey:paletteTarget.key}),entry=h.adapterNative.selectionColorEntry(paletteTarget.key),original=h.records();
    if(mode==='virtual')entry.usages[0].virtual=true;else entry.incompleteScope=true;
    assert.equal(h.capture(paletteTarget),null);assert.deepEqual(h.records(),original);assert.equal(h.count(),0);
  }
});

for(const mixed of [false,true])test(`Selection Colors contrast carries its captured style decision into actual ${mixed?'mixed document/local':'document'} plans and native history`,()=>{
  const context={background:'#FFFFFF',isText:true,fontSize:14,fontWeight:400};
  let plans=0;
  const h=harness({mixed,paletteKey:paletteTarget.key,paletteStroke:true,commandAllowed:(_snapshot,intent)=>intent.command==='contrast-autocorrect',
    commandFactory({planRecords,install,projectInput},env){
      env.paintWithoutColorVariableBinding=paintWithoutColorVariableBinding;
      const contrast=createInspectorPaintContrast({...env,clamp:env.utils.clamp,
        ...Object.fromEntries(['currentPageBackgroundColor','compositeContrastColor','paintWithPickerColor'].map(name=>[name,installedNative(name,env)])),
      });
      return {'contrast-autocorrect'(snapshot,target,command,protocol){
        const projected=projectInput(snapshot,target,{isCurrent:protocol.isCurrent});if(!projected)return false;
        return contrast.createCommand({selectionStyle:projected.resources.selectionStyle,
          planRecords(...args){plans++;return planRecords(...args);},install,
          resolve:()=>({context,category:'normal-text',level:'AAA'}),
        })(snapshot,target,command,protocol);
      }};
    },
  });
  for(const record of [h.documents.get('shape'),...(mixed?h.state.localObjects:[])])for(const collection of ['fills','strokes'])record[collection][0].color='#888888';
  const before=h.records(),wanted=structuredClone(before);
  const corrected=autocorrectColorForContrast(h.env.rgbaParts('#888888'),h.env.rgbaParts('#FFFFFF'),7);
  const color=h.env.rgbaFromParts({...corrected,a:1});
  for(const record of [wanted.documents.find(record=>record.id==='shape'),...(mixed?[wanted.locals[0]]:[])])for(const collection of ['fills','strokes'])record[collection][0].color=color;
  assert.equal(h.openCaptured(paletteTarget),true);
  const token=h.ui().editorToken;
  assert.equal(h.ui().execute({kind:'contrast-autocorrect'}),true,h.calls.reports.map(String).join('\n'));
  assert.equal(h.ui().editorToken,token,'Accepted correction keeps the current palette owner open');
  assert.deepEqual(h.records(),wanted);assert.equal(h.count(),1);
  assert.ok(contrastRatio(h.env.rgbaParts(color),h.env.rgbaParts('#FFFFFF'))>=7);
  assert.equal(h.ui().execute({kind:'contrast-autocorrect'}),true);assert.equal(plans,1);assert.equal(h.count(),1);assert.deepEqual(h.records(),wanted);
  h.ui().close();assert.equal(h.env.undoLocalHistory(),true);assert.deepEqual(h.records(),before);
  assert.equal(h.env.redoLocalHistory(),true);assert.deepEqual(h.records(),wanted);assert.deepEqual(h.calls.reports,[]);
});

test('Selection Colors rejects a foreign successor before another draft or old Cancel can replace it',()=>{
  const h=harness({mixed:true,paletteKey:paletteTarget.key});assert.equal(h.openCaptured(paletteTarget),true);
  assert.equal(h.ui().begin(hex),true);assert.equal(h.ui().setDraft('12AB34'),true);
  const incoming={...h.documents.get('shape'),name:'Incoming palette record',privateIncoming:{keep:true}};
  h.documents.set('shape',incoming);const beforeRetirement=h.records();
  assert.equal(h.ui().setDraft('AABBCC'),false);assert.deepEqual(h.records(),beforeRetirement);
  h.ui().finish('escape');assert.deepEqual(h.records(),beforeRetirement);assert.equal(h.documents.get('shape'),incoming);
});

for(const field of ['actorKey','generation','pageId','permissionEpoch'])test(`Selection Colors observes ${field} retirement and rejects its returned identity`,()=>{
  const h=harness({paletteKey:paletteTarget.key});assert.equal(h.openCaptured(paletteTarget),true);const before=h.records(),token=h.ui().editorToken,old=h.scope[field];
  h.scope[field]=typeof old==='number'?old+1:`${old}:replacement`;assert.equal(h.engine.isCurrent(token),false);h.scope[field]=old;
  assert.equal(h.engine.isCurrent(token),false);assert.equal(h.ui().begin(hex),false);assert.deepEqual(h.records(),before);assert.equal(h.count(),0);
});

test('the captured Effects adapter owns only its configured color entrance and keeps canonical records through native history', () => {
  const effectTarget = { collection: 'effects', index: 0 }, h = harness({ mixed: true, collection: 'effects', collections: ['effects'] }), before = h.records();
  assert.equal(h.capture(target), null);assert.equal(h.capture({ collection: 'strokes', index: 0 }), null);
  assert.equal(h.openCaptured(effectTarget), true, h.calls.reports.map(String).join('\n'));
  assert.equal(h.ui().snapshot.color.visible, true);assert.equal(h.ui().snapshot.color.hex, '102040');assert.equal(h.ui().snapshot.color.opacity, .4);
  assert.equal(h.engine.hasCurrentEntrance('effects', 0), true);assert.equal(h.engine.hasCurrentEntrance('fills', 0), false);
  assert.equal(h.ui().begin(hex), true);assert.equal(h.ui().setDraft('112233'), true);assert.equal(h.ui().finish('enter').accepted, true);
  const expected = structuredClone(before);for (const node of [...expected.documents, ...expected.locals]) node.effects[0].color = 'rgba(17, 34, 51, 0.4)';
  assert.deepEqual(h.records(), expected);assert.equal(h.count(), 1);assert.equal(h.sectionReads(), 1);
  assert.equal(h.env.undoLocalHistory(), true);assert.deepEqual(h.records(), before);assert.equal(h.env.redoLocalHistory(), true);assert.deepEqual(h.records(), expected);
  h.ui().close();assert.equal(h.engine.hasCurrentEntrance('effects', 0), false);assert.deepEqual(h.calls.reports, []);
});

test('observed actor replacement retires the Effects color capture without reusing a returned actor or original source', () => {
  const h = harness({ collection: 'effects', collections: ['effects'] });assert.equal(h.openCaptured({ collection: 'effects', index: 0 }), true);
  const token = h.ui().editorToken, actor = h.scope.actorKey;h.scope.actorKey = 'other';
  assert.equal(h.engine.hasCurrentEntrance('effects', 0), false);h.scope.actorKey = actor;
  assert.equal(h.engine.isCurrent(token), false);assert.equal(h.engine.hasCurrentEntrance('effects', 0), false);assert.equal(h.count(), 0);assert.deepEqual(h.calls.reports, []);
});

test('ordinary/mixed adapter composes real captured dependencies, scalar projector, values, history and native installer', () => {
  const h = harness({ mixed: true }), before = h.records();
  assert.equal(h.openCaptured(), true, h.calls.reports.map(String).join('\n'));
  assert.equal(h.sectionReads(), 1);assert.equal(h.ui().snapshot.color.hex, '123456');
  assert.equal(h.ui().begin(hex), true);assert.equal(h.ui().setDraft('AABBCC'), true);
  assert.equal(h.ui().setDraft('FF2200'), true);assert.equal(h.count(), 1);
  assert.equal(h.ui().finish('enter').accepted, true);assert.equal(h.sectionReads(), 1);
  const after = h.records();assert.equal(h.env.undoLocalHistory(), true);assert.deepEqual(h.records(), before);
  assert.equal(h.env.redoLocalHistory(), true);assert.deepEqual(h.records(), after);
  assert.deepEqual(h.calls.reports, []);
});

test('raw, mismatched, reused and released native entrance tokens never rediscover a selection', () => {
  const h = harness();assert.equal(h.ui().open(target), false);assert.equal(h.sectionReads(), 0);
  let captureToken = h.capture();assert.ok(captureToken);
  assert.equal(h.ui().open({ ...target, index: 1, captureToken }), false);
  assert.equal(h.ui().open({ ...target, captureToken }), false, 'Mismatch consumes the pending handoff');
  captureToken = h.capture();h.engine.releaseEntrance(captureToken);
  assert.equal(h.ui().open({ ...target, captureToken }), false);
  captureToken = h.capture();assert.equal(h.ui().open({ ...target, captureToken }), true);
  assert.equal(h.ui().open({ ...target, captureToken }), false);
  assert.equal(h.sectionReads(), 3);assert.equal(h.count(), 0);
});

test('initial UI uses the captured primary paint and exact section entrance', () => {
  const h = harness();
  const before = h.records();
  h.adapterNative.initialUi = (_snapshot, entrance, paint) => {
    assert.equal(entrance.entrance, 'apply-style');
    assert.equal(paint.color, '#123456');
    return { tab: 'libraries', model: 'hex' };
  };
  assert.equal(h.openCaptured({ ...target, entrance: 'apply-style' }), true);
  assert.equal(h.ui().ui.tab, 'libraries');
  assert.deepEqual(h.records(), before);
  assert.equal(h.count(), 0);
});

test('readonly captured picker projects its authored paint without permitting edits or history', () => {
  const h = harness(), before = h.records();h.scope.editable = false;
  assert.equal(h.openCaptured(), true);
  assert.equal(h.ui().snapshot.editable, false);
  assert.equal(h.ui().snapshot.color.hex, '123456');
  assert.equal(h.ui().begin(hex), false);
  assert.equal(h.ui().execute({ kind: 'paint-type', value: 'GRADIENT_LINEAR' }), false);
  assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);
  h.scope.editable = true;h.ui().publish();
  assert.equal(h.ui().snapshot, null, 'Permission replacement retires the captured inspection');
});

for (const replacement of ['source', 'scope', 'section', 'handoff']) {
  test(`${replacement} retirement between section gesture and deferred open rejects the private capture`, () => {
    const h = harness();const captureToken = h.capture();assert.ok(captureToken);
    if (replacement === 'source') h.documents.set('shape', { ...h.documents.get('shape'), name: 'peer' });
    else if (replacement === 'scope') h.scope.generation += 2;
    else if (replacement === 'section') h.retireSection();else h.retireHandoff();
    assert.equal(h.ui().open({ ...target, captureToken }), false);assert.equal(h.count(), 0);
    assert.equal(h.sectionReads(), 1);
  });
}

test('a pending second handoff does not retire the active dependency scope until open consumes it', () => {
  const h = harness();assert.equal(h.openCaptured(), true);const token = h.ui().editorToken;
  const pending = h.capture();assert.ok(pending);assert.equal(h.engine.isCurrent(token), true);
  h.engine.releaseEntrance(pending);assert.equal(h.engine.isCurrent(token), true);
  assert.equal(h.ui().begin(hex), true);assert.equal(h.ui().setDraft('112233'), true);
  assert.equal(h.ui().finish('enter').accepted, true);
});

test('primary is captured independently of source order and never rediscovered after own replacements', () => {
  const h = harness({ mixed: true });
  const selection = h.env.selectedInspectorSelectionModel();h.setSection({ ...selection, primary: selection.entries[1] });
  assert.equal(h.openCaptured(), true);h.ui().begin(hex);assert.equal(h.ui().setDraft('102030'), true);
  assert.equal(h.calls.begin[0].primaryOwner, 'local');assert.equal(h.calls.begin[0].primaryId, 'local');
  assert.equal(h.ui().setDraft('AABBCC'), true);assert.equal(h.sectionReads(), 1);
  assert.equal(h.ui().finish('cancel').accepted, true);
});

test('virtual, unavailable and missing-section captures reject before native writes', () => {
  for (const mode of ['virtual', 'unavailable', 'missing']) {
    const h = harness(), selection = h.env.selectedInspectorSelectionModel();
    if (mode === 'virtual') h.setSection({ ...selection, entries: selection.entries.map(entry => ({ ...entry, layerVirtual: true })) });
    else if (mode === 'unavailable') h.scope.available = false;else h.setSection(null);
    assert.equal(h.capture(), null);assert.equal(h.count(), 0);assert.equal(h.calls.begin.length, 0);
  }
});

test('locked captured records remain inspectable with no editable controls or native writes', () => {
  const h = harness(), selection = h.env.selectedInspectorSelectionModel();
  const entries = selection.entries.map(entry => ({ ...entry, locked: true }));
  h.setSection({ ...selection, entries, primary: entries[0] });
  const before = h.records();assert.equal(h.openCaptured(), true);
  assert.equal(h.ui().snapshot.editable, false);assert.equal(h.ui().begin(hex), false);
  assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);
});

test('apply-style missing index zero is privately authorized, not inferred from a raw target', () => {
  const h = harness();h.documents.get('shape').fills = [];
  assert.equal(h.capture(target), null);
  const descriptor = { ...target, entrance: 'apply-style' }, captureToken = h.capture(descriptor);assert.ok(captureToken);
  assert.equal(h.ui().open({ ...descriptor, captureToken }), true, h.calls.reports.map(String).join('\n'));
  assert.equal(h.ui().snapshot.target.createMissing, true);
  assert.equal(h.ui().snapshot.create.enabled, false, 'No definition command is fabricated');
  assert.equal(h.count(), 0);
});

test('real gradient/nested-stop fields and discrete changes retain one lease and exact history', () => {
  const h = harness();const node = h.documents.get('shape');
  node.fills = [h.env.defaultPaintForType('GRADIENT_LINEAR', node.fills[0])];
  assert.equal(h.openCaptured(), true);
  assert.equal(h.ui().execute({ kind: 'gradient-add', position: .4 }), true);
  assert.equal(h.ui().updateUi({ gradientStopColorOpen: 1 }), true);
  assert.equal(h.ui().begin({ ...hex, gradientStopIndex: 1 }), true);
  assert.equal(h.ui().setDraft('112233'), true);assert.equal(h.ui().finish('enter').accepted, true);
  assert.equal(h.ui().nestedSnapshot.color.hex, '112233');
  assert.equal(h.ui().execute({ kind: 'gradient-reverse' }), true);assert.equal(h.count(), 3);
  assert.deepEqual(h.calls.reports, []);
});

test('unsupported domains are disabled or rejected without fabricated acknowledgment', async () => {
  const h = harness();h.openCaptured();const before = h.records(), view = h.ui().snapshot;
  assert.equal(view.create.enabled, false);assert.equal(view.color.eyedropper, false);
  assert.equal(view.contrast.autocorrect, false);
  for (const command of [{ kind: 'create-definition' }, { kind: 'library-selection', entryType: 'variable', id: 'missing' },
    { kind: 'library-selection', entryType: 'style', id: 'missing' }, { kind: 'contrast-autocorrect' }, { kind: 'pattern-pick-source' }]) {
    assert.equal(h.ui().execute(command), false, command.kind);
  }
  assert.equal(await h.ui().request({ kind: 'eyedropper' }), false);
  assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);
});

test('Stroke entrance uses the captured native collection, leaving fills untouched', () => {
  const h = harness({ local: true, collection: 'strokes' }), before = h.records();
  const descriptor = { collection: 'strokes', index: 0 };assert.equal(h.openCaptured(descriptor), true);
  h.ui().begin({ kind: 'field', field: 'opacity' });assert.equal(h.ui().setDraft('37'), true);
  assert.equal(h.ui().finish('enter').accepted, true);
  assert.equal(h.state.localObjects[0].strokes[0].opacity, .37);
  assert.deepEqual(h.state.localObjects[0].fills, before.locals[0].fills);assert.deepEqual(h.calls.reports, []);
});

test('native command factory uses the same real record installer/history for an actual color binding detach', () => {
  const variable = { id: 'blue', name: 'Blue', collectionId: 'colors', resolvedType: 'COLOR',
    valuesByMode: { day: { type: 'COLOR', color: { r: .1, g: .2, b: .3, a: 1 } } } };
  const collection = { id: 'colors', name: 'Colors', defaultModeId: 'day', modes: [{ id: 'day', name: 'Day' }] };
  const h = harness({ boundVariable: 'blue', catalog: { styles: [], variables: [variable], collections: [collection] },
    commandFactory: ({ planRecords, install }) => ({
      'detach-variable'(snapshot, _target, command, protocol) {
        const plan = planRecords(snapshot, paint => ({ valid: true,
          nextPaint: paintWithoutColorVariableBinding(paint) }), { isCurrent: protocol.isCurrent });
        return !!plan && (plan.changed ? install(snapshot, plan, protocol, { kind: 'command', command }) : protocol.acceptUnchanged());
      },
    }),
  });
  const before = h.records();assert.equal(h.openCaptured(), true, h.calls.reports.map(String).join('\n'));
  assert.equal(h.ui().execute({ kind: 'detach-variable' }), true);assert.equal(h.count(), 1);
  assert.equal(h.documents.get('shape').fills[0].colorVariableId, undefined);
  const after = h.records();assert.equal(h.env.undoLocalHistory(), true);assert.deepEqual(h.records(), before);
  assert.equal(h.env.redoLocalHistory(), true);assert.deepEqual(h.records(), after);
  assert.deepEqual(h.calls.reports, []);
});

test('native media mode, tile scale, rotation and pattern settings dispatch through their typed command names', () => {
  const h = harness();assert.equal(h.openCaptured(), true);
  assert.equal(h.ui().execute({ kind: 'paint-type', value: 'IMAGE' }), true);
  assert.equal(h.ui().execute({ kind: 'media-mode', value: 'TILE' }), true);
  assert.equal(h.ui().begin({ kind: 'field', field: 'scale' }), true);assert.equal(h.ui().setDraft('200'), true);
  assert.equal(h.ui().finish('enter').accepted, true);assert.equal(h.documents.get('shape').fills[0].scale, 2);
  assert.equal(h.ui().execute({ kind: 'media-rotate' }), true);
  assert.equal(h.ui().execute({ kind: 'paint-type', value: 'PATTERN' }), true);
  assert.equal(h.ui().execute({ kind: 'pattern-setting', field: 'tile-type', value: 'HEXAGONAL' }), true);
  assert.equal(h.ui().begin({ kind: 'pattern-field', field: 'spacing-x' }), true);
  assert.equal(h.ui().setDraft('25'), true);assert.equal(h.ui().finish('enter').accepted, true);
  assert.equal(h.documents.get('shape').fills[0].patternSpacingX, 25);
  assert.deepEqual(h.calls.reports, []);
});

test('captured canonical catalog replacement retires an open editor before another write', () => {
  const variable = { id: 'blue', name: 'Blue', collectionId: 'colors', resolvedType: 'COLOR',
    valuesByMode: { day: { type: 'COLOR', color: { r: .1, g: .2, b: .3, a: 1 } } } };
  const catalog = { styles: [], variables: [variable], collections: [{ id: 'colors', name: 'Colors',
    defaultModeId: 'day', modes: [{ id: 'day', name: 'Day' }] }] };
  const h = harness({ catalog });assert.equal(h.openCaptured(), true);h.ui().begin(hex);
  catalog.variables[0] = { ...variable, name: 'Changed by another owner' };
  const before = h.records();assert.equal(h.ui().setDraft('AABBCC'), false);assert.equal(h.ui().editorToken, null);
  assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);
});

function inspectionHarness(options = {}) {
  const provider = mergeProviderFillStyleCatalogs({}).providerFillStyles.find(style => style.definitionStatus === 'missing-image-resource');
  assert.ok(provider, 'Real preview-only provider catalog entry exists');
  const catalog = { styles: [provider], variables: [], collections: [] };
  let commandCalls = 0;
  const h = harness({ ...options, catalog, inspection: () => true,
    commandFactory: (_ports, _env, native) => {
      const reader = createInspectorPaintTargets({ ...native, dependencies: () => null });
      const inspect = createInspectorPaintProviderDefinitionCommand(reader);
      return { 'open-definition'(snapshot, target, command, protocol) {
        commandCalls++;
        assert.equal(Object.getPrototypeOf(protocol), null);
        assert.deepEqual(Object.keys(protocol).sort(), ['acceptUnchanged', 'isCurrent']);
        for (const key of ['install', 'willWrite', 'acknowledge', 'signal']) assert.equal(protocol[key], undefined);
        return inspect(snapshot, target, command, protocol);
      } };
    },
  });
  return { ...h, provider, catalog, commandCalls: () => commandCalls };
}
for (const scenario of ['readonly-fill', 'readonly-stroke', 'locked-fill', 'readonly-mixed']) {
  test(`real store/adapter ${scenario} opens captured provider details and tabs without records/history or write capability`, () => {
    const collection = scenario === 'readonly-stroke' ? 'strokes' : 'fills';
    const h = inspectionHarness({ mixed: scenario === 'readonly-mixed', collection });
    if (scenario === 'locked-fill') {
      const selection = h.env.selectedInspectorSelectionModel();
      const entries = selection.entries.map(entry => ({ ...entry, locked: true }));
      h.setSection({ ...selection, entries, primary: entries[0] });
    } else h.scope.editable = false;
    const before = h.records();assert.equal(h.openCaptured({ collection, index: 0 }), true, h.calls.reports.map(String).join('\n'));
    assert.equal(h.ui().snapshot.editable, false);
    assert.equal(h.ui().execute({ kind: 'select-tab', tab: 'libraries' }), true, h.calls.reports.map(String).join('\n'));
    assert.equal(h.ui().ui.tab, 'libraries');
    const row = h.ui().snapshot.libraries.styleRows.find(value => value.id === h.provider.id);
    assert.equal(row.provider, true);assert.equal(row.enabled, false);assert.equal(row.applicationStatus, 'preview-only');
    assert.equal(h.ui().execute({ kind: 'open-definition', entryType: 'style', id: h.provider.id }), true);
    assert.equal(h.ui().ui.providerStyleViewerId, h.provider.id);
    assert.equal(h.ui().snapshot.nested.providerViewer.id, h.provider.id);
    assert.equal(h.ui().execute({ kind: 'select-tab', tab: 'custom' }), true);
    assert.equal(h.ui().ui.tab, 'custom');assert.equal(h.commandCalls(), 1);
    assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);assert.equal(h.calls.begin.length, 0);
    assert.equal(h.calls.persist.length, 0);assert.equal(h.sectionReads(), 1);assert.deepEqual(h.calls.reports, []);
    assert.equal(h.ui().execute({ kind: 'library-selection', entryType: 'style', id: h.provider.id }), false);
    assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);
  });
}
test('readonly adapter inspection denies missing, local, variable and hidden catalog destinations', () => {
  for (const kind of ['missing', 'local', 'variable', 'hidden', 'denied']) {
    const h = inspectionHarness();h.scope.editable = false;
    if (kind === 'local') h.catalog.styles[0] = { id: 'local-style', name: 'Local Style', type: 'FILL', fills: [{ type: 'SOLID', color: '#123456' }] };
    if (kind === 'denied') h.adapterNative.canInspect = () => false;
    assert.equal(h.openCaptured(), true, h.calls.reports.map(String).join("\n"));const before = h.records();
    if (kind === 'hidden') assert.equal(h.ui().updateUi({ librarySearch: 'no matching style name' }), true);
    const command = { kind: 'open-definition', entryType: kind === 'variable' ? 'variable' : 'style',
      id: kind === 'missing' ? 'missing' : kind === 'local' ? 'local-style' : h.provider.id };
    assert.equal(h.ui().execute(command), false, kind);assert.equal(h.commandCalls(), 0);
    assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);assert.deepEqual(h.calls.reports, []);
  }
});
test('readonly provider inspection rejects canonical definition/source replacement and capability reentry', () => {
  for (const mode of ['provider', 'source', 'actor-aba', 'native-gate']) {
    const h = inspectionHarness();h.scope.editable = false;assert.equal(h.openCaptured(), true, h.calls.reports.map(String).join("\n"));
    const before = h.records();
    if (mode === 'provider') h.catalog.styles[0] = { ...h.provider };
    else if (mode === 'source') h.documents.set('shape', { ...h.documents.get('shape') });
    else if (mode === 'actor-aba') h.scope.generation += 2;
    else h.adapterNative.canInspect = () => { h.scope.generation++;return true; };
    assert.equal(h.ui().execute({ kind: 'open-definition', entryType: 'style', id: h.provider.id }), false, mode);
    assert.equal(h.commandCalls(), 0);assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);
    assert.equal(h.ui().editorToken, null);assert.deepEqual(h.calls.reports, []);
  }
});

function definitionNavigationHarness() {
  const style = { id: 'local-fill-style', styleType: 'FILL', name: 'Surface/Local',
    fills: [{ type: 'SOLID', color: '#456789', opacity: 1 }] };
  const variable = { id: 'local-color', name: 'Color/Local', collectionId: 'colors', resolvedType: 'COLOR',
    valuesByMode: { day: { type: 'COLOR', color: { r: .2, g: .4, b: .6, a: 1 } } } };
  const catalog = { styles: [style], variables: [variable], collections: [{ id: 'colors', name: 'Colors',
    defaultModeId: 'day', modes: [{ id: 'day', name: 'Day' }] }] };
  const anchor = { nodeType: 1, isConnected: true, ownerDocument: {} };
  anchor.self = anchor; // A real DOM identity cannot enter any scalar UI snapshot.
  let namespace, destination = null;
  const calls = { staged: [], opened: [], closed: [], changed: [] };
  const navigation = {
    isCurrent: token => namespace?.isCurrent(token) === true,
    open: (token, trigger) => namespace.open(token, trigger),
    close: token => namespace.close(token),
  };
  const h = harness({ mixed: true, catalog, navigation,
    commandAllowed: (snapshot, intent) => ['open-definition', 'edit-definition'].includes(intent.command)
      && snapshot.sources.some(source => source.owner === intent.entryType && source.id === intent.id),
    commandFactory(ports, _env, native) {
      const readers = createInspectorPaintTargets({ ...native, dependencies: () => null });
      const contextCurrent = captured => Object.keys(captured).every(key => captured[key] === native.getContext()[key]);
      const destinationCurrent = captured => Object.keys(captured).filter(key => key !== 'editorEpoch')
        .every(key => captured[key] === native.getContext()[key]);
      function open(record, trigger, options) {
        assert.equal(trigger, anchor);assert.equal(options.isCurrent(), true);
        calls.opened.push(record);
        const session = { isCurrent: () => destination === session && options.scopeCurrent(),
          close: () => { if (destination === session) { calls.closed.push(record);destination = null; } } };
        destination = session;
        assert.equal(options.beforeRender(session), true);
        // Observe the real parent store retirement at the native render boundary.
        // Destination rendering/focus itself is covered in the native module suite.
        h.scope.editorEpoch++;h.ui().publish();
        assert.equal(options.isCurrent(), true);
        return session;
      }
      namespace = createInspectorPaintDefinitionNavigation({
        transfer: ports.transferDependencies, contextCurrent,
        readSource: readers.readSource,
        readSlot: (slot, context) => readers.readSlot(readers.readSource(slot.owner, slot.id, context), slot),
        readDependency(kind, id, context) {
          if (kind === 'page') return native.readPageRecord(id);
          if (kind === 'collection') return native.readCollection(id);
          return readers.readSource(kind, id, context);
        },
        readCatalog: native.readCatalog,
        canInspectSource: (_source, snapshot) => snapshot.context.available && contextCurrent(snapshot.context),
        canNavigate: source => source.record === (source.owner === 'style' ? style : variable),
        captureAnchor: (_snapshot, _target, _command, protocol) => protocol.anchor,
        anchorCurrent: value => value === anchor,
        destinationCurrent, openStyle: open, openVariable: open,
      });
      const stage = (snapshot, target, command, protocol) => {
        assert.equal(protocol.anchor, anchor);
        const result = namespace.stage(snapshot, target, command, protocol);
        if (result) calls.staged.push(result.navigationToken);
        return result;
      };
      return { 'open-definition': stage, 'edit-definition': stage };
    },
  });
  const router = createPaintEditorEngineRouter();router.register(['fills'], h.engine);h.ui().connect(router.engine);
  return { ...h, namespace, router, navigationCalls: calls, anchor, style, variable, catalog,
    destination: () => destination };
}

for (const entryType of ['style', 'variable']) {
  test(`real adapter/capture/dependency transfer/router/store opens exact ${entryType} after one-use unchanged ACK`, () => {
    const h = definitionNavigationHarness(), before = h.records();
    assert.equal(h.openCaptured(), true, h.calls.reports.map(String).join('\n'));
    assert.equal(h.ui().execute({ kind: entryType === 'style' ? 'edit-definition' : 'open-definition',
      entryType, id: h[entryType].id }, h.anchor), true, h.calls.reports.map(String).join('\n'));
    assert.equal(h.ui().editorToken, null);assert.equal(h.destination().isCurrent(), true);
    assert.deepEqual(h.navigationCalls.opened, [h[entryType]]);
    assert.deepEqual(h.navigationCalls.closed, []);
    assert.equal(h.namespace.open(h.navigationCalls.staged[0], h.anchor), false);
    assert.equal(h.destination().isCurrent(), true, 'Repeated consumption cannot close the destination');
    assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);assert.equal(h.calls.persist.length, 0);
    assert.equal(h.sectionReads(), 1);assert.doesNotThrow(() => JSON.stringify(h.ui()));
    h.scope.generation++;assert.equal(h.namespace.isCurrent(h.navigationCalls.staged[0]), false);
    assert.deepEqual(h.calls.reports, []);
  });
}

test('real navigation adopts own acknowledged record successors after field blur without duplicating history', () => {
  const h = definitionNavigationHarness();assert.equal(h.openCaptured(), true);
  assert.equal(h.ui().begin(hex), true);assert.equal(h.ui().setDraft('AABBCC'), true);
  const after = h.records();
  assert.equal(h.ui().execute({ kind: 'edit-definition', entryType: 'style', id: h.style.id }, h.anchor), true,
    h.calls.reports.map(String).join('\n'));
  assert.equal(h.count(), 1);assert.deepEqual(h.records(), after);assert.equal(h.sectionReads(), 1);
  assert.equal(h.destination().isCurrent(), true);assert.deepEqual(h.calls.reports, []);
});

test('real navigation rejects catalog replacement during post-ACK publication and preserves replacement identity', () => {
  const h = definitionNavigationHarness();assert.equal(h.openCaptured(), true);
  const before = h.records(), foreign = { ...h.style, name: 'Foreign style' };
  h.faults.publishUi = () => { h.catalog.styles[0] = foreign; };
  assert.equal(h.ui().execute({ kind: 'edit-definition', entryType: 'style', id: h.style.id }, h.anchor), false);
  assert.equal(h.navigationCalls.staged.length, 1);assert.deepEqual(h.navigationCalls.opened, []);
  assert.equal(h.namespace.isCurrent(h.navigationCalls.staged[0]), false);
  assert.equal(h.catalog.styles[0], foreign);assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);
  assert.equal(h.ui().editorToken, null);assert.deepEqual(h.calls.reports, []);
});
