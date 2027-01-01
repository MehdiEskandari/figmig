/** Actual main Prototype context, cancellation, pointer and deferred-command
 * boundaries plus the real native adapter/coordinator. DOM hit classification,
 * selection projection, transport and React draft cleanup are explicit fixture
 * ports. No mounted UI, full native install or canvas claims follow from this.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { createInspectorPrototypeReactAdapter } from './inspector-prototype-react-adapter.js';
import { createInspectorSessionCoordinator } from './inspector-session-coordinator.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const declarations = ['publishInspectorPrototype', 'requestInspectorPrototypeCancellation',
  'withInspectorPrototypeWrite', 'cancelInspectorPrototypeBeforeTransition',
  'getInspectorPrototypeContext', 'readInspectorPrototypeSelection',
  'retireInspectorPrototypeBeforePointerTransition', 'deferInspectorPrototypeCommand'];
const clone = value => structuredClone(value);

test('actual main-panel carrier leaves section ownership to the permanent React slot',()=>{
 const render=Function(`return (${viewerFunctionSource(source,'renderPrototypePanel')});`)();
 assert.equal(render(),'<div class="design-panel prototype-panel"><div data-inspector-react-slot="prototype" style="display:contents"></div></div>');
});

test('actual Prototype flyout routing has no legacy fallback and preserves native opening anchors for React',()=>{
 for(const reactOwned of [false,true]) for(const entrance of ['sidebar','canvas','none']){
  const rect={left:1175,top:283,width:230,height:24},html=[];
  const state={prototypeInteractionEditor:entrance==='none'?null:{nodeId:'screen',interactionId:'interaction',...(entrance==='canvas'?{canvasAnchor:{x:420,y:310}}:{})},activeColorEditor:{},activeDesignMenu:{}};
  const opening=state.prototypeInteractionEditor;
  for(const name of ['prototypeDeviceMenuOpen','prototypeDeviceModelMenuOpen','prototypeDismissedHints','prototypeSettingsExpanded','prototypeFlowTitleEditing','prototypeFlowDestinationMenuOpen','prototypeFlowDescriptionEditor','prototypeScrollMenu','prototypeInteractionMenu','prototypeInteractionShiftHidden'])Object.defineProperty(state,name,{get(){throw Error(`Retired UI field read ${name}`);},set(){throw Error(`Retired UI field written ${name}`);}});
  const flyout={childNodes:[],querySelector:()=>null,set innerHTML(value){html.push(value);},get innerHTML(){return html.at(-1)||'';}};
  const env={state,window:{FigmigEditorUI:reactOwned?{}:null},nativeColorStyleEditor:null,nativeVariablesManager:null,nativeVariableDefinitionEditor:null,nativeVariableBindingCreation:null,nativeTextStyleEditor:null,capturedVariablesManagerScope:null,cachedDesignFlyoutHtml:'before',
   publishInspectorPage(){},publishInspectorPrototype(){throw Error('Layout must not publish Prototype UI');},
   syncEndpointMenuInitialScroll(){},selectedNode:()=>null,selectedLocalInspectorTarget:()=>null,inspectorUiValue:()=>({tab:'prototype'}),CSS:{escape:String},
   el:{designFlyoutRoot:flyout,inspectorBody:{querySelector:()=>entrance==='sidebar'?{getBoundingClientRect:()=>rect}:null}},
  };
  Function('env',`with(env){return (${viewerFunctionSource(source,'renderDesignFlyouts')});}`)(env)();
  assert.equal(state.activeColorEditor,null);assert.equal(state.activeDesignMenu,null);
  assert.strictEqual(state.prototypeInteractionEditor,opening);
  assert.deepEqual(html,['']);
 }
});

function harness() {
  const page = { id: 'page', name: 'Page' };
  const node = { id: 'first', pageId: page.id, type: 'FRAME', name: 'First', privateRecord: { keep: true } };
  const selectionEntry = { owner: 'document', sourceId: node.id, key: 'document:first', record: node,
    inspectorNode: node, layerVirtual: false };
  const selection = { entries: [selectionEntry], primary: selectionEntry, isMulti: false };
  const events = [], microtasks = [], identities = new WeakMap(), bodyClasses = new Set();let sequence = 0;
  const env = {
    inspectorPrototypeReady: true, inspectorPrototypeAttached: true, inspectorPrototypeEpoch: 0,
    inspectorPrototypeWriting: 0, inspectorPrototypeCancelPending: false, inspectorPrototypeCancelQueued: false,
    inspectorPrototypeNavigationSequence: 0, inspectorPrototypeDisplayNodes: new Map(),
    nativeInspectorPrototype: null, prototypePlayerSurface: false,
    inspectorAppearanceEpoch: 4, variableDefinitionRevision: 3, pageSwitchSettleToken: 5,
    initialNodeById: new Map([[node.id, clone(node)]]), nodeById: new Map([[node.id, node]]),
    recordVersions: new Map([['document:first', '7:0:0']]),
    state: { pageId: page.id, selectedId: node.id, selectedLayerTreeId: 'document:first',
      selectedLayerTreeIds: ['document:first'], activeLocalObjectId: null, activeMoveTool: 'move',
      activeTool: 'move', activeToolbarMode: 'design', vectorEditNodeId: null, localVectorEditObjectId: null,
      draftObject: null, pageSwitchSettling: false, uiMinimized: false },
    viewerContext: { documentId: 'document', me: { id: 'actor' } },
    actorEpoch: 2, fileScope: 'file-scope', page, selection, ui: { tab: 'prototype' }, applyingRealtimeUpdate: false,
    versionHistory: { open: false }, localHistory: { applying: false }, readonly: false,
    currentPage: () => env.page,
    inspectorUiValue: () => env.ui,
    viewerSessionAllowsMutation: () => !env.readonly,
    fileHeaderContextKey: () => env.fileScope,
    selectedInspectorSelectionModel: () => env.selection,
    readInspectorPositionTarget: (owner, id) => ({ version: env.recordVersions.get(`${owner}:${id}`) || '0:0:0' }),
    contextMenuIdentity(value) {
      if (!value || typeof value !== 'object') return 0;
      if (!identities.has(value)) identities.set(value, ++sequence);return identities.get(value);
    },
    canPanViewportWithEvent: event => event.pan === true,
    el: { sidebar: { contains: element => element?.insideSidebar === true } },
    queueMicrotask: callback => { microtasks.push(callback); },
    document: { body: { classList: { contains: value => bodyClasses.has(value), add: value => bodyClasses.add(value), remove: value => bodyClasses.delete(value) } } },
    window: {
      FigmaViewerSessionAccess: { role: 'editor', mode: 'edit' },
      FigmaViewerComments: { service: { getScopeEpoch: () => env.actorEpoch } },
      FigmigEditorUI: {
        cancelInspectorPrototypeInteractions() { events.push({ kind: 'clear-drafts', epoch: env.inspectorPrototypeEpoch }); },
        publishInspectorPrototype() { events.push({ kind: 'publish', epoch: env.inspectorPrototypeEpoch }); },
      },
    },
  };
  for (const name of declarations) {
    env[name] = Function('env', `with (env) { ${viewerFunctionSource(source, name)};return ${name}; }`)(env);
  }
  function flush() {
    let turns = 0;
    while (microtasks.length) { assert.ok(turns++ < 20, 'Fixture microtask queue must settle');microtasks.shift()(); }
  }
  function adapter(executeNative) {
    const native = createInspectorPrototypeReactAdapter({
      getContext: env.getInspectorPrototypeContext,
      readSource() {
        const currentNode = env.nodeById.get(node.id);
        return { page: env.page, node: currentNode, topology: 'page:first', records: [
          { owner: 'page', id: page.id, record: env.page, version: 'page-v1', fingerprint: JSON.stringify(env.page) },
          { owner: 'document', id: node.id, record: currentNode,
            version: env.recordVersions.get('document:first'), fingerprint: JSON.stringify(currentNode) },
        ] };
      },
      project() { return { visible: true, editable: env.getInspectorPrototypeContext().editable,
        startingPoint: { editable: true }, flows: [{ nodeId: node.id, name: 'Flow' }],
        node: { id: node.id, editable: true, makeVisible: true } }; },
      withWrite: env.withInspectorPrototypeWrite,
      executeNative: executeNative || (() => true), closeTransient: () => true, layout() {},
    });
    env.nativeInspectorPrototype = native;
    const token = native.capture();assert.ok(token);
    const abort = new AbortController();
    const operation = { sectionToken: token, signal: abort.signal, isCurrent: () => native.isCurrent(token) };
    return { native, token, operation, abort };
  }
  return { env, page, node, selectionEntry, selection, events, microtasks, flush, adapter };
}

/** These surfaces deliberately fixture the DOM .closest/contains ports. The
 * installed pointer owner itself decides which returned carriers transition. */
