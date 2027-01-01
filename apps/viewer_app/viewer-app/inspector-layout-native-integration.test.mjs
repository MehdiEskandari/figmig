import { installInspectorAppearanceHarness, installInspectorFillHarness, installCanvasPrototypeFlowsHarness } from './inspector-session-test-support.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { parseAst } from 'rolldown/parseAst';
import { createSceneHierarchyModel, createLiveSceneHierarchyView, sceneNodeKey } from './scene-hierarchy-model.js';
import { computeAutoLayoutReflow, resolveAutoLayoutSpec, materializeInferredHugSizingForReflow } from './auto-layout-reflow-utils.js';
import { createLocalObjectRecordUtils } from './local-object-record-utils.js';
import { applyTypographyDraftToLocalTextRecord } from './typography-mutation-utils.js';
import { normalizeGridTracksForNode, updateGridTrack, addGridTrack, removeGridTrack, moveGridTrack } from './grid-track-utils.js';
import { resizeDocumentBranchRecords, resizeAffineRecordDimensions } from './multi-selection-transform-utils.js';
import { isFigmaNativeLineNode } from './native-line-geometry-utils.js';
import { layoutVariableFieldsForProperty, layoutVariableBindingForProperty } from '../inspector/layout-variable-binding-utils.js';
import { explicitAutoLayoutMode, effectiveAutoLayoutChildSizingMode, setAutoLayoutChildSizingMode, resolveAutoLayoutChildContext, materializeCanvasResizeFixedSizing } from './auto-layout-child-utils.js';
import { inferLegacyAutoLayoutAlignment } from './auto-layout-alignment-utils.js';
import { createInspectorLayoutCommandExecutor, inspectorLayoutCommandAllowed } from './inspector-layout-command-executor.js';
import { createInspectorLayoutTransaction, inspectorLayoutNumericTarget } from './inspector-layout-transaction.js';
import { createInspectorLayoutScalarWriter, inspectorComponentSetSpacingEntries } from './inspector-layout-native-commands.js';
import { createInspectorLayoutPresentation } from './inspector-layout-presentation.js';
import { createInspectorSessionCoordinator } from './inspector-session-coordinator.js';
import { createMotionAuthoringTransaction } from './motion-authoring-transaction.js';
import { createInspectorLayoutRecordCommand } from './inspector-layout-record-command.js';
import { captureInspectorLayoutTargets } from './inspector-layout-capture.js';
import { createInspectorRecordHistory } from './inspector-record-history.js';
import { planInspectorRecords } from './inspector-record-plan.js';
import { createLayoutTestPresentation, layoutReactApi } from '../inspector/inspector-layout-react-test-support.mjs';

// Execute the installed native call graph. Only renderer, persistence and
// transport endpoints are observers; mixed hierarchy, reflow, conversion and
// scoped record installation use their real owners.
const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const functions = new Map(), registrations = new Map(), sessionRegistrations = [];
function visit(node) {
  if (!node || typeof node !== 'object') return;
  if (node.type === 'ExpressionStatement' && node.expression?.callee?.object?.name === 'inspectorSessions') sessionRegistrations.push(source.slice(node.start, node.end));
  if (node.type === 'VariableDeclarator' && ['inspectorLayoutHistory', 'inspectorLayoutScalarWriter', 'inspectorLayoutPresentation', 'inspectorLayoutRecordCommand', 'executeInspectorLayoutCommand'].includes(node.id?.name)) registrations.set(node.id.name, source.slice(node.init.start, node.init.end));
  if (node.type === 'AssignmentExpression' && node.left?.name === 'inspectorLayoutTransactions') registrations.set(node.left.name, source.slice(node.right.start, node.right.end));
  if (node.type === 'FunctionDeclaration' && node.id) functions.set(node.id.name, source.slice(node.start, node.end));
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === 'object') visit(value);
  }
}
visit(parseAst(source));
const native = (name, env) => {
  assert.ok(functions.has(name), `Missing installed native function ${name}`);
  return Function('env', `with(env){return (${functions.get(name)});}`)(env);
};
const clone = value => structuredClone(value);
const equivalent = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const noop = () => {};

test('installed Layout field lookup accepts real typed/native spacing targets independently of object key order', () => {
  const parent = { id: 'set', type: 'FRAME', kind: 'COMPONENT_SET', width: 200, height: 200 },
    children = [
      { id: 'a', type: 'RECTANGLE', x: 0, y: 0, width: 40, height: 40 },
      { id: 'b', type: 'RECTANGLE', x: 80, y: 0, width: 40, height: 40 },
      { id: 'c', type: 'RECTANGLE', x: 0, y: 80, width: 40, height: 40 },
      { id: 'd', type: 'RECTANGLE', x: 80, y: 80, width: 40, height: 40 },
    ],
    entries = children.map(record => ({ key: `document:${record.id}`, owner: 'document', sourceId: record.id,
      inspectorNode: record, record, worldRect: record, movable: true, locked: false, layerVirtual: false })),
    projector = createLayoutTestPresentation({ nodeById: new Map([parent, ...children].map(record => [record.id, record])),
      childrenById: new Map([['set', children.map(record => record.id)]]) });
  const views = [
    ['component-set', projector.read({ node: parent })],
    ['selection', projector.read({ node: children[0], selection: { isMulti: true, entries, rootEntries: entries, primary: entries[0] } })],
  ];
  for (const [owner, view] of views) {
    const fields = view.fields.filter(field => field.target.kind === 'list-spacing');
    assert.ok(fields.length, `${owner} fixture must project actual native spacing controls`);
    const lookup = native('inspectorLayoutFieldForTarget', { readInspectorLayoutPresentation: () => view });
    for (const field of fields) {
      const typed = layoutReactApi.copyLayoutTarget(field.target), normalized = inspectorLayoutNumericTarget(typed);
      assert.notEqual(JSON.stringify(field.target), JSON.stringify(normalized), 'exercise the actual cross-owner key order');
      assert.strictEqual(lookup(typed), field, `${owner} typed ${field.target.axis}`);
      assert.strictEqual(lookup(normalized), field, `${owner} native ${field.target.axis}`);
      assert.strictEqual(lookup({ owner, axis: field.target.axis, kind: 'list-spacing' }), field);
    }
  }
});

test('installed Layout field lookup rejects different target semantics instead of matching a same-valued control', () => {
  const fields = [
    { id: 'spacing', target: { kind: 'list-spacing', owner: 'component-set', axis: 'x' }, value: 40 },
    { id: 'width', target: { kind: 'property', property: 'width' }, value: 40 },
  ], lookup = native('inspectorLayoutFieldForTarget', { readInspectorLayoutPresentation: () => ({ fields }) });
  for (const target of [
    { kind: 'list-spacing', owner: 'selection', axis: 'x' },
    { kind: 'list-spacing', owner: 'component-set', axis: 'y' },
    { kind: 'list-spacing', owner: 'component-set', axis: 'width' },
    { kind: 'property', property: 'height' },
    { kind: 'other', property: 'width' },
  ]) assert.equal(lookup(target) ?? null, null, JSON.stringify(target));
  assert.strictEqual(lookup({ property: 'width', kind: 'property' }), fields[1]);
});

test('installed Layout field lookup preserves fixed/fill track bounds and excludes Hug, missing IDs and mismatched axes', () => {
  const view = { fields: [], grid: { tracks: [
    { id: 'fixed', axis: 'column', mode: 'FIXED', value: 40 },
    { id: 'fill', axis: 'row', mode: 'FILL', value: 2 },
    { id: 'hug', axis: 'column', mode: 'HUG', value: 0 },
  ] } }, lookup = native('inspectorLayoutFieldForTarget', { readInspectorLayoutPresentation: () => view });
  for (const [id, axis, min, value] of [['fixed', 'column', 0, 40], ['fill', 'row', 0.001, 2]]) {
    const target = inspectorLayoutNumericTarget(layoutReactApi.copyLayoutTarget({ id, axis, kind: 'track' }));
    assert.deepEqual(lookup(target), { editable: true, value, min, max: null });
  }
  for (const target of [{ kind: 'track', axis: 'column', id: 'hug' },
    { kind: 'track', axis: 'row', id: 'fixed' }, { kind: 'track', axis: 'column', id: 'missing' }])
    assert.equal(lookup(target), null);
});

