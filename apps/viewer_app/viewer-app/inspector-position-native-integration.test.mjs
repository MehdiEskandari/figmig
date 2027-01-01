import { installInspectorAppearanceHarness, installInspectorFillHarness, installCanvasPrototypeFlowsHarness } from './inspector-session-test-support.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { parseAst } from 'rolldown/parseAst';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { createInspectorSessionCoordinator } from './inspector-session-coordinator.js';
import { createMotionAuthoringTransaction } from './motion-authoring-transaction.js';
import { createInspectorPositionReactAdapter } from './inspector-position-react-adapter.js';
import { createInspectorPositionTransaction } from './inspector-position-transaction.js';
import { createInspectorPositionScalarWriter, createInspectorPositionCommandExecutor } from './inspector-position-native-commands.js';
import { planInspectorRecords } from './inspector-record-plan.js';
import { createInspectorPositionPresentation } from './inspector-position-presentation.js';
import { selectionUsesPeerChrome } from './selection-peer-chrome-utils.js';
import { createLocalObjectRecordUtils } from './local-object-record-utils.js';
import { applyTypographyDraftToLocalTextRecord } from './typography-mutation-utils.js';
import { nativeLineLocalMetrics } from './native-line-geometry-utils.js';
import { rotateAffineRecord } from './multi-selection-transform-utils.js';

const { outputFiles } = await build({
  stdin: {
    contents: "export { createInspectorPositionStore } from './src/features/inspector-position/store';export { createCommentsStore } from './src/features/comments/store';",
    resolveDir: fileURLToPath(new URL('..', import.meta.url)),
  },
  bundle: true, write: false, platform: 'node', format: 'esm',
});
const { createInspectorPositionStore, createCommentsStore } = await import(
  `data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`
);

// Execute the installed native registration, capture/apply/terminal, typed
// record sinks and compact history owners. Renderer/realtime ports below are
// observable boundaries, not a browser or complete geometry parity fixture.
const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const functions = new Map(), registrations = new Map(), sessionRegistrations = [];
function visit(node) {
  if (!node || typeof node !== 'object') return;
  if (node.type === 'ExpressionStatement' && node.expression?.callee?.object?.name === 'inspectorSessions') sessionRegistrations.push(source.slice(node.start, node.end));
  if (node.type === 'FunctionDeclaration' && node.id) functions.set(node.id.name, source.slice(node.start, node.end));
  if (node.type === 'VariableDeclarator' && node.id?.name === 'inspectorPositionScalarWriter') {
    registrations.set(node.id.name, source.slice(node.init.start, node.init.end));
  }
  if (node.type === 'AssignmentExpression' && node.left?.name === 'inspectorPositionTransactions') {
    registrations.set(node.left.name, source.slice(node.right.start, node.right.end));
  }
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === 'object') visit(value);
  }
}
visit(parseAst(source));
const native = (name, env) => {
  if(!Object.hasOwn(env,'nativeVariableBindingCreation'))env.nativeVariableBindingCreation=null;
  assert.ok(functions.has(name), `Missing installed native function ${name}`);
  return Function('env', `with(env){return (${functions.get(name)});}`)(env);
};
const registered = (name, env) => {
  assert.ok(registrations.has(name), `Missing installed native registration ${name}`);
  return Function('env', `with(env){return (${registrations.get(name)});}`)(env);
};
const copy = value => structuredClone(value);
const equal = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const noop = () => {};

function harness({ multi = false, vector = null, historyLimit = 100, hierarchy = null } = {}) {
  const documents = new Map([
    ['a', { id: 'a', type: vector === 'document' ? 'VECTOR' : 'RECTANGLE', pageId: 'page-a', parentId: 'page-a', x: 10, y: 20, width: 30, height: 40, rotation: 0, fills: [{ color: '#abc' }], points: [{ x: 10, y: 20 }, { x: 40, y: 60 }] }],
    ['b', { id: 'b', type: 'RECTANGLE', pageId: 'page-a', parentId: 'page-a', x: 70, y: 80, width: 20, height: 20, rotation: 0 }],
  ]);
  const local = { id: 'pen', kind: 'pen', pageId: 'page-a', parentId: 'page-a', x: 10, y: 20, width: 30, height: 40, points: [{ x: 10, y: 20 }, { x: 40, y: 60 }], fills: [] };
  const state = {
    pageId: 'page-a', selectedId: vector === 'pen-draft' ? null : 'a', activeLocalObjectId: vector === 'pen-draft' ? 'pen' : null,
    selectedLayerTreeId: 'a', selectedLayerTreeIds: multi ? ['a', 'b'] : ['a'],
    activeTool: vector === 'pen-draft' ? 'pen' : 'move', activeMoveTool: 'move', activeToolbarMode: 'design',
    selectedVectorPointIndices: vector === 'document' ? [0] : [], localObjects: [local],
    draftObject: vector === 'pen-draft' ? { tool: 'pen', localObjectId: 'pen', points: copy(local.points) } : null,
    inspectorMutationPreview: null, inspectorMultiSelectionMutationPreview: null,
  };
  const localHistory = { undo: [], redo: [], applying: false, suppressRecordDepth: 0 };
  const calls = [], identities = new WeakMap();
  let nextIdentity = 0, editable = true, actor = 'actor-a', afterPublication = noop;
  const identity = value => {
    if (!value || typeof value !== 'object') return '';
    if (!identities.has(value)) identities.set(value, ++nextIdentity);
    return identities.get(value);
  };
  const selection = () => {
    const ids = state.activeLocalObjectId ? [state.activeLocalObjectId] : state.selectedLayerTreeIds;
    const entries = ids.map(id => {
      const owner = state.activeLocalObjectId ? 'local' : 'document';
      const record = owner === 'local' ? state.localObjects.find(item => item.id === id) : documents.get(id);
      return { owner, sourceId: id, id, key: `${owner}:${id}`, pageId: state.pageId, record, inspectorNode: record, movable: true, locked: false };
    });
    return { entries, rootEntries: entries, primary: entries[0], isMulti: entries.length > 1 };
  };
  const env = {
    state, nodeById: documents, localHistory, CONST: { LOCAL_HISTORY_LIMIT: historyLimit },
    inspectorPositionReady: true, inspectorPositionAttached: true, inspectorPositionTransitioning: false,
    inspectorPositionWriting: 0, inspectorPositionRollbackDepth: 0, inspectorRecordBatchDepth: 0,
    inspectorPositionEpoch: 0, inspectorPositionInteractionId: null, inspectorPositionRecordVersions: new Map(),
    inspectorPositionUi: { cancelInteractions: noop }, inspectorPositionTransactions: null,
    inspectorSessions: createInspectorSessionCoordinator(),
    // This Position fixture has no Motion authoring context. Keep the actual
    // installed idle writer/cancellation owner without fabricating Motion ACK.
    motionAuthoringTransactions: createMotionAuthoringTransaction({ prepare: () => false }),
    nativeMotionTimeline: null,
    motionAuthoringEpoch: 0,
    inspectorTypographyUi: null, inspectorTypographyTransactions: null, inspectorTypographyWriting: 0,
    inspectorTypographyInteractionId: null, inspectorTypographyEpoch: 0,
    inspectorLayoutUi: null, inspectorLayoutTransactions: null, inspectorLayoutWriting: 0,
    inspectorLayoutInteractionId: null, inspectorLayoutEpoch: 0,
    prototypePlayerSurface: false, versionHistory: { open: false },
    fileHeaderContextKey: () => 'document-a', window: { FigmaViewerComments: { service: { getScopeEpoch: () => actor } }, FigmigEditorUI: { cancelInspectorFrameInteractions: noop } },
    inspectorUiValue: () => ({ tab: 'design' }), contextMenuIdentity: identity,
    viewerSessionAllowsMutation: () => editable,
    selectedInspectorSelectionModel: selection, resolveNodeVariablePaints: node => node,
    selectedNode: () => documents.get(state.selectedId),
    currentPage: () => ({ id: state.pageId }), pageById: new Map([['page-a', {}], ['page-b', {}]]),
    localObjectForId: id => state.localObjects.find(item => item.id === id), inspectorNodeForLocalObject: value => value,
    currentPageMixedHierarchy: () => hierarchy || { entry: key => { const [owner, id] = key.split(':'); return { owner, id }; }, childKeys: () => [] },
    cloneNodeRecord: copy, cloneLocalObject: copy, cloneHistoryValue: copy, documentRecordsEquivalent: equal,
    normalizeLocalObjectRecord: value => copy(value), planInspectorRecords,
    utils: { formatMetric: String, formatDegrees: String }, roundMetric: value => Math.round(value * 1000) / 1000,
    designInspectorPositionValues: node => ({ x: node.x, y: node.y }), designInspectorPositionParent: () => null,
    normalizeRotationDegrees: value => value, isFigmaNativeLineNode: () => false,
    rotatedNodeRecord: (node, rotation) => ({ ...node, rotation }),
    commitSelectedBranchPositionValue: () => false, // Leaf fallback; branch geometry has its own executed suite.
    commitInspectorSelectionTranslations: () => assert.fail('Unexpected multi translation in this fixture'),
    documentNodeSelectableForMove: () => true, rememberTextToolTypography: noop,
    groupAncestorFitEntriesForDraft: () => [], nodeMutationNeedsComponentRefresh: () => false,
    incrementalDeriveNodeIsSafe: () => false, sceneGraphView: null, pendingSoftDeriveNodeIds: [], documentContentRevision: 0,
    performanceAuditBeaconEnabled: false,
    setInspectorPositionBaseExclusionPreview: noop, collectBranchNodeIds: id => [id],
    renderInteractiveInspectorPreviewLayer: () => true, syncInteractiveInspectorSourceVisibility: noop,
    updateInspectorPreviewChrome: noop,
    clearDerivedNodeCaches: () => { env.documentContentRevision += 1; },
    invalidateImmediateLocalObjectBranchCaches: noop, syncSceneMetadata: noop,
    pageBounds: () => ({ x: 0, y: 0, width: 400, height: 400 }), preserveViewportAfterBoundsOriginShift: noop,
    sceneNodeKey: (owner, id) => `${owner}:${id}`,
    immediatePresentationRecordTransition: (owner, targetId, previousRecord, record) => ({ owner, targetId, previousRecord, record }),
    immediateLocalPresentation: { guardInteraction: options => !options.isCurrent || options.isCurrent() },
    withRealtimeNodeMirrorSuppressed: action => action(),
    withLocalHistorySuppressed: action => { localHistory.suppressRecordDepth += 1; try { return action(); } finally { localHistory.suppressRecordDepth -= 1; } },
    syncNodeRecord(id, record) {
      if (!editable && !env.inspectorPositionRollbackDepth) return false;
      documents.set(id, record);
      env.inspectorPositionRecordVersions.set(`document:${id}`, (env.inspectorPositionRecordVersions.get(`document:${id}`) || 0) + 1);
      calls.push(['install', id, env.inspectorRecordBatchDepth]);
      return true;
    },
    applyMixedAutoLayoutEntries: entries => { for (const entry of entries) documents.set(entry.nodeId, entry.node); },
    mirrorNodeMutationBatchToRealtime: entries => calls.push(['realtime', entries.map(entry => entry.nodeId)]),
    publishContextMenu: () => { calls.push(['context']); afterPublication('context'); },
    publishImmediateDocumentPresentation: packet => { calls.push(['document', packet.phase, packet.record.id]); afterPublication('document', packet); return true; },
    publishImmediateLocalObjectPresentation: (id, previous, packet) => { calls.push(['local', packet.phase, id]); afterPublication('local', packet); return true; },
    persistLocalScene: () => calls.push(['persist', copy([...documents]), copy(state.localObjects)]),
    scheduleInspectorMutationRefresh: () => calls.push(['refresh']),
    beginInspectorMutationPreview(kind, metadata) { state.inspectorMutationPreview = { kind, interactionId: metadata.interactionId }; },
    beginInspectorMultiSelectionMutationPreview(current, documentRecords, localRecords, metadata) {
      state.inspectorMultiSelectionMutationPreview = { interactionId: metadata.interactionId };
    },
    endInspectorMutationPreview: () => { calls.push(['end']); state.inspectorMutationPreview = null; },
    scheduleInspectorMutationPreviewRelease: () => calls.push(['release']),
    pushLocalObjectsHistorySnapshot: label => { localHistory.undo.push({ kind: 'local-objects', label, records: copy(state.localObjects) }); localHistory.redo = []; },
    pushLocalHistorySnapshot: () => assert.fail('Document-only/local-only fixture must not copy full document history'),
    documentVectorNodeWithPointWorldPosition: (record, indices, property, value) => ({ ...record, points: record.points.map((point, index) => indices.includes(index) ? { ...point, [property]: value } : point) }),
    syncDraftObjectDom: () => calls.push(['draft-dom']), syncActivePenInspectorDom: () => calls.push(['draft-inspector']),
    applyNodeStyleRefs: value => value, reconcilePrototypeInteractionStateAfterHistoryRestore: noop,
    sceneBoundsMatch: equal, syncViewerLocationFromCurrentSelection: noop,
    initializeInspectorModules: () => ({ core: { invalidateInspector: noop } }), renderInspector: noop, renderQuickToolbar: noop, renderCanvas: noop,
    clearPaintMutationRefresh: noop, closeFillHexAutocomplete: noop, endPaintMutationPreview: noop,
    createInspectorPositionTransaction, createInspectorPositionScalarWriter,
  };
  installInspectorAppearanceHarness(env);
  installInspectorFillHarness(env);
  installCanvasPrototypeFlowsHarness(env);
  for (const name of [
    'cancelInspectorPositionBeforeTransition', 'cancelInspectorTypographyBeforeTransition', 'cancelInspectorLayoutBeforeTransition',
    'cancelMotionAuthoringBeforeTransition',
    'cancelInspectorSessionsBeforeTransition', 'prepareInspectorSessionMutation', 'getInspectorPositionContext',
    'readInspectorPositionSelection', 'readInspectorPositionTarget', 'captureInspectorPosition', 'applyInspectorPositionValue', 'finishInspectorPosition',
    'prepareInspectorRecordPlan', 'installInspectorRecordPlan', 'publishInspectorRecordPlan', 'syncInspectorSelectionRecordsFast', 'syncSelectedNodeFast',
    'commitSelectedNodeMutation', 'commitInspectorSelectionMutation', 'updateSelectedNodeInteractive', 'syncProvisionalPenObject',
    'documentNodeChangesHistorySnapshot', 'inverseDocumentNodeChangesHistorySnapshot',
    'pushDocumentNodeChangesHistorySnapshot', 'refreshInspectorDocumentHistorySnapshot',
    'undoLocalHistory', 'redoLocalHistory', 'restoreLocalHistorySnapshot', 'restoreDocumentNodeChangesHistorySnapshot',
  ]) env[name] = native(name, env);
  for (const registration of sessionRegistrations) Function('env', `with(env){${registration}}`)(env);
  env.readInspectorPositionPresentation = () => ({ fields: ['x', 'y', 'rotation', 'cornerRadius'].map(property => ({ property, value: vector === 'pen-draft' ? state.draftObject?.points.at(-1)?.[property] : documents.get('a')?.[property], editable })), vector: vector ? { source: vector } : null });
  // The actual compact-history restore owner uses this durable record sink;
  // DOM, Yjs transport and rendering are observed separately at their ports.
  env.syncNodeBranchRecordsFast = entries => { for (const entry of entries) documents.set(entry.nodeId, entry.node); return true; };
  env.inspectorPositionScalarWriter = registered('inspectorPositionScalarWriter', env);
  env.inspectorPositionTransactions = registered('inspectorPositionTransactions', env);
  const operation = () => {
    const scope = env.getInspectorPositionContext();
    return { ...scope, isCurrent: () => {
      const live = env.getInspectorPositionContext();
      return live.available && scope.scopeKey === live.scopeKey && scope.pageId === live.pageId && scope.selectionKey === live.selectionKey;
    } };
  };
  return { env, state, documents, localHistory, calls, owner: env.inspectorPositionTransactions, operation,
    setEditable: value => { editable = value; }, setActor: value => { actor = value; },
    onPublish: callback => { afterPublication = callback; } };
}

