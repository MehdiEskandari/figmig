import test from 'node:test';
import assert from 'node:assert/strict';
import { createInspectorPaintDefinitionNavigation } from './inspector-paint-definition-navigation.js';
import { createInspectorPaintCapture } from './inspector-paint-capture.js';
import { installedNative } from './inspector-appearance-native-test-support.mjs';
import { installCanvasPrototypeFlowsHarness, installInspectorStrokeHarness } from './inspector-session-test-support.mjs';
import { colorStylePreviewBackground } from './color-style-editor.js';
import { createNativeColorStyleEditor } from './native-color-style-editor.js';
import { createNativeVariableDefinitionEditor } from './native-variable-definition-editor.js';
import { createNativeVariablesManager } from './native-variables-manager.js';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { documentStyleDescription } from './document-style-metadata.js';
import * as utils from '../core/utils.js';

const {outputFiles}=await build({stdin:{contents:"export * from './src/features/variable-definition-editor/store';export * from './src/features/variables-manager/store';",resolveDir:fileURLToPath(new URL('..',import.meta.url))},bundle:true,write:false,platform:'node',format:'esm'});
const {createVariableDefinitionEditorStore,createVariablesManagerStore}=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);

const key = row => JSON.stringify([row.owner ?? row.kind, row.id]);
const slotKey = row => JSON.stringify([row.owner, row.id, row.collection, row.index]);
const request = Object.freeze({ collection: 'fills', index: 0 });
const styleCommand = Object.freeze({ kind: 'edit-definition', entryType: 'style', id: 'style' });
const variableCommand = Object.freeze({ kind: 'open-definition', entryType: 'variable', id: 'variable' });

function fixture() {
  const context = { scopeKey: 'file', documentId: 'doc', actorKey: 'actor', pageId: 'page', selectionKey: 'selected',
    routeKey: 'design', generation: 1, permissionEpoch: 1, editorEpoch: 1, available: true, editable: true };
  const paint = { type: 'SOLID', color: '#123456', opacity: 1 };
  const style = { id: 'style', styleType: 'FILL', name: 'Surface/Local', description: 'Authored description', fills: [paint] };
  const variable = { id: 'variable', collectionId: 'collection', resolvedType: 'COLOR', name: 'Color/Local' };
  const sources = [
    { owner: 'document', id: 'node', record: { id: 'node', pageId: 'page', parentId: 'parent', fills: [paint] }, version: 1 },
    { owner: 'document', id: 'parent', record: { id: 'parent', pageId: 'page' }, version: 1 },
    { owner: 'style', id: 'style', record: style, version: 1 },
    { owner: 'variable', id: 'variable', record: variable, version: 1 },
  ];
  const dependencies = [{ kind: 'collection', id: 'collection', record: { id: 'collection' }, version: 1 },
    { kind: 'page', id: 'page', record: { id: 'page' }, version: 1 }];
  const slots = [{ owner: 'document', id: 'node', collection: 'fills', index: 0, exists: true, item: paint, version: 1 }];
  const liveSources = new Map(sources.map(row => [key(row), row]));
  const liveDependencies = new Map(dependencies.map(row => [key(row), row]));
  const liveSlots = new Map(slots.map(row => [slotKey(row), row]));
  const catalog = { styles: [style], variables: [variable], collections: [dependencies[0].record] };
  const captured = { request, context: { ...context }, sources, slots,
    originals: sources.map(row => ({ ...row, record: structuredClone(row.record) })) };
  const transfer = { targets: [{ owner: 'document', id: 'node' }], primary: { owner: 'document', id: 'node' },
    parents: new Map([['["document","node"]', { owner: 'document', id: 'parent' }]]), dependencies,
    catalog: { styles: [sources[2]], variables: [sources[3]], collections: [dependencies[0]] } };
  const document = {}, calls = { ack: 0, opened: [], closed: [], order: [], reports: [] };
  const anchor = { nodeType: 1, isConnected: true, ownerDocument: document,
    getBoundingClientRect: () => ({ left: 700, right: 720, top: 320, bottom: 340 }),
    closest: () => ({ getBoundingClientRect: () => ({ left: 680, bottom: 620 }) }) };
  let parentCurrent = true, destinationEpoch = 1, activeDestination = null;
  const native = {
    transfer: () => transfer,
    contextCurrent: value => JSON.stringify(value) === JSON.stringify(context),
    readSource: (owner, id) => liveSources.get(key({ owner, id })) || null,
    readDependency: (kind, id) => liveDependencies.get(key({ kind, id })) || null,
    readSlot: slot => liveSlots.get(slotKey(slot)) || null,
    readCatalog: () => catalog, canInspectSource: () => true,
    canNavigate: definition => definition.record.deleted !== true,
    captureAnchor: (_snapshot, _target, _command, protocol) => protocol.anchor,
    anchorCurrent: value => value === anchor && value.ownerDocument === document,
    destinationCurrent: value => ['scopeKey', 'documentId', 'actorKey', 'pageId', 'routeKey', 'generation', 'permissionEpoch', 'editable']
      .every(name => value[name] === context[name]),
    openVariable: (record, trigger, options) => open(record, trigger, options),
    openStyle: (record, trigger, options) => open(record, trigger, options),
  };
  function open(record, trigger, options) {
    assert.equal(options.isCurrent(), true);assert.equal(trigger, anchor);
    calls.opened.push(record);calls.order.push('open');
    const revision = ++destinationEpoch;
    const session = { isCurrent: () => activeDestination === session && destinationEpoch === revision && options.scopeCurrent(),
      close: () => { if (session.isCurrent()) { calls.closed.push(record);activeDestination = null; } } };
    activeDestination = session;
    assert.equal(options.beforeRender(session), true);
    parentCurrent = false;context.editorEpoch++;
    assert.equal(options.isCurrent(), true, 'destination survives intentional parent retirement');
    return session;
  }
  const navigation = createInspectorPaintDefinitionNavigation(native);
  const protocol = { anchor, isCurrent: () => parentCurrent,
    acceptUnchanged() { calls.ack++;calls.order.push('ack');return parentCurrent; } };
  const stage = (command = styleCommand, snapshot = captured) => navigation.stage(snapshot, request, command, protocol);
  return { navigation, native, context, captured, transfer, style, variable, sources, dependencies, slots, liveSources,
    liveDependencies, liveSlots, catalog, anchor, protocol, calls, stage,
    retireParent: () => { parentCurrent = false; }, resetParent: () => { parentCurrent = true; },
    replaceDestination: () => { destinationEpoch++; } };
}