function pointer(surface, options = {}) {
  const elements = {
    layer: surface === 'layer' || surface === 'row-control' ? { insideSidebar: options.insideSidebar !== false,
      dataset: { nodeId: options.treeId || 'document:other' } } : null,
    rowControl: surface === 'row-control' ? {} : null,
    page: surface === 'page' ? {} : null,
    tab: surface === 'tab' ? { disabled: options.disabled === true,
      dataset: { inspectorTab: options.tab || 'design' } } : null,
    route: surface === 'route' ? { disabled: options.disabled === true } : null,
    mode: surface === 'mode' || surface === 'mode-label' ? { disabled: options.disabled === true,
      value: options.mode || 'motion' } : null,
    canvas: ['canvas', 'input', 'comment', 'pan'].includes(surface) ? {} : null,
    canvasEditor: surface === 'input' || surface === 'comment' ? {} : null,
  };
  const target = { closest(selector) {
    if (selector === '.layer-row[data-node-id]') return elements.layer;
    if (selector.startsWith('.layer-row-control,')) return elements.rowControl;
    if (selector.startsWith('#page-tabs ')) return elements.page;
    if (selector === '.inspector-tab[data-inspector-tab]') return elements.tab;
    if (selector.startsWith('button[data-sidebar-mode]')) return elements.route;
    if (selector === '.quick-toolbar-mode-option') return surface === 'mode-label'
      ? { querySelector: () => elements.mode } : null;
    if (selector === 'input[data-toolbar-mode-option]') return surface === 'mode' ? elements.mode : null;
    if (selector === '#scene-stage') return elements.canvas;
    if (selector.startsWith('input,textarea,')) return elements.canvasEditor;
    return null;
  } };
  const event = { target, button: options.button ?? 0, shiftKey: options.shiftKey === true,
    metaKey: options.metaKey === true, ctrlKey: options.ctrlKey === true, pan: surface === 'pan',
    prevented: false, stopped: false,
    preventDefault() { this.prevented = true; }, stopImmediatePropagation() { this.stopped = true; } };
  return event;
}

