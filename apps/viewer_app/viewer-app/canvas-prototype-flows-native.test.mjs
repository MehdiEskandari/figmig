/** The real generic adapter, coordinator, native rename/updater, version
 * readers and captured installer run here. Selection preparation, scalar Canvas
 * projection, history snapshot serialization, renderer/storage/realtime delivery
 * and asset callbacks are observable fixture ports; this is not mounted QA. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createCanvasPrototypeFlowsNative } from './canvas-prototype-flows-native.js';
import { createInspectorSessionCoordinator } from './inspector-session-coordinator.js';
import { createVisibilityLockUtils } from '../core/visibility-lock-utils.js';
import { prototypeFlowStartingPointWithName } from './prototype-flow-starting-point.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';

const main = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const clone = value => structuredClone(value);
const declarations = ['readInspectorPositionTarget', 'nextPaintNodeRecordVersion', 'paintAuxiliaryRecordVersion',
  'prepareInspectorSessionMutation', 'withRealtimeNodeMirrorSuppressed', 'withLocalHistorySuppressed',
  'scheduleCollaborationGeometryChanged', 'syncNodeRecord', 'commitInspectorCapturedHistory',
  'applyInspectorCapturedDocumentEntries', 'applyMixedAutoLayoutEntries', 'updateNodeById',
  'prototypeInspectorMutationOptions', 'prototypeNodeCanOwnFlowStartingPoint',
  'renamePrototypeFlowStartingPoint', 'canvasPrototypeFlowCommandAllowed',
  'captureCanvasPrototypeFlowSource', 'canvasPrototypeFlowSourceCurrent',
  'beginPrototypeCanvasFlowStartingPointDrag', 'finishPrototypeCanvasFlowStartingPointDrag'];
const pointer = { button: 0, pointerId: 9, clientX: 120.25, clientY: 44.5 };

function fixture(t) {
  const page = { id: 'page', type: 'PAGE', children: ['frame', 'other'], privatePage: { retain: [1, null] } };
  const frame = { id: 'frame', type: 'FRAME', pageId: 'page', parentId: 'page', name: 'Frame',
    width: 390, height: 844, visible: true,
    prototypeStartingPoint: { name: ' Flow 1 ', description: 'Keep', descriptionHtml: '<p>Keep</p>',
      privatePoint: { retain: ['unknown', false] } }, privateNode: { retain: [{ deeper: 7 }] } };
  const other = { id: 'other', type: 'FRAME', pageId: 'page', parentId: 'page', name: 'Other',
    prototypeStartingPoint: { name: 'Flow 2' }, privateNode: { retain: 'other' } };
  const context = { available: true, editable: true, actor: 'actor-a', accessScopeEpoch: 0,
    documentId: 'doc-a', initialIdentity: 'bootstrap-a', pageId: 'page', pageGeneration: 1,
    selectionKey: 'document:other', permissionKey: 'editor', tab: 'prototype', historyEpoch: 0, realtimeEpoch: 0 };
  const events = [], errors = [], hooks = {}, ids = new WeakMap();
  let identity = 0, reads = 0, prepareCount = 0, engine;
  const env = {
    nodes: [frame, other], nodeById: new Map([[frame.id, frame], [other.id, other]]),
    data: { pages: [page] }, pageById: new Map([[page.id, page]]), pageNodeIds: new Map([[page.id, ['frame', 'other']]]),
    state: { pageId: 'page', selectedId: 'other', localObjects: [], draftObject: null, suppressSceneClick: false },
    localHistory: { undo: [], redo: [{ retain: 'redo' }], applying: false, suppressRecordDepth: 0 },
    CONST: { LOCAL_HISTORY_LIMIT: 100 }, applyingRealtimeUpdate: false,
    inspectorPositionRollbackDepth: 0, inspectorRecordBatchDepth: 0, suppressRealtimeNodeMirrorDepth: 0,
    inspectorPositionRecordVersions: new Map([['document:frame', 7], ['document:other', 11]]),
    paintAuxiliaryRecordVersions: new WeakMap(), persistedDocumentChangedNodeIds: new Set(['other']),
    pendingRealtimeDocumentNodeIds: new Set(), persistedDocumentStateCacheRevision: 5,
    persistedDocumentStateCache: {}, instancesByMasterId: new Map(), agentsMutationVersion: 0,
    pendingCollaborationGeometryNodeIds: new Set(), collaborationGeometryChangeFrame: 0,
    agentsPresentationReady: false, useIncrementalDerive: false, pendingSoftDeriveNodeIds: null,
    prototypeFlowStartingPointRename: null, prototypeFlowStartingPointDrag: null,
    currentPage: () => env.pageById.get(env.state.pageId),
    // This is the same explicit scalar scope port used by the factory. Like the
    // actual native reader it returns a new object, so retained drag authority
    // cannot change merely because fixture context values are updated.
    getCanvasPrototypeFlowContext: () => ({ ...context }),
    gradientEditSceneInteractionSuppressed: () => hooks.gradientSuppressed === true,
    viewerSessionAllowsMutation: () => context.editable,
    contextMenuIdentity(record) {
      if (!record || typeof record !== 'object') return 0;
      if (!ids.has(record)) ids.set(record, ++identity);return ids.get(record);
    },
    localObjectForId: () => null, prototypeFlowStartingPointWithName,
    inspectorSessions: createInspectorSessionCoordinator(),
    createLocalHistorySnapshot(label, options = {}) {
      const snapshot = { label, options, nodes: clone(env.nodes), pages: clone(env.data.pages) };
      events.push(['stage', snapshot]);return snapshot;
    },
    pushLocalHistorySnapshot(label, options) {
      env.localHistory.undo.push(env.createLocalHistorySnapshot(label, options));env.localHistory.redo = [];
      events.push(['ordinary-history']);
    },
    documentRecordsEquivalent: (left, right) => JSON.stringify(left) === JSON.stringify(right),
    nodeMutationNeedsComponentRefresh: () => false,
    assetsSourceRevisions: { changed: () => false }, scheduleAssetsPublication: () => {},
    documentAssetResolver: { registerNode(record) { events.push(['raw-install', record]);hooks.rawInstall?.(record); }, unregisterNode: () => {} },
    schedulePendingViewerLocationSelectionRestore: () => {},
    mirrorNodeMutationToRealtime(id, after, before) {
      if (!env.suppressRealtimeNodeMirrorDepth) events.push(['mirror-single', id, after, before]);
    },
    mirrorNodeMutationBatchToRealtime(entries, before) {
      events.push(['mirror-batch', entries, before, env.localHistory.undo.length]);
    },
    publishContextMenu() { events.push(['context']);hooks.publication?.(); },
    makeSourceTracker: { invalidate: () => {} },
    window: { requestAnimationFrame: () => 1, dispatchEvent: () => {} },
    CustomEvent: class { constructor(type, options) { this.type = type;this.detail = options.detail; } },
    refreshAfterNodeMutation(options) { events.push(['refresh', options]); },
    persistLocalScene() { events.push(['persist']); }, renderInspector() { events.push(['inspector']); },
    renderCanvas() { events.push(['canvas']); },
  };
  Object.assign(env, createVisibilityLockUtils({ getNodeById: id => env.nodeById.get(id) || env.pageById.get(id) }));
  for (const name of declarations)
    env[name] = Function('env', `with(env) { ${viewerFunctionSource(main, name)};return ${name}; }`)(env);
  const camera = { width: 1000, height: 1000, translateX: 0, translateY: 0, scale: 1 };
  const native = {
    getContext: () => context, currentPage: env.currentPage,
    pageVersion: record => env.paintAuxiliaryRecordVersion(record),
    pageNodeIds: record => env.pageNodeIds.get(record.id) || [],
    readTarget(id) { reads += 1;hooks.read?.(reads, id);return env.readInspectorPositionTarget('document', id); },
    eligible(record, { editable }) {
      hooks.eligible?.(record);
      return record.visible !== false && env.prototypeNodeCanOwnFlowStartingPoint(record)
        && (!editable || !env.nodeEffectivelyLocked(record));
    },
    prepareOpening(id) {
      prepareCount += 1;
      if (hooks.prepare && hooks.prepare(id) !== true) return false;
      if (!env.inspectorSessions.beforeTransition()) return false;
      env.state.selectedId = id;context.selectionKey = `document:${id}`;
      return true;
    },
    snapshot: () => ({ visible: context.available, pageId: env.state.pageId, camera,
      badges: [{ nodeId: frame.id, label: env.nodeById.get(frame.id).prototypeStartingPoint.name, editable: context.editable }] }),
    rename(id, name, metadata) {
      events.push(['rename', id, name, metadata.interactionId]);
      hooks.metadata?.(metadata);
      try { return env.renamePrototypeFlowStartingPoint(id, name, metadata); }
      catch (error) { errors.push(error);throw error; }
    },
    withWrite(callback) { events.push(['write-enter']);hooks.write?.();try { return callback(); } finally { events.push(['write-exit']); } },
    onCancel() { events.push(['cancel', engine.writing(), engine.interaction()]);hooks.cancel?.(); },
    select(id) { events.push(['select', id]);return true; },
    preview(id) { events.push(['preview', id]);return true; },
    beginDrag(id, input) {
      try { return env.beginPrototypeCanvasFlowStartingPointDrag(id, input); }
      catch (error) { errors.push(error);throw error; }
    },
    pan(input) { events.push(['pan', input]);camera.translateX += 20;return true; },
  };
  engine = createCanvasPrototypeFlowsNative(native);
  env.inspectorSessions.register('canvas-flow', {
    interactionId: engine.interaction, writing: engine.writing, requestCancel: engine.requestCancel, cancel: engine.cancel,
  });
  t.after(() => assert.deepEqual(errors, [], 'unexpected native dependency/assertion errors must not masquerade as denial'));
  const operation = token => ({ sectionToken: token, signal: new AbortController().signal, isCurrent: () => engine.isCurrent(token) });
  return { engine, native, env, events, hooks, context, frame, page, other, camera, operation,
    reads: () => reads, preparations: () => prepareCount,
    open: () => engine.open(frame.id),
    replace(record, advance = true) {
      env.nodeById.set(record.id, record);env.nodes[env.nodes.findIndex(node => node.id === record.id)] = record;
      if (advance) env.inspectorPositionRecordVersions.set(`document:${record.id}`,
        (env.inspectorPositionRecordVersions.get(`document:${record.id}`) || 0) + 1);
    },
  };
}

function noDurableEffects(h) {
  assert.equal(h.env.localHistory.undo.length, 0);assert.deepEqual(h.env.localHistory.redo, [{ retain: 'redo' }]);
  assert.equal(h.events.filter(entry => ['mirror-single', 'mirror-batch', 'persist', 'ordinary-history'].includes(entry[0])).length, 0);
  assert.equal(h.env.localHistory.suppressRecordDepth, 0);assert.equal(h.env.suppressRealtimeNodeMirrorDepth, 0);
  assert.equal(h.env.inspectorPositionRollbackDepth, 0);
}

function assertCapturedNativeDrag(h) {
  const drag = h.env.prototypeFlowStartingPointDrag;
  assert.deepEqual(drag, {
    nodeId: 'frame', pointerId: 9, startClientX: 120.25, startClientY: 44.5, didDrag: false,
    source: { context: { ...h.context }, page: h.page,
      pageVersion: String(h.env.paintAuxiliaryRecordVersion(h.page)), pageFingerprint: JSON.stringify(h.page),
      node: h.frame, version: h.env.readInspectorPositionTarget('document', h.frame.id).version,
      fingerprint: JSON.stringify(h.frame), membership: JSON.stringify(h.env.pageNodeIds.get(h.page.id)) },
    dx: 0, dy: 0,
  });
  assert.equal(drag.source.page, h.page);assert.equal(drag.source.node, h.frame);
  assert.notEqual(drag.source.context, h.context, 'drag retains the scalar scope at its own actual native opening');
  assert.equal(h.env.canvasPrototypeFlowSourceCurrent(drag.source), true);
  return drag;
}

test('factory requires concrete native readers and validates optional synchronous ports', t => {
  const h = fixture(t);
  for (const port of ['getContext', 'currentPage', 'pageVersion', 'pageNodeIds', 'readTarget', 'eligible',
    'prepareOpening', 'snapshot', 'rename', 'select', 'preview', 'beginDrag'])
    assert.throws(() => createCanvasPrototypeFlowsNative({ ...h.native, [port]: null }), new RegExp(port));
  for (const port of ['withWrite', 'onCancel', 'pan'])
    assert.throws(() => createCanvasPrototypeFlowsNative({ ...h.native, [port]: true }), new RegExp(port));
});

test('scalar snapshot is copied/frozen and cannot capture, select or expose record receipts', t => {
  const h = fixture(t), snapshot = h.engine.snapshot();
  assert.equal(Object.isFrozen(snapshot), true);assert.equal(Object.isFrozen(snapshot.camera), true);
  assert.equal(Object.isFrozen(snapshot.badges[0]), true);assert.notEqual(snapshot.camera, h.camera);
  assert.equal(h.reads(), 0);assert.equal(h.preparations(), 0);assert.equal(h.engine.interaction(), null);
  h.camera.translateX = 5;assert.equal(snapshot.camera.translateX, 0);
  h.native.snapshot = () => ({ record: new Map() });assert.equal(h.engine.snapshot(), null);
  h.native.snapshot = () => { h.context.actor = 'foreign';return { visible: true }; };
  assert.equal(h.engine.snapshot(), null);noDurableEffects(h);
});

test('owned preparatory selection captures only afterward and duplicate unfinished opening is idempotent', t => {
  const h = fixture(t), opened = h.open();
  assert.ok(opened);assert.equal(Object.isFrozen(opened), true);
  assert.deepEqual(Object.keys(opened).sort(), ['name', 'nodeId', 'token']);assert.equal(opened.name, 'Flow 1');
  assert.equal(h.env.state.selectedId, h.frame.id);assert.equal(h.context.selectionKey, 'document:frame');
  assert.equal(h.engine.isCurrent(opened.token), true);assert.equal(h.engine.renameNodeId(), h.frame.id);
  assert.equal(h.engine.interaction(), opened.token);assert.equal(h.engine.open(h.frame.id), opened);
  assert.equal(h.preparations(), 1);noDurableEffects(h);
});

for (const change of [
  ['same-ID FRAME replacement', h => h.replace(clone(h.frame))],
  ['in-place FRAME fingerprint', h => { h.frame.privateNode.retain.push('foreign'); }],
  ['FRAME record version', h => h.env.inspectorPositionRecordVersions.set('document:frame', 9)],
  ['same-ID Page replacement', h => h.env.pageById.set('page', clone(h.page))],
  ['in-place Page fingerprint', h => { h.page.privatePage.retain.push('foreign'); }],
  ['Page version', h => h.env.paintAuxiliaryRecordVersions.set(h.page, 1)],
  ['ordered page membership', h => h.env.pageNodeIds.set('page', ['other', 'frame'])],
  ['removed target membership', h => h.env.pageNodeIds.set('page', ['other'])],
  ['foreign actor', h => { h.context.actor = 'actor-b'; }],
  ['foreign selection', h => { h.context.selectionKey = 'document:other'; }],
  ['readonly permission', h => { h.context.editable = false;h.context.permissionKey = 'viewer'; }],
  ['history ingress', h => { h.context.available = false;h.context.historyEpoch += 1; }],
  ['realtime ingress', h => { h.context.available = false;h.context.realtimeEpoch += 1; }],
  ['new bootstrap', h => { h.context.initialIdentity = 'bootstrap-b'; }],
  ['Page/tab/visibility scope', h => { h.context.tab = 'design';h.context.available = false; }],
]) test(`${change[0]} permanently denies the old opening and terminal`, t => {
  const h = fixture(t), opened = h.open();assert.ok(opened);
  const oldContext = { ...h.context }, oldPage = clone(h.page), oldFrame = clone(h.frame);
  change[1](h);assert.equal(h.engine.isCurrent(opened.token), false);
  Object.assign(h.context, oldContext);Object.assign(h.page, oldPage);Object.assign(h.frame, oldFrame);
  h.env.pageById.set('page', h.page);h.replace(h.frame, false);h.env.pageNodeIds.set('page', ['frame', 'other']);
  h.env.inspectorPositionRecordVersions.set('document:frame', 7);h.env.paintAuxiliaryRecordVersions.delete(h.page);
  assert.equal(h.engine.isCurrent(opened.token), false, 'equal values/references later cannot revive a retired adapter section');
  assert.equal(h.engine.renameNodeId(), '');assert.equal(h.engine.interaction(), null);
  assert.equal(h.engine.finish(opened.token, 'Forbidden', h.operation(opened.token)), false);noDurableEffects(h);
});

test('record A→B→A is denied by native version even when no intermediate pointer was observed', t => {
  const h = fixture(t), opened = h.open();assert.ok(opened);
  h.replace(clone(h.frame));h.replace(h.frame);
  assert.equal(h.engine.isCurrent(opened.token), false);noDurableEffects(h);
});

test('actor A→B→A is denied by the canonical access epoch during preparation', t => {
  const h = fixture(t);
  h.hooks.prepare = () => { h.context.actor = 'actor-b';h.context.accessScopeEpoch += 1;h.context.actor = 'actor-a';return true; };
  assert.equal(h.open(), null);assert.equal(h.engine.renameNodeId(), '');noDurableEffects(h);
});

for (const [label, prepare] of [
  ['same-ID replacement', h => h.replace(clone(h.frame))],
  ['Page replacement', h => h.env.pageById.set('page', clone(h.page))],
  ['actor change', h => { h.context.actor = 'actor-b'; }],
  ['extra context key', h => { h.context.foreign = true; }],
  ['readonly', h => { h.context.editable = false; }],
]) test(`opening cannot adopt ${label} from an otherwise accepted preparation`, t => {
  const h = fixture(t);h.hooks.prepare = () => { prepare(h);return true; };
  assert.equal(h.open(), null);assert.equal(h.engine.interaction(), null);noDurableEffects(h);
});

test('source is reread around eligibility and projection; callback replacement cannot become captured authority', t => {
  const h = fixture(t);let calls = 0;
  h.hooks.eligible = () => { if (++calls === 2) h.replace(clone(h.frame)); };
  assert.equal(h.open(), null);noDurableEffects(h);
});

for (const [label, change] of [
  ['locked owner', h => { h.frame.locked = true; }],
  ['locked Page ancestor', h => { h.page.locked = true; }],
  ['nested FRAME', h => { h.frame.parentId = 'other'; }],
  ['wrong Page', h => { h.frame.pageId = 'foreign-page'; }],
  ['non-FRAME', h => { h.frame.type = 'RECTANGLE'; }],
  ['removed starting point', h => { delete h.frame.prototypeStartingPoint; }],
  ['hidden owner', h => { h.frame.visible = false; }],
  ['readonly Canvas', h => { h.context.editable = false; }],
]) test(`opening rejects ${label} without any selection or write`, t => {
  const h = fixture(t);change(h);assert.equal(h.open(), null);assert.equal(h.preparations(), 0);noDurableEffects(h);
});

for (const [label, value] of [['cancel', null], ['blank', '   '], ['unchanged', ' Flow 1 ']])
  test(`one ${label} terminal settles without authoring and keeps only the exact read-only focus token`, t => {
    const h = fixture(t), opened = h.open();assert.ok(opened);
    assert.equal(h.engine.finish(opened.token, value, h.operation(opened.token)), true);
    assert.equal(h.engine.renameNodeId(), '');assert.equal(h.engine.interaction(), null);
    assert.equal(h.engine.isCurrent(opened.token), true);
    assert.equal(h.engine.finish(opened.token, 'Second', h.operation(opened.token)), false);
    assert.equal(h.events.some(entry => entry[0] === 'rename'), false);noDurableEffects(h);
    h.engine.release(opened.token);assert.equal(h.engine.isCurrent(opened.token), false);
  });

test('imported blank baseline is not replaced by display fallback on a no-op terminal', t => {
  const h = fixture(t);h.frame.prototypeStartingPoint.name = '';
  const opened = h.open();assert.equal(opened.name, '');
  assert.equal(h.engine.finish(opened.token, ' ', h.operation(opened.token)), true);
  assert.equal(h.env.nodeById.get('frame').prototypeStartingPoint.name, '');noDurableEffects(h);
});

test('real native rename ACKs exact complete successor before one history/mirror and retains the token', t => {
  const h = fixture(t), opened = h.open();assert.ok(opened);let metadata;
  h.hooks.metadata = value => {
    metadata = value;
    assert.equal(h.engine.writing(), true);assert.equal(h.engine.interaction(), value.interactionId);
    assert.notEqual(value.interactionId, opened.token);
  };
  assert.equal(h.engine.finish(opened.token, '  New name  ', h.operation(opened.token)), true);
  const after = h.env.nodeById.get('frame');
  assert.notEqual(after, h.frame);assert.deepEqual(after, {
    ...h.frame, prototypeStartingPoint: { ...h.frame.prototypeStartingPoint, name: 'New name' },
  });
  assert.equal(h.env.nodeById.get('other'), h.other);assert.equal(h.env.currentPage(), h.page);
  assert.equal(h.env.readInspectorPositionTarget('document', 'frame').version, '8:0:0');
  assert.equal(h.env.localHistory.undo.length, 1);assert.deepEqual(h.env.localHistory.redo, []);
  assert.equal(h.env.localHistory.undo[0].label, 'rename prototype flow starting point');
  assert.deepEqual(h.env.localHistory.undo[0].nodes, [h.frame, h.other]);
  const mirrors = h.events.filter(entry => entry[0] === 'mirror-batch');assert.equal(mirrors.length, 1);
  assert.equal(mirrors[0][3], 1);assert.equal(mirrors[0][2].get('frame'), h.frame);
  assert.equal(h.events.filter(entry => entry[0] === 'mirror-single').length, 0);
  assert.equal(h.events.filter(entry => entry[0] === 'persist').length, 1);
  assert.equal(h.engine.isCurrent(opened.token), true);assert.equal(h.engine.interaction(), null);
  assert.equal(h.engine.finish(opened.token, 'Duplicated', h.operation(opened.token)), false);
  assert.equal(metadata.isCurrent(), false, 'native transaction metadata is dead after the synchronous writer');
});

test('actual Canvas scope stays current during the captured history-suppressed native install', t => {
  const h = fixture(t);
  Object.assign(h.env, {
    canvasPrototypeFlowsReady: true, prototypePlayerSurface: false,
    versionHistory: { open: false }, pageSwitchSettleToken: 1,
    canvasPrototypeFlowAccessEpoch: 0, variableDefinitionRevision: 0,
    initialNodeById: new Map(), inspectorUiValue: () => ({ tab: 'prototype' }),
    fileHeaderContextKey: () => 'doc-a',
    viewerContext: { documentId: 'doc-a', me: { id: 'actor-a' }, yourRole: 'editor' },
    document: { body: { classList: { contains: () => false } } },
  });
  h.env.window.FigmaViewerSessionAccess = { role: 'editor', mode: 'edit' };
  h.env.window.FigmaViewerComments = { service: { getScopeEpoch: () => 0 } };
  Object.assign(h.env.state, { pageSwitchSettling: false, prototypePlaybackActive: false,
    activeLocalObjectId: null, activeToolbarMode: 'design', activeTool: 'move', activeMoveTool: 'move',
    selectedLayerTreeId: 'other', selectedLayerTreeIds: ['other'], vectorEditNodeId: null, localVectorEditObjectId: null });
  const readContext = Function('env', `with(env) { ${viewerFunctionSource(main, 'getCanvasPrototypeFlowContext')};return getCanvasPrototypeFlowContext; }`)(h.env);
  h.env.getCanvasPrototypeFlowContext = readContext;
  h.native.getContext = readContext;
  const opened = h.open();assert.ok(opened);
  const openingContext = readContext(), installDepths = [];
  h.hooks.rawInstall = () => {
    installDepths.push(h.env.localHistory.suppressRecordDepth);
    assert.deepEqual(readContext(), openingContext,
      'private installer bookkeeping cannot invalidate the exact captured permission scope');
  };
  assert.equal(h.engine.finish(opened.token, 'Mounted rename', h.operation(opened.token)), true);
  assert.deepEqual(installDepths, [1]);
  assert.deepEqual(h.env.nodeById.get('frame'), { ...h.frame,
    prototypeStartingPoint: { ...h.frame.prototypeStartingPoint, name: 'Mounted rename' } });
  assert.equal(h.env.currentPage(), h.page);assert.equal(h.env.nodeById.get('other'), h.other);
  assert.equal(h.env.localHistory.undo.length, 1);assert.deepEqual(h.env.localHistory.redo, []);
  assert.deepEqual(h.env.localHistory.undo[0].nodes, [h.frame, h.other]);
  assert.equal(h.events.filter(entry => entry[0] === 'mirror-batch').length, 1);
  assert.equal(h.events.filter(entry => entry[0] === 'persist').length, 1);
  assert.equal(h.env.localHistory.suppressRecordDepth, 0);
});

test('pre-existing history suppression still denies native Flow rename and drag', t => {
  const h = fixture(t), opened = h.open();assert.ok(opened);
  h.env.localHistory.suppressRecordDepth = 1;
  assert.equal(h.engine.finish(opened.token, 'Forbidden', h.operation(opened.token)), false);
  assert.equal(h.env.beginPrototypeCanvasFlowStartingPointDrag('frame', pointer), false);
  assert.equal(h.env.prototypeFlowStartingPointDrag, null);
  assert.equal(h.env.nodeById.get('frame'), h.frame);
  h.env.localHistory.suppressRecordDepth = 0;noDurableEffects(h);
});

for (const boundary of ['suppressRecordDepth', 'applying']) {
  test(`actual active Flow drag retires without mutation inside history ${boundary}`, t => {
    const h = fixture(t);
    assert.equal(h.env.beginPrototypeCanvasFlowStartingPointDrag('frame', pointer), true);
    h.env.prototypeFlowStartingPointDrag.didDrag = true;
    h.env.publishCanvasPrototypeFlows = () => h.events.push(['flow-publication']);
    h.env.localHistory[boundary] = boundary === 'applying' ? true : 1;
    assert.equal(h.env.finishPrototypeCanvasFlowStartingPointDrag(pointer), true);
    assert.equal(h.env.prototypeFlowStartingPointDrag, null);
    assert.equal(h.env.state.suppressSceneClick, false);
    assert.equal(h.env.nodeById.get('frame'), h.frame);assert.equal(h.env.currentPage(), h.page);
    h.env.localHistory[boundary] = boundary === 'applying' ? false : 0;
    noDurableEffects(h);
  });
}

for (const [label, mutate] of [
  ['foreign section', (h, op) => { op.sectionToken = 'other-section'; }],
  ['aborted operation', (h, op) => { const controller = new AbortController();controller.abort();op.signal = controller.signal; }],
  ['rejected operation', (h, op) => { op.isCurrent = () => false; }],
  ['asynchronous operation', (h, op) => { op.isCurrent = async () => true; }],
  ['throwing operation', (h, op) => { op.isCurrent = () => { throw new Error('operation retired'); }; }],
  ['reentrant cancellation', (h, op) => { op.isCurrent = () => { h.engine.cancel();return true; }; }],
]) test(`${label} consumes and denies the terminal without writing`, t => {
  const h = fixture(t), opened = h.open(), op = h.operation(opened.token);mutate(h, op);
  assert.equal(h.engine.finish(opened.token, 'Denied', op), false);
  assert.equal(h.engine.finish(opened.token, 'Retry', h.operation(opened.token)), false);
  assert.equal(h.engine.isCurrent(opened.token), false);noDurableEffects(h);
});

test('a successful native return without real prepare/ACK is rejected rather than treated as a no-op', t => {
  const h = fixture(t), opened = h.open();h.native.rename = () => true;
  assert.equal(h.engine.finish(opened.token, 'Fake success', h.operation(opened.token)), false);
  assert.equal(h.engine.isCurrent(opened.token), false);noDurableEffects(h);
});

test('a failed native installer is never translated to successful closed no-op', t => {
  const h = fixture(t), opened = h.open();
  h.env.applyMixedAutoLayoutEntries = () => ({ installed: false });
  assert.equal(h.engine.finish(opened.token, 'Not installed', h.operation(opened.token)), false);
  assert.equal(h.engine.isCurrent(opened.token), false);assert.equal(h.env.nodeById.get('frame'), h.frame);
  assert.equal(h.events.some(entry => entry[0] === 'rename'), true);
  assert.equal(h.events.some(entry => entry[0] === 'refresh'), false);noDurableEffects(h);
});

test('the actual native history-application guard denies dispatch even before a new Canvas publication', t => {
  const h = fixture(t), opened = h.open();h.env.localHistory.applying = true;
  assert.equal(h.engine.finish(opened.token, 'During restore', h.operation(opened.token)), false);
  assert.equal(h.env.nodeById.get('frame'), h.frame);assert.equal(h.engine.isCurrent(opened.token), false);
  h.env.localHistory.applying = false;noDurableEffects(h);
});

test('observed ACK wrapper preserves the actual adapter denial of an uncaptured or mismatched plan', t => {
  const h = fixture(t), opened = h.open(), outcomes = [];
  h.native.rename = (id, name, metadata) => {
    outcomes.push(metadata.prepareInstall([{ owner: 'document', id, before: clone(h.frame),
      after: prototypeFlowStartingPointWithName(h.frame, name), afterVersion: '8:0:0' }]));
    outcomes.push(metadata.acknowledgeInstall([]));return true;
  };
  assert.equal(h.engine.finish(opened.token, 'Mismatched', h.operation(opened.token)), false);
  assert.deepEqual(outcomes, [false, false]);noDurableEffects(h);
});

test('malformed terminal consumes once and cannot retry with a new value', t => {
  const h = fixture(t), opened = h.open();
  assert.equal(h.engine.finish(opened.token, { value: 'Wrong type' }, h.operation(opened.token)), false);
  assert.equal(h.engine.finish(opened.token, 'Retry', h.operation(opened.token)), false);noDurableEffects(h);
});

test('foreign coordinator transition during pending writer retires before dispatch and notifies only after unwind', t => {
  const h = fixture(t), opened = h.open();let veto, cancellationCurrent;
  const priorCancellations = h.events.filter(entry => entry[0] === 'cancel').length;
  h.hooks.write = () => { veto = h.env.inspectorSessions.beforeTransition();cancellationCurrent = h.engine.isCurrent(opened.token); };
  assert.equal(h.engine.finish(opened.token, 'Denied', h.operation(opened.token)), false);
  assert.equal(veto, false);assert.equal(cancellationCurrent, false);
  assert.deepEqual(h.events.filter(entry => entry[0] === 'cancel').slice(priorCancellations), [['cancel', false, null]]);
  assert.ok(h.events.findLastIndex(entry => entry[0] === 'cancel') > h.events.findIndex(entry => entry[0] === 'write-exit'));
  assert.equal(h.events.some(entry => entry[0] === 'rename'), false);noDurableEffects(h);
});

test('foreign coordinator mutation during raw install causes actual owned rollback, no history/mirror and delayed cancellation', t => {
  const h = fixture(t), opened = h.open();let veto, currentAtInstall;
  const priorCancellations = h.events.filter(entry => entry[0] === 'cancel').length;
  h.hooks.rawInstall = record => {
    if (record === h.frame) return;
    veto = h.env.inspectorSessions.beforeMutation({ interactionId: 'foreign-operation' });
    currentAtInstall = h.engine.isCurrent(opened.token);
  };
  assert.equal(h.engine.finish(opened.token, 'Rolled back', h.operation(opened.token)), false);
  assert.equal(veto, false);assert.equal(currentAtInstall, false);
  assert.equal(h.env.nodeById.get('frame'), h.frame);assert.equal(h.env.nodes[0], h.frame);
  assert.equal(h.env.readInspectorPositionTarget('document', 'frame').version, '7:0:0');
  assert.deepEqual([...h.env.persistedDocumentChangedNodeIds], ['other']);
  assert.deepEqual(h.events.filter(entry => entry[0] === 'cancel').slice(priorCancellations), [['cancel', false, null]]);
  assert.equal(h.engine.isCurrent(opened.token), false);noDurableEffects(h);
});

test('idle foreign mutation retires draft before its notification; exact own operation bypasses only its own coordinator owner', t => {
  const h = fixture(t), opened = h.open();let currentAtNotification;
  h.hooks.cancel = () => { currentAtNotification = h.engine.isCurrent(opened.token); };
  assert.equal(h.env.inspectorSessions.beforeMutation({ interactionId: 'foreign' }), true);
  assert.equal(currentAtNotification, false);assert.equal(h.engine.renameNodeId(), '');
  const next = h.open();assert.ok(next);assert.notEqual(next.token, opened.token);
  assert.equal(h.engine.finish(next.token, 'Owned', h.operation(next.token)), true);
  assert.equal(h.env.localHistory.undo.length, 1);
});

test('asynchronous native writer and late scheduled callback cannot acquire a retired terminal', t => {
  const h = fixture(t), opened = h.open();let callback;
  h.native.withWrite = value => { callback = value;return Promise.resolve(true); };
  assert.equal(h.engine.finish(opened.token, 'Late', h.operation(opened.token)), false);
  assert.equal(callback(), false);assert.equal(h.engine.isCurrent(opened.token), false);noDurableEffects(h);
});

test('asynchronous native rename return is denied without ACK', t => {
  const h = fixture(t), opened = h.open();h.native.rename = async () => true;
  assert.equal(h.engine.finish(opened.token, 'Async', h.operation(opened.token)), false);noDurableEffects(h);
});

test('reentrant finish/open/gesture cannot compete with the actual writer', t => {
  const h = fixture(t), opened = h.open(), outcomes = [];
  h.hooks.metadata = () => outcomes.push(h.engine.finish(opened.token, 'Nested', h.operation(opened.token)),
    h.engine.open('other'), h.engine.select('other'), h.engine.beginDrag('other', pointer));
  assert.equal(h.engine.finish(opened.token, 'Only writer', h.operation(opened.token)), true);
  assert.deepEqual(outcomes, [false, null, false, false]);assert.equal(h.env.localHistory.undo.length, 1);
});

test('unfinished rename blocks gestures; accepted terminal permits native drag and retires old focus authority', t => {
  const h = fixture(t), opened = h.open();
  assert.equal(h.engine.select('frame'), false);assert.equal(h.engine.preview('frame'), false);
  assert.equal(h.engine.beginDrag('frame', pointer), false);
  assert.equal(h.engine.finish(opened.token, null, h.operation(opened.token)), true);
  assert.equal(h.engine.beginDrag('frame', pointer), true);
  assert.equal(h.engine.isCurrent(opened.token), false);
  assertCapturedNativeDrag(h);assert.equal(h.env.state.suppressSceneClick, true);noDurableEffects(h);
});

test('actual native drag gates use the copied editable scope and preserve non-consuming click suppression', t => {
  const h = fixture(t);
  for (const [enable, disable] of [
    [() => { h.context.editable = false; }, () => { h.context.editable = true; }],
    [() => { h.hooks.gradientSuppressed = true; }, () => { h.hooks.gradientSuppressed = false; }],
    [() => { h.env.state.spacePanActive = true; }, () => { h.env.state.spacePanActive = false; }],
    [() => { h.env.state.activeTool = 'move';h.env.state.activeMoveTool = 'hand'; },
      () => { h.env.state.activeMoveTool = 'select'; }],
  ]) {
    enable();assert.equal(h.native.beginDrag('frame', pointer), false);
    assert.equal(h.env.prototypeFlowStartingPointDrag, null);disable();
  }
  h.env.state.suppressSceneClick = true;
  assert.equal(h.engine.beginDrag('frame', pointer), true);
  assert.equal(h.env.state.suppressSceneClick, true, 'beginDrag checks commandAllowed(false), without consuming the subsequent click');
  assertCapturedNativeDrag(h);noDurableEffects(h);
});

for (const [label, change] of [
  ['same-ID target replacement', h => h.replace(clone(h.frame))],
  ['Page version ingress', h => h.env.paintAuxiliaryRecordVersions.set(h.page, 1)],
  ['ordered membership change', h => h.env.pageNodeIds.set('page', ['other', 'frame'])],
  ['foreign actor scope', h => { h.context.actor = 'actor-b'; }],
  ['readonly permission scope', h => { h.context.editable = false;h.context.permissionKey = 'viewer'; }],
]) test(`actual native drag retained source denies ${label}`, t => {
  const h = fixture(t);assert.equal(h.engine.beginDrag('frame', pointer), true);
  const drag = assertCapturedNativeDrag(h), capturedContext = { ...drag.source.context };
  change(h);assert.equal(h.env.canvasPrototypeFlowSourceCurrent(drag.source), false);
  assert.deepEqual(drag.source.context, capturedContext, 'live scalar publication cannot overwrite the retained native receipt');
  assert.equal(h.env.prototypeFlowStartingPointDrag, drag);noDurableEffects(h);
});

test('readonly selection and preview remain available while rename and drag deny', t => {
  const h = fixture(t);h.context.editable = false;
  assert.equal(h.open(), null);assert.equal(h.engine.beginDrag('frame', pointer), false);
  assert.equal(h.engine.select('frame'), true);assert.equal(h.engine.preview('frame'), true);
  assert.deepEqual(h.events.filter(entry => ['select', 'preview'].includes(entry[0])), [['select', 'frame'], ['preview', 'frame']]);
  noDurableEffects(h);
});

test('cancel invokes the injected root lifetime terminal for native-only drag without inventing a rename owner', t => {
  const h = fixture(t);let notifications = 0;
  assert.equal(h.engine.beginDrag('frame', pointer), true);
  assertCapturedNativeDrag(h);assert.equal(h.engine.renameNodeId(), '');
  assert.equal(h.engine.interaction(), null);assert.equal(h.engine.writing(), false);
  h.hooks.cancel = () => { notifications += 1;h.env.prototypeFlowStartingPointDrag = null; };
  assert.equal(h.engine.cancel(), true);assert.equal(notifications, 1);
  assert.equal(h.env.prototypeFlowStartingPointDrag, null);
  assert.deepEqual(h.events.filter(entry => entry[0] === 'cancel'), [['cancel', false, null]]);noDurableEffects(h);
});

test('pan copies finite pointer scalars without capturing records and preserves unfinished opening through geometry publication', t => {
  const h = fixture(t), opened = h.open(), beforeReads = h.reads();
  const input = { ...pointer, button: 1, buttons: 4, altKey: false, ctrlKey: false, shiftKey: true, metaKey: false, target: {} };
  assert.equal(h.engine.pan(input), true);assert.equal(h.reads(), beforeReads);
  const copied = h.events.find(entry => entry[0] === 'pan')[1];assert.equal(Object.isFrozen(copied), true);
  assert.equal(Object.hasOwn(copied, 'target'), false);assert.equal(h.engine.snapshot().camera.translateX, 20);
  assert.equal(h.engine.isCurrent(opened.token), true);assert.equal(h.engine.renameNodeId(), 'frame');
  assert.equal(h.engine.open('frame'), opened);noDurableEffects(h);
});

test('readonly pan is allowed; invalid pointers, unavailable scope and missing pan port deny', t => {
  const h = fixture(t);h.context.editable = false;
  assert.equal(h.engine.pan({ ...pointer, button: 1 }), true);
  for (const input of [{ ...pointer, clientX: NaN }, { ...pointer, clientY: Infinity }, { ...pointer, pointerId: -1 },
    { ...pointer, button: 4 }, { ...pointer, altKey: 'false' }, { ...pointer, buttons: 1.5 }]) {
    assert.equal(h.engine.pan(input), false);assert.equal(h.engine.beginDrag('frame', input), false);
  }
  h.context.available = false;assert.equal(h.engine.pan(pointer), false);
  h.native.pan = undefined;assert.equal(h.engine.pan(pointer), false);noDurableEffects(h);
});

test('release is exact-member only, cancellation permanently retires focus and dispose prevents every entry', t => {
  const h = fixture(t), opened = h.open();h.engine.release('foreign');assert.equal(h.engine.isCurrent(opened.token), true);
  h.engine.release(opened.token);assert.equal(h.engine.isCurrent(opened.token), false);
  const next = h.open();assert.ok(next);assert.equal(h.engine.finish(next.token, '', h.operation(next.token)), true);
  assert.equal(h.engine.cancel(), true);assert.equal(h.engine.isCurrent(next.token), false);
  h.engine.dispose();assert.equal(h.open(), null);assert.equal(h.engine.snapshot(), null);
  assert.equal(h.engine.select('frame'), false);assert.equal(h.engine.pan(pointer), false);
  assert.equal(h.engine.renameNodeId(), '');assert.equal(h.engine.interaction(), null);noDurableEffects(h);
});

test('disposal is already unavailable before its native cancel notification can reenter', t => {
  const h = fixture(t), opened = h.open(), outcomes = [];
  h.hooks.cancel = () => outcomes.push(h.open(), h.engine.preview('frame'), h.engine.isCurrent(opened.token));
  h.engine.dispose();assert.deepEqual(outcomes, [null, false, false]);noDurableEffects(h);
});
