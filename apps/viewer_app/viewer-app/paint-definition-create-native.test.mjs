import assert from 'node:assert/strict';
import test from 'node:test';
import { createPaintDefinitionCreateCapture } from './paint-definition-create-capture.js';
import { createPaintDefinitionCreateTransaction } from './paint-definition-create-transaction.js';
import { createPaintDefinitionCreatePlan } from './paint-definition-create-plan.js';
import { createPaintEditorMediaInstaller } from './paint-editor-record-resources.js';
import { createInspectorPaintStyleSources } from './inspector-paint-targets.js';
import { createRecordPaintTestHarness } from './paint-editor-record-test-support.mjs';
import { installedNative } from './inspector-appearance-native-test-support.mjs';
import { createVariableIdentityMap, createVariableCollectionIdentityMap, createVariableResolver } from '../data/variable-resolver.js';
import { normalizeVariableDefinitionState, cloneVariableDefinitionState } from '../data/variable-lifecycle.js';
import { createInspectorStrokePenPaintPorts } from './inspector-stroke-pen-paint-ports.js';
import { createLayoutGuideColorPolicy } from './layout-guide-color-policy.js';

const key = row => JSON.stringify([row.owner, row.id]);
const copy = value => structuredClone(value);

// Execute the installed central transaction, silent definition installer,
// consumer batch, canonical version readers and real full Undo/Redo. Browser
// publication/transport/storage are explicit observations, not live services.
function fixture({ pen = false, pencil = false, guides = false } = {}) {
  const collection = guides ? 'layoutGrids' : pen ? 'strokes' : 'fills';
  const h = createRecordPaintTestHarness({ mixed: !pen, local: pen, collection }), { env, documents, state, localHistory } = h;
  if (guides) for (const record of [documents.get('shape'), state.localObjects[0]]) Object.assign(record, {
    gridStyleRef: 'guide-style', gridStyleName: 'Guide Style',
    layoutGrids: [{ pattern: 'COLUMNS', alignment: 'MIN', sectionSize: 17.125, sectionCount: 3, gutterSize: 5, offset: 2,
      color: 'rgba(12,34,56,0.4)', variableBindings: { sectionSize: { id: 'width-alias' } }, privateGuide: { keep: true } },
    { pattern: 'GRID', size: 10.375, color: '#FA1234', privateSibling: true }] });
  if (pen) {
    const object = state.localObjects[0];
    Object.assign(object, { kind: 'pen', drawTool: 'pen', points: [{ x: 10, y: 20 }, { x: 100, y: 60 }], closed: false });
    state.draftObject = { tool: 'pen', pageId: object.pageId, localObjectId: object.id,
      points: copy(object.points), interactionId: 'definition-pen-draft', strokePaint: copy(object.strokes[0]) };
  }
  const events = [], faults = {};
  Object.assign(env, {
    createPaintDefinitionCreateTransaction, createPaintEditorMediaInstaller, normalizeVariableDefinitionState, cloneVariableDefinitionState,
    createVariableIdentityMap, createVariableCollectionIdentityMap, createVariableResolver,
    variableDefinitionRevision: 0, variables: [], variableCollections: [], variableCatalogCollections: [], variableCatalogVariables: [],
    variableById: new Map(), variableCollectionById: new Map(), variableModeMapCache: new Map(),
    variablePaintResolutionCacheRevision: -1, styleNodeByRef: new Map(), inspectorRecordBatchDepth: 0,
    nativeVariablesManager: null, agentsPresentationReady: false, clonePaintList: copy, scheduleAssetsPublication() { events.push('assets'); },
    DESIGN_PENCIL_TOOL_NODE_ID: 'design-pencil', paintAuxiliaryRecordVersions: new WeakMap(),
    mirrorVariableDefinitionStateToRealtime() { observe('variables'); },
    invalidateImmediateLocalObjectBranchCaches() {}, scheduleInspectorMutationRefresh() { observe('refresh'); },
    publishContextMenu() { observe('context'); },
  });
  env.data.imageMap = {};
  for (const name of ['createNativePaintDefinitionTransaction', 'localStyleNodes', 'styleRefLookupKey', 'resolveStyleNode',
    'createLocalStyleNode', 'cloneStylePaintsForNode', 'styleRefForNode', 'paintStylePatch', 'syncStyleNodeRecord',
    'localObjectFromInspectorPaintDraft', 'variableDefinitionStateForStorage', 'installVariableDefinitionState',
    'publishVariableDefinitionState', 'replaceVariableDefinitionState', 'readPaintAuxiliaryVersion', 'readPaintVariableCollection',
    'paintAuxiliaryRecordVersion', 'installNativePaintAuxiliaryPlan']) {
    env[name] = installedNative(name, env);
  }
  const sync = env.syncNodeRecord;
  env.syncNodeRecord = (id, record) => {
    const existed = documents.has(id);
    const result = sync(id, record);
    if (!existed && record) env.nodes.push(record);
    if (!record) {
      documents.delete(id);
      const index = env.nodes.findIndex(node => node?.id === id || node === null);
      if (index >= 0) env.nodes.splice(index, 1);
    }
    return result;
  };
  const rebuild = env.rebuildNodeCollections;
  env.rebuildNodeCollections = () => {
    rebuild();env.styleNodeByRef.clear();
    for (const node of env.nodes) if (node.styleType) env.styleNodeByRef.set(node.id, node);
  };
  const styles = createInspectorPaintStyleSources({ localStyleNodes: env.localStyleNodes, readProviderStyles: () => [],
    resolveStyleNode: env.resolveStyleNode, identity: env.contextMenuIdentity,
    readDocumentVersion: id => env.inspectorPositionRecordVersions.get(`document:${id}`) || 0 });
  const readSource = (owner, id, context) => {
    if (pencil && owner === 'tool' && id === env.DESIGN_PENCIL_TOOL_NODE_ID) {
      const record = state.designPencilStrokePaints;
      return record ? { owner, id, record, version: env.readPaintAuxiliaryVersion(owner, id, record) } : null;
    }
    if (owner === 'variable') { const record = env.variableById.get(id);return record ? { owner, id, record,
      version: env.readPaintAuxiliaryVersion(owner, id, record) } : null; }
    if (owner === 'style') { const record = styles.readStyle(id);return record ? { owner, id, record,
      version: styles.readStyleVersion(id, record) } : null; }
    return h.native.readSource(owner, id, context);
  };
  const readSlot = h.native.readSlot;
  const readCatalog = () => ({ styles: styles.readCatalogStyles(), variables: env.variables, collections: env.variableCollections });
  const capture = createPaintDefinitionCreateCapture({
    pencilToolId: env.DESIGN_PENCIL_TOOL_NODE_ID,
    contextCurrent: context => JSON.stringify(context) === JSON.stringify(h.scope), readSource,
    readSlot: (slot, context) => readSlot(readSource(slot.owner, slot.id, context), slot, context),
    readDependency: (kind, id) => kind === 'collection' ? env.readPaintVariableCollection(id) : null,
    readCatalog, canEdit: source => !source.record.locked,
  });
  function open() {
    const targets = pencil ? [{ owner: 'tool', id: env.DESIGN_PENCIL_TOOL_NODE_ID,
      usages: [{ collection: 'designPencilStrokes', index: 1 }] }]
      : env.selectedInspectorSelectionModel().entries.map(row => ({ owner: row.owner, id: row.sourceId,
        usages: [{ collection, index: 0 }] }));
    const sources = targets.map(row => readSource(row.owner, row.id, h.scope));
    const catalog = readCatalog();
    sources.push(...catalog.styles.map(row => readSource('style', row.id, h.scope)),
      ...catalog.variables.map(row => readSource('variable', row.id, h.scope)));
    const dependencies = catalog.collections.map(row => ({ kind: 'collection', id: row.id, ...env.readPaintVariableCollection(row.id) }));
    const input = { sources, context: { ...h.scope }, request: { collection: pencil ? 'designPencilStrokes' : collection, index: pencil ? 1 : 0 },
      slots: targets.map(row => readSlot(sources.find(source => key(source) === key(row)), { ...row, ...row.usages[0] })) };
    const ticket = capture.capture(input, { targets, primary: { ...targets[0], ...targets[0].usages[0] }, dependencies,
      catalog: { styles: sources.filter(row => row.owner === 'style'), variables: sources.filter(row => row.owner === 'variable'),
        collections: dependencies } }, { isCurrent: () => true });
    assert.ok(ticket);return capture.consumeEntrance(ticket);
  }
  const policy = {
    pencilToolId: env.DESIGN_PENCIL_TOOL_NODE_ID,
    readSource, projectSource: source => source.owner === 'tool' ? { id: source.id, pageId: state.pageId,
      type: 'VECTOR', __pencilToolPanel: true, strokes: source.record, designPencilStrokes: source.record }
      : source.owner === 'local' ? env.inspectorNodeForLocalObject(source.record) : source.record,
    canEdit: source => !source.record.locked, readPaintCollection: env.readPaintCollection,
    localObjectFromInspectorPaintDraft: env.localObjectFromInspectorPaintDraft,
    variableState: snapshot => ({ collections: snapshot.catalog.collections.map(row => row.record), variables: snapshot.catalog.variables.map(row => row.record) }),
    collectionWritable: value => !value.remote, activeModes: () => new Map(), createStyle: env.createLocalStyleNode,
    paintStylePatch: env.paintStylePatch, defaultPaintForType: env.defaultPaintForType, parseColor: env.utils.parseColorString,
    rgbaParts: env.rgbaParts, rgbaFromParts: env.rgbaFromParts, clamp: env.utils.clamp,
    nextCollectionId: () => 'local-variable-collection-created', nextModeId: () => 'created-mode', nextVariableId: () => 'local-variable-created',
    nextCollectionName: value => value,
  };
  const plan = createPaintDefinitionCreatePlan(policy);
  let acknowledged = false, observing = true;
  function observe(name) {
    if (observing) assert.equal(acknowledged, true, `${name} saw an unacknowledged batch`);
    events.push(name);
  }
  env.mirrorNodeMutationBatchToRealtime = (entries, previous) => { observe('nodes');faults.publish?.(entries, previous); };
  let transactionPorts = { readSource, readSlot,
    beforeBegin: (_snapshot, metadata) => metadata.isCurrent(), persist: metadata => { observe('persist');return metadata.isCurrent(); },
    publishUi: () => observe('ui'), report: error => events.push(error.message),
  };
  if (pen) transactionPorts = createInspectorStrokePenPaintPorts(transactionPorts, {
    getDraft: () => state.draftObject, readLocal: id => env.readInspectorPositionTarget('local', id).record,
    scopeCurrent: () => h.scope.available && h.scope.editable,
    present(draft) { observe('pen-draft');return state.draftObject === draft; },
  });
  const transaction = env.createNativePaintDefinitionTransaction(transactionPorts, capture);
  const commit = (snapshot, prepared) => {
    acknowledged = false;
    return transaction.commit(snapshot, prepared, { acknowledge(next) {
      acknowledged = true;if (faults.ack?.(next) === false) return false;return capture.current(next);
    } });
  };
  const snapshot = () => ({ records: h.records(), definitions: env.variableDefinitionStateForStorage(),
    styles: copy(env.localStyleNodes('FILL')), ...(pencil ? { pencilPaints: copy(state.designPencilStrokePaints) } : {}) });
  const draft = tab => ({ tab, name: '', description: 'Created in captured scope', collectionId: '', detached: true,
    aliasVariableId: '', sourceColor: 'rgba(20,40,60,0.2)', stylePaints: copy(pencil ? state.designPencilStrokePaints
      : guides ? [createLayoutGuideColorPolicy(policy).definitionPaint(documents.get('shape').layoutGrids[0])]
      : pen ? state.localObjects[0].strokes : documents.get('shape').fills) });
  if (pencil) state.designPencilStrokePaints = [{ type: 'SOLID', color: '#112233', opacity: .4, visible: true },
    { type: 'SOLID', color: '#AABBCC', opacity: .7, visible: true }];
  return { ...h, capture, policy, plan, open, commit, draft, events, faults, snapshot,
    history(callback) { observing = false;try { callback(); } finally { observing = true; } } };
}