test('main context exposes only exact scalar scope keys and omits UI draft/write/scene revisions', () => {
  const h = harness(), value = h.env.getInspectorPrototypeContext();
  assert.deepEqual(Object.keys(value).sort(), ['scopeKey', 'documentId', 'actorKey', 'pageId', 'routeKey',
    'selectionKey', 'generation', 'permissionEpoch', 'permissionKey', 'editorEpoch', 'variableRevision', 'initialIdentity', 'available', 'editable'].sort());
  assert.equal(value.scopeKey, 'file-scope:2');assert.equal(value.documentId, 'document');
  assert.equal(value.actorKey, 'actor:2');assert.equal(value.pageId, 'page');assert.equal(value.routeKey, 'prototype:design:move');
  assert.equal(value.generation, 5);assert.equal(value.permissionEpoch, 4);assert.equal(value.editorEpoch, 0);
  assert.equal(value.variableRevision, 3);assert.equal(value.available, true);assert.equal(value.editable, true);
  assert.equal(value.permissionKey, JSON.stringify(['editor', 'edit', false, true, false]));
  assert.ok(Object.values(value).every(item => item == null || ['boolean', 'string', 'number'].includes(typeof item)));
  h.env.state.prototypeInteractionEditor = { nodeId: h.node.id, interactionId: 'row' };
  h.env.inspectorPrototypeWriting = 1;
  h.env.documentContentRevision = 100;
  assert.deepEqual(h.env.getInspectorPrototypeContext(), value);
});

