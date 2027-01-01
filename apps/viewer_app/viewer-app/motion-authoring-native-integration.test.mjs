/** Installed main Motion source, factory ports, scope/coordinator and controller
 * bindings with the actual transaction and pure planner. Canonical records,
 * layer-tree resolution/geometry, style lookup, renderer, storage and variable
 * storage are explicit fixture ports. History staging/cap/rollback, selection
 * model, permission, source checks, private installation and ACK are shipped
 * functions. No affirmative current/ACK port is substituted.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { viewerFunctionSource, viewerFactoryPortSource, viewerMethodCallSource } from './viewer-function-test-support.mjs';
import { createMotionAuthoringTransaction } from './motion-authoring-transaction.js';
import { createMotionTimelineController } from './motion-timeline-controller.js';
import { createInspectorSessionCoordinator } from './inspector-session-coordinator.js';
import { createLocalObjectRecordUtils } from './local-object-record-utils.js';
import { concreteSingleDocumentSelectionId } from './selection-shortcut-utils.js';
import { createVisibilityLockUtils } from '../core/visibility-lock-utils.js';
import { createMotionTimelineNativeAdapter } from './motion-timeline-native-adapter.js';
import { readMotionTimelinePresentation } from './motion-timeline-presentation.js';
import { normalizeMotionTime, normalizeMotionDuration, normalizeMotionZoom } from './motion-timeline-domain.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const storeBuild = await build({ stdin: { resolveDir: fileURLToPath(new URL('..', import.meta.url)),
  contents: "export { createMotionTimelineStore } from './src/features/motion-timeline/store';" },
  bundle: true, write: false, platform: 'node', format: 'esm',
  banner: { js: `import { createRequire } from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});` } });
const { createMotionTimelineStore } = await import(`data:text/javascript;base64,${Buffer.from(storeBuild.outputFiles[0].contents).toString('base64')}`);
const clone = value => structuredClone(value);
const declarations = ['contextMenuIdentity', 'paintAuxiliaryRecordVersion', 'viewerSessionAllowsMutation', 'readInspectorPositionTarget',
  'selectedInspectorSelectionModel', 'prepareInspectorSessionMutation', 'cancelInspectorSessionsBeforeTransition',
  'cancelMotionAuthoringBeforeTransition', 'invalidateMotionAuthoringAccessScope', 'invalidateMotionAuthoringStorageScope',
  'motionAuthoringScope', 'captureMotionAuthoringSource', 'motionAuthoringSourceCurrent',
  'motionAuthoringHistoryCursor', 'motionAuthoringHistoryCursorCurrent', 'cloneHistoryValue',
  'createLocalHistorySnapshot', 'commitInspectorCapturedHistory', 'createNativeMotionAuthoring',
  'focusMotionContextTarget', 'pasteSelectionAnimationCommand'];
const controllerPortNames = ['getActiveNodeId', 'getActiveNode', 'getNodeById', 'onInspectorChange',
  'onPreviewFrame', 'onPreviewEnd', 'onStatus', 'commitAuthoring', 'onCommit'];
const evaluate = (text, env) => Function('env', `with(env){return (${text});}`)(env);
const rect = node => ({ x: node.x ?? 0, y: node.y ?? 0, width: node.width ?? 100, height: node.height ?? 80 });
const commands = [
  { name: 'keyframes', type: 'keyframe', properties: ['x'], invoke: controller => controller.addKeyframes(['x']) },
  { name: 'animation style', type: 'animation-style', styleId: 'fade-in', invoke: controller => controller.applyAnimationStyle('fade-in') },
  { name: 'value', type: 'value', property: 'x', value: '43.75px', invoke: controller => controller.setMotionValue('x', '43.75px') },
];

function harness({ target = 'document', historyLimit = 3 } = {}) {
  const page = { id: 'page-a', pageId: 'page-a', type: 'PAGE', name: 'Page A',
    topLevelIds: ['parent', 'peer'], backgroundColor: '#223344', privatePage: { preserve: ['page'] } };
  const parent = { id: 'parent', pageId: page.id, parentId: page.id, type: 'FRAME',
    x: 10, y: 20, width: 600, height: 450, privateParent: { preserve: true } };
  const alpha = { id: 'alpha', pageId: page.id, parentId: parent.id, type: 'RECTANGLE', name: 'Alpha',
    x: 17.25, y: 24.5, width: 150, height: 90, opacity: .735,
    fills: [{ type: 'SOLID', color: '#ABCDEF', privatePaint: { retained: true } }],
    fillStyleRef: 'missing-style', privateNode: { retain: ['canonical Alpha'] } };
  const peer = { id: 'peer', pageId: page.id, parentId: page.id, type: 'FRAME', name: 'Peer',
    x: 190, y: 200, width: 180, height: 120, opacity: .61, privateNode: { retain: ['peer'] } };
  const local = { id: 'local-a', pageId: page.id, parentId: parent.id, parentOwner: 'document', kind: 'rectangle',
    x: 55.125, y: 68.5, width: 85, height: 41.25, opacity: .625,
    fills: [{ type: 'SOLID', color: '#FEDCBA', privatePaint: { retain: true } }],
    fillStyleRef: 'missing-local-style', privateLocal: { retain: ['raw local'] } };
  const state = { pageId: page.id, selectedId: alpha.id, activeLocalObjectId: null,
    selectedLayerTreeId: alpha.id, selectedLayerTreeIds: [alpha.id], layerSelectionAnchorId: alpha.id,
    activeToolbarMode: 'motion', activeTool: 'move', activeMoveTool: 'move', localObjects: [local],
    comments: [{ id: 'comment', privateComment: true }], rulerGuides: [{ id: 'guide', value: 12.5 }],
    viewport: { panX: 15, panY: 25, scale: .8 }, motionDurationMs: 2000, motionCurrentTimeMs: 375,
    motionZoomPercent: 125, motionAutoKeyframe: true, motionLoop: false,
    motionKeyframes: { alpha: { rotation: [{ time: 0, value: 5, privateKeyframe: true }] },
      'local-a': { importedTrack: [{ time: 35, value: { unknown: ['keep'] }, privateKeyframe: true }] },
      peer: { y: [{ time: 50, value: 200, privateKeyframe: { retain: true } }] },
      catalogMetadata: { unknown: { retain: true } } },
    motionValuesByNode: { alpha: { privateValue: { retain: ['alpha'] } },
      'local-a': { privateValue: { retain: ['local'] } }, peer: { opacity: 61 },
      catalogMetadata: { unknown: { retain: true } } } };
  const nodeById = new Map([[page.id, page], [parent.id, parent], [alpha.id, alpha], [peer.id, peer]]);
  const localHistory = { undo: [0, 1, 2].map(index => ({ label: `foreign undo ${index}`, metadata: { retain: index } })),
    redo: [{ label: 'foreign redo', privateEntry: { retain: true } }], applying: false, suppressRecordDepth: 0 };
  const classes = new Set(), styles = new Map(), events = [], phases = [], hooks = {}, faults = {}, identities = new WeakMap();
  const errors = [];
  const h = { state, page, parent, alpha, peer, local, localHistory, nodeById, classes, styles, events, phases, hooks, faults, errors };
  const env = { state, localHistory, nodeById, nodes: [parent, alpha, peer], data: { pages: [page] },
    pageById: new Map([[page.id, page]]), pageNodeIds: new Map([[page.id, [parent.id, alpha.id, peer.id]]]),
    inspectorPositionRecordVersions: new Map(), paintAuxiliaryRecordVersions: new WeakMap(),
    contextMenuIdentities: identities, contextMenuIdentitySequence: 0,
    inspectorSessions: createInspectorSessionCoordinator(), motionAuthoringTransactions: null,
    nativeMotionTimeline: null, motionTimelineUiWrite: null,
    motionAuthoringRevision: 0, motionAuthoringEpoch: 0, motionAuthoringAccessEpoch: 0,
    prototypePlayerSurface: false, applyingRealtimeUpdate: false,
    pageSwitchSettleToken: 0, variableDefinitionRevision: 0, versionHistory: { open: false },
    viewerContext: { documentId: 'document-a', me: { id: 'actor-a' }, yourRole: 'edit' },
    fileHeaderContextKey: () => `fixture:${env.viewerContext.documentId}`, inspectorUiValue: () => ({ tab: 'design' }),
    currentPage: () => env.pageById.get(state.pageId) || null,
    localObjectForId: id => state.localObjects.find(record => record.id === id) || null,
    resolveStyleNode: reference => styles.get(typeof reference === 'string' ? reference : reference?.id) || null,
    document: { body: { classList: { contains: name => classes.has(name) } } },
    window: { FigmaViewerSessionAccess: { role: 'edit', mode: 'design' }, sessionStorage: {},
      FigmaViewerComments: { service: { getScopeEpoch: () => env.actorScopeEpoch } },
      performance: { now: () => 100 }, requestAnimationFrame: () => 1, cancelAnimationFrame() {} }, actorScopeEpoch: 0,
    CONST: { LOCAL_HISTORY_LIMIT: historyLimit }, persistedDocumentChangedNodeIds: new Set(['alpha']),
    variableDefinitionStateForStorage: () => ({ privateVariableState: { retain: true }, variables: [{ id: 'var-a', value: 1.25 }] }),
    pageViewportCameraSnapshot: id => ({ pageId: id, ...clone(state.viewport) }),
    concreteSingleDocumentSelectionId, sceneNodeKey: (owner, id) => `${owner}:${id}`,
    inspectorNodeForDocumentNode: record => ({ ...clone(record), x: 99999, opacity: .01 }),
    clipRectFromNode: rect, displayRectForNode: rect, normalizedRenderRect: value => value,
    sceneDocumentProjectedWorldRect: (_node, value) => value, isFigmaNativeLineNode: () => false,
    worldRectForItem: rect, currentPageMixedHierarchy: () => ({ entry: () => null }),
    localObjectLookupForPage: id => new Map(state.localObjects.filter(record => record.pageId === id).map(record => [record.id, record])),
    selectedNode: () => ({ ...clone(nodeById.get(state.selectedId)), x: 99999, opacity: .01 }),
    selectedLocalInspectorTarget: () => state.activeLocalObjectId
      ? { node: { ...env.inspectorNodeForLocalObject(env.localObjectForId(state.activeLocalObjectId)), x: 99999, opacity: .01 } } : null,
    renderInspector() { events.push(['inspector', motionRoots(state)]);hooks.inspector?.(); },
    renderMotionScenePreview(frame, node) { events.push(['preview', clone(frame), node?.id]);hooks.preview?.(); },
    clearMotionScenePreview: () => events.push(['preview-end']), flashToolHint: message => events.push(['status', message]),
    persistLocalScene: () => events.push(['persist', motionRoots(state), clone(localHistory)]),
    setToolbarMode: mode => { state.activeToolbarMode = mode; },
  };
  h.env = env;
  Object.assign(env, createLocalObjectRecordUtils({ state, pageById: env.pageById, currentPage: env.currentPage,
    sanitizeLocalObjectParentId: id => id, worldRectForItem: rect,
    currentPageBackgroundColor: () => '#FFFFFF', rgbaParts: () => ({ r: 255, g: 255, b: 255, a: 1 }) }));
  const visibility = createVisibilityLockUtils({ getNodeById: id => nodeById.get(id) || env.localObjectForId(id) });
  env.nodeEffectivelyLocked = visibility.nodeEffectivelyLocked;
  env.localObjectEffectivelyLocked = visibility.nodeEffectivelyLocked;
  env.documentNodeSelectableForMove = record => !visibility.nodeEffectivelyLocked(record);
  env.localObjectSelectableForMove = record => !visibility.nodeEffectivelyLocked(record);
  h.resolved = [{ kind: 'document', targetId: alpha.id, pageId: page.id, treeId: alpha.id }];
  h.tree = { byId: new Map([[alpha.id, {}]]), sceneHierarchy: env.currentPageMixedHierarchy() };
  env.buildLayerTreeForPage = () => h.tree;env.selectedMixedSceneEntries = () => h.resolved;
  env.createMotionAuthoringTransaction = ports => {
    h.actualPorts = ports;
    const wrapped = Object.fromEntries(Object.entries(ports).map(([name, port]) => [name, typeof port !== 'function' ? port : (...args) => {
      phases.push(name);
      let result;
      try { result = Object.hasOwn(faults, name) ? faults[name](...args) : port(...args); }
      catch (error) { errors.push(`${name}: ${String(error)}`);throw error; }
      if (name === 'capture') h.lastSource = result;
      if (name === 'stageHistory') h.lastHistory = result;
      if (name === 'install') h.lastReceipt = result;
      hooks[name]?.(...args, result);return result;
    }]));
    const actual = createMotionAuthoringTransaction(wrapped);
    const transaction = Object.freeze({ ...actual, commit(command) {
      return actual.commit({ ...command, createPlan(captured) {
        phases.push('plan');const plan = command.createPlan(captured);h.lastPlan = plan;
        hooks.plan?.(captured, plan);return plan;
      }, publish(plan) {
        phases.push('publish');hooks.publish?.(plan);command.publish(plan);hooks.afterPublish?.(plan);
      } });
    } });
    h.actualTransaction = actual;return transaction;
  };
  for (const name of declarations) env[name] = evaluate(viewerFunctionSource(source, name), env);
  if (target === 'local') selectLocal(h);
  env.motionAuthoringTransactions = env.createNativeMotionAuthoring();
  Function('env', `with(env){${viewerMethodCallSource(source, 'inspectorSessions', 'register', 'motion')}}`)(env);
  const controllerOptions = Object.fromEntries(controllerPortNames.map(name => [name,
    evaluate(viewerFactoryPortSource(source, 'createMotionTimelineController', name), env)]));
  env.motionTimelineController = createMotionTimelineController({ state, windowRef: env.window, ...controllerOptions });
  h.controller = env.motionTimelineController;
  return h;
}

function selectLocal(h) {
  h.state.selectedId = null;h.state.activeLocalObjectId = h.local.id;
  h.state.selectedLayerTreeId = `local:${h.local.id}`;h.state.selectedLayerTreeIds = [h.state.selectedLayerTreeId];
  h.resolved = [{ kind: 'local', targetId: h.local.id, pageId: h.page.id, treeId: h.state.selectedLayerTreeId }];
  h.tree.byId.set(h.state.selectedLayerTreeId, {});
}

function motionRoots(state) {
  return { keyframes: clone(state.motionKeyframes), valuesByNode: clone(state.motionValuesByNode), currentTimeMs: state.motionCurrentTimeMs };
}

function durable(h) {
  return { roots: motionRoots(h.state), durationMs: h.state.motionDurationMs, nodes: clone(h.env.nodes), pages: clone(h.env.data.pages),
    locals: clone(h.state.localObjects), history: clone(h.localHistory) };
}

function assertDenied(h, before) {
  assert.deepEqual(durable(h), before);assert.equal(h.events.some(([kind]) => kind === 'persist'), false);
  assert.equal(h.env.motionAuthoringTransactions.writing(), false);assert.equal(h.env.motionAuthoringTransactions.interaction(), null);
}

function assertSnapshotBefore(h, snapshot, before, label) {
  assert.ok(Number.isFinite(snapshot.createdAt));
  assert.deepEqual(snapshot, { label, createdAt: snapshot.createdAt,
    nodes: before.nodes, pages: before.pages, localObjects: before.locals,
    comments: clone(h.state.comments), rulerGuides: clone(h.state.rulerGuides),
    variableState: h.env.variableDefinitionStateForStorage(), motionKeyframes: before.roots.keyframes,
    motionValuesByNode: before.roots.valuesByNode, motionDurationMs: before.durationMs,
    motionCurrentTimeMs: before.roots.currentTimeMs, motionZoomPercent: h.state.motionZoomPercent,
    motionLoop: h.state.motionLoop, motionAutoKeyframe: h.state.motionAutoKeyframe,
    selectedId: h.state.selectedId, activeLocalObjectId: h.state.activeLocalObjectId,
    selectedLayerTreeId: h.state.selectedLayerTreeId, selectedLayerTreeIds: h.state.selectedLayerTreeIds,
    layerSelectionAnchorId: h.state.layerSelectionAnchorId, layerKeyboardNavigationActive: false,
    pageId: h.state.pageId, viewportCamera: h.env.pageViewportCameraSnapshot(h.state.pageId),
    persistedDocumentChangedNodeIds: ['alpha'], historyDomain: null, restoreTextEditor: null });
}

for (const target of ['document', 'local']) for (const command of commands) {
  test(`installed ${target} ${command.name} stages the complete before snapshot, accepts exact native ACK, and publishes/persists once`, () => {
    const h = harness({ target }), before = durable(h), undo = h.localHistory.undo.slice();
    let staged = 0;
    h.hooks.stageHistory = (_captured, _plan, _metadata, history) => {
      staged++;assert.deepEqual(durable(h), before);assert.ok(history);
      assertSnapshotBefore(h, history.snapshot, before, `motion ${history.snapshot.label.slice(7)}`);
    };
    assert.equal(command.invoke(h.controller), true, h.errors.join('\n'));assert.equal(staged, 1);
    const id = target === 'local' ? h.local.id : h.alpha.id;
    assert.equal(h.lastSource.nodeId, id);assert.equal(h.lastSource.owner, target);
    assert.strictEqual(h.lastSource.record, target === 'local' ? h.local : h.alpha);
    assert.notEqual(h.lastSource.node.x, 99999, 'Transient Inspector preview cannot grant sampler authority');
    assert.equal(h.lastPlan.metadata.nodeId, id);
    const expected = clone(before.roots);
    if (command.name === 'keyframes') {
      const value = target === 'local' ? 55.125 : 17.25;
      expected.keyframes[id].x = [{ time: 375, value }];expected.valuesByNode[id].x = value;
    } else if (command.name === 'animation style') {
      const value = target === 'local' ? 62.5 : 73.5;
      expected.keyframes[id].opacity = [{ time: 375, value: 0 }, { time: 975, value }];expected.valuesByNode[id].opacity = value;
    } else {
      expected.keyframes[id].x = [{ time: 375, value: 43.75 }];expected.valuesByNode[id].x = 43.75;
    }
    assert.deepEqual(motionRoots(h.state), expected);assert.deepEqual(h.env.nodes, before.nodes);
    assert.deepEqual(h.env.data.pages, before.pages);assert.deepEqual(h.state.localObjects, before.locals);
    assert.equal(h.localHistory.undo.length, 3);assert.strictEqual(h.localHistory.undo[0], undo[1]);
    assert.strictEqual(h.localHistory.undo[1], undo[2]);assert.strictEqual(h.localHistory.undo[2], h.lastHistory.snapshot);
    assertSnapshotBefore(h, h.lastHistory.snapshot, before, h.lastHistory.snapshot.label);
    assert.deepEqual(h.localHistory.redo, []);
    for (const kind of ['inspector', 'preview', 'persist']) assert.equal(h.events.filter(([value]) => value === kind).length, 1, kind);
    assert.equal(h.phases.filter(value => value === 'publish').length, 1);
    assert.ok(h.phases.indexOf('stageHistory') < h.phases.indexOf('install'));
    assert.ok(h.phases.indexOf('acknowledge') < h.phases.indexOf('commitHistory'));
    assert.ok(h.phases.indexOf('commitHistory') < h.phases.indexOf('publish'));
    assert.equal(h.events.at(-1)[0], 'persist');assert.equal(h.env.motionAuthoringTransactions.writing(), false);
  });
}

for (const [name, deny] of [
  ['readonly permission', h => h.classes.add('viewer-mode-readonly')],
  ['history applying', h => { h.localHistory.applying = true; }],
  ['history suppression', h => { h.localHistory.suppressRecordDepth = 1; }],
  ['realtime ingress', h => { h.env.applyingRealtimeUpdate = true; }],
  ['coordinator writing peer', h => h.env.inspectorSessions.register('foreign-writer', {
    interactionId: () => 'foreign-transaction', writing: () => true, requestCancel: () => h.events.push(['peer-cancel']), cancel: () => false,
  })],
]) for (const command of commands) {
  test(`${command.name}: actual ${name} preflight leaves Motion roots, complete records, history and persistence untouched`, () => {
    const h = harness();deny(h);const before = durable(h);
    assert.equal(command.invoke(h.controller), false);assertDenied(h, before);
    assert.equal(h.phases.includes('plan'), false);assert.equal(h.phases.includes('install'), false);
    assert.equal(h.phases.includes('publish'), false);
    assert.equal(h.events.some(([kind]) => ['preview', 'inspector', 'status'].includes(kind)), false);
  });
}

for (const [name, configure] of [
  ['Page', h => {
    h.state.selectedId = h.page.id;h.state.selectedLayerTreeId = h.page.id;h.state.selectedLayerTreeIds = [h.page.id];
    h.resolved = [{ kind: 'document', targetId: h.page.id, treeId: h.page.id, pageId: h.page.id }];h.tree.byId.set(h.page.id, {});
  }],
  ['virtual document', h => {
    h.state.selectedLayerTreeId = 'virtual-alpha';h.state.selectedLayerTreeIds = ['virtual-alpha'];
    h.resolved[0].treeId = 'virtual-alpha';h.tree.byId.set('virtual-alpha', { layerVirtual: true });
  }],
  ['direct locked document', h => { h.alpha.locked = true; }],
  ['ancestor locked document', h => { h.parent.locked = true; }],
  ['direct locked local', h => { selectLocal(h);h.local.locked = true; }],
  ['ancestor locked local', h => { selectLocal(h);h.parent.locked = true; }],
  ['off-Page canonical document', h => { h.alpha.pageId = 'other-page'; }],
  ['missing Page membership', h => h.env.pageNodeIds.set(h.page.id, [h.parent.id, h.peer.id])],
]) {
  test(`${name} target cannot borrow a Motion authoring source`, () => {
    const h = harness();configure(h);const before = durable(h);
    assert.equal(h.env.captureMotionAuthoringSource(), null);
    assert.equal(h.controller.addKeyframes(['x']), false);assertDenied(h, before);
    assert.equal(h.phases.includes('plan'), false);assert.equal(h.phases.includes('publish'), false);
  });
}

for (const [name, invalidate] of [
  ['equal replacement canonical reference', h => {
    const next = clone(h.alpha);h.nodeById.set(next.id, next);h.env.nodes[h.env.nodes.indexOf(h.alpha)] = next;
  }],
  ['exact canonical record version', h => h.env.inspectorPositionRecordVersions.set('document:alpha', 1)],
  ['Page auxiliary version', h => h.env.paintAuxiliaryRecordVersions.set(h.page, 1)],
  ['in-place canonical fingerprint', h => { h.alpha.privateNode.retain.push('foreign successor'); }],
  ['Page reference', h => {
    const page = clone(h.page);h.env.pageById.set(page.id, page);h.env.data.pages[0] = page;h.nodeById.set(page.id, page);
  }],
  ['ordered Page membership', h => h.env.pageNodeIds.set(h.page.id, [h.parent.id, h.peer.id, h.alpha.id])],
  ['ancestor canonical reference', h => {
    const parent = clone(h.parent);h.nodeById.set(parent.id, parent);h.env.nodes[h.env.nodes.indexOf(h.parent)] = parent;
  }],
  ['ancestor exact version', h => h.env.inspectorPositionRecordVersions.set('document:parent', 1)],
  ['negative parent record', h => {
    const parent = { id: 'missing-parent', pageId: h.page.id, type: 'FRAME' };h.nodeById.set(parent.id, parent);
  }],
  ['negative Style definition', h => h.styles.set('missing-style', { id: 'missing-style', type: 'STYLE', privateStyle: { retain: true } })],
  ['resolved Style definition successor', h => { h.styles.get('missing-style').privateStyle.retain = false; }],
  ['resolved Style exact version', h => h.env.inspectorPositionRecordVersions.set('document:missing-style', 1)],
  ['actor scope', h => { h.env.actorScopeEpoch += 1; }],
  ['actor ABA scope', h => {
    h.env.viewerContext.me.id = 'actor-b';h.env.actorScopeEpoch += 1;
    h.env.viewerContext.me.id = 'actor-a';h.env.actorScopeEpoch += 1;
  }],
  ['access ABA epoch', h => {
    h.env.window.FigmaViewerSessionAccess.role = 'viewer';h.env.invalidateMotionAuthoringAccessScope();
    h.env.window.FigmaViewerSessionAccess.role = 'edit';h.env.invalidateMotionAuthoringAccessScope();
  }],
]) {
  test(`planner-time ${name} invalidation keeps the foreign successor and cannot install the old Motion plan`, () => {
    const h = harness();
    if (name === 'negative parent record') h.alpha.parentId = 'missing-parent';
    if (name.startsWith('resolved Style')) h.styles.set('missing-style', { id: 'missing-style', privateStyle: { retain: true } });
    const roots = motionRoots(h.state), history = clone(h.localHistory);
    let successor;
    h.hooks.plan = () => { invalidate(h);successor = durable(h); };
    assert.equal(h.controller.addKeyframes(['x']), false);assert.ok(successor);
    assert.deepEqual(durable(h), successor);assert.deepEqual(motionRoots(h.state), roots);assert.deepEqual(h.localHistory, history);
    assert.equal(h.phases.includes('install'), false);assert.equal(h.phases.includes('publish'), false);
    assert.equal(h.events.some(([kind]) => kind === 'persist'), false);
  });
}

for (const [name, mutate] of [
  ['raw local canonical replacement', h => { h.state.localObjects[0] = clone(h.local); }],
  ['local draft/points version', h => { h.state.draftObject = { localObjectId: h.local.id, points: [{ x: 9, y: 12 }] }; }],
]) {
  test(`${name} after private planning retires the original local sampler`, () => {
    const h = harness({ target: 'local' }), roots = motionRoots(h.state), history = clone(h.localHistory);
    h.hooks.plan = () => mutate(h);
    assert.equal(h.controller.addKeyframes(['x']), false);assert.deepEqual(motionRoots(h.state), roots);assert.deepEqual(h.localHistory, history);
    assert.equal(h.phases.includes('install'), false);assert.equal(h.events.some(([kind]) => kind === 'persist'), false);
  });
}

for (const [name, override] of [
  ['bare true installation result', () => true], ['unissued receipt object', () => ({ installed: true })],
]) {
  test(`${name} cannot stand in for the native private installation receipt`, () => {
    const h = harness(), before = durable(h);h.faults.install = override;
    assert.equal(h.controller.addKeyframes(['x']), false);assertDenied(h, before);
    assert.equal(h.phases.includes('commitHistory'), false);assert.equal(h.phases.includes('publish'), false);
  });
}

test('missing installation ACK denies the exact installed successor and rolls its Motion roots back without history', () => {
  const h = harness(), before = durable(h), roots = [h.state.motionKeyframes, h.state.motionValuesByNode];
  h.faults.acknowledge = () => undefined;
  assert.equal(h.controller.addKeyframes(['x']), false);assertDenied(h, before);
  assert.strictEqual(h.state.motionKeyframes, roots[0]);assert.strictEqual(h.state.motionValuesByNode, roots[1]);
  assert.equal(h.phases.includes('commitHistory'), false);assert.equal(h.phases.includes('publish'), false);
});

test('actual ACK rejects a copied receipt despite identical source, plan and installed successor fields', () => {
  const h = harness();let forgedDenied = false;
  h.hooks.install = (captured, plan, history, _metadata, receipt) => {
    assert.ok(receipt);forgedDenied = h.actualPorts.acknowledge(captured, plan, history, { ...receipt }) === false;
  };
  assert.equal(h.controller.addKeyframes(['x']), true);assert.equal(forgedDenied, true);
  assert.equal(h.events.filter(([kind]) => kind === 'persist').length, 1);
});

test('publication-time foreign transition is permanently cancelled and restores the complete capped history cursor plus owned Motion roots', () => {
  const h = harness(), before = durable(h), undo = h.localHistory.undo.slice(), redo = h.localHistory.redo.slice();
  const roots = [h.state.motionKeyframes, h.state.motionValuesByNode];let attempted = 0;
  h.hooks.inspector = () => {
    if (attempted++) return;
    assert.equal(h.localHistory.undo.length, 3);assert.notStrictEqual(h.localHistory.undo[0], undo[0]);
    assert.equal(h.env.inspectorSessions.beforeTransition(), false, 'Real coordinator must request cancellation while Motion owns its writer');
  };
  assert.equal(h.controller.addKeyframes(['x']), false);assertDenied(h, before);
  for (let index = 0; index < undo.length; index++) assert.strictEqual(h.localHistory.undo[index], undo[index]);
  for (let index = 0; index < redo.length; index++) assert.strictEqual(h.localHistory.redo[index], redo[index]);
  assert.strictEqual(h.state.motionKeyframes, roots[0]);assert.strictEqual(h.state.motionValuesByNode, roots[1]);
  assert.equal(h.phases.filter(name => name === 'publish').length, 1);
  assert.ok(h.phases.includes('rollbackHistory'));assert.ok(h.phases.includes('rollback'));
  assert.equal(h.phases.filter(name => name === 'restorePresentation').length, 1);
});

test('a direct foreign complete Motion/history successor during publication survives cancellation and never persists as this authoring command', () => {
  const h = harness();let successor, foreignUndo, foreignRedo, foreignKeyframes, foreignValues, changed = false;
  h.hooks.inspector = () => {
    if (changed) return;changed = true;
    foreignKeyframes = { remote: { x: [{ time: 22, value: 808, privateKeyframe: { retain: ['peer'] } }] } };
    foreignValues = { remote: { privateValue: { retain: ['peer'] }, x: 808 } };
    foreignUndo = [{ label: 'foreign durable history', metadata: { complete: ['retain'] } }];
    foreignRedo = [{ label: 'foreign durable redo', privateEntry: { retain: true } }];
    h.state.motionKeyframes = foreignKeyframes;h.state.motionValuesByNode = foreignValues;h.state.motionCurrentTimeMs = 999;
    h.localHistory.undo = foreignUndo;h.localHistory.redo = foreignRedo;successor = durable(h);
  };
  assert.equal(h.controller.addKeyframes(['x']), false);assert.ok(successor);assert.deepEqual(durable(h), successor);
  assert.strictEqual(h.state.motionKeyframes, foreignKeyframes);assert.strictEqual(h.state.motionValuesByNode, foreignValues);
  assert.strictEqual(h.localHistory.undo, foreignUndo);assert.strictEqual(h.localHistory.redo, foreignRedo);
  assert.equal(h.events.some(([kind]) => kind === 'persist'), false);assert.equal(h.env.motionAuthoringTransactions.writing(), false);
});

test('a thrown mounted publisher rolls back exact owned roots and the complete capped history before restoring presentation', () => {
  const h = harness(), before = durable(h);let thrown = false;
  h.hooks.inspector = () => { if (!thrown) { thrown = true;throw new Error('observed mounted subscriber failure'); } };
  assert.equal(h.controller.addKeyframes(['x']), false);assert.equal(thrown, true);assertDenied(h, before);
  assert.equal(h.phases.filter(name => name === 'restorePresentation').length, 1);
});

test('planner-time direct foreign Motion/history replacement is rejected before installation and retained literally', () => {
  const h = harness();let successor;
  h.hooks.plan = () => {
    h.state.motionKeyframes = { peer: { x: [{ time: 0, value: 404, privateKeyframe: true }] } };
    h.state.motionValuesByNode = { peer: { x: 404, unknown: ['retain'] } };h.state.motionCurrentTimeMs = 123;
    h.localHistory.undo = [{ label: 'foreign before install' }];h.localHistory.redo = [{ label: 'foreign redo before install' }];
    successor = durable(h);
  };
  assert.equal(h.controller.addKeyframes(['x']), false);assert.deepEqual(durable(h), successor);
  assert.equal(h.phases.includes('install'), false);assert.equal(h.events.some(([kind]) => kind === 'persist'), false);
});

function animationClipboard({ duration = true } = {}) {
  return { type: 'figma-viewer/animation', tracks: {
    y: [{ time: 0, value: 10, privateKeyframe: { retain: ['clipboard start'] } },
      { time: 300, value: 30, privateKeyframe: { retain: ['clipboard end'] } }],
    importedTrack: [{ time: 90, value: { privateValue: ['imported'] }, privateKeyframe: true }],
  }, values: { y: 30, privateValue: { retain: ['clipboard'] } },
  ...(duration ? { durationMs: 300 } : {}), privatePayload: { retain: ['full clipboard'] } };
}

for (const target of ['document', 'local']) for (const duration of [true, false]) {
  test(`actual ${target} Paste animation ingress ${duration ? 'adopts clipboard duration and clamps playhead' : 'retains native duration and playhead'} with one complete before history`, () => {
    const h = harness({ target });h.state.copiedAnimation = animationClipboard({ duration });
    const payload = clone(h.state.copiedAnimation), before = durable(h), undo = h.localHistory.undo.slice();
    let staged = 0;
    h.hooks.stageHistory = (_captured, _plan, _metadata, history) => {
      staged++;assert.deepEqual(durable(h), before);
      assertSnapshotBefore(h, history.snapshot, before, 'paste animation');
    };
    assert.equal(h.env.pasteSelectionAnimationCommand(), true, h.errors.join('\n'));assert.equal(staged, 1);
    const id = target === 'local' ? h.local.id : h.alpha.id, expected = clone(before.roots);
    expected.keyframes[id] = payload.tracks;expected.valuesByNode[id] = payload.values;
    expected.currentTimeMs = duration ? 300 : 375;
    assert.deepEqual(motionRoots(h.state), expected);
    assert.equal(h.state.motionDurationMs, duration ? 300 : 2000);
    assert.deepEqual(h.env.nodes, before.nodes);assert.deepEqual(h.env.data.pages, before.pages);
    assert.deepEqual(h.state.localObjects, before.locals);assert.deepEqual(h.state.copiedAnimation, payload);
    assert.strictEqual(h.lastSource.copiedAnimation, h.state.copiedAnimation);
    assert.notStrictEqual(h.state.motionKeyframes[id], h.state.copiedAnimation.tracks);
    assert.notStrictEqual(h.state.motionValuesByNode[id], h.state.copiedAnimation.values);
    assert.deepEqual(h.lastPlan.metadata, { type: 'paste-animation', nodeId: id,
      properties: ['y', 'importedTrack'], label: 'Animation' });
    assert.equal(h.localHistory.undo.length, 3);assert.strictEqual(h.localHistory.undo[0], undo[1]);
    assert.strictEqual(h.localHistory.undo[1], undo[2]);assert.strictEqual(h.localHistory.undo[2], h.lastHistory.snapshot);
    assertSnapshotBefore(h, h.lastHistory.snapshot, before, 'paste animation');assert.deepEqual(h.localHistory.redo, []);
    for (const kind of ['inspector', 'preview', 'persist']) assert.equal(h.events.filter(([value]) => value === kind).length, 1, kind);
    assert.equal(h.phases.filter(value => value === 'publish').length, 1);
    assert.ok(h.phases.indexOf('acknowledge') < h.phases.indexOf('commitHistory'));
    assert.equal(h.events.at(-1)[0], 'persist');assert.equal(h.env.motionAuthoringTransactions.writing(), false);
  });
}

for (const [name, configure] of [
  ['missing clipboard payload', h => { h.state.copiedAnimation = null; }],
  ['readonly native source', h => h.classes.add('viewer-mode-readonly')],
]) {
  test(`actual Paste animation ${name} cannot author, stage history or persist`, () => {
    const h = harness();h.state.copiedAnimation = animationClipboard();configure(h);const before = durable(h);
    assert.equal(h.env.pasteSelectionAnimationCommand(), false);assertDenied(h, before);
    for (const phase of ['plan', 'stageHistory', 'install', 'publish']) assert.equal(h.phases.includes(phase), false, phase);
    assert.equal(h.events.some(([kind]) => ['preview', 'inspector'].includes(kind)), false);
  });
}

for (const [name, change] of [
  ['equal clipboard reference replacement', h => { h.state.copiedAnimation = clone(h.state.copiedAnimation); }],
  ['clipboard unknown-field fingerprint mutation', h => { h.state.copiedAnimation.privatePayload.retain.push('foreign clipboard successor'); }],
]) {
  test(`Paste animation ${name} after private planning retires the captured clipboard without native installation`, () => {
    const h = harness();h.state.copiedAnimation = animationClipboard();const before = durable(h);let successor;
    h.hooks.plan = () => { change(h);successor = clone(h.state.copiedAnimation); };
    assert.equal(h.env.pasteSelectionAnimationCommand(), false);assertDenied(h, before);
    assert.deepEqual(h.state.copiedAnimation, successor);assert.equal(h.phases.includes('install'), false);
  });
}

test('Paste animation installed without an explicit native ACK rolls back optional duration, playhead and complete roots before history', () => {
  const h = harness();h.state.copiedAnimation = animationClipboard();const before = durable(h);
  const roots = [h.state.motionKeyframes, h.state.motionValuesByNode];h.faults.acknowledge = () => undefined;
  assert.equal(h.env.pasteSelectionAnimationCommand(), false);assertDenied(h, before);
  assert.strictEqual(h.state.motionKeyframes, roots[0]);assert.strictEqual(h.state.motionValuesByNode, roots[1]);
  assert.equal(h.phases.includes('commitHistory'), false);assert.equal(h.phases.includes('publish'), false);
});

test('Paste animation publication cancellation restores optional duration and every capped history entry before denying persistence', () => {
  const h = harness();h.state.copiedAnimation = animationClipboard();const before = durable(h);
  const undo = h.localHistory.undo.slice(), redo = h.localHistory.redo.slice();let attempted = 0;
  h.hooks.inspector = () => {
    if (attempted++) return;
    assert.equal(h.state.motionDurationMs, 300);assert.equal(h.state.motionCurrentTimeMs, 300);
    assert.equal(h.env.inspectorSessions.beforeTransition(), false);
  };
  assert.equal(h.env.pasteSelectionAnimationCommand(), false);assertDenied(h, before);
  for (let index = 0; index < undo.length; index++) assert.strictEqual(h.localHistory.undo[index], undo[index]);
  for (let index = 0; index < redo.length; index++) assert.strictEqual(h.localHistory.redo[index], redo[index]);
  assert.equal(h.phases.filter(name => name === 'restorePresentation').length, 1);
});

test('foreign Motion roots, optional duration and complete history published during Paste animation are retained literally', () => {
  const h = harness();h.state.copiedAnimation = animationClipboard();let changed = false, successor;
  h.hooks.inspector = () => {
    if (changed) return;changed = true;
    h.state.motionKeyframes = { peer: { x: [{ time: 800, value: 903, privateKeyframe: { retain: ['foreign'] } }] } };
    h.state.motionValuesByNode = { peer: { x: 903, privateValue: ['foreign'] } };
    h.state.motionDurationMs = 1333;h.state.motionCurrentTimeMs = 800;
    h.localHistory.undo = [{ label: 'foreign paste publication', metadata: { retain: ['foreign undo'] } }];
    h.localHistory.redo = [{ label: 'foreign paste redo', privateEntry: ['retain'] }];successor = durable(h);
  };
  assert.equal(h.env.pasteSelectionAnimationCommand(), false);assert.ok(successor);assert.deepEqual(durable(h), successor);
  assert.equal(h.events.some(([kind]) => kind === 'persist'), false);assert.equal(h.env.motionAuthoringTransactions.writing(), false);
});

/** Actual main UI bindings, with the same canonical source/transaction/history
 * fixture above and the real native adapter + Zustand owner. Rendering remains
 * explicit fixture callbacks; this does not claim physical browser event order. */