for (const kind of ['variable', 'style']) test(`native Guide Color ${kind} creation keeps complete consumer records and catalog in one Undo/Redo`, () => {
  const f = fixture({ guides: true }), before = f.snapshot(), input = f.open(), draft = f.draft(kind);
  draft.name = `Guide ${kind}`;
  if (kind === 'style') { draft.stylePaints[0].color = '#26486A';draft.stylePaints[0].opacity = .23; }
  const plan = f.plan.create(input, draft, { isCurrent: () => f.capture.current(input) });assert.ok(plan);
  assert.deepEqual(f.snapshot(), before, 'Planning must not mutate records or definitions');
  const result = f.commit(input, plan);assert.equal(result.accepted, true);assert.equal(result.status, 'committed');
  assert.equal(f.localHistory.undo.length, 1);const after = f.snapshot();
  for (const domain of ['documents', 'locals']) {
    const source = before.records[domain][0], record = after.records[domain].find(row => row.id === source.id);
    const expected = copy(source);expected.gridStyleRef = null;expected.gridStyleName = '';
    expected.layoutGrids[0].color = kind === 'style' ? 'rgba(38, 72, 106, 0.23)' : 'rgba(20, 40, 60, 0.2)';
    if (kind === 'variable') expected.layoutGrids[0].colorVariableId = 'local-variable-created';
    assert.deepEqual(record, expected);
  }
  if (kind === 'style') assert.deepEqual(after.styles[0].fills, [{ type: 'SOLID', color: '#26486A', opacity: .23, visible: true, blendMode: 'NORMAL' }]);
  f.history(() => { f.env.undoLocalHistory();assert.deepEqual(f.snapshot(), before);f.env.redoLocalHistory();assert.deepEqual(f.snapshot(), after); });
});

