import { inspectorSessionHarnessSource } from './inspector-session-test-support.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createMakeSourceTracker } from './make-source-tracker.js';
import { createComponentPropertyHelpers } from '../core/component-properties.js';
import { createMakeVariableDependencies } from './make-variable-dependencies.js';
import { createVariableIdentityMap, createVariableCollectionIdentityMap, createVariableResolver } from '../data/variable-resolver.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
function between(start, end) {
  const a = source.indexOf(start), b = source.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, `Native contract boundary: ${start}`);
  return source.slice(a, b);
}
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const contextBody = between('    function getAgentsContext()', '    const makeVariableDependencies');
const contextFactory = Function('state', 'fileHeaderContextKey', 'viewerSessionAllowsMutation', 'agentsPresentationReady', 'prototypePlayerSurface', `${contextBody}; return getAgentsContext;`);

test('native Agents context is cold before readiness and publishes scalar route/permission/scope metadata', () => {
  const state = { pageId: 'page', sidebarMode: 'agents', uiMinimized: false }; let permissionReads = 0;
  const permission = () => { permissionReads++; return true; };
  assert.equal(contextFactory(state, () => 'scope', permission, false, false)().available, false);
  assert.equal(permissionReads, 0);
  const context = contextFactory(state, () => 'scope', permission, true, false)();
  assert.deepEqual(context, { scopeKey: 'scope', pageId: 'page', available: true, sidebarActive: true, editable: true });
  state.uiMinimized = true; assert.equal(contextFactory(state, () => 'scope', permission, true, false)().sidebarActive, false);
  assert.equal(contextFactory(state, () => 'scope', () => false, true, true)().available, false);
});

test('native context label preserves selected-layer/page fallback without building command scene payloads', () => {
  const body = between('    function agentsContextLabel()', '    function getAgentsSnapshot()');
  let selected = { id: 'frame', name: 'Frame', type: 'FRAME' }, page = { id: 'page', name: 'Page' };
  const label = Function('selectedNode', 'currentPage', 'branchingDisplayFileName', `${body}; return agentsContextLabel;`)(() => selected, () => page, () => 'File');
  assert.equal(label(), 'Frame'); selected = { id: 'frame', type: 'FRAME' }; assert.equal(label(), 'FRAME');
  selected = page; assert.equal(label(), 'Page'); selected = null; page = null; assert.equal(label(), 'File');
  assert.doesNotMatch(body, /agentsSelectionContext|collectNodeBranchPrefix|nodes\.map/);
});

test('actual native simple action and selected-node mutation forward repair history suppression and deny readonly writes', () => {
  let editable = true, node = { id: 'frame-a', type: 'FRAME', name: 'Original' }, persists = 0;
  const options = [], positionEvents = [];
  const commitBody = between('    function commitSelectedNodeMutation(', '    function layoutGuideEntriesForNodeWithWorldRect(');
  const positionGuards = between('    function cancelInspectorPositionBeforeTransition(', '    function getInspectorPositionContext(');
  const commit = Function('positionEvents', 'viewerSessionAllowsMutation', 'selectedInspectorSelectionModel', 'state', 'selectedNode', 'documentNodeSelectableForMove', 'updateSelectedNodeInteractive', 'rememberTextToolTypography', 'persistLocalScene', `
    let inspectorPositionInteractionId = 'pending-position', inspectorPositionWriting = 0, inspectorPositionTransitioning = false, inspectorPositionEpoch = 0;
    const inspectorPositionUi = {cancelInteractions(){ positionEvents.push('cancel-ui'); inspectorPositionInteractionId = ''; }};
    const inspectorPositionTransactions = {cancel(){ positionEvents.push('cancel-transaction'); }};
    ${positionGuards}\n${inspectorSessionHarnessSource({positionInteractionDeclared:true})}\n${commitBody}; return commitSelectedNodeMutation;`)(
    positionEvents,
    () => editable, () => ({ isMulti: false }), {}, () => node, () => true,
    (mutator, _target, value) => { positionEvents.push('mutation'); options.push(value); node = mutator(node); return node; }, () => {}, () => persists++,
  );
  const body = between('    function applyAgentsInstantActions(', '    function settleAgentsRenderedDesign()');
  const apply = Function('viewerSessionAllowsMutation', 'agentsProfessionalOperationTypes', 'selectedNode', 'commitSelectedNodeMutation', `${body}; return applyAgentsInstantActions;`)(() => editable, new Set(['patch_node', 'create_node']), () => node, commit);
  const context = { selection: { id: 'frame-a' } };
  const action = value => [{ type: 'rename_selection', targetId: 'frame-a', value }];
  assert.equal(apply(action('Initial'), context).applied, 1);
  assert.deepEqual(positionEvents, ['cancel-ui', 'cancel-transaction', 'mutation']);
  assert.equal(apply(action('Repaired'), context, { recordHistory: false }).applied, 1);
  assert.deepEqual(options.map(value => value.history), [true, false]);
  assert.ok(options.every(value => value.historyLabel === 'instant agent edit'));
  assert.equal(node.name, 'Repaired'); assert.equal(persists, 2);
  editable = false; assert.equal(apply(action('Denied'), context).error, 'This file is not editable.');
  assert.equal(node.name, 'Repaired'); assert.equal(options.length, 2);
});