function uiHarness(options = {}) {
  const h = harness({ ...options, historyLimit: 20 }), env = h.env;
  h.state.motionAutoKeyframe = false;
  Object.assign(env, { motionTimelineReady: true, motionTimelineAttached: true, motionTimelineUiReceipts: new WeakSet(),
    motionTimelineDisplayVersion: 0, motionTimelineFrameVersion: 0, readMotionTimelinePresentation,
    normalizeMotionTime, normalizeMotionDuration, normalizeMotionZoom });
  env.inspectorUiValue = () => ({ tab: 'motion' });
  const names = ['captureMotionTimelineTransportSource', 'captureMotionTimelineUiSource', 'motionTimelineUiSourceCurrent',
    'readMotionTimelineSnapshot', 'runMotionTimelineUiCommand', 'acceptMotionTimelineUiCommand'];
  for (const name of names) env[name] = evaluate(viewerFunctionSource(source, name), env);
  const adapter = createMotionTimelineNativeAdapter({
    captureSource: env.captureMotionTimelineUiSource, sourceCurrent: env.motionTimelineUiSourceCurrent,
    presentation: env.readMotionTimelineSnapshot,
    prepare: operation => operation.isCurrent() && env.prepareInspectorSessionMutation(operation),
    run: env.runMotionTimelineUiCommand, accept: env.acceptMotionTimelineUiCommand,
  });
  env.nativeMotionTimeline = adapter;
  const calls = { captures: [], successors: [], releases: [] }, engine = { ...adapter,
    capture(kind) { calls.captures.push(kind);return adapter.capture(kind); },
    captureSuccessor(token, kind) { calls.successors.push({ token, kind });return adapter.captureSuccessor(token, kind); },
    release(token) { calls.releases.push(token);return adapter.release(token); },
  };
  const store = createMotionTimelineStore(error => h.errors.push(`UI: ${String(error)}`));
  env.window.FigmigEditorUI = { cancelMotionTimelineInteractions: () => store.getState().cancelInteractions() };
  store.getState().install(engine);store.getState().publish(env.readMotionTimelineSnapshot());
  const originalInspector = env.renderInspector;
  env.renderInspector = () => { originalInspector();store.getState().publish(env.readMotionTimelineSnapshot()); };
  h.store = store;h.adapter = adapter;h.uiCalls = calls;h.ui = () => store.getState();
  h.closeUi = () => { store.getState().disconnect();adapter.dispose();h.controller.stopPlayback();assert.deepEqual(h.errors, []); };
  return h;
}