test('Guide definition Add/Remove leaves Guide geometry, sibling rows and history unchanged', () => {
  const f = fixture({ guides: true }), before = f.snapshot(), input = f.open();
  for (const [action, index] of [['add', null], ['remove', 0]]) {
    const plan = f.plan.structural(input, action, index, { isCurrent: () => f.capture.current(input) });assert.ok(plan);
    const result = f.commit(input, plan);assert.equal(result.accepted, true);assert.equal(result.status, 'unchanged');
    assert.deepEqual(f.snapshot(), before);assert.equal(f.localHistory.undo.length, 0);
  }
});

for (const kind of ['variable', 'style']) test(`Guide Color ${kind} creation preserves empty binding carriers and explicit draft alpha`, () => {
  const f = fixture({ guides: true });
  for (const record of [f.documents.get('shape'), f.state.localObjects[0]]) {
    record.layoutGrids[0].variableBindings = {};record.layoutGrids[0].boundVariables = {};
  }
  const before = f.snapshot(), input = f.open(), draft = f.draft(kind);
  const plan = f.plan.create(input, draft, { isCurrent: () => f.capture.current(input) });assert.ok(plan);
  assert.equal(f.commit(input, plan).accepted, true);const after = f.snapshot();
  for (const domain of ['documents', 'locals']) {
    const record = after.records[domain].find(row => row.id === before.records[domain][0].id);
    assert.deepEqual(record.layoutGrids[0].variableBindings, {});assert.deepEqual(record.layoutGrids[0].boundVariables, {});
    assert.equal(f.env.rgbaParts(record.layoutGrids[0].color).a, kind === 'style' ? .4 : .2);
  }
  f.history(() => { f.env.undoLocalHistory();assert.deepEqual(f.snapshot(), before);f.env.redoLocalHistory();assert.deepEqual(f.snapshot(), after); });
});