test('actual native prompt history session stamp observes node and non-node document mutations independently', () => {
  const body = between('    const runAgentsPrompt = createAgentsPromptRunner(', '    function assertAgentsCaptureContext(');
  const capture = Function('createAgentsHistorySession', `
    let agentsMutationVersion = 3, documentContentRevision = 7;
    const localHistory = {}, state = {agentsThreads: []}, nodeById = new Map();
    const noop = () => {};
    const hydrateAgentsState = noop, persistAgentsState = noop, agentsNewId = noop, agentsMessageText = noop;
    const agentsMethodDefinition = noop, agentsSelectionContext = noop, settleAgentsRenderedDesign = noop;
    const captureAgentsVisualReview = noop, requestAgentsReply = noop, applyAgentsInstantActions = noop, selectedNode = noop, cloneHistoryValue = noop;
    const createAgentsPromptRunner = dependencies => dependencies;
    ${body}
    return { stamp: runAgentsPrompt.createActionSession().getMutationVersion,
      nodeMutation() { agentsMutationVersion++; }, definitionMutation() { documentContentRevision++; } };
  `)(dependencies => dependencies);
  assert.equal(capture.stamp(), '3:7'); capture.nodeMutation(); assert.equal(capture.stamp(), '4:7');
  capture.definitionMutation(); assert.equal(capture.stamp(), '4:8');
});

function hostHarness() {
  let context = { available: true, scopeKey: 'file-a', pageId: 'page-a' }, selected = 'frame-a', view = 'thread', activeId = 'thread-a';
  let settle = async () => {}, capture = async id => ({ selectionId: id }), host;
  const calls = [], state = { agentsThreads: [{ id: 'thread-a', messages: [] }], agentsMode: 'standard', sidebarMode: 'file' };
  const window = {};
  const deps = {
    window, state, getAgentsContext: () => ({ ...context }), agentsSelectionContext: () => ({ page: { id: context.pageId }, selection: { id: selected } }),
    agentsUi: { clearError: () => calls.push('clear-error'), view: () => { calls.push('view'); return view; }, activeThreadId: () => { calls.push('id'); return activeId; } },
    renderAgentsSidebar: () => calls.push('publish'), renderSidebar: () => calls.push('chrome'), renderSidebarPanel: () => calls.push('panel'),
    agentsBridge: () => host?.bridge() ?? null, startAgentsChat: () => calls.push('new-chat'), hydrateAgentsState: () => {},
    settleAgentsRenderedDesign: () => settle(), captureAgentsVisualReview: id => capture(id), selectedNode: () => ({ id: selected }), nodeById: new Map([['frame-a', {}]]),
    applyAgentsInstantActions: actions => { calls.push(['apply', actions]); return { applied: actions.length, rejected: 0, error: '' }; },
  };
  const guard = between('    function assertAgentsCaptureContext(', '    window.FigmigAgents = {');
  const api = between('    window.FigmigAgents = {', '    function publishSidebarSection(');
  // Preserve the actual closure variable used by the public connect method.
  const install = Function(...Object.keys(deps), `${guard}\nlet connectedAgentsBridge = null; ${api}; return {api:window.FigmigAgents,bridge:()=>connectedAgentsBridge};`);
  host = install(...Object.values(deps));
  return { api: host.api, calls, state, setContext(value) { context = { ...context, ...value }; }, setView(value, id) { view = value; activeId = id; }, setSettle(value) { settle = value; }, setCapture(value) { capture = value; } };
}