for (const target of ['document', 'local']) {
  test(`actual ${target} numeric UI terminal remains accepted after native writer unwind and retains full before history`, () => {
    const h = uiHarness({ target }), id = target === 'local' ? h.local.id : h.alpha.id, before = durable(h);
    const priorPersist = h.env.persistLocalScene;let postNativeCommitChecks = 0;
    h.env.persistLocalScene = () => {
      const write = h.env.motionTimelineUiWrite;
      assert.ok(write && write.nativeReceipt);assert.equal(h.env.motionAuthoringTransactions.writing(), false);
      assert.equal(h.env.motionTimelineUiReceipts.has(write), false, 'The still-global writer precedes the completed-write WeakSet');
      assert.equal(write.operation.isCurrent(), true, 'Exact owned installed/history source survives native transaction unwind');
      assert.equal(h.env.motionTimelineUiSourceCurrent(write.source), true);postNativeCommitChecks++;priorPersist();
    };
    try {
      const initial = h.ui().snapshot.numericFields.find(field => field.property === 'x').valueText;
      const receipt = h.ui().begin('x', initial);assert.ok(receipt);h.ui().input(receipt, '43.75px');
      assert.deepEqual(durable(h), before);assert.equal(h.ui().finish(receipt, 'enter', '43.75px'), true, h.errors.join('\n'));
      assert.equal(h.ui().finish(receipt, 'blur', 'late'), false);assert.equal(postNativeCommitChecks, 1);
      const expected = clone(before.roots);expected.valuesByNode[id].x = 43.75;
      assert.deepEqual(motionRoots(h.state), expected);assert.deepEqual(h.env.nodes, before.nodes);
      assert.deepEqual(h.env.data.pages, before.pages);assert.deepEqual(h.state.localObjects, before.locals);
      assert.equal(h.localHistory.undo.length, before.history.undo.length + 1);assert.deepEqual(h.localHistory.redo, []);
      assertSnapshotBefore(h, h.localHistory.undo.at(-1), before, 'motion position x');
      assert.equal(h.events.filter(([kind]) => kind === 'persist').length, 1);assert.equal(h.uiCalls.captures.length, 1);
      assert.equal(h.uiCalls.successors.length, 0);assert.deepEqual(h.ui().fields, {});
    } finally { h.closeUi(); }
  });

  test(`actual ${target} dirty blur→diamond uses the exact main accepted-source receipt and authors the original raw string`, () => {
    const h = uiHarness({ target }), id = target === 'local' ? h.local.id : h.alpha.id, before = durable(h), raw = ' 6e1 ';
    const command = { kind: 'keyframe', property: 'x', value: raw };
    try {
      const initial = h.ui().snapshot.numericFields.find(field => field.property === 'x').valueText;
      const receipt = h.ui().begin('x', initial);assert.ok(receipt);h.ui().input(receipt, raw);
      const gesture = h.ui().beginCommand(command);assert.ok(gesture);
      assert.equal(h.ui().finish(receipt, 'blur', raw), true);const afterValue = durable(h);
      assert.equal(h.state.motionValuesByNode[id].x, 61, 'Native value parsing preserves its existing strip-to-numeric grammar');
      assert.equal(h.ui().command(command, gesture), true, h.errors.join('\n'));assert.equal(h.ui().command(command, gesture), false);
      const expected = clone(before.roots);expected.valuesByNode[id].x = raw;
      expected.keyframes[id].x = [{ time: before.roots.currentTimeMs, value: raw }];
      assert.deepEqual(motionRoots(h.state), expected);assert.deepEqual(h.env.nodes, before.nodes);
      assert.deepEqual(h.env.data.pages, before.pages);assert.deepEqual(h.state.localObjects, before.locals);
      assert.equal(h.localHistory.undo.length, before.history.undo.length + 2);assert.deepEqual(h.localHistory.redo, []);
      assertSnapshotBefore(h, h.localHistory.undo.at(-2), before, 'motion position x');
      assertSnapshotBefore(h, h.localHistory.undo.at(-1), afterValue, 'motion position x');
      assert.equal(h.events.filter(([kind]) => kind === 'persist').length, 2);assert.equal(h.uiCalls.captures.length, 1);
      assert.equal(h.uiCalls.successors.length, 1);assert.equal(h.uiCalls.successors[0].kind, 'author');
      assert.equal(h.phases.filter(phase => phase === 'plan').length, 2);assert.equal(h.phases.filter(phase => phase === 'publish').length, 2);
    } finally { h.closeUi(); }
  });
}