function installSessionCoordinator(env) {
  installInspectorAppearanceHarness(env);
  installInspectorFillHarness(env);
  installCanvasPrototypeFlowsHarness(env);
  Object.assign(env, {
    inspectorSessions: createInspectorSessionCoordinator(),
    // This Layout fixture has no Motion authoring context. The actual idle
    // writer and native cancellation participate without a synthetic ACK.
    motionAuthoringTransactions: createMotionAuthoringTransaction({ prepare: () => false }),
    nativeMotionTimeline: null,
    motionAuthoringEpoch: 0,
    inspectorTypographyUi: null, inspectorTypographyTransactions: null, inspectorTypographyWriting: 0,
    inspectorTypographyInteractionId: null, inspectorTypographyEpoch: 0,
    inspectorPositionInteractionId: null, inspectorPositionWriting: 0,
    inspectorPositionTransitioning: false, inspectorPositionEpoch: 0,
    inspectorPositionTransactions: null, inspectorPositionUi: null,
    inspectorLayoutInteractionId: null, inspectorLayoutWriting: 0,
    inspectorLayoutEpoch: 0, inspectorLayoutTransactions: null, inspectorLayoutUi: null,
  });
  for (const name of ['cancelInspectorPositionBeforeTransition', 'cancelInspectorTypographyBeforeTransition', 'cancelInspectorLayoutBeforeTransition',
    'cancelMotionAuthoringBeforeTransition',
    'cancelInspectorSessionsBeforeTransition', 'prepareInspectorSessionMutation']) env[name] = native(name, env);
  for (const registration of sessionRegistrations) Function('env', `with(env){${registration}}`)(env);
}

function mixedLocalLayoutHarness() {
  const page = { id: 'page', type: 'PAGE', topLevelIds: ['parent'] };
  const documents = new Map([
    ['parent', { id: 'parent', pageId: 'page', parentId: 'page', type: 'FRAME', x: 0, y: 0, width: 130, height: 70,
      layoutMode: 'HORIZONTAL', primaryAxisAlignItems: 'MIN', counterAxisAlignItems: 'MIN', primaryAxisSizingMode: 'AUTO', counterAxisSizingMode: 'FIXED',
      layoutSizingHorizontal: 'HUG', layoutSizingVertical: 'FIXED', itemSpacing: 10,
      paddingLeft: 10, paddingRight: 10, paddingTop: 10, paddingBottom: 10 }],
    ['sibling-a', { id: 'sibling-a', pageId: 'page', parentId: 'parent', type: 'RECTANGLE', x: 60, y: 10, width: 30, height: 40, sort_index: 1, parentPosition: 'idx:00000001', layoutSizingHorizontal: 'FIXED', layoutSizingVertical: 'FIXED' }],
    ['sibling-b', { id: 'sibling-b', pageId: 'page', parentId: 'parent', type: 'RECTANGLE', x: 100, y: 10, width: 20, height: 40, sort_index: 2, parentPosition: 'idx:00000002', layoutSizingHorizontal: 'FIXED', layoutSizingVertical: 'FIXED' }],
  ]);
  const events = [], state = { pageId: 'page', activeLocalObjectId: 'local', selectedId: null, localObjects: [], numericScrub: null };
  const localTools = createLocalObjectRecordUtils({
    state, pageById: new Map([['page', page]]), currentPage: () => page,
    sanitizeLocalObjectParentId: value => value, worldRectForItem: item => item,
    currentPageBackgroundColor: () => '#FFF', rgbaParts: () => ({ r: 255, g: 255, b: 255, a: 1 }),
  });
  let localRecords = [localTools.normalizeLocalObjectRecord({
    id: 'local', kind: 'rectangle', pageId: 'page', parentId: 'parent', parentOwner: 'document',
    x: 10, y: 10, width: 40, height: 40, sort_index: 0, parentPosition: 'idx:00000000',
    layoutSizingHorizontal: 'FIXED', layoutSizingVertical: 'FIXED', fills: [], strokes: [],
  })];
  Object.defineProperty(state, 'localObjects', {
    enumerable: true, get: () => localRecords,
    set: records => { events.push(['local-write', records.map(record => record.id)]); localRecords = records; },
  });
  const env = {
    state, nodeById: documents, pageById: new Map([['page', page]]),
    childrenById: new Map([['page', ['parent']], ['parent', ['sibling-a', 'sibling-b']]]),
    createSceneHierarchyModel, createLiveSceneHierarchyView, sceneNodeKey, computeAutoLayoutReflow,
    currentPage: () => page, layerTreeSceneOrderFromPageRoots: ids => ids,
    localObjectForId: id => state.localObjects.find(record => record.id === id),
    ...localTools, applyTypographyDraftToLocalTextRecord,
    explicitAutoLayoutMode, inferLegacyAutoLayoutAlignment, nodeEffectivelyVisible: node => node.visible !== false,
    materializeInferredHugSizingForReflow, resolveAutoLayoutChildContext, materializeCanvasResizeFixedSizing, resizeAffineRecordDimensions,
    materializeResolvedAutoLayoutAlignment: node => node,
    importedAutoLayoutAxisMatchesHugSize: () => false,
    cloneNodeRecord: clone, cloneLocalObject: clone, documentRecordsEquivalent: equivalent,
    roundMetric: value => Math.round(value * 1000) / 1000,
    planInspectorRecords,
    viewerSessionAllowsMutation: () => true,
    selectedLocalInspectorTarget: () => {
      const object = state.localObjects.find(record => record.id === state.activeLocalObjectId);
      return object ? { object, node: localTools.inspectorNodeForLocalObject(object) } : null;
    },
    inspectorRecordBatchDepth: 0, sceneGraphView: null, pendingSoftDeriveNodeIds: [],
    withRealtimeNodeMirrorSuppressed: run => run(), withLocalHistorySuppressed: run => run(),
    syncNodeRecord(id, node) { events.push(['document-write', id]); documents.set(id, node); return true; },
    replaceLocalObjectsState(records) { state.localObjects = records; },
    setLocalObjects(records, options) { if (options.history) events.push(['history']); state.localObjects = records; },
    mirrorNodeMutationBatchToRealtime: entries => events.push(['realtime', entries.map(entry => entry.nodeId)]),
    pushLocalHistorySnapshot: () => events.push(['history']), pushLocalObjectsHistorySnapshot: () => events.push(['history']),
    clearDerivedNodeCaches: () => events.push(['cache']), invalidateImmediateLocalObjectBranchCaches: noop,
    syncSceneMetadata: noop, pageBounds: () => ({ x: 0, y: 0, width: 400, height: 400 }),
    preserveViewportAfterBoundsOriginShift: noop,
    immediateLocalPresentation: { guardInteraction: options => !options.isCurrent || options.isCurrent() },
    immediatePresentationRecordTransition: (owner, targetId, previousRecord, record) => ({ owner, targetId, previousRecord, record }),
    publishContextMenu: () => events.push(['context']),
    publishImmediateLocalObjectPresentation: (id, before, options) => { events.push(['publication', 'local', id, options.relatedChanges?.map(change => `${change.owner}:${change.targetId}`)]); return true; },
    publishImmediateDocumentPresentation: options => { events.push(['publication', 'document', options.record.id]); return true; },
    persistLocalScene: () => events.push(['persist']), renderInspector: noop, updateInlineDesignFieldDisplay: noop,
  };
  for (const name of [
    'autoLayoutInfo', 'autoLayoutVisibleChildren', 'autoLayoutReflowMode', 'stableAutoLayoutDraftForReflow', 'createAutoLayoutReflowHierarchyModel',
    'currentAutoLayoutReflowHierarchyView', 'autoLayoutPaintGeometry', 'autoLayoutReflowEntriesForDraft', 'localObjectFromInspectorDraft',
    'reflowLocalAutoLayoutObjects', 'applyMixedAutoLayoutEntries', 'updateSelectedLocalObjectFromInspector',
    'changedBranchRecords', 'writeBranchRecords', 'prepareInspectorRecordPlan', 'installInspectorRecordPlan', 'publishInspectorRecordPlan', 'syncInspectorSelectionRecordsFast',
  ]) env[name] = native(name, env);
  installSessionCoordinator(env);
  return { env, state, documents, events,
    records: () => ({ documents: clone([...documents]), locals: clone(state.localObjects) }) };
}

const scopedLayoutOptions = (events, accept = true) => ({
  kind: 'layout', source: 'inspector-layout', interactionId: 'layout-test:1', phase: 'begin',
  interactive: true, history: false, reflowAutoLayout: true, reflowAutoLayoutAncestors: true,
  isCurrent: () => true,
  willWrite(changes) { events.push(['will-write', changes.map(change => `${change.owner}:${change.id}`).sort()]); return accept; },
  acknowledge(changes) { events.push(['acknowledge', changes.map(change => `${change.owner}:${change.id}`).sort()]); return true; },
});

test('scoped local Layout preflight rejects the actual mixed reflow before any document, local, history or realtime write', () => {
  const h = mixedLocalLayoutHarness(), before = h.records();
  const result = h.env.updateSelectedLocalObjectFromInspector(node => ({ ...node, width: 80 }), null, scopedLayoutOptions(h.events, false));
  assert.equal(result, null);
  assert.deepEqual(h.records(), before, 'rejected preflight cannot install the document parent/siblings before checking local ownership');
  assert.deepEqual(h.events, [['will-write', ['document:parent', 'document:sibling-a', 'document:sibling-b', 'local:local']]]);
});