test('staging ACKs the captured definition without opening; exact anchor consumes once after acceptance', () => {
  const f = fixture(), before = structuredClone(f.captured), result = f.stage();
  assert.deepEqual(Object.keys(result), ['accepted', 'navigationToken']);
  assert.equal(f.calls.ack, 1);assert.deepEqual(f.calls.opened, []);
  assert.equal(f.navigation.isCurrent(result.navigationToken), true);
  assert.equal(f.navigation.open(result.navigationToken, f.anchor), true);
  assert.equal(f.calls.opened[0], f.style);assert.deepEqual(f.calls.order, ['ack', 'open']);
  assert.equal(f.navigation.open(result.navigationToken, f.anchor), false);
  assert.equal(f.navigation.isCurrent(result.navigationToken), true);
  f.navigation.close(result.navigationToken);assert.deepEqual(f.calls.closed, [f.style]);
  assert.equal(f.navigation.isCurrent(result.navigationToken), false);assert.deepEqual(f.captured, before);
});

test('canonical variable destination is pinned, while provider/non-FILL/foreign definitions reject before ACK', () => {
  const f = fixture(), result = f.stage(variableCommand);
  assert.equal(f.navigation.open(result.navigationToken, f.anchor), true);assert.equal(f.calls.opened[0], f.variable);
  for (const mutate of [v => { v.style.catalogOnly = true; }, v => { v.style.styleType = 'TEXT'; },
    v => { v.style.deleted = true; }, v => { v.style.id = 'other'; },
    v => { v.captured.sources = v.captured.sources.filter(row => row.owner !== 'style'); }]) {
    const value = fixture();mutate(value);assert.equal(value.stage(), false);assert.equal(value.calls.ack, 0);
  }
  assert.equal(f.stage({ ...styleCommand, id: 'uncaptured' }), false);
});