for (const permission of ['role', 'mode', 'readonly-class', 'mutation-allowed', 'realtime-applying']) {
  test(`actual main permission receipt retires ${permission} before a captured command can write`, () => {
    const h = harness();let writes = 0;
    const a = h.adapter(() => { writes++;return true; }), before = h.env.getInspectorPrototypeContext();
    if (permission === 'role') h.env.window.FigmaViewerSessionAccess.role = 'owner';
    if (permission === 'mode') h.env.window.FigmaViewerSessionAccess.mode = 'inspect';
    if (permission === 'readonly-class') h.env.document.body.classList.add('viewer-mode-readonly');
    if (permission === 'mutation-allowed') h.env.readonly = true;
    if (permission === 'realtime-applying') h.env.applyingRealtimeUpdate = true;
    const next = h.env.getInspectorPrototypeContext();
    assert.notEqual(next.permissionKey, before.permissionKey);
    assert.equal(next.permissionEpoch, before.permissionEpoch, 'permission changes cannot depend on an appearance epoch bump');
    assert.equal(a.native.isCurrent(a.token), false);
    assert.equal(a.native.execute(a.token, { kind: 'flow-rename', value: 'Stale permission' }, a.operation), false);
    assert.equal(writes, 0);assert.deepEqual(h.events, []);
  });
}

test('main permission role fallback is explicit when the session access service is absent', () => {
  const h = harness();h.env.window.FigmaViewerSessionAccess = null;h.env.viewerContext.yourRole = 'viewer';
  h.env.readonly = true;
  assert.equal(h.env.getInspectorPrototypeContext().permissionKey, JSON.stringify(['viewer', '', false, false, false]));
  assert.equal(h.env.getInspectorPrototypeContext().editable, false);
});

for (const gate of ['ready', 'attached', 'player', 'settling', 'minimized', 'version-history', 'applying-history', 'tab', 'toolbar', 'page']) {
  test(`Prototype availability fails closed for ${gate}`, () => {
    const h = harness();
    if (gate === 'ready') h.env.inspectorPrototypeReady = false;
    if (gate === 'attached') h.env.inspectorPrototypeAttached = false;
    if (gate === 'player') h.env.prototypePlayerSurface = true;
    if (gate === 'settling') h.env.state.pageSwitchSettling = true;
    if (gate === 'minimized') h.env.state.uiMinimized = true;
    if (gate === 'version-history') h.env.versionHistory.open = true;
    if (gate === 'applying-history') h.env.localHistory.applying = true;
    if (gate === 'tab') h.env.ui.tab = 'design';
    if (gate === 'toolbar') h.env.state.activeToolbarMode = 'motion';
    if (gate === 'page') h.env.page = null;
    const value = h.env.getInspectorPrototypeContext();assert.equal(value.available, false);assert.equal(value.editable, false);
  });
}

test('read-only and synthetic selection preserve available presentation while denying document mutation permission', () => {
  const h = harness();h.env.readonly = true;h.env.state.activeLocalObjectId = 'local';
  assert.equal(h.env.getInspectorPrototypeContext().available, true);assert.equal(h.env.getInspectorPrototypeContext().editable, false);
});

test('context distinguishes all selection carriers including same-ID draft and points replacements', () => {
  for (const key of ['selectedId', 'selectedLayerTreeId', 'selectedLayerTreeIds', 'activeLocalObjectId',
    'activeMoveTool', 'vectorEditNodeId', 'localVectorEditObjectId', 'draftObject', 'draft-points']) {
    const h = harness();h.env.state.draftObject = { id: 'draft', points: [{ x: 1, y: 2 }] };
    const before = h.env.getInspectorPrototypeContext();
    if (key === 'selectedLayerTreeIds') h.env.state[key] = ['document:first', 'document:other'];
    else if (key === 'draftObject') h.env.state.draftObject = clone(h.env.state.draftObject);
    else if (key === 'draft-points') h.env.state.draftObject.points = clone(h.env.state.draftObject.points);
    else h.env.state[key] = 'changed';
    assert.notEqual(h.env.getInspectorPrototypeContext().selectionKey, before.selectionKey, key);
  }
});