test('accepted local Layout submits the complete real ancestor/sibling batch before installation and acknowledges before publication', () => {
  const h = mixedLocalLayoutHarness();
  const result = h.env.updateSelectedLocalObjectFromInspector(node => ({ ...node, width: 80 }), null, scopedLayoutOptions(h.events));
  assert.equal(result.width, 80);
  assert.equal(h.documents.get('parent').width, 170);
  assert.equal(h.documents.get('sibling-a').x, 100);
  assert.equal(h.documents.get('sibling-b').x, 140);
  assert.equal(h.state.localObjects[0].width, 80);
  assert.deepEqual(h.events[0], ['will-write', ['document:parent', 'document:sibling-a', 'document:sibling-b', 'local:local']]);
  const ack = h.events.findIndex(event => event[0] === 'acknowledge');
  assert.ok(ack > 0);
  assert.ok(h.events.filter(event => ['realtime', 'context', 'publication', 'persist'].includes(event[0])).every(event => h.events.indexOf(event) > ack));
  assert.equal(h.events.filter(event => event[0] === 'history').length, 0, 'history:false leaves the scoped session as sole history owner');
});


function documentLayoutHarness(kind = 'grid') {
  const h = mixedLocalLayoutHarness();
  h.state.localObjects = [];
  h.state.activeLocalObjectId = null;
  h.state.selectedId = 'parent';
  h.documents.set('parent', {
    id: 'parent', pageId: 'page', parentId: 'page', type: kind === 'grid' ? 'FRAME' : 'GROUP',
    x: 0, y: 0, width: 130, height: 70,
    ...(kind === 'grid' ? {
      layoutMode: 'GRID', gridColumnCount: 2, gridRowCount: 1,
      gridColumnTracks: [{ id: 'column-a', axis: 'column', mode: 'FIXED', value: 50, resolvedSize: 50 }, { id: 'column-b', axis: 'column', mode: 'FIXED', value: 60, resolvedSize: 60 }],
      gridRowTracks: [{ id: 'row-a', axis: 'row', mode: 'FIXED', value: 50, resolvedSize: 50 }],
      layoutSizingHorizontal: 'HUG', layoutSizingVertical: 'FIXED', itemSpacing: 10,
      paddingLeft: 5, paddingRight: 5, paddingTop: 10, paddingBottom: 10,
    } : {}),
  });
  Object.assign(h.env, {
    normalizeGridTracksForNode, updateGridTrack, addGridTrack,
    resizeDocumentBranchRecords, resizeAffineRecordDimensions,
    isFigmaNativeLineNode, layoutVariableFieldsForProperty, effectiveAutoLayoutChildSizingMode,
    CONST: { DOCUMENT_RESIZE_MIN_SIZE: 0.01 },
    utils: { clamp: (value, min, max) => Math.max(min, Math.min(max, value)) },
    selectedNode: () => h.documents.get(h.state.selectedId),
    inspectorAutoLayoutParentNode: node => h.documents.get(node.parentId),
    autoLayoutVisibleChildren: node => (h.env.childrenById.get(node.id) || []).map(id => h.documents.get(id)),
    isAspectRatioLocked: () => false,
    nodeWithGeneratedRoundedRectPath: node => node,
    normalizedNativeToolGeometryNode: node => node,
    incrementalDeriveNodeIsSafe: () => true,
  });
  // The native Grid dispatch is exercised through the actual scoped record
  // sink. Layout reflow itself is covered above with the complete real mixed
  // solver; these cases isolate lifecycle forwarding, track identity and UI
  // retirement at this command boundary.
  const submit = (mutator, _target, options) => {
    const next = mutator(h.env.selectedNode());
    h.events.push(['command', options]);
    return h.env.syncInspectorSelectionRecordsFast(new Map([[next.id, next]]), new Map(), options) ? next : null;
  };
  h.env.commitSelectedNodeMutation = submit;
  h.env.updateSelectedNodeInteractive = submit;
  for (const name of [
    'isHugSizingToken', 'isFillSizingToken', 'effectiveLayoutSizingModeForAxis',
    'nodeWithGridPickerDimensions', 'selectedGridTracks', 'nodeWithGridTracks',
    'mutateSelectedGridTracks', 'setGridTrackValue', 'collectBranchNodeIds', 'branchSnapshotsForRootIds',
    'resizedNodeWithAspectLock', 'nodeWithoutLayoutVariableBindings', 'nodeWithDetachedLayoutNumericValue',
    'groupResizeBranchEntries', 'commitSelectedGroupResizeValue', 'immediateDocumentTransitionsForEntries',
    'syncNodeBranchRecordsFast',
  ]) h.env[name] = native(name, h.env);
  h.events.length = 0;
  return h;
}

for (const accept of [false, true]) {
  test(`native Grid track value ${accept ? 'accepts' : 'rejects'} through the captured scoped lifecycle`, () => {
    const h = documentLayoutHarness(), before = h.records();
    const options = scopedLayoutOptions(h.events, accept);
    const result = h.env.setGridTrackValue('column', 1, '85px', null, options);
    const forwarded = h.events.find(event => event[0] === 'command')[1];
    for (const key of ['interactionId', 'isCurrent', 'willWrite', 'acknowledge', 'history']) {
      assert.equal(forwarded[key], options[key], `${key} is forwarded through both native Grid wrappers`);
    }
    if (!accept) {
      assert.equal(result, null);
      assert.deepEqual(h.records(), before);
      assert.deepEqual(h.events.map(event => event[0]), ['command', 'will-write']);
    } else {
      assert.equal(result.gridColumnTracks[1].id, 'column-b');
      assert.equal(result.gridColumnTracks[1].value, 85);
      assert.equal(result.gridColumnTracks[1].resolvedSize, 85);
      assert.deepEqual(result.gridColumnTracks[0], before.documents.find(([id]) => id === 'parent')[1].gridColumnTracks[0]);
      assert.equal(h.events.filter(event => event[0] === 'history').length, 0);
    }
  });
}

test('installed Grid dimensions preserve stable tracks through the scoped command and one reversible history step', () => {
  const h = installedGridHarness(), before = h.persistedRecords();
  assert.equal(h.execute({ kind: 'grid-dimensions', columns: 3, rows: 2 }), true);
  const result = h.documents.get('parent');
  assert.equal(result.gridColumnCount, 3);
  assert.equal(result.gridRowCount, 2);
  assert.deepEqual(result.gridColumnTracks.slice(0, 2).map(track => track.id),
    before.find(([id]) => id === 'parent')[1].gridColumnTracks.map(track => track.id));
  assert.equal(new Set(result.gridColumnTracks.map(track => track.id)).size, 3);
  assert.equal(result.gridRowTracks[0].id, 'row-a');
  assert.equal(Object.hasOwn(h.state, 'gridPickerDraftColumns'), false, 'native commands do not recreate retired UI draft state');
  assert.equal(h.history.undo.length, 1);
  assert.equal(h.history.undo[0].kind, 'document-node-changes');
  const after = h.persistedRecords();
  assert.equal(h.env.undoLocalHistory(), true);
  assert.deepEqual(h.persistedRecords(), before);
  assert.equal(h.env.redoLocalHistory(), true);
  assert.deepEqual(h.persistedRecords(), after);
});

for (const accept of [false, true]) {
  test(`native GROUP resize ${accept ? 'accepts' : 'rejects'} one complete descendant plan without legacy history`, () => {
    const h = documentLayoutHarness('group'), before = h.records();
    const result = h.env.commitSelectedGroupResizeValue(h.env.selectedNode(), 'width', 260, null, scopedLayoutOptions(h.events, accept));
    assert.equal(result, accept);
    assert.deepEqual(h.events[0], ['will-write', ['document:parent', 'document:sibling-a', 'document:sibling-b']]);
    if (!accept) {
      assert.deepEqual(h.records(), before);
      assert.equal(h.events.length, 1);
    } else {
      assert.equal(h.documents.get('parent').width, 260);
      assert.equal(h.documents.get('sibling-a').x, 120);
      assert.equal(h.documents.get('sibling-a').width, 60);
      assert.equal(h.documents.get('sibling-b').x, 200);
      assert.equal(h.documents.get('sibling-b').width, 40);
      assert.equal(h.events.filter(event => event[0] === 'history').length, 0);
      assert.equal(h.events.filter(event => event[0] === 'persist').length, 0);
    }
  });
}

test('scoped branch preflight refuses a missing final requested descendant without installing the remaining group', () => {
  const h = documentLayoutHarness('group'), before = h.records();
  const entries = h.env.groupResizeBranchEntries(h.env.selectedNode(), { ...h.env.selectedNode(), width: 260 });
  entries.push({ nodeId: 'missing-descendant', node: { id: 'missing-descendant', pageId: 'page', width: 5 } });
  assert.equal(h.env.syncNodeBranchRecordsFast(entries, scopedLayoutOptions(h.events)), false);
  assert.deepEqual(h.records(), before);
  assert.deepEqual(h.events, []);
});