function start(h, property = 'x') {
  const operation = h.operation(), token = h.owner.begin(property, 'input', operation);
  assert.ok(token);
  return { operation, token };
}

test('installed scalar registration, native typed sink and compact Undo/Redo retain the final complete after-record', () => {
  const h = harness(), original = copy(h.documents.get('a')), untouched = h.documents.get('b');
  const { operation, token } = start(h);
  assert.equal(h.owner.preview(token, 32, operation), true);
  assert.equal(h.owner.preview(token, 45, operation), true);
  assert.equal(h.localHistory.undo.length, 1);
  assert.equal(h.localHistory.undo[0].kind, 'document-node-changes');
  assert.deepEqual(h.localHistory.undo[0].changes[0].before, original);
  assert.deepEqual(h.localHistory.undo[0].changes[0].after, h.documents.get('a'));
  assert.equal(h.owner.finish(token, 'commit', operation), true);
  const final = copy(h.documents.get('a'));
  assert.equal(final.x, 45);
  assert.equal(h.documents.get('b'), untouched);
  assert.equal(h.env.undoLocalHistory(), true);
  assert.deepEqual(h.documents.get('a'), original);
  assert.equal(h.env.redoLocalHistory(), true);
  assert.deepEqual(h.documents.get('a'), final);
  assert.equal(h.documents.get('b'), untouched);
  assert.equal(h.localHistory.undo.length, 1);
  assert.equal(h.localHistory.redo.length, 0);
  assert.ok(h.calls.filter(call => call[0] === 'install').every(call => call[2] > 0));
});

test('actual multi-rotation registration supplies the selected mutation signature and writes both records once per preview', () => {
  const h = harness({ multi: true }), originals = copy([...h.documents]);
  const { operation, token } = start(h, 'rotation');
  assert.equal(h.owner.preview(token, 25, operation), true);
  assert.equal(h.owner.preview(token, 40, operation), true);
  assert.deepEqual([...h.documents.values()].map(record => record.rotation), [-40, -40]);
  assert.equal(h.localHistory.undo.length, 1);
  assert.equal(h.localHistory.undo[0].changes.length, 2);
  assert.equal(h.owner.finish(token, 'cancel', operation), true);
  assert.deepEqual([...h.documents], originals);
  assert.equal(h.localHistory.undo.length, 0);
});

test('document point apply reaches the actual mutator sink and cancellation restores the full vector record', () => {
  const h = harness({ vector: 'document' }), before = copy(h.documents.get('a'));
  const { operation, token } = start(h);
  assert.equal(h.owner.preview(token, 95, operation), true);
  assert.deepEqual(h.documents.get('a').points, [{ x: 95, y: 20 }, before.points[1]]);
  assert.equal(h.owner.finish(token, 'cancel', operation), true);
  assert.deepEqual(h.documents.get('a'), before);
  assert.equal(h.localHistory.undo.length, 0);
});

test('capture includes nested mixed descendants and only the fitted GROUP ancestor chain', () => {
  const entries = new Map([
    ['document:a', { owner: 'document', id: 'a' }],
    ['document:child', { owner: 'document', id: 'child' }],
    ['local:pen', { owner: 'local', id: 'pen' }],
  ]);
  const h = harness({ hierarchy: { entry: key => entries.get(key), childKeys: key => key === 'document:a' ? ['document:child'] : key === 'document:child' ? ['local:pen'] : [] } });
  h.documents.set('a', { ...h.documents.get('a'), parentId: 'group' });
  h.documents.set('group', { id: 'group', type: 'GROUP', parentId: 'frame' });
  h.documents.set('frame', { id: 'frame', type: 'FRAME', parentId: 'page-a' });
  h.documents.set('child', { id: 'child', type: 'RECTANGLE', parentId: 'a' });
  const captured = h.env.captureInspectorPosition('x');
  assert.deepEqual(captured.targets.map(target => `${target.owner}:${target.id}`), ['document:a', 'document:child', 'local:pen', 'document:group']);
  for (const target of captured.targets) assert.notEqual(captured.originals.find(item => item.id === target.id).record, target.record);
});