test('native host API preserves public view/id ordering, explicit error clearing and route commands', () => {
  const h = hostHarness(); assert.throws(() => h.api.connect({}), /requires a bridge/);
  assert.equal(h.api.isConnected(), false);
  h.api.connect({ send() {} }); assert.deepEqual(h.calls.slice(0, 2), ['clear-error', 'publish']);
  assert.equal(h.api.isConnected(), true);
  const snapshot = h.api.getSnapshot(); assert.equal(snapshot.view, 'thread'); assert.equal(snapshot.activeThreadId, 'thread-a');
  assert.ok(h.calls.indexOf('view') < h.calls.indexOf('id'));
  snapshot.threads.push({ id: 'detached' }); assert.equal(h.state.agentsThreads.length, 1);
  h.api.open(); assert.equal(h.state.sidebarMode, 'agents');
  h.api.newChat(); assert.ok(h.calls.includes('new-chat'));
  h.state.sidebarMode = 'file'; h.setContext({ available: false }); assert.equal(h.api.open(), false); assert.equal(h.state.sidebarMode, 'file');
  h.api.disconnect(); assert.equal(h.api.isConnected(), false);
});

test('native Make dependencies watch source branches, resolved component sources and styles without unrelated page siblings', () => {
  const nodes = new Map([
    ['page', { id: 'page', type: 'PAGE' }],
    ['frame', { id: 'frame', type: 'FRAME', parentId: 'page' }],
    ['unrelated', { id: 'unrelated', type: 'FRAME', parentId: 'page' }],
    ['instance', { id: 'instance', type: 'INSTANCE', parentId: 'frame', symbolId: 'master', fillStyleRef: { assetId: 'style-asset' } }],
    ...['master', 'variant', 'swap', 'override', 'derived'].map(id => [id, { id, type: 'SYMBOL', parentId: 'page' }]),
  ]);
  const styles = new Map([['style-asset', { id: 'style-node', type: 'STYLE' }]]);
  const children = new Map([['page', ['frame', 'unrelated']], ['frame', ['instance']]]);
  const body = between('    function getMakeExportDependencies(', '    const makeSourceTracker');
  const styleBody = between('    function styleRefLookupKey(', '    function resolveStyleNode(');
  const { componentPropValueFromInput, componentPropValueSymbolId } = createComponentPropertyHelpers({});
  const variableDependencies = createMakeVariableDependencies({ getVariable: () => null, getCollection: () => null, getPage: id => nodes.get(id) });
  const dependencies = Function('makeVariableDependencies', 'nodeById', 'componentPropStateForInstanceNode', 'componentPropValueSymbolId', 'resolveVariantSymbolId', 'instanceDataForNode', `${styleBody}\n${body}; return getMakeExportDependencies;`)(
    variableDependencies, nodes, () => new Map([
      ['swap-property', componentPropValueFromInput('INSTANCE_SWAP', 'swap')],
      ['ordinary-text', componentPropValueFromInput('TEXT', 'unrelated')],
    ]), componentPropValueSymbolId, () => 'variant',
    () => ({ overrideByPath: new Map([['a', { overriddenSymbolId: 'override' }]]), derivedByPath: new Map([['b', { overriddenSymbolId: 'derived' }]]) }),
  );
  assert.deepEqual(dependencies(nodes.get('instance')), [
    { id: 'frame', descendants: false }, { id: 'style-asset', descendants: false },
    'master', 'variant', 'swap', 'override', 'derived',
  ]);
  let revision = 0;
  const tracker = createMakeSourceTracker({
    getNode: id => nodes.get(id) || styles.get(id), getChildIds: id => children.get(id),
    getRevision: () => revision, getDependencies: dependencies,
  });
  let current = tracker.getSource('frame');
  nodes.set('unrelated', { ...nodes.get('unrelated'), name: 'Other edit' });
  nodes.set('page', { ...nodes.get('page'), name: 'Renamed page' }); revision++;
  tracker.invalidate(['unrelated', 'page']); assert.equal(tracker.getSource('frame'), current);
  for (const id of ['master', 'variant', 'swap', 'override', 'derived']) {
    nodes.set(id, { ...nodes.get(id), name: `Changed ${id}` }); tracker.invalidate([id]);
    const next = tracker.getSource('frame'); assert.notEqual(next.version, current.version, `${id} retires cached export`); current = next;
  }
  styles.get('style-asset').name = 'Changed linked style'; tracker.invalidate(['style-node']);
  assert.notEqual(tracker.getSource('frame').version, current.version);
});