test('scoped branch publication retirement suppresses trailing persistence and reports no current success', () => {
  const h = documentLayoutHarness('group');
  let current = true;
  h.env.publishImmediateDocumentPresentation = () => { h.events.push(['publication']); current = false; };
  const entries = h.env.groupResizeBranchEntries(h.env.selectedNode(), { ...h.env.selectedNode(), width: 260 });
  assert.equal(h.env.syncNodeBranchRecordsFast(entries, { ...scopedLayoutOptions(h.events), isCurrent: () => current, persist: true }), false);
  assert.equal(h.events.filter(event => event[0] === 'persist').length, 0);
});


test('scoped branch preflight rejects duplicate target IDs before changing a record', () => {
  const h = documentLayoutHarness('group'), before = h.records();
  const first = { ...h.env.selectedNode(), width: 260 };
  const second = { ...h.env.selectedNode(), width: 390 };
  assert.equal(h.env.syncNodeBranchRecordsFast([{ nodeId: first.id, node: first }, { nodeId: second.id, node: second }], scopedLayoutOptions(h.events)), false);
  assert.deepEqual(h.records(), before);
  assert.deepEqual(h.events, []);
});


function historyHarness({ limit = 100 } = {}) {
  const h = mixedLocalLayoutHarness();
  const history = { undo: [], redo: [], applying: false, suppressRecordDepth: 0 };
  Object.assign(h.env, {
    localHistory: history, CONST: { LOCAL_HISTORY_LIMIT: limit },
    data: { pages: [...h.env.pageById.values()] },
    variableDefinitionStateForStorage: () => ({ variables: [], collections: [] }),
    pageViewportCameraSnapshot: () => null, persistedDocumentChangedNodeIds: new Set(),
  });
  Object.defineProperty(h.env, 'nodes', { get: () => [...h.documents.values()] });
  for (const name of [
    'cloneHistoryValue', 'createLocalHistorySnapshot', 'createLocalObjectsHistorySnapshot',
    'documentNodeChangesHistorySnapshot', 'pushDocumentNodeChangesHistorySnapshot',
    'refreshInspectorDocumentHistorySnapshot', 'pushLocalHistorySnapshot', 'pushLocalObjectsHistorySnapshot',
  ]) h.env[name] = native(name, h.env);
  const owner = createInspectorRecordHistory({
    history, pushDocument: h.env.pushDocumentNodeChangesHistorySnapshot,
    pushLocal: h.env.pushLocalObjectsHistorySnapshot, pushFull: h.env.pushLocalHistorySnapshot,
    createFull: h.env.createLocalHistorySnapshot, refreshDocument: h.env.refreshInspectorDocumentHistorySnapshot, clone,
  });
  const captured = { historyLabel: 'Layout gesture', originals: [
    ...[...h.documents].map(([id, record]) => ({ owner: 'document', id, record: clone(record) })),
    ...h.state.localObjects.map(record => ({ owner: 'local', id: record.id, record: clone(record) })),
  ] };
  const metadata = { interactionId: 'layout-history:1', source: 'inspector-layout-continuous', kind: 'layout', isCurrent: () => true };
  function change(owner, id, patch) {
    const previousRecord = owner === 'document' ? h.documents.get(id) : h.state.localObjects.find(record => record.id === id);
    return { owner, id, previousRecord, record: { ...previousRecord, ...patch } };
  }
  function install(changes) {
    for (const entry of changes) {
      if (entry.owner === 'document') h.documents.set(entry.id, entry.record);
      else h.state.localObjects = h.state.localObjects.map(record => record.id === entry.id ? entry.record : record);
    }
  }
  return { ...h, history, owner, captured, metadata, change, install };
}

test('Layout document previews refresh one actual compact history entry and preserve its gesture original', () => {
  const h = historyHarness(), original = clone(h.documents.get('parent'));
  h.owner.capture(h.captured);
  const first = [h.change('document', 'parent', { width: 150 })];
  assert.equal(h.owner.willWrite(h.captured, first, h.metadata), true);
  h.install(first);
  const snapshot = h.history.undo[0];
  const second = [h.change('document', 'parent', { width: 170 })];
  assert.equal(h.owner.willWrite(h.captured, second, h.metadata), true);
  h.install(second);
  assert.equal(h.history.undo.length, 1);
  assert.equal(h.history.undo[0], snapshot);
  assert.equal(snapshot.kind, 'document-node-changes');
  assert.deepEqual(snapshot.changes[0].before, original);
  assert.deepEqual(snapshot.changes[0].after, h.documents.get('parent'));
  assert.equal(h.owner.owns(h.captured), true);
});

test('Layout document-to-mixed history upgrade keeps original document geometry before native reflow reaches locals', () => {
  const h = historyHarness(), before = h.records();
  h.owner.capture(h.captured);
  const first = [h.change('document', 'parent', { width: 150 })];
  assert.equal(h.owner.willWrite(h.captured, first, h.metadata), true);
  h.install(first);
  const second = [h.change('document', 'parent', { width: 170 }), h.change('local', 'local', { width: 80 })];
  assert.equal(h.owner.willWrite(h.captured, second, h.metadata), true);
  h.install(second);
  assert.equal(h.history.undo.length, 1);
  const snapshot = h.history.undo[0];
  assert.equal(snapshot.historyDomain, 'inspector-layout');
  assert.deepEqual(snapshot.nodes, before.documents.map(([, record]) => record));
  assert.deepEqual(snapshot.localObjects, before.locals);
  assert.equal(h.captured.historyKind, 'mixed');
  assert.equal(h.owner.owns(h.captured), true);
});

test('Layout local-to-mixed history upgrade restores gesture-start locals rather than copying accepted preview geometry', () => {
  const h = historyHarness(), before = h.records();
  h.owner.capture(h.captured);
  const first = [h.change('local', 'local', { width: 60 })];
  assert.equal(h.owner.willWrite(h.captured, first, h.metadata), true);
  h.install(first);
  const second = [h.change('document', 'parent', { width: 170 }), h.change('local', 'local', { width: 80 })];
  assert.equal(h.owner.willWrite(h.captured, second, h.metadata), true);
  h.install(second);
  assert.equal(h.history.undo.length, 1);
  const snapshot = h.history.undo[0];
  assert.equal(snapshot.historyDomain, 'inspector-layout');
  assert.deepEqual(snapshot.nodes, before.documents.map(([, record]) => record));
  assert.deepEqual(snapshot.localObjects, before.locals);
  assert.equal(h.captured.historyKind, 'mixed');
});

test('Layout cancel restores the exact owned native history cursor even after a history-cap eviction and upgrade', () => {
  const h = historyHarness({ limit: 2 });
  const first = { kind: 'old', id: 1 }, second = { kind: 'old', id: 2 }, redo = { kind: 'redo', id: 3 };
  h.history.undo = [first, second];h.history.redo = [redo];
  h.owner.capture(h.captured);
  const one = [h.change('document', 'parent', { width: 150 })];
  assert.equal(h.owner.willWrite(h.captured, one, h.metadata), true);h.install(one);
  const two = [h.change('local', 'local', { width: 80 })];
  assert.equal(h.owner.willWrite(h.captured, two, h.metadata), true);h.install(two);
  assert.equal(h.history.undo.length, 2);
  assert.equal(h.owner.rollback(h.captured), true);
  assert.deepEqual(h.history.undo, [first, second]);
  assert.equal(h.history.undo[0], first);
  assert.equal(h.history.undo[1], second);
  assert.deepEqual(h.history.redo, [redo]);
  assert.equal(h.history.redo[0], redo);
});

test('Layout history never truncates or adopts an unrelated newer native history entry', () => {
  const h = historyHarness();
  h.owner.capture(h.captured);
  const first = [h.change('document', 'parent', { width: 150 })];
  assert.equal(h.owner.willWrite(h.captured, first, h.metadata), true);h.install(first);
  const peer = { kind: 'peer-operation' };
  h.history.undo.push(peer);
  const prior = h.history.undo.slice();
  assert.equal(h.owner.willWrite(h.captured, [h.change('document', 'parent', { width: 170 })], h.metadata), false);
  assert.equal(h.owner.rollback(h.captured), false);
  assert.deepEqual(h.history.undo, prior);
  assert.equal(h.history.undo.at(-1), peer);
});

test('Layout same-value or retired history request leaves undo and redo references untouched', () => {
  const h = historyHarness(), redo = { kind: 'redo' };
  h.history.redo = [redo];h.owner.capture(h.captured);
  const undo = h.history.undo, redoList = h.history.redo;
  assert.equal(h.owner.willWrite(h.captured, [], h.metadata), false);
  assert.equal(h.owner.willWrite(h.captured, [h.change('document', 'parent', { width: 170 })], { ...h.metadata, isCurrent: () => false }), false);
  assert.equal(h.history.undo, undo);
  assert.equal(h.history.redo, redoList);
  assert.equal(h.owner.rollback(h.captured), false);
});