test('readonly cancel restores owned records and exact pre-gesture bounded history including an evicted oldest entry', () => {
  const h = harness({ historyLimit: 2 }), first = { kind: 'sentinel', id: 1 }, second = { kind: 'sentinel', id: 2 }, redo = { kind: 'sentinel', id: 3 };
  h.localHistory.undo.push(first, second); h.localHistory.redo.push(redo);
  const before = copy(h.documents.get('a')), { operation, token } = start(h);
  h.owner.preview(token, 99, operation);
  assert.equal(h.localHistory.undo.includes(first), false);
  h.setEditable(false);
  assert.equal(h.owner.finish(token, 'commit', operation), true);
  assert.deepEqual(h.documents.get('a'), before);
  assert.deepEqual(h.localHistory.undo, [first, second]);
  assert.equal(h.localHistory.undo[0], first);
  assert.deepEqual(h.localHistory.redo, [redo]);
  assert.equal(h.env.inspectorPositionRollbackDepth, 0);
});

test('foreign source replacement releases the old preview without restoring or persisting over it', () => {
  const h = harness(), { operation, token } = start(h);
  h.owner.preview(token, 90, operation);
  const replacement = { ...h.documents.get('a'), x: 777, peer: true };
  h.documents.set('a', replacement); h.calls.length = 0;
  h.owner.finish(token, 'cancel', operation);
  assert.equal(h.documents.get('a'), replacement);
  assert.equal(h.calls.some(call => ['persist', 'install', 'refresh'].includes(call[0])), false);
  assert.equal(h.state.inspectorMutationPreview, null);
});

test('cancellation never truncates independent history appended after the owned gesture entry', () => {
  const h = harness(), { operation, token } = start(h);
  h.owner.preview(token, 90, operation);
  const own = h.localHistory.undo[0], foreign = { kind: 'sentinel', independent: true };
  h.localHistory.undo.push(foreign);
  h.owner.finish(token, 'cancel', operation);
  assert.deepEqual(h.localHistory.undo, [own, foreign]);
  assert.equal(h.localHistory.undo[1], foreign);
});

test('publication-time identity transition is vetoed until the owned write is acknowledged and cancelled', () => {
  const h = harness(), before = copy(h.documents.get('a')), { operation, token } = start(h);
  let requested = false;
  h.onPublish(kind => {
    if (kind !== 'context' || requested) return;
    requested = true;
    assert.equal(h.env.cancelInspectorPositionBeforeTransition(), false);
    assert.equal(h.state.pageId, 'page-a');
  });
  assert.equal(h.owner.preview(token, 88, operation), false);
  assert.deepEqual(h.documents.get('a'), before);
  assert.equal(h.localHistory.undo.length, 0);
  assert.equal(h.env.cancelInspectorPositionBeforeTransition(), true);
  h.state.pageId = 'page-b';
  assert.equal(h.owner.finish(token, 'commit', operation), false);
});

test('terminal publication replacement cannot persist into a new actor or clear its native preview', () => {
  const h = harness(), { operation, token } = start(h);
  h.owner.preview(token, 81, operation); h.calls.length = 0;
  const newer = { interactionId: 'newer-native-owner' };
  h.onPublish((kind, packet) => {
    if (kind !== 'document' || packet.phase !== 'commit') return;
    h.setActor('actor-b'); h.state.inspectorMutationPreview = newer; h.state.inspectorMultiSelectionMutationPreview = newer;
  });
  h.owner.finish(token, 'commit', operation);
  assert.equal(h.state.inspectorMutationPreview, newer);
  assert.equal(h.state.inspectorMultiSelectionMutationPreview, newer);
  assert.equal(h.calls.some(call => ['persist', 'refresh', 'release'].includes(call[0])), false);
});

test('active Pen uses its captured provisional record and draft points through repeated preview and rollback', () => {
  const h = harness({ vector: 'pen-draft' }), draft = h.state.draftObject, before = copy(h.state.localObjects[0]), points = copy(draft.points);
  const { operation, token } = start(h);
  assert.equal(h.owner.preview(token, 75, operation), true);
  assert.equal(h.state.localObjects[0].points.at(-1).x, 75);
  assert.equal(draft.points.at(-1).x, 75);
  assert.equal(h.owner.preview(token, 92, operation), true);
  assert.equal(h.state.localObjects[0].points.at(-1).x, 92);
  assert.equal(h.localHistory.undo.length, 1);
  assert.equal(h.owner.finish(token, 'cancel', operation), true);
  assert.equal(h.state.draftObject, draft);
  assert.deepEqual(draft.points, points);
  assert.deepEqual(h.state.localObjects[0], before);
  assert.equal(h.localHistory.undo.length, 0);
});

test('old active-Pen cancellation cannot erase an advanced point or replacement draft', () => {
  for (const change of ['point', 'draft']) {
    const h = harness({ vector: 'pen-draft' }), { operation, token } = start(h);
    h.owner.preview(token, 75, operation);
    if (change === 'point') h.state.draftObject.points = [...h.state.draftObject.points, { x: 100, y: 120 }];
    else h.state.draftObject = { ...h.state.draftObject, points: [{ x: 400, y: 500 }] };
    const latest = h.state.draftObject, points = copy(latest.points), record = h.state.localObjects[0];
    h.calls.length = 0; h.owner.finish(token, 'cancel', operation);
    assert.equal(h.state.draftObject, latest);
    assert.deepEqual(latest.points, points);
    assert.equal(h.state.localObjects[0], record);
    assert.equal(h.calls.some(call => ['persist', 'install', 'refresh'].includes(call[0])), false);
  }
});


test('a scope replacement inside acknowledged Context publication suppresses the later old document packet', () => {
  const h = harness(), { operation, token } = start(h);
  let retired = false;
  const replacement = { ...h.documents.get('a'), x: 500, replacementActor: true };
  h.onPublish(kind => {
    if (kind !== 'context' || retired) return;
    retired = true; h.setActor('actor-b'); h.documents.set('a', replacement);
  });
  assert.equal(h.owner.preview(token, 90, operation), false);
  assert.equal(h.documents.get('a'), replacement);
  assert.equal(h.calls.some(call => call[0] === 'document'), false);
  assert.equal(h.calls.some(call => ['persist', 'refresh'].includes(call[0])), false);
});


test('a foreign native inspector writer cancels before it reads the selected record or captures history', () => {
  const h = harness(), original = copy(h.documents.get('a')), { operation, token } = start(h);
  h.owner.preview(token, 90, operation);
  let observed;
  const updated = h.env.commitSelectedNodeMutation(record => {
    observed = copy(record);
    return { ...record, fills: [{ color: '#new' }] };
  }, null, { kind: 'appearance', interactive: true, interactionId: 'fill-new-owner', source: 'inspector-appearance-continuous' });
  assert.deepEqual(observed, original, 'Foreign mutation must not spread an uncommitted Position into its new record');
  assert.equal(updated.x, original.x);
  assert.deepEqual(updated.fills, [{ color: '#new' }]);
  assert.equal(h.localHistory.undo.length, 1);
  assert.deepEqual(h.localHistory.undo[0].changes[0].before, original);
  assert.deepEqual(h.localHistory.undo[0].changes[0].after, updated);
  assert.equal(h.owner.finish(token, 'commit', operation), false);
});


test('Position projection does not add a committed raster delta twice and still projects an ordinary canvas preview', () => {
  const parent = { id: 'frame', type: 'FRAME', x: 30, y: 12, width: 400, height: 300 };
  const record = { id: 'child', parentId: 'frame', type: 'RECTANGLE', x: 84, y: 62, width: 40, height: 30 };
  const nodeById = new Map([[parent.id, parent], [record.id, record]]);
  const preview = { branchNodeIds: new Set(['child']), dx: 30, dy: 0,
    inspectorPositionSelectionBaseNode: { ...record, x: 54 } };
  const state = { documentNodePreview: preview, inspectorMutationPreview: { kind: 'position', nodeId: 'child' } };
  const env = {
    state, nodeById, selectedNode: () => nodeById.get('child'), nativeToolGeometryPreviewNode: () => null,
    roundMetric: value => Math.round(value * 1000) / 1000, resolveNodeVariablePaints: node => node,
    resolveAutoLayoutChildContext: () => ({ isAutoLayoutChild: false, isAbsolute: false }),
    isFigmaConnectorNode: () => false, isFigmaNativeLineNode: () => false,
    clipRectFromNode: node => ({ x: node.x, y: node.y, width: node.width, height: node.height }),
    normalizedRenderRect: rect => rect,
  };
  for (const name of ['selectedNodeIsInDocumentPreview', 'documentPreviewInspectorNode',
    'inspectorNodeForDocumentNode', 'readInspectorPositionSelection', 'designInspectorPositionParent',
    'designInspectorDisplayRectForPosition', 'designInspectorPositionValues']) env[name] = native(name, env);
  env.selectedInspectorSelectionModel = () => {
    const node = env.selectedNode(), primary = { owner: 'document', sourceId: node.id,
      record: node, inspectorNode: env.inspectorNodeForDocumentNode(node), movable: true };
    return { primary, entries: [primary], isMulti: false };
  };
  const projector = createInspectorPositionPresentation({
    positionValues: env.designInspectorPositionValues, rotationValue: () => 0,
    parentForInspector: env.designInspectorPositionParent, childContext: env.resolveAutoLayoutChildContext,
    canMove: () => true, supportsConstraints: () => true, selectionBounds: () => null,
    autoLayoutInfo: () => null, nodeById, variantOwner: () => false, formatMetric: String, formatDegrees: String,
  });
  const xValue = () => projector.read(env.readInspectorPositionSelection()).fields.find(field => field.property === 'x').value;
  assert.equal(env.inspectorNodeForDocumentNode(record).x, 114, 'The retained raster/canvas helper must keep its visual delta');
  assert.equal(env.readInspectorPositionSelection().node, record, 'Position uses the canonical committed record');
  assert.equal(xValue(), 54, '84 world minus 30 parent is the committed 54 local value');
  assert.equal(record.x, 84);assert.equal(preview.dx, 30);

  // A canvas gesture has not installed its delta in the source record yet.
  state.inspectorMutationPreview = null;
  const uncommitted = { ...record, x: 54 };
  nodeById.set(record.id, uncommitted);
  assert.equal(env.readInspectorPositionSelection().node.x, 84);
  assert.equal(xValue(), 54, 'Transient canvas delta remains reflected in the inspector');
  assert.equal(uncommitted.x, 54);

  // A retained base belonging to another node does not qualify as this edit.
  state.inspectorMutationPreview = { kind: 'position', nodeId: 'other' };
  preview.inspectorPositionSelectionBaseNode = { id: 'other', x: 0 };
  assert.equal(env.readInspectorPositionSelection().node.x, 84);
  assert.equal(xValue(), 54);
});