test('native cancellation invalidates receipt before React draft cleanup can synchronously blur', () => {
  const h = harness();let commands = 0, blurAccepted = true;
  const a = h.adapter(() => { commands++;return true; });
  h.env.inspectorPrototypeDisplayNodes.set('local:first', { cached: true });
  h.env.window.FigmigEditorUI.cancelInspectorPrototypeInteractions = () => {
    assert.equal(h.env.inspectorPrototypeEpoch, 1);assert.equal(a.native.isCurrent(a.token), false);
    blurAccepted = a.native.execute(a.token, { kind: 'flow-rename', value: 'Late blur' }, a.operation);
    h.events.push({ kind: 'clear-drafts', epoch: h.env.inspectorPrototypeEpoch });
  };
  assert.equal(h.env.cancelInspectorPrototypeBeforeTransition(), true);
  assert.equal(blurAccepted, false);assert.equal(commands, 0);assert.equal(h.env.inspectorPrototypeDisplayNodes.size, 0);
  assert.deepEqual(h.events, [{ kind: 'clear-drafts', epoch: 1 }]);
});

test('foreign coordinator request fences pre-ACK authority immediately and cleans drafts only after held writer closes', () => {
  const h = harness(), coordinator = createInspectorSessionCoordinator();let acceptedPrepare, currentAfter, installingAfter;
  const a = h.adapter((_source, _command, metadata) => {
    const after = { ...h.node, name: 'Own proposed record' };
    acceptedPrepare = metadata.prepareInstall([{ owner: 'document', id: h.node.id, before: h.node,
      after, afterVersion: '8:0:0' }]);assert.equal(metadata.isInstallingCurrent(), true);
    assert.equal(coordinator.beforeMutation({ interactionId: 'foreign' }), false);
    currentAfter = metadata.isCurrent();installingAfter = metadata.isInstallingCurrent();
    assert.equal(h.env.inspectorPrototypeEpoch, 1);assert.equal(h.env.inspectorPrototypeCancelPending, true);
    assert.equal(h.events.length, 0);return false;
  });
  coordinator.register('prototype', { interactionId: a.native.interaction,
    writing: () => h.env.inspectorPrototypeWriting > 0,
    requestCancel: h.env.requestInspectorPrototypeCancellation, cancel: h.env.cancelInspectorPrototypeBeforeTransition });
  assert.equal(a.native.execute(a.token, { kind: 'flow-rename', value: 'Next' }, a.operation), false);
  assert.equal(acceptedPrepare, true);assert.equal(currentAfter, false);assert.equal(installingAfter, false);
  assert.equal(a.native.interaction(), null);assert.equal(h.env.inspectorPrototypeWriting, 0);
  assert.equal(h.microtasks.length, 1);assert.equal(h.events.length, 0);
  h.flush();assert.equal(h.env.inspectorPrototypeCancelPending, false);assert.equal(h.env.inspectorPrototypeCancelQueued, false);
  assert.deepEqual(h.events.map(event => [event.kind, event.epoch]), [['clear-drafts', 2], ['publish', 2]]);
  assert.equal(h.env.nodeById.get(h.node.id), h.node);
});

test('exact own coordinator token bypasses cancellation without confusing document interaction identity', () => {
  const h = harness(), coordinator = createInspectorSessionCoordinator();
  const a = h.adapter((_source, _command, metadata) => {
    assert.equal(coordinator.beforeMutation(metadata), true);
    assert.equal(metadata.interactionId, a.native.interaction());return true;
  });
  coordinator.register('prototype', { interactionId: a.native.interaction,
    writing: () => h.env.inspectorPrototypeWriting > 0,
    requestCancel: h.env.requestInspectorPrototypeCancellation, cancel: h.env.cancelInspectorPrototypeBeforeTransition });
  assert.equal(a.native.execute(a.token, { kind: 'flow-rename', value: 'Next' }, a.operation), true);
  assert.equal(h.env.inspectorPrototypeEpoch, 0);assert.equal(h.env.inspectorPrototypeCancelPending, false);
  assert.equal(h.microtasks.length, 0);assert.deepEqual(h.events, []);
});