test('wrong, disconnected and foreign-document anchors permanently consume the pending ticket', () => {
  for (const mutate of [f => ({ ...f.anchor }), f => { f.anchor.isConnected = false;return f.anchor; },
    f => { f.anchor.ownerDocument = {};return f.anchor; }]) {
    const f = fixture(), result = f.stage();assert.equal(f.navigation.open(result.navigationToken, mutate(f)), false);
    f.anchor.isConnected = true;
    assert.equal(f.navigation.open(result.navigationToken, f.anchor), false);assert.deepEqual(f.calls.opened, []);
  }
});

test('source, slot, ancestor, catalog, definition and scope ABA retire before destination ownership', () => {
  for (const mutate of [
    f => { const old = f.liveSources.get('["document","node"]');f.liveSources.set(key(old), { ...old, version: 2 });return () => f.liveSources.set(key(old), old); },
    f => { const old = f.liveSources.get('["document","parent"]');f.liveSources.set(key(old), { ...old, record: { ...old.record } });return () => f.liveSources.set(key(old), old); },
    f => { const old = f.liveSources.get('["style","style"]');f.liveSources.set(key(old), { ...old, record: { ...old.record } });return () => f.liveSources.set(key(old), old); },
    f => { const old = f.liveSlots.get(slotKey(f.slots[0]));f.liveSlots.set(slotKey(old), { ...old, item: { ...old.item } });return () => f.liveSlots.set(slotKey(old), old); },
    f => { const old = f.liveDependencies.get('["page","page"]');f.liveDependencies.set(key(old), { ...old, version: 2 });return () => f.liveDependencies.set(key(old), old); },
    f => { f.catalog.variables.push({ id: 'new' });return () => f.catalog.variables.pop(); },
    f => { f.context.generation++;return () => f.context.generation--; },
    f => { f.context.actorKey = 'other';return () => { f.context.actorKey = 'actor'; }; },
  ]) {
    const f = fixture(), result = f.stage(), restore = mutate(f);
    assert.equal(f.navigation.isCurrent(result.navigationToken), false);restore();
    assert.equal(f.navigation.open(result.navigationToken, f.anchor), false);assert.deepEqual(f.calls.opened, []);
  }
});

test('rejected ACK, scope change during ACK and thrown ACK never deliver a ticket', () => {
  for (const fail of ['false', 'scope', 'throw']) {
    const f = fixture();f.protocol.acceptUnchanged = () => {
      if (fail === 'scope') { f.context.generation++;return true; }
      if (fail === 'throw') throw Error('terminal');return false;
    };
    if (fail === 'throw') assert.throws(() => f.stage(), /terminal/);else assert.equal(f.stage(), false);
    assert.deepEqual(f.calls.opened, []);
  }
});

test('failed native adoption and stale old close never close a newer same-ID destination', () => {
  const f = fixture(), result = f.stage();
  assert.equal(f.navigation.open(result.navigationToken, f.anchor), true);
  f.replaceDestination();f.navigation.close(result.navigationToken);assert.deepEqual(f.calls.closed, []);
  const value = fixture();value.native.openStyle = () => false;
  const failed = value.stage();assert.equal(value.navigation.open(failed.navigationToken, value.anchor), false);
  assert.equal(value.navigation.isCurrent(failed.navigationToken), false);
});

test('real Paint consume protocol expires after stage, independent ticket preserves the exact accepted closure', () => {
  const f = fixture();let result;
  const capture = createInspectorPaintCapture({ getContext: () => f.context,
    resolveTarget: () => ({ sources: f.sources, slots: f.slots }), readSource: f.native.readSource,
    readSlot: (_source, slot) => f.native.readSlot(slot), cloneRecord: (_owner, record) => structuredClone(record), canUse: () => true,
    consume(snapshot, _intent, protocol) {
      result = f.navigation.stage(snapshot, request, styleCommand, { ...protocol, anchor: f.anchor });return result?.accepted === true;
    } });
  const token = capture.capture(request);assert.ok(token);assert.equal(capture.consume(token, { kind: 'navigate' }), true);
  capture.release(token);assert.equal(f.navigation.isCurrent(result.navigationToken), true);
  assert.equal(f.navigation.open(result.navigationToken, f.anchor), true);
});