function previewChromeHarness({ multi = false, peers = false, committed = true, forceGpuFallback = false } = {}) {
  const page = { id: 'page' }, calls = [];
  const primary = { id: 'a', pageId: 'page', type: peers ? 'VARIANT' : 'RECTANGLE', parentId: 'family', x: committed ? 84 : 54, y: 40, width: 40, height: 30 };
  const secondary = { id: 'b', pageId: 'page', type: peers ? 'VARIANT' : 'RECTANGLE', parentId: 'family', x: 150, y: 40, width: 40, height: 30 };
  const hovered = { id: 'hover', pageId: 'page', x: 60, y: 100, width: 10, height: 10 };
  const nodeById = new Map([['a', primary], ['b', secondary], ['hover', hovered], ['family', { id: 'family', type: peers ? 'COMPONENT_SET' : 'FRAME' }]]);
  const preview = { branchNodeIds: new Set(['a', 'hover']), dx: 30, dy: 0,
    inspectorPositionSelectionBaseNode: { ...primary, x: 54 } };
  const state = { documentNodePreview: preview, inspectorMutationPreview: committed ? { kind: 'position', nodeId: 'a' } : null, selectedId: 'a' };
  const previewElement = { style: {}, dataset: {} }, frameElement = { style: {}, dataset: { selectionBaseTransform: 'rotate(0deg)' } };
  const gpuSceneSnapshot = { selectedRect: { x: 999 }, hoveredRect: null, showSelectionHandles: true };
  const sceneChromeSnapshot = { selectionBadge: { text: 'obsolete' }, selectionDevIcon: { kind: 'ready' }, frameLabels: [{ nodeId: 'a', worldRect: { x: 54, y: 40, w: 40, h: 30 } }] };
  const rect = node => ({ x: node.x, y: node.y, w: node.width, h: node.height });
  const normalize = value => value ? { x: value.x, y: value.y, w: value.w ?? value.width, h: value.h ?? value.height } : null;
  const bounds = points => points.length ? { x: Math.min(...points.map(p => p.x)), y: Math.min(...points.map(p => p.y)), w: Math.max(...points.map(p => p.x)) - Math.min(...points.map(p => p.x)), h: Math.max(...points.map(p => p.y)) - Math.min(...points.map(p => p.y)) } : null;
  const env = {
    state, nodeById, gpuSceneSnapshot, sceneChromeSnapshot,
    document: { getElementById: id => id === 'document-node-preview-root' ? previewElement : id === 'document-selection-frame' ? frameElement : null, querySelectorAll: () => [] },
    currentPage: () => page, selectedNode: () => primary, hoveredNode: () => hovered,
    selectedDocumentCommandIds: () => multi ? ['a', 'b'] : ['a'], documentNodeSelectableForMove: () => true,
    clipRectFromNode: rect, displayRectForNode: rect, normalizedRenderRect: normalize,
    sceneDocumentInheritedWorldRect: (_node, value) => value,
    sceneDocumentProjectedWorldPoints: (_node, value) => [{ x: value.x, y: value.y }, { x: value.x + value.w, y: value.y }, { x: value.x + value.w, y: value.y + value.h }, { x: value.x, y: value.y + value.h }],
    sceneDocumentPointsBounds: bounds,
    translateWorldRect: (value, dx, dy) => ({ ...value, x: value.x + dx, y: value.y + dy }),
    unionRenderRects: values => bounds(values.flatMap(value => [{ x: value.x, y: value.y }, { x: value.x + value.w, y: value.y + value.h }])),
    roundMetric: value => Math.round(value * 1000) / 1000, isFigmaNativeLineNode: () => false,
    outlineCornerRadiusForNode: () => 0, selectionChromeStrokeColorForNode: () => '#08f', unitColorFromCss: value => value,
    selectionPaintHandleModeForNode: () => 'all', nodeSupportsDocumentResizeHandles: () => true,
    selectedRotatedNodeUsesDomSelectionChrome: () => false, nativeToolNodeUsesDomSelectionChrome: () => false,
    nodeEffectivelyLocked: () => false, canvasFrameLabelEligible: () => true,
    selectionSizeText: node => `${node.width} × ${node.height}`, selectionSizeBadgeColorForNode: () => '#08f',
    autoLayoutChromeForSelectedNode: (_node, value) => ({ worldRect: value }), selectedConstraintGuidesForNode: (_node, value) => [{ worldRect: value }],
    sceneNodeBelongsToPreviewBranch: ({ sourceId }, ids) => ids.has(sourceId),
    selectionUsesPeerChrome, isVariantNode: node => node?.type === 'VARIANT', isComponentSetNode: node => node?.type === 'COMPONENT_SET',
    utils: { formatMetric: String }, shortType: String, CONST: { FIGMA_COMPONENT_CHROME_COLOR: '#909' },
    refreshChromeGpuEntriesForSnapshot: () => calls.push('refresh'), updateRenderHost: () => calls.push('host'), drawSceneChromeLayer: () => calls.push('draw'),
    cachedRenderHostSourceSnapshot: {}, cachedRenderHostSnapshots: {}, sceneRenderHostLastFrameSignature: 'old',
  };
  for (const name of ['selectedNodeIsInDocumentPreview', 'inspectorPositionSelectionBaseNode', 'documentPreviewSuppressesSelectionChrome',
    'documentNodePreviewTransformValue', 'documentSelectionFrameTransformValue', 'documentSelectionParentContextTransformValue', 'translatedPreviewWorldRect', 'selectionChromeRectForNode',
    'selectedDocumentChromeEntries', 'selectedDocumentUnionChromeRect', 'selectedDocumentEffectiveChromeRect', 'selectedDocumentSelectionSizeText',
    'selectedDocumentUsesPrototypeInteractionPeerChrome', 'selectedDocumentUsesLayerPeerChrome', 'selectedDocumentMultiChromeHierarchy',
    'selectedDocumentPeerSizeAxisText', 'selectedDocumentPeerSelectionSizeText', 'selectedNodeUsesDomSelectionChrome',
    'syncDocumentNodePreviewInteractionVisuals']) env[name] = native(name, env);
  if (forceGpuFallback) env.selectedNodeUsesDomSelectionChrome = () => false;
  return { env, state, preview, primary, gpu: gpuSceneSnapshot, chrome: sceneChromeSnapshot, previewElement, frameElement, calls };
}

test('fast committed Position chrome leaves DOM outline, handles and badge as the single owner', () => {
  const h = previewChromeHarness();
  assert.equal(h.env.selectedNodeUsesDomSelectionChrome(), true);
  h.env.syncDocumentNodePreviewInteractionVisuals();
  assert.equal(h.gpu.selectedRect, null);assert.equal(h.gpu.showSelectionHandles, false);assert.equal(h.chrome.selectionBadge, null);
  assert.deepEqual(h.chrome.autoLayoutControls.worldRect, { x: 84, y: 40, w: 40, h: 30 });
  assert.deepEqual(h.chrome.constraintGuides[0].worldRect, h.chrome.autoLayoutControls.worldRect);
  assert.deepEqual(h.chrome.selectionDevIcon.worldRect, h.chrome.autoLayoutControls.worldRect);
  assert.equal(h.frameElement.style.transform, 'translate(30px, 0px) rotate(0deg)');
  assert.equal(h.previewElement.style.transform, 'translate(30px, 0px)');
  assert.equal(h.chrome.frameLabels[0].worldRect.x, 84);assert.equal(h.gpu.hoveredRect.x, 90);
  h.env.syncDocumentNodePreviewInteractionVisuals();
  assert.equal(h.chrome.frameLabels[0].worldRect.x, 84, 'Repeated fast publication does not accumulate a visual delta');
  assert.equal(h.primary.x, 84);assert.equal(h.preview.dx, 30);
  assert.deepEqual(h.calls, ['refresh', 'host', 'draw', 'refresh', 'host', 'draw']);
});

test('GPU fallback and ordinary canvas preview apply the captured translation once', () => {
  for (const committed of [true, false]) {
    const h = previewChromeHarness({ committed, forceGpuFallback: true });
    h.env.syncDocumentNodePreviewInteractionVisuals();
    assert.deepEqual(h.gpu.selectedRect, { x: 84, y: 40, w: 40, h: 30 });
    assert.equal(h.gpu.showSelectionHandles, true);
    assert.deepEqual(h.chrome.selectionBadge.worldRect, h.gpu.selectedRect);
    assert.equal(h.chrome.selectionBadge.text, '40 × 30');
    assert.equal(h.env.selectedDocumentChromeEntries(h.env.currentPage(), h.preview)[0].worldRect.x, 84);
    assert.equal(h.primary.x, committed ? 84 : 54);
  }
});

test('fast Position chrome preserves ordinary multi-selection union and component peer ownership', () => {
  for (const peers of [false, true]) {
    const h = previewChromeHarness({ multi: true, peers });
    assert.equal(h.env.selectedNodeUsesDomSelectionChrome(), false);
    h.env.syncDocumentNodePreviewInteractionVisuals();
    assert.equal(h.chrome.selectionHierarchy.length, 2);
    assert.equal(h.chrome.selectionHierarchy[0].worldRect.x, 84);
    assert.equal(h.chrome.selectionHierarchy[1].worldRect.x, 150);
    assert.equal(h.chrome.selectionHierarchy[0].kind, peers ? 'selected-peer' : 'selected-member');
    assert.equal(h.chrome.autoLayoutControls, null);assert.deepEqual(h.chrome.constraintGuides, []);
    if (peers) {
      assert.equal(h.gpu.selectedRect, null);assert.equal(h.gpu.showSelectionHandles, false);assert.equal(h.chrome.selectionBadge, null);
      assert.equal(h.chrome.selectionHierarchy[0].badgeText, '40 × 30');
    } else {
      assert.deepEqual(h.gpu.selectedRect, { x: 84, y: 40, w: 106, h: 30 });
      assert.equal(h.gpu.showSelectionHandles, true);assert.equal(h.chrome.selectionBadge.text, '106 × 30');
    }
  }
});