test('nested writer cancellation coalesces cleanup and survives a callback exception', () => {
  const h = harness();
  assert.throws(() => h.env.withInspectorPrototypeWrite(() => {
    assert.equal(h.env.inspectorPrototypeWriting, 1);
    h.env.withInspectorPrototypeWrite(() => {
      assert.equal(h.env.inspectorPrototypeWriting, 2);h.env.requestInspectorPrototypeCancellation();
      h.env.requestInspectorPrototypeCancellation();assert.equal(h.env.inspectorPrototypeEpoch, 1);
    });
    assert.equal(h.microtasks.length, 0);assert.equal(h.env.inspectorPrototypeWriting, 1);throw new Error('writer failure');
  }), /writer failure/);
  assert.equal(h.env.inspectorPrototypeWriting, 0);assert.equal(h.microtasks.length, 1);assert.deepEqual(h.events, []);
  h.flush();assert.deepEqual(h.events.map(event => event.kind), ['clear-drafts', 'publish']);
  assert.equal(h.env.inspectorPrototypeCancelQueued, false);assert.equal(h.env.inspectorPrototypeCancelPending, false);
});

for (const kind of ['flow-select', 'make']) {
  test(`${kind} dispatch waits for actual adapter-held transaction and main writer closure`, () => {
    const h = harness();let callbacks = 0;
    const a = h.adapter((_source, _command, _metadata, operation) => {
      assert.ok(a.native.interaction());assert.equal(h.env.inspectorPrototypeWriting, 1);
      return h.env.deferInspectorPrototypeCommand(operation, h.node, () => {
        assert.equal(a.native.interaction(), null);assert.equal(h.env.inspectorPrototypeWriting, 0);
        callbacks++;h.events.push({ kind: 'dispatch' });
      });
    });
    assert.equal(a.native.execute(a.token, kind === 'make' ? { kind } : { kind, nodeId: h.node.id }, a.operation), true);
    assert.equal(callbacks, 0);assert.equal(h.microtasks.length, 1);assert.equal(a.native.interaction(), null);
    h.flush();assert.equal(callbacks, 1);assert.deepEqual(h.events, [{ kind: 'dispatch' }]);
  });
}

for (const fault of ['pending-cancel', 'writing', 'held-native', 'sequence', 'operation', 'foreign-record',
  'actor', 'document', 'page', 'route', 'generation', 'permission', 'editor', 'variable', 'initial-source', 'selection']) {
  test(`deferred command drops ${fault} without navigating or opening Make`, () => {
    const h = harness();let calls = 0, operationCurrent = true;
    assert.equal(h.env.deferInspectorPrototypeCommand({ isCurrent: () => operationCurrent }, h.node, () => calls++), true);
    if (fault === 'pending-cancel') h.env.inspectorPrototypeCancelPending = true;
    if (fault === 'writing') h.env.inspectorPrototypeWriting = 1;
    if (fault === 'held-native') h.env.nativeInspectorPrototype = { interaction: () => 'held' };
    if (fault === 'sequence') h.env.inspectorPrototypeNavigationSequence++;
    if (fault === 'operation') operationCurrent = false;
    if (fault === 'foreign-record') h.env.nodeById.set(h.node.id, clone(h.node));
    if (fault === 'actor') h.env.actorEpoch++;
    if (fault === 'document') h.env.viewerContext.documentId = 'other-document';
    if (fault === 'page') h.env.state.pageId = 'other-page';
    if (fault === 'route') h.env.state.activeTool = 'other-tool';
    if (fault === 'generation') h.env.pageSwitchSettleToken++;
    if (fault === 'permission') h.env.inspectorAppearanceEpoch++;
    if (fault === 'editor') h.env.inspectorPrototypeEpoch++;
    if (fault === 'variable') h.env.variableDefinitionRevision++;
    if (fault === 'initial-source') h.env.initialNodeById = new Map(h.env.initialNodeById);
    if (fault === 'selection') h.env.state.selectedLayerTreeIds = ['document:other'];
    h.flush();assert.equal(calls, 0);
  });
}