for (const kind of ['variable', 'style']) test(`native Pencil ${kind} creation owns the real array, complete catalog ACK and one full Undo/Redo`, () => {
  const f = fixture({ pencil: true }), before = f.snapshot(), input = f.open();
  const draft = f.draft(kind);draft.stylePaints[0].color = '#6E4CAD';
  const plan = f.plan.create(input, draft, { isCurrent: () => f.capture.current(input) });assert.ok(plan);
  assert.equal(plan.documentRecords.size, 0);assert.equal(plan.localRecords.size, 0);
  assert.equal(plan.toolRecords.size, 1);assert.deepEqual(f.snapshot(), before, 'Planning must not publish a tool successor');
  f.faults.ack = next => {
    assert.equal(next.sources.find(source => source.owner === 'tool').record, f.state.designPencilStrokePaints);
    assert.equal(f.events.includes('ui'), false);assert.equal(f.events.includes('variables'), false);
  };
  const result = f.commit(input, plan);assert.equal(result.accepted, true, f.events.join('\n'));
  assert.equal(f.capture.current(result.snapshot), true);assert.equal(f.localHistory.undo.length, 1);
  assert.equal(f.localHistory.undo[0].historyDomain, 'inspector-paint-tool-definition');
  const after = f.snapshot();assert.deepEqual(after.records.locals, before.records.locals);
  assert.deepEqual(after.records.documents.filter(record => !record.styleType), before.records.documents);
  if (kind === 'variable') {
    assert.deepEqual(after.pencilPaints[0], before.pencilPaints[0]);
    assert.equal(after.pencilPaints[1].colorVariableId, 'local-variable-created');
    assert.equal(after.pencilPaints[1].opacity, 1);assert.equal(after.definitions.variables.length, 1);
  } else {
    assert.deepEqual(after.pencilPaints, draft.stylePaints);assert.equal(after.styles[0].name, 'Style');
  }
  f.history(() => { assert.equal(f.env.undoLocalHistory(), true);assert.deepEqual(f.snapshot(), before);
    assert.equal(f.env.redoLocalHistory(), true);assert.deepEqual(f.snapshot(), after); });
});