function fullSelectionFrameHarness({ committed = true, geometry = 'axis', parentContext = false } = {}) {
  const h = previewChromeHarness({ committed });
  const { env, primary, preview, frameElement } = h;
  h.state.activeTool = 'move';
  const parent = { id: 'family', pageId: 'page', type: 'FRAME', x: 30, y: 10, width: 200, height: 150, layoutMode: 'HORIZONTAL' };
  if (parentContext) { env.nodeById.set(parent.id, parent);primary.layoutPositioning = 'ABSOLUTE'; }
  if (geometry === 'rotated') {
    primary.rotation = 90;preview.inspectorPositionSelectionBaseNode.rotation = 90;
  }
  if (geometry === 'affine') {
    Object.assign(primary, { affineTransformOwned: true, localWidth: 40, localHeight: 30,
      absoluteTransform: { m00: 1, m01: 0, m02: primary.x, m10: 0, m11: 1, m12: 40 } });
    Object.assign(preview.inspectorPositionSelectionBaseNode, { affineTransformOwned: true, localWidth: 40, localHeight: 30,
      absoluteTransform: { m00: 1, m01: 0, m02: 54, m10: 0, m11: 1, m12: 40 } });
  }
  const sceneBounds = { x: 0, y: 0, w: 500, h: 400 };
  frameElement.style.setProperty = function (key, value) { this[key] = value; };
  const pill = { textContent: '', style: { setProperty() {} } };
  const contextElement = { dataset: { documentAutoLayoutParentContext: 'family' }, style: {} };
  frameElement.querySelector = selector => selector === '.local-frame-size-pill' ? pill
    : parentContext && selector.includes('document-auto-layout-parent-context') ? contextElement : null;
  frameElement.querySelectorAll = () => [];
  Object.assign(env, {
    el: { sceneStageContent: { querySelector: () => frameElement } }, renderHosts: { overlay: { isReady: () => true } },
    activeInspectorPreviewNode: () => primary, isFigmaConnectorNode: () => false, nativeLineLocalMetrics,
    selectedRotatedNodeUsesDomSelectionChrome: node => Math.abs(node.rotation || 0) > 0,
    documentNodeSupportsRadiusHandles: () => false, restingSelectionMetadataVisible: () => false,
    localChromeCustomPropertyStyle: () => '', isTextOnPathNode: () => false, autoLayoutInfo: node => parentContext && node?.layoutMode ? { layoutMode: node.layoutMode } : null,
    documentTextMaskSelectionInkMarkup: () => '', documentTextSelectionBaselineMarkup: () => '', documentVideoSelectionControlMarkup: () => '',
    localFrameSizePillMarkup: () => '<span class="local-frame-size-pill"></span>',
    documentResizeHandlesMarkup: () => '<span data-document-handle="nw"></span>',
    selectionTransformRotationDegrees: () => 0, selectionSizePillTransformStyle: () => '',
    escapeHtml: value => String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;'),
    sceneOffsetX: (value, bounds) => value - bounds.x, sceneOffsetY: (value, bounds) => value - bounds.y,
    roundScaleMetric: value => Math.round(value * 1e6) / 1e6,
    rotateSceneDocumentPoint: (point, angle, center) => {
      const radians = angle * Math.PI / 180, x = point.x - center.x, y = point.y - center.y;
      return { x: center.x + x * Math.cos(radians) - y * Math.sin(radians), y: center.y + x * Math.sin(radians) + y * Math.cos(radians) };
    },
    applySceneDocumentAncestorTransformToPoint: point => point,
    pageBounds: () => sceneBounds, localChromeInverseScale: () => 1, formatLineMeasure: String,
    syncDocumentTextPathStartHandleDom: () => false,
  });
  env.CONST.FRAME_LABEL_TYPES = new Set();
  for (const name of ['affineDocumentSelectionPlacement', 'nativeLineSelectionPlacement', 'documentNodeHandleKind',
    'documentSelectionFrameGeometry', 'documentLineGuideStyle',
    'renderDocumentSelectionFrameMarkup', 'syncDocumentSelectionFrameDomForNode']) env[name] = native(name, env);
  const html = env.renderDocumentSelectionFrameMarkup(sceneBounds, { extraStyle: `transform:${env.documentNodePreviewTransformValue(preview)};` });
  const attributes = html.match(/<div\s+id="document-selection-frame"([\s\S]*?)>/)?.[1];
  assert.ok(attributes, 'Actual renderer must create the selection frame');
  frameElement.dataset.selectionBaseTransform = attributes.match(/data-selection-base-transform="([^"]*)"/)?.[1] || '';
  frameElement.dataset.affineSelection = attributes.match(/data-affine-selection="([^"]*)"/)?.[1];
  for (const pair of (attributes.match(/style="([^"]*)"/)?.[1] || '').split(';').filter(Boolean)) {
    const colon = pair.indexOf(':');frameElement.style[pair.slice(0, colon)] = pair.slice(colon + 1);
  }
  if (parentContext) {
    const contextMarkup = html.match(/<div\s+class="document-auto-layout-parent-context"([\s\S]*?)>/)?.[1];
    assert.ok(contextMarkup, 'Actual absolute Auto Layout child must render parent context');
    for (const pair of (contextMarkup.match(/style="([^"]*)"/)?.[1] || '').split(';').filter(Boolean)) {
      const colon = pair.indexOf(':');contextElement.style[pair.slice(0, colon)] = pair.slice(colon + 1);
    }
  }
  return { ...h, html, pill, contextElement, parent };
}

test('full axis-aligned selection renderer and fast sync compose one preview delta before and after commit', () => {
  for (const committed of [true, false]) {
    const h = fullSelectionFrameHarness({ committed });
    assert.equal(h.frameElement.style.left, '54px');
    assert.equal(h.frameElement.style.transform, 'translate(30px, 0px)');
    assert.equal(h.frameElement.dataset.selectionBaseTransform, '', 'Transient options.extraStyle must not become the stable base');
    for (let index = 0; index < 2; index++) {
      h.env.syncDocumentNodePreviewInteractionVisuals();
      assert.equal(h.frameElement.style.transform, 'translate(30px, 0px)', 'Fast sync must not prepend dx to a base already containing dx');
      assert.equal(h.env.syncDocumentSelectionFrameDomForNode(h.primary), true);
      assert.equal(h.frameElement.style.left, '54px');
      assert.equal(h.frameElement.style.transform, 'translate(30px, 0px)');
      assert.equal(h.frameElement.dataset.selectionBaseTransform, '');
      assert.equal(h.pill.textContent, '40 × 30');
    }
    assert.equal(h.primary.x, committed ? 84 : 54);assert.equal(h.preview.dx, 30);
  }
});