test('native geometry ingress fences Make synchronously while batching one UI publication event', () => {
  const frames = [], events = [], invalidations = [], contextPublications = [];
  const body = between('    const pendingCollaborationGeometryNodeIds', '    function syncNodeRecord(');
  class CustomEvent { constructor(type, options) { this.type = type; this.detail = options.detail; } }
  const create = ready => Function('window', 'CustomEvent', 'agentsPresentationReady', 'makeSourceTracker', 'publishContextMenu', `let agentsMutationVersion = 0, inspectorRecordBatchDepth = 0; const inspectorPositionRecordVersions = new Map(); ${body}; return {schedule:scheduleCollaborationGeometryChanged, versions:inspectorPositionRecordVersions, batch(depth){inspectorRecordBatchDepth=depth;}};`)(
    { requestAnimationFrame(callback) { frames.push(callback); return frames.length; }, dispatchEvent(event) { events.push(event); } },
    CustomEvent, ready, { invalidate(ids) { invalidations.push(ids); } }, () => contextPublications.push('retire'),
  );
  const active = create(true), schedule = active.schedule; schedule('source-child'); schedule('other-node');
  assert.deepEqual([...active.versions], [['document:source-child', 1], ['document:other-node', 1]], 'Position observes each actual source write before the deferred event');
  assert.deepEqual(invalidations, [['source-child'], ['other-node']]); assert.equal(events.length, 0); assert.equal(frames.length, 1);
  assert.equal(contextPublications.length, 2, 'Context eligibility retires synchronously before the batched event');
  frames.shift()(); assert.equal(events.length, 1);
  assert.equal(events[0].type, 'figma:viewer-document-geometry-changed');
  assert.deepEqual(events[0].detail.nodeIds, ['source-child', 'other-node']);
  const cold = create(false); cold.schedule('bootstrap-node'); assert.equal(invalidations.length, 2);
  const publications = contextPublications.length;
  active.batch(1); schedule('source-child');
  assert.equal(active.versions.get('document:source-child'), 2, 'Owned record batches still advance source revisions');
  assert.equal(contextPublications.length, publications, 'Incomplete Position batches must not publish intermediate context eligibility');
  assert.deepEqual(invalidations.at(-1), ['source-child'], 'Make retirement remains synchronous inside an owned batch');
});

test('native variable definition replacement retires retained Make after indexes change even when derived-cache invalidation is deferred', () => {
  const nodes = new Map([['frame', { id: 'frame', type: 'FRAME', fills: [{ colorVariableId: 'color' }] }]]);
  const variableById = new Map([['color', { id: 'color', collectionId: 'theme', valuesByMode: { light: { color: '#ffffff' } } }]]);
  const variableCollectionById = new Map([['theme', { id: 'theme', defaultModeId: 'light', modes: [{ id: 'light' }] }]]);
  const dependencies = createMakeVariableDependencies({ getVariable: id => variableById.get(id), getCollection: id => variableCollectionById.get(id), getPage: () => null });
  const tracker = createMakeSourceTracker({ getNode: id => dependencies.resolve(id) ?? nodes.get(id), getChildIds: () => [], getRevision: () => 1,
    getDependencies: dependencies.dependencies, onCollect: dependencies.retain });
  const before = tracker.getSource('frame'), publications = [];
  const deps = {
    variableDefinitionStateForStorage: () => ({ collections: [], variables: [] }), normalizeVariableDefinitionState: value => structuredClone(value),
    variableCollections: [], variables: [], variableCatalogCollections: [], variableCatalogVariables: [], data: {}, state: {},
    scheduleAssetsPublication() {}, nativeVariablesManager: null, variableById, variableCollectionById,
    createVariableIdentityMap, createVariableCollectionIdentityMap, createVariableResolver, variableModeMapCache: new Map(),
    clearDerivedNodeCaches() { assert.fail('deferred cache invalidation remains deferred'); }, initializeInspectorModules: () => null,
    mirrorVariableDefinitionStateToRealtime() {}, agentsPresentationReady: true, makeSourceTracker: tracker,
    agentsUi: { publish() { publications.push(tracker.getSource('frame')); } },
  };
  const body = ['replaceVariableDefinitionState','installVariableDefinitionState','publishVariableDefinitionState'].map(name => viewerFunctionSource(source,name)).join('\n');
  const replace = Function(...Object.keys(deps), `let variableResolver, variablePaintResolutionCacheRevision, sceneGraphView, variableDefinitionRevision = 0; ${body}; return replaceVariableDefinitionState;`)(...Object.values(deps));
  replace({ collections: [...variableCollectionById.values()], variables: [{ id: 'color', collectionId: 'theme', valuesByMode: { light: { color: '#ff0000' } } }] }, { invalidate: false });
  assert.equal(publications.length, 1); assert.notEqual(publications[0].version, before.version);
  assert.equal(variableById.get('color').valuesByMode.light.color, '#ff0000');
});