function nativeFixture() {
  const f = fixture(), frames = [], focus = [], renders = [];
  const root = { childNodes: [], innerHTML: '', querySelector(selector) {
    const present = selector === '[data-design-variable-editor]' ? this.innerHTML.includes('data-design-variable-editor') : false;
    return present ? { focus: () => focus.push(selector), select: () => focus.push('select') } : null;
  } };
  let colorEngine=null;
  const variableUi=createVariableDefinitionEditorStore(error=>assert.fail(String(error))),managerUi=createVariablesManagerStore(error=>assert.fail(String(error))),collection={id:'collection',name:'Collection',modes:[{id:'mode',name:'Mode'}]};
  const env = { inspectorPrototypeReady:false,inspectorPrototypeAttached:false,prototypePlayerSurface:false,versionHistory:{open:false}, nativeTextStyleEditor: null, nativeColorStyleEditor: null, nativeVariableDefinitionEditor:null,
    nativeVariablesManager:null,nativeVariableBindingCreation:null,variablesManagerOpenedFromRail:false,inspectorPageReady: false, state: { activeColorEditor: null,activeToolbarMode:'design' }, nodeById: new Map([[f.style.id, f.style]]), variableById: new Map([[f.variable.id, f.variable]]),
    variablesManagerSessionRevision: 0,variableDefinitionRevision:0,variableCollections:[collection],variables:[f.variable],variableCollectionById:new Map([[collection.id,collection]]),
    variableDefinitionStateForStorage:()=>({collections:[collection],variables:[f.variable]}),variableDefinitionStateSignature:JSON.stringify,
    capturedVariablesManagerScope: null,
    window: { innerWidth: 1200, innerHeight: 900, requestAnimationFrame: callback => frames.push(callback), FigmigEditorUI: { publishPaintEditor() {} } },
    el: { designFlyoutRoot: root, inspectorBody: { querySelector: () => null } }, cachedDesignFlyoutHtml: '',
    utils, CSS: { escape: value => value }, Node: { ELEMENT_NODE: 1 }, createNativeColorStyleEditor, createNativeVariableDefinitionEditor, createNativeVariablesManager, documentStyleDescription,
    fileHeaderContextKey: () => f.context.scopeKey, currentPage: () => ({id:f.context.pageId}),
    contextMenuIdentity: () => f.context.generation, viewerSessionAllowsMutation: () => f.context.editable, shortType:String,
    clonePaintList: structuredClone, colorStylePreviewBackground, figmaIconMarkup: () => '',
    assetPreviewUrlForPaint: () => '', paintDisplayColor: paint => paint.color, paintCssColorWithOpacity: paint => paint.color,
    colorHexToken: color => color.slice(1), syncEndpointMenuInitialScroll() {},
    inspectorUiValue: () => ({ tab: 'design' }), selectedNode: () => null, selectedLocalInspectorTarget: () => null,
    designFramePresetToolPanelIsActive: () => false, designPencilToolPanelIsActive: () => false, syncVariablesManagerRailTrigger() {},
    currentFileName:()=> 'Fixture',variableValueText:()=>'',designVariableValueLabel:()=>'',
    nextLocalVariableCollectionId:()=>assert.fail('unexpected create'),nextLocalVariableModeId:()=>assert.fail('unexpected create'),nextLocalVariableId:()=>assert.fail('unexpected create'),
    variableModeValueForBindingCreation:()=>assert.fail('unexpected binding'),completeVariablesManagerPendingBinding:()=>assert.fail('unexpected binding'),
    localHistory:{undo:[],redo:[]},commitVariablesManagerRecords:()=>assert.fail('unexpected write'),
  };
  installCanvasPrototypeFlowsHarness(env);
  Object.assign(env.window.FigmigEditorUI, {
    connectColorStyleEditor: engine => {colorEngine=engine;},
    publishColorStyleEditor: () => {env.colorPresentation=colorEngine?.read() || null;},
    disconnectColorStyleEditor: () => {colorEngine=null;env.colorPresentation=null;},
    connectVariableDefinitionEditor:engine=>variableUi.getState().connect(engine),
    publishVariableDefinitionEditor:()=>variableUi.getState().publish(),
    disconnectVariableDefinitionEditor:engine=>variableUi.getState().disconnect(engine),
    finishVariableDefinitionEditor:()=>variableUi.getState().finish(),
    connectVariablesManager:(engine,options)=>managerUi.getState().connect(engine,options),
    publishVariablesManager:()=>{managerUi.getState().publish();if(managerUi.getState().snapshot)renders.push('manager');},
    disconnectVariablesManager:engine=>managerUi.getState().disconnect(engine),finishVariablesManagerRename:()=>managerUi.getState().finishRename(),
    closeVariablesManagerMenus:()=>managerUi.getState().closeMenus(),
  });
  for (const name of ['escapeHtml', 'createNativeColorStyleDefinition', 'variablesManagerNativeContext', 'createNativeVariablesManagerDialog', 'createNativeVariableDefinitionDialog', 'openColorStyleEditor',
    'closeColorStyleEditor', 'openVariablesManager', 'closeVariablesManager', 'openVariablesManagerVariableEditor',
    'publishInspectorPage', 'renderDesignFlyouts']) env[name] = installedNative(name, env);
  env.createNativeColorStyleDefinition();
  env.createNativeVariablesManagerDialog();
  env.createNativeVariableDefinitionDialog();
  f.native.openStyle = (record, anchor, options) => env.openColorStyleEditor(record, anchor, options);
  f.native.openVariable = (record, anchor, options) => env.openVariablesManagerVariableEditor(record.id, anchor,
    { ...options, expectedVariable: record, openManager: true });
  return { ...f, env, root, frames, focus, renders, variableUi, managerUi, flush: () => { while (frames.length) frames.shift()(); } };
}

