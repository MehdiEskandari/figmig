import test from 'node:test';
import assert from 'node:assert/strict';
import { createRecordPaintTestHarness } from './paint-editor-record-test-support.mjs';
import { createInspectorRecordHistory } from './inspector-record-history.js';
import { createInspectorStrokeRecordController } from './inspector-stroke-record-controller.js';
import { createInspectorStrokeRecordPlan } from './inspector-stroke-record-plan.js';
import { createInspectorStrokeLocalRecord } from './inspector-stroke-local-record.js';
import { strokePolicyHarness, strokeNative, copy } from './inspector-stroke-native-test-support.mjs';
import { createSceneHierarchyModel, createLiveSceneHierarchyView, sceneNodeKey } from './scene-hierarchy-model.js';
import { computeAutoLayoutReflow, materializeInferredHugSizingForReflow } from './auto-layout-reflow-utils.js';
import { explicitAutoLayoutMode } from './auto-layout-child-utils.js';
import { inferLegacyAutoLayoutAlignment, materializeResolvedAutoLayoutAlignment } from './auto-layout-alignment-utils.js';
import { autoLayoutParentConsumesChildMutation } from './auto-layout-advanced-utils.js';
import { createInspectorStrokeReactAdapter } from './inspector-stroke-react-adapter.js';
import { createStrokePresentationFixture } from './inspector-stroke-test-support.mjs';
import { parseInspectorNumericExpression } from './inspector-numeric-expression.js';
import { inspectorNumericArrowAdjustment } from './numeric-input-step-utils.js';
import { createInspectorStrokePaintRecordPlan } from './inspector-stroke-paint-record-plan.js';
import { createInspectorPaintSectionReactAdapter } from './inspector-paint-section-react-adapter.js';
import { createInspectorFillRowValues } from './inspector-fill-values.js';
import { createPaintEditorValues } from './paint-editor-values.js';
import { createInspectorStrokePenAdapter } from './inspector-stroke-pen-adapter.js';
import { finalizedInspectorStrokePenRecord } from './inspector-stroke-local-record.js';
import { build } from 'esbuild';

const bundle = await build({ entryPoints: [new URL('../src/features/inspector-stroke/store.ts', import.meta.url).pathname],
  bundle: true, write: false, platform: 'node', format: 'esm' });