for (const kind of ['variable', 'style']) test(`rejected Pencil ${kind} ACK restores only its own exact array with advanced version and no retained history`, () => {
  const f = fixture({ pencil: true }), before = f.snapshot(), array = f.state.designPencilStrokePaints;
  const version = f.env.paintAuxiliaryRecordVersion(array), input = f.open(), draft = f.draft(kind);
  draft.stylePaints[0].color = '#6E4CAD';
  const plan = f.plan.create(input, draft, { isCurrent: () => f.capture.current(input) });assert.ok(plan);
  f.faults.ack = () => false;
  assert.equal(f.commit(input, plan).accepted, false);assert.deepEqual(f.snapshot(), before, f.events.join('\n'));
  assert.equal(f.state.designPencilStrokePaints, array);assert.notEqual(f.env.paintAuxiliaryRecordVersion(array), version);
  assert.equal(f.localHistory.undo.length, 0);assert.equal(f.events.includes('ui'), false);
  assert.equal(f.events.includes('variables'), false);assert.equal(f.events.includes('nodes'), false);
});

test('Pencil structural creation edits use the complete native tool stack and scoped history, preserving the final paint', () => {
  const f = fixture({ pencil: true }), before = f.snapshot();let input = f.open();
  for (const action of ['add', 'remove', 'remove']) {
    const plan = f.plan.structural(input, action, 0, { isCurrent: () => f.capture.current(input) });assert.ok(plan);
    const result = f.commit(input, plan);assert.equal(result.accepted, true, f.events.join('\n'));input = result.snapshot;
  }
  assert.equal(f.state.designPencilStrokePaints.length, 1);assert.deepEqual(f.records(), before.records);
  assert.equal(f.plan.structural(input, 'remove', 0, { isCurrent: () => f.capture.current(input) }), null);
  assert.equal(f.localHistory.undo.length, 3);
  f.history(() => { for (let count = 0; count < 3; count++) f.env.undoLocalHistory();assert.deepEqual(f.snapshot(), before); });
});

test('a foreign Pencil replacement during definition ACK is never overwritten by rollback or published as accepted', () => {
  const f = fixture({ pencil: true }), input = f.open();
  const plan = f.plan.create(input, f.draft('variable'), { isCurrent: () => f.capture.current(input) });assert.ok(plan);
  const foreign = [{ type: 'SOLID', color: '#FF0000', opacity: 1, visible: true }];
  f.faults.ack = () => { f.state.designPencilStrokePaints = foreign; };
  assert.equal(f.commit(input, plan).accepted, false);assert.equal(f.state.designPencilStrokePaints, foreign);
  assert.equal(f.events.includes('ui'), false);assert.equal(f.events.includes('variables'), false);
});

for (const kind of ['variable', 'style']) test(`installed active Pen ${kind} creation mirrors the exact draft before complete ACK and retains full history`, () => {
  const f = fixture({ pen: true }), before = f.snapshot(), input = f.open(), points = f.state.draftObject.points;
  const draft = f.draft(kind);draft.stylePaints[0].color = '#6E4CAD';
  const plan = f.plan.create(input, draft, { isCurrent: () => f.capture.current(input) });assert.ok(plan);
  f.faults.ack = () => {
    assert.deepEqual(f.state.draftObject.strokes, f.state.localObjects[0].strokes);
    assert.deepEqual(f.state.draftObject.strokePaints, f.state.localObjects[0].strokes);
    assert.deepEqual(f.state.draftObject.strokePaint, f.state.localObjects[0].strokes[0]);
    assert.equal(f.state.draftObject.points, points);assert.equal(f.events.includes('pen-draft'), false);
    if (kind === 'style') assert.deepEqual(f.state.draftObject.strokeStyleRef, f.state.localObjects[0].strokeStyleRef);
  };
  const result = f.commit(input, plan);assert.equal(result.accepted, true, f.events.join('\n'));
  assert.equal(f.localHistory.undo.length, 1);assert.ok(f.events.includes('pen-draft'));
  const after = f.snapshot();f.state.draftObject = null;
  f.history(() => { f.env.undoLocalHistory();assert.deepEqual(f.snapshot(), before);f.env.redoLocalHistory();assert.deepEqual(f.snapshot(), after); });
});