for (const list of ['undo', 'redo']) {
  test(`Layout first write rejects an intervening ${list} entry instead of adopting and later erasing peer history`, () => {
    const h = historyHarness();
    h.owner.capture(h.captured);
    const peer = { kind: 'peer-operation' };
    h.history[list].push(peer);
    const before = { undo: h.history.undo.slice(), redo: h.history.redo.slice() };
    assert.equal(h.owner.willWrite(h.captured, [h.change('document', 'parent', { width: 170 })], h.metadata), false);
    assert.equal(h.owner.rollback(h.captured), false);
    assert.deepEqual(h.history.undo, before.undo);
    assert.deepEqual(h.history.redo, before.redo);
    assert.equal(h.history[list].at(-1), peer);
  });
}


function captureLayout(h, key = 'local:local', { missing = '' } = {}) {
  const hierarchy = h.env.currentAutoLayoutReflowHierarchyView(h.env.createAutoLayoutReflowHierarchyModel(h.env.currentPage()));
  const selection = { entries: [hierarchy.entry(key)] };
  return captureInspectorLayoutTargets(selection, hierarchy, {
    read(owner, id) {
      const record = owner === 'document' ? h.documents.get(id) : h.state.localObjects.find(item => item.id === id);
      return id !== missing && record ? { record, version: record } : null;
    },
    layout: entry => resolveAutoLayoutSpec(entry.owner === 'local' ? h.env.inspectorNodeForLocalObject(entry.record) : entry.record),
  });
}

test('Layout capture includes actual mixed Auto Layout siblings and nested descendants before the first sample', () => {
  const h = mixedLocalLayoutHarness();
  h.documents.set('sibling-child', { id: 'sibling-child', pageId: 'page', parentId: 'sibling-a', type: 'RECTANGLE', x: 61, y: 11, width: 2, height: 2 });
  h.env.childrenById.set('sibling-a', ['sibling-child']);
  h.documents.set('unrelated', { id: 'unrelated', pageId: 'page', parentId: 'page', type: 'FRAME', x: 500, y: 0, width: 40, height: 40 });
  const targets = captureLayout(h);
  assert.deepEqual(targets.map(target => `${target.owner}:${target.id}`).sort(), [
    'document:parent', 'document:sibling-a', 'document:sibling-b', 'document:sibling-child', 'local:local',
  ]);
  for (const target of targets) {
    assert.equal(target.record, target.owner === 'document' ? h.documents.get(target.id) : h.state.localObjects[0]);
    assert.equal(target.version, target.record);
  }
  assert.equal(Object.isFrozen(targets), true);
});

test('Layout capture retains a plain ancestor identity without capturing its unrelated branches', () => {
  const h = mixedLocalLayoutHarness();
  h.documents.set('outer', { id: 'outer', pageId: 'page', parentId: 'page', type: 'FRAME', x: 0, y: 0, width: 700, height: 500 });
  h.documents.set('parent', { ...h.documents.get('parent'), parentId: 'outer' });
  h.documents.set('outside-sibling', { id: 'outside-sibling', pageId: 'page', parentId: 'outer', type: 'RECTANGLE', x: 500, y: 0, width: 10, height: 10 });
  h.env.childrenById.set('outer', ['parent', 'outside-sibling']);
  h.env.childrenById.set('page', ['outer']);
  h.env.currentPage().topLevelIds = ['outer'];
  const keys = captureLayout(h).map(target => `${target.owner}:${target.id}`);
  assert.ok(keys.includes('document:outer'));
  assert.ok(!keys.includes('document:outside-sibling'));
  assert.ok(keys.includes('document:sibling-b'));
});

test('Layout capture fails closed when the live source of an unselected reflow sibling is unavailable', () => {
  const h = mixedLocalLayoutHarness();
  assert.equal(captureLayout(h, 'local:local', { missing: 'sibling-b' }), null);
  assert.deepEqual(h.events, []);
});


for (const bindings of [undefined, [{ field: 'MAX_WIDTH', value: { aliasId: 'unrelated-variable' } }]]) {
  test(`removing a Layout constraint plans a detached record before preflight${bindings ? ' with an unrelated binding' : ''}`, () => {
    const h = documentLayoutHarness();
    const source = { ...h.env.selectedNode(), minWidth: 25, ...(bindings ? { variableBindings: bindings } : {}) };
    h.documents.set(source.id, source);
    const before = clone(source);
    const command = createInspectorLayoutRecordCommand({
      unbind: h.env.nodeWithoutLayoutVariableBindings,
      autoSizeText: (_before, next) => next,
    })({ kind: 'remove-constraint', property: 'minWidth' });
    const planned = command.mutate(source);
    assert.deepEqual(source, before, 'the actual native unbind may retain identity; planning must not delete a live source field');
    assert.notEqual(planned, source);
    assert.equal(Object.hasOwn(planned, 'minWidth'), false);
    const result = h.env.syncInspectorSelectionRecordsFast(new Map([[source.id, planned]]), new Map(), scopedLayoutOptions(h.events, false));
    assert.equal(result, false);
    assert.deepEqual(h.documents.get(source.id), before);
    assert.deepEqual(h.events, [['will-write', ['document:parent']]]);
  });
}


function installedLayoutHarness() {
  const h = historyHarness(), env = h.env;
  const identities = new WeakMap();let serial = 0, actor = 'actor-a', editable = true;
  Object.assign(h.state, { activeTool: 'move', activeMoveTool: 'move', activeToolbarMode: 'design',
    selectedLayerTreeId: 'local:local', selectedLayerTreeIds: ['local:local'], viewport: {} });
  Object.assign(env, {
    inspectorLayoutReady: true, inspectorLayoutAttached: true,
    inspectorPositionRecordVersions: new Map(), inspectorPositionRollbackDepth: 0,
    prototypePlayerSurface: false, versionHistory: { open: false },
    window: { FigmaViewerComments: { service: { getScopeEpoch: () => actor } } },
    inspectorUiValue: () => ({ tab: 'design' }), fileHeaderContextKey: () => 'document-a',
    viewerSessionAllowsMutation: () => editable,
    contextMenuIdentity(value) { if (!value || typeof value !== 'object') return '';if (!identities.has(value)) identities.set(value, ++serial);return identities.get(value); },
    currentPageMixedHierarchy: () => env.currentAutoLayoutReflowHierarchyView(env.createAutoLayoutReflowHierarchyModel(env.currentPage())),
    selectedInspectorSelectionModel() {
      const object = h.state.localObjects.find(item => item.id === h.state.activeLocalObjectId);
      const entry = { owner: 'local', key: 'local:local', sourceId: object.id, id: object.id,
        record: object, inspectorNode: env.inspectorNodeForLocalObject(object), pageId: object.pageId,
        locked: false, layerVirtual: false, movable: true };
      return { entries: [entry], rootEntries: [entry], primary: entry, isMulti: false };
    },
    resolveNodeVariablePaints: node => node,
    designInspectorFirstSectionRoute: () => 'local-primitive', isTextDesignSelection: () => false,
    isAspectRatioLocked: () => false, isFigmaNativeLineNode, resizeAffineRecordDimensions, layoutVariableFieldsForProperty,
    inspectorAutoLayoutParentNode: node => h.documents.get(node.parentId), effectiveAutoLayoutChildSizingMode,
    utils: { formatMetric: String }, variableById: new Map(), variableCollectionById: new Map(),
    variableResolvedType: () => '', designVariableDisplayName: String, designVariableLeafName: String,
    designVariableCollectionName: String, designVariableValueLabel: String, designDimensionVariableValueLabel: String,
    variables: [], variableLibraries: [],
    createInspectorRecordHistory, createInspectorLayoutPresentation, createInspectorLayoutScalarWriter,
    createInspectorLayoutTransaction, captureInspectorLayoutTargets, inspectorComponentSetSpacingEntries, inspectorLayoutCommandAllowed,
    textNodeWithInspectorMutationAutoSize: (_node, next) => next, normalizeTextAutoResizeMode: String,
    isNativeToolDocumentNode: () => false, nodeWithGeneratedRoundedRectPath: node => node,
    commitInspectorSelectionMutation: () => assert.fail('Single local Layout fixture cannot use multi-selection dispatch'),
    commitSelectedGroupResizeValue: () => assert.fail('Local rectangle cannot use document GROUP dispatch'),
    commitInspectorSelectionTranslations: () => assert.fail('Width fixture cannot use translation dispatch'),
    selectionSpacingTranslations: () => assert.fail('Width fixture cannot use spacing planning'),
    selectedGridTracks: () => assert.fail('Width fixture cannot read Grid tracks'),
    setGridTrackValue: () => assert.fail('Width fixture cannot write Grid tracks'),
    moveNodeRecord: () => assert.fail('Width fixture cannot move component variants'),
    syncNodeBranchRecordsFast: () => assert.fail('Single local Layout must use the mixed scoped sink'),
    performanceAuditBeaconEnabled: false,
    beginInspectorMutationPreview(kind, metadata) { h.events.push(['preview-begin', metadata.interactionId]);h.state.inspectorMutationPreview = { kind, interactionId: metadata.interactionId }; },
    beginInspectorMultiSelectionMutationPreview(_selection, _documents, _locals, metadata) { h.state.inspectorMultiSelectionMutationPreview = { interactionId: metadata.interactionId }; },
    endInspectorMutationPreview: () => { h.events.push(['preview-end']);h.state.inspectorMutationPreview = null; },
    scheduleInspectorMutationPreviewRelease: () => h.events.push(['preview-release']),
    scheduleInspectorMutationRefresh: () => h.events.push(['refresh']),
  });
  for (const name of ['getInspectorLayoutContext', 'readInspectorPositionSelection', 'readInspectorLayoutSelection',
    'readInspectorLayoutPresentation', 'inspectorLayoutNativeCommandAllowed', 'inspectorLayoutFieldForTarget', 'readInspectorPositionTarget',
    'captureInspectorLayout', 'applyInspectorLayoutValue', 'finishInspectorLayout', 'prepareInspectorMutationCommittedRaster',
    'nodeWithoutLayoutVariableBindings', 'nodeWithDetachedLayoutNumericValue', 'resizedNodeWithAspectLock',
    'autoLayoutNumericPropertyRequiresReflow', 'autoLayoutNumericPropertyUsesDirectReflow', 'isAutoLayoutPaddingProperty',
    'isHugSizingToken', 'isFillSizingToken', 'effectiveLayoutSizingModeForAxis', 'updateSelectedNodeInteractive']) env[name] = native(name, env);
  for (const name of ['inspectorLayoutPresentation', 'inspectorLayoutHistory', 'inspectorLayoutScalarWriter', 'inspectorLayoutTransactions']) {
    assert.ok(registrations.has(name), `Missing actual registration ${name}`);
    env[name] = Function('env', `with(env){return (${registrations.get(name)});}`)(env);
  }
  const operation = () => {
    const scope = env.getInspectorLayoutContext();
    return { ...scope, isCurrent: () => {
      const live = env.getInspectorLayoutContext();
      return live.available && live.scopeKey === scope.scopeKey && live.pageId === scope.pageId && live.selectionKey === scope.selectionKey;
    } };
  };
  const begin = () => {
    const op = operation(), token = env.inspectorLayoutTransactions.begin({ kind: 'property', property: 'width' }, 'input', op);
    assert.ok(token);return { op, token };
  };
  return { ...h, owner: env.inspectorLayoutTransactions, begin, operation,
    setActor: value => { actor = value; }, setEditable: value => { editable = value; } };
}