test('full affine and rotated selection carriers retain only their stable matrix when fast sync adds preview translation', () => {
  for (const geometry of ['affine', 'rotated']) {
    const h = fullSelectionFrameHarness({ geometry });
    const base = h.frameElement.dataset.selectionBaseTransform;
    assert.match(base, /^matrix\(/);assert.doesNotMatch(base, /translate/);
    assert.equal(h.frameElement.style.transform, base);
    h.env.syncDocumentNodePreviewInteractionVisuals();
    assert.equal(h.frameElement.style.transform, `translate(30px, 0px) ${base}`);
    assert.equal(h.env.syncDocumentSelectionFrameDomForNode(h.primary), true);
    assert.equal(h.frameElement.dataset.selectionBaseTransform, base);
    assert.equal(h.frameElement.style.transform, `translate(30px, 0px) ${base}`);
    h.env.syncDocumentNodePreviewInteractionVisuals();
    assert.equal(h.frameElement.style.transform, `translate(30px, 0px) ${base}`);
    assert.equal(h.primary.x, 84);assert.equal(h.preview.dx, 30);
  }
});


function parentContextWorldX(h) {
  const contextTranslation = Number(h.contextElement.style.transform?.match(/translate\(([-\d.]+)px/)?.[1] || 0);
  return Number.parseFloat(h.frameElement.style.left) + h.preview.dx + Number.parseFloat(h.contextElement.style.left) + contextTranslation;
}

test('full absolute-child Position renderer offsets its nested parent context from the effective translated child', () => {
  for (const committed of [true, false]) {
    const h = fullSelectionFrameHarness({ committed, parentContext: true });
    assert.equal(parentContextWorldX(h), 30, 'The nested dashed context stays at unmoved parent30 while child84 is previewed');
    assert.equal(h.contextElement.style.top, '-30px');
    assert.equal(h.contextElement.style.width, '200px');assert.equal(h.contextElement.style.height, '150px');
    assert.equal(parentContextWorldX(h), h.parent.x);
    assert.deepEqual([h.parent.x, h.parent.y, h.parent.width, h.parent.height], [30, 10, 200, 150]);
  }
});

test('fast absolute-child Position DOM sync repositions only the parent-context offset during a later preview', () => {
  for (const committed of [true, false]) {
    const h = fullSelectionFrameHarness({ committed, parentContext: true });
    h.contextElement.style.left = '-54px';h.contextElement.style.top = '-30px';
    h.preview.dx = 45;if (committed) h.primary.x = 99;
    const parentBefore = copy(h.parent);
    assert.equal(h.env.syncDocumentSelectionFrameDomForNode(h.primary), true);
    assert.equal(parentContextWorldX(h), 30, 'Later delta45 must be cancelled in the nested parent carrier');
    assert.equal(h.contextElement.style.top, '-30px');
    assert.equal(parentContextWorldX(h), h.parent.x);
    assert.deepEqual(h.parent, parentBefore);
  }
});


test('preview-only parent-context countertranslation respects the affine basis and never uses its translation column', () => {
  const h = fullSelectionFrameHarness({ parentContext: true });
  const basis = [0, 2, -3, 0];
  h.frameElement.dataset.selectionBaseTransform = 'matrix(0, 2, -3, 0, 1000, 2000)';
  h.preview.dx = 30;h.preview.dy = 12;
  h.env.syncDocumentNodePreviewInteractionVisuals();
  assert.equal(h.contextElement.style.transform, 'translate(-6px, 10px)');
  const [x, y] = [...h.contextElement.style.transform.matchAll(/(-?\d+(?:\.\d+)?)px/g)].map(match => Number(match[1]));
  assert.equal(basis[0] * x + basis[2] * y + h.preview.dx, 0);
  assert.equal(basis[1] * x + basis[3] * y + h.preview.dy, 0);
  h.preview.dx = 15;h.preview.dy = 6;
  h.env.syncDocumentNodePreviewInteractionVisuals();
  assert.equal(h.contextElement.style.transform, 'translate(-3px, 5px)');
  h.preview.dx = 0;h.preview.dy = 0;
  h.env.syncDocumentNodePreviewInteractionVisuals();
  assert.equal(h.contextElement.style.transform, '');
  h.preview.dx = 30;h.preview.branchNodeIds.clear();
  assert.equal(h.env.documentSelectionParentContextTransformValue(h.frameElement.dataset.selectionBaseTransform), '');
  assert.deepEqual([h.parent.x, h.parent.y, h.parent.width, h.parent.height], [30, 10, 200, 150]);
});


function penWithMetadata() {
  return { id: 'pen', kind: 'pen', pageId: 'page-a', parentId: 'page-a', label: 'Curve',
    x: 999, y: 888, closed: false, rotation: 0, metadata: { keep: ['native'] },
    points: [
      { x: 45, y: 50, mirrorMode: 'ANGLE_AND_LENGTH', cornerRadius: 4, custom: { key: 'a' },
        controlIn: { x: 45, y: 48, pressure: 0.6 }, controlOut: { x: 53, y: 57, tag: 'out' } },
      { x: 75, y: 80, mirrorMode: 'NONE', cornerRadius: 7, custom: { key: 'b' },
        controlIn: { x: 70, y: 73, tag: 'in' } },
    ] };
}
function translatedPenPoints(points, dx, dy) {
  return points.map(point => ({ ...point, x: point.x + dx, y: point.y + dy,
    ...(point.controlIn ? { controlIn: { ...point.controlIn, x: point.controlIn.x + dx, y: point.controlIn.y + dy } } : {}),
    ...(point.controlOut ? { controlOut: { ...point.controlOut, x: point.controlOut.x + dx, y: point.controlOut.y + dy } } : {}),
  }));
}
function penTranslationHarness({ engine = false, mixed = false } = {}) {
  const h = harness(), { env, state } = h;
  let engineCalls = 0;
  const host = engine ? { translatePoints(points, dx, dy) {
    engineCalls++;
    // The real bridge transports only the anchors. Native metadata must survive.
    return points.map(point => ({ x: point.x + dx, y: point.y + dy }));
  } } : null;
  Object.assign(env, {
    canvasMathHost: () => host, performanceProfileMutationDepth: 0,
    isNativeToolDocumentNode: () => false,
    applyTypographyDraftToLocalTextRecord,
    beginLocalGeometryInspectorPresentationPreview: noop,
    layerTreeCacheByPageId: new Map(), localScenePaintPreviewIds: new Set(),
    localScenePaintPreviewReleaseAfter: 0, renderSidebarPanel: noop,
  });
  for (const name of ['moveLocalObject', 'worldRectForItem', 'pathBoundsForPoints']) env[name] = native(name, env);
  const records = createLocalObjectRecordUtils({
    state, pageById: env.pageById, currentPage: env.currentPage,
    sanitizeLocalObjectParentId: value => value,
    worldRectForItem: env.worldRectForItem,
    currentPageBackgroundColor: () => '#fff', rgbaParts: () => ({ r: 255, g: 255, b: 255, a: 1 }),
  });
  Object.assign(env, records);
  state.localObjects = [records.normalizeLocalObjectRecord(penWithMetadata())];
  state.activeLocalObjectId = mixed ? null : 'pen';
  state.selectedId = mixed ? 'a' : null;
  state.selectedLayerTreeId = mixed ? 'a' : 'local:pen';
  state.selectedLayerTreeIds = mixed ? ['a', 'local:pen'] : ['local:pen'];
  env.selectedInspectorSelectionModel = () => {
    const local = state.localObjects[0];
    const localEntry = { owner: 'local', id: local.id, sourceId: local.id, key: 'local:pen', pageId: state.pageId,
      record: local, inspectorNode: env.inspectorNodeForLocalObject(local), movable: true, locked: false };
    const document = h.documents.get('a');
    const entries = mixed ? [{ owner: 'document', id: 'a', sourceId: 'a', key: 'document:a', pageId: state.pageId,
      record: document, inspectorNode: document, movable: true, locked: false }, localEntry] : [localEntry];
    return { entries, rootEntries: entries, primary: entries[0], isMulti: mixed };
  };
  for (const name of ['selectedLocalInspectorTarget', 'localObjectFromInspectorDraft',
    'updateSelectedLocalObjectFromInspector', 'commitSelectedBranchPositionValue',
    'createLocalObjectsHistorySnapshot', 'pushLocalObjectsHistorySnapshot', 'restoreLocalObjectsHistorySnapshot',
    'commitInspectorSelectionTranslations', 'moveNodeRecord', 'isFigmaConnectorNode',
    'transformWithTranslatedOrigin', 'normalizedNativeToolGeometryNode']) env[name] = native(name, env);
  env.readInspectorPositionPresentation = () => ({ fields: ['x', 'y', 'rotation'].map(property => ({ property,
    value: env.selectedInspectorSelectionModel().primary.inspectorNode[property], editable: true })), vector: null });
  env.buildLayerTreeForPage = () => ({ sceneHierarchy: env.currentPageMixedHierarchy() });
  // Mixed full-document history has a separate restore suite. Capture its
  // concrete before-records here and exercise exact transaction cancellation.
  if (mixed) env.pushLocalHistorySnapshot = (label, options) => {
    h.localHistory.undo.push({ label, options, documents: copy([...h.documents]), locals: copy(state.localObjects) });
    h.localHistory.redo = [];
  };
  env.inspectorPositionScalarWriter = registered('inspectorPositionScalarWriter', env);
  return { ...h, engineCalls: () => engineCalls };
}

test('actual Pen translation preserves anchor metadata and moves absolute controls with engine coordinates and JS fallback', () => {
  for (const engine of [false, true]) {
    const h = penTranslationHarness({ engine }), original = copy(h.state.localObjects[0]);
    const moved = h.env.moveLocalObject(h.state.localObjects[0], 35, -12);
    assert.deepEqual(moved.points, translatedPenPoints(original.points, 35, -12));
    assert.deepEqual({ ...moved, points: original.points }, original);
    assert.deepEqual(h.state.localObjects[0], original, 'Native move must not mutate the source points or controls');
    assert.equal(h.engineCalls(), engine ? 1 : 0);
    const bounds = h.env.worldRectForItem(moved), originalBounds = h.env.worldRectForItem(original);
    assert.equal(bounds.x, originalBounds.x + 35);assert.equal(bounds.y, originalBounds.y - 12);
    assert.equal(bounds.width, originalBounds.width);assert.equal(bounds.height, originalBounds.height);
  }
});

test('installed scalar Pen Position uses actual point converter and normalizer through repeated full-record Undo/Redo', () => {
  for (const engine of [false, true]) {
    const h = penTranslationHarness({ engine }), original = copy(h.state.localObjects[0]);
    const documents = copy([...h.documents]), { operation, token } = start(h);
    assert.equal(h.owner.preview(token, 55, operation), true);
    assert.equal(h.env.worldRectForItem(h.state.localObjects[0]).x, 55);
    assert.equal(h.owner.preview(token, 80, operation), true);
    const final = copy(h.state.localObjects[0]);
    assert.deepEqual(final.points, translatedPenPoints(original.points, 35, 0));
    assert.equal(final.x, original.x, 'Pen bounds come from points; legacy scalar X is not the geometry owner');
    assert.equal(h.localHistory.undo.length, 1);assert.equal(h.localHistory.undo[0].kind, 'local-objects');
    assert.deepEqual(h.localHistory.undo[0].localObjects, [original]);
    assert.equal(h.owner.finish(token, 'commit', operation), true);
    for (let repeat = 0; repeat < 3; repeat++) {
      assert.equal(h.env.undoLocalHistory(), true);assert.deepEqual(h.state.localObjects, [original]);
      assert.equal(h.env.redoLocalHistory(), true);assert.deepEqual(h.state.localObjects, [final]);
    }
    assert.deepEqual([...h.documents], documents);
    assert.equal(h.localHistory.undo.length, 1);assert.equal(h.localHistory.redo.length, 0);
    assert.deepEqual(h.calls.findLast(call => call[0] === 'persist')[2], [final]);
  }
});

test('actual Pen scalar cancellation restores all point controls and metadata without a late commit', () => {
  const h = penTranslationHarness({ engine: true }), original = copy(h.state.localObjects[0]);
  const { operation, token } = start(h, 'y');
  const y = h.env.worldRectForItem(original).y;
  assert.equal(h.owner.preview(token, y + 20, operation), true);
  assert.deepEqual(h.state.localObjects[0].points, translatedPenPoints(original.points, 0, 20));
  assert.equal(h.owner.finish(token, 'cancel', operation), true);
  assert.deepEqual(h.state.localObjects, [original]);assert.equal(h.localHistory.undo.length, 0);
  assert.equal(h.owner.finish(token, 'commit', operation), false);
});

test('actual mixed document and Pen numeric X assigns a common value through one acknowledged batch and exact cancel', () => {
  const h = penTranslationHarness({ engine: true, mixed: true });
  const beforeDocuments = copy([...h.documents]), original = copy(h.state.localObjects[0]), publications = [];
  h.onPublish((surface, packet) => { if (surface === 'document' || surface === 'local') publications.push(packet); });
  const { operation, token } = start(h);
  assert.equal(h.owner.preview(token, 80, operation), true);
  assert.equal(h.documents.get('a').x, 80);
  assert.equal(h.env.worldRectForItem(h.state.localObjects[0]).x, 80);
  assert.deepEqual(h.state.localObjects[0].points, translatedPenPoints(original.points, 35, 0));
  assert.equal(h.localHistory.undo.length, 1);
  assert.ok(h.calls.some(call => call[0] === 'document' && call[1] === 'begin'));
  assert.deepEqual(publications[0].relatedChanges.map(change => [change.owner, change.targetId]),
    [['document', 'a'], ['local', 'pen']], 'One atomic publication includes both native owners');
  assert.equal(h.owner.finish(token, 'cancel', operation), true);
  assert.deepEqual([...h.documents], beforeDocuments);assert.deepEqual(h.state.localObjects, [original]);
  assert.equal(h.localHistory.undo.length, 0);
});


function moduleFunction(path, name, env) {
  const content = readFileSync(new URL(path, import.meta.url), 'utf8');
  let declaration;
  function find(node) {
    if (!node || typeof node !== 'object') return;
  if (node.type === 'FunctionDeclaration' && node.id?.name === name) declaration = content.slice(node.start, node.end);
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(find);
      else if (value && typeof value === 'object') find(value);
    }
  }
  find(parseAst(content));
  assert.ok(declaration, `Missing actual ${name} in ${path}`);
  return Function('env', `with(env){return (${declaration});}`)(env);
}
function penRotationHarness(options) {
  const h = penTranslationHarness(options), { env } = h;
  env.rotateAffineRecord = rotateAffineRecord;
  env.sceneDocumentVisualRotation = moduleFunction('./scene-document-transform-utils.js', 'sceneDocumentVisualRotation', env);
  env.rotateSceneDocumentPoint = moduleFunction('./scene-document-geometry-utils.js', 'rotateSceneDocumentPoint', env);
  for (const name of ['normalizeRotationDegrees', 'rotatedNodeRecord', 'designInspectorRotationValue',
    'designInspectorDisplayRectForPosition', 'designInspectorPositionValues']) env[name] = native(name, env);
  // Optional only to allow executing this exact test against the saved old
  // source; its old actual rotatedNodeRecord demonstrates the metadata-only bug.
  for (const name of ['transformLocalPenInspectorPoints', 'rotatedLocalPenInspectorNode', 'flippedLocalPenInspectorNode', 'flippedNode']) {
    if (functions.has(name)) env[name] = native(name, env);
  }
  env.clipRectFromNode = node => ({ x: node.x, y: node.y, width: node.width, height: node.height });
  env.normalizedRenderRect = value => value;
  env.CONST.DOCUMENT_RESIZE_MIN_SIZE = 0.01;
  env.readInspectorPositionPresentation = () => {
    const node = env.selectedLocalInspectorTarget().node, position = env.designInspectorPositionValues(node);
    return { fields: ['x', 'y', 'rotation'].map(property => ({ property,
      value: property === 'rotation' ? env.designInspectorRotationValue(node) : position[property], editable: true })), vector: null };
  };
  env.inspectorPositionScalarWriter = registered('inspectorPositionScalarWriter', env);
  return h;
}
function rotatePenExpected(points, storedDegrees, center) {
  const radians = storedDegrees * Math.PI / 180, cos = Math.cos(radians), sin = Math.sin(radians);
  const rotate = point => ({ ...point,
    x: center.x + (point.x - center.x) * cos - (point.y - center.y) * sin,
    y: center.y + (point.x - center.x) * sin + (point.y - center.y) * cos });
  return points.map(point => ({ ...rotate(point),
    ...(point.controlIn ? { controlIn: rotate(point.controlIn) } : {}),
    ...(point.controlOut ? { controlOut: rotate(point.controlOut) } : {}),
  }));
}
function assertPenGeometry(actual, expected, label) {
  assert.equal(actual.length, expected.length, label);
  for (let index = 0; index < expected.length; index++) {
    for (const key of [null, 'controlIn', 'controlOut']) {
      const left = key ? actual[index][key] : actual[index], right = key ? expected[index][key] : expected[index];
      if (!right) { assert.equal(left, right, `${label}: optional ${key}`);continue; }
      assert.ok(Math.abs(left.x - right.x) < 0.015, `${label}: ${index}/${key} x ${left.x} != ${right.x}`);
      assert.ok(Math.abs(left.y - right.y) < 0.015, `${label}: ${index}/${key} y ${left.y} != ${right.y}`);
      const metadata = ({ x, y, controlIn, controlOut, ...rest }) => rest;
      assert.deepEqual(metadata(left), metadata(right), `${label}: ${index}/${key} metadata`);
    }
  }
}
const penCenter = bounds => ({ x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 });
const penChordAngle = points => Math.atan2(points.at(-1).y - points[0].y, points.at(-1).x - points[0].x) * 180 / Math.PI;

test('actual local Pen Rotation bakes absolute point/control angles and projects its physical bounds only once', () => {
  const h = penRotationHarness(), before = copy(h.state.localObjects[0]);
  const center = penCenter(h.env.worldRectForItem(before)), initialAngle = penChordAngle(before.points);
  const { operation, token } = start(h, 'rotation');
  for (const degrees of [25, 40, 0]) {
    assert.equal(h.owner.preview(token, degrees, operation), true);
    const current = h.state.localObjects[0], node = h.env.inspectorNodeForLocalObject(current);
    assertPenGeometry(current.points, rotatePenExpected(before.points, -degrees, center), `Absolute ${degrees} degrees`);
    assert.ok(Math.abs((penChordAngle(current.points) - initialAngle) + degrees) < 0.015, 'Painted chord, not metadata, owns the visible angle');
    assert.equal(h.env.designInspectorRotationValue(node), degrees);
    const projected = h.env.designInspectorPositionValues(node), bounds = h.env.worldRectForItem(current);
    assert.equal(projected.x, bounds.x);assert.equal(projected.y, bounds.y);
    assert.deepEqual(h.env.designInspectorDisplayRectForPosition(node), bounds, 'Point AABB must not rotate a second time');
  }
  assert.equal(h.localHistory.undo.length, 1);
  assert.equal(h.owner.finish(token, 'cancel', operation), true);
  assert.deepEqual(h.state.localObjects, [before]);assert.equal(h.localHistory.undo.length, 0);
});

test('separate absolute Pen rotations preserve the pivot and complete records across repeated Undo/Redo and X translation', () => {
  const h = penRotationHarness({ engine: true }), before = copy(h.state.localObjects[0]);
  const center = penCenter(h.env.worldRectForItem(before));
  const records = [before];
  for (const degrees of [25, 40]) {
    const { operation, token } = start(h, 'rotation');
    assert.equal(h.owner.preview(token, degrees, operation), true);
    assert.equal(h.owner.finish(token, 'commit', operation), true);
    assertPenGeometry(h.state.localObjects[0].points, rotatePenExpected(before.points, -degrees, center), `Committed ${degrees}`);
    records.push(copy(h.state.localObjects[0]));
  }
  for (let repeat = 0; repeat < 2; repeat++) {
    assert.equal(h.env.undoLocalHistory(), true);assert.deepEqual(h.state.localObjects, [records[1]]);
    assert.equal(h.env.undoLocalHistory(), true);assert.deepEqual(h.state.localObjects, [before]);
    assert.equal(h.env.redoLocalHistory(), true);assert.deepEqual(h.state.localObjects, [records[1]]);
    assert.equal(h.env.redoLocalHistory(), true);assert.deepEqual(h.state.localObjects, [records[2]]);
  }
  const bounds = h.env.worldRectForItem(records[2]), { operation, token } = start(h, 'x');
  assert.equal(h.owner.preview(token, bounds.x + 35, operation), true);
  assertPenGeometry(h.state.localObjects[0].points, translatedPenPoints(records[2].points, 35, 0), 'X after rotation');
  assert.equal(h.owner.finish(token, 'commit', operation), true);
  const reset = start(h, 'rotation');
  assert.equal(h.owner.preview(reset.token, 0, reset.operation), true);
  assertPenGeometry(h.state.localObjects[0].points, translatedPenPoints(before.points, 35, 0), 'Translated stable pivot then zero rotation');
  assert.equal(h.owner.finish(reset.token, 'commit', reset.operation), true);
});

test('legacy unbaked Pen rotation metadata does not count as an already-painted angle', () => {
  const h = penRotationHarness();
  h.state.localObjects[0] = { ...h.state.localObjects[0], rotation: -12 };
  const before = copy(h.state.localObjects[0]), center = penCenter(h.env.worldRectForItem(before));
  const { operation, token } = start(h, 'rotation');
  assert.equal(h.owner.preview(token, 25, operation), true);
  assertPenGeometry(h.state.localObjects[0].points, rotatePenExpected(before.points, -25, center), 'Legacy angle was inert');
  assert.equal(h.state.localObjects[0].localPathRotationBaked, true);
  assert.equal(h.owner.finish(token, 'cancel', operation), true);
  assert.deepEqual(h.state.localObjects, [before], 'Cancel restores the exact unmarked legacy record');
});


test('actual typed Rotate 90 and Flip dispatch bake local Pen paint geometry instead of inert flags', () => {
  const h = penRotationHarness(), { env } = h, dispatches = [];
  Object.assign(env, {
    commitLocalDiscreteTypefaceChoice: () => false, commitLocalDiscreteTextFormatChoice: () => false,
    autoLayoutChoiceActionRequiresReflow: () => false,
    transformDocumentInspectorSelectionAroundSharedCenter: () => false,
    discreteTextChoicePresentationOptions: () => null, discreteAutoLayoutWrapPresentationOptions: () => null,
    discreteStrokeAlignmentPresentationOptions: () => null,
    // Observe the discrete document/history sink at its existing port. The
    // actual typed command, native action dispatch, geometry and converter run;
    // full-record history is exercised through the scalar transaction above.
    commitSelectedNodeMutation(mutator, target, options) {
      assert.equal(target, null);
      const selected = env.selectedLocalInspectorTarget(), draft = mutator(selected.node);
      h.state.localObjects[0] = env.localObjectFromInspectorDraft(selected.object, draft);
      dispatches.push(options);
      return env.inspectorNodeForLocalObject(h.state.localObjects[0]);
    },
  });
  env.setNodeChoice = native('setNodeChoice', env);
  const execute = createInspectorPositionCommandExecutor({
    getContext: env.getInspectorPositionContext,
    read: () => ({ visible: true, flipEnabled: true, rotateEnabled: true }),
    setNodeChoice: env.setNodeChoice, history: () => false,
  });
  const original = copy(h.state.localObjects[0]), center = penCenter(env.worldRectForItem(original));
  for (let quarter = 1; quarter <= 4; quarter++) {
    assert.equal(execute({ kind: 'rotate' }, h.operation()), true);
    assertPenGeometry(h.state.localObjects[0].points,
      rotatePenExpected(original.points, quarter * 90, center), `Rotate 90 command ${quarter}`);
  }
  for (const axis of ['horizontal', 'vertical']) {
    const before = copy(h.state.localObjects[0]), bounds = env.worldRectForItem(before);
    assert.equal(execute({ kind: 'flip', axis }, h.operation()), true);
    const reflect = point => ({ ...point,
      x: axis === 'horizontal' ? 2 * bounds.x + bounds.width - point.x : point.x,
      y: axis === 'vertical' ? 2 * bounds.y + bounds.height - point.y : point.y });
    const expected = before.points.map(point => ({ ...reflect(point),
      ...(point.controlIn ? { controlIn: reflect(point.controlIn) } : {}),
      ...(point.controlOut ? { controlOut: reflect(point.controlOut) } : {}),
    }));
    assertPenGeometry(h.state.localObjects[0].points, expected, `Flip ${axis}`);
    assert.equal(h.state.localObjects[0].flipHorizontal, false);
    assert.equal(h.state.localObjects[0].flipVertical, false);
    assert.equal(execute({ kind: 'flip', axis }, h.operation()), true);
    assertPenGeometry(h.state.localObjects[0].points, before.points, `Double Flip ${axis}`);
  }
  assert.equal(dispatches.length, 8);
  assert.ok(dispatches.every(options => options.kind === 'position'));
});

function historyPositionHarness({ route = 'design' } = {}) {
  const h = harness(), { env, documents } = h;
  const store = createInspectorPositionStore();
  const commentsStore = createCommentsStore();
  env.inspectorUiValue = () => ({ tab: route });
  env.commentsPresentationReady = true;
  env.viewerContext = { documentId: '', yourRole: 'owner' };
  env.commentsContext = native('commentsContext', env);
  commentsStore.getState().connect({
    context: env.commentsContext,
    readPanel: () => ({ mode: 'local', threads: [], visible: true, notification: 'everything', canMarkAllRead: false }),
    readCanvas: () => ({ pins: [], regions: [], composerPlacement: null, currentAuthor: { key: '', name: 'You', avatarUrl: '' }, mentions: [], frequentEmojis: [] }),
    targetCurrent: () => true, measureSurface: () => null,
    execute: () => false, uploadAttachment: () => assert.fail('History must not upload attachments'),
    typing: noop, clearTyping: noop, rememberEmoji: noop,
  });
  env.commentsUi = { publishPanel: options => commentsStore.getState().publishPanel(options) };
  let connections = 0;
  const projection = createInspectorPositionPresentation({
    positionValues: node => ({ x: node.x, y: node.y }),
    rotationValue: node => node.rotation,
    parentForInspector: () => null,
    childContext: () => ({ isAutoLayoutChild: false, isAbsolute: false }),
    canMove: () => true, supportsConstraints: () => true,
    selectionBounds: () => null, autoLayoutInfo: () => null,
    nodeById: documents, variantOwner: () => false,
    formatMetric: String, formatDegrees: String,
  });
  env.inspectorPositionUi = createInspectorPositionReactAdapter({
    getContext: env.getInspectorPositionContext,
    read: () => projection.read({ node: env.selectedNode() }),
    format: (_property, value) => String(value),
    begin: h.owner.begin, preview: h.owner.preview, finish: h.owner.finish,
    execute: () => false,
    editorUi: {
      connectInspectorPosition: engine => { connections++; store.getState().connect(engine); },
      publishInspectorPosition: () => store.getState().publish(),
      cancelInspectorPositionInteractions: () => store.getState().cancelInteractions(),
      disconnectInspectorPosition: () => store.getState().disconnect(),
    },
  });
  const named = { ...copy(documents.get('a')), x: 91 };
  Object.assign(env.versionHistory, {
    entriesById: new Map([
      ['current', { id: 'current' }],
      ['named', { id: 'named', snapshot: { record: named } }],
    ]),
    indexedDbHydrated: true, serverLoading: false, serverPreviewRequestId: 0,
  });
  Object.assign(env, {
    el: { versionHistoryView: {}, inspectorScroll: {}, inspectorTabsRow: {},
      sidebarTitleMenuTrigger: { focus: () => h.calls.push(['focus-history-trigger']) } },
    capturedVariablesManagerScope: null, capturedVariableEditorSession: null,
    closeSidebarProjectMenu: noop, currentFileName: () => 'Fixture',
    createLocalHistorySnapshot: () => ({ record: copy(documents.get('a')) }),
    // The domain snapshot restore/render ports are deliberately bounded here;
    // actual History selection and first/final-close lifecycle functions run.
    // Browser coverage separately proves restored geometry and retained host.
    applyVersionHistorySnapshot(snapshot) {
      documents.set('a', copy(snapshot.record));
      return true;
    },
    renderVersionHistoryRestoredState: () => {
      env.publishInspectorPosition();
      commentsStore.getState().publishCanvas();
    },
    renderVersionHistoryView: () => h.calls.push(['history-panel']),
    publishInspectorFrame: () => h.calls.push(['frame']),
    publishInspectorLayout: () => h.calls.push(['layout-publication']),
    loadServerVersionHistory: async () => {},
    syncVersionHistoryProjectMenuLabel: noop, syncVersionHistoryUrl: noop,
    closeVersionHistoryDialog: noop, closeVersionHistoryMenus: noop,
  });
  env.window.FigmigEditorUI.publishVersionHistory = () => h.calls.push(['history-publish']);
  env.window.location = { href: 'http://127.0.0.1/design/' };
  for (const name of ['publishInspectorPosition', 'publishInspectorSections', 'previewVersionHistoryEntry', 'openVersionHistory', 'closeVersionHistory']) {
    env[name] = native(name, env);
  }
  return { ...h, store, commentsStore, connections: () => connections };
}

test('actual History preview first Close restores Current, then final Close republishes the same Position store', () => {
  const h = historyPositionHarness(), { env, store, documents } = h;
  const x = () => store.getState().snapshot?.fields.find(field => field.property === 'x')?.value;
  assert.equal(x(), 10);
  env.openVersionHistory({ entryId: 'named' });
  assert.equal(documents.get('a').x, 91);
  assert.equal(env.versionHistory.open, true);
  assert.equal(store.getState().snapshot, null);

  env.closeVersionHistory({ focusTrigger: true });
  assert.equal(env.versionHistory.open, true, 'first Close only leaves the named preview');
  assert.equal(env.versionHistory.previewEntryId, '');
  assert.equal(documents.get('a').x, 10, 'Current snapshot is restored');
  assert.equal(store.getState().snapshot, null, 'Position stays unavailable while History remains open');
  assert.equal(h.calls.some(call => call[0] === 'focus-history-trigger'), false);

  env.closeVersionHistory({ focusTrigger: true });
  assert.equal(env.versionHistory.open, false);
  assert.equal(x(), 10, 'final Close must republish live Position without remount or another scene render');
  assert.equal(h.connections(), 1);
  assert.equal(h.calls.filter(call => call[0] === 'focus-history-trigger').length, 1);
  env.inspectorPositionUi.dispose();
});

test('actual History opening retires Position immediately and Current-only close restores it without a scene render', () => {
  const h = historyPositionHarness(), { env, store } = h;
  assert.equal(store.getState().snapshot.visible, true);
  env.openVersionHistory();
  assert.equal(env.getInspectorPositionContext().available, false);
  assert.equal(store.getState().snapshot, null, 'opening History must publish the availability boundary');
  env.closeVersionHistory();
  assert.equal(store.getState().snapshot.visible, true);
  assert.equal(store.getState().snapshot.fields.find(field => field.property === 'x').value, 10);
  assert.equal(h.connections(), 1);
  assert.equal(h.calls.filter(call => call[0] === 'layout-publication').length, 2,
    'the actual shared publication also refreshes Layout once at open and final close');
  env.inspectorPositionUi.dispose();
});

test('actual forced History close restores live Position even when scene rendering is suppressed', () => {
  const h = historyPositionHarness(), { env, store, documents } = h;
  env.openVersionHistory({ entryId: 'named' });
  assert.equal(store.getState().snapshot, null);
  env.renderVersionHistoryRestoredState = () => assert.fail('forced branch close suppresses scene rendering');
  env.closeVersionHistory({ forceClose: true, suppressSceneRender: true });
  assert.equal(env.versionHistory.open, false);
  assert.equal(env.versionHistory.baselineSnapshot, null);
  assert.equal(documents.get('a').x, 10);
  assert.equal(store.getState().snapshot?.fields.find(field => field.property === 'x')?.value, 10);
  assert.equal(h.connections(), 1);
  env.inspectorPositionUi.dispose();
});

test('actual History preview and final Close refresh Comments visibility without focus or draft retirement', () => {
  const h = historyPositionHarness({ route: 'comments' }), { env, commentsStore } = h;
  // The stable draft target isolates availability publication from snapshot
  // domain replacement; record/draft retirement has its own Comments suites.
  commentsStore.getState().openComposer({
    sessionId: 'unchanged-draft', target: { id: 'draft-a', revision: '1', kind: 'composer' },
    kind: 'comment', label: 'Add a comment', pinLabel: '+', targetLabel: '',
    text: 'Unsent draft', attachments: [],
  });
  commentsStore.getState().consumeFocus(commentsStore.getState().focus.sequence);
  const draft = commentsStore.getState().composer;
  assert.equal(commentsStore.getState().context.panelVisible, true);

  env.openVersionHistory({ entryId: 'named' });
  assert.equal(commentsStore.getState().context.panelVisible, false);
  env.closeVersionHistory();
  assert.equal(env.versionHistory.open, true);
  assert.equal(commentsStore.getState().context.panelVisible, false);
  env.closeVersionHistory();
  assert.equal(env.versionHistory.open, false);
  assert.equal(commentsStore.getState().context.panelVisible, true,
    'final Close must refresh Comments after preview canvas publication hid the panel');
  assert.equal(commentsStore.getState().focus, null, 'ordinary publication must not request focus');
  assert.equal(commentsStore.getState().composer, draft, 'visibility alone must preserve the same scoped draft');
  assert.equal(h.store.getState().snapshot, null, 'Comments route must not expose Design Position');
  env.inspectorPositionUi.dispose();
  commentsStore.getState().disconnect();
});

test('actual Current-only and forced History exits refresh Comments without requesting panel focus', () => {
  for (const preview of [false, true]) {
    const h = historyPositionHarness({ route: 'comments' }), { env, commentsStore } = h;
    env.openVersionHistory(preview ? { entryId: 'named' } : {});
    assert.equal(commentsStore.getState().context.panelVisible, false, 'open publication must not depend on preview rendering');
    env.renderVersionHistoryRestoredState = () => assert.fail('forced close suppresses scene rendering');
    env.closeVersionHistory({ forceClose: true, suppressSceneRender: true });
    assert.equal(commentsStore.getState().context.panelVisible, true);
    assert.equal(commentsStore.getState().focus, null);
    env.inspectorPositionUi.dispose();
    commentsStore.getState().disconnect();
  }
});