test('deferred command uses actual adapter fingerprint guards against same-reference foreign edits', () => {
  const h = harness();let calls = 0;
  const a = h.adapter((_source, _command, _metadata, operation) =>
    h.env.deferInspectorPrototypeCommand(operation, h.node, () => calls++));
  assert.equal(a.native.execute(a.token, { kind: 'make' }, a.operation), true);
  h.node.privateRecord.foreign = true;h.flush();assert.equal(calls, 0);assert.equal(a.native.isCurrent(a.token), false);
});

test('pointer retirement invalidates native authority before draft blur on a different Layers row', () => {
  const h = harness();let blurCommands = 0;
  const a = h.adapter(() => { blurCommands++;return true; });
  h.env.window.FigmigEditorUI.cancelInspectorPrototypeInteractions = () => {
    assert.equal(h.env.inspectorPrototypeEpoch, 1);
    assert.equal(a.native.execute(a.token, { kind: 'flow-rename', value: 'Late' }, a.operation), false);
    h.events.push({ kind: 'clear-drafts' });
  };
  const event = pointer('layer');h.env.retireInspectorPrototypeBeforePointerTransition(event);
  assert.equal(blurCommands, 0);assert.equal(h.env.inspectorPrototypeEpoch, 1);
  assert.equal(event.prevented, false);assert.equal(event.stopped, false);assert.equal(h.events.length, 1);
});

for (const surface of ['page', 'tab', 'route', 'mode', 'mode-label', 'canvas']) {
  test(`actual ${surface} pointer transition clears drafts with an earlier native epoch`, () => {
    const h = harness(), event = pointer(surface);
    h.env.retireInspectorPrototypeBeforePointerTransition(event);
    assert.equal(h.env.inspectorPrototypeEpoch, 1);assert.deepEqual(h.events, [{ kind: 'clear-drafts', epoch: 1 }]);
  });
}

for (const excluded of ['row-control', 'input', 'comment', 'pan', 'outside', 'non-primary', 'outside-sidebar',
  'same-row', 'same-tab', 'same-mode', 'disabled-tab', 'disabled-route', 'disabled-mode', 'unavailable']) {
  test(`pointer ${excluded} preserves the active receipt and draft`, () => {
    const h = harness();let event;
    if (['row-control', 'input', 'comment', 'pan', 'outside'].includes(excluded)) event = pointer(excluded);
    else if (excluded === 'non-primary') event = pointer('layer', { button: 2 });
    else if (excluded === 'outside-sidebar') event = pointer('layer', { insideSidebar: false });
    else if (excluded === 'same-row') event = pointer('layer', { treeId: 'document:first' });
    else if (excluded === 'same-tab') event = pointer('tab', { tab: 'prototype' });
    else if (excluded === 'same-mode') event = pointer('mode', { mode: 'design' });
    else if (excluded.startsWith('disabled-')) event = pointer(excluded.slice(9), { disabled: true });
    else { event = pointer('layer');h.env.inspectorPrototypeAttached = false; }
    h.env.retireInspectorPrototypeBeforePointerTransition(event);
    assert.equal(h.env.inspectorPrototypeEpoch, 0);assert.deepEqual(h.events, []);
    assert.equal(event.prevented, false);assert.equal(event.stopped, false);
  });
}

test('selection modifiers and multi-selection still retire a clicked selected row', () => {
  for (const modifier of ['shiftKey', 'metaKey', 'ctrlKey', 'multi']) {
    const h = harness();
    if (modifier === 'multi') h.env.state.selectedLayerTreeIds = ['document:first', 'document:second'];
    const event = pointer('layer', { treeId: 'document:first', ...(modifier === 'multi' ? {} : { [modifier]: true }) });
    h.env.retireInspectorPrototypeBeforePointerTransition(event);
    assert.equal(h.env.inspectorPrototypeEpoch, 1, modifier);assert.equal(h.events.length, 1, modifier);
  }
});