test('installed Layout scalar, composed history and actual mixed solver support repeated previews then complete cancel', () => {
  const h = installedLayoutHarness(), before = h.records();
  const { op, token } = h.begin();
  assert.equal(h.owner.preview(token, 60, op), true);
  assert.equal(h.owner.preview(token, 80, op), true);
  assert.equal(h.state.localObjects[0].width, 80);
  assert.equal(h.documents.get('parent').width, 170);
  assert.equal(h.history.undo.length, 1);
  assert.equal(h.history.undo[0].historyDomain, 'inspector-layout');
  assert.equal(h.env.inspectorLayoutInteractionId, token);
  assert.equal(h.owner.finish(token, 'cancel', op), true);
  assert.deepEqual(h.records(), before);
  assert.equal(h.history.undo.length, 0);
  assert.equal(h.env.inspectorLayoutInteractionId, null);
  assert.equal(h.state.inspectorMutationPreview, null);
});

test('installed Layout same-value gesture creates no preview, record write or history', () => {
  const h = installedLayoutHarness(), before = h.records();
  const { op, token } = h.begin();
  assert.equal(h.owner.preview(token, 40, op), true);
  assert.equal(h.owner.finish(token, 'commit', op), true);
  assert.deepEqual(h.records(), before);
  assert.deepEqual(h.events, []);
  assert.equal(h.history.undo.length, 0);
});

test('installed Layout release after an unselected reflow sibling replacement cannot overwrite or persist the foreign record', () => {
  const h = installedLayoutHarness();
  const { op, token } = h.begin();
  assert.equal(h.owner.preview(token, 80, op), true);
  const replacement = { ...h.documents.get('sibling-b'), width: 777 };
  h.documents.set(replacement.id, replacement);h.events.length = 0;
  assert.equal(h.owner.preview(token, 90, op), false);
  assert.equal(h.documents.get(replacement.id), replacement);
  assert.equal(h.state.localObjects[0].width, 80);
  assert.equal(h.events.some(event => ['document-write', 'local-write', 'persist'].includes(event[0])), false);
  assert.equal(h.env.inspectorLayoutInteractionId, null);
});

test('installed Layout readonly cancellation rolls back only its accepted mixed records', () => {
  const h = installedLayoutHarness(), before = h.records();
  const { op, token } = h.begin();
  assert.equal(h.owner.preview(token, 80, op), true);
  h.setEditable(false);
  assert.equal(h.owner.finish(token, 'commit', op), true);
  assert.deepEqual(h.records(), before);
  assert.equal(h.history.undo.length, 0);
});

test('installed composed boundary cancels Layout before a foreign native writer reads the selected local record', () => {
  const h = installedLayoutHarness(), before = h.records();
  const { op, token } = h.begin();
  assert.equal(h.owner.preview(token, 80, op), true);
  let read = false;
  const result = h.env.updateSelectedLocalObjectFromInspector(node => {
    read = true;
    assert.equal(node.width, 40);
    assert.deepEqual(h.records(), before);
    assert.equal(h.history.undo.length, 0);
    assert.equal(h.env.inspectorLayoutInteractionId, null);
    return node;
  });
  assert.equal(read, true);
  assert.equal(result.width, 40);
  assert.equal(h.owner.preview(token, 90, op), false);
});

test('installed Layout publication-time transition is vetoed until acknowledged mixed writes roll back', () => {
  const h = installedLayoutHarness(), before = h.records();
  const { op, token } = h.begin();
  let requested = false;
  h.env.publishContextMenu = () => {
    if (requested) return;
    requested = true;
    assert.equal(h.state.localObjects[0].width, 80, 'whole mixed batch was installed before publication');
    assert.equal(h.env.inspectorLayoutWriting, 1);
    assert.equal(h.env.cancelInspectorSessionsBeforeTransition(), false);
  };
  assert.equal(h.owner.preview(token, 80, op), false);
  assert.equal(requested, true);
  assert.deepEqual(h.records(), before);
  assert.equal(h.history.undo.length, 0);
  assert.equal(h.env.inspectorLayoutInteractionId, null);
});

test('installed Layout actor retirement cannot revive an old accepted gesture after actor ABA', () => {
  const h = installedLayoutHarness();
  const { op, token } = h.begin();
  assert.equal(h.owner.preview(token, 80, op), true);
  const accepted = h.records();h.events.length = 0;
  h.setActor('actor-b');
  assert.equal(h.owner.reconcile(), false);
  assert.deepEqual(h.records(), accepted, 'changed actor is release-only');
  assert.equal(h.events.some(event => ['document-write', 'local-write', 'persist'].includes(event[0])), false);
  h.setActor('actor-a');
  assert.equal(h.owner.preview(token, 90, op), false);
  assert.equal(h.owner.finish(token, 'cancel', op), false);
  assert.deepEqual(h.records(), accepted);
});

for (const peer of ['Position', 'Appearance']) {
test(`actual composed registration retires the prior ${peer} owner before Layout captures its originals`, () => {
  const h = installedLayoutHarness();
  const original = h.state.localObjects[0];
  h.state.localObjects = [{ ...original, width: 80 }];
  h.env[`inspector${peer}InteractionId`] = `${peer}-peer:1`;
  let cancelled = 0;
  // The peer exposes the transaction port consumed by its actual native cancel,
  // whose native geometry/terminal lifecycle is covered in the companion suite.
  h.env[`inspector${peer}Transactions`] = { cancel() {
    cancelled += 1;
    h.state.localObjects = [original];
    h.env[`inspector${peer}InteractionId`] = null;
    return true;
  } };
  h.events.length = 0;
  const { op, token } = h.begin();
  assert.equal(cancelled, 1);
  assert.equal(h.state.localObjects[0], original);
  h.events.length = 0;
  assert.equal(h.owner.preview(token, 40, op), true, 'capture uses restored width rather than the outgoing preview');
  assert.deepEqual(h.events, []);
  assert.equal(h.history.undo.length, 0);
});

test(`actual composed registration vetoes Layout capture while ${peer} is publishing`, () => {
  const h = installedLayoutHarness(), before = h.records();
  h.env[`inspector${peer}InteractionId`] = `${peer}-peer:1`;
  h.env[`inspector${peer}Writing`] = 1;
  const preview = h.state.inspectorMutationPreview = { interactionId: `${peer}-peer:1`, kind: peer.toLowerCase() };
  let requests = 0;
  h.env[`inspector${peer}Transactions`] = { cancel: () => { requests += 1;return true; } };
  const token = h.owner.begin({ kind: 'property', property: 'width' }, 'input', h.operation());
  assert.equal(token, null);
  assert.equal(requests, 1);
  assert.equal(h.state.inspectorMutationPreview, preview);
  assert.deepEqual(h.records(), before);
  assert.deepEqual(h.events, []);
});

}