test('actual guarded native style open publishes the shared form without synthetic activeColorEditor or duplicate native UI', () => {
  const f = nativeFixture(), before = structuredClone(f.style), result = f.stage();
  assert.equal(f.navigation.open(result.navigationToken, f.anchor), true);
  assert.equal(f.env.state.activeColorEditor, null);assert.equal(f.root.innerHTML,'');
  assert.equal(f.env.colorPresentation.snapshot.name,f.style.name);assert.equal(f.env.colorPresentation.snapshot.description,f.style.description);
  assert.equal(f.env.colorPresentation.position.left,376);assert.equal(f.env.colorPresentation.position.top,356);
  f.flush();assert.deepEqual(f.focus, []); // Real React focus is exercised by the portal and browser suites.
  const next = { ...f.style, name: 'Own rename' };f.env.nodeById.set(next.id, next);f.env.nativeColorStyleEditor.reconcile();
  f.env.renderDesignFlyouts();assert.equal(f.navigation.isCurrent(result.navigationToken), true);
  assert.equal(f.env.colorPresentation.snapshot.name,'Own rename');assert.deepEqual(f.style, before);
  f.navigation.close(result.navigationToken);assert.equal(f.env.colorPresentation, null);
});

test('actual guarded variable navigation opens its collection and resets the real editor with native positioning', () => {
  const f = nativeFixture();f.variableUi.setState({tab:'scope',aliasSearch:'old',codeExpanded:true});f.managerUi.setState({menu:'collection-options'});
  const result = f.stage(variableCommand);assert.equal(f.navigation.open(result.navigationToken, f.anchor), true);
  assert.equal(f.env.state.variablesManagerOpen, true);assert.equal(f.managerUi.getState().selectedCollectionId, 'collection');
  assert.equal(f.variableUi.getState().snapshot.id,'variable');assert.equal(f.variableUi.getState().tab,'details');
  assert.equal(f.variableUi.getState().aliasSearch,'');assert.equal(f.managerUi.getState().menu,null);assert.equal(f.variableUi.getState().codeExpanded,false);
  assert.deepEqual(f.variableUi.getState().position,{left:439,top:331});
  assert.ok(f.renders.length&&f.renders.every(value=>value==='manager'));f.flush();assert.deepEqual(f.focus,[],'React owns dialog focus; native queues no old form carrier');
  f.navigation.close(result.navigationToken);assert.equal(f.env.state.variablesManagerOpen, false);
});

test('actual native destination scope retirement clears standalone UI and fences queued focus', () => {
  for (const command of [styleCommand, variableCommand]) {
    const f = nativeFixture(), result = f.stage(command);assert.equal(f.navigation.open(result.navigationToken, f.anchor), true);
    f.context.generation++;f.env.renderDesignFlyouts();f.flush();
    assert.deepEqual(f.focus, []);assert.equal(f.navigation.isCurrent(result.navigationToken), false);
    assert.equal(f.env.colorPresentation ?? null, null);assert.equal(!!f.env.state.variablesManagerOpen, false);
    assert.equal(f.root.innerHTML, '');
  }
});