const { createInspectorStrokeStore } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`);

/** Real complete-record kernel, native installer/history/Undo/Redo and actual
 * captured multi-record preview. Transport, raster draw and persistence remain
 * observations. This is not a mounted Stroke/browser claim. */
function harness(options = {}) {
  const h = createRecordPaintTestHarness({ ...options, collection: 'strokes' }), { env, scope } = h;
  scope.pageRevision = 1;
  for (const node of [h.documents.get('shape'), h.state.localObjects[0]]) Object.assign(node, { strokeWeight: 2.25, strokeAlign: 'CENTER',
    strokeJoin: 'MITER', custom: { ...node.custom, strokeUntouched: ['complete'] } });
  if (options.layout) {
    const page = env.currentPage();page.topLevelIds = ['parent'];
    const parent = { id: 'parent', parentId: page.id, pageId: page.id, type: 'FRAME', x: 0, y: 0, width: 270, height: 120,
      layoutMode: 'HORIZONTAL', primaryAxisSizingMode: 'AUTO', counterAxisSizingMode: 'FIXED',
      layoutSizingHorizontal: 'HUG', layoutSizingVertical: 'FIXED', primaryAxisAlignItems: 'MIN', counterAxisAlignItems: 'MIN',
      layoutStrokesIncluded: true, itemSpacing: 10, paddingLeft: 10, paddingRight: 10, paddingTop: 10, paddingBottom: 10 };
    const sibling = { id: 'unselected', parentId: parent.id, pageId: page.id, type: 'RECTANGLE', x: 230, y: 10, width: 30, height: 30,
      layoutSizingHorizontal: 'FIXED', layoutSizingVertical: 'FIXED', sort_index: 2, parentPosition: 'idx:00000002', custom: { preserved: 'unselected' } };
    h.documents.set(parent.id, parent);h.documents.set(sibling.id, sibling);env.nodes.push(parent, sibling);
    [h.documents.get('shape'), h.state.localObjects[0]].forEach((node, index) => Object.assign(node, {
      parentId: parent.id, parentOwner: 'document', x: 10 + index * 110, y: 10, width: 100, height: 80,
      layoutSizingHorizontal: 'FIXED', layoutSizingVertical: 'FIXED', sort_index: index, parentPosition: `idx:0000000${index}`,
    }));
    env.childrenById = new Map([[page.id, ['parent']], ['parent', ['shape', 'unselected']]]);
    Object.assign(env, { createSceneHierarchyModel, createLiveSceneHierarchyView, sceneNodeKey, computeAutoLayoutReflow,
      explicitAutoLayoutMode, inferLegacyAutoLayoutAlignment, materializeInferredHugSizingForReflow, materializeResolvedAutoLayoutAlignment,
      autoLayoutParentConsumesChildMutation, layerTreeSceneOrderFromPageRoots: ids => ids,
      nodeEffectivelyVisible: node => node.visible !== false });
    for (const name of ['autoLayoutInfo', 'autoLayoutVisibleChildren', 'autoLayoutReflowMode', 'stableAutoLayoutDraftForReflow',
      'createAutoLayoutReflowHierarchyModel', 'currentAutoLayoutReflowHierarchyView', 'autoLayoutReflowEntriesForDraft',
      'inspectorAutoLayoutParentNode', 'autoLayoutAncestorConsumesInspectorMutation']) env[name] = strokeNative(name, env);
    env.currentPageMixedHierarchy = () => env.currentAutoLayoutReflowHierarchyView(env.createAutoLayoutReflowHierarchyModel(page));
    // Normalize authored fixture geometry with the same solver before capture;
    // otherwise removing a stroke from an already stroke-excluded box is a
    // geometric no-op and cannot prove the reflow contract.
    const initial = env.autoLayoutReflowEntriesForDraft(h.documents.get('shape'), { rootOwner: 'document', rootId: 'shape', includeAncestors: true });
    for (const entry of initial) {
      if (entry.owner === 'document') env.syncNodeRecord(entry.nodeId, entry.node);
      else h.state.localObjects = h.state.localObjects.map(record => record.id === entry.localObjectId ? entry.object : record);
    }
  }
  const policy = strokePolicyHarness({ currentPage: env.currentPage,
    strokeAncestorConsumes: options.layout ? env.autoLayoutAncestorConsumesInspectorMutation : () => false });
  const locals = createInspectorStrokeLocalRecord({ projectLocal: env.inspectorNodeForLocalObject,
    normalizeLocal: env.normalizeLocalObjectRecord, convertLocal: env.localObjectFromInspectorDraft });
  const project = (owner, record) => owner === 'local' ? locals.read(record) : record;
  const records = createInspectorStrokeRecordPlan({ readTarget: env.readInspectorPositionTarget, projectTarget: project,
    cloneRecord: (_owner, record) => copy(record), getHierarchy: env.currentPageMixedHierarchy,
    layout: entry => env.autoLayoutInfo(entry.record), localRecords: locals,
    dependencyLease() { const page = env.currentPage();return { isCurrent: () => env.currentPage() === page }; },
    reflow: options.layout ? env.autoLayoutReflowEntriesForDraft : () => assert.fail('non-layout Stroke fixture must not reflow'),
    stableDraft: options.layout ? env.stableAutoLayoutDraftForReflow : (_before, after) => after });
  const history = createInspectorRecordHistory({ ...h.native.history,
    pushFull: (label, metadata) => env.pushLocalHistorySnapshot(label, { ...metadata, historyDomain: 'inspector-stroke' }),
    createFull: label => env.createLocalHistorySnapshot(label, { historyDomain: 'inspector-stroke' }) });
  const calls = { finishes: [], releases: [], persists: [], reports: [] }, faults = {};
  let controller, writing = false;
  const currentContext = () => ({ ...scope, scopeKey: JSON.stringify([scope.scopeKey, scope.actorKey, scope.generation, scope.permissionEpoch]) });
  const operation = () => { const start = currentContext();return { ...start, isCurrent: () => {
    const now = currentContext();return now.available && now.scopeKey === start.scopeKey && now.pageId === start.pageId
      && now.pageRevision === start.pageRevision && now.selectionKey === start.selectionKey;
  } }; };
  const nativePorts = {
    getContext: currentContext, readTarget: env.readInspectorPositionTarget, projectTarget: project,
    commands: policy.commands, records, history,
    canEdit: captured => scope.editable && captured.selected.every(target => !env.readInspectorPositionTarget(target.owner, target.id)?.record?.locked),
    beforeCapture: () => env.inspectorSessions.beforeMutation(),
    preparePlan: env.prepareInspectorRecordPlan,
    installPlan(plan, metadata) { writing = true;try { return env.installInspectorRecordPlan(plan, metadata); } finally { writing = false; } },
    publishPlan: env.publishInspectorRecordPlan,
    beginPreview(captured, metadata) {
      const docs = new Map(captured.targets.filter(row => row.owner === 'document').map(row => [row.id, row.record]));
      const locals = new Map(captured.targets.filter(row => row.owner === 'local').map(row => [row.id, row.record]));
      const preview = env.beginInspectorMultiSelectionMutationPreview(captured.selection, docs, locals, metadata);
      faults.begin?.();return !!preview && metadata.isCurrent();
    },
    present(_capture, plan, metadata) { faults.present?.(plan, metadata);return h.native.present(plan, metadata); },
    finish(_capture, metadata) { calls.finishes.push(metadata);if (faults.finish) return faults.finish(metadata);return metadata.isCurrent(); },
    persist(_capture, metadata) { calls.persists.push(metadata);env.persistLocalScene();return metadata.isCurrent(); },
    release(_capture, metadata) {
      calls.releases.push(metadata);
      if (h.state.inspectorMultiSelectionMutationPreview?.interactionId === metadata.interactionId) h.state.inspectorMultiSelectionMutationPreview = null;
    },
    report: error => calls.reports.push(error),
  };
  controller = createInspectorStrokeRecordController(nativePorts);
  env.inspectorSessions.register('stroke-fixture', { interactionId: controller.interaction, writing: () => writing,
    requestCancel: controller.cancel, cancel: () => { controller.cancel();return !controller.interaction(); } });
  const begin = (field = 'strokeWeight', kind = 'input', op = operation()) => ({
    token: controller.begin(env.selectedInspectorSelectionModel(), field, kind, op), op,
  });
  return { ...h, controller, calls, faults, operation, begin, recordsPlanner: records, commands: policy.commands, nativePorts };
}

for (const [name, options] of [['document', {}], ['local', { local: true }], ['mixed', { mixed: true }]]) {
  test(`${name} two Stroke previews share one native history entry with complete Undo/Redo and truthful commit`, () => {
    const h = harness(options), before = h.records(), { token, op } = h.begin();assert.ok(token);
    assert.equal(h.controller.preview(token, 4.125, op), true);assert.equal(h.controller.preview(token, 7.5, op), true);
    assert.equal(h.count(), 1);const after = h.records();
    for (const entry of h.env.selectedInspectorSelectionModel().entries) assert.equal(entry.record.strokeWeight, 7.5);
    assert.deepEqual(h.controller.finish(token, 'commit', op), { status: 'committed', accepted: true, wrote: true });
    assert.equal(h.calls.persists.length, 1);assert.equal(h.controller.interaction(), null);
    for (let index = 0; index < 2; index++) {
      assert.equal(h.env.undoLocalHistory(), true);assert.deepEqual(h.records(), before);
      assert.equal(h.env.redoLocalHistory(), true);assert.deepEqual(h.records(), after);
    }
    assert.equal(h.calls.reports.length, 0);
  });
}

test('mixed Cancel restores complete native source records and exact pre-gesture undo/redo cursor', () => {
  const h = harness({ mixed: true }), before = h.records();
  const older = { nativeExisting: true }, redo = { nativeRedo: true };
  h.localHistory.undo.push(older);h.localHistory.redo.push(redo);
  const { token, op } = h.begin();assert.ok(token);assert.equal(h.controller.preview(token, 9, op), true);
  assert.deepEqual(h.controller.finish(token, 'cancel', op), { status: 'cancelled', accepted: true, wrote: true });
  assert.deepEqual(h.records(), before);assert.deepEqual(h.localHistory.undo, [older]);assert.deepEqual(h.localHistory.redo, [redo]);
  assert.equal(h.state.inspectorMultiSelectionMutationPreview, null);assert.equal(h.calls.persists.length, 1);
});

test('same-value/no-write release is unchanged and never invents history or committed acknowledgement', () => {
  const h = harness({ mixed: true }), before = h.records(), { token, op } = h.begin();
  assert.equal(h.controller.preview(token, 2.25, op), true);assert.equal(h.count(), 0);
  assert.deepEqual(h.controller.finish(token, 'commit', op), { status: 'unchanged', accepted: false, wrote: false });
  assert.equal(h.calls.persists.length, 0);assert.deepEqual(h.records(), before);assert.equal(h.controller.interaction(), null);
});

test('discrete settings each own separate native history boundaries and complete record rollback', () => {
  const h = harness({ mixed: true }), before = h.records();
  assert.equal(h.controller.execute(h.env.selectedInspectorSelectionModel(), { kind: 'choice', id: 'set-stroke-join', value: 'ROUND' }, h.operation()), true);
  const joined = h.records();
  assert.equal(h.controller.execute(h.env.selectedInspectorSelectionModel(), { kind: 'choice', id: 'set-stroke-type', value: 'DYNAMIC' }, h.operation()), true);
  assert.equal(h.count(), 2);const after = h.records();
  assert.equal(h.env.undoLocalHistory(), true);assert.deepEqual(h.records(), joined);
  assert.equal(h.env.undoLocalHistory(), true);assert.deepEqual(h.records(), before);
  assert.equal(h.env.redoLocalHistory(), true);assert.equal(h.env.redoLocalHistory(), true);assert.deepEqual(h.records(), after);
});

test('native terminal false/throw rolls back own previews and never reports a committed release', () => {
  for (const throws of [false, true]) {
    const h = harness({ mixed: true }), before = h.records(), { token, op } = h.begin();
    assert.equal(h.controller.preview(token, 8, op), true);
    h.faults.finish = metadata => { if (metadata.phase === 'cancel') return true;if (throws) throw new Error('terminal');return false; };
    const result = h.controller.finish(token, 'commit', op);
    assert.equal(result.accepted, false);assert.equal(result.status, 'rejected');assert.equal(h.controller.interaction(), null);
    assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);assert.equal(h.state.inspectorMultiSelectionMutationPreview, null);
    assert.equal(h.calls.reports.length, Number(throws));
  }
});

test('foreign replacement retires release-only and never rewinds another history entry or preview owner', () => {
  const h = harness({ mixed: true }), { token, op } = h.begin();assert.equal(h.controller.preview(token, 8, op), true);
  const foreign = { ...h.documents.get('shape'), strokeWeight: 33 };h.env.syncNodeRecord('shape', foreign);
  h.localHistory.undo.push({ foreign: true });h.state.inspectorMultiSelectionMutationPreview = { interactionId: 'newer' };
  assert.equal(h.controller.preview(token, 9, op), false);
  assert.equal(h.controller.result(token).status, 'released');assert.equal(h.controller.interaction(), null);
  assert.equal(h.documents.get('shape'), foreign);assert.equal(h.count(), 2);
  assert.equal(h.state.inspectorMultiSelectionMutationPreview.interactionId, 'newer');assert.equal(h.calls.persists.length, 0);
});

test('page revision and actor ABA retire even an untouched lease; readonly permits only owned rollback', () => {
  for (const key of ['pageRevision', 'generation']) {
    const h = harness(), { token, op } = h.begin();h.scope[key]++;
    const result = h.controller.finish(token, 'commit', op);
    assert.equal(result.status, 'released');assert.equal(result.accepted, false);assert.equal(h.controller.interaction(), null);
  }
  const h = harness({ mixed: true }), before = h.records(), { token, op } = h.begin();
  assert.equal(h.controller.preview(token, 8, op), true);h.scope.editable = false;
  assert.equal(h.controller.reconcile(), false);assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);
  assert.equal(h.controller.result(token).status, 'cancelled');
});

test('publication reentry cannot finish a half-installed batch or publish a later stale terminal', () => {
  const h = harness({ mixed: true }), before = h.records(), { token, op } = h.begin();
  h.faults.present = (_plan, metadata) => { if (metadata.phase !== 'cancel') h.controller.finish(token, 'cancel', op); };
  assert.equal(h.controller.preview(token, 10, op), false);
  assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);assert.equal(h.controller.result(token).status, 'cancelled');
  assert.equal(h.controller.interaction(), null);
});

test('exceptions in native preparation/publication retire only their exact preview', () => {
  for (const boundary of ['begin', 'present']) {
    const h = harness({ mixed: true }), before = h.records(), { token, op } = h.begin();
    let fired = false;h.faults[boundary] = () => { if (!fired) { fired = true;throw new Error(boundary); } };
    assert.equal(h.controller.preview(token, 10, op), false);
    assert.equal(h.controller.interaction(), null);assert.equal(h.state.inspectorMultiSelectionMutationPreview, null);
    assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);assert.equal(h.calls.reports.length, 1);
  }
});

test('included Stroke weight captures and installs actual mixed ancestor/sibling reflow as one complete history action', () => {
  const h = harness({ mixed: true, layout: true }), before = h.records(), selection = h.env.selectedInspectorSelectionModel();
  const mutation = h.commands.numeric('strokeWeight', 12, { nodes: selection.entries.map(entry => entry.inspectorNode) });
  assert.equal(mutation.reflow, true);
  const captured = h.recordsPlanner.capture(selection, mutation, { isCurrent: () => true });
  assert.deepEqual(captured.targets.map(row => row.key).sort(), ['document:parent', 'document:shape', 'document:unselected', 'local:local']);
  const { token, op } = h.begin();assert.ok(token);assert.equal(h.controller.preview(token, 12, op), true);
  assert.equal(h.count(), 1);assert.equal(h.documents.get('shape').strokeWeight, 12);assert.equal(h.state.localObjects[0].strokeWeight, 12);
  assert.ok(h.documents.get('parent').width > 270);assert.ok(h.documents.get('unselected').x > 230);
  assert.ok(h.state.localObjects[0].x > 120, 'local neighbor receives the native solver geometry');
  assert.equal(h.controller.finish(token, 'commit', op).accepted, true);const after = h.records();
  assert.equal(h.env.undoLocalHistory(), true);assert.deepEqual(h.records(), before);
  assert.equal(h.env.redoLocalHistory(), true);assert.deepEqual(h.records(), after);
});

for (const [name, command, widthDelta] of [
  ['Outside alignment', { kind: 'choice', id: 'set-stroke-align', value: 'OUTSIDE' }, 4.5],
  ['Top-only side preset', { kind: 'choice', id: 'set-stroke-sides', value: 'TOP' }, -4.5],
]) {
  test(`included mixed Stroke ${name} reflows the real complete parent/sibling closure in one native history action`, () => {
    const h = harness({ mixed: true, layout: true }), before = h.records();
    const parentWidth = h.documents.get('parent').width, siblingX = h.documents.get('unselected').x;
    const siblingStroke = copy(h.documents.get('unselected').strokes);
    assert.equal(h.controller.execute(h.env.selectedInspectorSelectionModel(), command, h.operation()), true);
    assert.equal(h.count(), 1);assert.equal(h.documents.get('parent').width, parentWidth + widthDelta);
    assert.equal(h.documents.get('unselected').x, siblingX + widthDelta);
    assert.deepEqual(h.documents.get('unselected').strokes, siblingStroke);
    for (const node of [h.documents.get('shape'), h.state.localObjects[0]]) {
      if (command.id === 'set-stroke-align') assert.equal(node.strokeAlign, 'OUTSIDE');
      else { assert.equal(node.strokeTopWeight, 2.25);assert.equal(node.strokeRightWeight, 0);assert.equal(node.strokeSideMode, 'TOP'); }
    }
    const after = h.records();assert.equal(h.env.undoLocalHistory(), true);assert.deepEqual(h.records(), before);
    assert.equal(h.env.redoLocalHistory(), true);assert.deepEqual(h.records(), after);
    assert.equal(h.calls.reports.length, 0);
  });
}

test('included mixed individual Right weight previews the whole closure and cancellation restores its history cursor', () => {
  const h = harness({ mixed: true, layout: true }), before = h.records();
  const parentWidth = h.documents.get('parent').width, siblingX = h.documents.get('unselected').x;
  const { token, op } = h.begin('strokeRightWeight');assert.ok(token);
  assert.equal(h.controller.preview(token, 9, op), true);assert.equal(h.count(), 1);
  assert.equal(h.documents.get('parent').width, parentWidth + 6.75);
  assert.equal(h.documents.get('unselected').x, siblingX + 6.75);
  assert.equal(h.state.localObjects[0].strokeRightWeight, 9);
  assert.deepEqual(h.controller.finish(token, 'cancel', op), { status: 'cancelled', accepted: true, wrote: true });
  assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);assert.equal(h.calls.reports.length, 0);
});

test('included decoded horizontal Line round endpoints reflow real sibling occupancy and retain separate complete history actions', () => {
  const h = harness({ layout: true });
  h.env.syncNodeRecord('shape', { ...h.documents.get('shape'), type: 'LINE', kind: 'LINE',
    height: 0, localWidth: 100, localHeight: 0,
    strokeCap: 'NONE', strokeStartCap: 'NONE', strokeEndCap: 'NONE' });
  const normalized = h.env.autoLayoutReflowEntriesForDraft(h.documents.get('shape'), {
    rootOwner: 'document', rootId: 'shape', includeAncestors: true,
  });
  for (const entry of normalized) {
    if (entry.owner === 'document') h.env.syncNodeRecord(entry.nodeId, entry.node);
    else h.state.localObjects = h.state.localObjects.map(node => node.id === entry.localObjectId ? entry.object : node);
  }
  const before = h.records(), width = h.documents.get('parent').width, siblingX = h.documents.get('unselected').x;
  const apply = id => h.controller.execute(h.env.selectedInspectorSelectionModel(), { kind: 'choice', id, value: 'ROUND' }, h.operation());
  assert.equal(apply('set-stroke-start-cap'), true);const first = h.records();assert.equal(h.count(), 1);
  assert.equal(h.documents.get('parent').width, width);
  assert.equal(apply('set-stroke-end-cap'), true);assert.equal(h.count(), 2);
  assert.equal(h.documents.get('parent').width, width + 2.25);
  assert.equal(h.documents.get('unselected').x, siblingX + 2.25);
  assert.equal(h.documents.get('shape').strokeCap, 'ROUND');
  const after = h.records();
  assert.equal(h.env.undoLocalHistory(), true);assert.deepEqual(h.records(), first);
  assert.equal(h.env.undoLocalHistory(), true);assert.deepEqual(h.records(), before);
  assert.equal(h.env.redoLocalHistory(), true);assert.deepEqual(h.records(), first);
  assert.equal(h.env.redoLocalHistory(), true);assert.deepEqual(h.records(), after);
  assert.equal(h.calls.reports.length, 0);
});

test('captured unselected sibling replacement rejects reflow before any selected record/history mutation', () => {
  const h = harness({ mixed: true, layout: true }), { token, op } = h.begin();assert.ok(token);
  h.env.syncNodeRecord('unselected', { ...h.documents.get('unselected'), name: 'foreign' });const before = h.records();
  assert.equal(h.controller.preview(token, 12, op), false);assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);
  assert.equal(h.controller.result(token).status, 'released');
});

test('active Pen, missing/duplicate selected records and foreign hierarchy edges reject capture without preparing a preview', () => {
  const h = harness({ mixed: true, layout: true }), selection = h.env.selectedInspectorSelectionModel(), op = h.operation();
  assert.equal(h.controller.begin(selection, 'strokeWeight', 'input', op, { activePen: true }), null);
  const mutation = h.commands.numeric('strokeWeight', 12, { nodes: selection.entries.map(entry => entry.inspectorNode) });
  assert.equal(h.recordsPlanner.capture({ ...selection, entries: [...selection.entries, selection.entries[0]] }, mutation, { isCurrent: () => true }), null);
  h.documents.delete('shape');
  assert.equal(h.recordsPlanner.capture(selection, mutation, { isCurrent: () => true }), null);
  assert.equal(h.count(), 0);assert.equal(h.state.inspectorMultiSelectionMutationPreview, null);
});

function mountedProtocol(options = {}) {
  const h = options.pen ? penFinalizationFixture() : harness(options), fixture = createStrokePresentationFixture(), { env, recordsPlanner, commands } = h;
  let captures = 0;
  const adapter = (options.pen ? createInspectorStrokePenAdapter : createInspectorStrokeReactAdapter)({ ...h.nativePorts,
    getDraft: () => h.state.draftObject,
    captureSection() {
      captures++;const selection = env.selectedInspectorSelectionModel();
      return { ...recordsPlanner.capture(selection, commands.numeric('strokeWeight', 0, { nodes: selection.entries.map(entry => entry.inspectorNode) }),
        { isCurrent: () => true }), selection };
    },
    project(selection, ui) {
      const entries = selection.entries.map(entry => ({ ...entry, inspectorNode: h.nativePorts.projectTarget(entry.owner, entry.record) }));
      const node = selection.isMulti ? env.buildMixedInspectorSelectionAggregate(entries) : entries[0].inspectorNode;
      return fixture.presenter.read({ active: true, node, editable: h.scope.editable, activePenDraftEndpoint: options.pen === true }, ui);
    },
    parse(field, value) {
      if (field.startsWith('stroke')) { const parsed = parseInspectorNumericExpression(value);return { valid: parsed !== null, value: parsed === null ? null : Math.max(0, parsed) }; }
      return { valid: !!commands.field(field, String(value)), value: String(value) };
    },
    stepValue(field, value, direction, modifiers) {
      const parsed = parseInspectorNumericExpression(String(value).replace(/[%°]$/, ''));
      if (parsed === null) return null;
      const adjustment = inspectorNumericArrowAdjustment({ key: direction < 0 ? 'ArrowDown' : 'ArrowUp', shiftKey: modifiers.shift, altKey: modifiers.alt }, { property: field });
      return adjustment ? parsed + adjustment.delta : null;
    },
    format: (_field, value) => String(value),
  });
  const store = createInspectorStrokeStore({ report: error => { throw error; } });store.getState().connect(adapter);
  return { ...h, adapter, store, get: store.getState, captures: () => captures };
}

test('real typed Stroke store + captured adapter commit expression, adopt own records and retain one section lease', () => {
  const h = mountedProtocol({ mixed: true }), before = h.records(), token = h.get().sectionToken;assert.ok(token);
  const edit = h.get().begin(token, 'strokeWeight');assert.ok(edit);
  assert.equal(h.get().input(token, edit, '3+4.5'), true);
  assert.deepEqual(h.records(), before, 'native weight text entry is deferred until terminal');
  assert.equal(h.get().finish(token, edit, 'enter').accepted, true);
  assert.equal(h.get().sectionToken, token);assert.equal(h.get().snapshot.fields[0].value, 7.5);
  assert.equal(h.captures(), 1);assert.equal(h.count(), 1);
  const after = h.records();assert.equal(h.env.undoLocalHistory(), true);assert.deepEqual(h.records(), before);
  assert.equal(h.env.redoLocalHistory(), true);assert.deepEqual(h.records(), after);
});

test('real typed settings reject invalid/IME writes, arrows use native step and Escape restores full records', () => {
  const h = mountedProtocol(), token = h.get().sectionToken, before = h.records(), edit = h.get().begin(token, 'strokeWeight');
  h.get().input(token, edit, '未', true);assert.equal(h.count(), 0);
  h.get().input(token, edit, 'invalid');assert.equal(h.get().edit.valid, false);assert.equal(h.count(), 0);
  h.get().input(token, edit, '3');assert.equal(h.get().step(token, edit, 1, { shift: true, alt: false }), true);
  assert.equal(h.documents.get('shape').strokeWeight, 13);assert.equal(h.count(), 1);
  assert.equal(h.get().finish(token, edit, 'escape').accepted, true);assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);
});

test('adapter rejects forged choice capability and source replacement without recapturing the stale action', () => {
  const h = mountedProtocol(), token = h.get().sectionToken;
  assert.equal(h.get().command(token, { kind: 'choice', id: 'set-stroke-end-cap', value: 'ROUND' }), false);
  const edit = h.get().begin(token, 'strokeWeight'), foreign = { ...h.documents.get('shape'), strokeWeight: 45 };
  h.env.syncNodeRecord('shape', foreign);
  assert.equal(h.get().input(token, edit, '90'), false);assert.equal(h.documents.get('shape'), foreign);assert.equal(h.count(), 0);
  assert.equal(h.adapter.isCurrent(token), false);
});

test('adapter owned mixed reflow acknowledges changed parents and all siblings before typed publication', () => {
  const h = mountedProtocol({ mixed: true, layout: true }), token = h.get().sectionToken, before = h.records();assert.ok(token);
  const edit = h.get().begin(token, 'strokeWeight');h.get().input(token, edit, '12');
  const completion = h.get().finish(token, edit, 'enter');assert.equal(completion?.accepted, true);
  assert.equal(h.get().sectionToken, token);assert.ok(h.documents.get('parent').width > 270);assert.equal(h.captures(), 1);
  assert.equal(h.env.undoLocalHistory(), true);assert.deepEqual(h.records(), before);
});

function collectionFixture(options = {}) {
  const h = harness(options), { env } = h, selection = env.selectedInspectorSelectionModel();
  const mutation = h.commands.numeric('strokeWeight', 0, { nodes: selection.entries.map(entry => entry.inspectorNode) });
  const closure = h.recordsPlanner.capture(selection, mutation, { isCurrent: () => true });
  const snapshot = { context: h.scope, sources: closure.targets.map(target => h.native.readSource(target.owner, target.id, h.scope)), slots: [] };
  const targets = selection.entries.map(entry => ({ owner: entry.owner, id: entry.sourceId }));
  const planner = createInspectorStrokePaintRecordPlan({ ...h.native, projectTarget: h.nativePorts.projectTarget,
    records: h.recordsPlanner, canEdit: () => true, primary: () => ({ owner: selection.primary.owner, id: selection.primary.sourceId }),
    readPaintCollection: (node, collection) => copy(node[collection] || []),
    reorderArray: strokeNative('reorderArray', env),
    strokeAncestorConsumes: options.layout ? env.autoLayoutAncestorConsumesInspectorMutation : () => false });
  return { ...h, snapshot, targets, plan: command => planner(snapshot, command, { targets, isCurrent: () => true }), planner };
}

test('locked Stroke may capture its complete inspection closure without authorizing a record plan', () => {
  const h = harness({ mixed: true, layout: true });h.documents.get('shape').locked = true;
  const selection = h.env.selectedInspectorSelectionModel(), mutation = h.commands.numeric('strokeWeight', 12, {
    nodes: selection.entries.map(entry => h.nativePorts.projectTarget(entry.owner, entry.record)),
  });
  const before = h.records();
  assert.equal(h.recordsPlanner.capture(selection, mutation, { isCurrent: () => true }), null);
  const inspection = h.recordsPlanner.capture(selection, mutation, { isCurrent: () => true, inspectOnly: true });
  assert.ok(inspection);assert.ok(inspection.targets.some(target => target.id === 'unselected'));
  assert.equal(h.recordsPlanner.plan(inspection, mutation, { isCurrent: () => true }), null);
  assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);
});

test('Stroke collection first Add differs from Fill: black appended paint, minimum weight and actual included-stroke ancestor closure', () => {
  const h = harness({ mixed: true, layout: true });
  // Build the captured closure after authored empty stacks, as the actual
  // section entrance does; do not mutate or rewrite a captured Fill descriptor.
  h.documents.get('shape').strokes = [];h.state.localObjects[0].strokes = [];
  h.documents.get('shape').strokeWeight = 0;h.state.localObjects[0].strokeWeight = 0;
  const selection = h.env.selectedInspectorSelectionModel(), mutation = h.commands.numeric('strokeWeight', 0, { nodes: selection.entries.map(entry => entry.inspectorNode) });
  const closure = h.recordsPlanner.capture(selection, mutation, { isCurrent: () => true });
  const snapshot = { context: h.scope, sources: closure.targets.map(target => h.native.readSource(target.owner, target.id, h.scope)), slots: [] };
  const planner = createInspectorStrokePaintRecordPlan({ ...h.native, projectTarget: h.nativePorts.projectTarget,
    records: h.recordsPlanner, canEdit: () => true, primary: () => ({ owner: 'document', id: 'shape' }),
    readPaintCollection: (node, collection) => copy(node[collection] || []), reorderArray: strokeNative('reorderArray', h.env),
    strokeAncestorConsumes: h.env.autoLayoutAncestorConsumesInspectorMutation });
  const before = h.records();
  const plan = planner(snapshot, { kind: 'add', collection: 'strokes', mode: 'append' }, {
    targets: selection.entries.map(entry => ({ owner: entry.owner, id: entry.sourceId })), isCurrent: () => true });
  assert.ok(plan);
  for (const record of [plan.documentRecords.get('shape'), plan.localRecords.get('local')]) {
    assert.equal(record.strokes[0].color, 'rgba(0,0,0,1)');assert.equal(record.strokeWeight, 1);
  }
  assert.ok(plan.documentRecords.has('parent'));assert.ok(plan.documentRecords.has('unselected'));
  assert.deepEqual(h.records(), before, 'the complete native solver plan is pure before install');
});

test('Stroke collection removal/toggle reflows, reorder preserves identities, and a missing captured sibling rejects the entire plan', () => {
  const h = collectionFixture({ mixed: true, layout: true }), before = h.records();
  for (const kind of ['remove', 'toggle-visibility']) {
    const result = h.plan({ kind, target: { collection: 'strokes', sourceIndex: 0 } });assert.ok(result);
    assert.ok(result.documentRecords.has('parent'));assert.ok(result.documentRecords.has('unselected'));
    assert.equal(result.localRecords.get('local').strokes.length, kind === 'remove' ? 0 : 1);
  }
  const unchanged = h.plan({ kind: 'reorder', target: { collection: 'strokes', sourceIndex: 0 }, toSourceIndex: 0 });
  assert.equal(unchanged.changed, false);assert.equal(unchanged.documentRecords.get('shape'), h.documents.get('shape'));
  assert.deepEqual(h.records(), before);
  const incomplete = { ...h.snapshot, sources: h.snapshot.sources.filter(source => source.id !== 'unselected') };
  assert.equal(h.planner(incomplete, { kind: 'remove', target: { collection: 'strokes', sourceIndex: 0 } }, { targets: h.targets, isCurrent: () => true }), null);
  assert.equal(h.plan({ kind: 'add', collection: 'fills', mode: 'append' }), null);
  assert.equal(h.plan({ kind: 'add', collection: 'strokes', mode: 'replace' }), null);
});

function penFinalizationFixture({ resumed = false } = {}) {
  const h = harness({ local: true }), { env, state } = h;
  const points = [{ x: 20, y: 30, mirrorMode: 'NONE', custom: 'anchor' },
    { x: 120, y: 90, controlIn: { x: 100, y: 70, custom: 'handle' } }];
  const object = env.normalizeLocalObjectRecord({ ...state.localObjects[0], kind: 'pen', drawTool: 'pen', points,
    closed: false, strokeStartCap: 'NONE', strokeEndCap: 'NONE', strokeCap: 'NONE' });
  state.localObjects = [object];
  state.activeTool = 'pen';
  state.draftObject = { tool: 'pen', pageId: object.pageId, localObjectId: object.id, points: copy(points),
    strokeWeight: object.strokeWeight, strokePaint: copy(object.strokes[0]), interactionId: 'pen-creation',
    provisionalCreated: !resumed, ...(resumed ? { resumedObjectId: object.id, resumedDirty: true } : {}) };
  Object.assign(env, { canvasMathHost: () => null, penDraftAudit: { finalizes: 0 },
    finalizedInspectorStrokePenRecord,
    bestLocalObjectParentIdForRect: () => object.parentId,
    drawToolStrokeWeight: () => 2.25, activeDrawPaint: () => object.strokes[0],
    normalizeDrawPaintForTool: paint => copy(paint),
    DEFAULT_DRAW_BRUSH_PRESET_ID: 'heist', DEFAULT_DRAW_PENCIL_PRESET_ID: 'pencil',
    DRAW_BRUSH_PRESETS: [], DRAW_BRUSH_PRESET_BY_ID: new Map(),
    focusLocalObjectSelection: () => {}, syncDraftObjectDom: () => true,
    flashToolHint: () => {}, documentRecordsEquivalent: (a, b) => JSON.stringify(a) === JSON.stringify(b) });
  for (const name of ['commitPathPoints', 'pathBoundsForPoints', 'localStrokePaintForDraw', 'syncLocalObjectBranchRecordsFast',
    'buildLocalObjectFromDraft', 'syncProvisionalPenObject', 'finalizePenDraft']) env[name] = strokeNative(name, env);
  return h;
}

function strokeRowsFixture(options = {}) {
  const h = harness(options), { env } = h;
  if (options.empty) for (const record of [h.documents.get('shape'), h.state.localObjects[0]]) {
    record.strokes = [];record.strokeWeight = 0;
  }
  if (options.two) for (const record of [h.documents.get('shape'), h.state.localObjects[0]])
    record.strokes = [{ type: 'SOLID', color: '#123456', opacity: .6, visible: true },
      { type: 'SOLID', color: '#abcdef', opacity: .9, visible: true }];
  const { presenter } = createStrokePresentationFixture();
  for (const name of ['normalizedDesignHexInputValue', 'paintKindLabel']) env[name] = strokeNative(name, env);
  env.parseInspectorNumericValue = parseInspectorNumericExpression;
  const rowValues = createInspectorFillRowValues({ ...env, inspectorNumericArrowAdjustment, paintValues: createPaintEditorValues(env) });
  let selectionReads = 0, publications = 0, sectionSelection;
  const ports = { ...h.native, getContext: () => h.scope, rowValues, cloneRecord: (_owner, record) => copy(record),
    captureSelection() { selectionReads++;return sectionSelection = env.selectedInspectorSelectionModel(); },
    resolveSection(selection, context) {
      const mutation = h.commands.numeric('strokeWeight', 0, { nodes: selection.entries.map(entry => entry.inspectorNode) });
      const closure = h.recordsPlanner.capture(selection, mutation, { isCurrent: () => true });
      return closure && { sources: closure.targets.map(target => h.native.readSource(target.owner, target.id, context)),
        guard: closure.dependency.isCurrent };
    },
    canUse: (_snapshot, intent, context) => intent === 'inspect' || context.editable,
    canEdit: source => h.scope.editable && !source.record.locked,
    project(snapshot, ui, selection) {
      const nodes = selection.entries.map(entry => h.nativePorts.projectTarget(entry.owner, entry.record));
      const node = nodes.length === 1 ? nodes[0] : env.buildMixedInspectorSelectionAggregate(nodes);
      const view = presenter.read({ active: true, node, editable: snapshot.context.editable }, ui);
      return { ...view, kind: view.rows.length ? 'rows' : 'empty',
        header: view.header && { ...view.header, addMode: 'append', libraryOpen: false },
        style: null, exportVisibility: null, replacementText: '' };
    },
    autocomplete: (_snapshot, _target, raw) => ({ formatted: { label: raw, color: '#123456' }, variables: [] }),
    capturePicker: () => assert.fail('this route test does not open a picker'), releasePicker: () => {},
    publishUi() { publications++; },
  };
  ports.planCollection = createInspectorStrokePaintRecordPlan({ ...ports, projectTarget: h.nativePorts.projectTarget,
    records: h.recordsPlanner, primary: () => ({ owner: sectionSelection.primary.owner, id: sectionSelection.primary.sourceId }),
    readPaintCollection: (node, collection) => copy(node[collection] || []), reorderArray: strokeNative('reorderArray', env),
    strokeAncestorConsumes: options.layout ? env.autoLayoutAncestorConsumesInspectorMutation : () => false });
  const rows = createInspectorPaintSectionReactAdapter(ports, { collection: 'strokes' });
  const token = rows.capture(), operation = { sectionToken: token, signal: new AbortController().signal, isCurrent: () => rows.isCurrent(token) };
  return { ...h, rows, token, operation, selectionReads: () => selectionReads, publications: () => publications };
}

test('real Stroke rows install first Add and included mixed reflow in one full native history action', () => {
  const h = strokeRowsFixture({ mixed: true, layout: true, empty: true }), before = h.records();assert.ok(h.token);
  assert.equal(h.rows.execute(h.token, { kind: 'add', collection: 'strokes', mode: 'append' }, h.operation), true);
  assert.equal(h.rows.isCurrent(h.token), true);assert.equal(h.selectionReads(), 1);assert.equal(h.count(), 1);
  for (const record of [h.documents.get('shape'), h.state.localObjects[0]]) {
    assert.equal(record.strokes.length, 1);assert.equal(record.strokeWeight, 1);assert.equal(record.strokes[0].color, 'rgba(0,0,0,1)');
  }
  const after = h.records();assert.equal(h.env.undoLocalHistory(), true);assert.deepEqual(h.records(), before);
  assert.equal(h.env.redoLocalHistory(), true);assert.deepEqual(h.records(), after);
  assert.deepEqual(h.calls.reports, []);
});

test('real Stroke rows preserve forward source order, exact mixed field history and reflowing visibility without inventing a grabber', () => {
  const h = strokeRowsFixture({ mixed: true, layout: true, two: true }), before = h.records(), target = { collection: 'strokes', sourceIndex: 1 };
  assert.deepEqual(h.rows.read(h.token, {}).rows.map(row => row.sourceIndex), [0, 1]);
  const edit = h.rows.begin(h.token, target, 'hex', 'field', h.operation);assert.ok(edit);
  assert.equal(h.rows.preview(h.token, edit.sessionToken, '00ffaa', h.operation).accepted, true);assert.equal(h.count(), 0);
  assert.equal(h.rows.finish(h.token, edit.sessionToken, 'enter', h.operation).accepted, true);
  for (const record of [h.documents.get('shape'), h.state.localObjects[0]]) assert.equal(h.env.colorHexToken(record.strokes[1].color), '00FFAA');
  assert.equal(h.rows.read(h.token, {}).rows[0].controls.reorderVisible, false, 'native Stroke does not render a Fill grabber');
  assert.equal(h.rows.execute(h.token, { kind: 'reorder', target, toSourceIndex: 0 }, h.operation), false);
  assert.equal(h.rows.execute(h.token, { kind: 'toggle-visibility', target }, h.operation), true);
  assert.equal(h.rows.isCurrent(h.token), true);assert.equal(h.count(), 2);assert.equal(h.selectionReads(), 1);
  const after = h.records();
  for (let cycle = 0; cycle < 2; cycle++) {
    for (let i = 0; i < 2; i++) assert.equal(h.env.undoLocalHistory(), true);
    assert.deepEqual(h.records(), before);
    for (let i = 0; i < 2; i++) assert.equal(h.env.redoLocalHistory(), true);
    assert.deepEqual(h.records(), after);
  }
});

test('real active-Pen adapter mirrors exact draft and provisional Stroke updates before ACK, then cancels to each gesture baseline', () => {
  const h = mountedProtocol({ pen: true }), token = h.get().sectionToken;assert.ok(token);
  const points = h.state.draftObject.points, before = h.records();
  let edit = h.get().begin(token, 'strokeWeight');assert.ok(edit);
  assert.equal(h.get().input(token, edit, '9'), true);
  assert.equal(h.get().finish(token, edit, 'enter').accepted, true);
  assert.equal(h.state.localObjects[0].strokeWeight, 9);assert.equal(h.state.draftObject.strokeWeight, 9);
  assert.equal(h.state.draftObject.points, points);assert.equal(h.get().sectionToken, token);assert.equal(h.count(), 1);
  edit = h.get().begin(token, 'strokeWeight');assert.ok(edit);
  assert.equal(h.get().step(token, edit, 1, { shift: true, alt: false }), true);
  assert.equal(h.state.localObjects[0].strokeWeight, 19);assert.equal(h.state.draftObject.strokeWeight, 19);
  assert.equal(h.get().finish(token, edit, 'escape').accepted, true);
  assert.equal(h.state.localObjects[0].strokeWeight, 9);assert.equal(h.state.draftObject.strokeWeight, 9);assert.equal(h.count(), 1);
  assert.equal(h.get().command(token, { kind: 'choice', id: 'set-stroke-end-cap', value: 'ARROW_EQUILATERAL' }), true);
  assert.equal(h.state.draftObject.strokeEndCap, 'ARROW_EQUILATERAL');h.env.syncProvisionalPenObject(h.state.draftObject);
  assert.equal(h.state.localObjects[0].strokeEndCap, 'ARROW_EQUILATERAL');assert.equal(h.count(), 2);
  assert.equal(h.env.undoLocalHistory(), true);assert.equal(h.env.undoLocalHistory(), true);assert.deepEqual(h.records(), before);
});

for (const change of ['point', 'draft', 'record']) test(`active-Pen ${change} replacement retires the exact old Stroke preview without erasing the new draft`, () => {
  const h = mountedProtocol({ pen: true }), token = h.get().sectionToken;
  const edit = h.get().begin(token, 'strokeWeight');assert.ok(edit);assert.equal(h.get().step(token, edit, 1, { shift: false, alt: false }), true);
  if (change === 'point') {
    h.state.draftObject.points = [...h.state.draftObject.points, { x: 250, y: 200 }];
    h.env.syncProvisionalPenObject(h.state.draftObject);
  } else if (change === 'draft') h.state.draftObject = { ...h.state.draftObject, interactionId: 'next-draft' };
  else h.state.localObjects = [{ ...h.state.localObjects[0], strokeWeight: 43 }];
  const current = h.state.draftObject, before = copy(current), records = h.records();
  h.get().finish(token, edit, 'cancel');
  assert.equal(h.state.draftObject, current);assert.deepEqual(h.state.draftObject, before);assert.deepEqual(h.records(), records);
  assert.equal(h.adapter.isCurrent(token), false);assert.equal(h.state.inspectorMultiSelectionMutationPreview, null);
});

for (const resumed of [false, true]) test(`actual ${resumed ? 'resumed' : 'new'} Pen settings survive point sync, finalization, history and JSON reload`, () => {
  const h = penFinalizationFixture({ resumed }), before = h.records();
  const { token, op } = h.begin();assert.ok(token);assert.equal(h.controller.preview(token, 9, op), true);
  assert.equal(h.controller.finish(token, 'commit', op).accepted, true);
  assert.equal(h.controller.execute(h.env.selectedInspectorSelectionModel(),
    { kind: 'choice', id: 'set-stroke-style', value: 'DASHED' }, h.operation()), true);
  assert.equal(h.count(), 2);const accepted = copy(h.state.localObjects[0]);
  h.env.syncProvisionalPenObject(h.state.draftObject);
  assert.equal(h.state.localObjects[0].strokeWeight, 9);
  assert.deepEqual(h.state.localObjects[0].dashPattern, accepted.dashPattern);
  assert.equal(h.env.finalizePenDraft(false), true);
  const final = h.state.localObjects[0];
  assert.equal(final.strokeWeight, accepted.strokeWeight);
  assert.deepEqual(final.dashPattern, accepted.dashPattern);
  assert.equal(final.strokeStyleMode, accepted.strokeStyleMode);
  assert.deepEqual(final.points, accepted.points, 'native point generation remains authoritative');
  const reloaded = h.env.normalizeLocalObjectRecord(JSON.parse(JSON.stringify(final)));
  assert.equal(reloaded.strokeWeight, 9);assert.deepEqual(reloaded.dashPattern, accepted.dashPattern);
  const after = h.records();
  for (let index = 0; index < 2; index++) {
    assert.equal(h.env.undoLocalHistory(), true);assert.equal(h.env.undoLocalHistory(), true);assert.deepEqual(h.records(), before);
    assert.equal(h.env.redoLocalHistory(), true);assert.equal(h.env.redoLocalHistory(), true);assert.deepEqual(h.records(), after);
  }
});