test('pointer selection during a held write fences old authority and prevents the foreign pointer handler', () => {
  const h = harness(), event = pointer('layer');
  h.env.withInspectorPrototypeWrite(() => {
    h.env.retireInspectorPrototypeBeforePointerTransition(event);
    assert.equal(h.env.inspectorPrototypeEpoch, 1);assert.equal(h.env.inspectorPrototypeCancelPending, true);
    assert.equal(event.prevented, true);assert.equal(event.stopped, true);assert.deepEqual(h.events, []);
  });
  assert.equal(h.microtasks.length, 1);h.flush();assert.deepEqual(h.events.map(event => event.kind), ['clear-drafts', 'publish']);
});

test('same-ID local projections stabilize without acquiring the canonical document reference', () => {
  const h = harness(), local = { id: h.node.id, x: 2, privateLocal: { keep: true } };
  const project = () => ({ id: local.id, type: 'RECTANGLE', x: local.x, name: 'Local display' });
  const entry = { owner: 'local', sourceId: local.id, key: 'local:first', record: local, inspectorNode: project() };
  h.env.selection = { entries: [entry], primary: entry };
  h.env.recordVersions.set('local:first', 'local-v1');
  const first = h.env.readInspectorPrototypeSelection();
  assert.equal(first.primary, first.entries[0]);assert.equal(first.primary.record, local);
  assert.notEqual(first.primary.inspectorNode, h.node);
  entry.inspectorNode = project();const stable = h.env.readInspectorPrototypeSelection();
  assert.equal(stable.primary.inspectorNode, first.primary.inspectorNode);
  const successor = { ...clone(h.node), name: 'Canonical successor' };h.env.nodeById.set(h.node.id, successor);
  entry.inspectorNode = project();const after = h.env.readInspectorPrototypeSelection();
  assert.equal(after.primary.record, local);assert.equal(after.primary.inspectorNode, first.primary.inspectorNode);
  assert.notEqual(after.primary.inspectorNode, successor);
});

test('synthetic projection changes invalidate stabilization by raw record, version and projected fingerprint independently', () => {
  for (const changed of ['raw-record', 'version', 'projection']) {
    const h = harness(), raw = { id: 'local' }, display = { id: 'local', name: 'Display' };
    const entry = { owner: 'local', sourceId: 'local', key: 'local:local', record: raw, inspectorNode: display };
    h.env.selection = { entries: [entry], primary: entry };h.env.recordVersions.set('local:local', '1');
    const first = h.env.readInspectorPrototypeSelection().primary.inspectorNode;
    entry.inspectorNode = clone(display);
    if (changed === 'raw-record') entry.record = clone(raw);
    if (changed === 'version') h.env.recordVersions.set('local:local', '2');
    if (changed === 'projection') entry.inspectorNode.name = 'Changed';
    assert.notEqual(h.env.readInspectorPrototypeSelection().primary.inspectorNode, first, changed);
  }
});

test('document successors follow the canonical raw record and evict obsolete synthetic cache entries', () => {
  const h = harness(), successor = { ...clone(h.node), name: 'New canonical' };
  h.env.inspectorPrototypeDisplayNodes.set('local:first', { node: { id: 'obsolete' } });
  h.env.nodeById.set(h.node.id, successor);
  const result = h.env.readInspectorPrototypeSelection();assert.equal(result.primary, result.entries[0]);
  assert.equal(result.primary.record, successor);assert.equal(result.primary.inspectorNode, successor);
  assert.equal(h.selectionEntry.record, h.node);assert.equal(h.env.inspectorPrototypeDisplayNodes.size, 0);
});

test('virtual and alias document projections remain display-only despite matching canonical source IDs', () => {
  for (const kind of ['virtual', 'alias']) {
    const h = harness(), display = { id: kind === 'alias' ? 'alias:first' : h.node.id, name: 'Virtual display' };
    const entry = { ...h.selectionEntry, inspectorNode: display, layerVirtual: kind === 'virtual' };
    h.env.selection = { entries: [entry], primary: entry };
    const result = h.env.readInspectorPrototypeSelection();
    assert.equal(result.primary.inspectorNode, display);assert.notEqual(result.primary.inspectorNode, h.node);
  }
});

test('missing primary membership is not reconstructed by a shared source ID', () => {
  const h = harness();h.env.selection.primary = { ...h.selectionEntry };
  assert.equal(h.env.readInspectorPrototypeSelection().primary, null);
});