for (const [name, invalidate] of [
  ['equal Motion root replacement', h => { h.state.motionValuesByNode = clone(h.state.motionValuesByNode); }],
  ['actor/access ABA', h => { h.env.invalidateMotionAuthoringAccessScope(); }],
  ['canonical node version', h => { h.env.inspectorPositionRecordVersions.set('document:alpha', 2); }],
]) test(`actual main dirty-click successor rejects ${name} after accepted blur without inferred recapture`, () => {
  const h = uiHarness(), command = { kind: 'keyframe', property: 'x', value: '77' };
  try {
    const receipt = h.ui().begin('x', h.ui().snapshot.numericFields.find(field => field.property === 'x').valueText);
    assert.ok(receipt);h.ui().input(receipt, '77');const gesture = h.ui().beginCommand(command);
    assert.equal(h.ui().finish(receipt, 'blur', '77'), true);invalidate(h);const before = durable(h);
    assert.equal(h.ui().command(command, gesture), false);assert.deepEqual(durable(h), before);
    assert.equal(h.uiCalls.captures.length, 1);assert.equal(h.phases.filter(phase => phase === 'plan').length, 1);
    assert.equal(h.events.filter(([kind]) => kind === 'persist').length, 1);
  } finally { h.closeUi(); }
});

test('actual main UI missing installation ACK denies the terminal and rolls back owned roots/history', () => {
  const h = uiHarness(), before = durable(h);h.faults.acknowledge = () => undefined;
  try {
    const receipt = h.ui().begin('x', h.ui().snapshot.numericFields.find(field => field.property === 'x').valueText);assert.ok(receipt);
    assert.equal(h.ui().finish(receipt, 'enter', '55'), false);assertDenied(h, before);
    assert.equal(h.phases.includes('publish'), false);assert.deepEqual(h.ui().fields, {});
  } finally { h.closeUi(); }
});

test('actual main UI publication-time foreign transition cancels and rolls back instead of granting an accepted terminal', () => {
  const h = uiHarness(), before = durable(h);let attempts = 0;
  h.hooks.inspector = () => { if (!attempts++) assert.equal(h.env.inspectorSessions.beforeTransition(), false); };
  try {
    const receipt = h.ui().begin('x', h.ui().snapshot.numericFields.find(field => field.property === 'x').valueText);assert.ok(receipt);
    assert.equal(h.ui().finish(receipt, 'enter', '55'), false);assertDenied(h, before);assert.deepEqual(h.ui().fields, {});
    assert.equal(h.phases.filter(phase => phase === 'restorePresentation').length, 1);
  } finally { h.closeUi(); }
});