test('native public evidence capture rejects a replaced context after settle or screenshot completion', async () => {
  const first = hostHarness(), wait = deferred(); first.setSettle(() => wait.promise);
  const capturing = first.api.captureEvidence(); first.setContext({ pageId: 'page-b' }); wait.resolve();
  await assert.rejects(capturing, { name: 'AbortError' });
  const second = hostHarness(), image = deferred(); second.setCapture(() => image.promise);
  const screenshot = second.api.captureEvidence(); await Promise.resolve(); second.setContext({ scopeKey: 'other-file' }); image.resolve({ selectionId: 'frame-a' });
  await assert.rejects(screenshot, { name: 'AbortError' });
});

test('retired Agents/Setup/Make UI owners have no active native aliases or delegated listeners', () => {
  assert.doesNotMatch(source, /state\.(?:agentsView|agentsActiveThreadId|agentsSearchQuery|agentsDraft|agentsSending|agentsSendingStatus|agentsError|agentsLibraryMenuOpen|agentsModeMenuOpen|agentsSettingsSection|agentSetupDialogOpen|agentSetupTab|agentSetupStatus|makeWorkspaceProject)\b/);
  assert.doesNotMatch(source, /function (?:agentsChatListMarkup|agentsThreadMarkup|renderAgentSetupDialog|refreshAgentSetupStatus)|createMakeWorkspaceController\(/);
  assert.match(source, /agentsUi\.openSetup\(anchor\)/);
  assert.doesNotMatch(source, /data-design-page-agents-action|designPageAgentsCalloutDismissed/);
  // The context store now owns focus restoration; its executed native handoff
  // regression lives in context-menu-native-integration.test.mjs.
});

test('background viewers finish settling an evidence request when animation frames are suspended', async () => {
  let timeout, cancelled;
  const window = {
    requestAnimationFrame: () => 17,
    cancelAnimationFrame: id => { cancelled = id; },
    setTimeout: fn => { timeout = fn; return 42; },
    clearTimeout: id => assert.equal(id, 42),
  };
  const settle = Function('window', between('    function settleAgentsRenderedDesign()', '    function agentsBlobDataUrl(')
    + 'return settleAgentsRenderedDesign;')(window);
  const pending = settle();
  timeout();
  await pending;
  assert.equal(cancelled, 17);
});

test('targeted evidence uses the requested node, bounded dimensions, PNG transparency and no substitute selection', async () => {
  const renders = [], exports = [];
  let target = 'child';
  const env = {
    nodeById: new Map([['child', { id: 'child', name: 'Poster' }]]),
    selectedNode: () => ({ id: 'different' }),
    utils: { clamp: (n, low, high) => Math.min(high, Math.max(low, n)) },
    buildCurrentFrameExportPayload(node, options) {
      exports.push({ id: node.id, ...options });
      return { svgMarkup: '<svg/>', target: { width: 4000, height: 2000, nodeIds: [target] } };
    },
    rasterizeSvgMarkupToBlob: async (_, w, h, mime, { operation }) => {
      assert.ok(operation.isCurrent());
      renders.push([w, h, mime]);
      return { size: renders.length === 1 ? 5000000 : 1000 };
    },
    agentsBlobDataUrl: async () => 'data:image/png;base64,AAAA',
  };
  const capture = Function(...Object.keys(env), between('    async function captureAgentsVisualReview(', '    async function requestAgentsReply(')
    + 'return captureAgentsVisualReview;')(...Object.values(env));
  const result = await capture('child', { format: 'png', maxSide: 1200 });
  assert.equal(exports[0].id, 'child');
  assert.equal(exports[0].transparentBackground, true);
  assert.equal(exports[0].preferSelection, false);
  assert.deepEqual(renders, [[1200, 600, 'image/png'], [840, 420, 'image/png']]);
  assert.equal(result.selectionId, 'child');
  assert.equal(result.width, 840);
  target = 'different';
  await assert.rejects(capture('child'), /could not capture/);
  await assert.rejects(capture('missing'), /could not find/);
  assert.equal(renders.length, 2);
});