test('actual Inspector scope publication retires destinations on access loss before access can return', () => {
  for (const command of [styleCommand, variableCommand]) {
    const f = nativeFixture(), result = f.stage(command);
    assert.equal(f.navigation.open(result.navigationToken, f.anchor), true);
    let publications = 0;
    for (const name of ['publishInspectorPosition', 'publishInspectorLayout', 'publishInspectorAppearance', 'publishInspectorFill']) {
      f.env[name] = () => { publications++; };
    }
    installInspectorStrokeHarness(f.env);
    f.env.publishInspectorSections = installedNative('publishInspectorSections', f.env);
    f.context.editable = false;
    f.env.publishInspectorSections();
    assert.equal(publications, 4);assert.equal(f.root.innerHTML, '');
    f.context.editable = true;
    f.env.publishInspectorSections();f.flush();
    assert.equal(f.navigation.isCurrent(result.navigationToken), false);
    assert.equal(f.env.colorPresentation ?? null, null);assert.equal(!!f.env.state.variablesManagerOpen, false);
    assert.deepEqual(f.focus, []);
  }
});

test('actual same-ID reopen fences old close/focus while native no-options callers preserve true result', () => {
  const f = nativeFixture(), first = f.stage();assert.equal(f.navigation.open(first.navigationToken, f.anchor), true);
  const options = { isCurrent: () => true, scopeCurrent: () => true, beforeRender: () => true };
  const newer = f.env.openColorStyleEditor(f.style, f.anchor, options);assert.equal(newer.isCurrent(), true);
  f.navigation.close(first.navigationToken);assert.ok(f.env.colorPresentation);f.flush();
  assert.deepEqual(f.focus, []);
  f.env.state.activeColorEditor = { collection: 'fills', index: 0 };
  // A normal native entrance still returns its legacy boolean. Its surrounding
  // picker render is not under test; no retained standalone ownership is forged.
  f.env.renderDesignFlyouts = () => {};
  assert.equal(f.env.openColorStyleEditor(f.style, f.anchor), true);
  assert.equal(f.env.openVariablesManagerVariableEditor('variable', f.anchor), true);
});

test('readonly inspection can navigate without granting a paint mutation capability', () => {
  const f = fixture();f.context.editable = false;f.captured.context.editable = false;
  f.sources[0].record.locked = true;
  const result = f.stage();assert.equal(result.accepted, true);
  assert.equal(f.navigation.open(result.navigationToken, f.anchor), true);
  assert.equal(f.sources[0].record.locked, true);assert.equal(f.calls.ack, 1);
});

test('actual rejected or throwing destination adoption cleans only its installed draft without queued focus', () => {
  for (const kind of ['style', 'variable']) for (const throws of [false, true]) {
    const f = nativeFixture();
    const options = { isCurrent: () => true, scopeCurrent: () => true,
      beforeRender() { if (throws) throw Error('adoption');return false; },
      expectedVariable: f.variable, openManager: true };
    const open = () => kind === 'style' ? f.env.openColorStyleEditor(f.style, f.anchor, options)
      : f.env.openVariablesManagerVariableEditor(f.variable.id, f.anchor, options);
    if (throws) assert.throws(open, /adoption/);else assert.equal(open(), false);
    f.flush();assert.deepEqual(f.focus, []);assert.equal(f.env.colorPresentation ?? null, null);
    assert.equal(!!f.env.state.variablesManagerOpen, false);
  }
});

test('actual reentrant same-ID open is not cleared by the older failed adoption', () => {
  for (const kind of ['style', 'variable']) {
    const f = nativeFixture();let newer;
    const make = beforeRender => ({ isCurrent: () => true, scopeCurrent: () => true, beforeRender,
      expectedVariable: f.variable, openManager: true });
    const open = options => kind === 'style' ? f.env.openColorStyleEditor(f.style, f.anchor, options)
      : f.env.openVariablesManagerVariableEditor(f.variable.id, f.anchor, options);
    assert.equal(open(make(() => { newer = open(make(() => true));return false; })), false);
    assert.equal(newer.isCurrent(), true);f.flush();
    assert.deepEqual(f.focus, []);
    if(kind==='style')assert.equal(f.env.colorPresentation.snapshot.styleId,f.style.id);
  }
});