for (const kind of ['variable', 'style']) test(`failed active Pen ${kind} creation restores exact draft field absence along with its records and definition`, () => {
  const f = fixture({ pen: true }), before = f.snapshot(), draft = copy(f.state.draftObject), input = f.open();
  const plan = f.plan.create(input, f.draft(kind), { isCurrent: () => f.capture.current(input) });assert.ok(plan);
  f.faults.ack = () => { throw new Error('reject Pen definition before publication'); };
  assert.equal(f.commit(input, plan).accepted, false);assert.deepEqual(f.snapshot(), before);
  assert.deepEqual(f.state.draftObject, draft);assert.equal(f.localHistory.undo.length, 0);
  assert.equal(f.events.includes('pen-draft'), false);
});

for (const kind of ['variable', 'style']) test(`installed native ${kind} creation publishes one complete mixed batch and one full Undo/Redo`, () => {
  const f = fixture(), before = f.snapshot(), input = f.open();
  const plan = f.plan.create(input, f.draft(kind), { isCurrent: () => f.capture.current(input) });
  assert.ok(plan);const result = f.commit(input, plan);
  assert.equal(result.accepted, true, f.events.join('\n'));assert.equal(result.status, 'committed');
  assert.equal(f.localHistory.undo.length, 1);assert.equal(f.capture.current(result.snapshot), true);
  const after = f.snapshot();assert.notDeepEqual(after, before);
  if (kind === 'variable') {
    assert.equal(after.definitions.variables.length, 1);assert.equal(after.definitions.collections.length, 1);
    for (const source of [f.documents.get('shape'), f.state.localObjects[0]]) {
      assert.equal(source.fills[0].colorVariableId, 'local-variable-created');assert.equal(source.fills[0].opacity, 1);
    }
  } else assert.equal(after.styles[0].name, 'Style');
  f.history(() => { f.env.undoLocalHistory();assert.deepEqual(f.snapshot(), before);f.env.redoLocalHistory();assert.deepEqual(f.snapshot(), after); });
});

test('installed live structural Add and last-slot Remove keep a complete independent captured successor', () => {
  const f = fixture(), before = f.snapshot();let input = f.open();
  for (const action of ['add', 'remove', 'remove']) {
    const plan = f.plan.structural(input, action, 0, { isCurrent: () => f.capture.current(input) });
    assert.ok(plan);const result = f.commit(input, plan);assert.equal(result.accepted, true, f.events.join('\n'));
    input = result.snapshot;assert.equal(f.capture.current(input), true);
  }
  assert.equal(f.localHistory.undo.length, 3);
  assert.equal(f.documents.get('shape').fills.length, 0);assert.equal(f.state.localObjects[0].fills.length, 0);
  assert.ok(input.slots.every(slot => !slot.exists && slot.item === null));
  f.history(() => { for (let i = 0; i < 3; i++) f.env.undoLocalHistory();assert.deepEqual(f.snapshot(), before); });
});

for (const kind of ['variable', 'style']) test(`failed native ${kind} acceptance restores only its own definition and consumers without retaining history`, () => {
  const f = fixture(), before = f.snapshot(), input = f.open();
  const plan = f.plan.create(input, f.draft(kind), { isCurrent: () => f.capture.current(input) });
  f.faults.ack = () => { throw new Error('reject before publication'); };
  const result = f.commit(input, plan);assert.equal(result.accepted, false);
  assert.deepEqual(f.snapshot(), before, f.events.join('\n'));
  assert.equal(f.localHistory.undo.length, 0);assert.equal(f.localHistory.redo.length, 0);
  assert.equal(f.events.includes('variables'), false);assert.equal(f.events.includes('nodes'), false);
  if (kind === 'variable') assert.ok(f.env.variableDefinitionRevision >= 2, 'Definition rollback advances the ingress epoch');
  else {
    assert.equal(f.env.styleNodeByRef.size, 0);assert.equal(f.documents.has(plan.definition.record.id), false);
    assert.ok(f.env.inspectorPositionRecordVersions.get(`document:${plan.definition.record.id}`) >= 2);
  }
});