function installedGridHarness() {
  const h = installedLayoutHarness(), env = h.env;
  h.state.localObjects = [];
  Object.assign(h.state, { activeLocalObjectId: null, selectedId: 'parent', selectedLayerTreeId: 'parent', selectedLayerTreeIds: ['parent'] });
  h.documents.set('parent', {
    id: 'parent', type: 'FRAME', pageId: 'page', parentId: 'page', x: 0, y: 0, width: 130, height: 130,
    layoutMode: 'GRID', gridColumnCount: 2, gridRowCount: 2,
    gridColumnTracks: [{ id: 'col-a', axis: 'column', mode: 'FIXED', value: 50, resolvedSize: 50 }, { id: 'col-b', axis: 'column', mode: 'FIXED', value: 60, resolvedSize: 60 }],
    gridRowTracks: [{ id: 'row-a', axis: 'row', mode: 'FIXED', value: 50, resolvedSize: 50 }, { id: 'row-b', axis: 'row', mode: 'FIXED', value: 60, resolvedSize: 60 }],
    layoutSizingHorizontal: 'FIXED', layoutSizingVertical: 'FIXED', gridColumnGap: 10, gridRowGap: 10,
    paddingLeft: 5, paddingRight: 5, paddingTop: 5, paddingBottom: 5,
  });
  const unexpected = () => assert.fail('Unrelated Layout command port used by Grid removal');
  Object.assign(env, {
    selectedNode: () => h.documents.get(h.state.selectedId),
    selectedInspectorSelectionModel() {
      const record = h.documents.get(h.state.selectedId);
      const entry = { owner: 'document', key: `document:${record.id}`, sourceId: record.id, id: record.id,
        record, inspectorNode: record, pageId: record.pageId, locked: false, layerVirtual: false, movable: true };
      return { entries: [entry], rootEntries: [entry], primary: entry, isMulti: false };
    },
    designInspectorFirstSectionRoute: () => 'frame',
    inspectorLayoutUi: { readUi: () => ({ panel: 'grid', paddingIndependent: false, pendingConstraint: null, menu: null }), cancelInteractions: noop },
    normalizeGridTracksForNode, updateGridTrack, addGridTrack, removeGridTrack, moveGridTrack,
    createInspectorLayoutRecordCommand, createInspectorLayoutCommandExecutor, inspectorLayoutCommandAllowed, setAutoLayoutChildSizingMode,
    enableAutoLayoutNode: unexpected, setAspectRatioLocked: unexpected, nodeWithClipContent: unexpected,
    resizeNodeToFitChildren: unexpected, setNodeLayoutSizing: unexpected, nodeWithDiscreteTextChoice: unexpected,
    nodeWithFixedAutoLayoutDistributionAxis: unexpected, autoLayoutAlignmentFromCell: unexpected,
    toggledAutoLayoutAlignmentFromCell: unexpected, nodeWithGridPickerDimensions: unexpected,
    layoutVariableBindingForProperty, resolvedVariableBindingScalar: unexpected, activeVariableModesForNode: unexpected,
    executeInspectorLayoutFlow: unexpected, createInspectorLayoutVariable: unexpected,
    documentNodeSelectableForMove: () => true, rememberTextToolTypography: noop,
    updateSelectedNode: () => assert.fail('Scoped Grid commands must use the acknowledged interactive sink, not legacy discrete mutation'),
    interactiveInspectorLayoutPreviewCache: null, documentContentRevision: 0,
    nodeMutationNeedsComponentRefresh: () => false, incrementalDeriveNodeIsSafe: () => true,
    immediateInspectorPreviewPublication: null, renderInteractiveInspectorPreviewLayer: () => true,
    syncInteractiveInspectorSourceVisibility: noop, updateInspectorPreviewChrome: noop,
    renderCanvas: noop, renderQuickToolbar: noop,
    applyNodeStyleRefs: node => node, sceneBoundsMatch: equivalent,
    reconcilePrototypeInteractionStateAfterHistoryRestore: noop, syncViewerLocationFromCurrentSelection: noop,
    initializeInspectorModules: () => ({ core: { invalidateInspector: noop } }),
    clearPaintMutationRefresh: noop, closeFillHexAutocomplete: noop, endPaintMutationPreview: noop,
  });
  env.window.FigmigEditorUI = { cancelInspectorFrameInteractions: noop };
  for (const name of [
    'selectedGridTracks', 'nodeWithGridTracks', 'nodeWithGridPickerDimensions', 'disableAutoLayoutNode', 'normalizedLayoutSizingMode', 'setNodeLayoutSizing',
    'inspectorLayoutRecordMutation', 'commitSelectedNodeMutation', 'syncSelectedNodeFast',
    'syncNodeBranchRecordsFast', 'immediateDocumentTransitionsForEntries',
    'inverseDocumentNodeChangesHistorySnapshot', 'restoreDocumentNodeChangesHistorySnapshot',
    'restoreLocalHistorySnapshot', 'undoLocalHistory', 'redoLocalHistory',
  ]) env[name] = native(name, env);
  for (const name of ['inspectorLayoutRecordCommand', 'executeInspectorLayoutCommand']) env[name] = Function('env', `with(env){return (${registrations.get(name)});}`)(env);
  h.events.length = 0;
  return { ...h, execute: command => env.executeInspectorLayoutCommand(command, h.operation()),
    persistedRecords: () => env.cloneHistoryValue([...h.documents]) };
}

test('installed sequential Grid remove and final-track disable each own one native compact Undo/Redo boundary', () => {
  const h = installedGridHarness(), original = h.persistedRecords();
  assert.equal(h.execute({ kind: 'track-remove', axis: 'row', id: 'row-a' }), true);
  assert.equal(h.documents.get('parent').gridRowTracks.length, 1);
  assert.equal(h.documents.get('parent').gridRowTracks[0].id, 'row-b');
  const afterFirst = h.persistedRecords();
  assert.equal(h.history.undo.length, 1);
  assert.equal(h.history.undo[0].kind, 'document-node-changes');
  assert.equal(h.env.inspectorLayoutInteractionId, null);
  assert.equal(h.execute({ kind: 'track-remove', axis: 'row', id: 'row-b' }), true);
  const afterFinal = h.persistedRecords();
  assert.equal(h.documents.get('parent').layoutMode, null);
  assert.equal(h.documents.get('parent').gridRowTracks, null);
  assert.equal(h.history.undo.length, 2);
  assert.ok(h.history.undo.every(entry => entry.kind === 'document-node-changes'));
  const tokens = h.history.undo.map(entry => entry.presentation.interactionId);
  assert.equal(new Set(tokens).size, 2, 'discrete controls must not reuse the previous numeric/command history owner');
  assert.equal(h.env.inspectorLayoutInteractionId, null);
  for (let repeat = 0; repeat < 2; repeat += 1) {
    assert.equal(h.env.undoLocalHistory(), true);
    assert.deepEqual(h.persistedRecords(), afterFirst);
    assert.equal(h.env.undoLocalHistory(), true);
    assert.deepEqual(h.persistedRecords(), original);
    assert.equal(h.env.redoLocalHistory(), true);
    assert.deepEqual(h.persistedRecords(), afterFirst);
    assert.equal(h.env.redoLocalHistory(), true);
    assert.deepEqual(h.persistedRecords(), afterFinal);
  }
});


test('installed Layout rejects unavailable Fill sizing through the native menu capability before capture or history', () => {
  const h = installedGridHarness(), before = h.persistedRecords();
  const command = { kind: 'sizing', axis: 'width', value: 'FILL' };
  assert.equal(h.env.readInspectorLayoutPresentation().fields.some(field => field.menu?.kind === 'sizing'), true);
  assert.equal(h.env.inspectorLayoutNativeCommandAllowed(command), false, 'a sizing trigger alone does not authorize Fill for a page-root frame');
  assert.equal(h.execute(command), false);
  assert.deepEqual(h.persistedRecords(), before);
  assert.deepEqual(h.events, []);
  assert.equal(h.history.undo.length, 0);
});

test('installed Layout accepts available Hug sizing with actual native reflow and one reversible history step', () => {
  const h = installedGridHarness(), before = h.persistedRecords();
  const command = { kind: 'sizing', axis: 'width', value: 'HUG' };
  assert.equal(h.env.inspectorLayoutNativeCommandAllowed(command), true);
  assert.equal(h.execute(command), true);
  assert.equal(h.documents.get('parent').layoutSizingHorizontal, 'HUG');
  const after = h.persistedRecords();
  assert.equal(h.history.undo.length, 1);
  assert.equal(h.history.undo[0].kind, 'document-node-changes');
  assert.equal(h.env.undoLocalHistory(), true);
  assert.deepEqual(h.persistedRecords(), before);
  assert.equal(h.env.redoLocalHistory(), true);
  assert.deepEqual(h.persistedRecords(), after);
});

function layoutRasterTerminalHarness({ current = true, foreignToken = false, reenter = false } = {}) {
  const token = 'layout:raster:1', record = { id: 'frame', type: 'FRAME', pageId: 'page', width: 160, height: 90 };
  const preview = { kind: 'position', interactionId: foreignToken ? 'newer:2' : token, nodeId: record.id };
  const excluded = { nodeId: record.id, excludeFromBase: true }, cache = { old: 'excluded-raster' }, events = [];
  const env = {
    state: { inspectorMutationPreview: preview, documentNodePreview: excluded,
      inspectorMutationPreviewMarkup: '<preview-owned-by-renderer>' },
    inspectorLayoutWriting: 0, inspectorPositionRollbackDepth: 0, inspectorLayoutInteractionId: token,
    renderDocumentMarkupCache: cache, renderSceneDocumentNodeMarkupCache: cache, embeddedSceneDocumentMarkupCache: cache,
    readInspectorPositionTarget: () => ({ record }), inspectorLayoutHistory: { rollback: () => { throw Error('Commit cannot rollback history'); } },
    syncInspectorSelectionRecordsFast(_documents, _locals, metadata) {
      events.push(['terminal-publication', metadata.phase]);
      if (reenter) env.state.inspectorMutationPreview = { ...preview, interactionId: 'newer:2' };
      return true;
    },
    persistLocalScene: () => events.push(['persist']),
    endInspectorMutationPreview: () => { throw Error('Commit must retain the painted DOM preview until canonical raster readiness'); },
    scheduleInspectorMutationPreviewRelease: () => events.push(['release-scheduled', env.state.documentNodePreview]),
    scheduleInspectorMutationRefresh(options) {
      events.push(['canonical-refresh', env.state.documentNodePreview, options]);
    },
  };
  env.prepareInspectorMutationCommittedRaster = native('prepareInspectorMutationCommittedRaster', env);
  const finish = native('finishInspectorLayout', env);
  return { env, events, excluded, preview, cache,
    finish: () => finish({ historyOwned: {}, targets: [{ owner: 'document', id: record.id }],
      selection: { primary: { owner: 'document', sourceId: record.id } } }, {
      interactionId: token, phase: 'commit', rollback: current, isCurrent: () => current,
    }),
  };
}

test('actual Layout dimension commit clears raster exclusion before canonical refresh while retaining DOM preview ownership', () => {
  const h = layoutRasterTerminalHarness();
  assert.equal(h.finish(), true);
  assert.equal(h.env.state.documentNodePreview, null, 'Canonical raster must include the committed frame and its descendants');
  assert.equal(h.env.renderDocumentMarkupCache, null);
  assert.equal(h.env.renderSceneDocumentNodeMarkupCache, null);
  assert.equal(h.env.embeddedSceneDocumentMarkupCache, null);
  assert.equal(h.env.state.inspectorMutationPreview, h.preview, 'Clearing raster exclusion does not unmount the still-painted preview');
  assert.equal(h.env.state.inspectorMutationPreviewMarkup, '<preview-owned-by-renderer>');
  assert.equal(h.events.find(event => event[0] === 'release-scheduled')[1], null);
  assert.equal(h.events.find(event => event[0] === 'canonical-refresh')[1], null);
  assert.equal(h.events.filter(event => event[0] === 'canonical-refresh').length, 1);
});

for (const options of [{ current: false }, { foreignToken: true }, { reenter: true }]) {
  test(`Layout raster terminal preserves a retired or newer preview (${JSON.stringify(options)})`, () => {
    const h = layoutRasterTerminalHarness(options);
    assert.equal(h.finish(), true);
    assert.equal(h.env.state.documentNodePreview, h.excluded);
    assert.equal(h.env.renderDocumentMarkupCache, h.cache);
    assert.equal(h.env.renderSceneDocumentNodeMarkupCache, h.cache);
    assert.equal(h.env.embeddedSceneDocumentMarkupCache, h.cache);
    assert.equal(h.env.state.inspectorMutationPreviewMarkup, '<preview-owned-by-renderer>');
  });
}

test('local spacing Auto and numeric commands reach installed record, mixed reflow, acknowledgement and history owners without variable capability', () => {
  const h = installedLayoutHarness(), env = h.env;
  h.state.localObjects = [
    env.normalizeLocalObjectRecord({ ...h.state.localObjects[0], kind: 'frame', width: 120, height: 60,
      layoutMode: 'HORIZONTAL', itemSpacing: 10, paddingLeft: 0, paddingRight: 0, paddingTop: 0, paddingBottom: 0,
      layoutSizingHorizontal: 'FIXED', layoutSizingVertical: 'FIXED', primaryAxisSizingMode: 'FIXED', counterAxisSizingMode: 'FIXED' }),
    ...['first', 'second'].map((id, index) => env.normalizeLocalObjectRecord({ id, kind: 'rectangle', pageId: 'page',
      parentId: 'local', parentOwner: 'local', x: 10 + index * 30, y: 10, width: 20, height: 20,
      sort_index: index, parentPosition: `idx:0000000${index}`, layoutSizingHorizontal: 'FIXED', layoutSizingVertical: 'FIXED', fills: [], strokes: [] })),
  ];
  env.designInspectorFirstSectionRoute = () => 'frame';
  Object.assign(env, { setAutoLayoutChildSizingMode, rememberTextToolTypography: noop });
  for (const name of ['normalizedLayoutSizingMode', 'setNodeLayoutSizing', 'nodeWithFixedAutoLayoutDistributionAxis',
    'commitSelectedNodeMutation', 'inspectorLayoutRecordMutation']) env[name] = native(name, env);
  env.inspectorLayoutRecordCommand = createInspectorLayoutRecordCommand({
    numericValue: env.nodeWithDetachedLayoutNumericValue,
    unbind: env.nodeWithoutLayoutVariableBindings,
    fixedDistribution: env.nodeWithFixedAutoLayoutDistributionAxis,
  });
  const execute = createInspectorLayoutCommandExecutor({ getContext: env.getInspectorLayoutContext,
    read: env.readInspectorLayoutPresentation, validate: env.inspectorLayoutNativeCommandAllowed,
    records: (command, operation) => env.inspectorLayoutTransactions.execute(command, operation),
    flow: () => assert.fail('spacing is not structural'), createVariable: () => assert.fail('local binding unavailable'), history: () => false });
  const field = env.readInspectorLayoutPresentation().fields.find(field => field.target.property === 'itemSpacing');
  assert.ok(field?.editable);assert.equal(field.variable, null);
  const before = h.records();
  assert.equal(execute({ kind: 'spacing', property: 'itemSpacing', value: 'AUTO' }, h.operation()), true);
  assert.equal(h.state.localObjects.find(record => record.id === 'local').primaryAxisAlignItems, 'SPACE_BETWEEN');
  assert.equal(h.history.undo.length, 1);
  assert.equal(h.state.localObjects.find(record => record.id === 'second').x - h.state.localObjects.find(record => record.id === 'first').x, 100);
  assert.equal(execute({ kind: 'spacing', property: 'itemSpacing', value: 24 }, h.operation()), true);
  const frame = h.state.localObjects.find(record => record.id === 'local');
  assert.equal(frame.itemSpacing, 24);assert.equal(frame.primaryAxisAlignItems, 'MIN');
  assert.equal(h.state.localObjects.find(record => record.id === 'second').x - h.state.localObjects.find(record => record.id === 'first').x, 44);
  assert.equal(h.history.undo.length, 2);assert.notDeepEqual(h.records(), before);
  assert.ok(h.events.some(event => event[0] === 'persist'));
  for (const command of [{ kind: 'variable', property: 'itemSpacing', id: 'unavailable' }, { kind: 'create-variable', property: 'itemSpacing' }])
    assert.equal(execute(command, h.operation()), false);
});

test('entering the first text layer’s width in a mixed selection still resizes the other layer', () => {
  const h = installedLayoutHarness();
  const entries = [80, h.state.localObjects[0].width].map((width, index) => ({
    inspectorNode: { id: String(index), type: 'TEXT', width, height: 30 },
  }));
  const mixed = h.env.inspectorLayoutPresentation.read({
    route: 'text-multi', selection: { isMulti: true, entries },
  }).fields.find(field => field.id === 'width');
  assert.equal(mixed.value, null);
  assert.equal(mixed.scrubValue, 80);
  // Feed the mixed projection to the installed writer for the narrower local layer.
  h.env.inspectorLayoutFieldForTarget = () => mixed;
  const { op, token } = h.begin();
  assert.equal(h.owner.preview(token, 80, op), true);
  assert.equal(h.state.localObjects[0].width, 80);
  assert.equal(h.owner.finish(token, 'cancel', op), true);
  assert.equal(h.state.localObjects[0].width, entries[1].inspectorNode.width);
});