test('foreign consumer replacement at native acknowledgement is preserved and cannot be rolled back as an own write', () => {
  const f = fixture(), input = f.open();
  const plan = f.plan.create(input, f.draft('variable'), { isCurrent: () => f.capture.current(input) });
  let foreign;
  f.faults.ack = () => {
    foreign = { ...f.documents.get('shape'), name: 'Foreign replacement' };
    f.env.withLocalHistorySuppressed(() => f.env.syncNodeRecord('shape', foreign));
  };
  const result = f.commit(input, plan);assert.equal(result.accepted, false);
  assert.equal(f.documents.get('shape'), foreign);
  assert.equal(f.events.includes('variables'), false);assert.equal(f.events.includes('nodes'), false);
});

function uploadedStylePlan(f, input) {
  const draft = f.draft('style');
  draft.stylePaints = [{ type: 'IMAGE', imageRef: 'local-asset-created', imageUrl: '/api/assets/created',
    opacity: .8, visible: true, imageScaleMode: 'FILL' }];
  const plan = f.plan.create(input, draft, { isCurrent: () => f.capture.current(input) });
  assert.ok(plan);
  return { ...plan, resources: Object.freeze({ imageMap: Object.freeze({ 'local-asset-created': '/api/assets/created?download=guarded' }) }) };
}

test('uploaded definition resources install at complete native ACK and remain usable after one Undo/Redo', () => {
  const f = fixture(), before = f.snapshot(), input = f.open(), plan = uploadedStylePlan(f, input);
  assert.deepEqual(f.env.data.imageMap, {}, 'preflight cannot publish private upload resources');
  f.faults.ack = () => {
    assert.equal(f.env.data.imageMap['local-asset-created'], '/api/assets/created?download=guarded');
    for (const record of [f.documents.get('shape'), f.state.localObjects[0], f.env.localStyleNodes('FILL')[0]]) {
      assert.equal(record.fills[0].imageRef, 'local-asset-created');
      assert.equal(record.fills[0].imageUrl, '/api/assets/created');
    }
    assert.equal(f.events.includes('nodes'), false, 'no observer precedes complete ACK');
  };
  const result = f.commit(input, plan);assert.equal(result.accepted, true, f.events.join('\n'));
  assert.equal(f.localHistory.undo.length, 1);
  const after = f.snapshot();
  f.history(() => { f.env.undoLocalHistory();assert.deepEqual(f.snapshot(), before);f.env.redoLocalHistory();assert.deepEqual(f.snapshot(), after); });
  assert.equal(f.env.data.imageMap['local-asset-created'], '/api/assets/created?download=guarded');
});

for (const failure of ['ack', 'readonly', 'foreign-map-entry']) test(`native definition upload ${failure} rejection preserves resource ownership`, () => {
  const f = fixture(), before = f.snapshot(), input = f.open(), plan = uploadedStylePlan(f, input);
  f.env.data.imageMap['local-asset-created'] = '/prior-resource';
  f.env.data.imageMap.unrelated = '/unrelated';
  if (failure === 'readonly') Object.defineProperty(f.env.data.imageMap, 'local-asset-created', { writable: false });
  else f.faults.ack = () => {
    if (failure === 'foreign-map-entry') f.env.data.imageMap['local-asset-created'] = '/newer-resource';
    throw new Error('reject uploaded definition before publication');
  };
  assert.equal(f.commit(input, plan).accepted, false);
  assert.deepEqual(f.snapshot(), before, f.events.join('\n'));
  assert.equal(f.localHistory.undo.length, 0);assert.equal(f.localHistory.redo.length, 0);
  assert.equal(f.env.data.imageMap['local-asset-created'], failure === 'foreign-map-entry' ? '/newer-resource' : '/prior-resource');
  assert.equal(f.env.data.imageMap.unrelated, '/unrelated');
  assert.equal(f.events.includes('nodes'), false);assert.equal(f.events.includes('persist'), false);
});
